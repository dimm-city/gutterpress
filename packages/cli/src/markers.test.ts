/**
 * `gutterpress/markers` as another program uses it. The built file and its
 * `exports` entry are checked by scripts/check-render-pure.mjs.
 */
import { expect, test } from "bun:test";
import MarkdownIt from "markdown-it";
import markers, { buildDeclaredMarkerRegistry, MARKER_CSS } from "./markers";

const declaredMarkers = buildDeclaredMarkerRegistry([
  { pluginName: "test-plugin", markers: { callout: { class: "callout" } } },
]);
const md = new MarkdownIt({ html: false }).use(markers, { declaredMarkers });

test("parses a declared marker block with the caller's own markdown-it options", () => {
  const html = md.render("@callout\nHello <b>there</b>\n@end-callout\n");

  expect(html).toContain('class="callout"');
  expect(html).toContain("Hello &lt;b&gt;there&lt;/b&gt;");
  expect(typeof MARKER_CSS).toBe("string");
});

test("with html off, a marker's arguments only make class, id and data- attributes", () => {
  const args = [
    '"x onclick=run()"',
    "'x onclick=run()'",
    '"x onclick"=run()',
    '{"x onclick=run()"}',
    '"x\tonclick=run()"',
    '"x/onclick=run()"',
    'onclick="run()"',
    'title="\' onclick=run()"',
    '"><img src=x onerror=run()>',
  ];
  for (const marker of ["callout", "page", "chapter", "section", "spread", "page-break", "column-break"]) {
    for (const arg of args) {
      const html = md.render(`@${marker} ${arg}\n\nHi\n`, {});
      const tags = html.match(/<[a-z][^>]*>/g)!.map((tag) => tag.replace(/"[^"]*"/g, '""'));
      for (const tag of tags) {
        expect(tag).toMatch(/^<[a-z0-9]+( (class|id|aria-hidden|data-[^\s"'<>/=]+)="")*>$/);
      }
    }
  }
});
