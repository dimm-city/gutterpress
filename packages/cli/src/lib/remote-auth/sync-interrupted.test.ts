/**
 * A sync the app dies in the middle of (killed, power cut) must cost nobody
 * anything: not the author's files, and not what others put online. The next
 * sync used to take a half-written merge for the author's own edits and undo
 * the other side's work in the online copy.
 *
 * Each case is a real process killed at a real step, then an ordinary sync.
 */
import { describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import git from "isomorphic-git";

import { syncProject, type FileChoice } from "./sync.ts";
import { serverCommit, setupClone, type Harness } from "./test-support/sync-harness.ts";

const MOMENTS = ["before-files", "after-files", "after-draft-moved"] as const;

async function syncAndDie(h: Harness, moment: (typeof MOMENTS)[number], choices: FileChoice[] = []): Promise<void> {
  const child = Bun.spawn([process.execPath, path.join(import.meta.dir, "test-support/sync-and-die.ts"), h.projectDir, moment, JSON.stringify(choices)], {
    stdout: "ignore",
    stderr: "inherit",
  });
  await child.exited;
  expect(child.signalCode).toBe("SIGKILL"); // it really died there
}

const onServer = async (h: Harness, filepath: string): Promise<Uint8Array | null> => {
  const oid = await git.resolveRef({ fs, dir: h.serverDir, ref: "main" });
  return git.readBlob({ fs, dir: h.serverDir, oid, filepath }).then((b) => b.blob, () => null);
};
const text = (b: Uint8Array | null) => (b ? new TextDecoder().decode(b) : null);
const picture = (last: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3, last]);

describe.each([...MOMENTS])("killed %s", (moment) => {
  test("what others put online stays online, and arrives here", async () => {
    const h = await setupClone();
    try {
      await serverCommit(
        h.serverDir,
        { "chapter-01.md": "# One\n\nRewritten by a collaborator.\n", "new-chapter.md": "# New\n", "book.css": null },
        "a collaborator's work",
      );
      await syncAndDie(h, moment);

      // The author opens the book again, edits something else and sends it.
      await writeFile(path.join(h.projectDir, "notes.md"), "My own notes.\n");
      expect((await syncProject({ projectDir: h.projectDir })).status).toBe("synced");

      expect(text(await onServer(h, "chapter-01.md"))).toContain("Rewritten by a collaborator.");
      expect(text(await onServer(h, "new-chapter.md"))).toBe("# New\n");
      expect(text(await onServer(h, "notes.md"))).toBe("My own notes.\n");
      expect(await readFile(path.join(h.projectDir, "chapter-01.md"), "utf8")).toContain("Rewritten by a collaborator.");
      expect(await readFile(path.join(h.projectDir, "new-chapter.md"), "utf8")).toBe("# New\n");
    } finally {
      await h.cleanup();
    }
  });

  test("a picture changed in both places, the author keeps both: mine keeps its name, theirs is beside it", async () => {
    const h = await setupClone();
    try {
      await writeFile(path.join(h.serverDir, "cover.png"), picture(1));
      await git.add({ fs, dir: h.serverDir, filepath: "cover.png" });
      await git.commit({ fs, dir: h.serverDir, message: "cover", author: { name: "S", email: "s@test.local" } });
      await syncProject({ projectDir: h.projectDir });
      await writeFile(path.join(h.serverDir, "cover.png"), picture(2));
      await git.add({ fs, dir: h.serverDir, filepath: "cover.png" });
      await git.commit({ fs, dir: h.serverDir, message: "their cover", author: { name: "S", email: "s@test.local" } });
      await writeFile(path.join(h.projectDir, "cover.png"), picture(3));

      const id = async (n: number) => (await git.hashBlob({ object: picture(n) })).oid;
      const choices: FileChoice[] = [{ path: "cover.png", mine: await id(3), online: await id(2), use: "both" }];
      await syncAndDie(h, moment, choices);
      await syncProject({ projectDir: h.projectDir, choices });

      expect(new Uint8Array(await readFile(path.join(h.projectDir, "cover.png")))).toEqual(picture(3));
      expect(new Uint8Array(await readFile(path.join(h.projectDir, "cover.online.png")))).toEqual(picture(2));
      expect(new Uint8Array((await onServer(h, "cover.png"))!)).toEqual(picture(3));
      expect(new Uint8Array((await onServer(h, "cover.online.png"))!)).toEqual(picture(2));
    } finally {
      await h.cleanup();
    }
  });
});

test("a write that fails part-way puts the files back and moves nothing", async () => {
  const h = await setupClone();
  const real = git.checkout;
  let calls = 0;
  try {
    await serverCommit(h.serverDir, { "chapter-01.md": "# One\n\nOnline.\n" }, "online");
    await writeFile(path.join(h.projectDir, "notes.md"), "Mine.\n");
    (git as { checkout: unknown }).checkout = async (o: never) => {
      if (calls++ > 0) return real(o); // the repair's own
      await writeFile(path.join(h.projectDir, "chapter-01.md"), "# On"); // torn
      throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" });
    };
    const before = await readFile(path.join(h.projectDir, "chapter-01.md"), "utf8");
    expect((await syncProject({ projectDir: h.projectDir })).status).toBe("error");
    (git as { checkout: unknown }).checkout = real;
    expect(await readFile(path.join(h.projectDir, "chapter-01.md"), "utf8")).toBe(before);
    expect(text(await onServer(h, "chapter-01.md"))).toContain("Online.");
    expect((await syncProject({ projectDir: h.projectDir })).status).toBe("synced");
    expect(text(await onServer(h, "chapter-01.md"))).toContain("Online.");
    expect(text(await onServer(h, "notes.md"))).toBe("Mine.\n");
  } finally {
    (git as { checkout: unknown }).checkout = real;
    await h.cleanup();
  }
});
