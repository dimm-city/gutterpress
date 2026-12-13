/**
 * folder-watch/watcher.ts — the single recursive project folder watcher, as an
 * injectable, unit-testable class.
 *
 * WHY THIS EXISTS
 * ---------------
 * The open project is watched by ONE recursive watch (`watchProject`: native
 * `fs.watch` on macOS/Windows, one watch per folder on Linux). Watch events are
 * coarse (a save can fire rename + change), so a change is debounced before the
 * renderer is notified, and non-source subtrees (`.git` from automatic
 * snapshots, build output, vendored plugins) are filtered so they never
 * re-trigger preview reloads / re-arm timers.
 *
 * Every external touch-point — the watch factory, path normalization, the
 * folder-changed notification, the per-edit signal (auto-snapshot + auto-sync),
 * the stop-flush, and the clock — is INJECTED via `deps`, so tests drive the
 * single-watcher / same-dir short-circuit / debounce / ignore filter /
 * stop-old-before-new invariants with fakes. main.ts keeps thin
 * `startFolderWatch` / `stopFolderWatch` delegators and reads the watched dir
 * via `getWatchedDir()`.
 *
 * Node/host-side ONLY — never imported by the renderer.
 */

import { watch as fsWatch } from "node:fs";
import path from "node:path";
import { DirectoryWatcher } from "gutterpress";

/** What the folder watcher needs from an OS watcher: stop it, and hear its errors. */
export interface WatchHandle {
  close(): unknown;
  on(event: "error", listener: (err: Error) => void): unknown;
}

/** External touch-points injected into the watcher (all faked in tests). */
export interface FolderWatcherDeps {
  /** Start a recursive watch on `dir`. Real code uses {@link watchProject}. */
  watch: (
    dir: string,
    options: { recursive: boolean },
    cb: (event: string, filename: string | Buffer | null) => void,
  ) => WatchHandle;
  /** Normalize a path to its canonical (resolved) form. Real code: path.resolve. */
  resolve: (p: string) => string;
  /** A debounced folder-change reached the renderer (`fs:folderChanged`). */
  onFolderChanged: (name: string) => void;
  /** An edit signal fired IMMEDIATELY per event, keyed by the normalized dir
   *  (arms the auto-snapshot + auto-sync debounces). */
  onEditSignal: (normalizedDir: string) => void;
  /** Project switch/close flush point (flush pending snapshot + cancel sync timers). */
  onStop: () => void;
  /** Injectable timer arm. Real code uses setTimeout; tests fake it. */
  setTimer?: (cb: () => void, ms: number) => unknown;
  /** Injectable timer clear. Real code uses clearTimeout; tests fake it. */
  clearTimer?: (h: unknown) => void;
  /** Fires on every watchedDir set (dir) / clear (null) so a caller can mirror it. */
  onWatchedDirChanged?: (dir: string | null) => void;
}

/** Default timer arm: a plain setTimeout (the folder-change debounce is short-lived
 *  and is always cleared on stop, so it is intentionally NOT unref'd). */
function defaultSetTimer(cb: () => void, ms: number): unknown {
  return setTimeout(cb, ms);
}

/**
 * Path segments whose subtrees are never publication SOURCE (R15), so a change
 * inside one is not an author edit:
 *
 *  - `.git` — the automatic snapshot itself mutates it, and treating that as an
 *    edit would re-arm the snapshot timer forever (RC1-3).
 *  - `dist` — build output. `gutterpress build` writes a whole book's worth of
 *    files there.
 *  - `extensions/npm` (matched by its `npm` segment under `extensions`; the
 *    `plugins/npm` older books still carry too) and `node_modules` — vendored
 *    dependency trees, written wholesale by an in-app extension install, which
 *    arms its own effects through the fs routes.
 *
 * The watch is recursive, so an unfiltered build or plugin install would storm
 * the debounce.
 */
const IGNORED_WATCH_SEGMENTS = new Set([".git", "dist", "node_modules"]);

/**
 * True when a watch event's relative path lies inside an ignored subtree.
 * Segment-aware on BOTH separators: `distribution.md` is not `dist/`, and a
 * Windows `dist\\book.pdf` is still ignored.
 */
export function isIgnoredWatchEntry(relativePath: string): boolean {
  const segments = relativePath.split(/[/\\]/);
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i]!;
    if (IGNORED_WATCH_SEGMENTS.has(segment)) return true;
    // The vendored npm tree lives at `extensions/npm/…` (`plugins/npm/…` in
    // older books); a book's own authored `extensions/*` and `plugins/*.js`
    // files ARE source and must keep firing.
    if ((segment === "extensions" || segment === "plugins") && segments[i + 1] === "npm") return true;
  }
  return false;
}

/**
 * Start the recursive project watch.
 *
 * macOS and Windows have native recursive watching, so `fs.watch` is one cheap
 * handle there. Linux has none: Node emulates it by putting an inotify watch on
 * EVERY file and folder, `.git/objects`, `dist` and `node_modules` included
 * (a live handle each: gigabytes of main-process memory on a folder with
 * hundreds of thousands of files, a stall while they are set up, and the
 * system's watch limit used up). So on Linux the lib's `DirectoryWatcher`
 * watches the folders only, and never enters the ignored subtrees at all.
 */
export function watchProject(
  dir: string,
  options: { recursive: boolean },
  cb: (event: string, filename: string | Buffer | null) => void,
): WatchHandle {
  if (process.platform !== "linux") return fsWatch(dir, options, cb);
  const watcher = new DirectoryWatcher(dir, {
    // Node's recursive fs.watch does not follow symlinks (a symlinked art library stays unwatched).
    followSymlinks: false,
    ignored: (candidate) => isIgnoredWatchEntry(path.relative(dir, candidate)),
  });
  watcher.on("all", (event: string, changed: string) => cb(event, path.relative(dir, changed)));
  return watcher;
}

function defaultClearTimer(h: unknown): void {
  clearTimeout(h as NodeJS.Timeout);
}

export class FolderWatcher {
  /** The single OS watcher for the open project, or null when idle. */
  private watcher: WatchHandle | null = null;
  /** The normalized (resolved) directory currently watched, or null. */
  private watchedDir: string | null = null;
  /** The single armed folder-change debounce handle, or null. */
  private debounce: unknown = null;

  private readonly setTimer: (cb: () => void, ms: number) => unknown;
  private readonly clearTimer: (h: unknown) => void;

  constructor(private readonly deps: FolderWatcherDeps) {
    this.setTimer = deps.setTimer ?? defaultSetTimer;
    this.clearTimer = deps.clearTimer ?? defaultClearTimer;
  }

  /** The normalized directory currently watched, or null when idle. */
  getWatchedDir(): string | null {
    return this.watchedDir;
  }

  private setWatchedDir(dir: string | null): void {
    this.watchedDir = dir;
    this.deps.onWatchedDirChanged?.(dir);
  }

  /**
   * Watch `dirPath` RECURSIVELY. Normalizes the path first; a no-op if the same
   * dir is already watched. Switching dirs stops the old watcher first.
   *
   * Recursive so an external save to e.g. `chapters/ch01.md` reaches the file
   * tree, the editor and the auto-snapshot/auto-sync signal — the same edits
   * the (recursive) preview watcher rebuilds on. A top-level-only watch made
   * the two observers of one project disagree.
   */
  start(dirPath: string): void {
    // Normalise so per-dir keys (auto-sync state, watched-dir guards) are
    // consistent across all callers.
    const normalizedDir = this.deps.resolve(dirPath);
    if (this.watchedDir === normalizedDir && this.watcher) return;
    this.stop();
    this.setWatchedDir(normalizedDir);
    try {
      this.watcher = this.deps.watch(dirPath, { recursive: true }, (_event, filename) => {
        // fs.watch is noisy (fires on rename + change). Debounce so a single
        // external save produces one renderer notification.
        const name =
          typeof filename === "string"
            ? filename
            : filename
              ? Buffer.from(filename).toString()
              : "";
        if (isIgnoredWatchEntry(name)) return;
        if (this.debounce) this.clearTimer(this.debounce);
        this.debounce = this.setTimer(() => {
          this.deps.onFolderChanged(name);
        }, 150);
        // Edit signal: external editors and in-app saves both land here.
        // Use normalizedDir (the resolved form) so the map key matches watchedDir.
        this.deps.onEditSignal(normalizedDir);
      });
      // Without a listener an OS watch error (the system's watch limit, a
      // vanished folder) is an uncaught exception in the main process. The
      // project stays open; it just stops hearing outside changes.
      this.watcher.on("error", (e) => {
        console.error(`[watch] watching ${dirPath} failed:`, e);
      });
    } catch (e) {
      console.error(`[watch] failed to watch ${dirPath}:`, e);
      this.watcher = null;
      this.setWatchedDir(null);
    }
  }

  /** Stop the watcher, clear the debounce, flush pending work, and null watchedDir. */
  stop(): void {
    // Project switch/close flush point (RC1-3): edits were pending a snapshot —
    // take it now (fire-and-forget) instead of dropping the timer. Also cancels
    // all sync timers when the watched folder changes (project switch/close).
    this.deps.onStop();
    if (this.debounce) {
      this.clearTimer(this.debounce);
      this.debounce = null;
    }
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }
    this.setWatchedDir(null);
  }
}
