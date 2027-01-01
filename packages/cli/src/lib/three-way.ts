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

/** One side: a version, or (`disk`) the files on disk now, whose newest version is `oid`. */
export interface Side {
  oid: string;
  disk?: boolean;
}

export interface Differences {
  /** The last version both sides share. */
  base: string;
  files: FileDifference[];
}

/** How many versions back a file's shared state is looked for; past it, the last shared version is used. */
const HISTORY_LIMIT = 1000;

/** Every file `ours` and `theirs` hold differently, sorted by path; null when the two share no version. */
export async function differencesBetween(
  dir: string,
  cache: Record<string, unknown>,
  ours: Side,
  theirs: Side,
): Promise<Differences | null> {
  const base = ((await git.findMergeBase({ fs, dir, cache, oids: [ours.oid, theirs.oid] })) as string[])[0];
  if (!base) return null;
  const files: FileDifference[] = [];
  const tree = (side: Side) => (side.disk ? git.WORKDIR() : git.TREE({ ref: side.oid }));
  await git.walk({
    fs,
    dir,
    cache,
    trees: [git.TREE({ ref: base }), tree(ours), tree(theirs)],
    map: async (filepath: string, entries: Array<WalkerEntry | null>) => {
      if (filepath === ".") return true;
      if (filepath === ".git" || filepath.startsWith(".git-damaged")) return null;
      const [inBase, a, b] = entries;
      // A file only on disk counts unless the book ignores it, as when a version is saved.
      const onDisk = ours.disk ? a : theirs.disk ? b : null;
      const other = ours.disk ? b : a;
      if (onDisk && !other && !inBase && (await git.isIgnored({ fs, dir, filepath }))) return null;
      const types = await Promise.all(entries.map((e) => (e ? e.type() : Promise.resolve(undefined))));
      // Two folders with the same id hold the same files. (A folder on disk has no id.)
      if (!ours.disk && !theirs.disk && a && b && (await a.oid()) === (await b.oid())) return null;
      const blob = (i: number) => (types[i] === "blob" ? entries[i]!.oid() : Promise.resolve(undefined));
      const [was, here, there] = await Promise.all([blob(0), blob(1), blob(2)]);
      if (here !== there) files.push({ path: filepath, base: was ?? null, ours: here ?? null, theirs: there ?? null });
      return types.includes("tree") ? true : null;
    },
  });
  await useLastSharedStates(dir, cache, base, ours.oid, theirs.oid, files);
  return { base, files: files.sort((x, y) => x.path.localeCompare(y.path)) };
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
  const folders = new Map<string, Promise<Map<string, string>>>();
  /** The id at `filepath` in the folder `tree`, or null. */
  const stateAt = async (tree: string, filepath: string): Promise<string | null> => {
    let id: string | undefined = tree;
    for (const name of filepath.split("/")) {
      if (!folders.has(id)) {
        folders.set(
          id,
          git.readTree({ fs, dir, cache, oid: id }).then(
            (t) => new Map(t.tree.map((e) => [e.path, e.oid])),
            () => new Map<string, string>(),
          ),
        );
      }
      id = (await folders.get(id)!).get(name);
      if (!id) return null;
    }
    return id;
  };
  const [oursSince, theirsSince] = await Promise.all([treesSince(dir, cache, ours, base), treesSince(dir, cache, theirs, base)]);
  for (const file of files) {
    const held = new Set<string | null>();
    for (const tree of theirsSince) held.add(await stateAt(tree, file.path));
    held.delete(file.base);
    if (!held.size) continue; // the other side never changed it: the last shared version stands
    held.add(file.base);
    for (const tree of oursSince) {
      const state = await stateAt(tree, file.path);
      if (!held.has(state)) continue;
      file.base = state;
      break;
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
