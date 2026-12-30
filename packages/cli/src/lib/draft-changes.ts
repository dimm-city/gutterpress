/**
 * draft-changes.ts — what an author can do with the differences
 * version-changes.ts lists, on this computer alone: put files back as they
 * were, and bring another draft into the open one. Taking or refusing what is
 * online is a sync with choices (remote-auth/sync.ts).
 *
 * Each saves unsaved work as a version first and makes a version of its own, so
 * it is sent like any other change and can itself be put back.
 */
import path from "node:path";
import git from "isomorphic-git";
import { gitFs as fs } from "./git-fs.ts";
import { otherTip } from "./version-changes.ts";
import { convergeMerge, treeWithFilesFrom, type FileChoice } from "./remote-auth/converge-merge.ts";
import { repoDirFor, snapshotBeforeAction } from "./remote-auth/transport.ts";
import type { GitCache } from "./remote-auth/sync-types.ts";
import { AUTO_SNAPSHOT_MESSAGE, resolveGitAuthor, saveTreeUnlocked, withRepoLock } from "./source-provider.ts";

interface Identity {
  authorName?: string;
  authorEmail?: string;
}

/** Hold the repo lock with everything on disk saved as a version. */
async function onSavedDraft<T>(
  options: { projectDir: string } & Identity,
  act: (dir: string, cache: GitCache, before: string) => Promise<T>,
): Promise<T> {
  const dir = await repoDirFor(options.projectDir);
  return withRepoLock(dir, async () => {
    const cache: GitCache = {};
    await snapshotBeforeAction({ ...options, dir, message: AUTO_SNAPSHOT_MESSAGE, cache });
    return act(dir, cache, await git.resolveRef({ fs, dir, ref: "HEAD" }));
  });
}

/**
 * Put files back as version `from` has them, gone where it has none. Without
 * `from`: as they were before the author's changes that are not online yet.
 * `before` is the draft's version from just before, so the same call with
 * `from: before` takes it back.
 */
export async function putFilesBack(
  options: { projectDir: string; files: string[]; from?: string } & Identity,
): Promise<{ before: string }> {
  return onSavedDraft(options, async (dir, cache, before) => {
    let from = options.from;
    if (!from) {
      const online = await otherTip(dir, {});
      from = online ? ((await git.findMergeBase({ fs, dir, cache, oids: [before, online] })) as string[])[0] : undefined;
      if (!from) throw new Error("This draft isn't online yet, so there is nothing to go back to. Version history has its earlier versions.");
    }
    const tree = await treeWithFilesFrom(dir, cache, before, from, options.files);
    const what = options.files.length === 1 ? path.posix.basename(options.files[0]!) : `${options.files.length} files`;
    await saveTreeUnlocked(dir, cache, tree, {
      message: options.from ? `Put back ${what}` : `Undid the changes to ${what}`,
      authorName: options.authorName,
      authorEmail: options.authorEmail,
    });
    return { before };
  });
}

/**
 * Bring another draft's work into the open one. The other draft stays as it is.
 * `needs-choice` names files changed in the same place in both that `choices`
 * does not settle; nothing was changed then.
 */
export async function bringInDraft(
  options: { projectDir: string; draft: string; online?: boolean; choices?: FileChoice[] } & Identity,
): Promise<{ status: "done"; filesChanged: boolean } | { status: "needs-choice"; files: string[] }> {
  return onSavedDraft(options, async (dir, cache, before) => {
    const theirs = await otherTip(dir, options);
    if (!theirs) throw new Error(`Couldn't find a draft named "${options.draft}". It may have been renamed or deleted.`);
    const { oid, undecided } = await convergeMerge({
      dir,
      cache,
      theirs,
      author: await resolveGitAuthor(dir, options.authorName, options.authorEmail),
      choices: options.choices,
      message: `Brought in the draft "${options.draft}"`,
    });
    if (undecided.length > 0) return { status: "needs-choice", files: undecided };
    const [was, now] = await Promise.all([before, oid].map((o) => git.readCommit({ fs, dir, cache, oid: o })));
    return { status: "done", filesChanged: was!.commit.tree !== now!.commit.tree };
  });
}
