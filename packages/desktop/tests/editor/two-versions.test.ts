/**
 * two-versions.ts — the SPA-side reader of the passages a sync left with two
 * versions, and the edits that settle them. The first test is the lockstep
 * guard: it feeds the REAL converge merge's output (the lib's
 * `mergeWithMarkers`, not a hand-typed copy) through `findTwoVersions`, so
 * the sentinel lines spelled in the SPA module cannot drift from the ones
 * the merge writes without this failing.
 */
import { describe, expect, test } from "bun:test";
import {
  differingSentences,
  differingSpans,
  differOnlyInSpacing,
  findTwoVersions,
  markDifferences,
  proseAround,
  sentencesAround,
  resolveTwoVersions,
} from "../../src/lib/editor/two-versions";

const BASE = "# One\n\nThe vault door opened.\n\nMika stepped through.\n";
const OURS = "# One\n\nThe vault door groaned open after Mika picked the lock.\n\nMika stepped through.\n";
const THEIRS = "# One\n\nThe vault door swung open at Mika's touch.\n\nMika stepped through.\n";

async function realMerge(base = BASE, ours = OURS, theirs = THEIRS): Promise<string> {
  const { mergeWithMarkers } = await import("../../../cli/src/lib/remote-auth/converge-merge");
  return mergeWithMarkers(base, ours, theirs).text;
}

describe("findTwoVersions", () => {
  test("finds the block the REAL converge merge writes, with both sides' text", async () => {
    const combined = await realMerge();
    expect(combined).toContain("<<<<<<< your version");

    const blocks = findTwoVersions(combined);
    expect(blocks).toHaveLength(1);
    const [b] = blocks;
    expect(b!.yours).toBe("The vault door groaned open after Mika picked the lock.\n");
    expect(b!.online).toBe("The vault door swung open at Mika's touch.\n");
    // The same 1-based line the merge-markers check reports for this block.
    expect(b!.line).toBe(combined.split("\n").indexOf("<<<<<<< your version") + 1);
    // The range covers exactly the marker family: opener line through the
    // closer's line break, and nothing of the clean text around it.
    expect(combined.slice(b!.from, b!.to)).toBe(
      "<<<<<<< your version\n" +
        "The vault door groaned open after Mika picked the lock.\n" +
        "=======\n" +
        "The vault door swung open at Mika's touch.\n" +
        ">>>>>>> online version\n",
    );
    expect(combined.slice(0, b!.from)).toBe("# One\n\n");
    expect(combined.slice(b!.to)).toBe("\nMika stepped through.\n");
  });

  test("a bare ======= line is setext markdown and never opens or splits a block", () => {
    expect(findTwoVersions("A Heading\n=======\n\nBody.\n\n=======\n")).toEqual([]);
  });

  test("a half-deleted family is not offered as a block", () => {
    // Closer alone — the check's own "leftover marker" finding covers it.
    expect(findTwoVersions("Kept this.\n>>>>>>> online version\n")).toEqual([]);
    // Opener with no closer.
    expect(findTwoVersions("<<<<<<< your version\nmine\n=======\ntheirs\n")).toEqual([]);
    // Opener and closer with no separator between them.
    expect(findTwoVersions("<<<<<<< your version\nmine\n>>>>>>> online version\n")).toEqual([]);
  });

  test("several blocks come back in document order, each with its own text", () => {
    const text =
      "intro\n" +
      "<<<<<<< your version\na1\n=======\nb1\n>>>>>>> online version\n" +
      "middle\n" +
      "<<<<<<< your version\na2\na2b\n=======\nb2\n>>>>>>> online version\n" +
      "end\n";
    const blocks = findTwoVersions(text);
    expect(blocks.map((b) => [b.line, b.yours, b.online])).toEqual([
      [2, "a1\n", "b1\n"],
      [8, "a2\na2b\n", "b2\n"],
    ]);
  });

  test("text that still carries CRLF line breaks (not the editor's) offers nothing rather than wrong offsets", () => {
    const text = "top\r\n<<<<<<< your version\r\nmine\r\n=======\r\ntheirs\r\n>>>>>>> online version\r\nend\r\n";
    expect(findTwoVersions(text)).toEqual([]);
    expect(findTwoVersions(text.replace(/\r\n/g, "\n"))).toHaveLength(1);
  });

  test("an empty side (the passage removed on one side) is an empty string, not a missing block", () => {
    const text = "<<<<<<< your version\n=======\ntheirs\n>>>>>>> online version\n";
    const [b] = findTwoVersions(text);
    expect(b!.yours).toBe("");
    expect(b!.online).toBe("theirs\n");
  });

  test("a closer on the last line without a trailing line break still closes the block", () => {
    const text = "<<<<<<< your version\nmine\n=======\ntheirs\n>>>>>>> online version";
    const [b] = findTwoVersions(text);
    expect(b).toBeDefined();
    expect(b!.to).toBe(text.length);
  });

  test("a file with no markers finds nothing", () => {
    expect(findTwoVersions("# One\n\nClean prose.\n")).toEqual([]);
    expect(findTwoVersions("")).toEqual([]);
  });
});

describe("resolveTwoVersions", () => {
  const apply = (text: string, e: { from: number; to: number; insert: string }) =>
    text.slice(0, e.from) + e.insert + text.slice(e.to);

  test("keep yours / keep online / keep both leave one passage and no markers", async () => {
    const combined = await realMerge();
    const [b] = findTwoVersions(combined);

    expect(apply(combined, resolveTwoVersions(b!, "yours"))).toBe(OURS);
    expect(apply(combined, resolveTwoVersions(b!, "online"))).toBe(THEIRS);
    // "Both" keeps two paragraphs two paragraphs: a blank line between them.
    expect(apply(combined, resolveTwoVersions(b!, "both"))).toBe(
      "# One\n\n" +
        "The vault door groaned open after Mika picked the lock.\n" +
        "\n" +
        "The vault door swung open at Mika's touch.\n" +
        "\nMika stepped through.\n",
    );
    for (const choice of ["yours", "online", "both"] as const) {
      const settled = apply(combined, resolveTwoVersions(b!, choice));
      expect(settled).not.toMatch(/<<<<<<<|=======|>>>>>>>/);
      expect(findTwoVersions(settled)).toEqual([]);
    }
  });

  test("a stylesheet block settles the same way", () => {
    const css =
      "h1 { color: black; }\n<<<<<<< your version\nh2 { color: red; }\n=======\nh2 { color: blue; }\n>>>>>>> online version\n";
    const [b] = findTwoVersions(css);
    expect(apply(css, resolveTwoVersions(b!, "online"))).toBe("h1 { color: black; }\nh2 { color: blue; }\n");
  });
});

describe("resolveTwoVersions — both", () => {
  const block = (yours: string, online: string) => ({ line: 1, from: 0, to: 0, yours, online });
  test("adds no blank line when one side is empty, when yours already ends with one, or when online starts with one", () => {
    expect(resolveTwoVersions(block("", "b\n"), "both").insert).toBe("b\n");
    expect(resolveTwoVersions(block("a\n", ""), "both").insert).toBe("a\n");
    expect(resolveTwoVersions(block("a\n\n", "b\n"), "both").insert).toBe("a\n\nb\n");
    expect(resolveTwoVersions(block("a\n", "\nb\n"), "both").insert).toBe("a\n\nb\n");
  });
});

describe("markDifferences", () => {
  test("marks only the words one side has, not the space around them", () => {
    const r = markDifferences("The lantern was out tonight.", "The torch was out tonight.");
    expect(r.yours).toEqual([
      { text: "The ", changed: false },
      { text: "lantern", changed: true },
      { text: " was out tonight.", changed: false },
    ]);
    expect(r.online).toEqual([
      { text: "The ", changed: false },
      { text: "torch", changed: true },
      { text: " was out tonight.", changed: false },
    ]);
  });

  test("a changed phrase is one mark, the spaces inside it included; a line break never is", () => {
    const r = markDifferences("The lamp over the door had burned for three nights, without anyone filling it.", "The lamp over the door had burned for three nights, though the oil was gone.");
    expect(r.yours).toEqual([
      { text: "The lamp over the door had burned for three nights, ", changed: false },
      { text: "without anyone filling it.", changed: true },
    ]);
    expect(markDifferences("Red\nsky at night.", "Blue\nsea at night.").yours).toEqual([
      { text: "Red", changed: true },
      { text: "\n", changed: false },
      { text: "sky", changed: true },
      { text: " at night.", changed: false },
    ]);
  });

  test("identical texts have no marks; texts that share little are shown plain, not marked all over", () => {
    expect(markDifferences("same here", "same here").yours).toEqual([{ text: "same here", changed: false }]);
    const r = markDifferences("alpha beta gamma delta", "one two three four");
    expect(r.yours).toEqual([{ text: "alpha beta gamma delta", changed: false }]);
    expect(r.online).toEqual([{ text: "one two three four", changed: false }]);
  });

  test("very long sides come back unmarked rather than building a huge table", () => {
    const long = Array.from({ length: 500 }, (_, i) => `w${i}`).join(" ");
    const r = markDifferences(long, long + " extra");
    expect(r.yours).toEqual([{ text: long, changed: false }]);
    expect(r.online).toHaveLength(1);
  });
});

describe("differOnlyInSpacing", () => {
  test("true for spacing and line-break differences only", () => {
    expect(differOnlyInSpacing("a  b\n", "a b\n")).toBe(true);
    expect(differOnlyInSpacing("a\nb\n", "a b\n")).toBe(true);
    expect(differOnlyInSpacing("a b\n", "a b\n")).toBe(false);
    expect(differOnlyInSpacing("a b\n", "a c\n")).toBe(false);
  });
});

describe("differingSentences", () => {
  const around = (s: string) => `The boards were dark with rain. ${s} After that nobody spoke.`;

  test("only the sentences that differ are shown", () => {
    expect(differingSentences(around("Mara counted the steps and came to forty."), around("Mara counted the steps and came to forty-one."))).toEqual(["Mara counted the steps and came to forty.", "Mara counted the steps and came to forty-one."]);
    expect(differingSentences(around("Mara counted the steps down to the old landing!"), around("Mara counted the steps down to the old landing."))).toEqual(["Mara counted the steps down to the old landing!", "Mara counted the steps down to the old landing."]);
  });

  test("a very short one brings the sentence before it", () => {
    expect(differingSentences("It was late in the evening. The bell rang. He left. The end came.", "It was late in the evening. The bell rang. He stayed. The end came.")).toEqual(["The bell rang. He left.", "The bell rang. He stayed."]);
  });

  test("a sentence only one side has, and texts that share nothing", () => {
    expect(differingSentences("One came in from the cold and the dark. Two sat down.", "One came in from the cold and the dark. A third was lost on the road north. Two sat down.")[1]).toContain("A third was lost on the road north.");
    expect(differingSentences("Mine.", "Theirs, altogether")).toEqual(["Mine.", "Theirs, altogether"]);
    expect(differingSentences("", "Only here.")).toEqual(["", "Only here."]);
  });
});

describe("differingSpans and sentencesAround", () => {
  const yours = "The boards were dark with rain. Mara counted the steps and came to forty. After that nobody spoke.\n";
  const online = "The boards were dark with rain. Mara counted the steps and came to forty-one. After that nobody spoke.\n";

  test("each side's span, and the same text around them", () => {
    const { yours: a, online: b } = differingSpans(yours, online);
    expect(yours.slice(...a)).toBe("Mara counted the steps and came to forty.");
    expect(online.slice(...b)).toBe("Mara counted the steps and came to forty-one.");
    expect([yours.slice(0, a[0]), yours.slice(a[1])]).toEqual([online.slice(0, b[0]), online.slice(b[1])]);
    // Rewriting the span gives the whole passage back.
    expect(yours.slice(0, a[0]) + "Mara lost count." + yours.slice(a[1])).toBe("The boards were dark with rain. Mara lost count. After that nobody spoke.\n");
  });

  test("the sentence before and after, where there is one", () => {
    expect(sentencesAround(yours, differingSpans(yours, online).yours)).toEqual({ before: "The boards were dark with rain.", after: "After that nobody spoke." });
    const first = "Mara counted the steps and came to forty. Then she sat.";
    const span = differingSpans(first, first.replace("forty", "fifty")).yours;
    expect(sentencesAround(first, span)).toEqual({ before: "", after: "Then she sat." });
    expect(sentencesAround("One. Two. Three is long enough to stand alone here.", [10, 51])).toEqual({ before: "Two.", after: "" });
  });
});

describe("proseAround", () => {
  test("the sentence a reader meets before and after a block, from the prose around it, never from another block", async () => {
    const base = "# The Toll House\n\nThe bridge was out. The ferry was the only way.\n\nThe toll was three coins.\n\nNobody had paid it. Mara laughed.\n\n![Map](map.png)\n\nThe road went north.\n";
    const ours = base.replace("three coins", "three silver coins").replace("went north", "went north to the hills");
    const theirs = base.replace("three coins", "two coins").replace("went north", "went east");
    const text = await realMerge(base, ours, theirs);
    const blocks = findTwoVersions(text);
    expect(blocks).toHaveLength(2);
    expect(proseAround(text, blocks, 0)).toEqual({ before: "The bridge was out. The ferry was the only way.", after: "Nobody had paid it. Mara laughed." });
    // A picture is not prose, so the one short paragraph between the two comes whole to both; nothing after the last block.
    expect(proseAround(text, blocks, 1)).toEqual({ before: "Nobody had paid it. Mara laughed.", after: "" });
    expect(proseAround(text, blocks, 2)).toEqual({ before: "", after: "" });
  });

  test("one short paragraph between two blocks comes whole to both; a longer one gives each its nearest sentence", () => {
    const block = (a: string, b: string) => `<<<<<<< your version\n${a}\n=======\n${b}\n>>>>>>> online version\n`;
    const short = `${block("A.", "B.")}\nMara had the coins. She had no story.\n\n${block("C.", "D.")}`;
    const s = findTwoVersions(short);
    expect([proseAround(short, s, 0).after, proseAround(short, s, 1).before]).toEqual(["Mara had the coins. She had no story.", "Mara had the coins. She had no story."]);
    const long = `${block("A.", "B.")}\nOne. Two. Three.\n\n${block("C.", "D.")}`;
    const l = findTwoVersions(long);
    expect([proseAround(long, l, 0).after, proseAround(long, l, 1).before]).toEqual(["One.", "Three."]);
  });

  test("a heading is not a sentence before, and two blocks back to back give each other nothing", () => {
    const block = (a: string, b: string) => `<<<<<<< your version\n${a}\n=======\n${b}\n>>>>>>> online version\n`;
    const text = `# One\n\n${block("A.", "B.")}${block("C.", "D.")}\nAfter it.\n`;
    const blocks = findTwoVersions(text);
    expect(proseAround(text, blocks, 0)).toEqual({ before: "", after: "" });
    expect(proseAround(text, blocks, 1)).toEqual({ before: "", after: "After it." });
  });
});
