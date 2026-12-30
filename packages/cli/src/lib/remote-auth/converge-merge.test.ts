/**
 * Tests for converge-merge.ts: what each file becomes, with and without the
 * author's choices. Whole syncs, interruptions included, are in sync.test.ts
 * and sync-interrupted.test.ts.
 *
 * TEST RUNNER: bun:test only.
 */
import { afterEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import git from "isomorphic-git";

import { convergeMerge, CONVERGE_MERGE_MESSAGE, mergeWithMarkers, treeWithFilesFrom, type FileChoice, type Keep } from "./converge-merge.ts";

const author = { name: "A", email: "a@test.local" };
const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

type Files = Record<string, string | Uint8Array | null>;

/** Save `files` (null deletes) as a version of the open draft. */
async function save(dir: string, files: Files, message = "v"): Promise<string> {
  for (const [name, content] of Object.entries(files)) {
    const abs = path.join(dir, name);
    if (content === null) {
      await rm(abs, { recursive: true, force: true });
      await git.remove({ fs, dir, filepath: name });
    } else {
      await mkdir(path.dirname(abs), { recursive: true });
      await writeFile(abs, content);
      await git.add({ fs, dir, filepath: name });
    }
  }
  return git.commit({ fs, dir, message, author });
}

/** A book whose open draft `main` and another draft `online` both changed since `base`. */
async function twoSides(base: Files, mine: Files, online: Files): Promise<{ dir: string; theirs: string }> {
  const dir = await mkdtemp(path.join(tmpdir(), "converge-"));
  dirs.push(dir);
  await git.init({ fs, dir, defaultBranch: "main" });
  await save(dir, { "book.md": "# Book\n", ...base });
  await git.branch({ fs, dir, ref: "online", checkout: true });
  const theirs = await save(dir, online);
  await git.checkout({ fs, dir, ref: "main" });
  await save(dir, mine);
  return { dir, theirs };
}

const merge = (dir: string, theirs: string, choices?: FileChoice[]) => convergeMerge({ dir, cache: {}, theirs, author, choices });
const read = (dir: string, name: string) => readFile(path.join(dir, name), "utf8");
const exists = (dir: string, name: string) => fs.existsSync(path.join(dir, name));
const idIn = (dir: string, oid: string, filepath: string) =>
  git.readBlob({ fs, dir, oid, filepath }).then((b) => b.oid, () => null);
const choose = async (dir: string, theirs: string, file: string, use: FileChoice["use"]): Promise<FileChoice> => ({
  path: file,
  mine: await idIn(dir, await git.resolveRef({ fs, dir, ref: "HEAD" }), file),
  online: await idIn(dir, theirs, file),
  use,
});
const clean = async (dir: string) => (await git.statusMatrix({ fs, dir })).every(([, h, w, s]) => h === 1 && w === 1 && s === 1);

const CLASH = { base: { "a.md": "one\n" }, mine: { "a.md": "mine\n" }, online: { "a.md": "theirs\n" } };

describe("what each file becomes when nothing is chosen", () => {
  test("each side's own changes, additions and deletions all land, in one version", async () => {
    const { dir, theirs } = await twoSides(
      { "a.md": "a\n", "b.md": "b\n", "gone-here.md": "x\n", "gone-there.md": "y\n", "art/deep/one.md": "1\n" },
      { "a.md": "A\n", "gone-here.md": null, "art/mine.md": "m\n" },
      { "b.md": "B\n", "gone-there.md": null, "art/theirs.md": "t\n" },
    );
    const before = await git.resolveRef({ fs, dir, ref: "main" });
    const { oid, ...report } = await merge(dir, theirs);
    expect(report).toEqual({ undecided: [] });
    expect([await read(dir, "a.md"), await read(dir, "b.md")]).toEqual(["A\n", "B\n"]);
    expect([exists(dir, "gone-here.md"), exists(dir, "gone-there.md")]).toEqual([false, false]);
    expect([await read(dir, "art/mine.md"), await read(dir, "art/theirs.md"), await read(dir, "art/deep/one.md")]).toEqual(["m\n", "t\n", "1\n"]);
    const { commit } = await git.readCommit({ fs, dir, oid });
    expect(commit.parent).toEqual([before, theirs]);
    expect(await git.resolveRef({ fs, dir, ref: "main" })).toBe(oid);
    expect(await clean(dir)).toBe(true);
  });

  test("different passages of one file both land", async () => {
    const { dir, theirs } = await twoSides({ "part/a.md": "1\n2\n3\n" }, { "part/a.md": "MINE\n2\n3\n" }, { "part/a.md": "1\n2\nTHEIRS\n" });
    expect((await merge(dir, theirs)).undecided).toEqual([]);
    expect(await read(dir, "part/a.md")).toBe("MINE\n2\nTHEIRS\n");
  });

  test("the same passage, the same picture, a text that is not UTF-8: named by whole path, and nothing at all is changed", async () => {
    const latin = (s: string) => new Uint8Array(Buffer.from(s, "latin1"));
    const png = (n: number) => new Uint8Array([0x89, 0, n]);
    const { dir, theirs } = await twoSides(
      { "part/b.md": "one\n", "old.md": latin("caf\xe9\n"), "art/p.png": png(1), "fine.md": "f\n" },
      { "part/b.md": "mine\n", "old.md": latin("caf\xe9 mine\n"), "art/p.png": png(2) },
      { "part/b.md": "theirs\n", "old.md": latin("caf\xe9 online\n"), "art/p.png": png(3), "fine.md": "F\n", "new.md": "n\n" },
    );
    const before = await git.resolveRef({ fs, dir, ref: "main" });
    expect(await merge(dir, theirs)).toEqual({ oid: before, undecided: ["art/p.png", "old.md", "part/b.md"] });
    expect(await git.resolveRef({ fs, dir, ref: "main" })).toBe(before);
    expect([await read(dir, "part/b.md"), await read(dir, "fine.md"), exists(dir, "new.md")]).toEqual(["mine\n", "f\n", false]);
    expect(await clean(dir)).toBe(true);
  });

  test("a folder here and a file of the same name online: both are kept", async () => {
    const { dir, theirs } = await twoSides({}, { "notes/one.md": "mine\n" }, { notes: "theirs\n" });
    expect((await merge(dir, theirs)).undecided).toEqual([]);
    expect(await read(dir, "notes/one.md")).toBe("mine\n");
    expect(await read(dir, "notes.online")).toBe("theirs\n");
  });

  test("two drafts already combined into each other combine again", async () => {
    // Both sides merged the other's last version, so they share two starting points.
    const { dir, theirs } = await twoSides({ "a.md": "a\n", "b.md": "b\n" }, { "a.md": "A\n" }, { "b.md": "B\n" });
    const mine = await git.resolveRef({ fs, dir, ref: "main" });
    await merge(dir, theirs);
    await git.checkout({ fs, dir, ref: "online" });
    await merge(dir, mine);
    const other = await save(dir, { "new.md": "from the other draft\n" });
    await git.checkout({ fs, dir, ref: "main" });
    await save(dir, { "a.md": "A again\n" });
    const report = await merge(dir, other);
    expect(report.undecided).toEqual([]);
    expect([await read(dir, "a.md"), await read(dir, "b.md"), await read(dir, "new.md")]).toEqual(["A again\n", "B\n", "from the other draft\n"]);
  });

  test("nothing new here: the draft moves up to the other side, with no version of its own", async () => {
    const { dir, theirs } = await twoSides({ "a.md": "a\n" }, {}, { "a.md": "B\n" });
    await git.branch({ fs, dir, ref: "still", object: (await git.log({ fs, dir, ref: "main" }))[1]!.oid, checkout: true });
    expect((await merge(dir, theirs)).oid).toBe(theirs);
    expect(await read(dir, "a.md")).toBe("B\n");
  });

  test("no shared history is refused and changes nothing", async () => {
    const { dir } = await twoSides({}, { "a.md": "mine\n" }, {});
    const stranger = await git.commit({ fs, dir, message: "x", author, parent: [], noUpdateBranch: true });
    await expect(merge(dir, stranger)).rejects.toMatchObject({ code: "UnrelatedHistoriesError" });
    expect(await read(dir, "a.md")).toBe("mine\n");
  });
});

describe("what the author chose", () => {
  test("keep mine or use theirs, for a file changed in both places", async () => {
    for (const [use, result] of [["mine", "mine\n"], ["online", "theirs\n"]] as const) {
      const { dir, theirs } = await twoSides(CLASH.base, CLASH.mine, CLASH.online);
      const report = await merge(dir, theirs, [await choose(dir, theirs, "a.md", use)]);
      expect(await read(dir, "a.md")).toBe(result);
      expect(report.undecided).toEqual([]);
      expect(await clean(dir)).toBe(true);
    }
  });

  test("a change made on one side only can be turned down, inside folders too", async () => {
    const { dir, theirs } = await twoSides(
      { "part/a.md": "a\n", "part/b.md": "b\n", "part/c.md": "c\n" },
      {},
      { "part/a.md": "unwanted\n", "part/b.md": "wanted\n", "part/c.md": null },
    );
    await merge(dir, theirs, [await choose(dir, theirs, "part/a.md", "mine"), await choose(dir, theirs, "part/c.md", "mine")]);
    expect([await read(dir, "part/a.md"), await read(dir, "part/b.md"), await read(dir, "part/c.md")]).toEqual(["a\n", "wanted\n", "c\n"]);
  });

  test("mine or theirs settles the passages both changed; changes that don't clash still land", async () => {
    const clash = {
      base: { "a.md": "first\nx\nmiddle\ny\nlast\n" },
      mine: { "a.md": "first, mine\nx\nMIDDLE HERE\ny\nlast\n" },
      online: { "a.md": "first\nx\nMIDDLE THERE\ny\nlast, theirs\n" },
    };
    for (const [use, middle] of [["mine", "HERE"], ["online", "THERE"]] as const) {
      const { dir, theirs } = await twoSides(clash.base, clash.mine, clash.online);
      await merge(dir, theirs, [await choose(dir, theirs, "a.md", use)]);
      expect(await read(dir, "a.md")).toBe(`first, mine\nx\nMIDDLE ${middle}\ny\nlast, theirs\n`);
    }
  });

  test("passage by passage: each is what the author picked, and both stay two paragraphs", async () => {
    const book = (one: string, two: string, end: string, br = "\n") => ["top", "", one, "", "middle", "", two, "", end, ""].join(br);
    for (const br of ["\n", "\r\n"]) {
      const { dir, theirs } = await twoSides(
        { "a.md": book("one", "two", "end", br) },
        { "a.md": book("one here", "two here", "end", br) },
        { "a.md": book("one there", "two there", "end there", br) },
      );
      // A pick for every passage, or the author is asked again.
      expect((await merge(dir, theirs, [await choose(dir, theirs, "a.md", ["mine"])])).undecided).toEqual(["a.md"]);
      await merge(dir, theirs, [await choose(dir, theirs, "a.md", ["online", "both"])]);
      expect(await read(dir, "a.md")).toBe(book("one there", `two here${br}${br}two there`, "end there", br));
    }
  });

  test("a passage the author wrote is kept, beside picks for the others; a picture takes no text", async () => {
    const { dir, theirs } = await twoSides(
      { "a.md": "top\n\none\n\ntwo\n", "p.png": new Uint8Array([0x89, 0, 1]) },
      { "a.md": "top\n\none here\n\ntwo here\n", "p.png": new Uint8Array([0x89, 0, 2]) },
      { "a.md": "top\n\none there\n\ntwo there\n", "p.png": new Uint8Array([0x89, 0, 3]) },
    );
    expect((await merge(dir, theirs, [await choose(dir, theirs, "p.png", { text: "x" })])).undecided).toContain("p.png");
    await merge(dir, theirs, [await choose(dir, theirs, "a.md", [{ text: "one, as I want it" }, "online"]), await choose(dir, theirs, "p.png", "mine")]);
    expect(await read(dir, "a.md")).toBe("top\n\none, as I want it\n\ntwo there\n");
  });

  test("changed on both sides without a clash: both land unless one side is chosen", async () => {
    for (const [use, result] of [[null, "MINE\n2\nTHEIRS\n"], ["mine", "MINE\n2\n3\n"], ["online", "1\n2\nTHEIRS\n"]] as const) {
      const { dir, theirs } = await twoSides({ "a.md": "1\n2\n3\n" }, { "a.md": "MINE\n2\n3\n" }, { "a.md": "1\n2\nTHEIRS\n" });
      await merge(dir, theirs, use ? [await choose(dir, theirs, "a.md", use)] : []);
      expect(await read(dir, "a.md")).toBe(result);
    }
  });

  test("a picture changed in both places: one of them, or both side by side", async () => {
    const png = (n: number) => new Uint8Array([0x89, 0, n]);
    const bytes = async (dir: string, name: string) => new Uint8Array(await readFile(path.join(dir, name)));
    for (const [use, kept] of [["mine", 2], ["online", 3], ["both", 2]] as const) {
      const { dir, theirs } = await twoSides({ "p.png": png(1) }, { "p.png": png(2) }, { "p.png": png(3) });
      expect((await merge(dir, theirs, [await choose(dir, theirs, "p.png", use)])).undecided).toEqual([]);
      expect(await bytes(dir, "p.png")).toEqual(png(kept));
      expect(exists(dir, "p.online.png")).toBe(use === "both");
      if (use === "both") expect(await bytes(dir, "p.online.png")).toEqual(png(3));
    }
  });

  test("a file that changed again after the choice: the choice is not used and the author is asked again", async () => {
    const { dir, theirs } = await twoSides(CLASH.base, CLASH.mine, CLASH.online);
    const choice = await choose(dir, theirs, "a.md", "online");
    await save(dir, { "a.md": "mine, and a line typed since\n" });
    expect((await merge(dir, theirs, [choice])).undecided).toEqual(["a.md"]);
    expect(await read(dir, "a.md")).toBe("mine, and a line typed since\n");
  });
});

describe("a paragraph both changed", () => {
  const was = "# Toll\n\nThe keeper asked for coins. She paid. The road went on.\n\nEnd.\n";
  const merge = (ours: string, theirs: string, keep?: Keep) => mergeWithMarkers(was, ours, theirs, keep && (() => keep));

  test("in different sentences, next to each other or not: both land and nobody is asked", () => {
    const mine = was.replace("asked for coins", "asked for two coins");
    expect(merge(mine, was.replace("The road went on.", "The road bent west."))).toEqual({ text: "# Toll\n\nThe keeper asked for two coins. She paid. The road bent west.\n\nEnd.\n", clashes: 0 });
    expect(merge(mine, was.replace("She paid.", "She paid him."))).toEqual({ text: "# Toll\n\nThe keeper asked for two coins. She paid him. The road went on.\n\nEnd.\n", clashes: 0 });
    expect(merge(mine, was.replace(" She paid.", ""))).toEqual({ text: "# Toll\n\nThe keeper asked for two coins. The road went on.\n\nEnd.\n", clashes: 0 });
  });

  test("in the same sentence: one question, and the other sentences land whatever is kept", () => {
    const mine = was.replace("for coins", "for two coins").replace("went on", "went on and on");
    const theirs = was.replace("for coins", "for a secret").replace("She paid.", "She paid him.");
    const around = (s: string) => `# Toll\n\n${s} She paid him. The road went on and on.\n\nEnd.\n`;
    expect(merge(mine, theirs).clashes).toBe(1);
    expect(merge(mine, theirs, "mine").text).toBe(around("The keeper asked for two coins."));
    expect(merge(mine, theirs, "online").text).toBe(around("The keeper asked for a secret."));
    expect(merge(mine, theirs, "both").text).toBe(around("The keeper asked for two coins. The keeper asked for a secret."));
  });

  test("the passage as the author wrote it: kept whole, ending as the passage did", () => {
    const mine = was.replace("for coins", "for two coins");
    const theirs = was.replace("for coins", "for a secret");
    const written = "The keeper asked for two secret coins. She paid. The road went on.";
    expect(merge(mine, theirs, { text: written }).text).toBe(`# Toll\n\n${written}\n\nEnd.\n`);
    expect(merge(mine, theirs, { text: `${written}\n\n` }).text).toBe(`# Toll\n\n${written}\n\nEnd.\n`);
    // Written empty: the passage goes (the blank lines around it stay).
    expect(merge(mine, theirs, { text: "" }).text).toBe("# Toll\n\n\nEnd.\n");
    // Line breaks as the file has them.
    const crlf = (s: string) => s.replace(/\n/g, "\r\n");
    expect(mergeWithMarkers(crlf(was), crlf(mine), crlf(theirs), () => ({ text: `${written}\nA second line.\n` })).text).toBe(crlf(`# Toll\n\n${written}\nA second line.\n\nEnd.\n`));
  });

  test("a whole paragraph written twice: both stay two paragraphs", () => {
    expect(merge(was.replace("End.", "Mine."), was.replace("End.", "Theirs."), "both").text).toEndWith("on.\n\nMine.\n\nTheirs.\n");
  });

  test("lines next to each other, as in the book's settings, change apart", () => {
    expect(mergeWithMarkers("title: Toll\nauthor: Ada\n", "title: The Toll\nauthor: Ada\n", "title: Toll\nauthor: Ada Reed\n")).toEqual({ text: "title: The Toll\nauthor: Ada Reed\n", clashes: 0 });
  });
});

test("putting files back: only the named ones, gone where that version had none", async () => {
  const { dir } = await twoSides({ "part/a.md": "a\n", "b.md": "b\n" }, { "part/a.md": "A\n", "b.md": "B\n", "part/new.md": "n\n" }, {});
  const [now, was] = (await git.log({ fs, dir, ref: "main" })).map((v) => v.oid) as [string, string];
  const tree = await treeWithFilesFrom(dir, {}, now, was, ["part/a.md", "part/new.md"]);
  const at = async (name: string) => new TextDecoder().decode((await git.readBlob({ fs, dir, oid: tree, filepath: name })).blob);
  expect([await at("part/a.md"), await at("b.md")]).toEqual(["a\n", "B\n"]);
  await expect(at("part/new.md")).rejects.toThrow();
});

test("the history message is writer copy: no Git word, and no \"version\" for one side of a change", () => {
  // Shown raw on github.com (docs/ux-design-contract.md, Vocabulary).
  expect(CONVERGE_MERGE_MESSAGE).not.toMatch(/\bversions?\b|\bsync|snapshot|commit|\bgit\b|merge|repositor|\bbranch|\bpush|\bpull/i);
});
