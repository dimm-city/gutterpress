import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { chmodSync, mkdtempSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { inotifyWatchCount } from "../test-helpers/inotify";
import { DirectoryWatcher, type DirectoryWatchOptions } from "./watch-dirs";

async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 400 && !done(); i++) await new Promise((r) => setTimeout(r, 25));
}

// One watch per folder is how Linux is watched; other platforms never use this.
describe.skipIf(process.platform !== "linux")("DirectoryWatcher", () => {
  let root: string;
  let watcher: DirectoryWatcher | undefined;
  let seen: string[];

  async function start(options: Partial<DirectoryWatchOptions> = {}): Promise<void> {
    const w = new DirectoryWatcher(root, { ignored: () => false, followSymlinks: false, ...options });
    watcher = w;
    w.on("all", (_event, changed: string) => seen.push(path.relative(root, changed)));
    w.on("error", (err) => seen.push(`error: ${err}`));
    await new Promise((resolve) => w.once("ready", resolve));
  }

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "gp-watch-dirs-"));
    seen = [];
  });

  afterEach(async () => {
    await watcher?.close();
    watcher = undefined;
    rmSync(root, { recursive: true, force: true });
  });

  test("watches folders, not the files in them, and still reports a file edit", async () => {
    mkdirSync(path.join(root, "chapters", "part-1"), { recursive: true });
    for (let i = 0; i < 300; i++) writeFileSync(path.join(root, "chapters", "part-1", `${i}.md`), "x");
    const before = inotifyWatchCount();
    await start();
    // root, chapters, chapters/part-1 — not the 300 files.
    expect(inotifyWatchCount() - before).toBe(3);

    writeFileSync(path.join(root, "chapters", "part-1", "7.md"), "edited");
    await until(() => seen.includes("chapters/part-1/7.md"));
    expect(seen).toContain("chapters/part-1/7.md");
  });

  test("does not enter or report an ignored folder", async () => {
    mkdirSync(path.join(root, "dist", "deep"), { recursive: true });
    mkdirSync(path.join(root, "chapters"));
    const before = inotifyWatchCount();
    await start({ ignored: (p) => path.relative(root, p).split(path.sep)[0] === "dist" });
    expect(inotifyWatchCount() - before).toBe(2);

    writeFileSync(path.join(root, "dist", "book.pdf"), "built");
    writeFileSync(path.join(root, "chapters", "a.md"), "a");
    await until(() => seen.includes("chapters/a.md"));
    expect(seen.filter((p) => p.startsWith("dist"))).toEqual([]);
  });

  test("watches a folder created after the start", async () => {
    await start();
    mkdirSync(path.join(root, "images"));
    await until(() => seen.includes("images"));
    // The new folder's watch is set up after its creation is reported.
    await until(() => {
      writeFileSync(path.join(root, "images", "cover.png"), String(Date.now()));
      return seen.includes("images/cover.png");
    });
    expect(seen).toContain("images/cover.png");
  });

  test("a moved folder reports under its new name, and a folder recreated at the old one is watched again", async () => {
    mkdirSync(path.join(root, "chapters"));
    await start();
    renameSync(path.join(root, "chapters"), path.join(root, "parts"));
    await until(() => {
      writeFileSync(path.join(root, "parts", "a.md"), String(Date.now()));
      return seen.includes("parts/a.md");
    });
    expect(seen).toContain("parts/a.md");
    expect(seen).not.toContain("chapters/a.md");

    mkdirSync(path.join(root, "chapters"));
    await until(() => {
      writeFileSync(path.join(root, "chapters", "b.md"), String(Date.now()));
      return seen.includes("chapters/b.md");
    });
    expect(seen).toContain("chapters/b.md");
  });

  test("followSymlinks decides whether a symlinked folder is watched; a loop is watched once", async () => {
    const shared = mkdtempSync(path.join(tmpdir(), "gp-watch-shared-"));
    try {
      symlinkSync(shared, path.join(root, "art"));
      symlinkSync(root, path.join(shared, "back")); // art/back -> root: a loop
      const before = inotifyWatchCount();
      await start({ followSymlinks: false });
      expect(inotifyWatchCount() - before).toBe(1);
      await watcher!.close();

      await start({ followSymlinks: true });
      expect(inotifyWatchCount() - before).toBe(2);
      writeFileSync(path.join(shared, "cover.png"), "new");
      await until(() => seen.includes("art/cover.png"));
      expect(seen).toContain("art/cover.png");
    } finally {
      rmSync(shared, { recursive: true, force: true });
    }
  });

  test("reports a folder it cannot read as an error and keeps watching the rest", async () => {
    // root reads every folder regardless of its mode, so there is nothing to refuse.
    if (process.getuid?.() === 0) return;
    mkdirSync(path.join(root, "locked"), { mode: 0o000 });
    mkdirSync(path.join(root, "chapters"));
    try {
      await start();
      expect(seen.some((line) => line.startsWith("error:"))).toBe(true);
      writeFileSync(path.join(root, "chapters", "a.md"), "a");
      await until(() => seen.includes("chapters/a.md"));
      expect(seen).toContain("chapters/a.md");
    } finally {
      // Readable again, so afterEach can remove it.
      chmodSync(path.join(root, "locked"), 0o700);
    }
  });
});
