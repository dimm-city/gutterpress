/**
 * What the author picked against the online copy, or while bringing in another
 * draft, kept for the life of the app: closing a sheet half-way loses no choice
 * (review-picks.ts drops those whose file changed since). The page also keeps
 * the online copy's picks across restarts.
 *
 * Plain TypeScript (no runes) so it is unit-tested directly.
 */
import type { Picks } from "./review-picks.ts";

const picked = new Map<string, Picks>();

/** What was picked against the online copy, or (`draft`) while bringing in another draft. */
export const picks = (dir: string, draft = ""): Picks => picked.get(`${dir}\n${draft}`) ?? {};

export const keepPicks = (dir: string, picks: Picks, draft = ""): void => void picked.set(`${dir}\n${draft}`, picks);
