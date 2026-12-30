/**
 * two-versions.ts — finds the passages a sync left with TWO versions in the
 * open file, and builds the one edit that keeps the author's choice.
 *
 * When a sync finds a passage edited both here and online, the converge
 * merge (lib `remote-auth/converge-merge.ts`) keeps both versions in the
 * file inside standard conflict markers:
 *
 *     <<<<<<< your version
 *     …the passage as edited on this computer…
 *     =======
 *     …the passage as edited online…
 *     >>>>>>> online version
 *
 * The lib's `source.sync.merge-markers` check reports each block from the
 * file on disk, one Problems entry per block. This module reads the EDITOR
 * BUFFER instead: that is the text the author is looking at and the text a
 * choice rewrites, and the panel needs the two texts, not just a line, to
 * show them side by side. The renderer may not value-import the lib
 * (CLAUDE.md §8), so the two sentinel lines are spelled here as well;
 * `tests/editor/two-versions.test.ts` pins them to the merge's REAL output so
 * the two cannot drift apart.
 *
 * Matching is as EXACT as the check's: only the two fixed labels open and
 * close a block. A bare `=======` is setext-heading markdown and means
 * nothing on its own. The text is the editor's, which breaks lines with
 * "\n" whatever the file on disk uses (the page normalizes before calling).
 *
 * Pure: strings in, offsets out. A choice is ONE range replacement, so the
 * editor applies it as a single undoable transaction — undo puts both
 * versions and the markers back.
 */

/** The exact sentinel lines converge-merge writes. Byte-match — never loosen. */
const OPEN_SENTINEL = "<<<<<<< your version";
const MID_SENTINEL = "=======";
const CLOSE_SENTINEL = ">>>>>>> online version";

export type TwoVersionsChoice = "yours" | "online" | "both";

export interface TwoVersionsBlock {
  /** 1-based line of the `<<<<<<< your version` line — the line Problems reports. */
  line: number;
  /** Offset where the opening sentinel line starts. */
  from: number;
  /** Offset just past the closing sentinel line (its line break included). */
  to: number;
  /** The passage as edited on this computer, line breaks included. */
  yours: string;
  /** The passage as edited online, line breaks included. */
  online: string;
}

export interface RangeEdit {
  from: number;
  to: number;
  insert: string;
}

/**
 * Every well-formed block in `text`, in document order. A half-deleted
 * family (an opener with no closer, a closer with no opener, or no `=======`
 * between them) is not a block: nothing is offered for it, and the check's
 * own "leftover marker" finding still points the author at it.
 */
export function findTwoVersions(text: string): TwoVersionsBlock[] {
  // Cheap probe: the panel re-reads the buffer on every keystroke, and a
  // healthy file never contains the opener.
  if (!text.includes(OPEN_SENTINEL)) return [];
  const blocks: TwoVersionsBlock[] = [];
  let open: { line: number; from: number; yoursFrom: number } | null = null;
  let mid: { yoursTo: number; onlineFrom: number } | null = null;
  let line = 0;
  let pos = 0;
  while (pos < text.length) {
    line++;
    const nl = text.indexOf("\n", pos);
    const next = nl === -1 ? text.length : nl + 1;
    const body = text.slice(pos, nl === -1 ? text.length : nl);
    if (body === OPEN_SENTINEL) {
      open = { line, from: pos, yoursFrom: next };
      mid = null;
    } else if (open && !mid && body === MID_SENTINEL) {
      mid = { yoursTo: pos, onlineFrom: next };
    } else if (open && body === CLOSE_SENTINEL) {
      if (mid) {
        blocks.push({
          line: open.line,
          from: open.from,
          to: next,
          yours: text.slice(open.yoursFrom, mid.yoursTo),
          online: text.slice(mid.onlineFrom, pos),
        });
      }
      open = null;
      mid = null;
    }
    pos = next;
  }
  return blocks;
}

/**
 * The edit that replaces one block with the chosen text and no markers.
 * "Both" puts the two texts one after the other with a blank line between,
 * so two versions of a paragraph stay two paragraphs rather than running
 * together into one; a side that is empty adds nothing.
 */
export function resolveTwoVersions(block: TwoVersionsBlock, choice: TwoVersionsChoice): RangeEdit {
  let insert: string;
  if (choice === "yours") insert = block.yours;
  else if (choice === "online") insert = block.online;
  else if (!block.yours.trim() || !block.online.trim()) insert = block.yours + block.online;
  else {
    const gap = block.yours.endsWith("\n\n") || block.online.startsWith("\n") ? "" : "\n";
    insert = block.yours + gap + block.online;
  }
  return { from: block.from, to: block.to, insert };
}

/** Shorter than this, the sentences that differ get the one before them too: "He left." alone has no place. */
const TOO_SHORT = 40;

/** Where sentences and lines end: past the stop (and any closing quote or mark), before the space after it. */
const SENTENCE_END = /(?:[.!?…]["'”’)\]*_]*|[^\n](?=\n))(?=\s)/g;

/** A stretch of a text, as [from, to) offsets. */
export type Span = [number, number];

/**
 * Where the two texts differ, as whole sentences: each side's span, without
 * the space around it. What lies before and after the spans is the same on
 * both sides, so a side's text with its span replaced is that whole passage
 * with one sentence rewritten.
 */
export function differingSpans(yours: string, online: string): { yours: Span; online: Span } {
  const shorter = Math.min(yours.length, online.length);
  let start = 0;
  while (start < shorter && yours[start] === online[start]) start++;
  let end = 0;
  while (end < shorter - start && yours.at(-1 - end) === online.at(-1 - end)) end++;
  const ends = [...yours.matchAll(SENTENCE_END)].map((m) => m.index + m[0].length);
  const before = ends.filter((e) => e < start);
  const to = yours.length - (ends.find((e) => e >= yours.length - end) ?? yours.length);
  const span = (s: string, from: number): Span => {
    let [a, b] = [from, s.length - to];
    while (a < b && /\s/.test(s[a]!)) a++;
    while (b > a && /\s/.test(s[b - 1]!)) b--;
    return [a, b];
  };
  const cut = (from: number) => ({ yours: span(yours, from), online: span(online, from) });
  const spans = cut(before.at(-1) ?? 0);
  const longest = Math.max(spans.yours[1] - spans.yours[0], spans.online[1] - spans.online[0]);
  return longest < TOO_SHORT ? cut(before.at(-2) ?? 0) : spans;
}

/** The two texts cut to the sentences that differ. */
export function differingSentences(yours: string, online: string): [string, string] {
  const { yours: a, online: b } = differingSpans(yours, online);
  return [yours.slice(...a), online.slice(...b)];
}

/** The sentence just before a span of a text and the one just after it ("" where there is none). */
export function sentencesAround(text: string, [from, to]: Span): { before: string; after: string } {
  const head = text.slice(0, from).trimEnd();
  const stops = [...head.matchAll(SENTENCE_END)].map((m) => m.index + m[0].length);
  const tail = text.slice(to);
  const lead = tail.length - tail.trimStart().length;
  const stop = [...tail.matchAll(SENTENCE_END)].map((m) => m.index + m[0].length).find((e) => e > lead);
  return { before: head.slice(stops.at(-1) ?? 0).trim(), after: tail.slice(0, stop ?? tail.length).trim() };
}

/** A paragraph the reader doesn't read as prose: a heading, a picture, a rule, markup. */
const NOT_PROSE = /^\s*(?:#{1,6}\s|!\[|<|---|\*\*\*|```|:::|\|)/;

/**
 * The sentence a reader meets just before block `i` and the one just after
 * it, outside every block: from the nearest paragraph of prose on each side
 * ("" where there is none). Headings, pictures and other markup are skipped,
 * and text never crosses into a neighbouring block. Where all that stands
 * between two neighbours is one short paragraph (two sentences or fewer), it
 * comes whole, so it reads as one paragraph and not as two cut ends.
 */
export function proseAround(text: string, blocks: TwoVersionsBlock[], i: number): { before: string; after: string } {
  const block = blocks[i];
  if (!block) return { before: "", after: "" };
  const prose = (s: string): string[] => s.split(/\n[ \t]*\n/).map((p) => p.trim()).filter((p) => p && !NOT_PROSE.test(p));
  const whole = (ps: string[]): string | null => (ps.length === 1 && [...ps[0]!.matchAll(SENTENCE_END)].length < 2 ? ps[0]! : null);
  const above = prose(text.slice(blocks[i - 1]?.to ?? 0, block.from));
  const below = prose(text.slice(block.to, blocks[i + 1]?.from ?? text.length));
  const [last, next] = [above.at(-1) ?? "", below[0] ?? ""];
  return {
    before: whole(above) ?? sentencesAround(last, [last.length, last.length]).before,
    after: whole(below) ?? sentencesAround(next, [0, 0]).after,
  };
}

/** One run of a side's text in the compare view, marked where it differs from the other side. */
export interface TextRun {
  text: string;
  changed: boolean;
}

/** Past this many words a side, the compare shows no word marks (the table would be too big). */
const WORD_DIFF_LIMIT = 400;

/**
 * The two texts as runs, with the words only one side has marked. A
 * near-identical pair — one word reworded in a long paragraph — is the
 * common case, and without this the author cannot see what differs.
 * Whitespace is marked only between two marked words, so a changed phrase is
 * one mark. Both sides come back unmarked when either is
 * too long to compare, so the view degrades to plain text, never hangs.
 */
export function markDifferences(yours: string, online: string): { yours: TextRun[]; online: TextRun[] } {
  const split = (s: string): string[] => s.split(/(\s+)/).filter((t) => t.length > 0);
  const a = split(yours);
  const b = split(online);
  const words = (tokens: string[]): number[] => tokens.map((t, i) => i).filter((i) => !/^\s+$/.test(tokens[i]!));
  const ai = words(a);
  const bi = words(b);
  const plain = { yours: [{ text: yours, changed: false }], online: [{ text: online, changed: false }] };
  if (ai.length > WORD_DIFF_LIMIT || bi.length > WORD_DIFF_LIMIT) return plain;
  // Longest common subsequence over the words (whitespace tokens ride along).
  const n = ai.length;
  const m = bi.length;
  const table = new Uint16Array((n + 1) * (m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * (m + 1) + j] =
        a[ai[i]!] === b[bi[j]!]
          ? table[(i + 1) * (m + 1) + j + 1]! + 1
          : Math.max(table[(i + 1) * (m + 1) + j]!, table[i * (m + 1) + j + 1]!);
    }
  }
  const keepA = new Set<number>();
  const keepB = new Set<number>();
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[ai[i]!] === b[bi[j]!]) {
      keepA.add(ai[i]!);
      keepB.add(bi[j]!);
      i++;
      j++;
    } else if (table[(i + 1) * (m + 1) + j]! >= table[i * (m + 1) + j + 1]!) i++;
    else j++;
  }
  // Two texts that share little are simply different texts: marking most
  // of every word says nothing, so the view shows them plain.
  if (keepA.size < ai.length * 0.4 || keepB.size < bi.length * 0.4) return plain;
  const runs = (tokens: string[], keep: Set<number>): TextRun[] => {
    const out: TextRun[] = [];
    const word = (i: number): boolean => !!tokens[i] && !/^\s+$/.test(tokens[i]!);
    tokens.forEach((t, i) => {
      // A space between two changed words belongs to them: one mark per stretch, not one per word.
      const changed = word(i) ? !keep.has(i) : !t.includes("\n") && word(i - 1) && !keep.has(i - 1) && word(i + 1) && !keep.has(i + 1);
      const last = out[out.length - 1];
      if (last && last.changed === changed) last.text += t;
      else out.push({ text: t, changed });
    });
    return out;
  };
  return { yours: runs(a, keepA), online: runs(b, keepB) };
}

/** True when the two texts differ only in spacing or line breaks. */
export function differOnlyInSpacing(yours: string, online: string): boolean {
  const squash = (s: string): string => s.replace(/\s+/g, " ").trim();
  return yours !== online && squash(yours) === squash(online);
}

/** One block of a chapter as a reader sees it: a heading (level 1–6, its "#" gone), a paragraph (0), or left-out text. */
export interface ProseBlock<R> {
  heading: number;
  gap: boolean;
  runs: R[];
}

/**
 * Marked runs of markdown (tracked-changes.ts) cut into the blocks a reader
 * sees: a blank line ends a paragraph, and a heading's "#" marks are taken
 * off, so a chapter reads as prose and never as markup. A "gap" run (text
 * left out) is a block of its own and is not cut.
 */
export function proseBlocks<R extends { kind: string; text: string }>(runs: R[]): ProseBlock<R>[] {
  const blocks: ProseBlock<R>[] = [];
  let open: ProseBlock<R> = { heading: 0, gap: false, runs: [] };
  const close = (): void => {
    const b = open;
    open = { heading: 0, gap: false, runs: [] };
    if (b.gap) return void blocks.push(b);
    const first = b.runs[0];
    const hashes = first && /^\s*(#{1,6})[ \t]+/.exec(first.text);
    if (hashes) {
      b.heading = hashes[1]!.length;
      b.runs[0] = { ...first, text: first.text.slice(hashes[0].length) };
      // A heading is one line: what follows it on the next line is a paragraph.
      const at = b.runs.findIndex((r) => r.text.includes("\n"));
      if (at > -1) {
        const r = b.runs[at]!;
        const nl = r.text.indexOf("\n");
        const rest = [{ ...r, text: r.text.slice(nl + 1) }, ...b.runs.slice(at + 1)];
        b.runs = [...b.runs.slice(0, at), { ...r, text: r.text.slice(0, nl) }];
        add(b);
        return add({ heading: 0, gap: false, runs: rest });
      }
    }
    add(b);
  };
  const add = (b: ProseBlock<R>): void => {
    const runs = b.runs.filter((r) => r.text.length > 0);
    if (!runs.some((r) => r.text.trim())) return;
    runs[0] = { ...runs[0]!, text: runs[0]!.text.trimStart() };
    runs[runs.length - 1] = { ...runs.at(-1)!, text: runs.at(-1)!.text.trimEnd() };
    blocks.push({ ...b, runs: runs.filter((r) => r.text.length > 0) });
  };
  // A blank line can fall across two runs ("One.\n" kept, "\n# Two" new), so breaks are found in the text they make together.
  const text = runs.map((r) => (r.kind === "gap" ? "\n\n" : r.text)).join("");
  const breaks = [...text.matchAll(/\n[ \t]*\n\s*/g)].map((m) => [m.index, m.index + m[0].length] as const);
  let at = 0;
  for (const run of runs) {
    const from = at;
    at += run.kind === "gap" ? 2 : run.text.length;
    if (run.kind === "gap") {
      close();
      open = { heading: 0, gap: true, runs: [run] };
      close();
      continue;
    }
    let cut = from;
    for (const [s, e] of breaks) {
      if (e <= from || s >= at) continue;
      if (s > cut) open.runs.push({ ...run, text: text.slice(cut, s) });
      if (s >= from) close();
      cut = Math.min(e, at);
    }
    if (cut < at) open.runs.push({ ...run, text: text.slice(cut, at) });
  }
  close();
  return blocks;
}
