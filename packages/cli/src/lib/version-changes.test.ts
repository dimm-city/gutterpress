/**
 * version-changes.ts over a real (temporary) repository built with
 * isomorphic-git: what a version changed, whether each is backed up,
 * which commits an online tip has that the local tip lacks, what would be sent
 * and what would come in (over the in-process git server), a file's two texts for the compare view, and a
 * version's files written out for the preview.
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import fs from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import git from "isomorphic-git";
import {
  bookAtVersion,
  compareVersionFile,
  compareWithOnline,
  compareWithOnlineFile,
  describeVersions,
  listVersionChanges,
} from "./version-changes";
import { detectProjectSource } from "./project-source";
import { providerFor } from "./source-provider";
import { versionsApart } from "./three-way";
import { serverCommit, setupClone } from "./remote-auth/test-support/sync-harness";

const author = { name: "Test Writer", email: "writer@example.test" };
let dir: string;
let c1: string;
let c2: string;
let c3: string;
let online1: string;
let online2: string;

async function write(rel: string, content: string | Uint8Array): Promise<void> {
  const abs = path.join(dir, rel);
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, content);
}

async function commit(files: string[], message: string): Promise<string> {
  await git.add({ fs, dir, filepath: files });
  return git.commit({ fs, dir, message, author });
}

const PNG_A = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]);
const PNG_B = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 9, 9, 9]);

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "gutterpress-versions-"));
  await git.init({ fs, dir, defaultBranch: "main" });
  await write("manifest.yaml", "title: Test\n");
  await write("chapter-01.md", "# One\n\nFirst paragraph.\n\nSecond paragraph.\n");
  await write("styles/book.css", "h1 { color: red; }\n\np { margin: 0; }\n");
  await write("art/cover.png", PNG_A);
  c1 = await commit(["manifest.yaml", "chapter-01.md", "styles/book.css", "art/cover.png"], "Book created");

  await write("chapter-01.md", "# One\n\nFirst paragraph.\n\nSecond paragraph, reworded.\n");
  await write("styles/book.css", "h1 { color: blue; }\n\np { margin: 0; }\n");
  await write("art/cover.png", PNG_B);
  await write("notes.md", "# Notes\n");
  c2 = await commit(["chapter-01.md", "styles/book.css", "art/cover.png", "notes.md"], "Version saved by you");

  await git.remove({ fs, dir, filepath: "notes.md" });
  await rm(path.join(dir, "notes.md"));
  c3 = await git.commit({ fs, dir, message: "Automatic snapshot", author });

  // An "online" branch that moved on from c2 without c3: two commits ahead.
  await git.branch({ fs, dir, ref: "online", object: c2 });
  await git.checkout({ fs, dir, ref: "online" });
  await write("chapter-02.md", "# Two\n\nAdded online.\n");
  online1 = await commit(["chapter-02.md"], "Online version one");
  await write("chapter-02.md", "# Two\n\nAdded online.\n\nAnd more.\n");
  online2 = await commit(["chapter-02.md"], "Online version two");
  await git.checkout({ fs, dir, ref: "main" });
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("listVersionChanges", () => {
  test("names every file a version changed, sorted by path", async () => {
    expect(await listVersionChanges(dir, c2)).toEqual([
      { path: "art/cover.png", kind: "changed" },
      { path: "chapter-01.md", kind: "changed" },
      { path: "notes.md", kind: "added" },
      { path: "styles/book.css", kind: "changed" },
    ]);
  });

  test("the first version adds everything; a removal is reported as removed", async () => {
    const first = await listVersionChanges(dir, c1);
    expect(first.map((f) => [f.path, f.kind])).toEqual([
      ["art/cover.png", "added"],
      ["chapter-01.md", "added"],
      ["manifest.yaml", "added"],
      ["styles/book.css", "added"],
    ]);
    const third = await listVersionChanges(dir, c3);
    expect(third).toEqual([{ path: "notes.md", kind: "removed" }]);
  });
});

describe("listVersionChanges remembers each version's changes", () => {
  test("a version asked for again is answered without reading the repository", async () => {
    const own = await mkdtemp(path.join(tmpdir(), "gutterpress-versions-memo-"));
    try {
      await git.init({ fs, dir: own, defaultBranch: "main" });
      await writeFile(path.join(own, "a.md"), "# A\n");
      await git.add({ fs, dir: own, filepath: "a.md" });
      const oid = await git.commit({ fs, dir: own, message: "One", author });
      const first = await listVersionChanges(own, oid);
      expect(first.map((f) => f.path)).toEqual(["a.md"]);
      // With every object gone only a remembered answer can come back.
      await rm(path.join(own, ".git", "objects"), { recursive: true, force: true });
      expect(await listVersionChanges(own, oid)).toEqual(first);
    } finally {
      await rm(own, { recursive: true, force: true });
    }
  });
});

describe("describeVersions", () => {
  const entries = () => [
    { id: c3, message: "Automatic snapshot", timestamp: 3 },
    { id: c2, message: "Version saved by you", timestamp: 2 },
    { id: c1, message: "Book created", timestamp: 1 },
  ];

  test("without an online copy nothing is backed up or not: null", async () => {
    const described = await describeVersions(dir, entries());
    expect(described.map((e) => e.backedUp)).toEqual([null, null, null]);
    expect(described[1]).toEqual({ id: c2, message: "Version saved by you", timestamp: 2, backedUp: null });
  });

  test("with the online copy at c2, c3 is on this computer only and the rest are backed up", async () => {
    await git.addRemote({ fs, dir, remote: "origin", url: "https://example.test/book.git" });
    await git.writeRef({ fs, dir, ref: "refs/remotes/origin/main", value: c2, force: true });
    try {
      const described = await describeVersions(dir, entries());
      expect(described.map((e) => e.backedUp)).toEqual([false, true, true]);
    } finally {
      await git.deleteRef({ fs, dir, ref: "refs/remotes/origin/main" });
      await git.deleteRemote({ fs, dir, remote: "origin" });
    }
  });

  test("a version another draft put online is online, whether or not this draft's own copy has it", async () => {
    await git.addRemote({ fs, dir, remote: "origin", url: "https://example.test/book.git" });
    // This draft's own online copy is at c1; another draft online holds c2. Only c3 is nowhere online.
    await git.writeRef({ fs, dir, ref: "refs/remotes/origin/main", value: c1, force: true });
    await git.writeRef({ fs, dir, ref: "refs/remotes/origin/Ideas", value: c2, force: true });
    try {
      expect((await describeVersions(dir, entries())).map((e) => e.backedUp)).toEqual([false, true, true]);
      // And a draft that has no online copy of its own yet.
      await git.deleteRef({ fs, dir, ref: "refs/remotes/origin/main" });
      expect((await describeVersions(dir, entries())).map((e) => e.backedUp)).toEqual([false, true, true]);
    } finally {
      await git.deleteRef({ fs, dir, ref: "refs/remotes/origin/main" }).catch(() => {});
      await git.deleteRef({ fs, dir, ref: "refs/remotes/origin/Ideas" });
      await git.deleteRemote({ fs, dir, remote: "origin" });
    }
  });

  test("answers what git.isDescendent answers, wherever the online copy is", async () => {
    await git.addRemote({ fs, dir, remote: "origin", url: "https://example.test/book.git" });
    try {
      for (const tip of [c1, c2, c3, online1, online2]) {
        await git.writeRef({ fs, dir, ref: "refs/remotes/origin/main", value: tip, force: true });
        const expected = await Promise.all(
          entries().map((e) => (e.id === tip ? true : git.isDescendent({ fs, dir, oid: tip, ancestor: e.id }))),
        );
        const described = await describeVersions(dir, entries());
        expect(described.map((e) => e.backedUp)).toEqual(expected);
      }
    } finally {
      await git.deleteRef({ fs, dir, ref: "refs/remotes/origin/main" });
      await git.deleteRemote({ fs, dir, remote: "origin" });
    }
  });
});

/** Writes versions straight into `repo`'s history, dated as asked, and notes each one's parents and date. */
function versionWriter(repo: string) {
  const parentsOf = new Map<string, string[]>();
  const dateOf = new Map<string, number>();
  let tree: string | undefined;
  const version = async (message: string, parent: string[], timestamp: number): Promise<string> => {
    tree ??= await git.writeTree({
      fs,
      dir: repo,
      tree: [
        {
          mode: "100644",
          path: "chapter-01.md",
          oid: await git.writeBlob({ fs, dir: repo, blob: new TextEncoder().encode("# One\n") }),
          type: "blob",
        },
      ],
    });
    const who = { ...author, timestamp, timezoneOffset: 0 };
    const id = await git.writeCommit({
      fs,
      dir: repo,
      commit: { message: `${message}\n\nDraft ${parentsOf.size}\n`, tree, parent, author: who, committer: who },
    });
    parentsOf.set(id, parent);
    dateOf.set(id, timestamp);
    return id;
  };
  return { version, parentsOf, dateOf };
}

const COMBINED = "Combined your changes with the online copy's";

/**
 * A book's history as two copies make it (#477): this computer's versions
 * and the online copy's, each moving on and Syncing with the other. Seeded,
 * so every run builds the same history. The collaborator's clock runs up to
 * ten minutes behind, so their version can be dated before the versions it
 * builds on, and they sometimes write on a side line combined later; this
 * computer's clock runs up to a minute behind. Some Syncs cross: each copy
 * combines the other's tip before seeing the other's (a criss-cross merge).
 * Returns both tips after each step.
 */
async function writeTwoCopies(repo: string, steps: number) {
  let seed = 477;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  await git.init({ fs, dir: repo, defaultBranch: "main" });
  const writer = versionWriter(repo);
  const { version } = writer;
  let now = 1_790_000_000;
  let local = await version("First version", [], now);
  let online = local;
  const tips: Array<{ online: string; local: string }> = [];
  for (let step = 0; step < steps; step++) {
    now += random() < 0.3 ? 0 : 1 + Math.floor(random() * 300);
    const action = random();
    if (action < 0.3) {
      local = await version("Automatic version", [local], now - Math.floor(random() * 60));
    } else if (action < 0.55) {
      online = await version("Collaborator's version", [online], now - Math.floor(random() * 600));
    } else if (action < 0.7) {
      let side = online;
      for (let i = 1 + Math.floor(random() * 3); i > 0; i--) {
        side = await version("Collaborator's version", [side], now - Math.floor(random() * 600));
      }
      online = await version("Collaborator's version", [online], now);
      online = await version(COMBINED, [online, side], now);
    } else if (local === online) {
      continue;
    } else if (action < 0.88) {
      local = await version(COMBINED, [local, online], now);
      online = local;
    } else {
      [local, online] = [await version(COMBINED, [local, online], now), await version(COMBINED, [online, local], now)];
    }
    tips.push({ online, local });
  }
  return { ...writer, tips };
}

const ahead = async (repo: string, from: string, base: string) => (await versionsApart(repo, {}, from, base)).ours;
const ids = (versions: { oid: string }[]) => versions.map((v) => v.oid);

describe("versionsApart", () => {
  test("lists the online branch's commits above the merge base, newest first, and none when level", async () => {
    const apart = await versionsApart(dir, {}, online2, c3);
    expect(ids(apart.ours)).toEqual([online2, online1]);
    expect(apart.shared).toBe((await git.findMergeBase({ fs, dir, oids: [online2, c3] }))[0]);
    expect(await versionsApart(dir, {}, c3, c3)).toEqual({ ours: [], theirs: [], shared: c3, crossed: false });
    // The local tip is ahead of the online one: nothing to get.
    expect(await ahead(dir, c2, c3)).toEqual([]);
  });

  test("lists every version only one copy has, once, newest first, after merges (#477)", async () => {
    const repo = await mkdtemp(path.join(tmpdir(), "gutterpress-versions-ahead-"));
    try {
      const { tips, parentsOf, dateOf } = await writeTwoCopies(repo, 60);
      const reach = (oid: string): Set<string> => {
        const seen = new Set<string>();
        const stack = [oid];
        for (let next = stack.pop(); next !== undefined; next = stack.pop()) {
          if (seen.has(next)) continue;
          seen.add(next);
          stack.push(...parentsOf.get(next)!);
        }
        return seen;
      };
      // Version history's order: isomorphic-git's log (the newest commit time
      // first, a stable sort), each version once.
      const historyOrder = (tip: string): string[] => {
        const queued = new Set([tip]);
        const queue = [tip];
        const order: string[] = [];
        for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
          order.push(next);
          for (const p of parentsOf.get(next)!.filter((p) => !queued.has(p))) {
            queued.add(p);
            queue.push(p);
          }
          queue.sort((a, b) => dateOf.get(a)! - dateOf.get(b)!);
        }
        return order;
      };
      const first = [...parentsOf].find(([, parent]) => parent.length === 0)![0];
      for (const tip of new Set([tips.at(-1)!.online, tips.at(-1)!.local])) {
        const logged = (await git.log({ fs, dir: repo, ref: tip })).map((c) => c.oid);
        expect(historyOrder(tip)).toEqual([...new Set(logged)]);
        // Far ahead, through many merges, the log repeats versions; this lists each once.
        expect(ids(await ahead(repo, tip, first))).toEqual(historyOrder(tip).filter((oid) => oid !== first));
      }

      const covered = { datedBeforeBase: 0, crissCross: 0 };
      for (const [from, base] of tips.flatMap((t) => [[t.online, t.local], [t.local, t.online]] as const)) {
        const local = reach(base);
        const expected = historyOrder(from).filter((oid) => !local.has(oid));
        // Every version only `from` has, once, newest first; none `base` has.
        const apart = await versionsApart(repo, {}, from, base);
        expect(ids(apart.ours)).toEqual(expected);
        expect(await git.findMergeBase({ fs, dir: repo, oids: [from, base] })).toContain(apart.shared!);
        // The merge bases: versions both have that a version only `from` has
        // builds on, and that no other of them has.
        const shared = new Set(expected.flatMap((oid) => parentsOf.get(oid)!).filter((oid) => local.has(oid)));
        const bases = [...shared].filter((b) => [...shared].every((o) => o === b || !reach(o).has(b)));
        if (expected.some((oid) => bases.some((b) => dateOf.get(oid)! < dateOf.get(b)!))) covered.datedBeforeBase++;
        if (bases.length > 1) covered.crissCross++;
      }
      // The history has what makes the walk hard, many times over.
      expect(covered.datedBeforeBase).toBeGreaterThan(5);
      expect(covered.crissCross).toBeGreaterThan(5);

      // Two copies that share no history: another book's online copy.
      const other = await versionWriter(repo).version("Another book", [], 1_790_000_000);
      expect((await versionsApart(repo, {}, other, tips.at(-1)!.local)).shared).toBeNull();

      // One version ahead of a long history: it reads that one and what it builds on, not the history.
      const last = tips.at(-1)!.local;
      const next = await versionWriter(repo).version("Automatic version", [last], dateOf.get(last)! + 3600);
      const reads = spyOn(git, "readCommit");
      try {
        expect(ids(await ahead(repo, next, last))).toEqual([next]);
        expect(reads.mock.calls.length).toBeLessThan(6);
      } finally {
        reads.mockRestore();
      }
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });

  test("a version this computer has only through a version dated before it is not listed (#477)", async () => {
    const repo = await mkdtemp(path.join(tmpdir(), "gutterpress-versions-ahead-"));
    try {
      await git.init({ fs, dir: repo, defaultBranch: "main" });
      const { version } = versionWriter(repo);
      const t = 1_790_000_000;
      const first = await version("First version", [], t);
      const collaborator = await version("Collaborator's version", [first], t + 100);
      // The writer's other computer, its clock five minutes behind, builds on
      // the collaborator's version and backs up.
      const other = await version("Automatic version", [collaborator], t + 100 + 20 - 300);
      // This computer, moved on from the first version, combines that backup.
      const mine = await version("Automatic version", [first], t + 50);
      const local = await version(COMBINED, [mine, other], t + 200);
      // The collaborator, moved on from their version, combines this computer's backup.
      const theirs = await version("Collaborator's version", [collaborator], t + 150);
      const online = await version(COMBINED, [theirs, local], t + 250);
      expect(ids(await ahead(repo, online, local))).toEqual([online, theirs]);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });
});

describe("compareWithOnline", () => {
  test("lists by file what would be sent and what would come in, with who changed it online", async () => {
    const h = await setupClone();
    try {
      const d = h.projectDir;
      expect(await compareWithOnline({ projectDir: d })).toMatchObject({ here: [], online: [] });
      // Here: a version not sent yet, and edits not in a version (an ignored file left out).
      await writeFile(path.join(d, "chapter-01.md"), "# One\n\nMy draft.\n");
      await git.add({ fs, dir: d, filepath: "chapter-01.md" });
      await git.commit({ fs, dir: d, message: "mine", author });
      await writeFile(path.join(d, "notes.md"), "Notes\n");
      await writeFile(path.join(d, ".gitignore"), "scratch.md\n");
      await writeFile(path.join(d, "scratch.md"), "ignored\n");
      // Online: two versions, chapter one changed in the newer.
      await serverCommit(h.serverDir, { "chapter-02.md": "# Two\n" }, "Added chapter two");
      await serverCommit(h.serverDir, { "chapter-01.md": "# One\n\nTheir draft.\n" }, "Tightened chapter one");
      const { here, online, reason } = await compareWithOnline({ projectDir: d });
      expect(reason).toBeUndefined();
      expect(here!.map((f) => [f.path, f.kind])).toEqual([
        [".gitignore", "added"],
        ["chapter-01.md", "changed"],
        ["notes.md", "added"],
      ]);
      expect(online.map((f) => [f.path, f.kind, f.author, typeof f.at])).toEqual([
        ["chapter-01.md", "changed", "Server", "number"],
        ["chapter-02.md", "added", "Server", "number"],
      ]);
      expect(await compareWithOnlineFile(d, "chapter-01.md")).toEqual({
        binary: false,
        online: "# One\n\nTheir draft.\n",
        here: "# One\n\nMy draft.\n",
      });
      expect(await compareWithOnlineFile(d, "notes.md")).toEqual({ binary: false, online: "", here: "Notes\n" });
    } finally {
      await h.cleanup();
    }
  });

  test("a draft never sent: all of it goes (here is null)", async () => {
    const h = await setupClone();
    try {
      await git.branch({ fs, dir: h.projectDir, ref: "drafts/new", checkout: true });
      expect(await compareWithOnline({ projectDir: h.projectDir })).toMatchObject({ here: null, online: [] });
    } finally {
      await h.cleanup();
    }
  });

  test("an online copy it can't reach: compared with what was last known of it, and why", async () => {
    const h = await setupClone();
    try {
      await writeFile(path.join(h.projectDir, "notes.md"), "Notes\n");
      await h.server.close();
      expect(await compareWithOnline({ projectDir: h.projectDir })).toMatchObject({
        here: [{ path: "notes.md", kind: "added" }],
        online: [],
        reason: "offline",
      });
    } finally {
      await h.cleanup().catch(() => {});
    }
  });
});

describe("compareVersionFile", () => {
  const ONE = "# One\n\nFirst paragraph.\n\nSecond paragraph.\n";
  const ONE_REWORDED = "# One\n\nFirst paragraph.\n\nSecond paragraph, reworded.\n";

  test("the version's text beside the file as it is on disk now", async () => {
    expect(await compareVersionFile(dir, c1, "chapter-01.md")).toEqual({ binary: false, then: ONE, now: ONE_REWORDED });
    // Removed from the folder since: nothing now. Not in the version yet: nothing then.
    expect(await compareVersionFile(dir, c2, "notes.md")).toEqual({ binary: false, then: "# Notes\n", now: "" });
    expect(await compareVersionFile(dir, c1, "notes.md")).toEqual({ binary: false, then: "", now: "" });
  });

  test("a picture is binary; a path outside the book is refused", async () => {
    expect(await compareVersionFile(dir, c1, "art/cover.png")).toEqual({ binary: true });
    await expect(compareVersionFile(dir, c1, "../etc/passwd")).rejects.toThrow("inside the book");
    await expect(compareVersionFile(dir, c1, "/etc/passwd")).rejects.toThrow("inside the book");
  });
});

describe("bookAtVersion", () => {
  test("a version's files are checked out for its pages, and the book itself is left alone", async () => {
    const dest = await mkdtemp(path.join(tmpdir(), "gutterpress-version-export-"));
    const index = await readFile(path.join(dir, ".git", "index"));
    try {
      const { inputDir } = await bookAtVersion(dir, c2, dest);
      expect(inputDir).toBe(dest);
      expect(await readFile(path.join(dest, "chapter-01.md"), "utf8")).toContain("reworded");
      expect(await readFile(path.join(dest, "notes.md"), "utf8")).toBe("# Notes\n");
      expect(new Uint8Array(await readFile(path.join(dest, "art/cover.png")))).toEqual(PNG_B);
      expect(await readFile(path.join(dest, "styles/book.css"), "utf8")).toContain("blue");
      expect(await readFile(path.join(dir, ".git", "index"))).toEqual(index);
      expect(fs.existsSync(path.join(dir, "notes.md"))).toBe(false);
    } finally {
      await rm(dest, { recursive: true, force: true });
    }
  });

  test("a book that shares its repository: only its folder comes from the version, the rest is as it is now", async () => {
    const repo = await mkdtemp(path.join(tmpdir(), "gutterpress-versions-shared-"));
    const dest = await mkdtemp(path.join(tmpdir(), "gutterpress-version-export-"));
    const put = async (files: Record<string, string>, message: string) => {
      for (const [rel, content] of Object.entries(files)) {
        await mkdir(path.dirname(path.join(repo, rel)), { recursive: true });
        await writeFile(path.join(repo, rel), content);
      }
      await git.add({ fs, dir: repo, filepath: Object.keys(files) });
      return git.commit({ fs, dir: repo, message, author });
    };
    try {
      await git.init({ fs, dir: repo, defaultBranch: "main" });
      const then = await put({ "books/one/manifest.yaml": "title: One\n", "books/one/a.md": "Then\n", "books/two/b.md": "B\n", "shared/guide.css": "then\n", "readme.md": "R\n" }, "Then");
      await put({ "books/one/a.md": "Now\n", "shared/guide.css": "now\n" }, "Now");
      const { inputDir } = await bookAtVersion(path.join(repo, "books/one"), then, dest);
      expect(inputDir).toBe(path.join(dest, "books/one"));
      expect(await readFile(path.join(inputDir, "a.md"), "utf8")).toBe("Then\n");
      // What the book uses from beside its folder is there, as it is now; no other book is written out.
      expect(await readFile(path.join(inputDir, "../../shared/guide.css"), "utf8")).toBe("now\n");
      expect(await readFile(path.join(inputDir, "../two/b.md"), "utf8")).toBe("B\n");
      expect([path.join(dest, "shared"), path.join(dest, "books/two"), path.join(dest, "readme.md")].map((f) => fs.lstatSync(f).isSymbolicLink())).toEqual([true, true, true]);
      // Dropping the copy leaves the book's own files where they are.
      await rm(dest, { recursive: true, force: true });
      expect(await readFile(path.join(repo, "shared/guide.css"), "utf8")).toBe("now\n");
      expect(await readFile(path.join(repo, "books/one/a.md"), "utf8")).toBe("Now\n");
    } finally {
      await rm(dest, { recursive: true, force: true });
      await rm(repo, { recursive: true, force: true });
    }
  });
});
