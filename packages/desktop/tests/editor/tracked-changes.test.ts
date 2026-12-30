import { describe, expect, test } from "bun:test";
import { trackedChanges } from "../../src/lib/editor/tracked-changes";

/** The runs as one line: -gone-, +new+, and … for what is left out. */
const line = (before: string, after: string): string =>
  trackedChanges(before, after).map((r) => (r.kind === "gone" ? `-${r.text}-` : r.kind === "new" ? `+${r.text}+` : r.kind === "gap" ? "…" : r.text)).join("");

describe("tracked changes", () => {
  test("whole words are struck through or marked, in one text to read", () => {
    expect(line("The road bent north.\n", "The road bent east.\n")).toBe("The road bent -north-+east+.");
    expect(line("One lantern.\n", "One old lantern.\n")).toBe("One +old +lantern.");
  });

  test("a short chapter is shown whole; a long stretch without a change is left out, by whole paragraphs", () => {
    expect(line("# Title\n\nA cat.\n\nThe end.\n", "# Title\n\nA dog.\n\nThe end.\n")).toBe("# Title\n\nA -cat-+dog+.\n\nThe end.");
    const long = `${"Nothing happened. ".repeat(50)}\n`;
    expect(line(`A cat sat.\n${long}A hen sat.\n${long}`, `A dog sat.\n${long}A fox sat.\n${long}`)).toBe("A -cat-+dog+ sat.…A -hen-+fox+ sat.…");
  });

  test("nothing lost: the text without what went is the new text", () => {
    const before = "One.\n\nTwo.\n\nThree.\n";
    const after = "One and a half.\n\nThree.\n\nFour.\n";
    const runs = trackedChanges(before, after);
    expect(runs.filter((r) => r.kind !== "gone").map((r) => r.text).join("").trim()).toBe(after.trim());
    expect(runs.filter((r) => r.kind !== "new").map((r) => r.text).join("").trim()).toBe(before.trim());
  });
});
