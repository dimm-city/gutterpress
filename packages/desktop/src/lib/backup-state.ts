/**
 * The book's online copy as the author reads it: its address in plain words,
 * and what is known about the last time the book was sent.
 */
import type { SyncStatus } from "./platform/contract";

/** The online copy as people say it: `github.com/ada/harbor-lights` (no scheme, no `.git`). */
export function onlineCopyName(remoteUrl: string): string {
  return remoteUrl
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
    .replace(/^[^@/]*@/, "")
    .replace(/(\.git)?\/?$/, "");
}

/** What is known about the book's last backing up: the host's last status, or a backup run from Online copy. */
export type LastBackup = Pick<SyncStatus, "lastSyncAt" | "message"> & {
  /** The host's ambient state, plus `not-found` (the online copy's address leads nowhere). */
  state: SyncStatus["state"] | "not-found";
  /** Versions on this computer the online copy lacks, when the host counted. */
  ahead?: number;
  /** The online copy has changes this computer lacks, when the host checked. */
  behind?: boolean;
  /** Files changed in the same place here and online, waiting for the author's choice. */
  decide?: number;
  /** From this computer's own records only; the network has not confirmed it yet. */
  local?: boolean;
  /** The host's machine-readable cause for an error (`not-found`). */
  reason?: string;
  /** `github` when the online copy is on GitHub. */
  host?: string;
};
