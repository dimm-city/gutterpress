/**
 * version-changes.ts — the Versions view's three questions (#408), answered
 * from the book's own history with isomorphic-git (CLAUDE.md §7: nothing
 * shells out, nothing needs installing):
 *
 *   1. What did a version change? A walk over the version's tree and its
 *      parent's. Asked for one version at a time (a row as it scrolls into
 *      view, or the one selected), never for a whole page. A history page
 *      says only whether each version is backed up online (an ancestor of the
 *      remote-tracking tip) or on this computer only.
 *   2. What would be sent, and what would come in? A fetch of the book's
 *      branch (refs only move; nothing is merged or checked out) and the
 *      files each side changed since the last version both have.
 *   3. A version's files: one text file's two texts for the compare view —
 *      the version's beside the book's as it is now; or the book checked out to a folder for the preview to
 *      render read-only.
 *
 * Shared by the desktop's vcs routes. Nothing here writes to the project.
 */
import path from "node:path";
import { copyFile, mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import git, { type WalkerEntry } from "isomorphic-git";
import { gitFs as fs, looking } from "./git-fs.ts";
import { detectProjectSource, syncRemoteFor } from "./project-source.ts";
import { EXTENSIONS_DIR, LEGACY_PLUGINS_DIR, VENDORED_NPM_DIR } from "./plugin-vendor.ts";
import { gitDirFor, readRevisionRefs, restoreTreeUnlocked, type SnapshotEntry } from "./source-provider.ts";
import { differencesBetween, versionsApart, type Differences } from "./three-way.ts";
import { currentBranchOrThrow, repoDirFor } from "./remote-auth/transport.ts";
import { defaultGitHttp } from "./remote-auth/git-http.ts";
import { lastOnlineCheck, refreshRemoteCopies, type OnlineCheckResult } from "./remote-auth/sync.ts";
import type { HostCredential, TokenStore } from "./remote-auth/token-store.ts";

export interface VersionFileChange {
  /** Repo-relative path, forward slashes. */
  path: string;
  kind: "added" | "removed" | "changed";
}

/** A history entry and where it is kept. */
export interface VersionEntry extends SnapshotEntry {
  /** True = online too; false = on this computer only; null = no online copy to compare with. */
  backedUp: boolean | null;
}

const decoder = new TextDecoder();

/** NUL in the first 8 KB ⇒ binary (git's own test). */
export function looksBinary(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 8000);
  for (let i = 0; i < n; i++) if (bytes[i] === 0) return true;
  return false;
}

/** What happened to a file between two of its states (blob ids; none: no such file). */
export const changeKind = (before: string | null | undefined, now: string | null | undefined): VersionFileChange["kind"] =>
  !before ? "added" : !now ? "removed" : "changed";

/**
 * The files version `oid` of the book changed against its first parent
 * (every file, for a version with no parent), sorted by path.
 */
export async function listVersionChanges(projectDir: string, oid: string): Promise<VersionFileChange[]> {
  const dir = await repoDirFor(projectDir);
  return changesOf(dir, {}, oid);
}

/** How many versions' changes {@link changesOf} remembers. */
const CHANGES_REMEMBERED = 500;
/**
 * Versions' changes already worked out, by commit id. A commit id names the
 * version's tree and its parent, so its changes never change; the oldest is
 * forgotten first.
 */
const changesById = new Map<string, VersionFileChange[]>();

/** {@link listVersionChanges} in repository `dir`, sharing `cache` with the caller's other reads. */
async function changesOf(dir: string, cache: object, oid: string): Promise<VersionFileChange[]> {
  const known = changesById.get(oid);
  if (known) return known;
  const changes = await workOutChanges(dir, cache, oid);
  changesById.set(oid, changes);
  if (changesById.size > CHANGES_REMEMBERED) changesById.delete(changesById.keys().next().value!);
  return changes;
}

async function workOutChanges(dir: string, cache: object, oid: string): Promise<VersionFileChange[]> {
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
      const [nowOid, beforeOid] = await Promise.all([now?.oid(), before?.oid()]);
      // The same file, or folders holding the same files.
      if (nowOid === beforeOid) return null;
      const types = await Promise.all([now, before].map((e) => (e ? e.type() : Promise.resolve(undefined))));
      // Recurse into directories; anything that is neither file nor directory
      // (a submodule) has no versions to compare.
      if (types.some((t) => t === "tree")) return true;
      if (types.some((t) => t !== undefined && t !== "blob")) return null;
      found.push({ path: filepath, kind: changeKind(beforeOid, nowOid) });
      return null;
    },
  });
  return found.sort((a, b) => a.path.localeCompare(b.path));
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
 * A history page of the open draft with whether each version is backed up: whether any draft
 * online holds it, which is what Send counts (push.ts `objectsToSend`) and the status does
 * (sync.ts `localBackupStatus`).
 */
export async function describeVersions(projectDir: string, entries: SnapshotEntry[]): Promise<VersionEntry[]> {
  const dir = await repoDirFor(projectDir);
  const online = [...(await readRevisionRefs(dir)).online.values()];
  if (!online.length) return entries.map((entry) => ({ ...entry, backedUp: null }));
  const head = await git.resolveRef({ fs, dir, ref: "HEAD" });
  const onlyHere = await versionsApart(dir, {}, head, online).then((apart) => new Set(apart.ours.map((v) => v.oid)), () => null);
  return entries.map((entry) => ({ ...entry, backedUp: !!onlyHere && !onlyHere.has(entry.id) }));
}

/** A file changed on one side of a comparison; online, who changed it there last, and when. */
export interface ComparedFile extends VersionFileChange {
  author?: string;
  at?: number;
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
  reason?: "no-remote" | "auth" | "not-found" | "offline";
  checkedAt?: string | null;
}

/**
 * What would be sent and what would come in, file by file: check the online
 * copy (the all-branch fetch the drafts list makes, shared within `maxAgeMs`),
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
  /** Only what this computer last heard: no check, so a slow server never holds the answer up. */
  local?: boolean;
}): Promise<OnlineComparison> {
  const checked: OnlineCheckResult = options.local ? { refreshed: false, checkedAt: await lastOnlineCheck(options.projectDir) } : await refreshRemoteCopies({
    projectDir: options.projectDir,
    ...(options.credential ? { credential: options.credential } : {}),
    ...(options.tokenStore ? { tokenStore: options.tokenStore } : {}),
    ...(options.httpClient ? { httpClient: options.httpClient } : {}),
    ...(options.maxAgeMs ? { maxAgeMs: options.maxAgeMs } : {}),
  });
  const empty = { here: [], online: [], checkedAt: checked.checkedAt, ...(checked.reason ? { reason: checked.reason } : {}) };
  if (checked.reason === "no-remote") return empty;
  try {
    const dir = await repoDirFor(options.projectDir);
    if (!(await syncRemoteFor(dir))) return { ...empty, reason: "no-remote" };
    const cache = {};
    const tip = await trackingTip(dir);
    const local = await resolveOrNull(dir, await currentBranchOrThrow(dir));
    if (!local) return empty;
    const beside = tip ? await bookBeside(options.projectDir, dir, cache, local, tip, true) : null;
    if (!beside) return { ...empty, here: null };
    const online = beside.files.filter((f) => f.theirs !== f.base);
    // Who changed each online file last: the newest version not here that changed it.
    const changedBy = new Map<string, SnapshotEntry>();
    for (const entry of online.length ? beside.theirs.slice(0, 100).map(toEntry) : []) {
      for (const f of await changesOf(dir, cache, entry.id)) if (!changedBy.has(f.path)) changedBy.set(f.path, entry);
    }
    return {
      ...empty,
      here: beside.files.filter((f) => f.ours !== f.base).map((f) => ({ path: f.path, kind: changeKind(f.base, f.ours) })),
      online: online.map((f) => {
        const by = changedBy.get(f.path);
        return { path: f.path, kind: changeKind(f.base, f.theirs), ...(by && { ...(by.author ? { author: by.author } : {}), at: by.timestamp }) };
      }),
    };
  } catch {
    return { ...empty, reason: checked.reason ?? "offline" };
  }
}

/** The open book's folder inside the repository (its prefix) and the app-written folders in it. */
export async function bookScope(projectDir: string): Promise<{ prefix: string; skip: string[] }> {
  const source = await detectProjectSource(projectDir);
  const subPath = source.type === "local-git-folder" ? source.subPath || "" : "";
  const prefix = subPath ? `${subPath.replace(/\/+$/, "")}/` : "";
  return { prefix, skip: [EXTENSIONS_DIR, LEGACY_PLUGINS_DIR].map((d) => `${prefix}${d}/${VENDORED_NPM_DIR}/`) };
}

/** Whether a file of the repository is the open book's, which may share it with others. */
export async function inBook(projectDir: string): Promise<(f: { path: string }) => boolean> {
  const { prefix, skip } = await bookScope(projectDir);
  return (f) => f.path.startsWith(prefix) && !skip.some((p) => f.path.startsWith(p));
}

/**
 * The open book's files that `here` and `there` hold differently ({@link differencesBetween}).
 * `onDisk`: `here` is the open draft, and counts as its files are on disk now. Null when the
 * two share no version.
 */
export async function bookBeside(projectDir: string, dir: string, cache: Record<string, unknown>, here: string, there: string, onDisk: boolean): Promise<Differences | null> {
  const found = await differencesBetween(dir, cache, here, there);
  if (!found) return null;
  const files = new Map(found.files.filter(await inBook(projectDir)).map((f) => [f.path, f]));
  for (const { path: file, was, now } of onDisk ? await editedFiles(dir, here, await bookScope(projectDir)) : []) {
    // A file both hold the same: that is the last state they shared.
    const known = files.get(file) ?? { path: file, base: was, ours: was, theirs: was };
    if (now === known.theirs) files.delete(file);
    else files.set(file, { ...known, ours: now });
  }
  return { ...found, files: [...files.values()].sort((a, b) => a.path.localeCompare(b.path)) };
}

/** The book's files that are not on disk as version `head` has them (their ids; null: no such file), ignored files left out. */
async function editedFiles(dir: string, head: string, book: { prefix: string; skip: string[] }): Promise<Array<{ path: string; was: string | null; now: string | null }>> {
  const found: Array<{ path: string; was: string | null; now: string | null }> = [];
  await git.walk({
    ...looking(dir),
    trees: [git.TREE({ ref: head }), git.WORKDIR({ refresh: false })],
    map: async (filepath: string, [before, disk]: Array<WalkerEntry | null>) => {
      if (filepath === ".") return true;
      const inBook = filepath.startsWith(book.prefix) || book.prefix.startsWith(`${filepath}/`);
      if (!inBook || book.skip.some((p) => `${filepath}/`.startsWith(p)) || filepath === ".git") return null;
      if (!before && (await git.isIgnored({ ...looking(dir), filepath }))) return null;
      const types = await Promise.all([before, disk].map((e) => (e ? e.type() : Promise.resolve(undefined))));
      if (types.some((t) => t === "tree")) return true;
      if (types.some((t) => t !== undefined && t !== "blob")) return null;
      const [was, now] = await Promise.all([before?.oid(), disk?.oid()]);
      if (was !== now) found.push({ path: filepath, was: was ?? null, now: now ?? null });
      return null;
    },
  });
  return found;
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

export function assertRepoRelative(filepath: string): void {
  if (path.isAbsolute(filepath) || filepath.split(/[\\/]/).includes("..")) {
    throw new Error("A file path inside the book is required");
  }
}

/** The file at commit `oid`, or null where that version has no such file. */
export async function blobOrNull(dir: string, oid: string, filepath: string): Promise<Uint8Array | null> {
  try {
    return (await git.readBlob({ fs, dir, cache: {}, oid, filepath })).blob;
  } catch (e) {
    if ((e as { code?: string })?.code !== "NotFoundError") throw e;
    return null;
  }
}

/**
 * One file's two texts for the compare view, which diffs them itself: the
 * file in version `id` beside the file as it is on disk now. A side with no
 * such file is empty. `binary` when either side is not text.
 */
export async function compareVersionFile(
  projectDir: string,
  id: string,
  filepath: string,
): Promise<{ binary: true } | { binary: false; then: string; now: string }> {
  assertRepoRelative(filepath);
  const dir = await repoDirFor(projectDir);
  const then = await blobOrNull(dir, id, filepath);
  let now: Uint8Array | null = null;
  try {
    now = new Uint8Array(await readFile(path.join(dir, filepath)));
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code !== "ENOENT") throw e;
  }
  if ((then && looksBinary(then)) || (now && looksBinary(now))) return { binary: true };
  return { binary: false, then: then ? decoder.decode(then) : "", now: now ? decoder.decode(now) : "" };
}

/**
 * The book as version `id` holds it, under the empty folder `destDir`, for its pages: the one
 * checkout (source-provider.ts `restoreTreeUnlocked`) of the book's own folder, into a folder that
 * reads the book's stored versions and keeps a record of its own, so the book's is not touched.
 * What lies beside the book's folder (a stylesheet several books share) is linked as it is now.
 * Returns the folder to render.
 */
export async function bookAtVersion(projectDir: string, id: string, destDir: string): Promise<{ inputDir: string }> {
  const dir = await repoDirFor(projectDir);
  const { prefix } = await bookScope(projectDir);
  await mkdir(path.join(destDir, ".git"));
  await symlink(path.join(gitDirFor(dir), "objects"), path.join(destDir, ".git", "objects"), "junction");
  await writeFile(path.join(destDir, ".git", "HEAD"), "ref: refs/heads/pages\n");
  await restoreTreeUnlocked(destDir, id, [prefix].filter(Boolean));
  let folder = "";
  for (const name of prefix.split("/").filter(Boolean)) {
    await mkdir(path.join(destDir, folder), { recursive: true });
    for (const beside of await readdir(path.join(dir, folder), { withFileTypes: true })) {
      if (beside.name === name || beside.name === ".git") continue;
      const [from, to] = [path.join(dir, folder, beside.name), path.join(destDir, folder, beside.name)];
      // Every system links a folder. Windows may refuse to link a file, which is copied there.
      await symlink(from, to, beside.isDirectory() ? "junction" : "file").catch(() => (beside.isDirectory() ? undefined : copyFile(from, to).catch(() => undefined)));
    }
    folder = path.join(folder, name);
  }
  return { inputDir: path.join(destDir, folder) };
}
