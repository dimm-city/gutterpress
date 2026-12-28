/**
 * What the Online tab last read for each book (this computer beside the online
 * copy, by file), kept for the life of the app. Reopening the tab paints this at
 * once and swaps in fresh data when the quiet background read lands, so the
 * table never blanks out and reloads.
 *
 * Plain TypeScript (no runes) so it is unit-tested directly.
 */
import type { OnlineComparison } from "#lib/platform/contract.ts";

const snapshots = new Map<string, OnlineComparison>();

export const peek = (dir: string): OnlineComparison | undefined => snapshots.get(dir);

export const update = (dir: string, compared: OnlineComparison): void => void snapshots.set(dir, compared);

export const clear = (dir?: string): void => (dir ? void snapshots.delete(dir) : snapshots.clear());
