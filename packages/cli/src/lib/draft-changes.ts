/**
 * draft-changes.ts — what one draft of a book has that another lacks, and the
 * operations that move it by file:
 *
 *   - {@link compareWithMainDraft}: a draft beside the Main draft, by file;
 *   - {@link combineDraft}: another draft's changes into the open one, all of
 *     them (Get) or chosen files (Copy to the Main draft);
 *   - {@link restoreFiles}: files put back from a version, the online copy or
 *     another draft;
 *   - {@link decidePassage}: a passage left with two takes, settled on disk;
 *   - {@link filesToDecide}: the files that hold such passages, and whose the
 *     two takes are.
 *
 * Nothing here goes online: "online" is what the last check brought. A read
 * takes no lock and changes nothing, so it never waits for a sync or holds up a
 * save, and it opens no picture: a book can hold gigabytes of them. Everything
 * that rewrites a file holds the repo lock and saves a version first. Drafts are
 * combined by the one combine (converge-merge.ts) and files put back by the one
 * checkout (source-provider.ts `restoreTreeUnlocked`): there is no other way
 * here to put a version's files on disk.
 */
import path from "node:path";
import { open as openFile, readFile, writeFile } from "node:fs/promises";
import git from "isomorphic-git";
import { gitFs as fs, looking } from "./git-fs.ts";
import {
  AUTO_SNAPSHOT_MESSAGE,
  beginSwitchJournal,
  DEFAULT_BRANCH,
  endSwitchJournal,
  gitDirFor,
  readRevisionRefs,
  repairInterruptedSwitchUnlocked,
  resolveGitAuthor,
  RESTORE_BACKUP_MESSAGE,
  restoreTreeUnlocked,
  withRepoLock,
  writeAtomically,
} from "./source-provider.ts";
import { ALL_IMAGE_EXTS, FONT_EXTS } from "../checks/asset/extensions.ts";
import { differencesBetween, versionsApart } from "./three-way.ts";
import { TWO_VERSIONS_CLOSE, TWO_VERSIONS_OPEN, TWO_VERSIONS_SEPARATOR } from "./two-versions-markers.ts";
import { assertRepoRelative, blobOrNull, bookBeside, bookScope, changeKind, inBook, looksBinary, type ComparedFile } from "./version-changes.ts";
import { COMBINE_MAIN_MESSAGE, convergeMerge, COPY_DRAFT_MESSAGE, isCheckoutConflict, leavesTwoTakes } from "./remote-auth/converge-merge.ts";
import type { GitCache, KeptBothFile } from "./remote-auth/sync-types.ts";
import { currentBranchOrThrow, repoDirFor, snapshotBeforeAction } from "./remote-auth/transport.ts";

// ── Comparing ────────────────────────────────────────────────────────────────

/** A draft beside the Main draft, by file. A file changed in both is in both lists. */
export interface DraftComparison {
  /** Files the draft changed that the Main draft lacks. */
  notInMain: ComparedFile[];
  /** Files the Main draft changed that the draft lacks. */
  newInMain: ComparedFile[];
}

/**
 * The newest versions of draft `name`: one, or two for a Main draft with new
 * work both here and online. A draft that is not open and only behind its
 * online copy counts as what is online, which is how it will open
 * (source-provider.ts `switchBranch`). Empty when there is no such draft.
 */
async function draftTips(dir: string, name: string, cache: GitCache): Promise<string[]> {
  const { current, local, online } = await readRevisionRefs(dir);
  const here = local.get(name);
  const there = online.get(name);
  if (!here) return there ? [there] : [];
  if (!there || name === current) return [here];
  const apart = await versionsApart(dir, cache, here, there);
  if (!apart.theirs.length) return [here];
  if (!apart.ours.length) return [there];
  return name === DEFAULT_BRANCH ? [here, there] : [here];
}

/**
 * Draft `draft` (the open one by default) beside the Main draft on this
 * computer, by content; the open one counts as it is on disk now. Null when
 * there is nothing to compare: the Main draft itself, a book without one, or a
 * draft that shares no version with it.
 */
export async function compareWithMainDraft(projectDir: string, draft?: string): Promise<DraftComparison | null> {
  const dir = await repoDirFor(projectDir);
  const current = (await git.currentBranch({ fs, dir }).catch(() => undefined)) || undefined;
  const name = draft ?? current;
  if (!name || name === DEFAULT_BRANCH) return null;
  const cache: GitCache = {};
  const [[tip], main] = await Promise.all([draftTips(dir, name, cache), draftTips(dir, DEFAULT_BRANCH, cache)]);
  if (!tip || !main.length) return null;
  const notInMain: ComparedFile[] = [];
  const newInMain = new Map<string, ComparedFile>();
  for (const [i, theirs] of main.entries()) {
    const beside = await bookBeside(projectDir, dir, cache, tip, theirs, name === current);
    if (!beside) return null;
    for (const f of beside.files) {
      if (i === 0 && f.ours !== f.base) notInMain.push({ path: f.path, kind: changeKind(f.theirs, f.ours) });
      if (f.theirs !== f.base && !newInMain.has(f.path)) newInMain.set(f.path, { path: f.path, kind: changeKind(f.ours, f.theirs) });
    }
  }
  return { notInMain, newInMain: [...newInMain.values()].sort((a, b) => a.path.localeCompare(b.path)) };
}

/**
 * For every draft but the Main draft, how many of the book's files it holds that
 * the Main draft lacks ({@link compareWithMainDraft}'s `notInMain`, counted); null
 * where the two can't be compared. A draft with no version the Main draft lacks
 * holds nothing it lacks, so none of its folders is read: one search back through
 * the versions finds those drafts. The open draft counts as it is on disk.
 */
export async function countNotInMainDraft(projectDir: string): Promise<Record<string, number | null>> {
  const dir = await repoDirFor(projectDir);
  const { current, local, online } = await readRevisionRefs(dir);
  const cache: GitCache = {};
  const [main] = await draftTips(dir, DEFAULT_BRANCH, cache);
  const tips = new Map<string, string>();
  for (const name of new Set([...local.keys(), ...online.keys()])) {
    const [tip] = name === DEFAULT_BRANCH ? [] : await draftTips(dir, name, cache);
    if (tip) tips.set(name, tip);
  }
  if (!tips.size) return {};
  // The versions some draft has and the Main draft lacks.
  const own = main && new Set((await versionsApart(dir, cache, main, [...tips.values()])).theirs.map((version) => version.oid));
  const counts: Record<string, number | null> = {};
  for (const [name, tip] of tips) {
    const nothingOfItsOwn = own && !own.has(tip) && name !== current;
    counts[name] = nothingOfItsOwn ? 0 : await compareWithMainDraft(projectDir, name).then((c) => c?.notInMain.length ?? null, () => null);
  }
  return counts;
}

/** One file's two texts for the compare view: the Main draft's beside the open draft's, as on disk now. */
export async function compareWithMainDraftFile(
  projectDir: string,
  filepath: string,
): Promise<{ binary: true } | { binary: false; main: string; draft: string }> {
  assertRepoRelative(filepath);
  const dir = await repoDirFor(projectDir);
  const cache: GitCache = {};
  const [here, online] = await draftTips(dir, DEFAULT_BRANCH, cache);
  let main = here ? await blobOrNull(dir, here, filepath) : null;
  if (here && online) {
    // New work both here and online: whichever of the two changed this file.
    const parted = (await versionsApart(dir, cache, here, online)).shared;
    const was = parted ? await blobOrNull(dir, parted, filepath) : null;
    if (sameBytes(main, was)) main = await blobOrNull(dir, online, filepath);
  }
  const draft = await onDisk(dir, filepath);
  if ((main && looksBinary(main)) || (draft && looksBinary(draft))) return { binary: true };
  return { binary: false, main: asText(main), draft: asText(draft) };
}

// ── Combining ────────────────────────────────────────────────────────────────

export interface CombineDraftOptions {
  projectDir: string;
  /** The draft to take from; the open draft is the one that changes. */
  from: string;
  /** Only these files. When none of the draft's is left out (or without it), the two drafts' histories join. */
  files?: string[];
  authorName?: string;
  authorEmail?: string;
}

/** What a combine did, in the words a sync reports it. */
export interface CombineDraftResult {
  filesChanged: boolean;
  /** Files that now hold a passage with two takes. */
  combinedFiles: string[];
  /** Files that can't hold two takes, kept as a pair. */
  keptBothFiles: KeptBothFile[];
}

/**
 * Combine draft `from` into the open draft with the one combine every combine uses
 * (converge-merge.ts): a passage changed in both keeps both takes between marker
 * lines; a file that can't hold two takes is kept as two files; an edit beats a deletion.
 */
export async function combineDraft(options: CombineDraftOptions): Promise<CombineDraftResult> {
  const { projectDir, from, files, authorName, authorEmail } = options;
  const dir = await repoDirFor(projectDir);
  return withRepoLock(dir, async () => {
    const open = await currentBranchOrThrow(dir);
    if (from === open) throw new Error("That draft is already open, so there is nothing to bring into it.");
    const cache: GitCache = {};
    const tips = await draftTips(dir, from, cache);
    if (!tips.length) throw missingDraft(from);
    await snapshotBeforeAction({ projectDir, dir, message: AUTO_SNAPSHOT_MESSAGE, authorName, authorEmail, cache });
    const author = await resolveGitAuthor(dir, authorName, authorEmail);
    const newest = () => git.resolveRef({ fs, dir, ref: "HEAD" });
    const treeOf = async (version: string) => (await git.readCommit({ fs, dir, cache, oid: version })).commit.tree;
    const before = await treeOf(await newest());
    const message = from === DEFAULT_BRANCH ? COMBINE_MAIN_MESSAGE : COPY_DRAFT_MESSAGE;
    const combined = new Set<string>();
    const keptBothFiles: KeptBothFile[] = [];
    for (const tip of tips) {
      const head = await newest();
      const differences = await differencesBetween(dir, cache, head, tip);
      if (!differences) {
        throw new Error("These two drafts have no versions in common, so they can't be combined. Nothing was changed.");
      }
      const news = differences.files.filter((f) => f.theirs !== f.base);
      const wanted = files ? news.filter((f) => files.includes(f.path)) : news;
      if (!wanted.length) continue;
      const whole = wanted.length === news.length;
      // Nothing of this draft's own and nothing left out: the other draft's version is simply its next.
      const next = whole && !differences.ours.length;
      // Otherwise each file is combined from the version of this draft's where both drafts last had it the same
      // (three-way.ts). A file only the other draft has changed since simply comes, and those come first.
      const starts = [...Map.groupBy(wanted, (f) => (f.ours === f.base ? head : (f.since ?? differences.shared!)))];
      starts.sort(([a], [b]) => Number(b === head) - Number(a === head));
      const gained = new Set<string>();
      try {
        for (const [pass, [start, some]] of starts.entries()) {
          // The other draft's files, on the version they are combined from. It is in no draft afterwards.
          const put = async () => (await treeWith(dir, cache, await treeOf(start), await treeOf(tip), some.map((f) => [f.path, f.theirs]))) ?? (await git.writeTree({ fs, dir, tree: [] }));
          const theirs = next ? tip : await git.commit({ fs, dir, cache, author, message, parent: [start], noUpdateBranch: true, tree: await put() });
          const result = await convergeMerge({ dir, cache, branch: open, theirs, from, author, authorName, authorEmail });
          keptBothFiles.push(...result.keptBothFiles);
          for (const name of result.combinedFiles) gained.add(name);
          // One version, whatever it took: on the one this draft was on and, once nothing is left out, on the other draft's as well.
          const parent = whole && pass === starts.length - 1 ? [head, tip] : [head];
          if (!next) await git.commit({ fs, dir, cache, author, message, parent, tree: await treeOf(await newest()) });
        }
      } catch (cause) {
        // Refused before a file was written: one it would write has changed here, or is in the way.
        const inTheWay = (await newest()) === head && isCheckoutConflict(cause) && (cause as { data?: { filepaths?: string[] } }).data?.filepaths?.[0];
        if (!inTheWay) throw cause;
        throw new Error(`"${inTheWay}" here would be overwritten, so nothing was changed. Try again, or move that file first.`, { cause });
      }
      // The combine names a file by the last part of its path: the whole path is the one that gained a passage.
      for (const f of differences.files) {
        if (!gained.has(path.posix.basename(f.path))) continue;
        if (leavesTwoTakes(asText(await blobOrNull(dir, head, f.path)), asText(await onDisk(dir, f.path)))) combined.add(f.path);
      }
    }
    if (combined.size) {
      const sources = await unsettledSources(dir, open);
      for (const file of combined) sources[takesOf(open, file)] = { yours: open, other: from };
      writeAtomically(sourcesPath(dir), JSON.stringify(sources));
    }
    return { filesChanged: before !== (await treeOf(await newest())), combinedFiles: [...combined].sort(), keptBothFiles };
  });
}

/** Folder `tree` with the text named for each file of `text` (null: gone), as the kind of file it is in folder `from` or, failing that, here. */
async function treeWith(dir: string, cache: GitCache, tree: string | undefined, from: string | undefined, text: Array<[string, string | null]>): Promise<string | undefined> {
  const read = async (oid?: string) => new Map((oid ? (await git.readTree({ fs, dir, cache, oid })).tree : []).map((e) => [e.path, e]));
  const [entries, theirs] = [await read(tree), await read(from)];
  const folder = (name: string, held: typeof entries) => (held.get(name)?.type === "tree" ? held.get(name)!.oid : undefined);
  for (const [name, under] of Map.groupBy(text, ([file]) => file.split("/")[0]!)) {
    const deeper = under.filter(([file]) => file !== name).map(([file, id]): [string, string | null] => [file.slice(name.length + 1), id]);
    const inside = deeper.length ? await treeWith(dir, cache, folder(name, entries), folder(name, theirs), deeper) : undefined;
    const id = under.find(([file]) => file === name)?.[1];
    const kind = [theirs.get(name), entries.get(name)].find((e) => e?.type === "blob");
    const entry = id && kind ? { ...kind, oid: id } : inside && { mode: "040000", path: name, oid: inside, type: "tree" as const };
    if (entry) entries.set(name, entry);
    else entries.delete(name);
  }
  return entries.size ? git.writeTree({ fs, dir, tree: [...entries.values()] }) : undefined;
}

// ── Restoring files ──────────────────────────────────────────────────────────

/** Where a restored file is taken from: a version, the open draft's online copy, or another draft. */
export type RestoreSource = { version: string } | { online: true } | { draft: string };

export interface RestoreFilesOptions {
  projectDir: string;
  /** Repo-relative paths; null for the whole book. */
  files: string[] | null;
  from: RestoreSource;
  authorName?: string;
  authorEmail?: string;
}

/**
 * Put files back to how they are in `from`, all of them or none: a file it
 * lacks is removed, one missing here is made again. How they were is saved as
 * a version first. Saves no version after: the restored files are the author's
 * to keep working on.
 */
export async function restoreFiles(options: RestoreFilesOptions): Promise<void> {
  const { projectDir, files, from, authorName, authorEmail } = options;
  files?.forEach(assertRepoRelative);
  if (files?.length === 0) return;
  const dir = await repoDirFor(projectDir);
  await withRepoLock(dir, async () => {
    const cache: GitCache = {};
    const source = await sourceVersion(dir, from, cache);
    await git.readCommit({ fs, dir, cache, oid: source }); // no such version: refused before anything is touched
    await snapshotBeforeAction({ projectDir, dir, message: RESTORE_BACKUP_MESSAGE, authorName, authorEmail, cache });
    const index = path.join(gitDirFor(dir), "index");
    const saved = fs.readFileSync(index);
    await beginSwitchJournal(dir, { kind: "restore", to: source }, cache);
    try {
      await restoreTreeUnlocked(dir, source, files ?? [(await bookScope(projectDir)).prefix].filter(Boolean));
      // Checkout records what it wrote as saved. It is in no version yet, and a save or a sync has to find it.
      await fs.promises.writeFile(index, saved);
    } catch (cause) {
      await repairInterruptedSwitchUnlocked(dir);
      throw new Error(PUT_BACK, { cause });
    }
    endSwitchJournal(dir);
  });
}

async function sourceVersion(dir: string, from: RestoreSource, cache: GitCache): Promise<string> {
  if ("version" in from) return from.version;
  if ("draft" in from) {
    const [tip] = await draftTips(dir, from.draft, cache);
    if (!tip) throw missingDraft(from.draft);
    return tip;
  }
  const { current, online } = await readRevisionRefs(dir);
  const tip = current ? online.get(current) : undefined;
  if (!tip) throw new Error("This draft isn't in the online copy yet, so there is nothing to put back.");
  return tip;
}

// ── A passage with two takes ─────────────────────────────────────────────────

export interface DecidePassageOptions {
  projectDir: string;
  /** Repo-relative path of the file. */
  path: string;
  /** Which of the file's passages: its place in the list, from 0. */
  at: number;
  /** The two takes as the author saw them, lines ended by "\n". */
  yours: string;
  other: string;
  /** The text that replaces the passage and its marker lines, lines ended by "\n". */
  keep: string;
  authorName?: string;
  authorEmail?: string;
}

/** One passage with two takes, as converge-merge writes it, whichever line ending the file uses. */
const PASSAGE = new RegExp(
  `^${TWO_VERSIONS_OPEN}\\r?\\n((?:(?!${TWO_VERSIONS_OPEN}\\r?\\n)[^\\n]*\\n)*?)${TWO_VERSIONS_SEPARATOR}\\r?\\n` +
    `((?:(?!${TWO_VERSIONS_OPEN}\\r?\\n)[^\\n]*\\n)*?)${TWO_VERSIONS_CLOSE}(?:\\r?\\n|(?![^]))`,
  "gm",
);

/**
 * Settle one passage in a file on disk. Its two takes must still be what the
 * author saw, so a list read before the file changed can never rewrite another
 * one. Everything around it stays byte for byte.
 */
export async function decidePassage(options: DecidePassageOptions): Promise<void> {
  const { projectDir, path: file, at, yours, other, keep, authorName, authorEmail } = options;
  const dir = await repoDirFor(projectDir);
  assertRepoRelative(file);
  await withRepoLock(dir, async () => {
    const before = Buffer.from((await onDisk(dir, file)) ?? []);
    // As latin1, a place in the text is a place in the bytes.
    const found = [...before.toString("latin1").matchAll(PASSAGE)][at];
    const take = (s: string) => lf(Buffer.from(s, "latin1").toString("utf8"));
    if (!found || take(found[1]!) !== yours || take(found[2]!) !== other) {
      throw new Error("That passage has changed since it was shown here. Look at it again, then choose.");
    }
    const inside = path.relative(fs.realpathSync(dir), fs.realpathSync(path.dirname(path.join(dir, file))));
    if (inside.split(path.sep)[0] === ".." || path.isAbsolute(inside)) throw new Error("A file path inside the book is required");
    const kept = Buffer.from(found[0].includes("\r\n") ? keep.replace(/\n/g, "\r\n") : keep);
    const after = Buffer.concat([before.subarray(0, found.index), kept, before.subarray(found.index + found[0].length)]);
    await snapshotBeforeAction({ projectDir, dir, message: AUTO_SNAPSHOT_MESSAGE, authorName, authorEmail, cache: {} });
    if (!before.equals(Buffer.from((await onDisk(dir, file)) ?? []))) {
      throw new Error(`"${file}" changed while this was being done, so nothing was changed. Try again.`);
    }
    // This text is in no version, so there is nothing to check out: the one file is written where it is, as the editor saves a chapter.
    await writeFile(path.join(dir, file), after);
  });
}

/** Whose the two takes in a file are, as stored draft names: `yours` is the draft they were combined into. */
export interface TakeSource {
  yours: string;
  other: string;
}

/** A file that holds passages changed in two places. */
export interface FileToDecide {
  /** Repo-relative path. */
  path: string;
  /** Each passage's two takes, in the file's order, lines ended by "\n". */
  passages: { yours: string; other: string }[];
  /**
   * The two drafts the takes came from; absent when the other one is the
   * online copy's. The marker lines can't say it: they read the same whoever
   * the other side was.
   */
  from?: TakeSource;
}

const sourcesPath = (dir: string): string => path.join(gitDirFor(dir), "gutterpress-takes.json");
/** Under what whose-takes is kept: the same file can hold other takes in another draft. No draft's name has a colon. */
const takesOf = (draft: string, file: string): string => `${draft}:${file}`;

function readSources(dir: string): Record<string, TakeSource> {
  try {
    return JSON.parse(fs.readFileSync(sourcesPath(dir), "utf8"));
  } catch {
    return {};
  }
}

/** A combine puts no marker lines in these, so they are never opened. Any other file that isn't text is left at its first bytes. */
const NO_TAKES: ReadonlySet<string> = new Set([...ALL_IMAGE_EXTS, ...FONT_EXTS].map((ext) => `.${ext}`));

/** The passages with two takes the file on disk holds. */
async function passagesIn(dir: string, file: string): Promise<FileToDecide["passages"]> {
  if (NO_TAKES.has(path.extname(file).toLowerCase()) || !(await isText(path.join(dir, file)))) return [];
  const text = lf(asText(await onDisk(dir, file)));
  return text.includes(TWO_VERSIONS_OPEN) ? [...text.matchAll(PASSAGE)].map((m) => ({ yours: m[1]!, other: m[2]! })) : [];
}

/** The book's files on disk that hold passages with two takes. */
export async function filesToDecide(projectDir: string): Promise<FileToDecide[]> {
  const dir = await repoDirFor(projectDir);
  const mine = await inBook(projectDir);
  const sources = readSources(dir);
  const open = (await git.currentBranch({ fs, dir }).catch(() => undefined)) || "";
  const found: FileToDecide[] = [];
  for (const file of (await git.listFiles(looking(dir))).filter((file) => mine({ path: file })).sort()) {
    const passages = await passagesIn(dir, file);
    const from = sources[takesOf(open, file)];
    if (passages.length) found.push({ path: file, passages, ...(from && { from }) });
  }
  const waiting = new Set(found.map((f) => takesOf(open, f.path)));
  if (Object.keys(sources).some((key) => key.startsWith(takesOf(open, "")) && !waiting.has(key))) {
    await withRepoLock(dir, async () => writeAtomically(sourcesPath(dir), JSON.stringify(await unsettledSources(dir, open))));
  }
  return found;
}

/** What is kept about whose the takes are, without the open draft's files that hold none any more: their next takes may be someone else's. */
async function unsettledSources(dir: string, open: string): Promise<Record<string, TakeSource>> {
  const sources = readSources(dir);
  const mine = takesOf(open, "");
  for (const key of Object.keys(sources)) {
    if (key.startsWith(mine) && !(await passagesIn(dir, key.slice(mine.length))).length) delete sources[key];
  }
  return sources;
}

// ── Files ────────────────────────────────────────────────────────────────────

const PUT_BACK = "That didn't finish, so your book's files were put back as they were.";
const lf = (s: string) => s.replace(/\r\n/g, "\n");
const missingDraft = (name: string) => new Error(`Couldn't find the draft "${name}". It may have been renamed or deleted.`);
/** UTF-8 that keeps a byte order mark, unlike TextDecoder. */
const asText = (bytes: Uint8Array | null): string => (bytes ? Buffer.from(bytes).toString("utf8") : "");
const sameBytes = (a: Uint8Array | null, b: Uint8Array | null) => (a && b ? Buffer.compare(a, b) === 0 : a === b);

async function onDisk(dir: string, filepath: string): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await readFile(path.join(dir, filepath)));
  } catch (e) {
    if (["ENOENT", "ENOTDIR", "EISDIR"].includes((e as NodeJS.ErrnoException)?.code ?? "")) return null;
    throw e;
  }
}

/** True when the file is there and is text, by its first bytes. */
async function isText(abs: string): Promise<boolean> {
  const file = await openFile(abs).catch(() => null);
  if (!file) return false;
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(8000), 0, 8000, 0);
    return !looksBinary(buffer.subarray(0, bytesRead));
  } catch {
    return false; // a folder
  } finally {
    await file.close();
  }
}
