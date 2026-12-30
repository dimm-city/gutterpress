import { describe, expect, test } from "bun:test";
import { changedTheSame, choicesFrom, otherNames, whoElse, keepOptions, kept, keptWhole, left, pick, pickAll, reviewGroups, sameWhat, type Picks } from "../../src/lib/routes/review-picks";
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
    expect([paths(g.clash), paths(g.both), paths(g.mine), paths(g.theirs)]).toEqual([["art/map.png", "two.md"], ["fits.md"], ["mine.md"], ["theirs.md"]]);
  });

  test("untouched, only what overlaps waits, and nothing needs to be said about the rest", () => {
    expect(left(all, {})).toBe(3);
    expect(kept(clash, {})).toEqual([null, null]);
    expect(keptWhole(fits, {})).toBe("both");
    expect(choicesFrom(all, {})).toEqual([]);
  });

  test("a file is settled whole, or passage by passage", () => {
    let picks: Picks = pick({}, clash, "mine", 0);
    expect(left([clash], picks)).toBe(1);
    expect(choicesFrom([clash], picks)).toEqual([]);
    picks = pick(picks, clash, "both", 1);
    expect(left([clash], picks)).toBe(0);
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
    expect(left([deletedHere, deletedThere], {})).toBe(0);
  });

  test("a passage the author wrote: it counts as answered and goes as the whole passage", () => {
    let picks: Picks = pick({}, clash, { text: "The passage, as I want it.\n", from: "online" }, 1);
    expect(kept(clash, picks)[1]).toEqual({ text: "The passage, as I want it.\n", from: "online" });
    expect(left([clash], picks)).toBe(1);
    picks = pick(picks, clash, "mine", 0);
    expect(left([clash], picks)).toBe(0);
    expect(keptWhole(clash, picks)).toBe(null);
    expect(choicesFrom([clash], picks)[0]!.use).toEqual(["mine", { text: "The passage, as I want it.\n" }]);
    // Choosing a side again drops what was written.
    expect(choicesFrom([clash], pick(picks, clash, "online", 1))[0]!.use).toEqual(["mine", "online"]);
    // With none left, one answer for everything replaces it too.
    expect(kept(clash, pickAll(picks, [clash], "online"))).toEqual(["online", "online"]);
  });

  test("picks are plain data: kept across a restart, edits included", () => {
    const picks = pick(pick({}, clash, { text: "As I want it.\n", from: "mine" }, 0), clash, "online", 1);
    const back = JSON.parse(JSON.stringify(picks)) as Picks;
    expect(kept(clash, back)).toEqual([{ text: "As I want it.\n", from: "mine" }, "online"]);
    expect(choicesFrom([clash], back)).toEqual(choicesFrom([clash], picks));
  });

  test("a file that changed since is asked about again", () => {
    const picks = pick({}, clash, "mine");
    const newer = { ...clash, ids: { ...clash.ids, theirs: "newer" } };
    expect(left([newer], picks)).toBe(2);
    expect(choicesFrom([newer], picks)).toEqual([]);
  });
});

describe("one answer for everything", () => {
  test("it settles every passage and picture both sides changed, and touches nothing else", () => {
    expect(left(all, {})).toBe(3);
    const picks = pickAll({}, all, "online");
    expect(left(all, picks)).toBe(0);
    expect(choicesFrom(all, picks).map((c) => [c.path, c.use])).toEqual([["art/map.png", "online"], ["two.md", ["online", "online"]]]);
  });

  test("an exception is changed on its own afterwards", () => {
    const picks = pick(pickAll({}, all, "online"), clash, "mine", 1);
    expect(kept(clash, picks)).toEqual(["online", "mine"]);
    expect(keptWhole(picture, picks)).toBe("online");
  });

  test("answers already given stay: it fills in the rest", () => {
    const picks = pickAll(pick({}, clash, "mine", 0), all, "online");
    expect(kept(clash, picks)).toEqual(["mine", "online"]);
  });

  test("with nothing left to fill in, it changes them all", () => {
    const picks = pickAll(pickAll({}, all, "online"), all, "mine");
    expect([keptWhole(clash, picks), keptWhole(picture, picks)]).toEqual(["mine", "mine"]);
  });
});

describe("what is said about it", () => {
  const by = (f: ReviewFile, author?: string) => ({ ...f, theirs: { ...f.theirs!, author } }) as ReviewFile;
  test("sentences, pictures or places, and who", () => {
    expect(sameWhat([clash])).toBe("the same 2 sentences");
    expect(sameWhat([picture])).toBe("the same picture");
    expect(sameWhat([clash, picture])).toBe("the same 3 places");
    expect(changedTheSame([by(clash, "Grace Ito")])).toBe("You and Grace changed the same 2 sentences");
    expect(changedTheSame([by(clash, "Grace Ito"), by(picture, "Sam")])).toBe("You and others changed the same 3 places");
    expect(changedTheSame([picture])).toBe("You and someone online changed the same picture");
  });
  test("who: first names, once each; one name for the pill and the title", () => {
    expect(otherNames([by(clash, "Grace Ito"), by(picture, "Grace Ito"), by(picture, " Sam ")])).toEqual(["Grace", "Sam"]);
    expect(whoElse([by(clash, "Grace Ito")])).toBe("Grace");
    expect(whoElse([by(clash, "Grace Ito"), by(picture, "Sam")])).toBe("others");
    expect(whoElse([picture])).toBeNull();
  });
});
