/**
 * version-changes.ts — the Versions view's three questions (#408), answered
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
import { DEFAULT_BRANCH, gitScopeFor, nextInHistory, startHistoryWalk, type SnapshotEntry } from "./source-provider.ts";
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

/** The last tip of the book's branch this copy fetched or pushed, if it has an online copy. */
async function trackingTip(dir: string): Promise<string | null> {
  const remote = await syncRemoteFor(dir);
  if (!remote) return null;
  let branch: string;
  try {
    branch = await currentBranchOrThrow(dir);
  } catch {
    return null;
  }
  return resolveOrNull(dir, `refs/remotes/${remote.remote}/${branch}`);
}

/**
 * A history page with whether each version is backed up: whether it is the
 * online tip or one of its earlier versions. Versions come newest-first, and
 * everything older than the first backed-up one is backed up too. The rest
 * share ONE breadth-first walk back from the tip, step for step the walk
 * `git.isDescendent` makes (a shallow commit's parents are not followed; a
 * missing object ends the walk, and a version not reached by then is not
 * backed up): asking `isDescendent` once per version walked the whole history
 * again for every version on this computer only.
 */
export async function describeVersions(projectDir: string, entries: SnapshotEntry[]): Promise<VersionEntry[]> {
  const dir = await repoDirFor(projectDir);
  const tip = await trackingTip(dir);
  if (!tip) return entries.map((entry) => ({ ...entry, backedUp: null }));
  const cache = await gitReadCache(dir);
  const shallow = await readFile(path.join(dir, ".git", "shallow"), "utf8").catch(() => "");
  /** The tip and every parent of a commit walked so far. */
  const reached = new Set([tip]);
  const queued = new Set<string>();
  const queue = [tip];
  const out: VersionEntry[] = [];
  let olderAreBackedUp = false;
  for (const entry of entries) {
    try {
      while (!olderAreBackedUp && !reached.has(entry.id) && queue.length > 0) {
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
    const backedUp = olderAreBackedUp || reached.has(entry.id);
    if (backedUp) olderAreBackedUp = true;
    out.push({ ...entry, backedUp });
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

/** A file changed on one side of the online copy; online, who changed it there last, when, and that version's note. */
export interface ComparedFile extends VersionFileChange {
  author?: string;
  at?: number;
  message?: string;
}

/** This computer beside the online copy, by file. */
export interface OnlineComparison {
  /**
   * Files changed on this computer since the last version it shares with the
   * online copy: versions not sent yet and edits not in a version, together.
   * null when this draft has never been sent, so all of it goes.
   */
  here: ComparedFile[] | null;
  /** Files changed online since that version, newest change's author first-hand. */
  online: ComparedFile[];
  /** On a draft other than the Main draft: what the online Main draft has that this draft has not. */
  mainDraft?: MainDraftAhead;
  reason?: "no-remote" | "auth" | "not-found" | "offline";
  checkedAt?: string | null;
}

/**
 * What would be sent and what would come in, file by file: check the online
 * copy (the same check `listOnlineVersions` makes, shared within `maxAgeMs`),
 * find the last version both sides share, and compare the book's files there
 * with the files on disk now and with the online tip. Writes remote-tracking
 * refs only. Quiet on every failure, reporting why.
 */
export async function compareWithOnline(options: {
  projectDir: string;
  credential?: HostCredential;
  tokenStore?: TokenStore;
  httpClient?: typeof defaultGitHttp;
  maxAgeMs?: number;
}): Promise<OnlineComparison> {
  const checked = await refreshRemoteCopies({
    projectDir: options.projectDir,
    ...(options.credential ? { credential: options.credential } : {}),
    ...(options.tokenStore ? { tokenStore: options.tokenStore } : {}),
    ...(options.httpClient ? { httpClient: options.httpClient } : {}),
    ...(options.maxAgeMs ? { maxAgeMs: options.maxAgeMs } : {}),
  });
  const empty = { here: [], online: [], checkedAt: checked.checkedAt };
  if (!checked.refreshed) return { ...empty, ...(checked.reason ? { reason: checked.reason } : {}) };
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
    if (!local) return empty;
    const mainDraft = await mainDraftAhead(dir, transport.remote, branch, local, cache);
    const withMain = mainDraft ? { mainDraft } : {};
    const base = tip ? ((await git.findMergeBase({ fs, dir, cache, oids: [local, tip] })) as string[])[0] : undefined;
    if (!tip || !base) return { ...empty, here: null, ...withMain };
    const book = await bookScope(options.projectDir);
    const here = await changedFiles(dir, cache, base, null, book);
    const online = base === tip ? [] : await changedFiles(dir, cache, base, tip, book);
    // Who changed each online file last: the newest version not here that changed it.
    const changedBy = new Map<string, SnapshotEntry>();
    for (const entry of await commitsAhead(dir, tip, local, cache)) {
      for (const f of (await changesOf(dir, cache, entry.id)).files) if (!changedBy.has(f.path)) changedBy.set(f.path, entry);
    }
    return {
      here,
      online: online.map((f) => {
        const by = changedBy.get(f.path);
        return by ? { ...f, ...(by.author ? { author: by.author } : {}), at: by.timestamp, message: by.message } : f;
      }),
      ...withMain,
      checkedAt: checked.checkedAt,
    };
  } catch {
    return { ...empty, reason: "offline" };
  }
}

/** The open book's folder inside the repository (its prefix) and the app-written folders in it. */
async function bookScope(projectDir: string): Promise<{ prefix: string; skip: string[] }> {
  const source = await detectProjectSource(projectDir);
  const subPath = source.type === "local-git-folder" ? source.subPath || "" : "";
  const prefix = subPath ? `${subPath.replace(/\/+$/, "")}/` : "";
  return { prefix, skip: [EXTENSIONS_DIR, LEGACY_PLUGINS_DIR].map((d) => `${prefix}${d}/${VENDORED_NPM_DIR}/`) };
}

/**
 * The book's files that differ between commit `from` and `to` (a commit, or
 * null for the files on disk now, ignored files left out), sorted by path.
 */
async function changedFiles(
  dir: string,
  cache: Record<string, unknown>,
  from: string,
  to: string | null,
  book: { prefix: string; skip: string[] },
): Promise<ComparedFile[]> {
  const found: ComparedFile[] = [];
  await git.walk({
    fs,
    dir,
    cache,
    trees: [git.TREE({ ref: from }), to ? git.TREE({ ref: to }) : git.WORKDIR()],
    map: async (filepath: string, [before, now]: Array<WalkerEntry | null>) => {
      if (filepath === ".") return true;
      const inBook = filepath.startsWith(book.prefix) || book.prefix.startsWith(`${filepath}/`);
      if (!inBook || book.skip.some((p) => `${filepath}/`.startsWith(p)) || filepath === ".git") return null;
      if (!to && !before && (await git.isIgnored({ fs, dir, filepath }))) return null;
      const types = await Promise.all([before, now].map((e) => (e ? e.type() : Promise.resolve(undefined))));
      if (types.some((t) => t === "tree")) return true;
      if (types.some((t) => t !== undefined && t !== "blob")) return null;
      const [beforeOid, nowOid] = await Promise.all([before?.oid(), now?.oid()]);
      if (beforeOid === nowOid) return null;
      const [beforeBytes, nowBytes] = await Promise.all([before?.content(), now?.content()]);
      found.push(describeChange(filepath, beforeBytes || undefined, nowBytes || undefined));
      return null;
    },
  });
  return found.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * One file's two texts for comparing this computer with the online copy: the
 * file at the online tip beside the file on disk now. A side with no such
 * file is empty. `binary` when either side is not text.
 */
export async function compareWithOnlineFile(
  projectDir: string,
  filepath: string,
): Promise<{ binary: true } | { binary: false; online: string; here: string }> {
  assertRepoRelative(filepath);
  const dir = await repoDirFor(projectDir);
  const tip = await trackingTip(dir);
  const online = tip ? await blobOrNull(dir, tip, filepath) : null;
  let here: Uint8Array | null = null;
  try {
    here = new Uint8Array(await readFile(path.join(dir, filepath)));
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code !== "ENOENT") throw e;
  }
  if ((online && looksBinary(online)) || (here && looksBinary(here))) return { binary: true };
  return { binary: false, online: online ? decoder.decode(online) : "", here: here ? decoder.decode(here) : "" };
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
    afterBytes = null;
    try {
      afterBytes = new Uint8Array(await readFile(path.join(dir, filepath)));
    } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code !== "ENOENT") throw e;
    }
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
