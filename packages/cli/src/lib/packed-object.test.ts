/**
 * packed-object.ts against packs git itself wrote: every object read through
 * git-fs.ts is what git says it is, and no pack is read whole.
 */
import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import { execFileSync } from "node:child_process";
import * as nodeFs from "node:fs";
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import git from "isomorphic-git";
import { gitFs } from "./git-fs.ts";

let dir: string;
const run = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=Ada", "-c", "user.email=ada@example.test", ...args], { cwd: dir, maxBuffer: 1e8 });
const packs = async () => (await readdir(path.join(dir, ".git", "objects", "pack"))).filter((n) => n.endsWith(".pack"));
/** Bytes that don't compress. */
const noise = (length: number, seed: number) => {
  const bytes = new Uint8Array(length);
  for (let i = 0, x = seed; i < length; i++) bytes[i] = (x = (x * 1103515245 + 12345) >>> 0) >>> 16;
  return bytes;
};

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "gutterpress-pack-"));
  run("init", "-q", "-b", "main");
  const lines = Array.from({ length: 4000 }, (_, i) => `Line ${i} of the chapter.`);
  for (let i = 0; i < 30; i++) {
    lines[i * 100] = `Line changed in version ${i}.`;
    await writeFile(path.join(dir, "ch01.md"), lines.join("\n"));
    await writeFile(path.join(dir, "empty.md"), "");
    if (i % 10 === 0) await writeFile(path.join(dir, `picture-${i}.png`), noise(3_000_000, i + 1));
    run("add", "-A");
    run("commit", "-q", "-m", `Version ${i}`);
  }
  run("tag", "-a", "-m", "First printing", "v1");
  run("gc", "-q", "--aggressive", "--prune=now");
  // Indexed as git does a pack past 2 GB, whose places are in a table of their own.
  const pack = path.join(".git", "objects", "pack", (await packs())[0]!);
  await rm(path.join(dir, pack.replace(/pack$/, "idx")), { force: true });
  run("index-pack", "--index-version=2,0x40", pack);
});
afterAll(() => rm(dir, { recursive: true, force: true }));

test("every object, stored whole or as differences, is the one git has", async () => {
  const listed = run("cat-file", "--batch-check", "--batch-all-objects").toString().trim().split("\n").map((l) => l.split(" "));
  expect(listed.length).toBeGreaterThan(90);
  expect(run("verify-pack", "-v", `.git/objects/pack/${(await packs())[0]!.replace(/pack$/, "idx")}`).toString()).toContain("chain length = ");
  for (const [oid, type] of listed) {
    const { object, type: read } = await git.readObject({ fs: gitFs, dir, oid: oid!, format: "content" });
    expect([oid, read]).toEqual([oid, type]);
    expect(Buffer.compare(Buffer.from(object as Uint8Array), run("cat-file", type!, oid!))).toBe(0);
  }
});

test("no pack is read whole, however much of the history is looked at", async () => {
  const read = spyOn(nodeFs.promises, "readFile");
  try {
    expect((await git.log({ fs: gitFs, dir })).length).toBe(30);
    expect(await git.listFiles({ fs: gitFs, dir, ref: "HEAD" })).toContain("picture-0.png");
    const oid = await git.resolveRef({ fs: gitFs, dir, ref: "HEAD" });
    expect((await git.readBlob({ fs: gitFs, dir, oid, filepath: "picture-0.png" })).blob.length).toBe(3_000_000);
    expect(read.mock.calls.map(([file]) => String(file)).filter((file) => file.endsWith(".pack"))).toEqual([]);
  } finally {
    read.mockRestore();
  }
});

test("a pack that arrives later is found; an object that is nowhere is still not found", async () => {
  await writeFile(path.join(dir, "later.md"), "Later\n");
  run("add", "-A");
  run("commit", "-q", "-m", "Later");
  run("repack", "-q", "-d");
  expect((await packs()).length).toBe(2);
  const oid = await git.resolveRef({ fs: gitFs, dir, ref: "HEAD" });
  expect(Buffer.from((await git.readBlob({ fs: gitFs, dir, oid, filepath: "later.md" })).blob).toString()).toBe("Later\n");
  await expect(git.readObject({ fs: gitFs, dir, oid: "1".repeat(40) })).rejects.toThrow("Could not find");
});

test("a folder linked to these objects reads the same packs, listed once and not again for each folder", async () => {
  const other = await mkdtemp(path.join(tmpdir(), "gutterpress-pack-linked-"));
  await mkdir(path.join(other, ".git"));
  await symlink(path.join(dir, ".git", "objects"), path.join(other, ".git", "objects"), "junction");
  const oid = await git.resolveRef({ fs: gitFs, dir, ref: "HEAD" });
  await git.readCommit({ fs: gitFs, dir, oid });
  const read = spyOn(nodeFs, "readFileSync");
  try {
    expect((await git.readCommit({ fs: gitFs, dir: other, oid })).oid).toBe(oid);
    await git.readCommit({ fs: gitFs, dir, oid });
    expect(read.mock.calls.map(([file]) => String(file)).filter((file) => file.endsWith(".idx"))).toEqual([]);
  } finally {
    read.mockRestore();
    await rm(other, { recursive: true, force: true });
  }
});
