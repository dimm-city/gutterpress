import { describe, expect, test } from "bun:test";
import { proseBlocks } from "#lib/editor/two-versions.ts";
import { trackedChanges } from "#lib/editor/tracked-changes.ts";

/** Each block as text: "h1 Title", "p words", "gap", with [-gone-] and [+new+] marks. */
const read = (before: string, after: string): string[] =>
  proseBlocks(trackedChanges(before, after)).map((b) =>
    b.gap ? "gap" : `${b.heading ? `h${b.heading}` : "p"} ${b.runs.map((r) => (r.kind === "gone" ? `[-${r.text}-]` : r.kind === "new" ? `[+${r.text}+]` : r.text)).join("")}`,
  );

describe("a chapter's changes read as prose (ReviewOne)", () => {
  test("a heading loses its # and stays apart from its paragraph", () => {
    const text = "# Hollow Hill\n\nThe hill was hollow.\n";
    expect(read(text, text)).toEqual(["h1 Hollow Hill", "p The hill was hollow."]);
  });

  test("a heading straight above its text is still one line", () => {
    expect(read("## The Ferry\nIt left.\n", "## The Ferry\nIt left early.\n")).toEqual(["h2 The Ferry", "p It left[+ early+]."]);
  });

  test("the words that changed stay marked inside their paragraph", () => {
    const before = "# Hollow Hill\n\nThe hill was hollow, which they did not mention.\n";
    const after = "# Hollow Hill\n\nThe hill was hollow, which nobody liked to mention.\n";
    expect(read(before, after)).toEqual(["h1 Hollow Hill", "p The hill was hollow, which [-they did not-][+nobody liked to+] mention."]);
  });

  test("a new paragraph is a paragraph of its own, all of it new", () => {
    expect(read("One.\n", "One.\n\nTwo is new.\n")).toEqual(["p One.", "p [+Two is new.+]"]);
  });

  test("a new heading is a heading", () => {
    expect(read("One.\n", "One.\n\n# Part two\n")).toEqual(["p One.", "h1 [+Part two+]"]);
  });

  test("left-out text is one block, not cut into paragraphs", () => {
    const long = Array.from({ length: 30 }, (_, i) => `Paragraph ${i} goes on for a while so that it is long.`).join("\n\n");
    const blocks = proseBlocks(trackedChanges(`Start.\n\n${long}\n\nEnd.\n`, `Start here.\n\n${long}\n\nEnd there.\n`));
    expect(blocks.filter((b) => b.gap)).toHaveLength(1);
    expect(blocks[0]!.heading).toBe(0);
  });
});
