import { describe, expect, test } from "bun:test";
import { choicesFrom, keepOptions, kept, keptWhole, pick, reviewGroups, undecided, type Picks } from "../../src/lib/routes/review-picks";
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
