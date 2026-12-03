/**
 * What the Online tab last read for each book (the first page of versions and
 * this computer beside the online copy, by file), kept for the life of the
 * app. Reopening the tab paints this at once and swaps in fresh data when the
 * quiet background read lands, so the cards never blank out and reload.
 *
 * Plain TypeScript (no runes) so it is unit-tested directly.
 */
import type { OnlineComparison, VersionEntry } from "#lib/platform/contract.ts";

export interface OnlineViewSnapshot {
  /** The first page of Version history (shared with the Version history screen). */
  page: { entries: VersionEntry[]; hasMore: boolean } | null;
  /** This computer beside the online copy; null = not known yet. */
  compared: OnlineComparison | null;
}

const snapshots = new Map<string, OnlineViewSnapshot>();

export const peek = (dir: string): OnlineViewSnapshot | undefined => snapshots.get(dir);

/** Merge new fields into a book's snapshot. */
export function update(dir: string, patch: Partial<OnlineViewSnapshot>): OnlineViewSnapshot {
  const next: OnlineViewSnapshot = { page: null, compared: null, ...snapshots.get(dir), ...patch };
  snapshots.set(dir, next);
  return next;
}

export const clear = (dir?: string): void => (dir ? void snapshots.delete(dir) : snapshots.clear());
