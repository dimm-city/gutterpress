import { describe, expect, test } from "bun:test";
import { draftLabel, draftLabels, draftName } from "../../src/lib/revision-name";

describe("draft names", () => {
  test("only main is the Main draft; others read as typed, master included", () => {
    expect(draftName("main")).toBe("Main draft");
    expect(draftName("master")).toBe("master");
    expect(draftName("Second-edition")).toBe("Second edition");
  });
  test("two drafts that would read the same get their stored names", () => {
    const l = draftLabels(["Second-edition", "Second edition", "main"]);
    expect(l.get("Second-edition")).toBe("Second edition (Second-edition)");
    expect(l.get("Second edition")).toBe("Second edition (Second edition)");
    expect(l.get("main")).toBe("Main draft");
  });
  test("one draft's shown name: as among the book's drafts, or its own when it isn't one of them", () => {
    expect(draftLabel(["Second-edition", "Second edition"], "Second-edition")).toBe("Second edition (Second-edition)");
    expect(draftLabel(["main"], "Second-edition")).toBe("Second edition");
  });
});
