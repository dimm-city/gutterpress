/**
 * draft-changes.ts over real repositories and the in-process git server: undo
 * the changes that are not online yet, take that back, and bring one draft
 * into another.
 */
import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import git from "isomorphic-git";
import { bringInDraft, putFilesBack } from "./draft-changes";
import { syncProject } from "./remote-auth/sync";
import { serverCommit, setupClone, type Harness } from "./remote-auth/test-support/sync-harness";
import { createRevision, listRevisions, switchBranch } from "./source-provider";
import { reviewDraft, reviewOnline } from "./version-changes";

async function withBook(run: (h: Harness, book: { write(name: string, text: string): Promise<void>; read(name: string): Promise<string | null> }) => Promise<void>): Promise<void> {
  const h = await setupClone();
  try {
    await run(h, {
      write: async (name, text) => {
        await mkdir(path.dirname(path.join(h.projectDir, name)), { recursive: true });
        await writeFile(path.join(h.projectDir, name), text);
      },
      read: (name) => readFile(path.join(h.projectDir, name), "utf8").catch(() => null),
    });
  } finally {
    await h.cleanup();
  }
}

describe("putFilesBack", () => {
  test("undoes the changes to the named files that are not online yet, and can be taken back", async () => {
    await withBook(async (h, book) => {
      await book.write("book.css", "h1 {}\n");
      await syncProject({ projectDir: h.projectDir });
      const online = await book.read("chapter-01.md");
      const css = await book.read("book.css");
      await book.write("chapter-01.md", "# One\n\nMine, in a version.\n");
      await switchThereAndBack(h);
      await book.write("chapter-01.md", "# One\n\nMine, only saved.\n");
      await book.write("new.md", "Mine too.\n");
      await book.write("keep.md", "Not undone.\n");
      await rm(path.join(h.projectDir, "book.css"));

      const { before } = await putFilesBack({ projectDir: h.projectDir, files: ["chapter-01.md", "new.md", "book.css"] });
      expect(await book.read("chapter-01.md")).toBe(online);
      expect(await book.read("new.md")).toBeNull();
      expect(await book.read("book.css")).toBe(css);
      expect(await book.read("keep.md")).toBe("Not undone.\n");
      expect((await reviewOnline({ projectDir: h.projectDir })).files!.map((f) => f.path)).toEqual(["keep.md"]);

      await putFilesBack({ projectDir: h.projectDir, files: ["chapter-01.md", "new.md", "book.css"], from: before });
      expect(await book.read("chapter-01.md")).toBe("# One\n\nMine, only saved.\n");
      expect(await book.read("new.md")).toBe("Mine too.\n");
      expect(await book.read("book.css")).toBeNull();
      expect((await git.log({ fs, dir: h.projectDir, depth: 2 })).map((v) => v.commit.message.trim())).toEqual([
        "Put back 3 files",
        "Undid the changes to 3 files",
      ]);
    });
  });

  test("what someone put online since stays to come in: undoing goes back to what both had", async () => {
    await withBook(async (h, book) => {
      const before = await book.read("chapter-01.md");
      await book.write("chapter-01.md", "# One\n\nMine.\n");
      await serverCommit(h.serverDir, { "chapter-01.md": "# One\n\nTheirs.\n" }, "theirs");
      expect((await reviewOnline({ projectDir: h.projectDir })).files).toMatchObject([{ clash: 1 }]);
      await putFilesBack({ projectDir: h.projectDir, files: ["chapter-01.md"] });
      expect(await book.read("chapter-01.md")).toBe(before);
      expect((await syncProject({ projectDir: h.projectDir })).status).toBe("synced");
      expect(await book.read("chapter-01.md")).toBe("# One\n\nTheirs.\n");
    });
  });

  test("a draft that was never sent has nothing to go back to, and says so", async () => {
    await withBook(async (h, book) => {
      await createRevision({ projectDir: h.projectDir, name: "new-one" });
      await book.write("chapter-01.md", "Mine.\n");
      await expect(putFilesBack({ projectDir: h.projectDir, files: ["chapter-01.md"] })).rejects.toThrow("isn't online yet");
      expect(await book.read("chapter-01.md")).toBe("Mine.\n");
    });
  });
});

/** Saves what is there as a version, as opening another draft does. */
async function switchThereAndBack(h: Harness): Promise<void> {
  await createRevision({ projectDir: h.projectDir, name: "elsewhere" });
  await switchBranch({ projectDir: h.projectDir, branch: "main" });
}

describe("bringInDraft", () => {
  test("combines another draft's work into the open one, unsaved work kept, and leaves that draft as it is", async () => {
    await withBook(async (h, book) => {
      await createRevision({ projectDir: h.projectDir, name: "second-edition" });
      await book.write("chapter-02.md", "# Two\n");
      await switchBranch({ projectDir: h.projectDir, branch: "main" });
      const tip = await git.resolveRef({ fs, dir: h.projectDir, ref: "second-edition" });
      await book.write("notes.md", "Only saved, in no version yet.\n");

      expect(await bringInDraft({ projectDir: h.projectDir, draft: "second-edition" })).toEqual({ status: "done", filesChanged: true });
      expect(await book.read("chapter-02.md")).toBe("# Two\n");
      expect(await book.read("notes.md")).toBe("Only saved, in no version yet.\n");
      expect((await listRevisions(h.projectDir))?.current).toBe("main");
      expect(await git.resolveRef({ fs, dir: h.projectDir, ref: "second-edition" })).toBe(tip);
      expect((await git.log({ fs, dir: h.projectDir, depth: 1 }))[0]!.commit.message.trim()).toBe('Brought in the draft "second-edition"');
      expect(await reviewDraft(h.projectDir, { draft: "second-edition" })).toEqual([]);
      expect(await bringInDraft({ projectDir: h.projectDir, draft: "second-edition" })).toEqual({ status: "done", filesChanged: false });
    });
  });

  test("the same passage changed in both waits for the author, then lands as chosen", async () => {
    await withBook(async (h, book) => {
      await createRevision({ projectDir: h.projectDir, name: "second-edition" });
      await book.write("chapter-01.md", "# One\n\nThe draft's take.\n");
      await switchBranch({ projectDir: h.projectDir, branch: "main" });
      await book.write("chapter-01.md", "# One\n\nMain's take.\n");

      expect(await bringInDraft({ projectDir: h.projectDir, draft: "second-edition" })).toEqual({ status: "needs-choice", files: ["chapter-01.md"] });
      expect(await book.read("chapter-01.md")).toBe("# One\n\nMain's take.\n");
      const [file] = await reviewDraft(h.projectDir, { draft: "second-edition" });
      const choices = [{ path: file!.path, mine: file!.ids.mine, online: file!.ids.theirs, use: "online" as const }];
      expect(await bringInDraft({ projectDir: h.projectDir, draft: "second-edition", choices })).toEqual({ status: "done", filesChanged: true });
      expect(await book.read("chapter-01.md")).toBe("# One\n\nThe draft's take.\n");
    });
  });
});
