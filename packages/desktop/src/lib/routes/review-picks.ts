/**
 * What the author picks on a list of changed files (the Choose and By hand
 * sheets, and Drafts → Bring in): which side of a file, or of each passage
 * both sides changed, to keep. Nothing here touches the book: the picks become
 * the `FileChoice`s of the sync or the bring-in that applies them.
 *
 * Picks are plain data, so the page keeps them per book across restarts; each
 * remembers the two contents it was about (`seen`), so a pick about a file
 * that changed since is dropped and asked again.
 *
 * Pure, so the rules are unit-tested. ChooseSheet and ReviewFiles draw them.
 */
import type { FileChoice, Keep, ReviewFile } from "#lib/platform/contract.ts";

/** One side, or both. */
export type Side = Exclude<Keep, { text: string }>;
/** A passage as the author wrote it, starting from one side's (the side stays chosen on screen). */
export interface Written {
  text: string;
  from: "mine" | "online";
}
/** One answer. */
export type Answer = Side | Written;

/** One file's answers: for the file, or one per passage both sides changed (null: not picked yet). */
interface Pick {
  /** The contents they are about: a file that changed since is asked about again. */
  seen: string;
  keep: (Answer | null)[];
}
export type Picks = Record<string, Pick>;

const seen = (f: ReviewFile): string => `${f.ids.mine} ${f.ids.theirs}`;

/** The files as the author meets them: what needs a choice, changed on both sides without one, here only, there only. */
export function reviewGroups(files: ReviewFile[]): { clash: ReviewFile[]; both: ReviewFile[]; mine: ReviewFile[]; theirs: ReviewFile[] } {
  const byName = [...files].sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
  const both = byName.filter((f) => f.mine && f.theirs);
  return {
    clash: both.filter((f) => f.clash !== undefined),
    both: both.filter((f) => f.clash === undefined),
    mine: byName.filter((f) => !f.theirs),
    theirs: byName.filter((f) => !f.mine),
  };
}

/** What can be kept of a file: of an edit and a deletion there is no "both". */
export function keepOptions(f: ReviewFile): Side[] {
  return f.mine?.kind === "removed" || f.theirs?.kind === "removed" ? ["mine", "online"] : ["mine", "online", "both"];
}

/** A file's answers now: the author's, or what happens by itself (null where only they can say). */
export function kept(f: ReviewFile, picks: Picks): (Answer | null)[] {
  const picked = picks[f.path];
  if (picked?.seen === seen(f)) return picked.keep;
  if (f.clash !== undefined) return Array<null>(f.clash || 1).fill(null);
  // An edit survives a deletion.
  if (f.mine?.kind === "removed") return ["online"];
  if (f.theirs?.kind === "removed" && f.mine) return ["mine"];
  // Here only, or there only, or changes that fit together: everything lands.
  return ["both"];
}

/** The one side kept of the whole file, or null when passages differ, wait, or were written. */
export function keptWhole(f: ReviewFile, picks: Picks): Side | null {
  const all = kept(f, picks);
  return typeof all[0] === "string" && all.every((k) => k === all[0]) ? all[0] : null;
}

/** The picks with `keep` for the whole file, or for one passage of it. */
export function pick(picks: Picks, f: ReviewFile, keep: Answer, passage?: number): Picks {
  const next = kept(f, picks).map((k, i) => (passage === undefined || i === passage ? keep : k));
  return { ...picks, [f.path]: { seen: seen(f), keep: next } };
}

/** One answer for every place without one; with none left, for all of them. */
export function pickAll(picks: Picks, files: ReviewFile[], keep: Side): Picks {
  const asked = files.filter((f) => f.clash !== undefined);
  const all = asked.every((f) => !kept(f, picks).includes(null));
  return Object.assign({ ...picks }, ...asked.map((f) => ({ [f.path]: { seen: seen(f), keep: kept(f, picks).map((k) => (all ? keep : (k ?? keep))) } })));
}

/** What both sides changed, as the author would say it: "the same sentence", "the same 3 pictures", "the same 4 places". */
export function sameWhat(files: ReviewFile[]): string {
  const asked = files.filter((f) => f.clash !== undefined);
  const n = asked.reduce((sum, f) => sum + (f.clash || 1), 0);
  const [one, many] = asked.every((f) => f.clash) ? ["sentence", "sentences"] : asked.every((f) => f.clash === 0) ? ["picture", "pictures"] : ["place", "places"];
  return n === 1 ? `the same ${one}` : `the same ${n} ${many}`;
}

/** A name as the author says it to themselves: the first name ("Grace" for "Grace Ito"). */
export const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? name;

/** The first names of who changed these files on the other side, once each. */
export function otherNames(files: ReviewFile[]): string[] {
  return [...new Set(files.map((f) => f.theirs?.author).filter((a): a is string => !!a?.trim()).map(firstName))];
}

/** Who changed the same words, as one name: "Grace", "others", or null when no one is known. */
export function whoElse(files: ReviewFile[]): string | null {
  const names = otherNames(files.filter((f) => f.clash !== undefined));
  return names.length === 1 ? names[0]! : names.length ? "others" : null;
}

/** Who changed the same as the author, as the author would say it: "You and Grace changed the same 3 sentences". */
export function changedTheSame(files: ReviewFile[]): string {
  return `You and ${whoElse(files) ?? "someone online"} changed ${sameWhat(files)}`;
}

/** How many places (sentences and pictures) wait for the author's choice. */
export function left(files: ReviewFile[], picks: Picks): number {
  return files.flatMap((f) => kept(f, picks)).filter((k) => k === null).length;
}

/** What the author picked, for the sync or the bring-in; a file that takes care of itself isn't named. */
export function choicesFrom(files: ReviewFile[], picks: Picks): FileChoice[] {
  return files.flatMap((f) => {
    const keep = kept(f, picks);
    if (!f.theirs || keep.includes(null) || (f.clash === undefined && keep[0] === "both")) return [];
    const use = (keep as Answer[]).map((k): Keep => (typeof k === "string" ? k : { text: k.text }));
    return [{ path: f.path, mine: f.ids.mine, online: f.ids.theirs, use: f.clash ? use : use[0]! }];
  });
}
