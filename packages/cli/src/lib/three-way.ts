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
import git, { type WalkerEntry } from "isomorphic-git";
import { gitFs as fs } from "./git-fs.ts";

/** One file the two sides hold differently: blob ids, null where there is no such file. */
export interface FileDifference {
  path: string;
  base: string | null;
  ours: string | null;
  theirs: string | null;
}

export interface Differences {
  /** The last version both sides share. */
  base: string;
  files: FileDifference[];
}

/** How many versions back a file's shared state is looked for; past it, the last shared version is used. */
const HISTORY_LIMIT = 1000;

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
  const base = ((await git.findMergeBase({ fs, dir, cache, oids: [ours, theirs] })) as string[])[0];
  if (!base) return null;
  const files: FileDifference[] = [];
  await git.walk({
    fs,
    dir,
    cache,
    trees: [git.TREE({ ref: base }), git.TREE({ ref: ours }), git.TREE({ ref: theirs })],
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
  await useLastSharedStates(dir, cache, base, ours, theirs, files);
  return { base, files: files.sort((x, y) => x.path.localeCompare(y.path)) };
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

/** Move each file's `base` on to the newest state both histories have held since `base`. */
async function useLastSharedStates(
  dir: string,
  cache: Record<string, unknown>,
  base: string,
  ours: string,
  theirs: string,
  files: FileDifference[],
): Promise<void> {
  if (!files.length || ours === base || theirs === base) return;
  const ids = fileIds(dir, cache);
  const byFolder = Map.groupBy(files, (f) => f.path.slice(0, f.path.lastIndexOf("/") + 1));
  /** The states each file of a folder went through in `trees`, in their order. A version that left the folder alone is passed over. */
  const statesIn = async (folder: string, trees: string[]) => {
    const names = folder.split("/").slice(0, -1);
    const states = new Map<string, Set<string | null>>(byFolder.get(folder)!.map((f) => [f.path, new Set()]));
    let last: string | null | undefined;
    for (const tree of trees) {
      const at = await ids.folderAt(tree, names);
      if (at === last) continue;
      last = at;
      for (const [file, seen] of states) seen.add(await ids.fileIn(at, file.slice(folder.length)));
    }
    return states;
  };
  const [oursSince, theirsSince] = await Promise.all([treesSince(dir, cache, ours, base), treesSince(dir, cache, theirs, base)]);
  for (const [folder, inFolder] of byFolder) {
    const [mine, held] = [await statesIn(folder, oursSince), await statesIn(folder, theirsSince)];
    for (const file of inFolder) {
      const there = held.get(file.path)!;
      // The other side never changed it: the last shared version stands.
      if (![...there].some((state) => state !== file.base)) continue;
      const shared = [...mine.get(file.path)!].find((state) => state === file.base || there.has(state));
      if (shared !== undefined) file.base = shared;
    }
  }
}

/** The folder ids of the versions `tip` has since `base`, newest first. */
async function treesSince(dir: string, cache: Record<string, unknown>, tip: string, base: string): Promise<string[]> {
  const read = async (oid: string) => {
    const { commit } = await git.readCommit({ fs, dir, cache, oid });
    return { ...commit, time: commit.committer.timestamp };
  };
  const trees: string[] = [];
  try {
    const oldest = (await read(base)).time;
    const seen = new Set([base, tip]);
    const queue = tip === base ? [] : [await read(tip)];
    while (queue.length && trees.length < HISTORY_LIMIT) {
      const next = queue.shift()!;
      if (next.time < oldest) break;
      trees.push(next.tree);
      for (const parent of next.parent) {
        if (seen.has(parent)) continue;
        seen.add(parent);
        queue.push(await read(parent));
      }
      queue.sort((x, y) => y.time - x.time);
    }
  } catch {
    // A version that can't be read ends the search; what was found still counts.
  }
  return trees;
}
