import { describe, test, expect } from "bun:test";
import type MarkdownIt from "markdown-it";
import { createMarkdownRenderer, type LoadedPlugin } from "./renderer";
import type { LayoutWarning } from "./assemble";

/** The `raw_html` warnings a render records, as [line, the tag's start]. */
function rawHtml(src: string, plugins: LoadedPlugin[] = []): [number, string][] {
  const env: { layoutWarnings?: LayoutWarning[] } = {};
  createMarkdownRenderer(plugins).render(src, env);
  return (env.layoutWarnings ?? [])
    .filter((w) => w.type === "raw_html")
    .map((w) => [w.line, /Raw HTML \((<\/?[a-z]+)/.exec(w.message)![1]!]);
}

describe("raw_html layout warnings", () => {
  test("each tag the author wrote, on its own line: a block, inline across a paragraph, a table cell", () => {
    const src = [
      "<div>", //                                  1
      "block", //                                  2
      "</div>", //                                 3
      "", //                                       4
      "A <span>first</span> line", //              5
      "and <span>a second</span> line.", //        6
      "", //                                       7
      "| a | b |", //                              8
      "|---|---|", //                              9
      "| x | y<br>z |", //                         10
      "", //                                       11
      "> quoted <b>bold</b>", //                   12
      "", //                                       13
      "[a <em>link</em>](#x)", //                  14
    ].join("\n");
    expect(rawHtml(src)).toEqual([
      [1, "<div"],
      [5, "<span"],
      [5, "</span"],
      [6, "<span"],
      [6, "</span"],
      [10, "<br"],
      [12, "<b"],
      [12, "</b"],
      [14, "<em"],
      [14, "</em"],
    ]);
  });

  test("comments, code and entities are not raw HTML", () => {
    const src = ["<!-- a note -->", "", "`<span>` in code", "", "```html", "<div></div>", "```", "", "&nbsp;&rarr;"].join("\n");
    expect(rawHtml(src)).toEqual([]);
  });

  test("HTML that Gutterpress or a plugin adds is never the author's", () => {
    const addsHtml: LoadedPlugin = {
      name: "adds-html",
      plugin: (md: MarkdownIt) => {
        md.core.ruler.push("adds_html", (state) => {
          const token = new state.Token("html_block", "", 0);
          token.content = "<div>plugin</div>\n";
          token.map = [0, 1];
          state.tokens.push(token);
        });
      },
      options: {},
    };
    expect(rawHtml("@section .x\n\nText.\n\n@end-section\n", [addsHtml])).toEqual([]);
  });
});
