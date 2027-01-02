/**
 * draft-changes.ts over real (temporary) repositories: two drafts of one book
 * compared by file, one draft's changes combined into the open one, files put
 * back from a version, the online copy or a draft, a passage with two takes
 * decided on disk, and where each take came from.
 */
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import git from "isomorphic-git";
import {
  combineDraft,
  compareWithMainDraft,
  compareWithMainDraftFile,
  countNotInMainDraft,
  decidePassage,
  filesToDecide,
  restoreFiles,
} from "./draft-changes";
import { listUnversionedChanges, listWorkdirChanges, RESTORE_BACKUP_MESSAGE, providerFor, switchBranch, withRepoLock } from "./source-provider";
import { gitFs } from "./git-fs";
import { detectProjectSource } from "./project-source";
import { COMBINE_MAIN_MESSAGE, COPY_DRAFT_MESSAGE } from "./remote-auth/converge-merge";
import { refreshRemoteCopies } from "./remote-auth/sync";
import { differencesBetween } from "./three-way";
import { serverCommit, setupClone, type Harness } from "./remote-auth/test-support/sync-harness";

const author = { name: "Test Writer", email: "writer@example.test" };
const PNG = (n: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, n, n, n]);
const BASE = {
  "01-arrival.md": "# Arrival\n\nThe bus leaves you at the edge of town.\n\nMost visitors head for the harbour.\n",
  "02-the-market.md": "# The market\n\nThe market opens at dawn.\n\nBring cash.\n",
  "03-north-gate.md": "# The north gate\n\nClosed on feast days.\n",
  "title-page.md": "# The Salt Road\n",
  "art/cover.png": PNG(1),
};

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});

/** The files to decide, each with whose its takes are (undefined: the online copy's). */
const waiting = async (dir: string) => Object.fromEntries((await filesToDecide(dir)).map((f) => [f.path, f.from]));

/** A book with the Main draft open and its first version saved. */
async function book(files: Record<string, string | Uint8Array> = BASE): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "gutterpress-drafts-"));
  cleanups.push(() => rm(dir, { recursive: true, force: true }));
  await git.init({ fs, dir, defaultBranch: "main" });
  await save(dir, files, "First version");
  return dir;
}

async function put(dir: string, rel: string, content: string | Uint8Array | null): Promise<void> {
  const abs = path.join(dir, rel);
  if (content === null) return rm(abs, { force: true });
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, content);
}

async function save(dir: string, files: Record<string, string | Uint8Array | null>, message: string): Promise<string> {
  for (const [rel, content] of Object.entries(files)) {
    await put(dir, rel, content);
    if (content === null) await git.remove({ fs, dir, filepath: rel });
    else await git.add({ fs, dir, filepath: rel });
  }
  return git.commit({ fs, dir, message, author });
}

const open = (dir: string, ref: string) => git.checkout({ fs, dir, ref });
const start = (dir: string, ref: string) => git.branch({ fs, dir, ref, checkout: true });
const text = (dir: string, rel: string) => readFile(path.join(dir, rel), "utf8");
const exists = (dir: string, rel: string) => fs.existsSync(path.join(dir, rel));
const messages = async (dir: string) => (await git.log({ fs, dir })).map((c) => c.commit.message.trim());
const clean = async (dir: string) => (await git.statusMatrix({ fs, dir })).every(([, h, w, s]) => h === 1 && w === 1 && s === 1);
const named = (c: Awaited<ReturnType<typeof compareWithMainDraft>>) =>
  c && { draft: c.notInMain.map((f) => f.path), main: c.newInMain.map((f) => f.path) };

describe("compareWithMainDraft", () => {
  test("lists what each draft changed that the other lacks, and the same change in both in neither", async () => {
    const dir = await book();
    await start(dir, "Second-edition");
    await save(dir, { "title-page.md": "# The Salt Road\n\nSecond edition\n", "02-the-market.md": "# The market\n\nDraft's market.\n", "01-arrival.md": "Same\n" }, "Draft");
    await open(dir, "main");
    await save(dir, { "03-north-gate.md": "# Gate\n", "02-the-market.md": "# The market\n\nMain's market.\n", "01-arrival.md": "Same\n" }, "Main");
    await open(dir, "Second-edition");
    expect(named(await compareWithMainDraft(dir))).toEqual({
      draft: ["02-the-market.md", "title-page.md"],
      main: ["02-the-market.md", "03-north-gate.md"],
    });
    // The same answer for a draft that is not open, from the Main draft.
    await open(dir, "main");
    expect(named(await compareWithMainDraft(dir, "Second-edition"))).toEqual({
      draft: ["02-the-market.md", "title-page.md"],
      main: ["02-the-market.md", "03-north-gate.md"],
    });
  });

  test("counts the open draft's files on disk not in a version yet; ignored files never", async () => {
    const dir = await book();
    await start(dir, "Second-edition");
    await put(dir, ".gitignore", "scratch.md\n");
    await put(dir, "scratch.md", "ignored\n");
    await put(dir, "new.md", "New\n");
    await put(dir, "03-north-gate.md", null);
    const c = await compareWithMainDraft(dir);
    expect(c!.notInMain.map((f) => [f.path, f.kind])).toEqual([
      [".gitignore", "added"],
      ["03-north-gate.md", "removed"],
      ["new.md", "added"],
    ]);
    expect(c!.newInMain).toEqual([]);
  });

  test("after some files are copied they leave the list, and stay out of it when the draft goes on", async () => {
    const dir = await book();
    await start(dir, "Second-edition");
    await save(dir, { "title-page.md": "Draft one\n", "03-north-gate.md": "Gate one\n" }, "Draft");
    await open(dir, "main");
    await combineDraft({ projectDir: dir, from: "Second-edition", files: ["title-page.md"] });
    expect(named(await compareWithMainDraft(dir, "Second-edition"))).toEqual({ draft: ["03-north-gate.md"], main: [] });
    // The draft changes the copied file again: that is the draft's news, not the Main draft's.
    await open(dir, "Second-edition");
    await save(dir, { "title-page.md": "Draft two\n" }, "More");
    expect(named(await compareWithMainDraft(dir))).toEqual({ draft: ["03-north-gate.md", "title-page.md"], main: [] });
    // Copying it again takes the draft's newer text: only the draft has changed it since it was copied.
    await open(dir, "main");
    const again = await combineDraft({ projectDir: dir, from: "Second-edition", files: ["title-page.md"] });
    expect(again.combinedFiles).toEqual([]);
    expect(await text(dir, "title-page.md")).toBe("Draft two\n");
  });

  test("null on the Main draft itself, in a book without one, and for a draft that shares nothing with it", async () => {
    const dir = await book();
    expect(await compareWithMainDraft(dir)).toBeNull();
    const orphan = await git.commit({ fs, dir, message: "Website", author, parent: [], ref: "refs/heads/gh-pages" });
    expect(orphan).toBeTruthy();
    expect(await compareWithMainDraft(dir, "gh-pages")).toBeNull();
    const other = await mkdtemp(path.join(tmpdir(), "gutterpress-drafts-master-"));
    cleanups.push(() => rm(other, { recursive: true, force: true }));
    await git.init({ fs, dir: other, defaultBranch: "master" });
    await save(other, { "a.md": "A\n" }, "First version");
    await start(other, "ideas");
    expect(await compareWithMainDraft(other)).toBeNull();
  });

  test("one file's two texts: the Main draft's beside this draft's", async () => {
    const dir = await book();
    await start(dir, "Second-edition");
    await put(dir, "title-page.md", "On disk\n");
    await put(dir, "new.md", "New\n");
    await put(dir, "art/cover.png", PNG(2));
    expect(await compareWithMainDraftFile(dir, "title-page.md")).toEqual({ binary: false, main: "# The Salt Road\n", draft: "On disk\n" });
    expect(await compareWithMainDraftFile(dir, "new.md")).toEqual({ binary: false, main: "", draft: "New\n" });
    expect(await compareWithMainDraftFile(dir, "art/cover.png")).toEqual({ binary: true });
    await expect(compareWithMainDraftFile(dir, "../outside.md")).rejects.toThrow("inside the book");
  });

  test("a book inside a larger folder lists its own files only", async () => {
    const dir = await book({ "salt-road/manifest.yaml": "title: A\n", "salt-road/a.md": "A\n", "other/manifest.yaml": "title: B\n", "other/b.md": "B\n" });
    await start(dir, "Second-edition");
    await save(dir, { "salt-road/a.md": "A two\n", "other/b.md": "B two\n" }, "Both books");
    expect(named(await compareWithMainDraft(path.join(dir, "salt-road")))).toEqual({ draft: ["salt-road/a.md"], main: [] });
  });
});

describe("countNotInMainDraft", () => {
  test("counts what comparing each draft lists; a draft with no version the Main draft lacks has none, and no folder of it is read", async () => {
    const dir = await book();
    await git.branch({ fs, dir, ref: "Notes" }); // made, and never changed
    await start(dir, "Second-edition");
    await save(dir, { "title-page.md": "# The Salt Road\n\nSecond edition\n" }, "Draft");
    await open(dir, "main");
    await save(dir, { "03-north-gate.md": "# Gate\n" }, "The Main draft goes on");
    const walks = spyOn(git, "walk");
    try {
      expect(await countNotInMainDraft(dir)).toEqual({ Notes: 0, "Second-edition": 1 });
      // Second-edition's folders beside the Main draft's, once; nothing of Notes.
      expect(walks).toHaveBeenCalledTimes(1);
    } finally {
      walks.mockRestore();
    }
    expect((await compareWithMainDraft(dir, "Notes"))!.notInMain).toEqual([]);
    expect((await compareWithMainDraft(dir, "Second-edition"))!.notInMain).toHaveLength(1);
  });

  test("the open draft counts as it is on disk; a draft that shares nothing with the Main draft is null; a book with no other draft has no counts", async () => {
    const dir = await book();
    expect(await countNotInMainDraft(dir)).toEqual({});
    await git.commit({ fs, dir, message: "Website", author, parent: [], ref: "refs/heads/gh-pages" });
    await start(dir, "Second-edition");
    await put(dir, "new.md", "New\n"); // on disk, in no version yet
    expect(await countNotInMainDraft(dir)).toEqual({ "Second-edition": 1, "gh-pages": null });
  });
});

describe("reading a big book", () => {
  test("no read waits for a sync, a save or a switch, which hold the lock", async () => {
    const dir = await book();
    await start(dir, "Second-edition");
    await put(dir, "title-page.md", "On disk\n");
    let finish!: () => void;
    const holding = withRepoLock(dir, () => new Promise<void>((r) => (finish = r)));
    try {
      expect(named(await compareWithMainDraft(dir))).toEqual({ draft: ["title-page.md"], main: [] });
      expect(await compareWithMainDraftFile(dir, "title-page.md")).toEqual({ binary: false, main: "# The Salt Road\n", draft: "On disk\n" });
      expect(await filesToDecide(dir)).toEqual([]);
    } finally {
      finish();
      await holding;
    }
  });

  test("what changed in a copied book is listed without reading the files that didn't; saving checks them all", async () => {
    const dir = await book();
    await start(dir, "Second-edition");
    await save(dir, { "title-page.md": "Draft\n" }, "Draft");
    const copy = `${dir}-copy`;
    cleanups.push(() => rm(copy, { recursive: true, force: true }));
    execFileSync("cp", ["-a", dir, copy]); // every file as it was, in another place on the disk
    await put(copy, "new.md", "New\n");
    const index = await readFile(path.join(copy, ".git", "index"));
    const reads = spyOn(fs.promises, "readFile");
    const filesRead = () => reads.mock.calls.map(([f]) => path.relative(copy, String(f))).filter((f) => !f.startsWith(".")).sort();
    try {
      expect(named(await compareWithMainDraft(copy))).toEqual({ draft: ["new.md", "title-page.md"], main: [] });
      expect(filesRead()).toEqual(["new.md"]);
      expect(await readFile(path.join(copy, ".git", "index"))).toEqual(index); // looking wrote nothing
      // Changed by something that put the old time back: saving still finds it.
      const { atime, mtime } = fs.statSync(path.join(copy, "title-page.md"));
      await put(copy, "title-page.md", "Drift\n");
      fs.utimesSync(path.join(copy, "title-page.md"), atime, mtime);
      expect((await listWorkdirChanges(copy)).adds.sort()).toEqual(["new.md", "title-page.md"]);
    } finally {
      reads.mockRestore();
    }
  });

  test("looking for passages to decide opens no picture or font, and reads only the first bytes of anything else that isn't text", async () => {
    const takes = "<<<<<<< your version\nA\n=======\nB\n>>>>>>> online version\n";
    const dir = await book({ "a.md": takes, "art/big.png": takes, "fonts/body.woff2": takes, "art/map.psd": `8BPS\0${takes}` });
    expect((await filesToDecide(dir)).map((f) => f.path)).toEqual(["a.md"]);
  });

  test("two versions are compared once, however often they are asked about", async () => {
    const dir = await book();
    const main = await git.resolveRef({ fs, dir, ref: "main" });
    await start(dir, "Second-edition");
    const draft = await save(dir, { "title-page.md": "Draft\n" }, "Draft");
    const first = await differencesBetween(dir, {}, draft, main);
    expect(first!.files.map((f) => f.path)).toEqual(["title-page.md"]);
    expect(await differencesBetween(dir, {}, draft, main)).toBe(first);
  });
});

describe("combineDraft", () => {
  /** A draft and the Main draft, each with work of its own and one passage both changed. */
  async function both(): Promise<string> {
    const dir = await book();
    await start(dir, "Second-edition");
    await save(
      dir,
      {
        "title-page.md": "# The Salt Road\n\nSecond edition\n",
        "01-arrival.md": BASE["01-arrival.md"].replace("edge of town", "north gate"),
      },
      "Draft",
    );
    await open(dir, "main");
    await save(
      dir,
      {
        "03-north-gate.md": "# The north gate\n\nOpen every day.\n",
        "01-arrival.md": BASE["01-arrival.md"].replace("edge of town", "old pier").replace("the harbour", "the hill"),
      },
      "Main",
    );
    return dir;
  }

  /** The Main draft gains a script and a link after draft "Ideas" was started. */
  async function withScriptAndLink(): Promise<string> {
    const dir = await book();
    await start(dir, "Ideas");
    await open(dir, "main");
    await put(dir, "tools/build.sh", "#!/bin/sh\n");
    fs.chmodSync(path.join(dir, "tools/build.sh"), 0o755);
    await symlink("title-page.md", path.join(dir, "start.md"));
    await git.add({ fs, dir, filepath: ["tools/build.sh", "start.md"] });
    await git.commit({ fs, dir, message: "Script and link", author });
    return dir;
  }
  const isScript = (dir: string, rel: string) => (fs.statSync(path.join(dir, rel)).mode & 0o111) !== 0;
  const gitSees = (dir: string) => execFileSync("git", ["status", "--porcelain"], { cwd: dir }).toString();

  test("Get brings a script as a script and a link as a link, and leaves nothing to save", async () => {
    for (const ownWork of [false, true]) {
      const dir = await withScriptAndLink();
      await open(dir, "Ideas");
      if (ownWork) await save(dir, { "02-the-market.md": "The draft's own\n" }, "Draft");
      await combineDraft({ projectDir: dir, from: "main" });
      expect([ownWork, isScript(dir, "tools/build.sh")]).toEqual([ownWork, true]);
      expect(fs.readlinkSync(path.join(dir, "start.md"))).toBe("title-page.md");
      expect(gitSees(dir)).toBe("");
    }
  });

  test("Get: a folder the Main draft replaced with a file of the same name comes as the file, and a file as the folder", async () => {
    const dir = await book({ "notes/a.md": "A\n", "notes/b.md": "B\n", ideas: "One file of ideas\n", "01.md": "One\n" });
    await start(dir, "Ideas");
    await open(dir, "main");
    await save(dir, { "notes/a.md": null, "notes/b.md": null, ideas: null }, "Both gone");
    fs.rmSync(path.join(dir, "notes"), { recursive: true });
    await save(dir, { notes: "All the notes\n", "ideas/a.md": "An idea\n" }, "A file where the folder was, a folder where the file was");
    await open(dir, "Ideas");
    await combineDraft({ projectDir: dir, from: "main" });
    expect([await text(dir, "notes"), await text(dir, "ideas/a.md")]).toEqual(["All the notes\n", "An idea\n"]);
    expect(await clean(dir)).toBe(true);
  });

  test("Copy of ticked files: a ticked file where a folder was, and a ticked folder where a file was, are copied", async () => {
    const dir = await book({ "notes/a.md": "A\n", "notes/b.md": "B\n", ideas: "One file of ideas\n", "01.md": "One\n" });
    await start(dir, "Ideas");
    await save(dir, { "notes/a.md": null, "notes/b.md": null, ideas: null, "01.md": "One, in the draft\n" }, "Both gone");
    fs.rmSync(path.join(dir, "notes"), { recursive: true });
    await save(dir, { notes: "All the notes\n", "ideas/a.md": "An idea\n" }, "A file where the folder was, a folder where the file was");
    await open(dir, "main");
    await save(dir, { "02.md": "Two\n" }, "Main goes on");
    await combineDraft({ projectDir: dir, from: "Ideas", files: ["notes", "notes/a.md", "notes/b.md", "ideas", "ideas/a.md"] });
    expect([await text(dir, "notes"), await text(dir, "ideas/a.md"), await text(dir, "01.md")]).toEqual(["All the notes\n", "An idea\n", "One\n"]);
    expect(await clean(dir)).toBe(true);
  });

  test("Get on a draft with work of its own: a folder replaced with a file of the same name, and a file with a folder, still come", async () => {
    const dir = await book({ "notes/a.md": "A\n", "notes/b.md": "B\n", ideas: "One file of ideas\n", "01.md": "One\n" });
    await start(dir, "Ideas");
    await save(dir, { "01.md": "One, in the draft\n" }, "The draft's own");
    await open(dir, "main");
    await save(dir, { "notes/a.md": null, "notes/b.md": null, ideas: null }, "Both gone");
    fs.rmSync(path.join(dir, "notes"), { recursive: true });
    await save(dir, { notes: "All the notes\n", "ideas/a.md": "An idea\n" }, "A file where the folder was, a folder where the file was");
    await open(dir, "Ideas");
    await combineDraft({ projectDir: dir, from: "main" });
    expect([await text(dir, "notes"), await text(dir, "ideas/a.md"), await text(dir, "01.md")]).toEqual(["All the notes\n", "An idea\n", "One, in the draft\n"]);
    expect(await clean(dir)).toBe(true);
  });

  test("Copy of ticked files: a ticked script stays a script and a ticked link a link", async () => {
    const dir = await withScriptAndLink();
    await save(dir, { "03-north-gate.md": "Not ticked\n" }, "More in Main");
    await open(dir, "Ideas");
    await save(dir, { "02-the-market.md": "Ideas has moved on\n" }, "Ideas");
    await combineDraft({ projectDir: dir, from: "main", files: ["tools/build.sh", "start.md"] });
    expect(isScript(dir, "tools/build.sh")).toBe(true);
    expect(fs.readlinkSync(path.join(dir, "start.md"))).toBe("title-page.md");
    expect(await text(dir, "03-north-gate.md")).toBe(BASE["03-north-gate.md"]);
    expect(gitSees(dir)).toBe("");
  });

  test("Get: everything the Main draft has comes into the draft, and the histories join", async () => {
    const dir = await both();
    await open(dir, "Second-edition");
    await put(dir, "notes.md", "Not in a version yet\n");
    const main = await git.resolveRef({ fs, dir, ref: "main" });
    const r = await combineDraft({ projectDir: dir, from: "main" });
    expect(r).toEqual({ filesChanged: true, combinedFiles: ["01-arrival.md"], keptBothFiles: [] });
    expect(await text(dir, "03-north-gate.md")).toBe("# The north gate\n\nOpen every day.\n");
    expect(await text(dir, "title-page.md")).toContain("Second edition");
    expect(await text(dir, "notes.md")).toBe("Not in a version yet\n");
    const arrival = await text(dir, "01-arrival.md");
    expect(arrival).toContain("<<<<<<< your version\nThe bus leaves you at the north gate.\n=======\nThe bus leaves you at the old pier.\n>>>>>>> online version\n");
    expect(arrival).toContain("the hill"); // a passage only the Main draft changed simply comes in
    const log = await git.log({ fs, dir, depth: 2 });
    expect(await git.isDescendent({ fs, dir, oid: log[0]!.oid, ancestor: main })).toBe(true);
    expect(log[0]!.commit.message.trim()).toBe(COMBINE_MAIN_MESSAGE);
    expect(log[0]!.commit.parent).toHaveLength(2);
    expect(await clean(dir)).toBe(true);
    // What the draft held before is a version, unsaved work included.
    const before = log[0]!.commit.parent[0]!;
    expect(Buffer.from((await git.readBlob({ fs, dir, oid: before, filepath: "notes.md" })).blob).toString()).toBe("Not in a version yet\n");
    expect(await git.currentBranch({ fs, dir })).toBe("Second-edition");
    expect(named(await compareWithMainDraft(dir))!.main).toEqual([]);
    expect(await waiting(dir)).toEqual({ "01-arrival.md": { yours: "Second-edition", other: "main" } });
  });

  test("Get on a draft with nothing of its own simply moves it on to where the Main draft is", async () => {
    const dir = await book();
    await start(dir, "Ideas");
    await open(dir, "main");
    const main = await save(dir, { "title-page.md": "Main\n", "art/cover.png": PNG(3) }, "Main");
    await open(dir, "Ideas");
    expect(await combineDraft({ projectDir: dir, from: "main" })).toEqual({ filesChanged: true, combinedFiles: [], keptBothFiles: [] });
    expect(await git.resolveRef({ fs, dir, ref: "HEAD" })).toBe(main);
    expect(new Uint8Array(await readFile(path.join(dir, "art/cover.png")))).toEqual(PNG(3));
    expect(await clean(dir)).toBe(true);
  });

  test("Copy of some files: only those change, and only they join the Main draft's history", async () => {
    const dir = await both();
    await put(dir, "02-the-market.md", "Being written\n");
    const r = await combineDraft({ projectDir: dir, from: "Second-edition", files: ["title-page.md"] });
    expect(r).toEqual({ filesChanged: true, combinedFiles: [], keptBothFiles: [] });
    expect(await text(dir, "title-page.md")).toContain("Second edition");
    expect(await text(dir, "01-arrival.md")).toContain("old pier");
    expect(await text(dir, "02-the-market.md")).toBe("Being written\n");
    const [top] = await git.log({ fs, dir, depth: 1 });
    expect(top!.commit.message.trim()).toBe(COPY_DRAFT_MESSAGE);
    // One version on what the Main draft held, with the ticked file as the draft has it: nothing else of the draft's.
    expect(top!.commit.parent.length).toBe(1);
    expect(execFileSync("git", ["diff", "--name-only", "HEAD~1", "HEAD"], { cwd: dir }).toString().trim()).toBe("title-page.md");
    expect(await git.isDescendent({ fs, dir, oid: top!.oid, ancestor: await git.resolveRef({ fs, dir, ref: "Second-edition" }) })).toBe(false);
    expect(named(await compareWithMainDraft(dir, "Second-edition"))!.draft).toEqual(["01-arrival.md"]);
  });

  test("a ticked file copied before comes again as the draft has it now: also where the draft took a change back", async () => {
    const X = "Alpha\n\nBravo\n\nCharlie\n\nDelta\n\nEcho\n";
    const dir = await book({ "x.md": X, "y.md": "y\n" });
    await start(dir, "Ideas");
    await save(dir, { "x.md": X.replace("Alpha", "Alpha ONE"), "y.md": "Draft y\n" }, "Draft 1");
    await open(dir, "main");
    const versions = (await git.log({ fs, dir })).length;
    await combineDraft({ projectDir: dir, from: "Ideas", files: ["x.md"] });
    expect((await git.log({ fs, dir })).length).toBe(versions + 1);
    await open(dir, "Ideas");
    await save(dir, { "x.md": X.replace("Echo", "Echo TWO") }, "Alpha back as it was, Echo changed");
    await open(dir, "main");
    expect(await combineDraft({ projectDir: dir, from: "Ideas", files: ["x.md"] })).toEqual({ filesChanged: true, combinedFiles: [], keptBothFiles: [] });
    expect(await text(dir, "x.md")).toBe(X.replace("Echo", "Echo TWO"));
    expect(named(await compareWithMainDraft(dir, "Ideas"))).toEqual({ draft: ["y.md"], main: [] });
  });

  test("a file copied before starts from the text that was copied: only a passage both changed since is one to decide", async () => {
    const X = "Alpha\n\nBravo\n\nCharlie\n\nDelta\n\nEcho\n";
    const dir = await book({ "x.md": X, "y.md": "y\n", "z.md": X });
    await start(dir, "Ideas");
    await save(dir, { "x.md": X.replace("Alpha", "Alpha ONE"), "y.md": "Draft y\n", "z.md": X.replace("Alpha", "Alpha ONE") }, "Draft 1");
    await open(dir, "main");
    await combineDraft({ projectDir: dir, from: "Ideas", files: ["x.md", "z.md"] });
    // The Main draft goes on with the copied passage of x.md, and with another passage of z.md.
    await save(dir, { "x.md": X.replace("Alpha", "Alpha ONE, polished"), "z.md": X.replace("Alpha", "Alpha ONE").replace("Echo", "Echo, in Main") }, "Main goes on");
    // The draft leaves x.md alone and changes the copied passage of z.md again.
    await open(dir, "Ideas");
    await save(dir, { "z.md": X.replace("Alpha", "Alpha TWO") }, "Draft 2");
    await open(dir, "main");
    const was = await git.resolveRef({ fs, dir, ref: "HEAD" });
    expect(await combineDraft({ projectDir: dir, from: "Ideas" })).toEqual({ filesChanged: true, combinedFiles: [], keptBothFiles: [] });
    expect([await text(dir, "x.md"), await text(dir, "y.md")]).toEqual([X.replace("Alpha", "Alpha ONE, polished"), "Draft y\n"]);
    expect(await text(dir, "z.md")).toBe(X.replace("Alpha", "Alpha TWO").replace("Echo", "Echo, in Main"));
    // One version on top of the one before, which holds the draft's too: the histories have joined.
    expect((await git.readCommit({ fs, dir, oid: await git.resolveRef({ fs, dir, ref: "HEAD" }) })).commit.parent).toEqual([was, await git.resolveRef({ fs, dir, ref: "Ideas" })]);
    expect(await clean(dir)).toBe(true);
  });

  test("a ticked deletion that leaves the book with no file is made", async () => {
    const dir = await book({ "only.md": "Only\n" });
    await start(dir, "Ideas");
    await save(dir, { "only.md": null, "new.md": "New\n" }, "Draft");
    await open(dir, "main");
    await combineDraft({ projectDir: dir, from: "Ideas", files: ["only.md"] });
    expect([exists(dir, "only.md"), exists(dir, "new.md")]).toEqual([false, false]);
    expect(await clean(dir)).toBe(true);
  });

  test("drafts that each hold the other's older work, combined on its own, can still be combined", async () => {
    const dir = await book();
    const cli = (...args: string[]) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.test", ...args], { cwd: dir }).toString().trim();
    cli("remote", "add", "origin", "https://example.test/book.git");
    await start(dir, "Ideas");
    await save(dir, { "title-page.md": "# Ideas title\n" }, "Ideas 1");
    // The Main draft has work online that is not here, and work here that is not online.
    await open(dir, "main");
    await start(dir, "elsewhere");
    const online = await save(dir, { "03-north-gate.md": "Online gate\n" }, "Online");
    await open(dir, "main");
    cli("update-ref", "refs/remotes/origin/main", online);
    cli("branch", "-D", "elsewhere");
    await save(dir, { "02-the-market.md": "Local market\n" }, "Local");
    // Get on the draft takes both.
    await open(dir, "Ideas");
    await combineDraft({ projectDir: dir, from: "main" });
    await save(dir, { "01-arrival.md": "Ideas arrival\n" }, "Ideas 2");
    // Then the Main draft is combined with its online copy, as a sync does, and goes on.
    await open(dir, "main");
    cli("merge", "-q", "--no-edit", online);
    await save(dir, { "02-the-market.md": "Local market, again\n" }, "Main 3");
    const copied = await combineDraft({ projectDir: dir, from: "Ideas" });
    expect([await text(dir, "title-page.md"), await text(dir, "01-arrival.md"), await text(dir, "03-north-gate.md")]).toEqual(["# Ideas title\n", "Ideas arrival\n", "Online gate\n"]);
    // Only the Main draft changed the market since both last had it the same: nothing to decide.
    expect(await text(dir, "02-the-market.md")).toBe("Local market, again\n");
    expect(copied.combinedFiles).toEqual([]);
    expect(await clean(dir)).toBe(true);
    // The histories have joined: the draft's version is part of the Main draft's, and Get on the draft simply moves it on.
    expect(await git.isDescendent({ fs, dir, oid: await git.resolveRef({ fs, dir, ref: "HEAD" }), ancestor: await git.resolveRef({ fs, dir, ref: "Ideas" }) })).toBe(true);
    await open(dir, "Ideas");
    expect((await combineDraft({ projectDir: dir, from: "main" })).filesChanged).toBe(true);
    expect(await git.resolveRef({ fs, dir, ref: "Ideas" })).toBe(await git.resolveRef({ fs, dir, ref: "main" }));
  });

  test("Copy of every file the draft has: the histories join, so the draft can be deleted without losing a version", async () => {
    const dir = await both();
    const draft = await git.resolveRef({ fs, dir, ref: "Second-edition" });
    const { notInMain } = (await compareWithMainDraft(dir, "Second-edition"))!;
    await combineDraft({ projectDir: dir, from: "Second-edition", files: notInMain.map((f) => f.path) });
    expect(await git.isDescendent({ fs, dir, oid: await git.resolveRef({ fs, dir, ref: "HEAD" }), ancestor: draft })).toBe(true);
  });

  test("Copy over a passage the Main draft changed too: two takes, named after the two drafts", async () => {
    const dir = await both();
    const r = await combineDraft({ projectDir: dir, from: "Second-edition", files: ["01-arrival.md"] });
    expect(r.combinedFiles).toEqual(["01-arrival.md"]);
    expect(await text(dir, "01-arrival.md")).toContain("old pier.\n=======\nThe bus leaves you at the north gate.");
    expect(await waiting(dir)).toEqual({ "01-arrival.md": { yours: "main", other: "Second-edition" } });
    // Settled in the editor, the record goes with it.
    await put(dir, "01-arrival.md", "Decided\n");
    expect(await waiting(dir)).toEqual({});
  });

  test("a picture changed in both is kept as two files, the second named after the draft", async () => {
    const dir = await book();
    await start(dir, "Second-edition");
    await save(dir, { "art/cover.png": PNG(2), "logo.svg": "<svg>draft</svg>\n" }, "Draft");
    await open(dir, "main");
    await save(dir, { "art/cover.png": PNG(3), "logo.svg": "<svg>main</svg>\n" }, "Main");
    const r = await combineDraft({ projectDir: dir, from: "Second-edition" });
    expect(r.combinedFiles).toEqual([]);
    expect(r.keptBothFiles.sort((a, b) => a.path.localeCompare(b.path))).toEqual([
      { path: "art/cover.png", onlinePath: "art/cover.Second-edition.png" },
      { path: "logo.svg", onlinePath: "logo.Second-edition.svg" },
    ]);
    expect(new Uint8Array(await readFile(path.join(dir, "art/cover.png")))).toEqual(PNG(3));
    expect(new Uint8Array(await readFile(path.join(dir, "art/cover.Second-edition.png")))).toEqual(PNG(2));
    expect(await text(dir, "logo.svg")).toBe("<svg>main</svg>\n");
    expect(await clean(dir)).toBe(true);
  });

  test("an edit beats a deletion either way; a deletion nobody edited is taken", async () => {
    const dir = await book();
    await start(dir, "Second-edition");
    await save(dir, { "01-arrival.md": null, "02-the-market.md": "Edited in the draft\n", "03-north-gate.md": null }, "Draft");
    await open(dir, "main");
    await save(dir, { "01-arrival.md": "Edited in Main\n", "02-the-market.md": null }, "Main");
    await combineDraft({ projectDir: dir, from: "Second-edition" });
    expect(await text(dir, "01-arrival.md")).toBe("Edited in Main\n");
    expect(await text(dir, "02-the-market.md")).toBe("Edited in the draft\n");
    expect(exists(dir, "03-north-gate.md")).toBe(false);
    expect(await clean(dir)).toBe(true);
  });

  test("a file deleted in Main and edited in the draft is settled by Get, and stays the draft's", async () => {
    const dir = await book();
    await start(dir, "Second-edition");
    await save(dir, { "02-the-market.md": "Edited in the draft\n" }, "Draft");
    await open(dir, "main");
    await save(dir, { "02-the-market.md": null }, "Main");
    await open(dir, "Second-edition");
    expect(named(await compareWithMainDraft(dir))!.main).toEqual(["02-the-market.md"]);
    expect((await combineDraft({ projectDir: dir, from: "main" })).filesChanged).toBe(false);
    expect(await text(dir, "02-the-market.md")).toBe("Edited in the draft\n");
    expect(named(await compareWithMainDraft(dir))).toEqual({ draft: ["02-the-market.md"], main: [] });
    // With nothing left to settle, Get makes no version.
    const settled = await git.resolveRef({ fs, dir, ref: "HEAD" });
    await combineDraft({ projectDir: dir, from: "main" });
    expect(await git.resolveRef({ fs, dir, ref: "HEAD" })).toBe(settled);
  });

  test("a book that keeps Windows line endings on disk only: another draft's changes come in", async () => {
    const dir = await both();
    await git.setConfig({ fs, dir, path: "core.autocrlf", value: "true" });
    for (const f of ["01-arrival.md", "02-the-market.md", "title-page.md"]) await put(dir, f, (await text(dir, f)).replace(/\n/g, "\r\n"));
    const r = await combineDraft({ projectDir: dir, from: "Second-edition" });
    expect(r.combinedFiles).toEqual(["01-arrival.md"]);
    expect(await text(dir, "title-page.md")).toContain("Second edition");
  });

  test("the same new file in both, written differently, becomes two takes in the one file", async () => {
    const dir = await book();
    await start(dir, "Second-edition");
    await save(dir, { "map-notes.md": "Draft's notes\n" }, "Draft");
    await open(dir, "main");
    await save(dir, { "map-notes.md": "Main's notes\n" }, "Main");
    const r = await combineDraft({ projectDir: dir, from: "Second-edition" });
    expect(r.combinedFiles).toEqual(["map-notes.md"]);
    expect(await text(dir, "map-notes.md")).toBe("<<<<<<< your version\nMain's notes\n=======\nDraft's notes\n>>>>>>> online version\n");
  });

  test("drafts with nothing in common are refused and nothing changes; so are a missing draft and the open one", async () => {
    const dir = await book();
    await git.commit({ fs, dir, message: "Website", author, parent: [], ref: "refs/heads/gh-pages" });
    const before = await git.resolveRef({ fs, dir, ref: "HEAD" });
    await expect(combineDraft({ projectDir: dir, from: "gh-pages" })).rejects.toThrow("no versions in common");
    await expect(combineDraft({ projectDir: dir, from: "gone" })).rejects.toThrow("Couldn't find");
    await expect(combineDraft({ projectDir: dir, from: "main" })).rejects.toThrow("already open");
    expect(await git.resolveRef({ fs, dir, ref: "HEAD" })).toBe(before);
    expect(await clean(dir)).toBe(true);
  });

  test("a file this computer keeps out of its versions is never written over", async () => {
    const dir = await book();
    await start(dir, "Second-edition");
    await save(dir, { "scratch.md": "The draft's\n", "title-page.md": "Draft\n" }, "Draft");
    await open(dir, "main");
    await writeFile(path.join(dir, ".git", "info", "exclude"), "scratch.md\n");
    await put(dir, "scratch.md", "Mine, kept out of versions\n");
    const before = await git.resolveRef({ fs, dir, ref: "HEAD" });
    await expect(combineDraft({ projectDir: dir, from: "Second-edition" })).rejects.toThrow('"scratch.md" here would be overwritten, so nothing was changed');
    expect(await git.resolveRef({ fs, dir, ref: "HEAD" })).toBe(before);
    expect(await text(dir, "scratch.md")).toBe("Mine, kept out of versions\n");
    expect(await text(dir, "title-page.md")).toBe("# The Salt Road\n");
  });

  test("while the files are written the draft is on the version it was on; cut short, a second Get finishes it", async () => {
    const dir = await both();
    const before = await git.resolveRef({ fs, dir, ref: "HEAD" });
    const real = gitFs.promises.writeFile as (...args: unknown[]) => Promise<void>;
    let during: string | undefined;
    const spy = spyOn(gitFs.promises, "writeFile").mockImplementation((async (file: unknown, ...rest: unknown[]) => {
      if (!String(file).endsWith("title-page.md")) return real(file, ...rest);
      during = await git.resolveRef({ fs, dir, ref: "HEAD" });
      throw Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" });
    }) as never);
    await expect(combineDraft({ projectDir: dir, from: "Second-edition" }).finally(() => spy.mockRestore())).rejects.toThrow();
    expect([during, await git.resolveRef({ fs, dir, ref: "HEAD" })]).toEqual([before, before]);

    const again = await combineDraft({ projectDir: dir, from: "Second-edition" });
    expect(again.combinedFiles).toEqual(["01-arrival.md"]);
    expect(await text(dir, "title-page.md")).toBe("# The Salt Road\n\nSecond edition\n");
    expect(await text(dir, "03-north-gate.md")).toContain("Open every day.");
    expect(await clean(dir)).toBe(true);
  });

  test("files that start from different versions, cut short between them: what came is one plain version, and a second Copy finishes it", async () => {
    const X = "Alpha\n\nBravo\n\nCharlie\n\nDelta\n\nEcho\n";
    const dir = await book({ "w.md": X, "z.md": X });
    await start(dir, "Ideas");
    await save(dir, { "w.md": X.replace("Alpha", "Alpha, in the draft"), "z.md": X.replace("Alpha", "Alpha ONE") }, "Draft 1");
    await open(dir, "main");
    // w.md starts from the last version both have; z.md, copied on its own afterwards, from the version it was copied into.
    await save(dir, { "w.md": X.replace("Echo", "Echo, in Main") }, "Main's own");
    await combineDraft({ projectDir: dir, from: "Ideas", files: ["z.md"] });
    await save(dir, { "z.md": X.replace("Alpha", "Alpha ONE").replace("Echo", "Echo, in Main") }, "Main goes on");
    await open(dir, "Ideas");
    await save(dir, { "z.md": X.replace("Alpha", "Alpha TWO") }, "Draft 2");
    await open(dir, "main");
    const was = await git.resolveRef({ fs, dir, ref: "HEAD" });
    const real = gitFs.promises.writeFile as (...args: unknown[]) => Promise<void>;
    const spy = spyOn(gitFs.promises, "writeFile").mockImplementation(((file: unknown, ...rest: unknown[]) =>
      String(file).endsWith("z.md") ? Promise.reject(Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" })) : real(file, ...rest)) as never);
    await expect(combineDraft({ projectDir: dir, from: "Ideas" }).finally(() => spy.mockRestore())).rejects.toThrow();
    // w.md came, as one version on the one before. No version made on the way is in the draft.
    expect(await text(dir, "w.md")).toBe(X.replace("Alpha", "Alpha, in the draft").replace("Echo", "Echo, in Main"));
    expect((await git.readCommit({ fs, dir, oid: await git.resolveRef({ fs, dir, ref: "HEAD" }) })).commit.parent).toEqual([was]);

    expect((await combineDraft({ projectDir: dir, from: "Ideas" })).combinedFiles).toEqual([]);
    expect(await text(dir, "z.md")).toBe(X.replace("Alpha", "Alpha TWO").replace("Echo", "Echo, in Main"));
    expect(await clean(dir)).toBe(true);
  });

  test("a file the computer can't write leaves every file as it was", async () => {
    const dir = await both();
    const before = await git.resolveRef({ fs, dir, ref: "HEAD" });
    // The draft's new file sits in a folder where this computer has a file it does not track.
    await open(dir, "Second-edition");
    await save(dir, { "maps/north.md": "Map\n" }, "Map");
    await open(dir, "main");
    await writeFile(path.join(dir, ".git", "info", "exclude"), "maps\n");
    await rm(path.join(dir, "maps"), { recursive: true, force: true });
    await writeFile(path.join(dir, "maps"), "a file, not a folder\n");
    await expect(combineDraft({ projectDir: dir, from: "Second-edition" })).rejects.toThrow("nothing was changed");
    expect(await git.resolveRef({ fs, dir, ref: "HEAD" })).toBe(before);
    expect(await text(dir, "title-page.md")).toBe("# The Salt Road\n");
    expect(await text(dir, "01-arrival.md")).toContain("old pier");
    expect(await waiting(dir)).toEqual({});
  });
});

test("a passage already waiting to be decided keeps its own labels when another draft comes in cleanly", async () => {
  const passage = "<<<<<<< your version\nMine.\n=======\nOnline.\n>>>>>>> online version\n";
  const dir = await book({ "a.md": "One.\n\nTwo.\n\nThree.\n" });
  await start(dir, "Second-edition");
  await save(dir, { "a.md": "One, from the draft.\n\nTwo.\n\nThree.\n" }, "Draft");
  await open(dir, "main");
  await save(dir, { "a.md": `One.\n\nTwo.\n\n${passage}` }, "Main");
  const r = await combineDraft({ projectDir: dir, from: "Second-edition" });
  expect(await text(dir, "a.md")).toBe(`One, from the draft.\n\nTwo.\n\n${passage}`);
  expect(r.combinedFiles).toEqual([]);
  expect(await waiting(dir)).toEqual({ "a.md": undefined });
});

test("whose the takes are is kept for each draft, while another one is open", async () => {
  const dir = await book();
  await start(dir, "Second-edition");
  await save(dir, { "title-page.md": "Draft's title\n" }, "Draft");
  await open(dir, "main");
  await save(dir, { "title-page.md": "Main's title\n" }, "Main");
  await open(dir, "Second-edition");
  await combineDraft({ projectDir: dir, from: "main" });
  const takes = { "title-page.md": { yours: "Second-edition", other: "main" } };
  expect(await waiting(dir)).toEqual(takes);
  await open(dir, "main");
  expect(await waiting(dir)).toEqual({});
  await open(dir, "Second-edition");
  expect(await waiting(dir)).toEqual(takes);
});

test("the files to decide: each passage's two takes in order, half a passage left out, CRLF read as LF", async () => {
  const passage = (a: string, b: string) => `<<<<<<< your version\n${a}\n=======\n${b}\n>>>>>>> online version\n`;
  const dir = await book({
    "b.md": `One.\n\n${passage("Mine 1.", "Theirs 1.")}\nTwo.\n\n${passage("Mine 2.", "Theirs 2.")}`.replace(/\n/g, "\r\n"),
    "a.css": passage("h1 { color: red }", "h1 { color: blue }"),
    "half.md": "<<<<<<< your version\nMine.\n",
    "plain.md": "A heading\n=======\n",
    "art/cover.png": PNG(1),
  });
  expect(await filesToDecide(dir)).toEqual([
    { path: "a.css", passages: [{ yours: "h1 { color: red }\n", other: "h1 { color: blue }\n" }] },
    { path: "b.md", passages: [{ yours: "Mine 1.\n", other: "Theirs 1.\n" }, { yours: "Mine 2.\n", other: "Theirs 2.\n" }] },
  ]);
});

describe("with an online copy", () => {
  async function clone(): Promise<Harness> {
    const h = await setupClone();
    cleanups.push(() => h.cleanup());
    return h;
  }

  test("an online Main draft that is simply ahead counts as the Main draft", async () => {
    const h = await clone();
    await start(h.projectDir, "Second-edition");
    const before = await git.resolveRef({ fs, dir: h.projectDir, ref: "main" });
    const tip = await serverCommit(h.serverDir, { "chapter-02.md": "# Two\n" }, "Added chapter two");
    await refreshRemoteCopies({ projectDir: h.projectDir });
    expect(named(await compareWithMainDraft(h.projectDir))).toEqual({ draft: [], main: ["chapter-02.md"] });
    expect(await git.resolveRef({ fs, dir: h.projectDir, ref: "main" })).toBe(before); // looking moves nothing
    await combineDraft({ projectDir: h.projectDir, from: "main" });
    expect(await text(h.projectDir, "chapter-02.md")).toBe("# Two\n");
    // Opened, it is as it is online.
    await switchBranch({ projectDir: h.projectDir, branch: "main" });
    expect(await git.resolveRef({ fs, dir: h.projectDir, ref: "main" })).toBe(tip);
    expect(await text(h.projectDir, "chapter-02.md")).toBe("# Two\n");
  });

  test("with new work in the Main draft both here and online, Get takes both", async () => {
    const h = await clone();
    await save(h.projectDir, { "here.md": "Here\n" }, "Mine");
    await start(h.projectDir, "Second-edition");
    await open(h.projectDir, "main");
    await save(h.projectDir, { "here-too.md": "Here too\n" }, "Mine");
    await open(h.projectDir, "Second-edition");
    await serverCommit(h.serverDir, { "chapter-02.md": "# Two\n" }, "Added chapter two");
    await refreshRemoteCopies({ projectDir: h.projectDir });
    expect(named(await compareWithMainDraft(h.projectDir))!.main).toEqual(["chapter-02.md", "here-too.md"]);
    expect(await compareWithMainDraftFile(h.projectDir, "chapter-02.md")).toEqual({ binary: false, main: "# Two\n", draft: "" });
    expect((await combineDraft({ projectDir: h.projectDir, from: "main" })).filesChanged).toBe(true);
    expect(await text(h.projectDir, "chapter-02.md")).toBe("# Two\n");
    expect(await text(h.projectDir, "here-too.md")).toBe("Here too\n");
    expect(named(await compareWithMainDraft(h.projectDir))!.main).toEqual([]);
  });

  test("a draft that is only online can be compared and copied from", async () => {
    const h = await clone();
    await git.branch({ fs, dir: h.serverDir, ref: "Graces-draft", checkout: true });
    await serverCommit(h.serverDir, { "chapter-02.md": "# Two\n" }, "Grace");
    await git.checkout({ fs, dir: h.serverDir, ref: "main" });
    await refreshRemoteCopies({ projectDir: h.projectDir });
    expect(named(await compareWithMainDraft(h.projectDir, "Graces-draft"))).toEqual({ draft: ["chapter-02.md"], main: [] });
    await combineDraft({ projectDir: h.projectDir, from: "Graces-draft", files: ["chapter-02.md"] });
    expect(await text(h.projectDir, "chapter-02.md")).toBe("# Two\n");
  });

  test("a file goes back to how it is online", async () => {
    const h = await clone();
    const online = await text(h.projectDir, "chapter-01.md");
    await put(h.projectDir, "chapter-01.md", "Mine\n");
    await restoreFiles({ projectDir: h.projectDir, files: ["chapter-01.md"], from: { online: true } });
    expect(await text(h.projectDir, "chapter-01.md")).toBe(online);
    expect(await messages(h.projectDir)).toContain(RESTORE_BACKUP_MESSAGE);
  });
});

describe("restoreFiles", () => {
  test("several files go back to a version in one step, with how they were kept as a version", async () => {
    const dir = await book();
    const then = await git.resolveRef({ fs, dir, ref: "HEAD" });
    await save(dir, { "01-arrival.md": "Later\n", "added.md": "Added later\n", "03-north-gate.md": null }, "Later");
    await put(dir, "01-arrival.md", "Not in a version\n");
    await put(dir, "title-page.md", "Left alone\n");
    await restoreFiles({ projectDir: dir, files: ["01-arrival.md", "added.md", "03-north-gate.md"], from: { version: then }, authorName: "Ada" });
    expect(await text(dir, "01-arrival.md")).toBe(BASE["01-arrival.md"]);
    expect(exists(dir, "added.md")).toBe(false); // that version had no such file
    expect(await text(dir, "03-north-gate.md")).toBe(BASE["03-north-gate.md"]); // and had this one
    expect(await text(dir, "title-page.md")).toBe("Left alone\n");
    const [top] = await git.log({ fs, dir, depth: 1 });
    expect(top!.commit.message.trim()).toBe(RESTORE_BACKUP_MESSAGE);
    expect(top!.commit.author.name).toBe("Ada");
    expect(Buffer.from((await git.readBlob({ fs, dir, oid: top!.oid, filepath: "01-arrival.md" })).blob).toString()).toBe("Not in a version\n");
    // What came back is ordinary unsaved-to-a-version work, so the next version holds it.
    const provider = providerFor(await detectProjectSource(dir));
    await provider.snapshot({ projectDir: dir, message: "After" });
    expect(await clean(dir)).toBe(true);
  });

  test("the whole book goes back to a version: changed, removed, added and linked files, and scripts", async () => {
    const dir = await book({ ...BASE, "tools/build.sh": "#!/bin/sh\n" });
    fs.chmodSync(path.join(dir, "tools/build.sh"), 0o755);
    await symlink("title-page.md", path.join(dir, "start.md"));
    await git.add({ fs, dir, filepath: ["tools/build.sh", "start.md"] });
    const then = await git.commit({ fs, dir, message: "Linked", author });
    await rm(path.join(dir, "start.md"));
    await save(dir, { "01-arrival.md": "Later\n", "maps/north.md": "Map\n", "start.md": "Its own file\n", "tools/build.sh": null }, "Later");
    await put(dir, "title-page.md", "Not in a version\n");
    await restoreFiles({ projectDir: dir, files: null, from: { version: then }, authorName: "Ada" });
    expect(await text(dir, "01-arrival.md")).toBe(BASE["01-arrival.md"]);
    expect(await text(dir, "title-page.md")).toBe(BASE["title-page.md"]);
    expect(exists(dir, "maps/north.md")).toBe(false);
    expect(fs.readlinkSync(path.join(dir, "start.md"))).toBe("title-page.md");
    expect(fs.statSync(path.join(dir, "tools/build.sh")).mode & 0o111).not.toBe(0);
    const [top] = await git.log({ fs, dir, depth: 1 });
    expect([top!.commit.message.trim(), top!.commit.author.name]).toEqual([RESTORE_BACKUP_MESSAGE, "Ada"]);
    // And forward again, to the version just kept.
    await restoreFiles({ projectDir: dir, files: null, from: { version: top!.oid } });
    expect(await text(dir, "title-page.md")).toBe("Not in a version\n");
    expect(await text(dir, "start.md")).toBe("Its own file\n");
    expect(await text(dir, "maps/north.md")).toBe("Map\n");
  });

  test("the whole book goes back to a version where a folder was a file, and a file a folder", async () => {
    const dir = await book({ notes: "All the notes\n", "ideas/a.md": "An idea\n", "01.md": "One\n" });
    const first = await git.resolveRef({ fs, dir, ref: "HEAD" });
    await save(dir, { notes: null, "ideas/a.md": null }, "Both gone");
    fs.rmSync(path.join(dir, "ideas"), { recursive: true });
    await save(dir, { "notes/a.md": "A\n", ideas: "One file of ideas\n" }, "A folder where the file was, a file where the folder was");
    await restoreFiles({ projectDir: dir, files: null, from: { version: first } });
    expect([await text(dir, "notes"), await text(dir, "ideas/a.md")]).toEqual(["All the notes\n", "An idea\n"]);
  });

  test("some files go back to a version: a script as a script, a link as a link", async () => {
    const dir = await book({ ...BASE, "tools/build.sh": "#!/bin/sh\n" });
    fs.chmodSync(path.join(dir, "tools/build.sh"), 0o755);
    await symlink("title-page.md", path.join(dir, "start.md"));
    await git.add({ fs, dir, filepath: ["tools/build.sh", "start.md"] });
    const then = await git.commit({ fs, dir, message: "Linked", author });
    await rm(path.join(dir, "start.md"));
    await save(dir, { "start.md": "Its own file\n", "tools/build.sh": null, "01-arrival.md": "Later\n" }, "Later");
    await restoreFiles({ projectDir: dir, files: ["tools/build.sh", "start.md"], from: { version: then } });
    expect((fs.statSync(path.join(dir, "tools/build.sh")).mode & 0o111) !== 0).toBe(true);
    expect(fs.readlinkSync(path.join(dir, "start.md"))).toBe("title-page.md");
    expect(await text(dir, "01-arrival.md")).toBe("Later\n");
  });

  test("a restored book is unsaved work: it is listed, and the next version holds it", async () => {
    const dir = await book();
    const then = await git.resolveRef({ fs, dir, ref: "HEAD" });
    await save(dir, { "01-arrival.md": "Later\n", "maps/north.md": "Map\n", "title-page.md": null }, "Later");
    await restoreFiles({ projectDir: dir, files: null, from: { version: then } });
    expect((await listUnversionedChanges(dir))!.files).toEqual(["01-arrival.md", "maps/north.md", "title-page.md"]);
    await providerFor(await detectProjectSource(dir)).snapshot({ projectDir: dir, message: "Back" });
    const [[top], old] = await Promise.all([git.log({ fs, dir, depth: 1 }), git.readCommit({ fs, dir, oid: then })]);
    expect(top!.commit.tree).toBe(old.commit.tree);
    expect(await clean(dir)).toBe(true);
  });

  test("a book that shares its repository goes back alone", async () => {
    const dir = await book({ "one/manifest.yaml": "title: One\n", "one/a.md": "A\n", "one-notes.md": "N\n", "two/manifest.yaml": "title: Two\n", "two/b.md": "B\n" });
    const then = await git.resolveRef({ fs, dir, ref: "HEAD" });
    await save(dir, { "one/a.md": "A later\n", "one/new.md": "New\n", "one-notes.md": "N later\n", "two/b.md": "B later\n" }, "Later");
    await restoreFiles({ projectDir: path.join(dir, "one"), files: null, from: { version: then } });
    expect([await text(dir, "one/a.md"), exists(dir, "one/new.md"), await text(dir, "one-notes.md"), await text(dir, "two/b.md")]).toEqual(["A\n", false, "N later\n", "B later\n"]);
  });

  test("a file goes back to how it is in another draft", async () => {
    const dir = await book();
    await start(dir, "Second-edition");
    await save(dir, { "title-page.md": "Draft\n" }, "Draft");
    await restoreFiles({ projectDir: dir, files: ["title-page.md"], from: { draft: "main" } });
    expect(await text(dir, "title-page.md")).toBe("# The Salt Road\n");
    expect(named(await compareWithMainDraft(dir))).toEqual({ draft: [], main: [] });
  });

  test("a failure part-way leaves every file as it was", async () => {
    const dir = await book({ ...BASE, "maps/north.md": "Map\n" });
    const then = await git.resolveRef({ fs, dir, ref: "HEAD" });
    await save(dir, { "01-arrival.md": "Later\n", "maps/north.md": null }, "Later");
    await rm(path.join(dir, "maps"), { recursive: true, force: true });
    await writeFile(path.join(dir, ".git", "info", "exclude"), "maps\n");
    await writeFile(path.join(dir, "maps"), "a file, not a folder\n");
    await expect(restoreFiles({ projectDir: dir, files: ["01-arrival.md", "maps/north.md"], from: { version: then } })).rejects.toThrow("didn't finish");
    expect(await text(dir, "01-arrival.md")).toBe("Later\n");
    expect(await text(dir, "maps")).toBe("a file, not a folder\n");
    expect(fs.existsSync(path.join(dir, ".git", "gutterpress-switch.json"))).toBe(false);
  });

  test("no file chosen: nothing is put back", async () => {
    const dir = await book();
    const then = await git.resolveRef({ fs, dir, ref: "HEAD" });
    await save(dir, { "01-arrival.md": "Later\n" }, "Later");
    await restoreFiles({ projectDir: dir, files: [], from: { version: then } });
    expect(await text(dir, "01-arrival.md")).toBe("Later\n");
  });

  test("a path outside the book is refused, spelled out or through a link", async () => {
    const dir = await book();
    const then = await git.resolveRef({ fs, dir, ref: "HEAD" });
    for (const bad of ["../outside.md", "/etc/hosts", "a/../../b.md"]) {
      await expect(restoreFiles({ projectDir: dir, files: [bad], from: { version: then } })).rejects.toThrow("inside the book");
    }
    const outside = await mkdtemp(path.join(tmpdir(), "gutterpress-outside-"));
    cleanups.push(() => rm(outside, { recursive: true, force: true }));
    await save(dir, { "art/cover.png": null }, "No art");
    await rm(path.join(dir, "art"), { recursive: true, force: true });
    await symlink(outside, path.join(dir, "art"));
    await expect(restoreFiles({ projectDir: dir, files: ["art/cover.png"], from: { version: then } })).rejects.toThrow();
    expect(fs.readdirSync(outside)).toEqual([]);
  });

  test("a source that isn't there is refused before anything is touched", async () => {
    const dir = await book();
    await put(dir, "title-page.md", "Mine\n");
    await expect(restoreFiles({ projectDir: dir, files: ["title-page.md"], from: { online: true } })).rejects.toThrow("online copy");
    await expect(restoreFiles({ projectDir: dir, files: ["title-page.md"], from: { draft: "gone" } })).rejects.toThrow("Couldn't find");
    expect(await text(dir, "title-page.md")).toBe("Mine\n");
    expect(await messages(dir)).toEqual(["First version"]);
  });
});

describe("decidePassage", () => {
  const block = (yours: string, other: string, nl = "\n") => `<<<<<<< your version${nl}${yours}=======${nl}${other}>>>>>>> online version${nl}`;

  test("each choice keeps its text, drops the marker lines and leaves the rest of the file alone", async () => {
    for (const kept of ["Mine.\n", "Theirs.\n", "Mine.\n\nTheirs.\n"]) {
      const dir = await book({ "a.md": `# A\n\n${block("Mine.\n", "Theirs.\n")}\nAfter.\n` });
      await decidePassage({ projectDir: dir, path: "a.md", at: 0, yours: "Mine.\n", other: "Theirs.\n", keep: kept });
      expect(await text(dir, "a.md")).toBe(`# A\n\n${kept}\nAfter.\n`);
    }
  });

  test("the second of two blocks, in a file with Windows line endings, which it keeps", async () => {
    const nl = "\r\n";
    const dir = await book({ "a.md": `# A${nl}${nl}${block(`One.${nl}`, `Uno.${nl}`, nl)}${nl}${block(`Two.${nl}`, `Dos.${nl}`, nl)}${nl}After.${nl}` });
    await decidePassage({ projectDir: dir, path: "a.md", at: 1, yours: "Two.\n", other: "Dos.\n", keep: "Two.\n\nDos.\n" });
    expect(await text(dir, "a.md")).toBe(`# A${nl}${nl}${block(`One.${nl}`, `Uno.${nl}`, nl)}${nl}Two.${nl}${nl}Dos.${nl}${nl}After.${nl}`);
  });

  test("the second of two passages with the same takes", async () => {
    const twice = (second: string) => `${block("Mine.\n", "Theirs.\n")}\nBetween.\n\n${second}`;
    const dir = await book({ "a.md": twice(block("Mine.\n", "Theirs.\n")) });
    await decidePassage({ projectDir: dir, path: "a.md", at: 1, yours: "Mine.\n", other: "Theirs.\n", keep: "Theirs.\n" });
    expect(await text(dir, "a.md")).toBe(twice("Theirs.\n"));
  });

  test("the rest of a file that isn't UTF-8 stays as it is, byte for byte", async () => {
    const around = Buffer.from("Caf\xe9.\n", "latin1");
    const dir = await book({ "a.md": new Uint8Array(Buffer.concat([around, Buffer.from(block("Mine é.\n", "Theirs.\n")), around])) });
    await decidePassage({ projectDir: dir, path: "a.md", at: 0, yours: "Mine é.\n", other: "Theirs.\n", keep: "Mine é.\n" });
    expect(Buffer.compare(await readFile(path.join(dir, "a.md")), Buffer.concat([around, Buffer.from("Mine é.\n"), around]))).toBe(0);
  });

  test("a side with no text, and a passage at the very end of the file", async () => {
    const dir = await book({ "a.md": block("", "Theirs.\n").trimEnd() });
    await decidePassage({ projectDir: dir, path: "a.md", at: 0, yours: "", other: "Theirs.\n", keep: "Theirs.\n" });
    expect(await text(dir, "a.md")).toBe("Theirs.\n");
  });

  test("a passage that no longer reads as the author saw it is refused and nothing is written", async () => {
    const before = `${block("Mine, edited since.\n", "Theirs.\n")}`;
    const dir = await book({ "a.md": before });
    await expect(decidePassage({ projectDir: dir, path: "a.md", at: 0, yours: "Mine.\n", other: "Theirs.\n", keep: "Mine.\n" })).rejects.toThrow("has changed");
    expect(await text(dir, "a.md")).toBe(before);
  });

  test("a file saved again while its passage is being settled keeps what was saved", async () => {
    const dir = await book({ "a.md": `Intro.\n\n${block("Mine.\n", "Theirs.\n")}`, "other.md": "x\n" });
    await put(dir, "other.md", "Not in a version yet, so one is made first\n");
    const typed = `Intro, and a sentence just typed.\n\n${block("Mine.\n", "Theirs.\n")}`;
    // The editor saves the chapter while that version is being made.
    const real = gitFs.rmSync;
    let saved = false;
    const spy = spyOn(gitFs, "rmSync").mockImplementation(((file: fs.PathLike, options?: fs.RmOptions) => {
      if (!saved && String(file).includes(".git") && !String(file).endsWith(".json")) {
        saved = true;
        fs.writeFileSync(path.join(dir, "a.md"), typed);
      }
      return real(file, options);
    }) as typeof gitFs.rmSync);
    const failed = await decidePassage({ projectDir: dir, path: "a.md", at: 0, yours: "Mine.\n", other: "Theirs.\n", keep: "Mine.\n" }).catch(String);
    spy.mockRestore();
    expect(failed).toContain('"a.md" changed while this was being done, so nothing was changed');
    expect(saved).toBe(true);
    expect(await text(dir, "a.md")).toBe(typed);
  });

  test("a path that leaves the book through a linked folder is refused", async () => {
    const dir = await book({ "a.md": "A\n" });
    const outside = await mkdtemp(path.join(tmpdir(), "gutterpress-outside-"));
    cleanups.push(() => rm(outside, { recursive: true, force: true }));
    await writeFile(path.join(outside, "a.md"), block("Mine.\n", "Theirs.\n"));
    await symlink(outside, path.join(dir, "shared"));
    const decided = decidePassage({ projectDir: dir, path: "shared/a.md", at: 0, yours: "Mine.\n", other: "Theirs.\n", keep: "Mine.\n" });
    await expect(decided).rejects.toThrow("inside the book");
    expect(await readFile(path.join(outside, "a.md"), "utf8")).toBe(block("Mine.\n", "Theirs.\n"));
  });

  test("what the file held is a version before it is rewritten", async () => {
    const dir = await book({ "a.md": "A\n" });
    const held = `Just typed.\n\n${block("Mine.\n", "Theirs.\n")}`;
    await put(dir, "a.md", held);
    await decidePassage({ projectDir: dir, path: "a.md", at: 0, yours: "Mine.\n", other: "Theirs.\n", keep: "Mine.\n" });
    const head = await git.resolveRef({ fs, dir, ref: "HEAD" });
    expect(Buffer.from((await git.readBlob({ fs, dir, oid: head, filepath: "a.md" })).blob).toString()).toBe(held);
  });
});
