/**
 * What the author picks on a list of changed files (Book setup → Online, and
 * Drafts → Bring in): which side of a file, or of each passage both sides
 * changed, to keep. Nothing here touches the book: the picks become the
 * `FileChoice`s of the sync or the bring-in that applies them.
 *
 * Pure, so the rules are unit-tested. ReviewFiles draws them.
 */
import type { FileChoice, Keep, ReviewFile } from "#lib/platform/contract.ts";

/** One file's answers: for the file, or one per passage both sides changed (null: not picked yet). */
interface Pick {
  /** The contents they are about: a file that changed since is asked about again. */
  seen: string;
  keep: (Keep | null)[];
}
export type Picks = Record<string, Pick>;

const seen = (f: ReviewFile): string => `${f.ids.mine} ${f.ids.theirs}`;

/** The files in the order the author meets them: changed on both sides (what needs a choice first), here only, there only. */
export function reviewGroups(files: ReviewFile[]): { both: ReviewFile[]; mine: ReviewFile[]; theirs: ReviewFile[] } {
  const byName = [...files].sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
  const both = byName.filter((f) => f.mine && f.theirs);
  return {
    both: [...both.filter((f) => f.clash !== undefined), ...both.filter((f) => f.clash === undefined)],
    mine: byName.filter((f) => !f.theirs),
    theirs: byName.filter((f) => !f.mine),
  };
}

/** What can be kept of a file: of an edit and a deletion there is no "both". */
export function keepOptions(f: ReviewFile): Keep[] {
  return f.mine?.kind === "removed" || f.theirs?.kind === "removed" ? ["mine", "online"] : ["mine", "online", "both"];
}

/** A file's answers now: the author's, or what happens by itself (null where only they can say). */
export function kept(f: ReviewFile, picks: Picks): (Keep | null)[] {
  const picked = picks[f.path];
  if (picked?.seen === seen(f)) return picked.keep;
  if (f.clash !== undefined) return Array<null>(f.clash || 1).fill(null);
  // An edit survives a deletion.
  if (f.mine?.kind === "removed") return ["online"];
  if (f.theirs?.kind === "removed" && f.mine) return ["mine"];
  // Here only, or there only, or changes that fit together: everything lands.
  return ["both"];
}

/** The one answer for the whole file, or null when passages differ or wait. */
export function keptWhole(f: ReviewFile, picks: Picks): Keep | null {
  const all = kept(f, picks);
  return all.every((k) => k === all[0]) ? all[0]! : null;
}

/** The picks with `keep` for the whole file, or for one passage of it. */
export function pick(picks: Picks, f: ReviewFile, keep: Keep, passage?: number): Picks {
  const next = kept(f, picks).map((k, i) => (passage === undefined || i === passage ? keep : k));
  return { ...picks, [f.path]: { seen: seen(f), keep: next } };
}

/** How many files wait for the author's choice. */
export function undecided(files: ReviewFile[], picks: Picks): number {
  return files.filter((f) => kept(f, picks).includes(null)).length;
}

/** What the author picked, for the sync or the bring-in; a file that takes care of itself isn't named. */
export function choicesFrom(files: ReviewFile[], picks: Picks): FileChoice[] {
  return files.flatMap((f) => {
    const keep = kept(f, picks);
    if (!f.theirs || keep.includes(null) || (f.clash === undefined && keep[0] === "both")) return [];
    return [{ path: f.path, mine: f.ids.mine, online: f.ids.theirs, use: f.clash ? (keep as Keep[]) : keep[0]! }];
  });
}
