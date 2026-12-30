/**
 * version-changes.ts — the questions the Versions view and Book setup ask (#408), answered
 * from the book's own history with isomorphic-git (CLAUDE.md §7: nothing
 * shells out, nothing needs installing):
 *
 *   1. What did a version change? A walk over the version's tree and its
 *      parent's; each differing file gets a plain size hint
 *      ("3 paragraphs changed", "1 rule changed", "replaced") from a
 *      two-way diff of the two blobs. Asked for one version at a time (a
 *      card as it scrolls into view, or the one selected), never for a
 *      whole page. A history page says only whether each version is backed
 *      up online (an ancestor of the remote-tracking tip) or on this
 *      computer only.
 *   2. What is online, not yet on this computer? A fetch of the book's
 *      branch (refs only move; nothing is merged or checked out) and the
 *      commits the fetched tip has that the local tip does not, each with
 *      the files it changed.
 *   3. A version's files: one text file's two texts for the compare view —
 *      before and after the version, or the version beside the book as it
 *      is now; or the whole tree written to a folder for the preview to
 *      render read-only.
 *
 *   4. How does the book stand beside its online copy, or beside another
 *      draft? Every file that differs, what each side did to it, and which
 *      ones the author has to choose between.
 *
 * Shared by the desktop's vcs routes. Nothing here writes to the project.
 */
import path from "node:path";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import git, { type ReadCommitResult, type WalkerEntry } from "isomorphic-git";
import postcss from "postcss";
import { gitFs as fs } from "./git-fs.ts";
import { gitReadCache } from "./git-read-cache.ts";
import { detectProjectSource, syncRemoteFor } from "./project-source.ts";
import { EXTENSIONS_DIR, LEGACY_PLUGINS_DIR, VENDORED_NPM_DIR } from "./plugin-vendor.ts";
import { DEFAULT_BRANCH, gitScopeFor, isContained, nextInHistory, readRevisionRefs, startHistoryWalk, type SnapshotEntry } from "./source-provider.ts";
import { combineFiles, sharedTree } from "./remote-auth/converge-merge.ts";
import { currentBranchOrThrow, repoDirFor, resolveTransport } from "./remote-auth/transport.ts";
import { defaultGitHttp } from "./remote-auth/git-http.ts";
import { mainDraftVersionsMissing, refreshRemoteCopies } from "./remote-auth/sync.ts";
import type { HostCredential, TokenStore } from "./remote-auth/token-store.ts";
import { countChanged, diffSequences, textLines } from "./text-diff.ts";

export interface VersionFileChange {
  /** Repo-relative path, forward slashes. */
  path: string;
  kind: "added" | "removed" | "changed";
  /** Plain size hint: "3 paragraphs changed", "1 rule changed", "replaced", "added", "removed". */
  hint: string;
  /** Both sides are text, so the compare view can show them. */
  text: boolean;
}

export interface VersionChanges {
  files: VersionFileChange[];
  /** Changed files beyond the ones listed (the list is capped). */
  more: number;
}

/** A history entry and where it is kept. */
export interface VersionEntry extends SnapshotEntry {
  /** True = online too; false = on this computer only; null = no online copy to compare with. */
  backedUp: boolean | null;
}

/** A version in the online copy that this computer has not got, with the files it changed. */
export interface OnlineVersionEntry extends VersionEntry {
  changes: VersionFileChange[];
  /** Changed files beyond the ones listed. */
  moreChanges: number;
}

/**
 * What the online Main draft has that the open draft has not (#524): how many
 * versions, who made them, and when the newest was made. Only on a draft other
 * than the Main draft.
 */
export interface MainDraftAhead {
  count: number;
  authors: string[];
  latestAt: number;
}

/** How many changed files a version card lists before "and N more". */
export const VERSION_CHANGES_SHOWN = 8;

const decoder = new TextDecoder();

/** NUL in the first 8 KB ⇒ binary (git's own test). */
function looksBinary(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 8000);
  for (let i = 0; i < n; i++) if (bytes[i] === 0) return true;
  return false;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** Blank-line-separated blocks, trimmed — a prose paragraph, a heading, a list. */
function paragraphs(text: string): string[] {
  return text
    .split(/\r?\n[ \t]*\r?\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

/** Top-level rules and at-rules; mid-edit CSS that will not parse diffs by line. */
function cssRules(text: string): string[] {
  try {
    return postcss
      .parse(text)
      .nodes.map((node) => node.toString().trim())
      .filter((rule) => rule.length > 0);
  } catch {
    return textLines(text);
  }
}

/** The size hint for a text file that changed between two versions. */
export function changeHint(filepath: string, before: string, after: string): string {
  const ext = path.extname(filepath).toLowerCase();
  let count: number;
  let unit: string;
  if (ext === ".md" || ext === ".markdown") {
    count = countChanged(diffSequences(paragraphs(before), paragraphs(after)));
    unit = "paragraph";
  } else if (ext === ".css") {
    count = countChanged(diffSequences(cssRules(before), cssRules(after)));
    unit = "rule";
  } else {
    count = countChanged(diffSequences(textLines(before), textLines(after)));
    unit = "line";
  }
  // Only spacing or line endings moved: nothing a reader would count.
  return count > 0 ? `${plural(count, unit)} changed` : "changed";
}

/** One file's change between two of its states (either side missing: added or removed). */
function describeChange(filepath: string, before: Uint8Array | undefined, now: Uint8Array | undefined): VersionFileChange {
  if (!before) return { path: filepath, kind: "added", hint: "added", text: !!now && !looksBinary(now) };
  if (!now) return { path: filepath, kind: "removed", hint: "removed", text: !looksBinary(before) };
  if (looksBinary(now) || looksBinary(before)) return { path: filepath, kind: "changed", hint: "replaced", text: false };
  return { path: filepath, kind: "changed", hint: changeHint(filepath, decoder.decode(before), decoder.decode(now)), text: true };
}

/**
 * The files version `oid` of the book changed against its first parent
 * (every file, for a version with no parent), sorted by path and capped to
 * {@link VERSION_CHANGES_SHOWN}.
 */
export async function listVersionChanges(projectDir: string, oid: string): Promise<VersionChanges> {
  const dir = await repoDirFor(projectDir);
  return changesOf(dir, await gitReadCache(dir), oid);
}

/** How many versions' changes {@link changesOf} remembers. */
const CHANGES_REMEMBERED = 500;
/**
 * Versions' changes already worked out, by commit id. A commit id names the
 * version's tree and its parent, so its changes never change; the oldest is
 * forgotten first.
 */
const changesById = new Map<string, VersionChanges>();

/** {@link listVersionChanges} in repository `dir`, sharing `cache` with the caller's other reads. */
async function changesOf(dir: string, cache: object, oid: string): Promise<VersionChanges> {
  const known = changesById.get(oid);
  if (known) return known;
  const changes = await workOutChanges(dir, cache, oid);
  changesById.set(oid, changes);
  if (changesById.size > CHANGES_REMEMBERED) changesById.delete(changesById.keys().next().value!);
  return changes;
}

async function workOutChanges(dir: string, cache: object, oid: string): Promise<VersionChanges> {
  const parent = (await git.readCommit({ fs, dir, cache, oid })).commit.parent[0] ?? null;
  const found: VersionFileChange[] = [];
  await git.walk({
    fs,
    dir,
    cache,
    trees: [git.TREE({ ref: oid }), ...(parent ? [git.TREE({ ref: parent })] : [])],
    map: async (filepath: string, entries: Array<WalkerEntry | null>) => {
      if (filepath === ".") return true;
      const now = entries[0] ?? null;
      const before = entries[1] ?? null;
      const types = await Promise.all([now, before].map((e) => (e ? e.type() : Promise.resolve(undefined))));
      // Recurse into directories; anything that is neither file nor directory
      // (a submodule) has no versions to compare.
      if (types.some((t) => t === "tree")) return true;
      if (types.some((t) => t !== undefined && t !== "blob")) return null;
      const [nowOid, beforeOid] = await Promise.all([now?.oid(), before?.oid()]);
      if (nowOid === beforeOid) return null;
      const [nowBytes, beforeBytes] = await Promise.all([now?.content(), before?.content()]);
      found.push(describeChange(filepath, beforeBytes || undefined, nowBytes || undefined));
      return null;
    },
  });
  found.sort((a, b) => a.path.localeCompare(b.path));
  return {
    files: found.slice(0, VERSION_CHANGES_SHOWN),
    more: Math.max(0, found.length - VERSION_CHANGES_SHOWN),
  };
}

function toEntry(c: { oid: string; commit: { message: string; author: { timestamp: number; name: string } } }): SnapshotEntry {
  return {
    id: c.oid,
    message: c.commit.message.trim(),
    timestamp: c.commit.author.timestamp * 1000,
    author: c.commit.author.name,
  };
}

async function resolveOrNull(dir: string, ref: string): Promise<string | null> {
  try {
    return await git.resolveRef({ fs, dir, ref });
  } catch {
    return null;
  }
}

/** The last tip of the book's branch (or of `revision`) this copy fetched or pushed, if it has an online copy. */
async function trackingTip(dir: string, revision?: string): Promise<string | null> {
  const remote = await syncRemoteFor(dir);
  if (!remote) return null;
  let branch: string;
  try {
    branch = revision ?? (await currentBranchOrThrow(dir));
  } catch {
    return null;
  }
  return resolveOrNull(dir, `refs/remotes/${remote.remote}/${branch}`);
}

/**
 * A history page (the open revision's, or `revision`'s) with whether each
 * version is backed up: whether it is the online tip or one of its earlier
 * versions. The versions share ONE breadth-first walk back from the tip, step for step the walk
 * `git.isDescendent` makes (a shallow commit's parents are not followed; a
 * missing object ends the walk, and a version not reached by then is not
 * backed up): asking `isDescendent` once per version walked the whole history
 * again for every version on this computer only.
 */
export async function describeVersions(projectDir: string, entries: SnapshotEntry[], revision?: string): Promise<VersionEntry[]> {
  const dir = await repoDirFor(projectDir);
  const tip = await trackingTip(dir, revision);
  if (!tip) return entries.map((entry) => ({ ...entry, backedUp: null }));
  const cache = await gitReadCache(dir);
  const shallow = await readFile(path.join(dir, ".git", "shallow"), "utf8").catch(() => "");
  /** The tip and every parent of a commit walked so far. */
  const reached = new Set([tip]);
  const queued = new Set<string>();
  const queue = [tip];
  const out: VersionEntry[] = [];
  for (const entry of entries) {
    try {
      while (!reached.has(entry.id) && queue.length > 0) {
        const oid = queue.shift()!;
        const { commit } = await git.readCommit({ fs, dir, cache, oid });
        for (const parent of commit.parent) reached.add(parent);
        if (shallow.includes(oid)) continue;
        for (const parent of commit.parent) {
          if (queued.has(parent)) continue;
          queued.add(parent);
          queue.push(parent);
        }
      }
    } catch {
      queue.length = 0;
    }
    out.push({ ...entry, backedUp: reached.has(entry.id) });
  }
  return out;
}

/**
 * How much earlier than a version it builds on a version `baseOid` has may be
 * dated (a clock behind) for {@link commitsAhead} to stay exact: the walk goes
 * this much further back on that side than the oldest version it lists.
 */
const CLOCK_SKEW_SECONDS = 10 * 60;

/**
 * The commits reachable from `fromOid` that `baseOid`'s history does not
 * have (`git rev-list fromOid ^baseOid`), each once, newest first in the
 * order Version history lists versions, up to `limit`. None when the two
 * share no history: that is another book's online copy, which Sync refuses.
 *
 * One walk back from both tips, newest commit time first (#477). What
 * `baseOid` reaches is marked, and a marked commit marks its parents, even
 * ones already walked: a commit both tips reach is never listed, by whatever
 * path `fromOid` reaches it (a criss-cross merge has two merge bases). The
 * walk goes on while an unmarked commit is queued, so a version dated before
 * the commits it builds on (a collaborator's clock behind) is still found;
 * then until every marked commit queued is {@link CLOCK_SKEW_SECONDS} older
 * than the oldest version listed.
 */
export async function commitsAhead(
  dir: string,
  fromOid: string,
  baseOid: string,
  cache: Record<string, unknown> = {},
  limit = 100,
): Promise<SnapshotEntry[]> {
  if (fromOid === baseOid) return [];
  const walk = await startHistoryWalk(dir, cache, [baseOid, fromOid]);
  /** Reached from `baseOid`: marked. */
  const local = new Set([baseOid]);
  /** Reached from `fromOid` through unmarked commits. */
  const online = new Set([fromOid]);
  /** Each walked commit's parents, to mark through it later. */
  const parentsOf = new Map<string, string[]>();
  /** Walked while unmarked, in walk order; marked later if `baseOid` reaches them after all. */
  const listed: ReadCommitResult[] = [];
  let shared = false;
  const mark = (oid: string): void => {
    const stack = [oid];
    for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
      if (local.has(next)) continue;
      local.add(next);
      if (online.has(next)) shared = true;
      stack.push(...(parentsOf.get(next) ?? []));
    }
  };
  const firstAhead = (): ReadCommitResult[] => {
    const out: ReadCommitResult[] = [];
    for (const c of listed) {
      if (out.length === limit) break;
      if (!local.has(c.oid)) out.push(c);
    }
    return out;
  };
  const time = (c: ReadCommitResult): number => c.commit.committer.timestamp;
  for (;;) {
    const searching = walk.tips.some((c) => !local.has(c.oid));
    if (!searching || (shared && listed.length >= limit)) {
      const shown = firstAhead();
      if (!searching || shown.length === limit) {
        const oldest = Math.min(...shown.map(time));
        const newestMarked = walk.tips.findLast((c) => local.has(c.oid));
        if (!newestMarked || time(newestMarked) < oldest - CLOCK_SKEW_SECONDS) break;
      }
    }
    // One at a time: how far back the walk goes depends on what it finds.
    const c = await nextInHistory(dir, walk, cache, 1);
    if (!c) break;
    const parents = walk.shallow.has(c.oid) ? [] : c.commit.parent;
    parentsOf.set(c.oid, parents);
    if (local.has(c.oid)) {
      for (const p of parents) mark(p);
      continue;
    }
    listed.push(c);
    for (const p of parents) {
      online.add(p);
      if (local.has(p)) shared = true;
    }
  }
  return shared ? firstAhead().map(toEntry) : [];
}

/**
 * What is online that this computer has not got: check the online copy (the
 * same all-branch fetch the revision list makes, shared with it inside
 * `maxAgeMs` — so opening Version history right after the revisions card costs
 * no second round trip), then describe the commits this computer has not got,
 * each with the files it changed. Writes remote-tracking refs only — no merge,
 * no checkout, safe on a dirty tree. Quiet on every failure, reporting why,
 * like `checkRemoteUpdates`.
 */
export async function listOnlineVersions(options: {
  projectDir: string;
  credential?: HostCredential;
  tokenStore?: TokenStore;
  httpClient?: typeof defaultGitHttp;
  /** Reuse an online check made within this many ms (default 0: always ask). */
  maxAgeMs?: number;
}): Promise<{
  entries: OnlineVersionEntry[];
  /** On a draft other than the Main draft: what the online Main draft has that this draft has not. */
  mainDraft?: MainDraftAhead;
  reason?: "no-remote" | "auth" | "not-found" | "offline";
  checkedAt?: string | null;
}> {
  const checked = await refreshRemoteCopies({
    projectDir: options.projectDir,
    ...(options.credential ? { credential: options.credential } : {}),
    ...(options.tokenStore ? { tokenStore: options.tokenStore } : {}),
    ...(options.httpClient ? { httpClient: options.httpClient } : {}),
    ...(options.maxAgeMs ? { maxAgeMs: options.maxAgeMs } : {}),
  });
  if (!checked.refreshed) {
    return { entries: [], ...(checked.reason ? { reason: checked.reason } : {}), checkedAt: checked.checkedAt };
  }
  try {
    const dir = await repoDirFor(options.projectDir);
    const transport = await resolveTransport(dir, {
      ...(options.credential ? { credential: options.credential } : {}),
      ...(options.tokenStore ? { tokenStore: options.tokenStore } : {}),
    });
    const branch = await currentBranchOrThrow(dir);
    const cache = await gitReadCache(dir);
    const tip = await resolveOrNull(dir, `refs/remotes/${transport.remote}/${branch}`);
    const local = await resolveOrNull(dir, branch);
    if (!local) return { entries: [], checkedAt: checked.checkedAt };
    const entries: OnlineVersionEntry[] = [];
    for (const entry of tip ? await commitsAhead(dir, tip, local, cache) : []) {
      const { files, more } = await changesOf(dir, cache, entry.id);
      entries.push({ ...entry, backedUp: true, changes: files, moreChanges: more });
    }
    const mainDraft = await mainDraftAhead(dir, transport.remote, branch, local, cache);
    return { entries, ...(mainDraft ? { mainDraft } : {}), checkedAt: checked.checkedAt };
  } catch {
    return { entries: [], reason: "offline", checkedAt: checked.checkedAt };
  }
}

/**
 * On a draft other than the Main draft: what the online Main draft has that
 * this draft has not, counted as the status bar counts it (no merge versions,
 * nothing when bringing it in would change no file). The same all-branch check
 * brought it in, so no fetch.
 */
async function mainDraftAhead(dir: string, remote: string, branch: string, local: string, cache: Record<string, unknown>): Promise<MainDraftAhead | undefined> {
  const mainTip = branch === DEFAULT_BRANCH ? null : await resolveOrNull(dir, `refs/remotes/${remote}/${DEFAULT_BRANCH}`);
  const fromMain = (await mainDraftVersionsMissing(dir, mainTip, local, cache)).map(toEntry);
  return fromMain.length
    ? {
        count: fromMain.length,
        authors: [...new Set(fromMain.map((e) => e.author).filter((a): a is string => !!a))],
        latestAt: Math.max(...fromMain.map((e) => e.timestamp)),
      }
    : undefined;
}

/** What the open draft is set beside: its own online copy, or another draft (`online`: as the online copy has it). */
export interface OtherSide {
  draft?: string;
  online?: boolean;
}

/** What one side did to a file since both sides had the same one. */
export interface SideChange {
  kind: VersionFileChange["kind"];
  hint: string;
}

/** A file that differs between this computer and the other side. */
export interface ReviewFile {
  path: string;
  /** What changed here, versions and unsaved work together; absent when nothing did. */
  mine?: SideChange;
  /** What changed on the other side, and who did it last, when, and that version's note. */
  theirs?: SideChange & { author?: string; at?: number; message?: string };
  /**
   * Both sides changed it in the same place, so the author has to choose: how
   * many passages, or 0 when the file can only be taken whole (a picture).
   */
  clash?: number;
  /** Both sides are text, so the compare view can show them. */
  text: boolean;
  /** The file's content on each side as compared, for a `FileChoice`; null where that side has none. */
  ids: { mine: string | null; theirs: string | null };
}

/** This computer beside the online copy, by file. */
export interface OnlineReview {
  /** null when this draft has never been sent, so all of it goes. */
  files: ReviewFile[] | null;
  /** On a draft other than the Main draft: what the online Main draft has that this draft has not. */
  mainDraft?: MainDraftAhead;
  reason?: "no-remote" | "auth" | "not-found" | "offline";
  checkedAt?: string | null;
}

/**
 * What would be sent, what would come in and what the author has to choose,
 * file by file: check the online copy (the same check `listOnlineVersions`
 * makes, shared within `maxAgeMs`), then compare the files on disk now and the
 * online tip, each with the last version both have. Writes remote-tracking refs
 * only. Quiet on every failure, reporting why; an online copy it can't reach
 * is compared as it was last read, so what waits to go is still listed.
 */
export async function reviewOnline(options: {
  projectDir: string;
  credential?: HostCredential;
  tokenStore?: TokenStore;
  httpClient?: typeof defaultGitHttp;
  maxAgeMs?: number;
}): Promise<OnlineReview> {
  const checked = await refreshRemoteCopies({
    projectDir: options.projectDir,
    ...(options.credential ? { credential: options.credential } : {}),
    ...(options.tokenStore ? { tokenStore: options.tokenStore } : {}),
    ...(options.httpClient ? { httpClient: options.httpClient } : {}),
    ...(options.maxAgeMs ? { maxAgeMs: options.maxAgeMs } : {}),
  });
  // Not reached just now: compared with the online copy as last read, and says why.
  const why = !checked.refreshed && checked.reason ? { reason: checked.reason } : {};
  const empty = { files: [], checkedAt: checked.checkedAt, ...why };
  try {
    const dir = await repoDirFor(options.projectDir);
    const { remote } = await resolveTransport(dir, {
      ...(options.credential ? { credential: options.credential } : {}),
      ...(options.tokenStore ? { tokenStore: options.tokenStore } : {}),
    });
    const branch = await currentBranchOrThrow(dir);
    const local = await resolveOrNull(dir, branch);
    if (!local) return empty;
    const mainDraft = await mainDraftAhead(dir, remote, branch, local, await gitReadCache(dir));
    const tip = await otherTip(dir, {});
    return {
      files: tip ? await reviewWith(options.projectDir, dir, local, tip) : null,
      ...(mainDraft ? { mainDraft } : {}),
      checkedAt: checked.checkedAt,
      ...why,
    };
  } catch {
    return { ...empty, reason: checked.reason ?? "offline" };
  }
}

/** What bringing another draft into the open one would do, file by file. Reads this computer only. */
export async function reviewDraft(projectDir: string, other: { draft: string; online?: boolean }): Promise<ReviewFile[]> {
  const dir = await repoDirFor(projectDir);
  const tip = await otherTip(dir, other);
  if (!tip) throw new Error(`Couldn't find a draft named "${other.draft}". It may have been renamed or deleted.`);
  const here = await git.resolveRef({ fs, dir, ref: "HEAD" });
  return ((await reviewWith(projectDir, dir, here, tip)) ?? []).filter((f) => f.theirs);
}

/**
 * The other side's version. A draft kept both here and online is taken from
 * online when that has everything here, else from here.
 */
export async function otherTip(dir: string, other: OtherSide): Promise<string | null> {
  if (!other.draft) return trackingTip(dir);
  const refs = await readRevisionRefs(dir);
  const online = refs.online.get(other.draft) ?? null;
  const here = refs.local.get(other.draft);
  if (!here || other.online) return online;
  return online && (await isContained(dir, here, online, await gitReadCache(dir))) ? online : here;
}

/** The book's files that differ between disk and version `theirs`, given the open draft's version; null when the two share none. */
async function reviewWith(projectDir: string, dir: string, mine: string, theirs: string): Promise<ReviewFile[] | null> {
  const cache = await gitReadCache(dir);
  const shared = await sharedTree(dir, cache, mine, theirs);
  if (!shared) return null;
  const book = await bookScope(projectDir);
  const found: ReviewFile[] = [];
  await git.walk({
    fs,
    dir,
    cache,
    trees: [git.TREE({ ref: shared }), git.WORKDIR(), git.TREE({ ref: theirs })],
    map: async (filepath: string, [was, here, there]: Array<WalkerEntry | null>) => {
      if (filepath === ".") return true;
      if (filepath === ".git") return null;
      if (!was && !there && (await git.isIgnored({ fs, dir, filepath }))) return null;
      const types = await Promise.all([was, here, there].map((e) => (e ? e.type() : Promise.resolve(undefined))));
      if (types.some((t) => t === "tree")) return true;
      if (types.some((t) => t !== undefined && t !== "blob")) return null;
      const [before, now, then] = await Promise.all([was?.oid(), here?.oid(), there?.oid()]);
      const both = now !== before && then !== before;
      if (now === then || (now === before && then === before)) return null;
      // Outside the open book, or written by the app: shown only when it holds a decision everything waits for.
      const inBook = filepath.startsWith(book.prefix) && !book.skip.some((p) => filepath.startsWith(p));
      if (!inBook && !both) return null;
      const [beforeBytes, mineBytes, theirBytes] = await Promise.all([was?.content(), here?.content(), there?.content()]);
      let clash: number | undefined;
      if (both && mineBytes && theirBytes) {
        const combined = combineFiles(filepath, mineBytes, beforeBytes || null, theirBytes);
        if (!combined) clash = 0;
        else if (combined.clashes > 0) clash = combined.clashes;
      }
      if (!inBook && clash === undefined) return null;
      const side = (bytes: Uint8Array | void | undefined) => {
        const { kind, hint } = describeChange(filepath, beforeBytes || undefined, bytes || undefined);
        return { kind, hint };
      };
      found.push({
        path: filepath,
        ...(now !== before ? { mine: side(mineBytes) } : {}),
        ...(then !== before ? { theirs: side(theirBytes) } : {}),
        ...(clash === undefined ? {} : { clash }),
        text: [mineBytes, theirBytes].every((b) => !b || !looksBinary(b)),
        ids: { mine: now ?? null, theirs: then ?? null },
      });
      return null;
    },
  });
  // Who changed each file last over there: the newest version not here that changed it.
  const changedBy = new Map<string, SnapshotEntry>();
  if (found.some((f) => f.theirs)) {
    for (const entry of await commitsAhead(dir, theirs, mine, cache)) {
      for (const f of (await changesOf(dir, cache, entry.id)).files) if (!changedBy.has(f.path)) changedBy.set(f.path, entry);
    }
  }
  for (const f of found) {
    const by = f.theirs && changedBy.get(f.path);
    if (by) Object.assign(f.theirs!, { ...(by.author ? { author: by.author } : {}), at: by.timestamp, message: by.message });
  }
  return found.sort((a, b) => a.path.localeCompare(b.path));
}

/** The open book's folder inside the repository (its prefix) and the app-written folders in it. */
async function bookScope(projectDir: string): Promise<{ prefix: string; skip: string[] }> {
  const source = await detectProjectSource(projectDir);
  const subPath = source.type === "local-git-folder" ? source.subPath || "" : "";
  const prefix = subPath ? `${subPath.replace(/\/+$/, "")}/` : "";
  return { prefix, skip: [EXTENSIONS_DIR, LEGACY_PLUGINS_DIR].map((d) => `${prefix}${d}/${VENDORED_NPM_DIR}/`) };
}

/**
 * One file as each side has it (empty where there is no such file). When both
 * changed it, `combined` is one text with everything that combines by itself in
 * place, and each passage both changed as two takes between markers.
 */
export async function reviewFile(
  projectDir: string,
  filepath: string,
  other: OtherSide = {},
): Promise<{ binary: true } | { binary: false; mine: string; theirs: string; combined?: string }> {
  assertRepoRelative(filepath);
  const dir = await repoDirFor(projectDir);
  const tip = await otherTip(dir, other);
  const shared = tip && (await sharedTree(dir, await gitReadCache(dir), await git.resolveRef({ fs, dir, ref: "HEAD" }), tip));
  const [before, mine, theirs] = await Promise.all([
    shared ? blobOrNull(dir, shared, filepath) : null,
    fileOnDisk(dir, filepath),
    tip ? blobOrNull(dir, tip, filepath) : null,
  ]);
  if ([mine, theirs].some((b) => b && looksBinary(b))) return { binary: true };
  const text = (b: Uint8Array | null) => (b ? decoder.decode(b) : "");
  const texts = { binary: false as const, mine: text(mine), theirs: text(theirs) };
  if (!mine || !theirs || text(before) === texts.mine || text(before) === texts.theirs) return texts;
  const combined = combineFiles(filepath, mine, before, theirs);
  return combined ? { ...texts, combined: combined.text } : texts;
}

/** A file's bytes on this computer (`mine`) or on the other side, or null where there is no such file: a picture to look at. */
export async function readReviewFile(projectDir: string, filepath: string, side: "mine" | "theirs", other: OtherSide = {}): Promise<Uint8Array | null> {
  assertRepoRelative(filepath);
  const dir = await repoDirFor(projectDir);
  if (side === "mine") return fileOnDisk(dir, filepath);
  const tip = await otherTip(dir, other);
  return tip ? blobOrNull(dir, tip, filepath) : null;
}

async function fileOnDisk(dir: string, filepath: string): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await readFile(path.join(dir, filepath)));
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code !== "ENOENT") throw e;
    return null;
  }
}

function assertRepoRelative(filepath: string): void {
  if (path.isAbsolute(filepath) || filepath.split(/[\\/]/).includes("..")) {
    throw new Error("A file path inside the book is required");
  }
}

/** What a file comparison is against: the version before it, or the book as it is now. */
export type CompareBase = "previous" | "current";

/** The file at commit `oid`, or null where that version has no such file. */
async function blobOrNull(dir: string, oid: string, filepath: string): Promise<Uint8Array | null> {
  try {
    return (await git.readBlob({ fs, dir, cache: await gitReadCache(dir), oid, filepath })).blob;
  } catch (e) {
    if ((e as { code?: string })?.code !== "NotFoundError") throw e;
    return null;
  }
}

/**
 * One file's two texts for the compare view, which diffs them itself.
 * `base: "previous"` (the default) is what version `id` changed: the file in
 * its first parent beside the file at `id` — the comparison the version's
 * changed-files list counts. `"current"` is the file at `id` beside the file
 * as it is on disk now. A side with no such file (added, removed, or the
 * first version) is empty. `binary` when either side is not text.
 */
export async function compareVersionFile(
  projectDir: string,
  id: string,
  filepath: string,
  base: CompareBase = "previous",
): Promise<{ binary: true } | { binary: false; before: string; after: string }> {
  assertRepoRelative(filepath);
  const dir = await repoDirFor(projectDir);
  const atVersion = await blobOrNull(dir, id, filepath);
  let beforeBytes: Uint8Array | null;
  let afterBytes: Uint8Array | null;
  if (base === "current") {
    beforeBytes = atVersion;
    afterBytes = await fileOnDisk(dir, filepath);
  } else {
    const parent = (await git.readCommit({ fs, dir, cache: await gitReadCache(dir), oid: id })).commit.parent[0];
    beforeBytes = parent ? await blobOrNull(dir, parent, filepath) : null;
    afterBytes = atVersion;
  }
  if ((beforeBytes && looksBinary(beforeBytes)) || (afterBytes && looksBinary(afterBytes))) return { binary: true };
  return {
    binary: false,
    before: beforeBytes ? decoder.decode(beforeBytes) : "",
    after: afterBytes ? decoder.decode(afterBytes) : "",
  };
}

/**
 * Write every file of version `id` under `destDir` (the whole repository
 * tree, so a book inside a larger repository still finds its shared
 * stylesheets) and return the folder the preview should render — the
 * book's own subfolder of it.
 */
export async function exportVersionTree(
  projectDir: string,
  id: string,
  destDir: string,
): Promise<{ inputDir: string }> {
  const source = await detectProjectSource(projectDir);
  const dir = source.type === "local-git-folder" ? gitScopeFor(source) : projectDir;
  const subPath = source.type === "local-git-folder" ? source.subPath || "" : "";
  await git.walk({
    fs,
    dir,
    cache: await gitReadCache(dir),
    trees: [git.TREE({ ref: id })],
    map: async (filepath: string, entries: Array<WalkerEntry | null>) => {
      if (filepath === ".") return true;
      const entry = entries[0];
      if (!entry) return null;
      const type = await entry.type();
      if (type === "tree") return true;
      if (type !== "blob") return null;
      const content = await entry.content();
      if (!content) return null;
      const abs = path.join(destDir, filepath);
      await mkdir(path.dirname(abs), { recursive: true });
      await writeFile(abs, content);
      return null;
    },
  });
  return { inputDir: path.join(destDir, subPath) };
}
