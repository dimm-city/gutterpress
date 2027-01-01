/**
 * draft-changes.ts — what one draft of a book has that another lacks, and the
 * operations that move it by file:
 *
 *   - {@link compareWithMainDraft}: a draft beside the Main draft, by file
 *     (and {@link draftFileCounts}, the "2 files not in the Main draft" line);
 *   - {@link combineDraft}: another draft's changes into the open one, all of
 *     them (Get) or chosen files (Copy to the Main draft);
 *   - {@link restoreFiles}: files put back from a version, the online copy or
 *     another draft;
 *   - {@link decidePassage}: a passage left with two takes, settled on disk;
 *   - {@link filesToDecide}: the files that hold such passages, and whose the
 *     two takes are.
 *
 * Nothing here goes online: "online" is what the last check brought. Every
 * operation holds the repo lock, and everything that rewrites a file saves a
 * version first and writes all of its files or none.
 */
import path from "node:path";
import { readFile } from "node:fs/promises";
import git from "isomorphic-git";
import { gitFs as fs } from "./git-fs.ts";
import { gitReadCache } from "./git-read-cache.ts";
import {
  AUTO_SNAPSHOT_MESSAGE,
  beginSwitchJournal,
  DEFAULT_BRANCH,
  endSwitchJournal,
  gitDirFor,
  isContained,
  readRevisionRefs,
  resolveGitAuthor,
  RESTORE_BACKUP_MESSAGE,
  withRepoLock,
  writeAtomically,
} from "./source-provider.ts";
import { differencesBetween, type Side } from "./three-way.ts";
import { TWO_VERSIONS_CLOSE, TWO_VERSIONS_OPEN, TWO_VERSIONS_SEPARATOR } from "./two-versions-markers.ts";
import { assertRepoRelative, blobOrNull, bookScope, describeChange, looksBinary, type ComparedFile } from "./version-changes.ts";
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
 * online copy is moved up to it first (no file on disk changes). Empty when
 * there is no such draft. Caller holds the repo lock.
 */
async function draftTips(dir: string, name: string, cache: GitCache): Promise<string[]> {
  const { current, local, online } = await readRevisionRefs(dir);
  const here = local.get(name);
  const there = online.get(name);
  if (!here) return there ? [there] : [];
  if (!there || name === current || (await isContained(dir, there, here, cache))) return [here];
  if (await isContained(dir, here, there, cache)) {
    await git.writeRef({ fs, dir, ref: `refs/heads/${name}`, value: there, force: true });
    return [there];
  }
  return name === DEFAULT_BRANCH ? [here, there] : [here];
}

/** {@link differencesBetween} draft `name` (ours) and the Main draft (theirs): once per Main tip, or null. */
async function besideMain(dir: string, cache: GitCache, name: string, current: string | null) {
  const main = await draftTips(dir, DEFAULT_BRANCH, cache);
  const [draft] = name === DEFAULT_BRANCH ? [] : await draftTips(dir, name, cache);
  if (!draft || !main.length) return null;
  const ours: Side = { oid: draft, disk: name === current };
  const found = [];
  for (const oid of main) {
    const theirs: Side = { oid, disk: current === DEFAULT_BRANCH };
    const differences = await differencesBetween(dir, cache, ours, theirs);
    if (!differences) return null;
    found.push({ ours, theirs, files: differences.files });
  }
  return found;
}

const inBook = (book: { prefix: string; skip: string[] }) => (f: { path: string }) =>
  f.path.startsWith(book.prefix) && !book.skip.some((p) => f.path.startsWith(p));

/**
 * Draft `draft` (the open one by default) beside the Main draft on this
 * computer, by content; the open one counts as it is on disk now. Null when
 * there is nothing to compare: the Main draft itself, a book without one, or a
 * draft that shares no version with it.
 */
export async function compareWithMainDraft(projectDir: string, draft?: string): Promise<DraftComparison | null> {
  const dir = await repoDirFor(projectDir);
  return withRepoLock(dir, async () => {
    const current = (await git.currentBranch({ fs, dir }).catch(() => undefined)) || null;
    const name = draft ?? current;
    if (!name) return null;
    const cache = await gitReadCache(dir);
    const beside = await besideMain(dir, cache, name, current);
    if (!beside) return null;
    const mine = inBook(await bookScope(projectDir));
    const notInMain: ComparedFile[] = [];
    const newInMain = new Map<string, ComparedFile>();
    for (const [i, { ours, theirs, files }] of beside.entries()) {
      for (const f of files.filter(mine)) {
        const bytes = async (side: Side) => (side.disk ? await onDisk(dir, f.path) : await blobOrNull(dir, side.oid, f.path)) ?? undefined;
        const [here, there] = await Promise.all([bytes(ours), bytes(theirs)]);
        if (i === 0 && f.ours !== f.base) notInMain.push(describeChange(f.path, there, here));
        if (f.theirs !== f.base && !newInMain.has(f.path)) newInMain.set(f.path, describeChange(f.path, here, there));
      }
    }
    return { notInMain, newInMain: [...newInMain.values()].sort((a, b) => a.path.localeCompare(b.path)) };
  });
}

/** One file's two texts for the compare view: the Main draft's beside the open draft's, as on disk now. */
export async function compareWithMainDraftFile(
  projectDir: string,
  filepath: string,
): Promise<{ binary: true } | { binary: false; main: string; draft: string }> {
  assertRepoRelative(filepath);
  const dir = await repoDirFor(projectDir);
  return withRepoLock(dir, async () => {
    const cache = await gitReadCache(dir);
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
  });
}

/**
 * For every draft but the Main one, how many files it has that the Main draft
 * lacks. A draft that can't be compared (see {@link compareWithMainDraft}) has
 * no entry.
 */
export async function draftFileCounts(projectDir: string): Promise<Record<string, number>> {
  const dir = await repoDirFor(projectDir);
  return withRepoLock(dir, async () => {
    const { current, local, online } = await readRevisionRefs(dir);
    const cache = await gitReadCache(dir);
    const mine = inBook(await bookScope(projectDir));
    const counts: Record<string, number> = {};
    for (const name of new Set([...local.keys(), ...online.keys()])) {
      const beside = await besideMain(dir, cache, name, current);
      if (beside) counts[name] = beside[0]!.files.filter((f) => f.ours !== f.base && mine(f)).length;
    }
    return counts;
  });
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
      const differences = await differencesBetween(dir, cache, { oid: head }, { oid: tip });
      if (!differences) {
        throw new Error("These two drafts have no versions in common, so they can't be combined. Nothing was changed.");
      }
      const news = differences.files.filter((f) => f.theirs !== f.base);
      const wanted = files ? news.filter((f) => files.includes(f.path)) : news;
      const everything = wanted.length === news.length;
      const changes: FileChange[] = [];
      for (const f of wanted) {
        if (f.ours === f.base || f.ours === null) {
          changes.push({ path: f.path, was: f.ours, now: await blobBytes(dir, cache, f.theirs) });
          continue;
        }
        if (f.theirs === null) continue; // deleted there, edited here: the edit stays
        const [base, ours, theirs] = await Promise.all([f.base, f.ours, f.theirs].map((id) => blobBytes(dir, cache, id)));
        if (MARKER_UNSAFE_EXT.test(f.path) || [base, ours, theirs].some((b) => b && looksBinary(b))) {
          const onlinePath = siblingPath(f.path, from.replaceAll("/", "-"));
          changes.push({ path: onlinePath, was: await stateOnDisk(dir, onlinePath), now: theirs! });
          keptBothFiles.push({ path: f.path, onlinePath });
          continue;
        }
        const merged = mergeWithMarkers(asText(base!), asText(ours!), asText(theirs!));
        if (leavesTwoTakes(asText(ours!), merged)) combined.add(f.path);
        changes.push({ path: f.path, was: f.ours, now: Buffer.from(merged) });
      }
      if (!changes.length) continue;
      await replaceFiles(dir, tip, changes);
      filesChanged = true;
      const gone = changes.filter((c) => !c.now).map((c) => c.path);
      // `force`: a file the book ignores is still part of the draft it came from.
      await git.add({ fs, dir, cache, filepath: changes.filter((c) => c.now).map((c) => c.path), force: true });
      for (const filepath of gone) await git.remove({ fs, dir, cache, filepath });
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
      const sources = readSources(dir);
      for (const file of combined) sources[file] = { yours: open, other: from };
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
  /** Repo-relative paths. */
  files: string[];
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
  files.forEach(assertRepoRelative);
  const dir = await repoDirFor(projectDir);
  await withRepoLock(dir, async () => {
    const cache: GitCache = {};
    const source = await sourceVersion(dir, from, cache);
    const now = await Promise.all(files.map((f) => blobOrNull(dir, source, f)));
    await snapshotBeforeAction({ projectDir, dir, message: RESTORE_BACKUP_MESSAGE, authorName, authorEmail, cache });
    const changes: FileChange[] = [];
    for (const [i, file] of files.entries()) changes.push({ path: file, was: await stateOnDisk(dir, file), now: now[i]! });
    await replaceFiles(dir, source, changes);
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
 * Settle one passage in a file on disk. The passage is found by its two takes,
 * so a list read before the file changed can never rewrite another one.
 */
export async function decidePassage(options: DecidePassageOptions): Promise<void> {
  const { projectDir, path: file, yours, other, keep, authorName, authorEmail } = options;
  const dir = await repoDirFor(projectDir);
  assertRepoRelative(file);
  await withRepoLock(dir, async () => {
    const before = asText(await onDisk(dir, file));
    const found = [...before.matchAll(PASSAGE)].find((m) => lf(m[1]!) === yours && lf(m[2]!) === other);
    if (!found) throw new Error("That passage has changed since it was shown here. Look at it again, then choose.");
    const kept = found[0].includes("\r\n") ? keep.replace(/\n/g, "\r\n") : keep;
    const after = before.slice(0, found.index) + kept + before.slice(found.index + found[0].length);
    await snapshotBeforeAction({ projectDir, dir, message: AUTO_SNAPSHOT_MESSAGE, authorName, authorEmail, cache: {} });
    const head = await git.resolveRef({ fs, dir, ref: "HEAD" });
    await replaceFiles(dir, head, [{ path: file, was: await blobId(Buffer.from(before)), now: Buffer.from(after) }]);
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

function readSources(dir: string): Record<string, TakeSource> {
  try {
    return JSON.parse(fs.readFileSync(sourcesPath(dir), "utf8"));
  } catch {
    return {};
  }
}

/** The book's files on disk that hold passages with two takes. A settled file's source is forgotten. */
export async function filesToDecide(projectDir: string): Promise<FileToDecide[]> {
  const dir = await repoDirFor(projectDir);
  return withRepoLock(dir, async () => {
    const mine = inBook(await bookScope(projectDir));
    const sources = readSources(dir);
    const files = (await git.listFiles({ fs, dir })).filter((file) => mine({ path: file }) && !MARKER_UNSAFE_EXT.test(file));
    const found: FileToDecide[] = [];
    for (const file of files.sort()) {
      const text = lf(asText(await onDisk(dir, file)));
      const passages = text.includes(TWO_VERSIONS_OPEN) ? [...text.matchAll(PASSAGE)].map((m) => ({ yours: m[1]!, other: m[2]! })) : [];
      if (passages.length) found.push({ path: file, passages, ...(sources[file] && { from: sources[file] }) });
      else if (sources[file]) {
        delete sources[file];
        writeAtomically(sourcesPath(dir), JSON.stringify(sources));
      }
    }
    return found;
  });
}

// ── Files ────────────────────────────────────────────────────────────────────

/** One file to write: what it holds now (`was`, a blob id) and what it will (`now`); null for no file. */
interface FileChange {
  path: string;
  was: string | null;
  now: Uint8Array | null;
}

const lf = (s: string) => s.replace(/\r\n/g, "\n");
const missingDraft = (name: string) => new Error(`Couldn't find the draft "${name}". It may have been renamed or deleted.`);
/** UTF-8 that keeps a byte order mark, unlike TextDecoder. */
const asText = (bytes: Uint8Array | null): string => (bytes ? Buffer.from(bytes).toString("utf8") : "");
const sameBytes = (a: Uint8Array | null, b: Uint8Array | null) => (a && b ? Buffer.compare(a, b) === 0 : a === b);
const blobId = async (object: Uint8Array): Promise<string> => (await git.hashBlob({ object })).oid;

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

async function stateOnDisk(dir: string, filepath: string): Promise<string | null> {
  const bytes = await onDisk(dir, filepath);
  return bytes && blobId(bytes);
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
async function replaceFiles(dir: string, to: string, changes: FileChange[]): Promise<void> {
  const files = [];
  for (const { path: file, was, now } of changes) {
    const abs = fileInBook(dir, file);
    const before = await onDisk(dir, file);
    if ((before && (await blobId(before))) !== was) {
      throw new Error(`"${file}" changed while this was being done, so nothing was changed. Try again.`);
    }
    files.push({ abs, before, now });
  }
  // Files that go come first: one may make way for a folder of the same name.
  files.sort((a, b) => Number(!!a.now) - Number(!!b.now));
  const write = (abs: string, bytes: Uint8Array | null): void => {
    if (!bytes) return fs.rmSync(abs, { force: true });
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, bytes);
  };
  await beginSwitchJournal(dir, { kind: "restore", to });
  let done = 0;
  try {
    for (; done < files.length; done++) write(files[done]!.abs, files[done]!.now);
  } catch (cause) {
    for (const f of files.slice(0, done + 1).reverse()) if (f.before || f.now) tryWrite(() => write(f.abs, f.before));
    endSwitchJournal(dir);
    throw new Error("That didn't finish, so your book's files were put back as they were.", { cause });
  }
  endSwitchJournal(dir);
}

/** The file whose write failed may not be there to put back; the others still are. */
function tryWrite(write: () => void): void {
  try {
    write();
  } catch {
    // nothing was written there
  }
}
