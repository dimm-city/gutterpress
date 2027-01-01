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
 * that rewrites a file holds the repo lock, saves a version first, and writes
 * all of its files or none, one in memory at a time.
 */
import { isUtf8 } from "node:buffer";
import path from "node:path";
import { open as openFile, readFile } from "node:fs/promises";
import git from "isomorphic-git";
import { gitFs as fs } from "./git-fs.ts";
import {
  AUTO_SNAPSHOT_MESSAGE,
  beginSwitchJournal,
  DEFAULT_BRANCH,
  endSwitchJournal,
  gitDirFor,
  isContained,
  listWorkdirChanges,
  readRevisionRefs,
  repairInterruptedSwitchUnlocked,
  resolveGitAuthor,
  RESTORE_BACKUP_MESSAGE,
  restoreTreeUnlocked,
  withRepoLock,
  writeAtomically,
} from "./source-provider.ts";
import { ALL_IMAGE_EXTS, FONT_EXTS } from "../checks/asset/extensions.ts";
import { differencesBetween, fileIds, type FileDifference } from "./three-way.ts";
import { TWO_VERSIONS_CLOSE, TWO_VERSIONS_OPEN, TWO_VERSIONS_SEPARATOR } from "./two-versions-markers.ts";
import { assertRepoRelative, blobOrNull, bookScope, changeKind, inBook, looksBinary, type ComparedFile } from "./version-changes.ts";
import { leavesTwoTakes, MARKER_UNSAFE_EXT, mergeWithMarkers } from "./remote-auth/converge-merge.ts";
import { siblingPath } from "./remote-auth/sync-messages.ts";
import type { GitCache, KeptBothFile } from "./remote-auth/sync-types.ts";
import { currentBranchOrThrow, repoDirFor, snapshotBeforeAction } from "./remote-auth/transport.ts";

// Recorded VERBATIM as version messages (docs/ux-design-contract.md, Vocabulary);
// the desktop's version-timeline.ts matches them as literal strings.
/** The version Get saves on a draft. */
export const COMBINE_MAIN_MESSAGE = "Combined the Main draft's changes into this draft";
/** The version Copy to the Main draft saves. */
export const COPY_DRAFT_MESSAGE = "Copied a draft's changes into the Main draft";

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
  if (!there || name === current || (await isContained(dir, there, here, cache))) return [here];
  if (await isContained(dir, here, there, cache)) return [there];
  return name === DEFAULT_BRANCH ? [here, there] : [here];
}

/** `files` (from {@link differencesBetween}) with the open draft's edits that are in no version yet, as the files on disk are now. */
async function withUnsaved(dir: string, cache: GitCache, head: string, files: FileDifference[]): Promise<FileDifference[]> {
  const { adds, removes } = await listWorkdirChanges(dir);
  if (!adds.length && !removes.length) return files;
  const { tree } = (await git.readCommit({ fs, dir, cache, oid: head })).commit;
  const ids = fileIds(dir, cache);
  const all = new Map(files.map((f) => [f.path, f]));
  for (const file of [...adds, ...removes]) {
    // A file both drafts hold the same: that is the last state they shared.
    const id = await ids.at(tree, file);
    const was = all.get(file) ?? { path: file, base: id, ours: id, theirs: id };
    const ours = await stateOnDisk(dir, file);
    if (ours === was.theirs) all.delete(file);
    else all.set(file, { ...was, ours });
  }
  return [...all.values()].sort((a, b) => a.path.localeCompare(b.path));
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
  const mine = await inBook(projectDir);
  const notInMain: ComparedFile[] = [];
  const newInMain = new Map<string, ComparedFile>();
  for (const [i, theirs] of main.entries()) {
    const found = await differencesBetween(dir, cache, tip, theirs);
    if (!found) return null;
    const files = name === current ? await withUnsaved(dir, cache, tip, found.files) : found.files;
    for (const f of files.filter(mine)) {
      if (i === 0 && f.ours !== f.base) notInMain.push({ path: f.path, kind: changeKind(f.theirs, f.ours) });
      if (f.theirs !== f.base && !newInMain.has(f.path)) newInMain.set(f.path, { path: f.path, kind: changeKind(f.ours, f.theirs) });
    }
  }
  return { notInMain, newInMain: [...newInMain.values()].sort((a, b) => a.path.localeCompare(b.path)) };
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
    const parted = ((await git.findMergeBase({ fs, dir, cache, oids: [here, online] })) as string[])[0];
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
 * Combine draft `from` into the open draft, file by file, by the one policy
 * every combine follows (converge-merge.ts): a passage changed in both keeps
 * both takes between marker lines; a picture changed in both is kept as two
 * files; an edit beats a deletion.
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
    const combined = new Set<string>();
    const keptBothFiles: KeptBothFile[] = [];
    let filesChanged = false;
    for (const tip of tips) {
      const head = await git.resolveRef({ fs, dir, ref: "HEAD" });
      const differences = await differencesBetween(dir, cache, head, tip);
      if (!differences) {
        throw new Error("These two drafts have no versions in common, so they can't be combined. Nothing was changed.");
      }
      const news = differences.files.filter((f) => f.theirs !== f.base);
      const wanted = files ? news.filter((f) => files.includes(f.path)) : news;
      const everything = wanted.length === news.length;
      const changes: FileChange[] = [];
      for (const f of wanted) {
        if (f.ours === f.base || f.ours === null) {
          changes.push({ path: f.path, was: f.ours, now: f.theirs });
          continue;
        }
        if (f.theirs === null) continue; // deleted there, edited here: the edit stays
        const [base, ours, theirs] = await Promise.all([f.base, f.ours, f.theirs].map((id) => blobBytes(dir, cache, id)));
        if (MARKER_UNSAFE_EXT.test(f.path) || [base, ours, theirs].some((b) => b && looksBinary(b))) {
          const onlinePath = siblingPath(f.path, from.replaceAll("/", "-"));
          changes.push({ path: onlinePath, was: await stateOnDisk(dir, onlinePath), now: f.theirs });
          keptBothFiles.push({ path: f.path, onlinePath });
          continue;
        }
        const merged = mergeWithMarkers(asText(base!), asText(ours!), asText(theirs!));
        if (leavesTwoTakes(asText(ours!), merged)) combined.add(f.path);
        changes.push({ path: f.path, was: f.ours, now: Buffer.from(merged) });
      }
      // Nothing to write, and nothing that only needs settling (a deletion there that an edit here outlives).
      if (!changes.length && !(everything && news.length)) continue;
      await replaceFiles(dir, cache, tip, changes);
      filesChanged ||= changes.length > 0;
      for (const { path: filepath, now } of changes) {
        if (now === null) await git.remove({ fs, dir, cache, filepath });
        // Already stored, by the other draft: recorded as it is, not read and stored again.
        else if (typeof now === "string") await git.updateIndex({ fs, dir, cache, filepath, oid: now, add: true });
        // `force`: a file the book ignores is still part of the draft it came from.
        else await git.add({ fs, dir, cache, filepath, force: true });
      }
      if (everything && differences.base === head) {
        // Nothing of its own here: the open draft moves on to the other's newest version.
        await git.writeRef({ fs, dir, ref: `refs/heads/${open}`, value: tip, force: true });
      } else {
        await git.commit({
          fs,
          dir,
          cache,
          author,
          message: from === DEFAULT_BRANCH ? COMBINE_MAIN_MESSAGE : COPY_DRAFT_MESSAGE,
          parent: everything ? [head, tip] : [head],
        });
      }
    }
    if (combined.size) {
      const sources = await unsettledSources(dir, open);
      for (const file of combined) sources[takesOf(open, file)] = { yours: open, other: from };
      writeAtomically(sourcesPath(dir), JSON.stringify(sources));
    }
    return { filesChanged, combinedFiles: [...combined].sort(), keptBothFiles };
  });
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
  const dir = await repoDirFor(projectDir);
  await withRepoLock(dir, async () => {
    const cache: GitCache = {};
    const source = await sourceVersion(dir, from, cache);
    const { tree } = (await git.readCommit({ fs, dir, cache, oid: source })).commit;
    await snapshotBeforeAction({ projectDir, dir, message: RESTORE_BACKUP_MESSAGE, authorName, authorEmail, cache });
    if (!files) {
      await beginSwitchJournal(dir, { kind: "restore", to: source }, cache);
      try {
        await restoreTreeUnlocked(dir, source, (await bookScope(projectDir)).prefix);
      } catch (cause) {
        await repairInterruptedSwitchUnlocked(dir);
        throw new Error(PUT_BACK, { cause });
      }
      return endSwitchJournal(dir);
    }
    const ids = fileIds(dir, cache);
    const saved = await savedTree(dir, cache);
    const changes: FileChange[] = [];
    for (const file of files) {
      const now = await ids.at(tree, file);
      // Everything on disk is in the version just saved: a file it holds the same is as it should be already.
      if (now && now === (await ids.at(saved, file))) continue;
      changes.push({ path: file, was: await stateOnDisk(dir, file), now });
    }
    await replaceFiles(dir, cache, source, changes);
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
    const kept = Buffer.from(found[0].includes("\r\n") ? keep.replace(/\n/g, "\r\n") : keep);
    const after = Buffer.concat([before.subarray(0, found.index), kept, before.subarray(found.index + found[0].length)]);
    const cache: GitCache = {};
    await snapshotBeforeAction({ projectDir, dir, message: AUTO_SNAPSHOT_MESSAGE, authorName, authorEmail, cache });
    const head = await git.resolveRef({ fs, dir, ref: "HEAD" });
    await replaceFiles(dir, cache, head, [{ path: file, was: await storedId(dir, before), now: after }]);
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
  for (const file of (await git.listFiles({ fs, dir })).filter((file) => mine({ path: file })).sort()) {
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

/** One file to write: what it holds now (`was`, a blob id) and what it will (`now`, a stored blob's id or new text); null for no file. */
interface FileChange {
  path: string;
  was: string | null;
  now: string | Uint8Array | null;
}

const PUT_BACK = "That didn't finish, so your book's files were put back as they were.";
const lf = (s: string) => s.replace(/\r\n/g, "\n");
const missingDraft = (name: string) => new Error(`Couldn't find the draft "${name}". It may have been renamed or deleted.`);
/** UTF-8 that keeps a byte order mark, unlike TextDecoder. */
const asText = (bytes: Uint8Array | null): string => (bytes ? Buffer.from(bytes).toString("utf8") : "");
const sameBytes = (a: Uint8Array | null, b: Uint8Array | null) => (a && b ? Buffer.compare(a, b) === 0 : a === b);
const blobId = async (object: Uint8Array): Promise<string> => (await git.hashBlob({ object })).oid;

/** The id a version gives `bytes`. A book set to keep Windows line endings on disk only has its text stored without them. */
async function storedId(dir: string, bytes: Uint8Array): Promise<string> {
  const onDiskOnly = (await git.getConfig({ fs, dir, path: "core.autocrlf" })) === "true" && isUtf8(bytes);
  return blobId(onDiskOnly ? Buffer.from(lf(asText(bytes))) : bytes);
}

async function blobBytes(dir: string, cache: GitCache, oid: string | null): Promise<Uint8Array | null> {
  return oid ? (await git.readBlob({ fs, dir, cache, oid })).blob : null;
}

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

/** The folder id of the newest version of the open draft. */
const savedTree = async (dir: string, cache: GitCache): Promise<string> =>
  (await git.readCommit({ fs, dir, cache, oid: await git.resolveRef({ fs, dir, ref: "HEAD" }) })).commit.tree;

async function stateOnDisk(dir: string, filepath: string): Promise<string | null> {
  const bytes = await onDisk(dir, filepath);
  return bytes && storedId(dir, bytes);
}

/** `filepath` on disk, refused when it is spelled outside the book or a linked folder leads there. */
function fileInBook(dir: string, filepath: string): string {
  assertRepoRelative(filepath);
  const abs = path.join(dir, filepath);
  let folder = path.dirname(abs);
  while (!fs.existsSync(folder)) folder = path.dirname(folder);
  const inside = path.relative(fs.realpathSync(dir), fs.realpathSync(folder));
  if (inside.split(path.sep)[0] === ".." || path.isAbsolute(inside)) throw new Error("A file path inside the book is required");
  return abs;
}

/**
 * Write every change, or none: refused before anything is written when a file
 * moved on since it was read; put back by hand when a write fails; put back by
 * the switch journal's repair when the app stops part-way (`to` is the version
 * the new files come from). Caller holds the repo lock and has saved a version.
 */
async function replaceFiles(dir: string, cache: GitCache, to: string, changes: FileChange[]): Promise<void> {
  if (!changes.length) return;
  const ids = fileIds(dir, cache);
  const saved = await savedTree(dir, cache);
  const files: { abs: string; before: FileChange["now"]; now: FileChange["now"] }[] = [];
  for (const { path: file, was, now } of changes) {
    const abs = fileInBook(dir, file);
    const bytes = await onDisk(dir, file);
    if ((bytes && (await storedId(dir, bytes))) !== was) {
      throw new Error(`"${file}" changed while this was being done, so nothing was changed. Try again.`);
    }
    // Put back from the version just saved, when that holds these very bytes.
    const id = bytes && (await blobId(bytes));
    files.push({ abs, before: id && id === (await ids.at(saved, file)) ? id : bytes, now });
  }
  // Files that go come first: one may make way for a folder of the same name.
  files.sort((a, b) => Number(a.now !== null) - Number(b.now !== null));
  const write = async (abs: string, now: FileChange["now"]): Promise<void> => {
    if (now === null) return fs.rmSync(abs, { force: true });
    const bytes = typeof now === "string" ? (await blobBytes(dir, cache, now))! : now;
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, bytes);
  };
  await beginSwitchJournal(dir, { kind: "restore", to }, cache);
  let done = 0;
  try {
    for (; done < files.length; done++) await write(files[done]!.abs, files[done]!.now);
  } catch (cause) {
    for (const f of files.slice(0, done + 1).reverse()) {
      // The file whose write failed may not be there to put back; the others still are.
      if (f.before !== null || f.now !== null) await write(f.abs, f.before).catch(() => {});
    }
    endSwitchJournal(dir);
    throw new Error(PUT_BACK, { cause });
  }
  endSwitchJournal(dir);
}
