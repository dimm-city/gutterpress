/**
 * three-way.ts — the files two drafts of a book hold differently, each beside
 * the last state BOTH drafts held, so "who changed it?" has one answer
 * everywhere: the Changes tab's two lists, the counts on the Drafts tab, what
 * Get and Copy combine, and the "Main draft has changes" notice.
 *
 * The last shared state is the file at the last version both drafts share,
 * except where files were copied from one draft to the other one by one. That
 * leaves no shared version, so the two histories are read as well: the newest
 * state of the file that both have held since. Without it, a draft that goes on
 * working on a file it already copied would look like a file changed in both.
 */
import path from "node:path";
import git, { type ReadCommitResult, type WalkerEntry } from "isomorphic-git";
import { gitFs as fs } from "./git-fs.ts";

/** One file the two sides hold differently: blob ids, null where there is no such file. */
export interface FileDifference {
  path: string;
  base: string | null;
  ours: string | null;
  theirs: string | null;
}

export interface Differences extends Apart {
  files: FileDifference[];
}

/** Two sides' versions since they parted, each list newest first, and the last version both have (null: none). */
export interface Apart {
  ours: ReadCommitResult[];
  theirs: ReadCommitResult[];
  shared: string | null;
}

/** How much earlier than the version it builds on a version may be dated (a clock behind). */
const CLOCK_SKEW_SECONDS = 10 * 60;

/**
 * The versions only `ours` has, those only `theirs` have, and where they parted. Git's own
 * search: back from every tip at once, newest first, marking who has each version, and no
 * further than it takes. isomorphic-git's reads the whole history.
 */
export async function versionsApart(dir: string, cache: Record<string, unknown>, ours: string, theirs: string | string[]): Promise<Apart> {
  const [OURS, THEIRS, EARLIER] = [1, 2, 4]; // EARLIER: than a version both have
  const shallow = await fs.promises.readFile(path.join(dir, ".git", "shallow"), "utf8").catch(() => "");
  const reached = new Map<string, ReadCommitResult & { marks: number }>();
  let waiting: string[] = [];
  const reach = (version: ReadCommitResult, marks: number) => {
    const known = reached.get(version.oid) ?? { ...version, marks: 0 };
    reached.set(version.oid, known);
    if ((known.marks & marks) === marks) return;
    known.marks |= marks;
    waiting = [...waiting.filter((oid) => oid !== version.oid), version.oid];
  };
  const read = async (oid: string) => reached.get(oid) ?? (await git.readCommit({ fs, dir, cache, oid }));
  const time = (oid: string) => reached.get(oid)!.commit.committer.timestamp;
  const marked = (marks: number, oids: string[]) => oids.filter((oid) => reached.get(oid)!.marks === marks);

  reach(await read(ours), OURS);
  if (typeof theirs === "string") reach(await read(theirs), THEIRS);
  // Of several, one that can't be read says nothing of what it holds.
  else for (const oid of theirs) await read(oid).then((version) => reach(version, THEIRS), () => {});
  const walked = new Set<string>();
  while (waiting.length) {
    const oid = waiting.reduce((a, b) => (time(b) >= time(a) ? b : a));
    if (waiting.every((o) => reached.get(o)!.marks & EARLIER)) {
      // All that is left is shared. A version dated too early may still turn out to be.
      const parted = marked(OURS | THEIRS, [...walked]);
      const open = [...marked(OURS, [...walked]), ...marked(THEIRS, [...walked]), ...(parted.length > 1 ? parted : [])];
      if (!open.some((o) => time(oid) >= time(o) - CLOCK_SKEW_SECONDS)) break;
    }
    waiting = waiting.filter((o) => o !== oid);
    walked.add(oid);
    const { commit, marks } = reached.get(oid)!;
    if (shallow.includes(oid)) continue;
    for (const parent of commit.parent) {
      // One that can't be read ends its line of history.
      const version = await read(parent).catch(() => null);
      if (version) reach(version, (marks & 3) === 3 ? 7 : marks);
    }
  }
  const versions = (marks: number) => marked(marks, [...walked]).map((oid) => reached.get(oid)!);
  return { ours: versions(OURS), theirs: versions(THEIRS), shared: versions(OURS | THEIRS)[0]?.oid ?? null };
}

/**
 * Comparisons already made. Two versions never change, so neither does what
 * differs between them; the oldest is forgotten first.
 */
const REMEMBERED = 100;
const known = new Map<string, Promise<Differences | null>>();

/**
 * Every file versions `ours` and `theirs` hold differently, sorted by path;
 * null when the two share no version. Reads folders only, never a file's
 * content, and each pair once. The result is shared: don't change it.
 */
export function differencesBetween(dir: string, cache: Record<string, unknown>, ours: string, theirs: string): Promise<Differences | null> {
  const key = `${ours} ${theirs}`;
  const have = known.get(key);
  if (have) return have;
  const found = workOutDifferences(dir, cache, ours, theirs);
  known.set(key, found);
  if (known.size > REMEMBERED) known.delete(known.keys().next().value!);
  // Sharing nothing is not for good: this copy may still get the older versions that say otherwise.
  const forget = () => void (known.get(key) === found && known.delete(key));
  found.then((d) => d ?? forget(), forget);
  return found;
}

async function workOutDifferences(dir: string, cache: Record<string, unknown>, ours: string, theirs: string): Promise<Differences | null> {
  const apart = await versionsApart(dir, cache, ours, theirs);
  if (!apart.shared) return null;
  const files: FileDifference[] = [];
  await git.walk({
    fs,
    dir,
    cache,
    trees: [git.TREE({ ref: apart.shared }), git.TREE({ ref: ours }), git.TREE({ ref: theirs })],
    map: async (filepath: string, entries: Array<WalkerEntry | null>) => {
      if (filepath === ".") return true;
      const [inBase, a, b] = entries;
      // The same id on both sides: the same file, or folders holding the same files.
      if (a && b && (await a.oid()) === (await b.oid())) return null;
      const types = await Promise.all(entries.map((e) => (e ? e.type() : Promise.resolve(undefined))));
      const blob = (e: WalkerEntry | null | undefined, i: number) => (types[i] === "blob" ? e!.oid() : Promise.resolve(undefined));
      const [was, here, there] = await Promise.all([blob(inBase, 0), blob(a, 1), blob(b, 2)]);
      if (here !== there) files.push({ path: filepath, base: was ?? null, ours: here ?? null, theirs: there ?? null });
      return types.includes("tree") ? true : null;
    },
  });
  await useLastSharedStates(dir, cache, apart, files);
  return { ...apart, files: files.sort((x, y) => x.path.localeCompare(y.path)) };
}

/** Looks files up in version folders: the id of the file at `filepath` under the folder `tree`, or null. Each folder is read once. */
export function fileIds(dir: string, cache: Record<string, unknown>) {
  const folders = new Map<string, Promise<Map<string, { oid: string; type: string }>>>();
  const entriesOf = (oid: string) => {
    let entries = folders.get(oid);
    if (!entries) {
      entries = git.readTree({ fs, dir, cache, oid }).then((t) => new Map(t.tree.map((e) => [e.path, e])));
      folders.set(oid, entries);
    }
    return entries;
  };
  /** The id of the folder `names` lead to under `tree`, or null. */
  const folderAt = async (tree: string, names: string[]): Promise<string | null> => {
    let oid = tree;
    for (const name of names) {
      const entry = (await entriesOf(oid)).get(name);
      if (entry?.type !== "tree") return null;
      oid = entry.oid;
    }
    return oid;
  };
  const fileIn = async (folder: string | null, name: string): Promise<string | null> => {
    const entry = folder ? (await entriesOf(folder)).get(name) : undefined;
    return entry?.type === "blob" ? entry.oid : null;
  };
  return {
    folderAt,
    fileIn,
    at: async (tree: string, filepath: string): Promise<string | null> => {
      const names = filepath.split("/");
      const name = names.pop()!;
      return fileIn(await folderAt(tree, names), name);
    },
  };
}

/** Move each file's `base` on to the newest state both histories have held since they parted. */
async function useLastSharedStates(dir: string, cache: Record<string, unknown>, { ours, theirs }: Apart, files: FileDifference[]): Promise<void> {
  if (!files.length || !ours.length || !theirs.length) return;
  const ids = fileIds(dir, cache);
  const byFolder = Map.groupBy(files, (f) => f.path.slice(0, f.path.lastIndexOf("/") + 1));
  /** The states each file of a folder went through in `trees`, in their order. A version that left the folder alone is passed over. */
  const statesIn = async (folder: string, versions: ReadCommitResult[]) => {
    const names = folder.split("/").slice(0, -1);
    const states = new Map<string, Set<string | null>>(byFolder.get(folder)!.map((f) => [f.path, new Set()]));
    let last: string | null | undefined;
    for (const { commit } of versions) {
      const at = await ids.folderAt(commit.tree, names);
      if (at === last) continue;
      last = at;
      for (const [file, seen] of states) seen.add(await ids.fileIn(at, file.slice(folder.length)));
    }
    return states;
  };
  for (const [folder, inFolder] of byFolder) {
    const [mine, held] = [await statesIn(folder, ours), await statesIn(folder, theirs)];
    for (const file of inFolder) {
      const there = held.get(file.path)!;
      // The other side never changed it: the last shared version stands.
      if (![...there].some((state) => state !== file.base)) continue;
      const shared = [...mine.get(file.path)!].find((state) => state === file.base || there.has(state));
      if (shared !== undefined) file.base = shared;
    }
  }
}
