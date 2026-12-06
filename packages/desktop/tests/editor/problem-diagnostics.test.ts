import { describe, expect, test } from "bun:test";
import { EditorState } from "@codemirror/state";
import { markdown } from "@codemirror/lang-markdown";
import { LIVE_CSS_SOURCES, problemDiagnostics } from "../../src/lib/editor/problem-diagnostics";
import type { ProblemEntry } from "../../src/lib/platform/dtos";

const state = EditorState.create({ doc: ["# Title", "", "A paragraph with a problem.", "last"].join("\n"), extensions: [markdown()] });
const doc = state.doc;
const FILE = "/book/chapter-01.md";

function entry(over: Partial<ProblemEntry>): ProblemEntry {
  return {
    filePath: FILE,
    line: 3,
    severity: "warning",
    message: "Something is wrong here.",
    source: "source.markdownlint",
    ...over,
  };
}

describe("problemDiagnostics", () => {
  test("marks the whole reported line, with severity, message and the check's label", () => {
    expect(problemDiagnostics(state, [entry({ column: 5 })], FILE)).toEqual([
      {
        from: doc.line(3).from,
        to: doc.line(3).to,
        severity: "warning",
        message: "Something is wrong here.",
        source: "Markdown style",
        actions: [expect.objectContaining({ name: "Skip this check on this line" })],
      },
    ]);
  });

  test("keeps only the open file's entries that point at a line in the buffer", () => {
    const problems = [
      entry({ filePath: "/book/chapter-02.md" }),
      entry({ line: undefined }),
      entry({ line: 99 }),
      entry({ filePath: undefined }),
      entry({ line: 1, severity: "error" }),
    ];
    const diagnostics = problemDiagnostics(state, problems, FILE);
    expect(diagnostics.map((d) => [d.from, d.severity])).toEqual([[0, "error"]]);
  });

  test("nothing open, nothing marked", () => {
    expect(problemDiagnostics(state, [entry({})], null)).toEqual([]);
  });

  test("a CSS file skips what its live linter already reports", () => {
    const problems = [
      entry({ source: "source.stylelint" }),
      entry({ source: "source.css-ownership" }),
    ];
    const diagnostics = problemDiagnostics(state, problems, FILE, LIVE_CSS_SOURCES);
    expect(diagnostics.map((d) => d.source)).toEqual(["CSS ownership"]);
  });

  describe("the skip action", () => {
    const lines = [
      "# Heading", //               1: a block
      "", //                        2
      "A paragraph starts here", // 3: a block
      "and carries on here.", //    4: inside the paragraph
      "", //                        5
      "| a | b |", //               6: a table's first row (a paragraph to CommonMark)
      "|---|---|", //               7
      "| x | y |", //               8: inside the table
      "", //                        9
      "```", //                     10
      "code", //                    11: inside a code block
      "```", //                     12
      "", //                        13
      "- item one", //              14: a list starts
      "- item two", //              15: inside the list
    ];
    const md = EditorState.create({ doc: lines.join("\n"), extensions: [markdown()] });
    const offered = (line: number, over: Partial<ProblemEntry> = {}) =>
      (problemDiagnostics(md, [entry({ line, ...over })], FILE)[0]!.actions ?? []).length > 0;

    test("is offered on a line that starts a block, where a comment above changes nothing", () => {
      expect([1, 3, 6, 14].map((l) => offered(l))).toEqual([true, true, true, true]);
    });

    test("is not offered inside a paragraph, a table, a list or a code block, nor outside markdown", () => {
      expect([4, 8, 11, 15].map((l) => offered(l))).toEqual([false, false, false, false]);
      const css = EditorState.create({ doc: "a {}\n" });
      expect(problemDiagnostics(css, [entry({ filePath: "/book/style.css", line: 1 })], "/book/style.css")[0]!.actions).toBeUndefined();
    });

    test("inserts a comment above the line naming the finding's code, else its check", () => {
      for (const [over, id] of [[{ code: "flush_art" }, "flush_art"], [{}, "source.markdownlint"]] as const) {
        const d = problemDiagnostics(md, [entry({ line: 3, ...over })], FILE)[0]!;
        let inserted = "";
        const view = {
          state: md,
          dispatch: (tr: { changes: { from: number; insert: string } }) => {
            expect(tr.changes.from).toBe(md.doc.line(3).from);
            inserted = tr.changes.insert;
          },
        };
        d.actions![0]!.apply(view as never, d.from, d.to);
        expect(inserted).toBe(`<!-- gp-check-disable-next-line ${id} -->\n`);
      }
    });
  });
});
