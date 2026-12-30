/**
 * Type/interface declarations for snapshot-first sync
 * (#15). Shared by the orchestrator, transport and
 * convergence modules share ONE definition of each result/option shape.
 * Pure type surface — no runtime code.
 */
import type httpNode from "isomorphic-git/http/node";

import type { HostCredential, TokenStore } from "./token-store.ts";

/**
 * isomorphic-git object cache, scoped to ONE sync operation (one function
 * call) and released with it. Reading any object from a packfile makes
 * isomorphic-git load the ENTIRE pack into the cache (measured ~1.3–3.8 GB RSS
 * on a 2 GB repo), so a cache nothing ever drops pins that memory for the life
 * of the process — the root cause of the 0.5.0 "sync uses 2 GB" report. The
 * only cache shared across calls is the history views' read cache, which is
 * dropped when idle and when the packs change (lib/git-read-cache.ts).
 */
export type GitCache = Record<string, unknown>;

// ── Result types ──────────────────────────────────────────────────────────────

/**
 * What to keep of one thing both sides changed: one side's, both (yours
 * first), or (`text`, a passage of a text file only) the whole passage as the
 * author wrote it.
 */
export type Keep = "mine" | "online" | "both" | { text: string };

/**
 * What the author chose to keep for one file that differs between the two
 * sides being combined. `mine` and `online` are the file's content ids as the
 * author saw them (null where that side has no such file): if either side has
 * changed since, the choice no longer applies and the author is asked again,
 * so an older decision never drops newer work.
 */
export interface FileChoice {
  /** Repo-relative path. */
  path: string;
  mine: string | null;
  online: string | null;
  /**
   * For the file: one side (its take of the passages both changed, else its
   * whole file, or none where it has none), or both as two files. A list
   * settles the passages both changed one by one, in order.
   */
  use: Keep | Keep[];
}

/**
 * Outcome of a sync attempt. Changes that don't touch each other always
 * combine. The same passage or picture changed in both places is the author's
 * to decide: `needs-choice`, with nothing combined and nothing sent, and
 * `files` naming them. The author's own work is saved as a version either way.
 */
export type SyncOutcome =
  | {
      status: "synced";
      message: string;
      /** Snapshot taken of unsaved work before syncing, if any. */
      snapshotId?: string;
      /** True when online changes were merged into the local copy. */
      mergedRemoteChanges: boolean;
      /** True when pulling online changes changed the local working tree. */
      filesChanged?: boolean;
    }
  | {
      status: "up-to-date";
      message: string;
      snapshotId?: string;
      filesChanged?: boolean;
      /** A pull-merge-only pass that held the push: this computer has versions
       *  the online copy lacks. Never set when the tips already matched. */
      pushDeferred?: true;
    }
  | { status: "needs-choice"; message: string; files: string[]; snapshotId?: string; filesChanged?: boolean }
  | { status: "auth"; message: string; snapshotId?: string; filesChanged?: boolean }
  // The online copy's address answered "not found" (404), which is not a sign-in failure.
  | { status: "not-found"; message: string; host?: "github"; snapshotId?: string; filesChanged?: boolean }
  | { status: "offline"; message: string; snapshotId?: string; filesChanged?: boolean }
  | { status: "error"; message: string; snapshotId?: string; filesChanged?: boolean };

// ── Options ──────────────────────────────────────────────────────────────────

export interface SyncProjectOptions {
  projectDir: string;
  /** Explicit credential; wins over the token store. */
  credential?: HostCredential;
  /** Host-keyed store used to resolve the credential for the remote's host. */
  tokenStore?: TokenStore;
  /** Snapshot message for unsaved work (defaults to a friendly one). */
  message?: string;
  authorName?: string;
  authorEmail?: string;
  /**
   * When `false`, run a pull-merge-only pass: fetch + converge-merge exactly
   * as always (remote work still arrives promptly), but hold the network push
   * — and mint no snapshot unless the remote moved and the merge needs one
   * (D5), so a quiet pass creates no commit at all. Local work stays safely
   * committed/on disk for the next push-enabled pass to send. Default `true`:
   * the full snapshot-first → fetch → merge → push pass. Owner decision
   * 2026-08-23 (push cadence): the desktop's 2-minute tick pulls every time
   * and enables the push only every ~15 minutes and on app exit.
   */
  push?: boolean;
  /** What the author chose for files changed in both places, or decided not to take. */
  choices?: FileChoice[];
  /** Injectable git HTTP transport for tests. */
  httpClient?: typeof httpNode;
  /**
   * Bounded retry policy for {@link syncProject}'s fetch→merge→push race
   * loop. The loop is ALWAYS bounded (never infinite) and the snapshot-first
   * guarantee holds on every path. Defaults to {@link DEFAULT_SYNC_RETRY}. `sleep` is
   * injectable so tests can drive backoff deterministically.
   */
  retry?: SyncRetryOptions;
  /**
   * Optional path to a log file for debugging sync/recovery operations.
   * When set, each stage and terminal outcome is appended with a run ID,
   * runtime version, timing, and sanitized error details. Never logs credentials.
   */
  logFile?: string;
}

/** Bounded retry policy for the sync race loop (BUG 6). */
export interface SyncRetryOptions {
  /** Max pull→push passes before giving up. Finite integer clamped to 1–10; non-finite values use default 3. */
  attempts?: number;
  /** Delay between passes, in ms. Clamped to 0–30,000; non-finite values use default 150. */
  backoffMs?: number;
  /** Injectable delay (tests only); defaults to a real timer. */
  sleep?: (ms: number) => Promise<void>;
}


/** Resolved project remote + credential used by every transport call. */
export interface RemoteTransport {
  remote: string;
  /** Sanitized HTTPS URL (no embedded credentials). */
  url: string;
  host: string;
  credential?: HostCredential;
}
