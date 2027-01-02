/**
 * converge-merge.ts — the ONE merge Gutterpress performs. It always succeeds.
 *
 * Owner ruling (2026-08-14): sync never asks and never blocks. When the local
 * copy and the online copy both changed, the merge CONVERGES with a fixed
 * policy instead of surfacing a chooser:
 *
 *   - Text passage edited on both sides → BOTH versions land in the one file,
 *     wrapped in standard git conflict markers (`<<<<<<< your version` /
 *     `=======` / `>>>>>>> online version`) — the format every tool
 *     understands, visible in the editor and loud in the preview until the
 *     writer blends them. This is exactly what `git merge` produces; we just
 *     don't stop the world over it.
 *   - Binary file changed on both sides (NUL-byte sniff — git's own test —
 *     plus `.svg`, which is text but whose XML markers would corrupt) → BOTH
 *     versions are kept, byte-exact, as two files: ours stays at `path`, the
 *     online one lands beside it at `path.online.<ext>`. Reported as
 *     {@link ConvergeResult.keptBothFiles} so the host can name the pair.
 *     Owner ruling: "we are fine with keeping both changes on a merge and
 *     calling them out for manual fixing."
 *   - Deleted on one side, edited on the other → the EDIT survives (a
 *     deletion is trivially re-doable; a lost edit is not).
 *   - Added on both sides with different content (isomorphic-git throws
 *     MergeNotSupportedError for this — no merge base to diff against) →
 *     same policy as binary: both versions kept, theirs as the `.online`
 *     sibling.
 *
 * WHY the two-phase shape (attempt → equalize → re-attempt) instead of
 * isomorphic-git's `abortOnConflict: false`: that mode writes the ENTIRE
 * merged tree to the working dir through a UTF-8 TextDecoder
 * (isomorphic-git 1.38.4 index.js:7981), corrupting every binary file in the
 * tree — committing from that state would commit the corruption. With
 * `abortOnConflict: true` (the default) a conflicted merge leaves the tree
 * and index COMPLETELY untouched, so we equalize the handful of
 * driver-unreachable cases (deletes, binaries, both-adds) with an ordinary
 * commit and re-run the merge, which is then clean by construction.
 *
 * THE WORKING TREE MOVES WHILE WE RUN. An author is typing into the same files
 * a background sync is merging, and the desktop editor's autosave lands 500 ms
 * after the last keystroke — so a write can arrive at any point between the
 * caller's snapshot-first commit and the checkout that ends this function.
 * Two rules keep that from costing a paragraph: commit anything already on
 * disk right before merging (so it merges rather than being overwritten), and
 * check out WITHOUT `force` (so a write that arrives later is left alone or
 * loudly refused, never silently replaced). Both are marked in the body.
 *
 * Used by `syncProject` — every sync.
 */
// Atomic writes for git metadata — see git-fs.ts. Drop-in for node:fs.
import { gitFs as fs } from "../git-fs.ts";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import git from "isomorphic-git";
// WHY diff3: the SAME tiny (~100-line, zero-dependency) module
// isomorphic-git's own default merge driver uses, so clean hunks merge
// byte-identically to a plain `git.merge`. Pinned exact in package.json.
import diff3Merge from "diff3";

// The keep-both sibling contract lives in the zero-import leaf so the
// markdown resolver and the merge-marker check can share it without
// pulling isomorphic-git in.
import { siblingPath } from "./sync-messages.ts";
// The marker labels live in their own zero-import leaf for the same reason:
// the merge-marker check and the markdown rule that renders a combined
// passage read them back, and all three must agree byte for byte.
import { ONLINE_VERSION_LABEL, TWO_VERSIONS_OPEN, YOUR_VERSION_LABEL } from "../two-versions-markers.ts";
import { versionsApart } from "../three-way.ts";

import {
  DEFAULT_BRANCH,
  hasPendingChanges,
  snapshotWorkingTreeUnlocked,
} from "../source-provider.ts";
import type { GitCache, KeptBothFile } from "./sync-types.ts";
import { errorLogData, resolveLogger, type LogData, type OperationLogger } from "./operation-log.ts";

export type { KeptBothFile };

/** Type guard exposing MergeConflictError's per-file payload. */
export function isMergeConflictError(
  e: unknown,
): e is {
  data: {
    filepaths: string[];
    bothModified: string[];
    deleteByUs: string[];
    deleteByTheirs: string[];
  };
} {
  return (e as { code?: string })?.code === "MergeConflictError";
}

/**
 * A non-forced `git.checkout` refused to overwrite working-tree files whose
 * content moved after we committed them. isomorphic-git detects this in its
 * analysis pass and throws BEFORE touching the tree, so the refusal is
 * atomic: nothing on disk has been written.
 */
export function isCheckoutConflict(e: unknown): boolean {
  return (e as { code?: string })?.code === "CheckoutConflictError";
}

export interface ConvergeResult {
  /** The branch tip after the merge (the merge commit, or the ff/no-op tip). */
  oid: string;
  /**
   * Files whose text now contains BOTH versions inside git conflict markers —
   * the writer should blend these. Empty when everything merged cleanly.
   */
  combinedFiles: string[];
  /** Files kept as a pair: ours at `path`, theirs at `onlinePath`. */
  keptBothFiles: KeptBothFile[];
}

// The three messages below are recorded VERBATIM in the book's history, so a
// writer sees them raw on github.com; the desktop's Version history timeline
// matches them as literal strings, every superseded spelling included (older
// history says "...with the online version" and "Kept both versions ...").
// Rename only with a matching timeline entry (docs/ux-design-contract.md,
// Vocabulary).
/** Snapshot message for the equalization commit (driver-unreachable cases). */
export const CONVERGE_PREPARE_MESSAGE =
  "Getting your changes ready to combine with the online copy's changes";
/** Snapshot message for the post-merge restore commit (kept-both/edits). */
export const CONVERGE_RESTORE_MESSAGE =
  "Kept both takes of the files that can't be combined";
/** The merge commit message. */
export const CONVERGE_MERGE_MESSAGE =
  "Combined your changes with the online copy's";
/** The same, when the other side is the Main draft (Get on a draft). */
export const COMBINE_MAIN_MESSAGE = "Combined the Main draft's changes into this draft";
/** The same, when the other side is a draft (Copy to the Main draft). */
export const COPY_DRAFT_MESSAGE = "Copied a draft's changes into the Main draft";

/**
 * Extensions the NUL-byte sniff below cannot catch but that conflict markers
 * would still destroy: SVG is plain text, so no NUL appears, yet `<<<<<<<`
 * lines make the XML unparseable. Every raster format carries NULs in its
 * header and is caught by the sniff, so this list stays at the one exception.
 */
export const MARKER_UNSAFE_EXT = /\.svg$/i;

/** Marker labels — author language, never git jargon (two-versions-markers.ts). */
const OUR_LABEL = YOUR_VERSION_LABEL;
const THEIR_LABEL = ONLINE_VERSION_LABEL;

/** NUL in a decoded string ⇒ the underlying bytes are binary (git's test). */
function stringLooksBinary(s: string): boolean {
  return s.includes("\u0000");
}


const LINEBREAKS = /^.*(\r?\n|$)/gm;

/**
 * diff3 merge that NEVER reports a conflict: clean hunks merge exactly like
 * git's default driver; clashing hunks keep BOTH versions inside standard
 * git conflict markers. Exported for tests.
 */
export function mergeWithMarkers(
  baseContent: string,
  ourContent: string,
  theirContent: string,
): string {
  const result = diff3Merge(
    ourContent.match(LINEBREAKS) ?? [],
    baseContent.match(LINEBREAKS) ?? [],
    theirContent.match(LINEBREAKS) ?? [],
  );
  // A side that ends the file without a line break would run into the
  // separator ("…last words=======") and leave a family nothing can read
  // back; every marker line stands on its own line.
  const onItsOwnLine = (lines: string[]): string => {
    const text = lines.join("");
    return text === "" || text.endsWith("\n") ? text : `${text}\n`;
  };
  let merged = "";
  for (const item of result) {
    if (item.ok) merged += item.ok.join("");
    if (item.conflict) {
      merged += `<<<<<<< ${OUR_LABEL}\n`;
      merged += onItsOwnLine(item.conflict.a);
      merged += `=======\n`;
      merged += onItsOwnLine(item.conflict.b);
      merged += `>>>>>>> ${THEIR_LABEL}\n`;
    }
  }
  return merged;
}

/** True when a combine left the file a passage to decide that it did not have before. */
export function leavesTwoTakes(before: string, merged: string): boolean {
  return merged.split(TWO_VERSIONS_OPEN).length > before.split(TWO_VERSIONS_OPEN).length;
}

/** Conflict lists name blobs that must exist. Preserve read errors instead of
 * silently skipping a file and reporting another conflict on the next attempt. */
async function readBlob(dir: string, cache: GitCache, oid: string, filepath: string) {
  return git.readBlob({ fs, dir, cache, oid, filepath });
}

async function writeTreeFile(dir: string, filepath: string, content: Uint8Array): Promise<void> {
  const abs = path.join(dir, filepath);
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, content);
}

/**
 * Paths ADDED (relative to the merge base) on BOTH sides with different
 * content — the case isomorphic-git's mergeTree cannot represent
 * (MergeNotSupportedError). Walks the two tip trees against the merge base.
 *
 * Returns null when the tips share NO merge base at all: that is the
 * unrelated-histories case (a wrong online address), and the caller must
 * rethrow rather than equalize — equalizing first would commit another
 * project's file contents into this book before the error surfaced.
 */
async function bothAddedPaths(
  dir: string,
  cache: GitCache,
  ourTip: string,
  theirTip: string,
  allowUnrelated: boolean,
): Promise<string[] | null> {
  const base = (await versionsApart(dir, cache, ourTip, theirTip)).shared;
  if (!base && !allowUnrelated) return null;
  const out: string[] = [];
  await git.walk({
    fs,
    dir,
    cache,
    trees: [
      git.TREE({ ref: ourTip }),
      git.TREE({ ref: theirTip }),
      ...(base ? [git.TREE({ ref: base })] : []),
    ],
    map: async (filepath, entries) => {
      if (filepath === ".") return true;
      const [ours, theirs, inBase] = entries;
      const types = await Promise.all(
        [ours, theirs, inBase].map((e) => (e ? e.type() : Promise.resolve(undefined))),
      );
      // Recurse into directories.
      if (types.some((t) => t === "tree")) return true;
      if (!ours || !theirs || inBase) return null;
      const [a, b] = await Promise.all([ours.oid(), theirs.oid()]);
      if (a !== b) out.push(filepath);
      return null;
    },
  });
  return out;
}

/**
 * Merge `theirs` into `branch` so that the merge ALWAYS lands, applying the
 * fixed converge policy documented in the module header. The working tree is
 * synced to the result. Caller holds the repo lock and passes its
 * function-scoped object cache.
 *
 * Throws only for genuinely unmergeable situations that the caller maps to a
 * plain error outcome (e.g. unrelated histories when `allowUnrelated` is
 * false — a wrong online address must not silently splice two books).
 */
export async function convergeMerge(params: {
  dir: string;
  cache: GitCache;
  branch: string;
  theirs: string;
  /**
   * The draft whose work `theirs` is, when it is not the online copy's. A file kept as a pair
   * and the version's message both say whose the other side was, so they need its name.
   */
  from?: string;
  author: { name: string; email: string };
  authorName?: string;
  authorEmail?: string;
  onStep?: (stage: string, data?: LogData) => void;
  logger?: OperationLogger;
}): Promise<ConvergeResult> {
  const { dir, cache, branch, theirs, author, from } = params;
  const combinedMessage = !from ? CONVERGE_MERGE_MESSAGE : from === DEFAULT_BRANCH ? COMBINE_MAIN_MESSAGE : COPY_DRAFT_MESSAGE;
  const step = params.onStep ?? (() => {});
  const logger = params.logger ?? resolveLogger(undefined, "sync");

  const snapshot = (message: string) =>
    snapshotWorkingTreeUnlocked({
      projectDir: dir,
      repoRoot: dir,
      message,
      authorName: params.authorName,
      authorEmail: params.authorEmail,
      // Share the merge's cache so the checkout below reads the index these
      // equalization commits wrote — see SnapshotOptions.cache.
      cache,
    });

  const ourTip = await git.resolveRef({ fs, dir, ref: branch });

  const combined = new Set<string>();
  const keptBothFiles: KeptBothFile[] = [];

  // The branch tip each merge attempt started from — the point the rollback
  // below returns to when the working tree moves under us mid-merge.
  let tipBeforeMerge = ourTip;
  const attempt = async () => {
    tipBeforeMerge = await git.resolveRef({ fs, dir, ref: branch });
    step("merge", { local: tipBeforeMerge, fetched: theirs });
    // Only work on both sides needs a merge, which reads the whole history.
    const apart = await versionsApart(dir, cache, tipBeforeMerge, theirs);
    if (!apart.theirs.length) return;
    if (!apart.ours.length) return git.writeRef({ fs, dir, ref: await git.expandRef({ fs, dir, ref: branch }), value: theirs, force: true });
    await git.merge({
      fs,
      dir,
      cache,
      ours: branch,
      theirs,
      author,
      message: combinedMessage,
      // Always false: syncProject merges two views of ONE history.
      allowUnrelatedHistories: false,
      // `path` is only the file's BASENAME (isomorphic-git never passes the
      // repo-relative path), so it can't be matched against the conflict
      // lists below, which carry full paths.
      mergeDriver: ({ contents, path: filepath }) => {
        const [base, ours, theirsContent] = contents as [string, string, string];
        if (
          MARKER_UNSAFE_EXT.test(filepath) ||
          stringLooksBinary(ours) ||
          stringLooksBinary(theirsContent) ||
          stringLooksBinary(base)
        ) {
          // Binary/image: markers would corrupt it and the driver's
          // string round-trip would garble the bytes — flag it unclean so
          // the merge aborts UNTOUCHED and the equalization pass below
          // settles it byte-exactly. The returned text is never committed.
          return { cleanMerge: false, mergedText: ours };
        }
        const mergedText = mergeWithMarkers(base, ours, theirsContent);
        if (leavesTwoTakes(ours, mergedText)) combined.add(filepath);
        return { cleanMerge: true, mergedText };
      },
    });
  };

  /**
   * Equalize the driver-unreachable clashes with an ordinary commit on OUR
   * side so the re-merge is clean, remembering what to restore afterwards
   * when the surviving content is not what the equalization wrote.
   */
  const postRestore: Array<{ path: string; bytes: Uint8Array }> = [];
  const equalize = async (paths: {
    binary: string[];
    deleteByUs: string[];
    deleteByTheirs: string[];
  }): Promise<void> => {
    step("equalize", { binary: paths.binary, deleteByUs: paths.deleteByUs, deleteByTheirs: paths.deleteByTheirs });
    for (const p of paths.binary) {
      step("read-conflict-blobs", { filepath: p });
      const [ourBlob, theirBlob] = await Promise.all([
        readBlob(dir, cache, ourTip, p),
        readBlob(dir, cache, theirs, p),
      ]);
      // Equalize to THEIR bytes (makes both sides identical → clean merge),
      // then after the merge put OUR bytes back at `p` and drop THEIR bytes
      // beside it as the `.online` sibling: a file that can't carry conflict
      // markers keeps both versions as two files instead. Never route binary
      // bytes through the string driver.
      step("write-conflict-file", { filepath: p });
      await writeTreeFile(dir, p, theirBlob.blob);
      const onlinePath = siblingPath(p, from?.replaceAll("/", "-") ?? "online");
      postRestore.push({ path: p, bytes: ourBlob.blob });
      postRestore.push({ path: onlinePath, bytes: theirBlob.blob });
      keptBothFiles.push({ path: p, onlinePath });
    }
    for (const p of paths.deleteByUs) {
      // We deleted it; the online copy edited it → the EDIT survives.
      step("read-conflict-blobs", { filepath: p });
      const theirBlob = await readBlob(dir, cache, theirs, p);
      step("write-conflict-file", { filepath: p });
      await writeTreeFile(dir, p, theirBlob.blob);
    }
    for (const p of paths.deleteByTheirs) {
      // We edited it; the online copy deleted it → agree to the deletion so
      // the merge is clean, then restore our EDIT right after it.
      step("read-conflict-blobs", { filepath: p });
      const ourBlob = await readBlob(dir, cache, ourTip, p);
      step("delete-conflict-file", { filepath: p });
      await unlink(path.join(dir, p)).catch((e: unknown) => {
        if ((e as NodeJS.ErrnoException)?.code !== "ENOENT") throw e;
      });
      postRestore.push({ path: p, bytes: ourBlob.blob });
    }
    step("snapshot-equalized");
    if (await hasPendingChanges(dir)) await snapshot(CONVERGE_PREPARE_MESSAGE);
  };

  try {
    await attempt();
  } catch (e) {
    if (isMergeConflictError(e)) {
      logger.info("merge", "resolving conflicts", errorLogData(e));
      // Text clashes were already converged by the driver (cleanMerge:true),
      // so ONLY binaries and delete-vs-edit remain in the lists —
      // `bothModified` is exactly the binaries, by repo-relative path.
      await equalize({
        binary: e.data.bothModified ?? [],
        deleteByUs: e.data.deleteByUs ?? [],
        deleteByTheirs: e.data.deleteByTheirs ?? [],
      });
      await attempt();
    } else if ((e as { code?: string })?.code === "MergeNotSupportedError") {
      // Added on both sides with different content — no merge base for the
      // driver to work from. Keep BOTH: ours stays at the path, theirs lands
      // at the `.online` sibling, same as any file markers would corrupt.
      // (null = truly unrelated histories → rethrow untouched.)
      step("merge-base");
      const added = await bothAddedPaths(
        dir,
        cache,
        ourTip,
        theirs,
        false,
      );
      if (added === null) {
        throw Object.assign(new Error("No common commits between local and online histories", { cause: e }), {
          code: "UnrelatedHistoriesError",
        });
      }
      if (added.length === 0) throw e; // unsupported merge, not unrelated histories
      await equalize({ binary: added, deleteByUs: [], deleteByTheirs: [] });
      await attempt();
    } else {
      throw e;
    }
  }

  // merge() moves the ref only — sync the working tree to the result.
  //
  // NOT `force: true`. A forced checkout rewrites every tracked file from the
  // merge result, including one an editor wrote to disk after we committed the
  // tree — and those bytes are in no commit, so forcing DESTROYS them (0.10.0
  // regression: the pre-0.10.0 pull returned early on an already-merged no-op
  // and never reached this line, so a solo author's every-2-minute auto-sync
  // never touched the tree; converging made the checkout unconditional).
  // Plain checkout instead: it leaves alone any file the merge did not change
  // (so a late edit simply survives, and the next snapshot commits it) and
  // REFUSES — before writing anything — on a file the merge changed that also
  // moved on disk. That refusal is handled below; it is never a silent
  // overwrite.
  step("checkout");
  try {
    await git.checkout({ fs, dir, cache, ref: branch, force: false });
  } catch (e) {
    if (!isCheckoutConflict(e)) throw e;
    // Something wrote to a merge-affected file in the few milliseconds between
    // the merge and this checkout. Put the branch back where the merge started
    // (the merge commit becomes unreferenced) so HEAD, the index and the
    // working tree stay consistent and the late edit stays on disk,
    // uncommitted. The caller reports a plain "try again"; the next sync
    // snapshots that edit first and converges it properly. Never force here —
    // "try again in two minutes" is always better than a lost paragraph.
    // `writeRef` does NOT expand a short name (it would create `.git/main`),
    // so expand it the way `git.merge` did when it moved the ref.
    logger.warn("checkout", "checkout refused; restoring branch", errorLogData(e));
    step("rollback", { local: tipBeforeMerge });
    await git.writeRef({
      fs,
      dir,
      ref: await git.expandRef({ fs, dir, ref: branch }),
      value: tipBeforeMerge,
      force: true,
    });
    step("checkout");
    throw e;
  }

  // Write the surviving content for the equalized-the-other-way files (our
  // binaries plus their `.online` siblings, edits that beat a deletion) as a
  // visible, honestly-labeled snapshot on top of the merge.
  if (postRestore.length > 0) {
    for (const r of postRestore) {
      step("restore-conflict-file", { filepath: r.path });
      await writeTreeFile(dir, r.path, r.bytes);
    }
    step("snapshot-restored");
    if (await hasPendingChanges(dir)) await snapshot(from ? combinedMessage : CONVERGE_RESTORE_MESSAGE);
  }

  step("merged-ref");
  return {
    oid: await git.resolveRef({ fs, dir, ref: branch }),
    combinedFiles: [...combined].sort(),
    keptBothFiles,
  };
}
