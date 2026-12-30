import { describe, expect, test } from "bun:test";
import { choicesFrom, firstUnanswered, keepOptions, kept, keptWhole, nextQuestion, pick, questions, reviewGroups, showing, undecided, type Opened, type Picks } from "../../src/lib/routes/review-picks";
import type { ReviewFile } from "../../src/lib/platform/contract";

const change = (kind = "changed") => ({ kind, paragraphs: 1 });
const file = (path: string, extra: Record<string, unknown> = {}): ReviewFile =>
  ({ path, text: true, mine: change(), theirs: change(), ids: { mine: `${path}-m`, theirs: `${path}-t` }, ...extra }) as unknown as ReviewFile;

/** Two passages both sides changed. */
const clash = file("two.md", { clash: 2 });
/** A picture both sides replaced. */
const picture = file("art/map.png", { clash: 0, text: false });
/** Both changed it, and the changes fit together. */
const fits = file("fits.md");
const outgoing = file("mine.md", { theirs: undefined });
const incoming = file("theirs.md", { mine: undefined });
const all = [incoming, outgoing, fits, picture, clash];
const paths = (files: ReviewFile[]) => files.map((f) => f.path);

describe("review picks", () => {
  test("files are met in order: what needs a choice, what fits together, then each side's own", () => {
    const g = reviewGroups(all);
    expect([paths(g.both), paths(g.mine), paths(g.theirs)]).toEqual([["art/map.png", "two.md", "fits.md"], ["mine.md"], ["theirs.md"]]);
  });

  test("untouched, only what overlaps waits, and nothing needs to be said about the rest", () => {
    expect(undecided(all, {})).toBe(2);
    expect(kept(clash, {})).toEqual([null, null]);
    expect(keptWhole(fits, {})).toBe("both");
    expect(choicesFrom(all, {})).toEqual([]);
  });

  test("a file is settled whole, or passage by passage", () => {
    let picks: Picks = pick({}, clash, "mine", 0);
    expect(undecided([clash], picks)).toBe(1);
    expect(choicesFrom([clash], picks)).toEqual([]);
    picks = pick(picks, clash, "both", 1);
    expect(undecided([clash], picks)).toBe(0);
    expect(keptWhole(clash, picks)).toBe(null);
    expect(choicesFrom([clash], picks)).toEqual([{ path: "two.md", mine: "two.md-m", online: "two.md-t", use: ["mine", "both"] }]);
    picks = pick(picks, clash, "online");
    expect(keptWhole(clash, picks)).toBe("online");
    expect(choicesFrom([clash], picks)[0]!.use).toEqual(["online", "online"]);
  });

  test("both pictures, one side of a file that fits, and an incoming file left out", () => {
    let picks: Picks = pick({}, picture, "both");
    picks = pick(picks, fits, "online");
    picks = pick(picks, incoming, "mine");
    expect(choicesFrom([picture, fits, incoming, outgoing], picks).map((c) => [c.path, c.use])).toEqual([["art/map.png", "both"], ["fits.md", "online"], ["theirs.md", "mine"]]);
    // Taken after all: nothing to say again.
    expect(choicesFrom([incoming], pick(picks, incoming, "both"))).toEqual([]);
  });

  test("of an edit and a deletion there is no both, and the edit stays unless the author says otherwise", () => {
    const deletedHere = file("a.md", { mine: change("removed") });
    const deletedThere = file("b.md", { theirs: change("removed") });
    expect(keepOptions(deletedHere)).toEqual(["mine", "online"]);
    expect([keptWhole(deletedHere, {}), keptWhole(deletedThere, {})]).toEqual(["online", "mine"]);
    expect(undecided([deletedHere, deletedThere], {})).toBe(0);
  });

  test("a file that changed since is asked about again", () => {
    const picks = pick({}, clash, "mine");
    const newer = { ...clash, ids: { ...clash.ids, theirs: "newer" } };
    expect(undecided([newer], picks)).toBe(1);
    expect(choicesFrom([newer], picks)).toEqual([]);
  });
});

describe("one question at a time", () => {
  const at = (o: Opened | null) => o && `${o.file.path} ${o.passage}`;

  test("every passage and picture both sides changed is asked about once, in the order of the list", () => {
    expect(questions(all, {}).map(at)).toEqual(["art/map.png 0", "two.md 0", "two.md 1"]);
    expect(at(firstUnanswered(all, {}))).toBe("art/map.png 0");
  });

  test("an answer leads to the next question without one, then to none", () => {
    let picks = pick({}, picture, "both");
    expect(at(nextQuestion(all, picks, { file: picture, passage: 0 }))).toBe("two.md 0");
    picks = pick(picks, clash, "mine", 0);
    expect(at(nextQuestion(all, picks, { file: clash, passage: 0 }))).toBe("two.md 1");
    picks = pick(picks, clash, "online", 1);
    expect(nextQuestion(all, picks, { file: clash, passage: 1 })).toBe(null);
  });

  test("a question left open earlier is asked before it is over", () => {
    const picks = pick({}, clash, "mine");
    expect(at(nextQuestion(all, picks, { file: clash, passage: 1 }))).toBe("art/map.png 0");
  });

  test("the same answer for the rest of a chapter skips its other passages, and keeps the earlier ones", () => {
    const three = file("three.md", { clash: 3 });
    const picks = pick(pick({}, three, "both", 0), three, "mine", 1, true);
    expect(kept(three, picks)).toEqual(["both", "mine", "mine"]);
    expect(nextQuestion([three], picks, { file: three, passage: 1 }, true)).toBe(null);
  });

  test("going through a settled chapter again shows each of its passages, then the list", () => {
    const picks = pick(pick({}, clash, "mine"), picture, "both");
    expect(at(nextQuestion(all, picks, { file: clash, passage: 0 }))).toBe("two.md 1");
    expect(nextQuestion(all, picks, { file: clash, passage: 1 })).toBe(null);
  });

  test("an open file is shown while it still differs; otherwise the first question, when one may be asked", () => {
    expect(at(showing(all, {}, { file: outgoing, passage: 0 }, true))).toBe("mine.md 0");
    expect(at(showing(all, {}, { file: file("gone.md"), passage: 0 }, true))).toBe("art/map.png 0");
    expect(showing(all, {}, null, false)).toBe(null);
    // The file changed since: fewer passages than when it was opened.
    expect(at(showing([picture], {}, { file: picture, passage: 4 }, true))).toBe("art/map.png 0");
  });
});
