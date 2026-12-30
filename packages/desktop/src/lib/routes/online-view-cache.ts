/**
 * What the Online tab last read for each book (this computer beside the online
 * copy, by file), kept for the life of the app. Reopening the tab paints this at
 * once and swaps in fresh data when the quiet background read lands, so the
 * table never blanks out and reloads. What the author picked is kept too, so
 * leaving the tab half-way loses no choice (review-picks.ts drops those whose
 * file changed since).
 *
 * Plain TypeScript (no runes) so it is unit-tested directly.
 */
import type { OnlineReview } from "#lib/platform/contract.ts";
import type { Picks } from "./review-picks.ts";

const snapshots = new Map<string, OnlineReview>();

export const peek = (dir: string): OnlineReview | undefined => snapshots.get(dir);

export const update = (dir: string, review: OnlineReview): void => void snapshots.set(dir, review);

export const clear = (dir?: string): void => (dir ? void snapshots.delete(dir) : snapshots.clear());

const picked = new Map<string, Picks>();

/** What was picked against the online copy, or (`draft`) while bringing in another draft. */
export const picks = (dir: string, draft = ""): Picks => picked.get(`${dir}\n${draft}`) ?? {};

export const keepPicks = (dir: string, picks: Picks, draft = ""): void => void picked.set(`${dir}\n${draft}`, picks);
