import { test, expect, spyOn } from "bun:test";
import { gitFs } from "./git-fs";
import { mkdir, mkdtemp, readdir, writeFile, readFile, rm, stat, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import fs from "node:fs";
import git from "isomorphic-git";
import { detectProjectSource } from "./project-source";
import {
  providerFor,
  restoreVersionWithBackup,
  gitDirFor,
  listWorkdirChanges,
  RESTORE_BACKUP_MESSAGE,
  RESTORED_VERSION_MESSAGE,
  AUTO_SNAPSHOT_MESSAGE,
  isNoChangesError,
  listUnversionedChanges,
  snapshotStagingMarkerPath,
  resolveGitAuthor,
  listRevisions,
  createRevision,
  revisionNameFrom,
  switchBranch,
  SWITCH_BRANCH_SNAPSHOT_MESSAGE,
} from "./source-provider";

async function tempDir(): Promise<string> {
  return await mkdtemp(path.join(tmpdir(), "gutterpress-provider-"));
}

/** Init version history on a plain folder and return the upgraded provider. */
async function initProject(dir: string) {
  await writeFile(path.join(dir, "chapter-01.md"), "# Hello\n\nFirst draft.\n");
  const plain = providerFor({ type: "local-folder", path: dir });
  await plain.initVersionHistory({
    projectDir: dir,
    initialMessage: "Initial snapshot",
  });
  const source = await detectProjectSource(dir);
  expect(source.type).toBe("local-git-folder");
  return providerFor(source);
}

test("initVersionHistory upgrades a plain folder and commits the first snapshot", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    expect((await stat(gitDirFor(dir))).isDirectory()).toBe(true);
    const history = await provider.listHistory(dir);
    expect(history.length).toBe(1);
    expect(history[0]!.message).toBe("Initial snapshot");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("local-folder provider rejects snapshot/restore before history is enabled", async () => {
  const dir = await tempDir();
  try {
    const provider = providerFor({ type: "local-folder", path: dir });
    await expect(
      provider.snapshot({ projectDir: dir, message: "x" }),
    ).rejects.toThrow(/isn't keeping version history yet/i);
    await expect(
      provider.restore({ projectDir: dir, id: "deadbeef" }),
    ).rejects.toThrow(/isn't keeping version history yet/i);
    expect(await provider.listHistory(dir)).toEqual([]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("snapshot records changes and listHistory returns newest first", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    await writeFile(path.join(dir, "chapter-01.md"), "# Hello\n\nSecond draft.\n");
    const snap = await provider.snapshot({
      projectDir: dir,
      message: "Second draft",
      authorName: "Writer",
    });
    expect(snap.id).toMatch(/^[0-9a-f]{40}$/);
    expect(snap.author).toBe("Writer");

    const history = await provider.listHistory(dir);
    expect(history.length).toBe(2);
    expect(history[0]!.message).toBe("Second draft");
    expect(history[1]!.message).toBe("Initial snapshot");
    // Canonical timestamp: snapshot() must report the committed object's
    // timestamp — identical to what listHistory reads back.
    expect(snap.timestamp).toBe(history[0]!.timestamp);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("snapshot with no changes is rejected (no empty history entries)", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    await expect(
      provider.snapshot({ projectDir: dir, message: "Nothing changed" }),
    ).rejects.toThrow(/nothing new to save/i);
    expect((await provider.listHistory(dir)).length).toBe(1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("restore returns the working tree to the chosen snapshot", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    const first = (await provider.listHistory(dir))[0]!;
    await writeFile(path.join(dir, "chapter-01.md"), "# Rewritten\n");
    await provider.snapshot({ projectDir: dir, message: "Rewrite" });

    await provider.restore({ projectDir: dir, id: first.id });
    const content = await readFile(path.join(dir, "chapter-01.md"), "utf8");
    expect(content).toContain("First draft.");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("restoreVersionWithBackup snapshots dirty state before restoring", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    const first = (await provider.listHistory(dir))[0]!;

    // Unsaved-to-history edit, then restore to the first snapshot.
    await writeFile(path.join(dir, "chapter-01.md"), "# Unsaved work\n");
    const result = await restoreVersionWithBackup({
      projectDir: dir,
      id: first.id,
    });
    expect(result.restoredId).toBe(first.id);
    expect(result.backupId).toMatch(/^[0-9a-f]{40}$/);

    // The working tree is back at the first snapshot…
    const content = await readFile(path.join(dir, "chapter-01.md"), "utf8");
    expect(content).toContain("First draft.");

    // …and the pre-restore state stays reachable via the backup entry.
    // Going back is itself a version, so it is saved and sent like any change.
    const history = await provider.listHistory(dir);
    expect(history[0]!.message).toBe(RESTORED_VERSION_MESSAGE);
    expect(history[1]!.id).toBe(result.backupId!);
    expect(history[1]!.message).toBe(RESTORE_BACKUP_MESSAGE);
    await provider.restore({ projectDir: dir, id: result.backupId! });
    const recovered = await readFile(path.join(dir, "chapter-01.md"), "utf8");
    expect(recovered).toContain("Unsaved work");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("restoreVersionWithBackup skips the backup when the tree is clean", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    await writeFile(path.join(dir, "chapter-01.md"), "# Rewritten\n");
    await provider.snapshot({ projectDir: dir, message: "Rewrite" });
    const history = await provider.listHistory(dir);
    const first = history[1]!;

    const result = await restoreVersionWithBackup({ projectDir: dir, id: first.id });
    expect(result.backupId).toBeUndefined();
    const after = (await provider.listHistory(dir)).map((e) => e.message);
    expect(after).toEqual([RESTORED_VERSION_MESSAGE, "Rewrite", history[1]!.message]);
    // Going back to what the book already is makes no version.
    await restoreVersionWithBackup({ projectDir: dir, id: first.id });
    expect((await provider.listHistory(dir)).length).toBe(3);
    const content = await readFile(path.join(dir, "chapter-01.md"), "utf8");
    expect(content).toContain("First draft.");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("restoreVersionWithBackup rejects on a plain folder", async () => {
  const dir = await tempDir();
  try {
    await expect(
      restoreVersionWithBackup({ projectDir: dir, id: "deadbeef" }),
    ).rejects.toThrow(/isn't keeping version history yet/i);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("deleting a file (fs only) is a pending change and is recorded by snapshot", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    await writeFile(path.join(dir, "notes.md"), "# Notes\n");
    await provider.snapshot({ projectDir: dir, message: "Add notes" });
    const preDelete = (await provider.listHistory(dir))[0]!;

    // Delete via the filesystem only — nothing staged.
    await rm(path.join(dir, "notes.md"));
    const snap = await provider.snapshot({ projectDir: dir, message: "Remove notes" });
    expect(snap.id).toMatch(/^[0-9a-f]{40}$/);

    // The deletion is part of history: restoring the pre-delete snapshot
    // brings the file back…
    await provider.restore({ projectDir: dir, id: preDelete.id });
    expect(await readFile(path.join(dir, "notes.md"), "utf8")).toContain("Notes");
    // …and restoring the post-delete snapshot removes it again.
    await provider.restore({ projectDir: dir, id: snap.id });
    await expect(stat(path.join(dir, "notes.md"))).rejects.toThrow();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("restore failure after a safety version reports it in the error", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    // Dirty the tree so the safety snapshot is forced, then restore to an
    // id that does not exist — the restore step itself must fail.
    await writeFile(path.join(dir, "chapter-01.md"), "# Unsaved work\n");
    const bogusId = "0".repeat(40);
    let caught: unknown;
    try {
      await restoreVersionWithBackup({ projectDir: dir, id: bogusId });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(Error);
    const err = caught as Error;
    // Author-facing: the work was auto-saved and lives in version history.
    expect(err.message).toMatch(/your work is safe/i);
    expect(err.message).toMatch(/saved as an automatic version/i);
    expect(err.message).toMatch(/version history/i);
    expect(err.message).not.toMatch(/snapshot|restore/i);
    expect(err.cause).toBeDefined();

    // The backup commit really exists and contains the unsaved work.
    const history = await provider.listHistory(dir);
    expect(history[0]!.message).toBe(RESTORE_BACKUP_MESSAGE);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// ── Automatic snapshots (RC1-3) ───────────────────────────────────────────────

test("automatic snapshot records changes under AUTO_SNAPSHOT_MESSAGE", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    await writeFile(path.join(dir, "chapter-01.md"), "# Hello\n\nAuto draft.\n");
    const snap = await provider.snapshot({
      projectDir: dir,
      message: AUTO_SNAPSHOT_MESSAGE,
    });
    expect(snap.message).toBe("Automatic version");
    const history = await provider.listHistory(dir);
    expect(history[0]!.message).toBe(AUTO_SNAPSHOT_MESSAGE);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("automatic snapshot records the caller-supplied author name AND email", async () => {
  // The desktop's host-side auto-snapshot scheduler passes the identity the
  // author configured in Settings; the commit object must carry both fields.
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    await writeFile(path.join(dir, "chapter-01.md"), "# Hello\n\nAuto draft.\n");
    await provider.snapshot({
      projectDir: dir,
      message: AUTO_SNAPSHOT_MESSAGE,
      authorName: "Ada Lovelace",
      authorEmail: "ada@example.com",
    });
    const [head] = await git.log({ fs, dir, depth: 1 });
    expect(head!.commit.author.name).toBe("Ada Lovelace");
    expect(head!.commit.author.email).toBe("ada@example.com");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a partially configured identity falls back to repo config per field", async () => {
  // The desktop omits a blank Settings field so the repo's own config can fill
  // it. resolveGitAuthor is the ONE rule every commit path uses, so a name from
  // Settings pairs with the repo's email rather than the gutterpress default —
  // and, critically, the merge commit of a sync resolves it the SAME way the
  // preliminary snapshot does (they used to disagree).
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    await git.setConfig({ fs, dir, path: "user.name", value: "Repo Name" });
    await git.setConfig({ fs, dir, path: "user.email", value: "repo@example.com" });

    await writeFile(path.join(dir, "chapter-01.md"), "# Hello\n\nName only.\n");
    await provider.snapshot({
      projectDir: dir,
      message: AUTO_SNAPSHOT_MESSAGE,
      authorName: "Ada Lovelace", // email deliberately omitted
    });
    const [head] = await git.log({ fs, dir, depth: 1 });
    expect(head!.commit.author.name).toBe("Ada Lovelace");
    expect(head!.commit.author.email).toBe("repo@example.com");
  expect(head!.commit.author.email).not.toBe("noreply@gutterpress.local");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("resolveGitAuthor falls back per field: option → repo config → gutterpress default", async () => {
  const dir = await tempDir();
  try {
    await initProject(dir);
    await git.setConfig({ fs, dir, path: "user.name", value: "Repo Name" });
    await git.setConfig({ fs, dir, path: "user.email", value: "repo@example.com" });

    // Nothing supplied → repo config wins over the gutterpress default.
    expect(await resolveGitAuthor(dir)).toEqual({
      name: "Repo Name",
      email: "repo@example.com",
    });
    // Per-field override: the supplied field wins, the other stays repo config.
    expect(await resolveGitAuthor(dir, "Ada Lovelace")).toEqual({
      name: "Ada Lovelace",
      email: "repo@example.com",
    });
    expect(await resolveGitAuthor(dir, undefined, "ada@example.com")).toEqual({
      name: "Repo Name",
      email: "ada@example.com",
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("restoreVersionWithBackup records the supplied identity on the safety snapshot", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    const first = (await provider.listHistory(dir))[0]!;
    await writeFile(path.join(dir, "chapter-01.md"), "# Unsaved work\n");
    const result = await restoreVersionWithBackup({
      projectDir: dir,
      id: first.id,
      authorName: "Ada Lovelace",
      authorEmail: "ada@example.com",
    });
    const backup = (await git.log({ fs, dir, depth: 50 })).find(
      (c) => c.oid === result.backupId,
    );
    expect(backup!.commit.message.trim()).toBe(RESTORE_BACKUP_MESSAGE);
    expect(backup!.commit.author.name).toBe("Ada Lovelace");
    expect(backup!.commit.author.email).toBe("ada@example.com");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("automatic snapshot on a clean tree rejects with an isNoChangesError error", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    let caught: unknown;
    try {
      await provider.snapshot({ projectDir: dir, message: AUTO_SNAPSHOT_MESSAGE });
    } catch (e) {
      caught = e;
    }
    // The host scheduler fires blindly and swallows exactly this rejection.
    expect(isNoChangesError(caught)).toBe(true);
    // The guard kept history clean: no empty "Automatic version" entry.
    expect((await provider.listHistory(dir)).length).toBe(1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("listUnversionedChanges lists book files since the last version and is null for a plain folder", async () => {
  const plain = await tempDir();
  const dir = await tempDir();
  try {
    await writeFile(path.join(plain, "a.md"), "# A\n");
    expect(await listUnversionedChanges(plain)).toBeNull();

    const provider = await initProject(dir);
    expect(await listUnversionedChanges(dir)).toEqual({ files: [], stale: false });
    await writeFile(path.join(dir, "chapter-01.md"), "# Hello\n\nSecond draft.\n");
    await writeFile(path.join(dir, "chapter-02.md"), "# Two\n");
    expect((await listUnversionedChanges(dir))!.files).toEqual(["chapter-01.md", "chapter-02.md"]);
    await rm(path.join(dir, "chapter-01.md"));
    expect((await listUnversionedChanges(dir))!.files).toEqual(["chapter-01.md", "chapter-02.md"]); // one deleted + one new
    await provider.snapshot({ projectDir: dir, message: "next" });
    expect((await listUnversionedChanges(dir))!.files).toEqual([]);
  } finally {
    await rm(plain, { recursive: true, force: true });
    await rm(dir, { recursive: true, force: true });
  }
});

test("listUnversionedChanges ignores app-written plugin files and reports a stale staging marker", async () => {
  const dir = await tempDir();
  try {
    await initProject(dir);
    await mkdir(path.join(dir, "extensions", "npm", "x", "1.0.0"), { recursive: true });
    await writeFile(path.join(dir, "extensions", "npm", "x", "1.0.0", "index.js"), "1");
    // An older book's vendored tree is the app's too.
    await mkdir(path.join(dir, "plugins", "npm", "y", "1.0.0"), { recursive: true });
    await writeFile(path.join(dir, "plugins", "npm", "y", "1.0.0", "index.js"), "1");
    expect(await listUnversionedChanges(dir)).toEqual({ files: [], stale: false });
    fs.writeFileSync(snapshotStagingMarkerPath(dir), "");
    expect(await listUnversionedChanges(dir)).toEqual({ files: [], stale: true });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("listUnversionedChanges lists only the open book's folder inside a larger repo", async () => {
  const repo = await tempDir();
  try {
    await mkdir(path.join(repo, "book-a"));
    await mkdir(path.join(repo, "book-b"));
    await writeFile(path.join(repo, "book-a", "one.md"), "# 1\n");
    await writeFile(path.join(repo, "book-b", "two.md"), "# 2\n");
    await providerFor({ type: "local-folder", path: repo }).initVersionHistory({ projectDir: repo });
    await writeFile(path.join(repo, "book-a", "one.md"), "# 1 edited\n");
    await writeFile(path.join(repo, "book-b", "two.md"), "# 2 edited\n");
    await writeFile(path.join(repo, "book-b", "three.md"), "# 3\n");
    expect((await listUnversionedChanges(path.join(repo, "book-a")))!.files).toEqual(["book-a/one.md"]);
    expect((await listUnversionedChanges(path.join(repo, "book-b")))!.files).toEqual(["book-b/three.md", "book-b/two.md"]);
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});

test("isNoChangesError is false for other errors", () => {
  expect(isNoChangesError(new Error("repository is corrupt"))).toBe(false);
  expect(isNoChangesError("Nothing new to save")).toBe(false);
  expect(isNoChangesError(undefined)).toBe(false);
});

// Host-timer cadence policy (autoSnapshotDelayMs / autoSyncDelayMs /
// isGitInternalPath) moved to host-policy.ts — its behavior is locked by
// host-policy.test.ts.

// ── Nested-repo guard (defense in depth) ─────────────────────────────────────

test("initVersionHistory never git-inits inside an existing repo (hand-built source)", async () => {
  const dir = await tempDir();
  try {
    await initProject(dir); // outer repo
    const inner = path.join(dir, "nested-project");
    await mkdir(inner, { recursive: true });
    await writeFile(path.join(inner, "chapter-01.md"), "# Inner\n");

    // Classification now maps this folder to `local-git-folder` (it shares
    // the enclosing repo's history), so the UI never offers Enable here. The
    // guard remains for a stale/hand-built local-folder source: a nested
    // `git init` must never happen.
    const provider = providerFor({ type: "local-folder", path: inner });
    await expect(
      provider.initVersionHistory({ projectDir: inner }),
    ).rejects.toThrow(/already inside a book that keeps version history/i);
    // No shadow repo was created.
    await expect(stat(gitDirFor(inner))).rejects.toThrow();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// ── Book subfolders of a larger repo (scoped history) ────────────────────────

/**
 * Fixture: one enclosing repo with two book folders. Returns providers for
 * both books, each classified as `local-git-folder` with a non-empty subPath.
 */
async function initTwoBookRepo(dir: string) {
  await mkdir(path.join(dir, "book-a"), { recursive: true });
  await mkdir(path.join(dir, "book-b"), { recursive: true });
  await writeFile(path.join(dir, "README.md"), "# Books\n");
  await writeFile(path.join(dir, "book-a", "chapter-01.md"), "# A1\n\nFirst draft A.\n");
  await writeFile(path.join(dir, "book-b", "chapter-01.md"), "# B1\n\nFirst draft B.\n");
  const root = providerFor({ type: "local-folder", path: dir });
  await root.initVersionHistory({ projectDir: dir, initialMessage: "Initial snapshot" });

  const sourceA = await detectProjectSource(path.join(dir, "book-a"));
  const sourceB = await detectProjectSource(path.join(dir, "book-b"));
  expect(sourceA.type).toBe("local-git-folder");
  expect(sourceB.type).toBe("local-git-folder");
  if (sourceA.type === "local-git-folder") {
    expect(sourceA.repoRoot).toBe(dir);
    expect(sourceA.subPath).toBe("book-a");
  }
  return {
    bookA: providerFor(sourceA),
    bookB: providerFor(sourceB),
    dirA: path.join(dir, "book-a"),
    dirB: path.join(dir, "book-b"),
  };
}

test("subfolder snapshot commits the WHOLE repo (a project is its git repo)", async () => {
  const dir = await tempDir();
  try {
    const { bookA, dirA, dirB } = await initTwoBookRepo(dir);
    // Edits in BOTH books; snapshotting from book A commits the whole tree.
    await writeFile(path.join(dirA, "chapter-01.md"), "# A1\n\nSecond draft A.\n");
    await writeFile(path.join(dirB, "chapter-01.md"), "# B1\n\nSecond draft B.\n");
    const snap = await bookA.snapshot({ projectDir: dirA, message: "A second draft" });
    expect(snap.id).toMatch(/^[0-9a-f]{40}$/);

    // The committed tree contains BOTH books' new content (plain git add -A).
    const git = (await import("isomorphic-git")).default;
    const fsMod = await import("node:fs");
    const a = await git.readBlob({
      fs: fsMod, dir, oid: snap.id, filepath: "book-a/chapter-01.md",
    });
    expect(Buffer.from(a.blob).toString()).toContain("Second draft A.");
    const b = await git.readBlob({
      fs: fsMod, dir, oid: snap.id, filepath: "book-b/chapter-01.md",
    });
    expect(Buffer.from(b.blob).toString()).toContain("Second draft B.");
    // Nothing left pending — the whole tree was committed in one snapshot.
    await expect(
      bookA.snapshot({ projectDir: dirA, message: "nothing new" }),
    ).rejects.toThrow(/nothing new to save/i);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("subfolder listHistory shows the WHOLE repo history", async () => {
  const dir = await tempDir();
  try {
    const { bookA, bookB, dirA, dirB } = await initTwoBookRepo(dir);
    await writeFile(path.join(dirA, "chapter-01.md"), "# A1\n\nSecond draft A.\n");
    await bookA.snapshot({ projectDir: dirA, message: "A change" });
    await writeFile(path.join(dirB, "chapter-01.md"), "# B1\n\nSecond draft B.\n");
    await bookB.snapshot({ projectDir: dirB, message: "B change" });

    // A project is its git repo: both subfolders see the SAME whole-repo
    // history (newest-first), not a per-book slice.
    const whole = ["B change", "A change", "Initial snapshot"];
    expect((await bookA.listHistory(dirA)).map((e) => e.message)).toEqual(whole);
    expect((await bookB.listHistory(dirB)).map((e) => e.message)).toEqual(whole);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("subfolder restore restores the WHOLE repo; safe-restore backs up unsaved work", async () => {
  const dir = await tempDir();
  try {
    const { bookA, dirA, dirB } = await initTwoBookRepo(dir);
    const initial = (await bookA.listHistory(dirA))[0]!;
    await writeFile(path.join(dirA, "chapter-01.md"), "# A1\n\nRewritten A.\n");
    await writeFile(path.join(dirB, "chapter-01.md"), "# B1\n\nRewritten B.\n");
    await bookA.snapshot({ projectDir: dirA, message: "Rewrite both" });

    // Unsaved edits across the repo before restoring to the initial commit.
    await writeFile(path.join(dirA, "chapter-01.md"), "# A1\n\nUnsaved A.\n");
    await writeFile(path.join(dirB, "chapter-01.md"), "# B1\n\nUnsaved B.\n");
    const result = await restoreVersionWithBackup({ projectDir: dirA, id: initial.id });
    expect(result.backupId).toMatch(/^[0-9a-f]{40}$/);

    // Whole tree restored to the initial commit — BOTH books reverted.
    expect(await readFile(path.join(dirA, "chapter-01.md"), "utf8")).toContain("First draft A.");
    expect(await readFile(path.join(dirB, "chapter-01.md"), "utf8")).toContain("First draft B.");

    // Nothing is lost: the unsaved edits to BOTH books are in the backup commit.
    const git = (await import("isomorphic-git")).default;
    const fsMod = await import("node:fs");
    const ua = await git.readBlob({ fs: fsMod, dir, oid: result.backupId!, filepath: "book-a/chapter-01.md" });
    const ub = await git.readBlob({ fs: fsMod, dir, oid: result.backupId!, filepath: "book-b/chapter-01.md" });
    expect(Buffer.from(ua.blob).toString()).toContain("Unsaved A.");
    expect(Buffer.from(ub.blob).toString()).toContain("Unsaved B.");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("concurrent snapshot calls on the same repo serialize coherently", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    await writeFile(path.join(dir, "a.md"), "# A\n");
    await writeFile(path.join(dir, "b.md"), "# B\n");

    // Fire both without awaiting — the per-repo queue must serialize them.
    const results = await Promise.allSettled([
      provider.snapshot({ projectDir: dir, message: "First concurrent" }),
      provider.snapshot({ projectDir: dir, message: "Second concurrent" }),
    ]);

    // The first stages the FULL tree (both files), so the second sees a clean
    // tree and gets the friendly "no changes" rejection — never corruption.
    expect(results[0]!.status).toBe("fulfilled");
    expect(results[1]!.status).toBe("rejected");
    expect(String((results[1] as PromiseRejectedResult).reason)).toMatch(/nothing new to save/i);

    // Repo is consistent: exactly one new commit, both files reachable in it.
    const history = await provider.listHistory(dir);
    expect(history.length).toBe(2);
    expect(history[0]!.message).toBe("First concurrent");
    await provider.restore({ projectDir: dir, id: history[0]!.id });
    expect(await readFile(path.join(dir, "a.md"), "utf8")).toContain("A");
    expect(await readFile(path.join(dir, "b.md"), "utf8")).toContain("B");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// ── History paging (bounded listHistory + load-more continuation) ────────────

test("listHistoryPage pages newest-first with a before-cursor, no dups or gaps", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    for (let i = 1; i <= 7; i++) {
      // Vary the SIZE per write: consecutive same-size writes within the same
      // second are invisible to git's stat-based change detection (racy index).
      await writeFile(
        path.join(dir, "chapter-01.md"),
        `# Hello\n\nDraft ${i}.\n${"x".repeat(i)}\n`,
      );
      await provider.snapshot({ projectDir: dir, message: `Draft ${i}` });
    }
    // 8 commits total (initial + 7). Page size 3 → pages of 3 / 3 / 2.
    const p1 = await provider.listHistoryPage(dir, { limit: 3 });
    expect(p1.entries.map((e) => e.message)).toEqual(["Draft 7", "Draft 6", "Draft 5"]);
    expect(p1.hasMore).toBe(true);

    const p2 = await provider.listHistoryPage(dir, {
      limit: 3,
      before: p1.entries.at(-1)!.id,
    });
    expect(p2.entries.map((e) => e.message)).toEqual(["Draft 4", "Draft 3", "Draft 2"]);
    expect(p2.hasMore).toBe(true);

    const p3 = await provider.listHistoryPage(dir, {
      limit: 3,
      before: p2.entries.at(-1)!.id,
    });
    expect(p3.entries.map((e) => e.message)).toEqual(["Draft 1", "Initial snapshot"]);
    expect(p3.hasMore).toBe(false);

    // No overlap between pages.
    const all = [...p1.entries, ...p2.entries, ...p3.entries].map((e) => e.id);
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBe(8);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("listHistoryPage hasMore is exact at a page boundary (limit == remaining)", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    await writeFile(path.join(dir, "chapter-01.md"), "# Hello\n\nDraft 1.\n");
    await provider.snapshot({ projectDir: dir, message: "Draft 1" });
    // Exactly 2 commits, limit 2 → one full page, hasMore false.
    const page = await provider.listHistoryPage(dir, { limit: 2 });
    expect(page.entries.length).toBe(2);
    expect(page.hasMore).toBe(false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("listHistoryPage tolerates a garbage/expired cursor", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    const page = await provider.listHistoryPage(dir, {
      limit: 5,
      before: "0123456789abcdef0123456789abcdef01234567",
    });
    expect(page.entries).toEqual([]);
    expect(page.hasMore).toBe(false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("subfolder listHistoryPage pages the WHOLE repo history", async () => {
  const dir = await tempDir();
  try {
    const { bookA, bookB, dirA, dirB } = await initTwoBookRepo(dir);
    for (let i = 1; i <= 3; i++) {
      // Size-varying writes — see the racy-index note in the paging test above.
      await writeFile(
        path.join(dirA, "chapter-01.md"),
        `# A1\n\nDraft ${i}.\n${"a".repeat(i)}\n`,
      );
      await bookA.snapshot({ projectDir: dirA, message: `A draft ${i}` });
      await writeFile(
        path.join(dirB, "chapter-01.md"),
        `# B1\n\nDraft ${i}.\n${"b".repeat(i)}\n`,
      );
      await bookB.snapshot({ projectDir: dirB, message: `B draft ${i}` });
    }
    // 7 commits total (initial + 3×A + 3×B). A subfolder pages the WHOLE repo
    // newest-first — A and B commits interleaved, not a per-book slice.
    const whole = ["B draft 3", "A draft 3", "B draft 2", "A draft 2", "B draft 1", "A draft 1", "Initial snapshot"];
    const p1 = await bookA.listHistoryPage(dirA, { limit: 4 });
    expect(p1.entries.map((e) => e.message)).toEqual(whole.slice(0, 4));
    expect(p1.hasMore).toBe(true);
    const p2 = await bookA.listHistoryPage(dirA, { limit: 4, before: p1.entries.at(-1)!.id });
    expect(p2.entries.map((e) => e.message)).toEqual(whole.slice(4));
    expect(p2.hasMore).toBe(false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

/**
 * A history like a book's after many Syncs with a collaborator (#472):
 * automatic versions, some in the same second; the collaborator's versions on
 * a side line, their clock up to five minutes behind; and each Sync's version
 * before backing up plus the merge that combines both, often in the same
 * second. Seeded, so every run builds the same history. Returns every id.
 */
async function writeMergedHistory(dir: string, total: number): Promise<string[]> {
  let seed = 7;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  await git.init({ fs, dir, defaultBranch: "main" });
  const ids: string[] = [];
  let time = 1_790_000_000;
  const version = async (message: string, parent: string[], timestamp: number) => {
    const text = new TextEncoder().encode(`# Draft ${ids.length}\n`);
    const blob = await git.writeBlob({ fs, dir, blob: text });
    const tree = await git.writeTree({
      fs,
      dir,
      tree: [{ mode: "100644", path: "chapter-01.md", oid: blob, type: "blob" }],
    });
    const who = { name: "Writer", email: "writer@example.test", timestamp, timezoneOffset: 0 };
    const id = await git.writeCommit({
      fs,
      dir,
      commit: { message: `${message}\n`, tree, parent, author: who, committer: who },
    });
    ids.push(id);
    return id;
  };
  let main = await version("First version", [], time);
  while (ids.length < total) {
    if (random() < 0.5 || ids.length + 3 > total) {
      time += random() < 0.3 ? 0 : 1 + Math.floor(random() * 120);
      main = await version("Automatic version", [main], time);
      continue;
    }
    const behind = random() < 0.5 ? 0 : Math.floor(random() * 300);
    const sideCount = 1 + Math.floor(random() * Math.min(4, total - ids.length - 2));
    let side = main;
    for (let i = 0; i < sideCount; i++) {
      side = await version("Collaborator's version", [side], time - behind + i);
    }
    time += 1 + Math.floor(random() * 60);
    main = await version("Automatic version before backing up", [main], time);
    if (random() < 0.4) time += 1;
    main = await version("Combined your changes with the online copy's", [main, side], time);
  }
  await git.writeRef({ fs, dir, ref: "refs/heads/main", value: main, force: true });
  return ids;
}

test("listHistoryPage pages through a history with merges: every version once, newest first (#472)", async () => {
  const dir = await tempDir();
  try {
    const ids = await writeMergedHistory(dir, 286);
    const provider = providerFor(await detectProjectSource(dir));
    // The order Version history shows: isomorphic-git's log, newest first,
    // without the repeats it makes after merges.
    const logged = (await git.log({ fs, dir })).map((c) => c.oid);
    expect(logged.length).toBeGreaterThan(ids.length); // the log repeats versions
    const order = [...new Set(logged)];
    expect(order.length).toBe(ids.length);
    expect(new Set(order)).toEqual(new Set(ids));

    for (const limit of [100, 7]) {
      const paged: string[] = [];
      let page = await provider.listHistoryPage(dir, { limit });
      for (;;) {
        paged.push(...page.entries.map((e) => e.id));
        if (!page.hasMore) break;
        expect(page.entries.length).toBe(limit);
        page = await provider.listHistoryPage(dir, { limit, before: page.entries.at(-1)!.id });
      }
      // Every version exactly once, in order; hasMore false only at the oldest.
      expect(paged).toEqual(order);
    }

    // A cursor in the middle of a page, asked out of turn, gives the same answer.
    const page = await provider.listHistoryPage(dir, { limit: 7, before: order[20] });
    expect(page.entries.map((e) => e.id)).toEqual(order.slice(21, 28));
    expect(page.hasMore).toBe(true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("listHistory is a bounded page (delegates to listHistoryPage defaults)", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    await writeFile(path.join(dir, "chapter-01.md"), "# Hello\n\nDraft.\n");
    await provider.snapshot({ projectDir: dir, message: "Draft" });
    const viaList = await provider.listHistory(dir);
    const viaPage = await provider.listHistoryPage(dir);
    expect(viaList).toEqual(viaPage.entries);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// Regression guard for GitHub issue #50 (silent data loss): a file rewritten
// with DIFFERENT content of the SAME byte length within the same mtime second
// must still be detected as changed. isomorphic-git's WORKDIR walker reuses the
// cached index oid when size+mtime match, so without the Phase 2 racy-index
// guard in listWorkdirChanges() (source-provider.ts) the edit is invisible and
// the snapshot silently drops it. This test pins identical mtimes via utimes()
// so the guard's content-rehash path is ALWAYS exercised (independent of how
// fast the writes happen) — it FAILS if that else-branch is removed.
test("same-byte-length edits are detected (racy index) — issue #50", async () => {
  const dir = await tempDir();
  const file = path.join(dir, "chapter-01.md");
  try {
    const provider = await initProject(dir);
    // "aaa" = 3 bytes
    await writeFile(file, "aaa");
    await provider.snapshot({ projectDir: dir, message: "First" });
    const stagedStat = await stat(file);

    // "bbb" = 3 bytes — same length, different content.
    await writeFile(file, "bbb");
    // Force the worst case: identical size AND identical mtime/atime as the
    // staged version, so the stat fast path cannot see the change and only the
    // Phase 2 content rehash can catch it.
    await utimes(file, stagedStat.atime, stagedStat.mtime);
    const changes = await listWorkdirChanges(dir);
    expect(changes.adds).toContain("chapter-01.md");

    // snapshot succeeds and the committed content is "bbb", not "aaa"
    const snap = await provider.snapshot({ projectDir: dir, message: "Second" });
    const gitMod = (await import("isomorphic-git")).default;
    const fsMod = await import("node:fs");
    const blob = await gitMod.readBlob({
      fs: fsMod,
      dir,
      oid: snap.id,
      filepath: "chapter-01.md",
    });
    expect(Buffer.from(blob.blob).toString()).toBe("bbb");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// The racy case itself, forged exactly: after a same-length edit the index
// entry carries the file's CURRENT stats (ctime included — which a test cannot
// set directly) but the OLD oid. Only the rehash of a file modified around the
// time the index was written can see this; the utimes test above is also
// caught by the changed ctime, so it cannot prove the guard on its own.
test("a file edited in the same tick as the index write is rehashed (racy-git)", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    const file = path.join(dir, "chapter-01.md");
    await writeFile(file, "aaa");
    await provider.snapshot({ projectDir: dir, message: "First" });
    const oldOid = (await git.hashBlob({ object: Buffer.from("aaa") })).oid;

    // Stage the edit (real stats), then swap the entry's oid back to the old
    // content in the index file itself and fix its trailing SHA-1 checksum.
    await writeFile(file, "bbb");
    await git.add({ fs, dir, filepath: "chapter-01.md" });
    const newOid = (await git.hashBlob({ object: Buffer.from("bbb") })).oid;
    const indexPath = path.join(gitDirFor(dir), "index");
    const index = fs.readFileSync(indexPath);
    const at = index.indexOf(Buffer.from(newOid, "hex"));
    expect(at).toBeGreaterThan(0);
    Buffer.from(oldOid, "hex").copy(index, at);
    const body = index.subarray(0, index.length - 20);
    createHash("sha1").update(body).digest().copy(index, index.length - 20);
    fs.writeFileSync(indexPath, index);

    const changes = await listWorkdirChanges(dir);
    expect(changes.adds).toContain("chapter-01.md");

    // A later index write (the walk itself can rewrite the index) moves its
    // mtime forward; the still-unstaged edit must not start to look settled.
    const later = new Date(Date.now() + 10_000);
    await utimes(indexPath, later, later);
    expect((await listWorkdirChanges(dir)).adds).toContain("chapter-01.md");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// An unchanged tree must not be read back: a status walk (run after every
// automatic version, and by Save version) used to reread and hash every tracked
// file whose stats matched the index. Files that settled well before the index
// was written cannot be "racily clean", so their stat match is trusted.
test("a walk over an unchanged tree reads no file contents", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    const longAgo = new Date(Date.now() - 60_000);
    for (const name of ["chapter-01.md", "chapter-02.md", "chapter-03.md"]) {
      const file = path.join(dir, name);
      await writeFile(file, `# ${name}\n`);
    }
    // Age every tracked file (init also commits a .gitignore etc.) so none is racy.
    for (const entry of await readdir(dir)) {
      if (entry !== ".git") await utimes(path.join(dir, entry), longAgo, longAgo);
    }
    await provider.snapshot({ projectDir: dir, message: "Settled files" });

    const readFile = spyOn(gitFs.promises, "readFile");
    try {
      const changes = await listWorkdirChanges(dir);
      expect(changes).toEqual({ adds: [], removes: [] });
      // Only tracked book files count: git's own bookkeeping (.git/index,
      // .git/config) is read on every walk.
      const bookReads = readFile.mock.calls
        .map(([file]) => String(file))
        .filter((file) => file.startsWith(dir) && !file.startsWith(path.join(dir, ".git")));
      expect(bookReads).toEqual([]);
    } finally {
      readFile.mockRestore();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// ── Crash-window recovery: staged-but-uncommitted edits are not lost ──────────
//
// Staging and commit are two separate writes. A crash between them leaves the
// index matching the workdir with no commit — the WORKDIR↔STAGE changes walk
// then reports "nothing to save" forever, silently hiding the edits from
// snapshot/sync/backup. The staging marker makes the state detectable and the
// next snapshot commits it.

test("a snapshot interrupted between staging and commit is recovered by the next snapshot", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    const gitMod = (await import("isomorphic-git")).default;
    const fsMod = await import("node:fs");

    // Simulate the crash window: edit a file, stage it, write the marker —
    // but never commit (exactly the on-disk state a mid-snapshot crash leaves).
    await writeFile(path.join(dir, "chapter-01.md"), "# Hello\n\nEdited draft.\n");
    await gitMod.add({ fs: fsMod, dir, filepath: "chapter-01.md" });
    fsMod.writeFileSync(path.join(gitDirFor(dir), "gutterpress-snapshot-staging"), "");

    // The walk sees workdir == stage: without the marker this would throw
    // "no changes" and the edit would stay invisible forever.
    const changes = await listWorkdirChanges(dir, {});
    expect(changes.adds.length + changes.removes.length).toBe(0);

    const snap = await provider.snapshot({ projectDir: dir, message: "recovered" });
    expect(snap.id).toBeDefined();

    // The edit is now IN history and the marker is gone.
    const history = await provider.listHistory(dir);
    expect(history[0]!.message).toBe("recovered");
    expect(
      fsMod.existsSync(path.join(gitDirFor(dir), "gutterpress-snapshot-staging")),
    ).toBe(false);
    // The committed tree contains the edited content.
    const head = await gitMod.resolveRef({ fs: fsMod, dir, ref: "HEAD" });
    const { blob } = await gitMod.readBlob({
      fs: fsMod,
      dir,
      oid: head,
      filepath: "chapter-01.md",
    });
    expect(new TextDecoder().decode(blob)).toBe("# Hello\n\nEdited draft.\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a marker left AFTER a successful commit does not create a phantom empty snapshot", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    const fsMod = await import("node:fs");

    // A real snapshot that completes normally.
    await writeFile(path.join(dir, "chapter-01.md"), "# Hello\n\nEdited draft.\n");
    const snap = await provider.snapshot({ projectDir: dir, message: "Real snapshot" });
    const historyBefore = await provider.listHistory(dir);
    expect(historyBefore.length).toBe(2);

    // Simulate the OTHER crash window: the marker is written before staging
    // and removed after `git.commit()` returns — a crash between those two
    // events leaves the marker behind even though the commit above already
    // succeeded and the working tree is clean. Hand-recreate that state.
    fsMod.writeFileSync(path.join(gitDirFor(dir), "gutterpress-snapshot-staging"), "");
    const changes = await listWorkdirChanges(dir, {});
    expect(changes.adds.length + changes.removes.length).toBe(0);

    const recovered = await provider.snapshot({
      projectDir: dir,
      message: "should never be committed",
    });

    // No new commit was made — the returned entry IS the pre-existing HEAD,
    // not a duplicate "should never be committed" entry.
    expect(recovered.id).toBe(snap.id);
    const historyAfter = await provider.listHistory(dir);
    expect(historyAfter.map((e) => e.id)).toEqual(historyBefore.map((e) => e.id));
    expect(historyAfter.length).toBe(2);

    // The stale marker is cleared so future snapshots stop "recovering".
    expect(
      fsMod.existsSync(path.join(gitDirFor(dir), "gutterpress-snapshot-staging")),
    ).toBe(false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the original crash-after-staging case still commits (unaffected by the phantom-snapshot guard)", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    const gitMod = (await import("isomorphic-git")).default;
    const fsMod = await import("node:fs");

    await writeFile(path.join(dir, "chapter-01.md"), "# Hello\n\nStaged edit.\n");
    await gitMod.add({ fs: fsMod, dir, filepath: "chapter-01.md" });
    fsMod.writeFileSync(path.join(gitDirFor(dir), "gutterpress-snapshot-staging"), "");

    const snap = await provider.snapshot({ projectDir: dir, message: "recovered staged edit" });

    const history = await provider.listHistory(dir);
    expect(history[0]!.id).toBe(snap.id);
    expect(history[0]!.message).toBe("recovered staged edit");
    expect(history.length).toBe(2);
    expect(
      fsMod.existsSync(path.join(gitDirFor(dir), "gutterpress-snapshot-staging")),
    ).toBe(false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a clean tree with no stale marker still reports 'no changes'", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    await expect(
      provider.snapshot({ projectDir: dir, message: "nothing" }),
    ).rejects.toThrow(/nothing new to save/i);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// ── withRepoLock: FIFO serialization + B4 map reclamation ────────────────────
// Core git-recovery infrastructure: isomorphic-git has no repo
// locking, so every op on a project dir is serialized through this per-repo
// FIFO queue. These tests are deterministic (no timing races) — they gate on
// the observable ordering the lock guarantees, plus the audit-B4 reclamation.

import {
  withRepoLock,
  whenGitIdle,
  __repoLockQueueSizeForTests,
} from "./source-provider";

/** Flush pending microtasks (the B4 cleanup runs a microtask after a tail settles). */
async function flushMicrotasks(): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
}

test("withRepoLock runs ops on the same dir strictly in FIFO order (no interleaving)", async () => {
  const dir = await tempDir();
  const order: string[] = [];
  // Each op records enter/exit around an await; without serialization the
  // enters/exits would interleave. The later-queued op must not enter until
  // the earlier one has fully exited.
  const mkOp = (id: string) => async () => {
    order.push(`enter-${id}`);
    await new Promise((r) => setTimeout(r, 5));
    order.push(`exit-${id}`);
  };
  const a = withRepoLock(dir, mkOp("a"));
  const b = withRepoLock(dir, mkOp("b"));
  const c = withRepoLock(dir, mkOp("c"));
  await Promise.all([a, b, c]);
  expect(order).toEqual([
    "enter-a", "exit-a",
    "enter-b", "exit-b",
    "enter-c", "exit-c",
  ]);
});

test("withRepoLock lets DIFFERENT dirs run concurrently (independent queues)", async () => {
  const d1 = await tempDir();
  const d2 = await tempDir();
  const order: string[] = [];
  const first = withRepoLock(d1, async () => {
    order.push("d1-enter");
    await new Promise((r) => setTimeout(r, 20));
    order.push("d1-exit");
  });
  // Starts while d1's op is still awaiting — different key, different queue.
  const second = withRepoLock(d2, async () => {
    order.push("d2-enter");
    order.push("d2-exit");
  });
  await Promise.all([first, second]);
  // d2 ran to completion inside d1's await window.
  expect(order.indexOf("d2-exit")).toBeLessThan(order.indexOf("d1-exit"));
});

test("withRepoLock: a failing op does not jam the queue for the next op", async () => {
  const dir = await tempDir();
  const ran: string[] = [];
  const failing = withRepoLock(dir, async () => {
    ran.push("failing");
    throw new Error("boom");
  });
  const next = withRepoLock(dir, async () => {
    ran.push("next");
    return "ok";
  });
  await expect(failing).rejects.toThrow("boom");
  await expect(next).resolves.toBe("ok");
  expect(ran).toEqual(["failing", "next"]);
});

test("withRepoLock: a still-queued op waits even though the map entry is reclaimed on idle (B4)", async () => {
  const dir = await tempDir();
  const order: string[] = [];
  // Op A parks until we release it, holding the lock.
  let releaseA: (() => void) | undefined;
  const a = withRepoLock(dir, async () => {
    order.push("a-enter");
    await new Promise<void>((r) => (releaseA = r));
    order.push("a-exit");
  });
  // B enqueues BEHIND A (captures A's tail as its prev) before A releases.
  const b = withRepoLock(dir, async () => {
    order.push("b-ran");
  });
  // Let A reach its park point.
  await flushMicrotasks();
  expect(order).toEqual(["a-enter"]);
  releaseA!();
  await Promise.all([a, b]);
  // B ran only after A exited — serialization held.
  expect(order).toEqual(["a-enter", "a-exit", "b-ran"]);
});

test("withRepoLock: the queue map is reclaimed to empty once all ops settle (B4)", async () => {
  const before = __repoLockQueueSizeForTests();
  const dirs = await Promise.all([tempDir(), tempDir(), tempDir()]);
  // Several ops across several dirs.
  await Promise.all(
    dirs.map((d) => withRepoLock(d, async () => { await new Promise((r) => setTimeout(r, 1)); })),
  );
  // The cleanup runs a microtask after each tail settles — flush it.
  await flushMicrotasks();
  // Every entry reclaimed: the map is back to its starting size (no permanent
  // one-entry-per-dir-ever-opened growth).
  expect(__repoLockQueueSizeForTests()).toBe(before);
});

// ── Local branches / revision switching (#273) ───────────────────────────────

test("switchBranch checks out another local revision and preserves an in-progress edit with a safety snapshot", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    await git.branch({ fs, dir, ref: "second-revision" });
    // Diverge "second-revision" (bypassing switchBranch, which is what's under test).
    await git.checkout({ fs, dir, ref: "second-revision" });
    await writeFile(path.join(dir, "chapter-01.md"), "# Hello\n\nSecond revision's draft.\n");
    await writeFile(path.join(dir, "chapter-02.md"), "# New chapter\n\nOnly on the second revision.\n");
    await provider.snapshot({ projectDir: dir, message: "Second revision draft" });
    await git.checkout({ fs, dir, ref: "main" });

    // An in-progress, UNCOMMITTED edit on main — must survive the switch.
    await writeFile(path.join(dir, "chapter-01.md"), "# Hello\n\nStill typing on main.\n");

    const result = await switchBranch({ projectDir: dir, branch: "second-revision" });
    expect(result.current).toBe("second-revision");
    expect(result.changedFiles.slice().sort()).toEqual(
      [path.join(dir, "chapter-01.md"), path.join(dir, "chapter-02.md")].sort(),
    );

    // Working tree now matches "second-revision".
    expect(await readFile(path.join(dir, "chapter-01.md"), "utf-8")).toBe(
      "# Hello\n\nSecond revision's draft.\n",
    );
    expect(await readFile(path.join(dir, "chapter-02.md"), "utf-8")).toBe(
      "# New chapter\n\nOnly on the second revision.\n",
    );
    expect(await git.currentBranch({ fs, dir, fullname: false })).toBe("second-revision");

    // The uncommitted edit on main was snapshotted, not lost — switch back
    // (a no-op safety snapshot, since second-revision's tree is clean) and confirm.
    await switchBranch({ projectDir: dir, branch: "main" });
    expect(await readFile(path.join(dir, "chapter-01.md"), "utf-8")).toBe(
      "# Hello\n\nStill typing on main.\n",
    );
    const mainHistory = await provider.listHistory(dir);
    expect(mainHistory[0]!.message).toBe(SWITCH_BRANCH_SNAPSHOT_MESSAGE);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("switchBranch checks out a revision that exists only on the remote, creating and tracking it locally", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    await git.addRemote({ fs, dir, remote: "origin", url: "https://example.invalid/p.git" });
    // Build the revision's content, record where it lands, then remove the local
    // branch so only the remote-tracking ref is left — exactly the shape of a
    // revision you have fetched but never checked out.
    await git.branch({ fs, dir, ref: "online-revision" });
    await git.checkout({ fs, dir, ref: "online-revision" });
    await writeFile(path.join(dir, "chapter-01.md"), "# Hello\n\nWritten online.\n");
    await provider.snapshot({ projectDir: dir, message: "Online revision draft" });
    const onlineOid = await git.resolveRef({ fs, dir, ref: "online-revision" });
    await git.checkout({ fs, dir, ref: "main" });
    await git.deleteBranch({ fs, dir, ref: "online-revision" });
    await git.writeRef({
      fs,
      dir,
      ref: "refs/remotes/origin/online-revision",
      value: onlineOid,
      force: true,
    });
    expect(await git.listBranches({ fs, dir })).not.toContain("online-revision");

    const result = await switchBranch({ projectDir: dir, branch: "online-revision" });

    expect(result.current).toBe("online-revision");
    expect(result.changedFiles).toEqual([path.join(dir, "chapter-01.md")]);
    // The working tree really moved, and the local branch now exists.
    expect(await readFile(path.join(dir, "chapter-01.md"), "utf-8")).toBe(
      "# Hello\n\nWritten online.\n",
    );
    expect(await git.listBranches({ fs, dir })).toContain("online-revision");
    expect(await git.currentBranch({ fs, dir, fullname: false })).toBe("online-revision");
    // Tracking is set, so the revision pushes and pulls where it came from.
    expect(
      await git.getConfig({ fs, dir, path: "branch.online-revision.remote" }),
    ).toBe("origin");
    // It is no longer reported as online-only, because it is now local too.
    const listed = await listRevisions(dir);
    expect(listed!.revisions.find((r) => r.name === "online-revision")!.where).not.toBe("online-only");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("switchBranch gives a friendly error for a revision that no longer exists anywhere", async () => {
  const dir = await tempDir();
  try {
    await initProject(dir);
    expect(
      switchBranch({ projectDir: dir, branch: "never-existed" }),
    ).rejects.toThrow(/Couldn't find a revision named "never-existed"/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("switchBranch takes no safety snapshot (and reports no changed files) when nothing differs", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    await git.branch({ fs, dir, ref: "second-revision" });
    const before = await provider.listHistory(dir);
    const result = await switchBranch({ projectDir: dir, branch: "second-revision" });
    expect(result.changedFiles).toEqual([]);
    const after = await provider.listHistory(dir);
    expect(after.length).toBe(before.length);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("switchBranch on a project with no version history is a friendly rejection", async () => {
  const dir = await tempDir();
  try {
    await expect(
      switchBranch({ projectDir: dir, branch: "main" }),
    ).rejects.toThrow(/isn't keeping version history yet/i);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("switchBranch surfaces a checkout conflict as a friendly error and never forces the overwrite", async () => {
  const dir = await tempDir();
  try {
    // "ignored.md" is gitignored on main, so the pre-switch safety snapshot
    // never touches it (listWorkdirChanges prunes ignored paths) — it stays
    // untracked on disk. Built entirely with plumbing (readTree/writeBlob/
    // writeTree/commit) so main's own checkout/index is never touched — the
    // ordinary way to reach this (checking "second-revision" out for real to
    // commit there) would itself stage "ignored.md", turning main's own next
    // checkout into a plain tracked-file delete instead of the untracked-file
    // conflict this test targets.
    await writeFile(path.join(dir, ".gitignore"), "ignored.md\n");
    const plain = providerFor({ type: "local-folder", path: dir });
    await plain.initVersionHistory({ projectDir: dir, initialMessage: "Initial snapshot" });

    await writeFile(path.join(dir, "ignored.md"), "LOCAL ONLY\n");

    const mainOid = await git.resolveRef({ fs, dir, ref: "main" });
    const { commit } = await git.readCommit({ fs, dir, oid: mainOid });
    const { tree } = await git.readTree({ fs, dir, oid: commit.tree });
    const blobOid = await git.writeBlob({
      fs,
      dir,
      blob: new TextEncoder().encode("COMMITTED ON SECOND REVISION\n"),
    });
    const newTree = [
      ...tree.filter((e) => e.path !== "ignored.md"),
      { mode: "100644", path: "ignored.md", oid: blobOid, type: "blob" as const },
    ];
    const newTreeOid = await git.writeTree({ fs, dir, tree: newTree });
    await git.commit({
      fs,
      dir,
      ref: "refs/heads/second-revision",
      tree: newTreeOid,
      parent: [mainOid],
      message: "Track ignored.md here",
      author: { name: "Test", email: "test@example.com" },
    });

    await expect(
      switchBranch({ projectDir: dir, branch: "second-revision" }),
    ).rejects.toThrow(/couldn't switch revisions/i);

    // Never forced: the untracked file on disk, and the current branch, are untouched.
    expect(await readFile(path.join(dir, "ignored.md"), "utf-8")).toBe("LOCAL ONLY\n");
    expect(await git.currentBranch({ fs, dir, fullname: false })).toBe("main");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("whenGitIdle waits for running AND later-chained git work on every repo", async () => {
  const gates: Array<() => void> = [];
  const op = () => new Promise<void>((r) => gates.push(r));
  void withRepoLock("/tmp/gp-idle-a", op);
  void withRepoLock("/tmp/gp-idle-b", op);
  let idle = false;
  const waiting = whenGitIdle().then(() => {
    idle = true;
  });
  await flushMicrotasks();
  gates.shift()!(); // repo A's op finishes…
  void withRepoLock("/tmp/gp-idle-a", op); // …and a new op is chained while waiting.
  await flushMicrotasks();
  expect(idle).toBe(false);
  while (gates.length) {
    gates.shift()!();
    await flushMicrotasks();
  }
  await waiting;
  expect(idle).toBe(true);
});

test("whenGitIdle resolves at once when nothing is queued", async () => {
  await whenGitIdle();
});

// ── Revisions (#448) ─────────────────────────────────────────────────────────

/** A book with an online copy that this test never reaches: only its tracking refs are written. */
async function initOnlineProject(dir: string) {
  const provider = await initProject(dir);
  await git.addRemote({ fs, dir, remote: "origin", url: "https://example.invalid/p.git" });
  const trackAt = (name: string, value: string) =>
    git.writeRef({ fs, dir, ref: `refs/remotes/origin/${name}`, value, force: true });
  return { provider, trackAt };
}

test("revisionNameFrom trims and turns spaces into hyphens", () => {
  expect(revisionNameFrom("  Second   edition ")).toBe("Second-edition");
  expect(revisionNameFrom("Editor's pass")).toBe("Editor's-pass");
  expect(revisionNameFrom("   ")).toBe("");
});

test("listRevisions is null for a plain folder", async () => {
  const dir = await tempDir();
  try {
    expect(await listRevisions(dir)).toBeNull();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("listRevisions: with no online copy every revision is only on this computer", async () => {
  const dir = await tempDir();
  try {
    await initProject(dir);
    await git.branch({ fs, dir, ref: "Second-edition" });
    expect(await listRevisions(dir)).toEqual({
      current: "main",
      revisions: [
        { name: "main", current: true, where: "this-computer", notBackedUp: false, savedAt: expect.any(Number) },
        { name: "Second-edition", current: false, where: "this-computer", notBackedUp: false, savedAt: expect.any(Number) },
      ],
      repairCopies: [],
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("listRevisions reports where each revision is kept and what is not backed up yet, from refs alone", async () => {
  const dir = await tempDir();
  try {
    const { provider, trackAt } = await initOnlineProject(dir);
    const base = await git.resolveRef({ fs, dir, ref: "main" });

    // "main": backed up (tips match), then this computer moves ahead by a saved version.
    await trackAt("main", base);
    expect((await listRevisions(dir))!.revisions[0]).toMatchObject({ name: "main", where: "online", notBackedUp: false });
    await writeFile(path.join(dir, "chapter-01.md"), "# Hello\n\nMore.\n");
    await provider.snapshot({ projectDir: dir, message: "More" });
    // "behind": the online copy moved on without us (our tip is one of its versions).
    await git.branch({ fs, dir, ref: "behind", object: base });
    await trackAt("behind", await git.resolveRef({ fs, dir, ref: "main" }));
    // "mine": only on this computer. "theirs": only in the online copy.
    await git.branch({ fs, dir, ref: "mine" });
    await trackAt("theirs", base);
    // The online copy's own HEAD pointer is not a revision.
    await trackAt("HEAD", base);

    const list = await listRevisions(dir);
    expect(list!.current).toBe("main");
    expect(list!.revisions).toEqual([
      { name: "behind", current: false, where: "online", notBackedUp: false, savedAt: expect.any(Number) },
      { name: "main", current: true, where: "online", notBackedUp: true, savedAt: expect.any(Number) },
      { name: "mine", current: false, where: "this-computer", notBackedUp: false, savedAt: expect.any(Number) },
      { name: "theirs", current: false, where: "online-only", notBackedUp: false, savedAt: expect.any(Number) },
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("listRevisions: versions that parted ways from the online copy are not backed up", async () => {
  const dir = await tempDir();
  try {
    const { provider, trackAt } = await initOnlineProject(dir);
    const base = await git.resolveRef({ fs, dir, ref: "main" });
    await writeFile(path.join(dir, "chapter-01.md"), "# Hello\n\nMine.\n");
    await provider.snapshot({ projectDir: dir, message: "Mine" });
    // The online copy's main is a different child of the same first version.
    const { commit } = await git.readCommit({ fs, dir, oid: base });
    const theirs = await git.commit({
      fs, dir, ref: "refs/heads/their-side", tree: commit.tree, parent: [base],
      message: "Theirs", author: { name: "T", email: "t@example.com" },
    });
    await trackAt("main", theirs);
    expect((await listRevisions(dir))!.revisions.find((r) => r.name === "main")!.notBackedUp).toBe(true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createRevision starts from the current version, opens it, and saves unsaved work first", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    await writeFile(path.join(dir, "chapter-01.md"), "# Hello\n\nTyped but not saved.\n");

    const result = await createRevision({ projectDir: dir, name: "  Second edition " });

    expect(result).toEqual({ current: "Second-edition" });
    expect(await git.currentBranch({ fs, dir, fullname: false })).toBe("Second-edition");
    // The unsaved work became a version, and both revisions start from it.
    const history = await provider.listHistory(dir);
    expect(history[0]!.message).toBe(SWITCH_BRANCH_SNAPSHOT_MESSAGE);
    expect(await git.resolveRef({ fs, dir, ref: "Second-edition" })).toBe(history[0]!.id);
    expect(await git.resolveRef({ fs, dir, ref: "main" })).toBe(history[0]!.id);
    expect(await readFile(path.join(dir, "chapter-01.md"), "utf-8")).toBe("# Hello\n\nTyped but not saved.\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createRevision on a clean book makes no version", async () => {
  const dir = await tempDir();
  try {
    const provider = await initProject(dir);
    await createRevision({ projectDir: dir, name: "Editors pass" });
    expect((await provider.listHistory(dir)).length).toBe(1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createRevision refuses empty, unusable and taken names in plain words, changing nothing", async () => {
  const dir = await tempDir();
  try {
    const { trackAt } = await initOnlineProject(dir);
    await trackAt("elsewhere", await git.resolveRef({ fs, dir, ref: "main" }));
    await git.branch({ fs, dir, ref: "Second-edition" });
    await writeFile(path.join(dir, "chapter-01.md"), "# Hello\n\nUnsaved.\n");

    const refused = async (name: string) =>
      createRevision({ projectDir: dir, name }).then(() => "created", (e: Error) => e.message);

    expect(await refused("   ")).toMatch(/give the revision a name/i);
    for (const bad of ["a..b", "bad:name", "-lead", ".dot", "trail.", "x.lock", "has/slash", "a~b", "a^b", "q?", "s*r", "w[x", "b\\s", "a@{b", "@"]) {
      expect(await refused(bad)).toMatch(/can't be a revision name/i);
    }
    expect(await refused("x".repeat(101))).toMatch(/can't be a revision name/i);
    // Taken on this computer — also when only the letters' case differs.
    expect(await refused("Second edition")).toMatch(/already a revision called "Second-edition"/i);
    expect(await refused("second-EDITION")).toMatch(/already a revision called "Second-edition"/i);
    expect(await refused("main")).toMatch(/already a revision called "main"/i);
    // Taken in the online copy.
    expect(await refused("elsewhere")).toMatch(/already a revision in the online copy/i);

    // Nothing happened: still on main, and the refused names did not even save a version.
    expect(await git.currentBranch({ fs, dir, fullname: false })).toBe("main");
    expect((await providerFor(await detectProjectSource(dir)).listHistory(dir)).length).toBe(1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("createRevision on a plain folder is a friendly rejection", async () => {
  const dir = await tempDir();
  try {
    await expect(createRevision({ projectDir: dir, name: "Second edition" })).rejects.toThrow(/turn on version history/i);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
