/**
 * Snapshot-first, ALWAYS-CONVERGING sync (#15; converge ruling
 * 2026-08-14 — see converge-merge.ts).
 *
 * ONE operation: `syncProject` = snapshot-if-needed → `git.fetch` +
 * converge-merge + `git.checkout` → `pushRef` (push.ts), all inside a single repo
 * lock. (Fetch and merge stay separate calls — NOT `git.pull` — because
 * `git.pull` negotiates the fetch with the LOCAL branch tip as the `have`,
 * which on a snapshot-heavy repo makes the server send the entire
 * repository; see `fetchRemoteTip` for the hard-won fix.)
 *
 * There is no separate pull or push entry point: nothing in the product ever
 * called one. The CLI has no sync surface at all and the desktop has exactly
 * one Sync button, so "get theirs" and "send mine" were never separately
 * reachable — splitting them only bought two extra `withRepoLock` +
 * transport-resolution + tree-walk rounds per ~2-minute auto-sync, and a
 * window in which the lock was RELEASED between
 * the two halves. The push CADENCE is instead a flag on the one operation
 * (`push: false` = pull-merge-only pass; owner decision 2026-08-23), so the
 * desktop's frequent ticks keep pulling while pushes batch up quietly.
 *
 * Snapshot-first invariant: sync commits any unsaved work
 * BEFORE any network or merge step can touch it.
 *
 * There is NO conflict outcome and NO interactive resolution. The merge
 * always lands (converge-merge.ts): overlapping text edits are kept together
 * in the file inside standard git conflict markers; a clashing binary keeps
 * BOTH versions as two files (ours, plus theirs as a `.online` sibling,
 * reported so the host can name the pair); an edit always survives a
 * deletion. Every version is reachable in history — "Version history" IS
 * the safety net.
 *
 * Failure model: offline → friendly retry-later (the snapshot
 * already saved the work locally); 401/403 → `{ status: "auth" }` for the
 * single "Reconnect" action; anything else → a friendly, jargon-free message.
 * Token values never appear in messages (transport errors are mapped, and the
 * remote URL used is pre-sanitized via `extractUrlCredential`).
 */
// Atomic writes for git metadata — see git-fs.ts. Drop-in for node:fs.
import { gitFs as fs } from "../git-fs.ts";

import git, { type ReadCommitResult, type WalkerEntry } from "isomorphic-git";
import { randomUUID } from "node:crypto";
import pkg from "../../../package.json" with { type: "json" };
import { defaultGitHttp } from "./git-http.ts";

import { listUnversionedChanges, DEFAULT_BRANCH, isContained, readRevisionRefs, resolveGitAuthor, withOnlineLock, withRepoLock } from "../source-provider.ts";
import { errorLogData, type LogData, resolveLogger } from "./operation-log.ts";
import { convergeMerge } from "./converge-merge.ts";
import { pushRef } from "./push.ts";
import { gitReadCache } from "../git-read-cache.ts";
import {
  MSG_BUSY,
  SYNC_LATE_EDIT_MESSAGE,
  MSG_NO_REMOTE,
  MSG_NOT_FOUND_GITHUB,
  MSG_SSH_REMOTE,
  MSG_SYNCED,
  MSG_SYNCED_MERGED,
  MSG_HISTORY_UNREADABLE,
  MSG_UNRELATED,
  MSG_UP_TO_DATE,
  MSG_UP_TO_DATE_PULLED,
} from "./sync-messages.ts";
import {
  currentBranchOrThrow,
  failureOutcome,
  fetchRemoteTip,
  forgetOnlineCheck,
  lastOnlineCheckAt,
  noteOnlineCheck,
  onlineCheckGeneration,
  touchOnlineCheckTime,
  onAuthFor,
  onlineCheckIsFresh,
  shareOnlineCheck,
  repoDirFor,
  resolveTransport,
  serverTip,
  setupErrorMessage,
  short,
  snapshotBeforeAction,
} from "./transport.ts";
import type {
  GitCache,
  KeptBothFile,
  SyncOutcome,
  SyncProjectOptions,
  SyncRetryOptions,
} from "./sync-types.ts";
import type { HostCredential, TokenStore } from "./token-store.ts";

// ── Re-exports: the module's public surface ──────────────────────────────────
export { onAuthFor };
export { SYNC_SNAPSHOT_MESSAGE } from "./sync-messages.ts";
export type {
  KeptBothFile,
  SyncOutcome,
  SyncProjectOptions,
} from "./sync-types.ts";

/**
 * A push the remote refused because our branch is behind — the pull-first
 * situation the retry loop exists for.
 */
export function isPushRejected(e: unknown): boolean {
  const code = (e as { code?: string })?.code;
  // PushRejectedError carries a typed `data.reason`. ONLY a genuine
  // non-fast-forward ("not-fast-forward") is fixable by pulling first; other
  // reasons (e.g. "tag-exists") are not and must fall through to the friendly
  // auth/error classifier. Treat a reason-less PushRejectedError as the
  // historical non-fast-forward (back-compat — that is what it meant before
  // isomorphic-git started attaching a reason).
  if (code === "PushRejectedError") {
    const reason = (e as { data?: { reason?: string } })?.data?.reason;
    return reason === undefined || reason === "not-fast-forward";
  }
  // Server-side rejection arrives as GitPushError; only the report-status line
  // that actually says non-fast-forward is a pull-first situation. A
  // permission/hook decline ("permission denied", "pre-receive hook declined",
  // …) must NOT be treated as a non-fast-forward.
  if (code === "GitPushError") {
    const msg =
      ((e as { data?: { prettyDetails?: string } })?.data?.prettyDetails ?? "") +
      " " +
      ((e as Error)?.message ?? "");
    return /non-fast-forward|would not be a fast-forward|not a simple fast-forward/i.test(
      msg,
    );
  }
  return false;
}

/**
 * Unrelated histories — the local project and the configured online project
 * share no common starting point. Sync surfaces this as a plain setup error
 * (a wrong online address must never be silently spliced into the book).
 */
export function isUnrelatedHistories(e: unknown): boolean {
  const code = (e as { code?: string })?.code;
  const msg = (e as Error)?.message ?? String(e);
  return (
    code === "UnrelatedHistoriesError" ||
    /unrelated histories|no common commits|refusing to merge unrelated/i.test(msg)
  );
}

/**
 * A damaged object file. Current isomorphic-git reports it as a
 * `DecompressionError` ("Invalid compressed buffer"). Releases before that
 * fix let pako's plain-string throw ("buffer error", "incorrect header check")
 * crash the command wrapper as it assigned `err.caller`, so the only trace was
 * a TypeError worded by the engine: V8 (Electron, Node) "Cannot create
 * property 'caller' on string …", JavaScriptCore (Bun) "Attempted to assign to
 * readonly property." Both are recognised, since the declared range still
 * reaches those releases. Retrying can never fix it, so it is reported as a
 * damaged history, not a transient failure.
 */
function isDamagedObjectError(e: unknown): boolean {
  return (
    (e as { code?: string })?.code === "DecompressionError" ||
    (e instanceof TypeError &&
      /property 'caller' on string|^Attempted to assign to readonly property\.$/.test(e.message)) ||
    // An object the history refers to is gone — e.g. an empty loose object
    // git-fs removed that no pack held a copy of (a version only this
    // computer ever had). The caller applies this only past the fetch stage.
    (e as { code?: string })?.code === "NotFoundError"
  );
}

/**
 * Can this repo's history be read at all? Asked only AFTER a sync has already
 * failed, to tell a transient failure ("try again") apart from a damaged
 * history (trying again will never work). Deliberately a plain read of the
 * things every sync needs — the branch tip, its commit, its tree, and the index —
 * rather than a health taxonomy: the answer only has to pick the message.
 */
async function historyUnreadable(dir: string): Promise<boolean> {
  try {
    const oid = await git.resolveRef({ fs, dir, ref: "HEAD" });
    await git.readCommit({ fs, dir, oid });
    await git.listFiles({ fs, dir });
    // The tip's tree as well as the index: a sync's merge reads it.
    await git.listFiles({ fs, dir, ref: "HEAD" });
    return false;
  } catch {
    return true;
  }
}

/**
 * Default sync retry budget (BUG 6): 3 bounded passes with a short backoff.
 * A fast-moving remote can race the push once or twice invisibly; a remote
 * that genuinely races EVERY pass still terminates with a friendly message
 * and the work safely snapshotted.
 */
const DEFAULT_SYNC_RETRY: Required<Omit<SyncRetryOptions, "sleep">> = {
  attempts: 3,
  backoffMs: 150,
};

/** Real-timer sleep used as the default backoff between sync passes. */
function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Snapshot-first sync. Serialized on the per-repo lock; one
 * function-scoped object cache, released on return.
 *
 * If someone pushes between our fetch and our push, the push is rejected and
 * the fetch→merge→push pass re-runs (their commits converge in on the next
 * fetch), with a short backoff between passes. The loop is ALWAYS bounded by
 * `retry.attempts`; a remote that races every pass surfaces a friendly "try
 * again in a moment" rather than looping forever. Never throws for expected
 * outcomes — everything is reported through {@link SyncOutcome}.
 */
export async function syncProject(
  options: SyncProjectOptions,
): Promise<SyncOutcome> {
  const http = options.httpClient ?? defaultGitHttp;
  // Full pass by default; `push: false` is the pull-merge-only tick.
  const push = options.push ?? true;
  // Bounded, defaulted retry policy. attempts ≥ 1, backoffMs ≥ 0 (clamped so a
  // caller can never request an unbounded or negative-delay loop).
  const requestedAttempts = options.retry?.attempts;
  const attempts = Number.isFinite(requestedAttempts)
    ? Math.min(10, Math.max(1, Math.floor(requestedAttempts!)))
    : DEFAULT_SYNC_RETRY.attempts;
  const requestedBackoff = options.retry?.backoffMs;
  const backoffMs = Number.isFinite(requestedBackoff)
    ? Math.min(30_000, Math.max(0, requestedBackoff!))
    : DEFAULT_SYNC_RETRY.backoffMs;
  const sleep = options.retry?.sleep ?? defaultSleep;
  // A project is its git repo: sync operates on the enclosing repo root
  // (opening a subfolder syncs the whole repo — that is what Git does).
  const secrets = options.credential ? [options.credential.token] : [];
  const logger = resolveLogger(options.logFile, "sync", {
    context: { run: randomUUID(), version: pkg.version, platform: process.platform, node: process.version }, secrets,
  });
  const started = performance.now();
  let stage = "repo";
  const step = (next: string, data?: LogData) => {
    stage = next;
    logger.info(stage, "starting", data);
  };
  // The pass moved refs online and here: the next online check must be real.
  let syncedDir: string | undefined;
  let remoteHost: string | undefined;
  const finish = (found: SyncOutcome): SyncOutcome => {
    // On GitHub a 404 usually means Gutterpress has no access to that repository.
    const outcome: SyncOutcome =
      found.status === "not-found" && remoteHost === "github.com"
        ? { ...found, message: MSG_NOT_FOUND_GITHUB, host: "github" }
        : found;
    if (syncedDir) {
      forgetOnlineCheck(syncedDir);
      // The server was reached and agreed: that is a check, though not of every revision.
      if (outcome.status === "synced" || outcome.status === "up-to-date") touchOnlineCheckTime(syncedDir);
    }
    logger.info("result", "sync complete", {
      status: outcome.status, stage, push, elapsedMs: Math.round(performance.now() - started),
      snapshot: outcome.snapshotId ?? "none", filesChanged: outcome.filesChanged ?? false,
    });
    return outcome;
  };
  logger.info("sync", "starting sync", { push, attempts });
  const run = async (): Promise<SyncOutcome> => {
    step("repo");
    const dir = await repoDirFor(options.projectDir);
    syncedDir = dir;
    // A fetch already in flight must not mark its refs fresh across this pass.
    forgetOnlineCheck(dir);
    step("lock");
    // One pass at a time per book. The repo lock is taken only for the steps on
    // disk below, never while the network is awaited, so a long upload or
    // download never keeps the author from starting a draft or saving a version.
    return withOnlineLock(dir, async (): Promise<SyncOutcome> => {
      // One object cache for this sync only — released with it.
      const cache: GitCache = {};
      let snapshotId: string | undefined;
      // Accumulated across passes: a pass that converged files keeps its report
      // even if a later pass merges more.
      let pulled = false;
      let filesChanged = false;
      const combinedFiles = new Set<string>();
      const keptBothFiles: KeptBothFile[] = [];
      const base = () => ({
        ...(filesChanged ? { filesChanged: true } : {}),
        ...(snapshotId ? { snapshotId } : {}),
      });
      // The converge report rides on every arm that can have combined something:
      // the "synced" arm, the exhausted-retries error, and a pull-merge-only
      // pass's deferred-push return (it can merge overlapping edits and then
      // hold the push). The plain `tip === remoteTip` up-to-date return cannot —
      // reaching it means the merge fast-forwarded or no-op'd, combining nothing.
      const convergeExtras = () => ({
        ...(combinedFiles.size > 0 ? { combinedFiles: [...combinedFiles].sort() } : {}),
        ...(keptBothFiles.length > 0 ? { keptBothFiles } : {}),
      });

      try {
        step("branch");
        let branch = await currentBranchOrThrow(dir);
        step("transport");
        const transport = await resolveTransport(dir, options);
        remoteHost = transport.host.toLowerCase();
        if (transport.credential) {
          secrets.push(transport.credential.token);
          const username = transport.credential.kind === "github-oauth"
            ? "x-access-token" : transport.credential.username || transport.credential.token;
          secrets.push(Buffer.from(`${username}:${transport.credential.token}`).toString("base64"));
        }
        logger.info("transport", "resolved", { branch, remote: transport.remote, host: transport.host,
          credential: Boolean(transport.credential) });

        // Snapshot FIRST (D5) — commit the whole working tree before any network
        // or merge step can touch it. A pull-merge-only pass defers this to the
        // post-fetch snapshot below: nothing in that pass touches the working
        // tree unless the remote moved (the fetch only writes under .git), and
        // the merge-guard snapshot always runs before any merge does. That is
        // what lets a quiet pull-only tick mint NO commit while the author
        // types, instead of a snapshot per tick (the F4 "commit wall").
        if (push) {
          step("snapshot");
          snapshotId = await withRepoLock(dir, () =>
            snapshotBeforeAction({
              projectDir: options.projectDir,
              dir,
              message: options.message,
              authorName: options.authorName,
              authorEmail: options.authorEmail,
              cache,
            }),
          );
        }

        // On any other draft the Main draft is fetched too, as often as the draft
        // itself, so what it has that this draft lacks is known on the same
        // schedule (#524). Quiet when it fails: that never fails the pass.
        let mainTip: string | null = null;
        if (branch !== DEFAULT_BRANCH) {
          step("fetch-main", { remote: transport.remote });
          try {
            mainTip = await fetchRemoteTip(dir, DEFAULT_BRANCH, transport, http, cache);
          } catch (e) {
            if (options.bringInMainDraft) throw e;
            logger.warn("fetch-main", "couldn't read the Main draft", errorLogData(e));
          }
        }
        // "Bring them in" (#524): the online Main draft's work, combined into this
        // draft before the usual pass, by the one converge-merge every sync uses.
        // The pass below then sends the result, or (pull-only) keeps it here.
        if (options.bringInMainDraft && mainTip) {
          const theirs = mainTip;
          const failed = await withRepoLock(dir, async (): Promise<SyncOutcome | null> => {
            // Another draft was opened while the Main draft was being read: leave it be.
            if ((await currentBranchOrThrow(dir)) !== branch) return null;
            // Whatever is on disk is committed first, so it is combined, not overwritten.
            step("snapshot-before-main");
            const saved = await snapshotBeforeAction({
              projectDir: options.projectDir,
              dir,
              message: options.message,
              authorName: options.authorName,
              authorEmail: options.authorEmail,
              cache,
            });
            if (saved) snapshotId = saved;
            const before = await git.resolveRef({ fs, dir, ref: branch });
            step("author");
            const author = await resolveGitAuthor(dir, options.authorName, options.authorEmail);
            let converge;
            try {
              step("merge-main", { local: before, main: theirs });
              converge = await convergeMerge({
                dir,
                cache,
                branch,
                theirs,
                author,
                onStep: step,
                logger,
                authorName: options.authorName,
                authorEmail: options.authorEmail,
              });
            } catch (e) {
              if (isUnrelatedHistories(e)) {
                logger.warn(stage, "unrelated histories — refusing to combine the Main draft", errorLogData(e));
                return { status: "error", message: MSG_UNRELATED, ...base() };
              }
              throw e;
            }
            if (converge.oid !== before) {
              pulled = true;
              const [was, now] = await Promise.all([
                git.readCommit({ fs, dir, cache, oid: before }),
                git.readCommit({ fs, dir, cache, oid: converge.oid }),
              ]);
              filesChanged = filesChanged || was.commit.tree !== now.commit.tree;
              for (const f of converge.combinedFiles) combinedFiles.add(f);
              keptBothFiles.push(...converge.keptBothFiles);
            }
            return null;
          });
          if (failed) return failed;
        }

        for (let attempt = 0; attempt < attempts; attempt++) {
          logger.info("sync", `sync pass ${attempt + 1}/${attempts}`);
          step("fetch", { attempt: attempt + 1, branch, remote: transport.remote });
          const remoteTip = await fetchRemoteTip(dir, branch, transport, http, cache);

          const merged = await withRepoLock(dir, async (): Promise<{ tip: string } | { opened: string } | { failed: SyncOutcome }> => {
            step("local-ref", { fetched: remoteTip ?? "none" });
            // The fetch held nothing up, so another draft may be open by now: go round for that one.
            const open = await currentBranchOrThrow(dir);
            if (open !== branch) return { opened: open };
            let localTip = await git.resolveRef({ fs, dir, ref: branch });
            // …AND SNAPSHOT AGAIN, because the fetch above is a network round-trip
            // and the author never stopped typing: the desktop editor's autosave
            // fires 500 ms after the last keystroke, so an edit routinely reaches
            // disk between the snapshot and the merge. It is in NO commit, and the
            // merge ends in a checkout — leave it uncommitted and it is what the
            // author just wrote AND the version that disappears. Committing it
            // here makes it ordinary local work: the merge below combines it
            // (markers if an online edit overlaps) instead of overwriting it, and
            // the "did anything change?" reporting below is computed from a tip
            // that already includes it, so a solo author's racing sync still
            // reports plainly up-to-date. Reported as THE snapshot for this sync —
            // it holds strictly more of the author's work than the earlier one.
            // On a pull-merge-only pass this is the ONLY snapshot, taken exactly
            // when it is needed: a merge (which ends in a checkout) is coming.
            if (push || (remoteTip !== null && remoteTip !== localTip)) {
              step("snapshot-after-fetch");
              const lateSnapshot = await snapshotBeforeAction({
                projectDir: options.projectDir,
                dir,
                message: SYNC_LATE_EDIT_MESSAGE,
                authorName: options.authorName,
                authorEmail: options.authorEmail,
                cache,
              });
              if (lateSnapshot) {
                snapshotId = lateSnapshot;
                localTip = await git.resolveRef({ fs, dir, ref: branch });
              }
            }
            logger.info(
              "sync",
              `branch=${branch} local=${short(localTip)} fetched=${short(remoteTip)} snapshot=${snapshotId ? short(snapshotId) : "none"}`,
            );

            // The converge-merge ALWAYS lands: fast-forward when local is behind,
            // no-op when already ahead, and a fixed-policy combine when both sides
            // moved (markers for text, keep-both for binary, edit-beats-delete).
            let tip = localTip;
            if (remoteTip && remoteTip !== localTip) {
              let converge;
              step("author");
              const author = await resolveGitAuthor(dir, options.authorName, options.authorEmail);
              try {
                step("merge", { local: localTip, fetched: remoteTip });
                converge = await convergeMerge({
                  dir,
                  cache,
                  branch,
                  theirs: remoteTip,
                  author,
                  onStep: step,
                  logger,
                  authorName: options.authorName,
                  authorEmail: options.authorEmail,
                });
              } catch (e) {
                // Two unrelated projects must never be silently spliced together.
                // NOTE the message names both causes: a destroyed ref store also
                // lands here (sync's snapshot restarts the branch from nothing, so
                // by this point the repo reads fine — it is simply unrelated now).
                if (isUnrelatedHistories(e)) {
                  logger.warn(stage, "unrelated histories — refusing to combine", errorLogData(e));
                  return { failed: { status: "error", message: MSG_UNRELATED, ...base() } };
                }
                throw e;
              }
              tip = converge.oid;
              // `tip === localTip` is the no-op (`alreadyMerged`) case: we were
              // already ahead of the online tip, so nothing came DOWN.
              if (tip !== localTip) {
                pulled = true;
                // "Did the content change?" — compare the commits' tree ids
                // (cheap, commit objects only). A merge that nets out to the same
                // tree (e.g. both sides made the identical edit) needs no preview
                // reload.
                step("compare-trees");
                const [before, after] = await Promise.all([
                  git.readCommit({ fs, dir, cache, oid: localTip }),
                  git.readCommit({ fs, dir, cache, oid: tip }),
                ]);
                filesChanged = filesChanged || before.commit.tree !== after.commit.tree;
                for (const f of converge.combinedFiles) combinedFiles.add(f);
                keptBothFiles.push(...converge.keptBothFiles);
                if (converge.combinedFiles.length > 0) {
                  logger.info("sync", `combined with markers`, { files: converge.combinedFiles });
                }
              }
            }
            return { tip };
          });
          if ("opened" in merged) {
            logger.info("sync", "another draft was opened meanwhile", { branch: merged.opened });
            branch = merged.opened;
            continue;
          }
          if ("failed" in merged) return merged.failed;
          const { tip } = merged;

          if (tip === remoteTip) {
            logger.info("sync", `up-to-date`, { pulled });
            return {
              status: "up-to-date",
              message: pulled ? MSG_UP_TO_DATE_PULLED : MSG_UP_TO_DATE,
              ...base(),
            };
          }

          // Pull-merge-only pass: local commits the remote lacks stay local —
          // the next push-enabled pass sends them. Everything this pass was
          // asked to do is done (remote work merged in, local work committed
          // and safe), so it reports through the up-to-date arm; the converge
          // report rides along because a pull-only merge CAN combine files, and
          // `pushDeferred` says versions are waiting (the merge made the local
          // tip contain the online one, so reaching here means it has more).
          if (!push) {
            logger.info("sync", `pull-only pass complete — push deferred`, { pulled });
            return {
              status: "up-to-date",
              message: pulled ? MSG_UP_TO_DATE_PULLED : MSG_UP_TO_DATE,
              pushDeferred: true,
              ...convergeExtras(),
              ...base(),
            };
          }

          // No pre-push "is the remote ahead?" history walk here: on a large
          // repository an isDescendent walk over old history loads entire
          // packfiles (gigabytes of RSS). The push rejection below is the
          // authoritative guard — pushRef refuses a non-fast-forward
          // client-side against the fresh ref advertisement, and the server
          // rejects any race after that. The exact version goes, not the draft's
          // name: the author may save or switch drafts while it is on its way.
          step("push", { branch, local: tip, fetched: remoteTip ?? "none" });
          try {
            const sent = await pushRef({ dir, http, transport, cache, ref: tip, remoteRef: `refs/heads/${branch}` });
            logger.info("push", "sent", { ...sent });
          } catch (e) {
            // Someone pushed between our fetch and our push. Re-run the pass:
            // the next fetch brings their commits down and the merge converges
            // them in. Back off briefly first (skip the sleep after the final
            // attempt, since the loop is about to exit). Anything that is NOT a
            // non-fast-forward rejection — a permission decline, a pre-receive
            // hook — is NOT a race and must surface to the failure classifier.
            if (!isPushRejected(e)) throw e;
            logger.info("push", `push rejected (non-fast-forward) — retrying`, errorLogData(e));
            if (attempt < attempts - 1 && backoffMs > 0) await sleep(backoffMs);
            continue;
          }
          logger.info("sync", `synced`, { pulled });
          return {
            status: "synced",
            message: pulled ? MSG_SYNCED_MERGED : MSG_SYNCED,
            mergedRemoteChanges: pulled,
            ...convergeExtras(),
            ...base(),
          };
        }

        logger.error("sync", `exhausted ${attempts} retry attempts (race)`);
        return { status: "error", message: MSG_BUSY, ...convergeExtras(), ...base() };
      } catch (e) {
        logger.warn(stage, `${stage} failed`, errorLogData(e));
        const setupMsg = setupErrorMessage(e);
        if (setupMsg) return { status: "error", message: setupMsg, ...base() };
        // A damaged history must not be reported as a transient failure: "please
        // try again" is false when trying again can never work.
        if ((stage !== "fetch" && isDamagedObjectError(e)) || (await historyUnreadable(dir))) {
          logger.error("sync", "the book's history could not be read");
          return { status: "error", message: MSG_HISTORY_UNREADABLE, ...base() };
        }
        return { ...failureOutcome(e, snapshotId), ...(filesChanged ? { filesChanged: true } : {}) };
      }
    });
  };
  try {
    return finish(await run());
  } catch (e) {
    logger.warn(stage, `${stage} failed`, errorLogData(e));
    return finish(failureOutcome(e));
  }
}

/**
 * Fetch every branch the remote has, so the book's revision list reflects what
 * exists online rather than only what this clone happened to fetch before.
 *
 * `listRevisions` reads refs off disk. That makes a branch pushed from anywhere
 * else — another machine, the web UI, an agent opening a PR — invisible here
 * until someone runs `git fetch` in a terminal, which is precisely the thing
 * this app exists to avoid. So the revision list calls this first.
 *
 * Unlike `fetchRemoteTip` this deliberately does NOT use `singleBranch`: the
 * whole point is the branches we do not have yet. It only ever writes
 * remote-tracking refs (`refs/remotes/<remote>/*`) — no local branch, no
 * working-tree change, no merge — so it is safe to call on a dirty tree.
 * `prune` drops tracking refs for branches deleted online, so the list cannot
 * offer a revision that is gone.
 *
 * Best-effort by contract: offline, unauthenticated, or no remote at all
 * resolves to `{ refreshed: false, reason }` rather than throwing. A stale
 * list beats an error dialog over a control the author did not explicitly ask
 * to sync — but it reports WHY, because a list that silently omits revisions
 * is indistinguishable from a broken one, which is the bug this whole
 * function exists to fix.
 */
/** Longest history walk when counting versions this computer has that the online copy lacks. */
const AHEAD_DEPTH = 1000;

/**
 * Where the open revision stands against the online copy, from refs on disk
 * alone (no network; no ref, version or file is written; it does walk the
 * book's files to see what is not in a version yet, unless `countUnversioned`
 * is false): `synced` when the online copy, as last
 * heard from, has every version here; `unsent` when this computer has versions
 * it lacks (`ahead` of them, capped by the walk depth); `behind` when the last
 * heard-from online tip holds versions this computer has not got. `null` for a
 * book with no history or no online copy of this revision to compare with
 * (never backed up counts as `unsent`: everything here is unsent). On a draft
 * other than the Main draft, `fromMain` counts the versions the online Main
 * draft (as last heard from) has that this draft has not (#524).
 */
export async function localBackupStatus(
  projectDir: string,
  options: { countUnversioned?: boolean } = {},
): Promise<{ state: "synced" | "unsent"; ahead: number; behind: boolean; unversioned?: number; fromMain?: number } | null> {
  const dir = await repoDirFor(projectDir);
  const { current, local, online } = await readRevisionRefs(dir);
  if (!current) return null;
  const here = local.get(current);
  if (!here) return null;
  // Commit reads only, after every pass: the shared read cache keeps the pack
  // loaded between ticks instead of reading it again for each walk.
  const cache = await gitReadCache(dir);
  const fromMain = current === DEFAULT_BRANCH ? 0 : (await mainDraftVersionsMissing(dir, online.get(DEFAULT_BRANCH), here, cache)).length;
  const main = fromMain > 0 ? { fromMain } : {};
  // Work saved to disk but not yet in a version (edited outside the app, or the
  // app stopped before its automatic version) is not backed up either.
  // (`countUnversioned: false` skips the tree walk when only ahead/behind are
  // wanted. The walk never repairs a half-done switch: a status read writes nothing there.)
  const pending =
    options.countUnversioned === false
      ? null
      : await listUnversionedChanges(projectDir, { repair: false }).catch(() => null);
  const unversioned = pending ? pending.files.length + (pending.stale ? 1 : 0) : 0;
  const unsaved = unversioned > 0 ? { unversioned } : {};
  const there = online.get(current);
  if (!there) return { state: "unsent", ahead: 0, behind: false, ...unsaved, ...main };
  if (here === there) return { state: unversioned > 0 ? "unsent" : "synced", ahead: 0, behind: false, ...unsaved, ...main };
  const hereHasThere = await isContained(dir, there, here, cache);
  const thereHasHere = await isContained(dir, here, there, cache);
  const ahead = thereHasHere ? 0 : (await missingCommits(dir, here, there, cache)).length;
  return {
    state: thereHasHere && unversioned === 0 ? "synced" : "unsent",
    ahead,
    behind: !hereHasThere,
    ...unsaved,
    ...main,
  };
}

/** `from`'s versions that `base` has not got, within the last AHEAD_DEPTH; none when either is missing. */
async function missingCommits(dir: string, from: string | null | undefined, base: string, cache: GitCache): Promise<ReadCommitResult[]> {
  if (!from || from === base) return [];
  const known = new Set(
    (await git.log({ fs, dir, ref: base, depth: AHEAD_DEPTH, cache }).catch(() => [])).map((c) => c.oid),
  );
  const theirs = await git.log({ fs, dir, ref: from, depth: AHEAD_DEPTH, cache }).catch(() => []);
  return theirs.filter((c) => !known.has(c.oid));
}

/**
 * The online Main draft's versions this draft has not got, as an author means
 * it (#524). A merge version is left out: it carries no work of its own. And
 * when bringing the Main draft in would change none of this draft's files —
 * this draft was merged into it, say, by a pull request — there is nothing to
 * bring, so none are listed.
 */
export async function mainDraftVersionsMissing(
  dir: string,
  mainTip: string | null | undefined,
  here: string,
  cache: GitCache,
): Promise<ReadCommitResult[]> {
  const theirs = (await missingCommits(dir, mainTip, here, cache)).filter((c) => c.commit.parent.length < 2);
  if (!theirs.length || !(await bringsWork(dir, cache, here, mainTip!))) return [];
  return theirs;
}

/** True when combining `theirs` into `ours` would change a file: one `theirs` changed since they parted that `ours` does not already have. */
async function bringsWork(dir: string, cache: GitCache, ours: string, theirs: string): Promise<boolean> {
  const base = ((await git.findMergeBase({ fs, dir, cache, oids: [ours, theirs] }).catch(() => [])) as string[])[0];
  if (!base) return true; // nothing shared: say so rather than claim there is nothing
  if (base === theirs) return false;
  let brings = false;
  await git.walk({
    fs,
    dir,
    cache,
    trees: [git.TREE({ ref: base }), git.TREE({ ref: theirs }), git.TREE({ ref: ours })],
    map: async (_path: string, [then, there, here]: Array<WalkerEntry | null>) => {
      if (brings) return null;
      const [thenOid, thereOid, hereOid] = await Promise.all([then?.oid(), there?.oid(), here?.oid()]);
      if (thereOid === thenOid || thereOid === hereOid) return null; // unchanged there, or already here
      const types = await Promise.all([then, there, here].map((e) => (e ? e.type() : Promise.resolve(undefined))));
      if (types.includes("tree")) return true; // look inside
      brings = true;
      return null;
    },
  });
  return brings;
}

/** The book's online copy changed hands (sign-in changed, disconnected, new address): drop what was known about it. */
export async function forgetOnlineCheckFor(projectDir: string): Promise<void> {
  try {
    forgetOnlineCheck(await repoDirFor(projectDir));
  } catch {
    // Nothing to forget.
  }
}

/** When this session last checked the book's online copy successfully (ISO), or null. */
export async function lastOnlineCheck(projectDir: string): Promise<string | null> {
  try {
    return isoOrNull(lastOnlineCheckAt(await repoDirFor(projectDir)));
  } catch {
    return null;
  }
}

export type OnlineCheckResult = {
  refreshed: boolean;
  reason?: "no-remote" | "auth" | "not-found" | "offline";
  /** ISO time of the online check this answer rests on (the last good one), or null when there has been none. */
  checkedAt: string | null;
};

const isoOrNull = (ms: number | null): string | null => (ms === null ? null : new Date(ms).toISOString());

/**
 * `maxAgeMs`: when the book was checked online successfully within that many
 * ms, answer from the refs that check wrote (`refreshed: true`, no network).
 * Default 0 = always ask the server. Concurrent calls share one fetch.
 */
export async function refreshRemoteCopies(options: {
  projectDir: string;
  credential?: HostCredential;
  tokenStore?: TokenStore;
  httpClient?: typeof defaultGitHttp;
  maxAgeMs?: number;
}): Promise<OnlineCheckResult> {
  const http = options.httpClient ?? defaultGitHttp;
  let dir = options.projectDir;
  try {
    dir = await repoDirFor(options.projectDir);
    if (onlineCheckIsFresh(dir, options.maxAgeMs ?? 0)) {
      return { refreshed: true, checkedAt: isoOrNull(lastOnlineCheckAt(dir)) };
    }
    return await shareOnlineCheck(dir, () => fetchAllBranches(dir, options, http));
  } catch (e) {
    return onlineCheckFailure(e, isoOrNull(lastOnlineCheckAt(dir)));
  }
}

async function fetchAllBranches(
  dir: string,
  options: { credential?: HostCredential; tokenStore?: TokenStore },
  http: typeof defaultGitHttp,
): Promise<OnlineCheckResult> {
  const generation = onlineCheckGeneration(dir);
  try {
    const transport = await resolveTransport(dir, {
      ...(options.credential ? { credential: options.credential } : {}),
      ...(options.tokenStore ? { tokenStore: options.tokenStore } : {}),
    });
    await git.fetch({
      fs,
      http,
      dir,
      remote: transport.remote,
      singleBranch: false,
      prune: true,
      tags: false,
      ...onAuthFor(transport.credential),
    });
    noteOnlineCheck(dir, generation);
    return { refreshed: true, checkedAt: isoOrNull(lastOnlineCheckAt(dir)) };
  } catch (e) {
    return onlineCheckFailure(e, isoOrNull(lastOnlineCheckAt(dir)));
  }
}

/**
 * Every failure mode of an online check is non-fatal: no remote configured, an
 * SSH remote, no saved credential, a private repo, or simply being offline.
 * The caller lists whatever is on disk either way — but it is told which, so
 * it can say "couldn't check online" instead of quietly showing a short list
 * that looks like the whole truth. "Not found" (404) is its own reason: the
 * address is wrong or gone, which signing in again will not fix.
 */
export function onlineCheckFailure(e: unknown, checkedAt: string | null): OnlineCheckResult {
  const message = (e as { message?: string })?.message ?? "";
  if (message === MSG_NO_REMOTE || message === MSG_SSH_REMOTE) {
    return { refreshed: false, reason: "no-remote", checkedAt };
  }
  const status = (e as { data?: { statusCode?: number } })?.data?.statusCode;
  if (status === 404) return { refreshed: false, reason: "not-found", checkedAt };
  if (status === 401 || status === 403) return { refreshed: false, reason: "auth", checkedAt };
  return { refreshed: false, reason: "offline", checkedAt };
}

/**
 * Has the book's branch moved online since this copy last heard from it?
 * Reads only the server's advertised refs (`listServerRefs`: no objects
 * downloaded, no history walked, nothing written), so it is cheap enough to
 * poll and safe on a dirty tree. The branch's online tip is compared with the
 * remote-tracking ref (the last tip this copy fetched or pushed) and with the
 * local tip: if it matches neither, someone else sent changes the author has
 * not got. A local copy ahead of the remote is not "updates available".
 *
 * Best-effort like refreshRemoteCopies: it never throws; it reports why it
 * could not tell.
 */
export async function checkRemoteUpdates(options: {
  projectDir: string;
  credential?: HostCredential;
  tokenStore?: TokenStore;
  httpClient?: typeof defaultGitHttp;
}): Promise<{ available: boolean; mainDraftMoved?: boolean; reason?: "no-remote" | "auth" | "not-found" | "offline" }> {
  const http = options.httpClient ?? defaultGitHttp;
  try {
    const dir = await repoDirFor(options.projectDir);
    const transport = await resolveTransport(dir, {
      ...(options.credential ? { credential: options.credential } : {}),
      ...(options.tokenStore ? { tokenStore: options.tokenStore } : {}),
    });
    const branch = await currentBranchOrThrow(dir);
    const known = async (ref: string) => {
      try {
        return await git.resolveRef({ fs, dir, ref });
      } catch {
        return null;
      }
    };
    // On another draft: has the online Main draft moved since it was last fetched (#524)?
    const mainTip = branch === DEFAULT_BRANCH ? null : await serverTip(transport, DEFAULT_BRANCH, http).catch(() => null);
    const moved = !!mainTip && mainTip !== (await known(`refs/remotes/${transport.remote}/${DEFAULT_BRANCH}`));
    const main = moved ? { mainDraftMoved: true } : {};
    const remoteTip = await serverTip(transport, branch, http);
    if (!remoteTip) return { available: false, ...main };
    const tracking = await known(`refs/remotes/${transport.remote}/${branch}`);
    const local = await known(branch);
    return { available: remoteTip !== tracking && remoteTip !== local, ...main };
  } catch (e) {
    const message = (e as { message?: string })?.message ?? "";
    if (message === MSG_NO_REMOTE || message === MSG_SSH_REMOTE) {
      return { available: false, reason: "no-remote" };
    }
    const status = (e as { data?: { statusCode?: number } })?.data?.statusCode;
    if (status === 404) return { available: false, reason: "not-found" };
    if (status === 401 || status === 403) return { available: false, reason: "auth" };
    return { available: false, reason: "offline" };
  }
}
