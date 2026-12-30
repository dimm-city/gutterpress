/**
 * converge-merge.ts — the ONE merge Gutterpress performs: the online copy into
 * the open draft on every sync, and one draft into another.
 *
 * Changes that don't touch each other combine by themselves:
 *
 *   - Different files, and different sentences or lines of one text file:
 *     both land.
 *   - Deleted on one side, edited on the other: the EDIT survives (a deletion
 *     is trivially re-doable; a lost edit is not).
 *   - A file on one side where the other has a folder: both are kept, theirs
 *     beside ours (`onlineSiblingPath`).
 *
 * The same sentence, or the same picture, changed on both sides is the author's
 * to decide (docs/adr/0010, amended 2026-12-30). Then nothing at all is changed
 * and the result names the files (`undecided`); the author chooses in Book
 * setup, and the merge runs again with the choices ({@link FileChoice}).
 *
 * The merge is worked out version against version: git trees in, one merge
 * version out. No file in the book is touched until that version is complete,
 * and `moveDraftToVersion` then writes the files first and moves the draft
 * last. So a merge that stops part-way (the app is killed, the disk fills up)
 * leaves a draft that says nothing it did not finish: the next sync can never
 * mistake a half-written merge for the author's own edits and send it.
 *
 * THE WORKING TREE MOVES WHILE WE RUN: the editor's autosave lands 500 ms after
 * the last keystroke. The caller saves a version right before merging, and
 * `moveDraftToVersion` checks out without `force`, so a write that arrives
 * later is left alone or loudly refused, never replaced.
 */
// Atomic writes for git metadata — see git-fs.ts. Drop-in for node:fs.
import { gitFs as fs } from "../git-fs.ts";

import git, { type TreeEntry } from "isomorphic-git";
// WHY diff3: the SAME tiny (~100-line, zero-dependency) module isomorphic-git's
// own merge driver uses. Pinned exact in package.json.
import diff3Merge from "diff3";

// Zero-import leaves, shared with the markdown resolver, the merge-marker check
// and the markdown rule that renders a passage with two takes.
import { onlineSiblingPath } from "./sync-messages.ts";
import { ONLINE_VERSION_LABEL, YOUR_VERSION_LABEL } from "../two-versions-markers.ts";

import { moveDraftToVersion } from "../source-provider.ts";
import type { FileChoice, GitCache, Keep } from "./sync-types.ts";
import type { LogData } from "./operation-log.ts";

export type { FileChoice, Keep };

export interface ConvergeResult {
  /** The draft's version afterwards: the merge, the other side's version, or the one it already had. */
  oid: string;
  /**
   * Files that need the author's choice first, by repo-relative path: changed
   * in the same place on both sides, or changed again since the author chose.
   * When there are any, nothing was changed.
   */
  undecided: string[];
}

/**
 * The merge's version message. Recorded VERBATIM in the book's history, so a
 * writer sees it raw on github.com, and the desktop's Version history matches it
 * (version-timeline.ts). Rename only with a matching entry there
 * (docs/ux-design-contract.md, Vocabulary).
 */
export const CONVERGE_MERGE_MESSAGE =
  "Combined your changes with the online copy's";

const LINEBREAKS = /^.*(\r?\n|$)/gm;

/** A passage as its sentences and lines, with the space between them on its own so that neighbours can change apart. */
const sentences = (s: string): string[] => s.split(/((?<=[.!?…]["'”’)\]*_]*)\s+|\r?\n)/).filter((t) => t !== "");

/**
 * One text from two: passages only one side changed merge as git's own driver
 * does. That compares lines, and a paragraph is one line, so a passage both
 * changed is compared again sentence by sentence: what only one side changed
 * lands. Where both changed the same sentence, the passage keeps BOTH takes
 * between markers, alike but for those sentences, for the review that lets the
 * author pick; `clashes` counts those, and a text with any is never written
 * into the book. With `keep`, each such passage (by its place among them) is
 * what the author picked: one side's, yours and then the online one (a
 * sentence after a sentence or a paragraph after a paragraph), or the whole
 * passage as the author wrote it.
 */
export function mergeWithMarkers(base: string, ours: string, theirs: string, keep?: (passage: number) => Keep | undefined): { text: string; clashes: number } {
  const lines = (s: string) => s.match(LINEBREAKS) ?? [];
  // A side that ends the file without a line break would run into the
  // separator ("…last words=======") and leave a family nothing can read
  // back; every marker line stands on its own line.
  const onItsOwnLine = (take: string): string => (take === "" || take.endsWith("\n") ? take : `${take}\n`);
  let text = "";
  let clashes = 0;
  for (const item of diff3Merge(lines(ours), lines(base), lines(theirs))) {
    if (item.ok) text += item.ok.join("");
    if (item.conflict) {
      const { a, o, b } = item.conflict;
      const parts = diff3Merge(sentences(a.join("")), sentences(o.join("")), sentences(b.join("")));
      const take = (of: (mine: string, online: string, part: number) => string) =>
        parts.map((p, i) => (p.conflict ? of(p.conflict.a.join(""), p.conflict.b.join(""), i) : p.ok!.join(""))).join("");
      const [mine, online] = [take((yours) => yours), take((_, theirs) => theirs)];
      if (!parts.some((p) => p.conflict)) {
        text += mine;
        continue;
      }
      const kept = keep?.(clashes);
      clashes++;
      const breakLine = (mine + online).includes("\r\n") ? "\r\n" : "\n";
      if (kept === "mine") text += mine;
      else if (kept === "online") text += online;
      else if (typeof kept === "object") {
        // The passage as the author wrote it, ending as the passage did.
        const written = kept.text.replace(/\r?\n/g, breakLine).replace(/(\r?\n)+$/, "");
        text += written && written + /(\r?\n)*$/.exec(mine || online)![0];
      } else if (kept === "both") {
        text += take((yours, theirs, i) => {
          if (!yours.trim() || !theirs.trim()) return yours.trim() ? yours : theirs;
          const [before, after] = [parts[i - 1]?.ok?.join(""), parts[i + 1]?.ok?.join("")];
          const wholeLines = (!before || before.endsWith("\n")) && (!after || /^\r?\n/.test(after) || yours.endsWith("\n"));
          return yours.trimEnd() + (wholeLines ? breakLine + breakLine : " ") + theirs.replace(/^[\r\n]+/, "");
        });
      } else text +=
        `<<<<<<< ${YOUR_VERSION_LABEL}\n${onItsOwnLine(mine)}=======\n` +
        `${onItsOwnLine(online)}>>>>>>> ${ONLINE_VERSION_LABEL}\n`;
    }
  }
  return { text, clashes };
}

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** The file as text that can be combined passage by passage, or null: binary (a NUL, git's own test), not UTF-8, or an SVG (a picture). */
export function mergeableText(filepath: string, bytes: Uint8Array): string | null {
  if (/\.svg$/i.test(filepath) || bytes.includes(0)) return null;
  try {
    return utf8.decode(bytes);
  } catch {
    return null;
  }
}

/** A file or folder in a version; undefined where it has none. */
type Entry = TreeEntry | undefined;
const same = (a: Entry, b: Entry): boolean => a?.oid === b?.oid && a?.mode === b?.mode;
const folderOrNothing = (e: Entry): boolean => !e || e.type === "tree";
const isPlainFile = (e: TreeEntry): boolean => e.type === "blob" && e.mode !== "120000";

interface MergeRun {
  dir: string;
  cache: GitCache;
  /** Files with a decision: the merge looks at each, even in folders it could take whole. */
  chosen: string[];
  /** The decision for one of them; undefined when it no longer applies. */
  use: (filepath: string, ours: Entry, theirs: Entry) => FileChoice["use"] | undefined;
  undecided: string[];
  onStep: (stage: string, data?: LogData) => void;
}

/** Merge one folder; the merged tree's id, or undefined when nothing is left in it. */
async function mergeFolder(run: MergeRun, folder: string, ours: Entry, base: Entry, theirs: Entry): Promise<string | undefined> {
  const { dir, cache } = run;
  const list = async (e: Entry): Promise<Map<string, TreeEntry>> =>
    new Map(e?.type === "tree" ? (await git.readTree({ fs, dir, cache, oid: e.oid })).tree.map((t) => [t.path, t]) : []);
  const [a, o, b] = await Promise.all([list(ours), list(base), list(theirs)]);
  const merged = new Map<string, TreeEntry>();
  const besides: TreeEntry[] = [];
  for (const name of new Set([...a.keys(), ...b.keys()])) {
    const { entry, online } = await mergeEntry(run, folder + name, a.get(name), o.get(name), b.get(name));
    if (entry) merged.set(name, { ...entry, path: name });
    if (online) besides.push({ ...online, path: onlineSiblingPath(name) });
  }
  for (const e of besides) merged.set(e.path, e);
  return merged.size > 0 ? git.writeTree({ fs, dir, tree: [...merged.values()] }) : undefined;
}

/** What one file or folder becomes; `online` is the other side's, to go beside it. */
async function mergeEntry(run: MergeRun, filepath: string, ours: Entry, base: Entry, theirs: Entry): Promise<{ entry: Entry; online?: Entry }> {
  if (run.chosen.includes(filepath)) {
    const use = run.use(filepath, ours, theirs);
    if (use === "both") return { entry: ours, online: theirs };
    if (use !== undefined) {
      const forAll = !Array.isArray(use);
      // Where a text clashes, the choice is about those passages, and what doesn't clash still lands.
      const both = !same(base, ours) && !same(base, theirs) ? await combineEntries(run, filepath, ours, base, theirs, (i) => (forAll ? use : use[i])) : null;
      if (forAll && both?.clashes) return { entry: both.entry };
      // A written passage is no answer for a whole file.
      if (typeof use === "string") return { entry: use === "mine" ? ours : theirs };
      if (!forAll && both?.clashes === use.length) return { entry: both.entry };
    }
    run.undecided.push(filepath);
    return { entry: ours };
  }
  const folders = folderOrNothing(ours) && folderOrNothing(theirs);
  const chosenInside = folders && run.chosen.some((p) => p.startsWith(`${filepath}/`));
  if (!chosenInside) {
    if (same(ours, theirs) || same(base, theirs)) return { entry: ours };
    if (same(base, ours)) return { entry: theirs };
  }
  if (folders) {
    const oid = await mergeFolder(run, `${filepath}/`, ours, base, theirs);
    return { entry: oid ? { mode: "040000", type: "tree", path: "", oid } : undefined };
  }
  // Changed on both sides, and a file on at least one of them. An edit survives a deletion.
  if (!ours || !theirs) return { entry: ours ?? theirs };
  if (!isPlainFile(ours) || !isPlainFile(theirs)) return { entry: ours, online: theirs };
  const combined = await combineEntries(run, filepath, ours, base, theirs);
  if (combined?.clashes === 0) return { entry: combined.entry };
  run.undecided.push(filepath);
  return { entry: ours };
}

/** Two versions of a file as one text ({@link combineFiles}), saved; null when they can't be combined. */
async function combineEntries(run: MergeRun, filepath: string, ours: Entry, base: Entry, theirs: Entry, keep?: (passage: number) => Keep | undefined): Promise<{ entry: TreeEntry; clashes: number } | null> {
  if (!ours || !theirs || !isPlainFile(ours) || !isPlainFile(theirs)) return null;
  const { dir, cache } = run;
  run.onStep("read-conflict-blobs", { filepath });
  // A side that can't be read fails the merge: it is never treated as empty.
  const read = async (e: TreeEntry) => (await git.readBlob({ fs, dir, cache, oid: e.oid })).blob;
  const combined = combineFiles(filepath, await read(ours), base && isPlainFile(base) ? await read(base) : null, await read(theirs), keep);
  if (!combined) return null;
  const oid = await git.writeBlob({ fs, dir, blob: new TextEncoder().encode(combined.text) });
  return { entry: { ...ours, oid, mode: base?.mode === ours.mode ? theirs.mode : ours.mode }, clashes: combined.clashes };
}

/**
 * A file changed on both sides as one text (see {@link mergeWithMarkers}), or
 * null when it can only be kept or replaced whole. Added on both sides
 * (`base` null): nothing shared to compare with, so all of it differs.
 */
export function combineFiles(filepath: string, mine: Uint8Array, base: Uint8Array | null, online: Uint8Array, keep?: (passage: number) => Keep | undefined): { text: string; clashes: number } | null {
  const [ours, was, theirs] = [mine, base ?? new Uint8Array(), online].map((bytes) => mergeableText(filepath, bytes));
  return ours == null || was == null || theirs == null ? null : mergeWithMarkers(was, ours, theirs, keep);
}

const treeOf = async (dir: string, cache: GitCache, oid: string): Promise<TreeEntry> => ({
  mode: "040000",
  path: "",
  type: "tree",
  oid: (await git.readCommit({ fs, dir, cache, oid })).commit.tree,
});

/**
 * The version both sides started from. Two drafts merged into each other
 * have several; those are merged into one first, as git does (where they
 * clash the first one stands in: both sides then differ from it, or agree).
 */
async function sharedStart(run: MergeRun, bases: string[]): Promise<Entry> {
  const { dir, cache } = run;
  let start = await treeOf(dir, cache, bases[0]!);
  for (const next of bases.slice(1)) {
    const older = (await git.findMergeBase({ fs, dir, cache, oids: [bases[0]!, next] })) as string[];
    const oid = await mergeFolder(
      { ...run, chosen: [], undecided: [] },
      "",
      start,
      older.length > 0 ? await sharedStart(run, older) : undefined,
      await treeOf(dir, cache, next),
    );
    start = { ...start, oid: oid ?? (await git.writeTree({ fs, dir, tree: [] })) };
  }
  return start;
}

/** The files both versions started from, as a tree; null when they share no history. */
export async function sharedTree(dir: string, cache: GitCache, ours: string, theirs: string): Promise<string | null> {
  const bases = (await git.findMergeBase({ fs, dir, cache, oids: [ours, theirs] })) as string[];
  if (bases.length === 0) return null;
  const run: MergeRun = { dir, cache, chosen: [], use: () => undefined, undecided: [], onStep: () => {} };
  return (await sharedStart(run, bases))!.oid;
}

/**
 * Merge version `theirs` into the open draft, per the module header, and put
 * the result on disk. Caller holds the repo lock, has saved unsaved work, and
 * passes its function-scoped object cache.
 *
 * Throws, with nothing in the book changed, when the two share no history (a
 * wrong online address must not splice two books: code `UnrelatedHistoriesError`),
 * when an object can't be read, and when a file changed on disk right as the
 * result was being written (code `CheckoutConflictError`).
 */
export async function convergeMerge(params: {
  dir: string;
  cache: GitCache;
  theirs: string;
  author: { name: string; email: string };
  /** What the author chose, file by file. */
  choices?: FileChoice[];
  message?: string;
  onStep?: (stage: string, data?: LogData) => void;
}): Promise<ConvergeResult> {
  const { dir, cache, theirs, author } = params;
  const step = params.onStep ?? (() => {});
  const ours = await git.resolveRef({ fs, dir, ref: "HEAD" });

  step("merge-base", { local: ours, fetched: theirs });
  const bases = (await git.findMergeBase({ fs, dir, cache, oids: [ours, theirs] })) as string[];
  if (bases.length === 0) {
    throw Object.assign(new Error("No common commits between local and online histories"), { code: "UnrelatedHistoriesError" });
  }
  if (bases.includes(theirs)) return { oid: ours, undecided: [] }; // the draft already has it

  const choices = new Map((params.choices ?? []).map((c) => [c.path, c]));
  let oid = theirs;
  // Nothing new here and nothing chosen: the draft simply moves up to it.
  if (choices.size > 0 || !bases.includes(ours)) {
    step("merge", { local: ours, fetched: theirs });
    const run: MergeRun = {
      dir,
      cache,
      chosen: [...choices.keys()],
      use: (filepath, mine, online) => {
        const choice = choices.get(filepath)!;
        return (mine?.oid ?? null) === choice.mine && (online?.oid ?? null) === choice.online ? choice.use : undefined;
      },
      undecided: [],
      onStep: step,
    };
    const [mine, start, online] = await Promise.all([treeOf(dir, cache, ours), sharedStart(run, bases), treeOf(dir, cache, theirs)]);
    const tree = (await mergeFolder(run, "", mine, start, online)) ?? (await git.writeTree({ fs, dir, tree: [] }));
    if (run.undecided.length > 0) return { oid: ours, undecided: run.undecided.sort() };
    oid = await git.commit({
      fs,
      dir,
      cache,
      tree,
      parent: [ours, theirs],
      message: params.message ?? CONVERGE_MERGE_MESSAGE,
      author,
      noUpdateBranch: true,
    });
  }
  step("checkout", { version: oid });
  await moveDraftToVersion(dir, cache, oid, "combine");
  step("merged-ref");
  return { oid, undecided: [] };
}

/** The files of version `into`, with each of `files` as version `from` has it (gone where it has none): a tree, for `saveTreeUnlocked`. */
export async function treeWithFilesFrom(dir: string, cache: GitCache, into: string, from: string, files: string[]): Promise<string> {
  const [ours, theirs] = await Promise.all([treeOf(dir, cache, into), treeOf(dir, cache, from)]);
  const run: MergeRun = { dir, cache, chosen: files, use: () => "online", undecided: [], onStep: () => {} };
  // `from` as the shared start: every file not named stays as `into` has it.
  return (await mergeFolder(run, "", ours, theirs, theirs)) ?? git.writeTree({ fs, dir, tree: [] });
}
