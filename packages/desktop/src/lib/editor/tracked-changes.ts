/**
 * Tracked changes, the way a word processor shows them: one text to read,
 * with what went struck through and what is new marked. A long stretch that
 * did not change is left out. For a writer looking at what a change does
 * to a chapter (ReviewOne). Line-by-line comparison stays in version-diff.ts.
 */
import { presentableDiff } from "@codemirror/merge";

export interface TrackedRun {
  /** "gap": unchanged paragraphs that are left out. */
  kind: "same" | "gone" | "new" | "gap";
  text: string;
}

/** Unchanged text longer than this between two changes is left out. */
const LONG = 600;

export function trackedChanges(before: string, after: string): TrackedRun[] {
  const runs: TrackedRun[] = [];
  const add = (kind: TrackedRun["kind"], text: string): void => void (text && runs.push({ kind, text }));
  let from = 0;
  for (const c of presentableDiff(before, after, { scanLimit: 500 })) {
    near(after.slice(from, c.fromB), from === 0, false);
    add("gone", before.slice(c.fromA, c.toA));
    add("new", after.slice(c.fromB, c.toB));
    from = c.toB;
  }
  near(after.slice(from), from === 0, true);
  return runs;

  /** Unchanged text: the rest of the paragraph a change ends in, and the start of the one the next change is in. */
  function near(text: string, first: boolean, last: boolean): void {
    const end = first ? 0 : text.indexOf("\n");
    const start = last ? text.length : text.lastIndexOf("\n") + 1;
    if (end < 0 || start - end <= LONG) return add("same", last ? text.trimEnd() : text);
    add("same", text.slice(0, end));
    add("gap", text.slice(end, start));
    add("same", text.slice(start));
  }
}
