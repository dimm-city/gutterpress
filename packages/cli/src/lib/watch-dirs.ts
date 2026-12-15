/**
 * watch-dirs.ts — watch a folder tree on Linux with one OS watch per FOLDER.
 *
 * Linux has no recursive watch. chokidar (and Node's own `recursive: true`)
 * emulate one by putting an inotify watch on every FILE as well as every
 * folder, and each of those is a live handle: a book folder holding 300,000
 * files cost the desktop's main process about 2 GB and used up the system's
 * watch limit. A folder's own watch already reports every create, edit, rename
 * and removal of the entries directly inside it, so the files need none.
 *
 * Shaped like the slice of chokidar its two callers use — the preview's file
 * watcher (preview/file-watcher.ts) and the desktop's folder watcher — so each
 * swaps it in on Linux without changing how it listens:
 *
 *   - `"all"` (event, absolutePath) — something at that path changed. `event`
 *     is Node's `"rename"` (created, removed, moved) or `"change"` (edited).
 *   - `"ready"` — the first walk is done; every existing folder is watched.
 *   - `"error"` (err) — a folder could not be watched or read.
 *
 * A folder that is moved or removed also reports its own name from its own
 * watch, as a path one level too deep. Nothing reads that path as a file; it
 * says the tree changed, which is true.
 */
import { EventEmitter } from "node:events";
import { watch, type FSWatcher } from "node:fs";
import { lstat, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";

export interface DirectoryWatchOptions {
  /** True for an absolute path that is neither entered nor reported. */
  ignored: (absolutePath: string) => boolean;
  /** Also watch inside folders that are symlinks. */
  followSymlinks: boolean;
}

export class DirectoryWatcher extends EventEmitter {
  /**
   * Watched folders by REAL path, so a folder reached twice (a symlink back
   * into the tree, a symlink loop) is watched once. `dir` is the path it was
   * reached by, which is the one its events are reported under.
   */
  private readonly watches = new Map<string, { dir: string; watcher: FSWatcher }>();
  private closed = false;

  constructor(root: string, private readonly options: DirectoryWatchOptions) {
    super();
    void this.add(root).then(() => {
      if (!this.closed) this.emit("ready");
    });
  }

  /** Watch `dir` and every folder under it. */
  private async add(dir: string): Promise<void> {
    try {
      const real = await realpath(dir);
      if (this.closed || this.watches.has(real)) return;
      // Watch before listing: a folder created in between is then either in
      // the listing or announced by an event, never neither.
      const watcher = watch(dir, (event, name) => {
        if (name === null) return;
        const changed = path.join(dir, name);
        if (this.options.ignored(changed)) return;
        this.emit("all", event, changed);
        if (event === "rename") void this.rewatch(changed);
      });
      watcher.on("error", (err) => this.emit("error", err));
      this.watches.set(real, { dir, watcher });
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        const child = path.join(dir, entry.name);
        if (this.options.ignored(child)) continue;
        if (entry.isDirectory()) await this.add(child);
        else if (entry.isSymbolicLink() && this.options.followSymlinks) await this.rewatch(child);
      }
    } catch (err) {
      // Removed again, or not a folder: there is nothing to watch.
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "ENOENT" && code !== "ENOTDIR") this.emit("error", err);
    }
  }

  /**
   * An entry was created, removed or moved. Whatever was watched at that path
   * is a different folder now or none at all, so its watches go; a folder
   * found there is watched afresh.
   */
  private async rewatch(entry: string): Promise<void> {
    for (const [real, { dir, watcher }] of this.watches) {
      if (dir === entry || dir.startsWith(entry + path.sep)) {
        watcher.close();
        this.watches.delete(real);
      }
    }
    try {
      // lstat sees a symlink as a symlink, never as the folder it points to.
      if (!(await (this.options.followSymlinks ? stat : lstat)(entry)).isDirectory()) return;
    } catch {
      return;
    }
    await this.add(entry);
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const { watcher } of this.watches.values()) watcher.close();
    this.watches.clear();
  }
}
