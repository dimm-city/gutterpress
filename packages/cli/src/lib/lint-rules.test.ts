import { describe, test, expect } from "bun:test";
import { parseDisableDirective, skippedInMarkdown } from "./lint-rules";

/** The 1-based lines of `src` a finding with these ids would be skipped on. */
function skippedLines(src: string, ids: string[]): number[] {
  const skipped = skippedInMarkdown(src);
  return src.split("\n").flatMap((_, i) => (skipped(i + 1, ids) ? [i + 1] : []));
}

describe("parseDisableDirective (CSS comments)", () => {
  test("reads the ids before a reason; anything else is not a directive", () => {
    expect(parseDisableDirective(" gp-check-disable-next-line a, b -- why ")).toEqual(["a", "b"]);
    expect(parseDisableDirective(" gp-check-disable-next-line ")).toBeNull();
    expect(parseDisableDirective(" a note ")).toBeNull();
  });
});

describe("skippedInMarkdown", () => {
  test("disable-next-line skips the line below it, and its own line", () => {
    const src = ["a", "<!-- gp-check-disable-next-line raw_html -- reviewed -->", "b", "c"].join("\n");
    expect(skippedLines(src, ["raw_html"])).toEqual([2, 3]);
  });

  test("a directive names a check id or a code; with no id it skips every check", () => {
    const named = ["<!-- gp-check-disable-next-line raw_html, source.characters -->", "x"].join("\n");
    expect(skippedLines(named, ["source.markdown.layout-markers", "raw_html"])).toEqual([1, 2]);
    expect(skippedLines(named, ["source.characters"])).toEqual([1, 2]);
    expect(skippedLines(named, ["source.accessibility.heading-order"])).toEqual([1]);
    const all = ["<!-- gp-check-disable-next-line -->", "x"].join("\n");
    expect(skippedLines(all, ["anything"])).toEqual([1, 2]);
  });

  test("disable ... enable skips every line between them, such as a whole table", () => {
    const src = [
      "before", //                                        1
      "", //                                              2
      "<!-- gp-check-disable raw_html -- reviewed -->", // 3
      "", //                                              4
      "| a | b |", //                                     5
      "|---|---|", //                                     6
      "| x<br>y | z |", //                                7
      "", //                                              8
      "<!-- gp-check-enable -->", //                      9
      "", //                                              10
      "after", //                                         11
    ].join("\n");
    expect(skippedLines(src, ["raw_html"])).toEqual([3, 4, 5, 6, 7, 8, 9]);
    expect(skippedLines(src, ["source.characters"])).toEqual([3, 9]);
  });

  test("an unclosed disable runs to the end of the file", () => {
    expect(skippedLines(["a", "<!-- gp-check-disable -->", "b", "c"].join("\n"), ["x"])).toEqual([2, 3, 4]);
  });

  test("a comment in a code block, inside other HTML or misspelled is not a directive", () => {
    const src = [
      "```markdown", //                                   1
      "<!-- gp-check-disable-next-line -->", //           2
      "```", //                                           3
      "x", //                                             4
      "", //                                              5
      "    <!-- gp-check-disable -->", //                 6 (indented code)
      "y", //                                             7
      "", //                                              8
      "<div><!-- gp-check-disable-next-line --></div>", // 9
      "z", //                                             10
      "", //                                              11
      "<!-- gp-check-disable-line -->", //                12
      "w", //                                             13
    ].join("\n");
    expect(skippedLines(src, ["any"])).toEqual([]);
  });
});
