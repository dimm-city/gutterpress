import { expect, test } from "bun:test";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { getDocumentProxy } from "unpdf";

import { MARKER_CSS } from "../../lib/markdown/markers.js";
import { resolveChromiumExecutable } from "../../lib/chromium.ts";
import { launchChromium } from "../shared/cdp.ts";
import { build } from "./build.ts";

/**
 * An element without an id is measured through an injected `<gp-anchor>`
 * (agent.ts `ensureAnchor`), and Chromium writes the anchor's PDF named
 * destination at the top of its box. An empty inline's box top is its line's
 * top when the line has no half-leading (`line-height: 1`); on the first line
 * of a page that is the page boundary, which Chromium files under the page
 * before. The anchor is nudged 1px into its line so it lands on its own page.
 * Seen as a running header showing a heading one page early.
 */

const chromium = await resolveChromiumExecutable();
const testIf = chromium ? test : test.skip;

testIf(
  "a running string from a heading that starts a page after a natural break shows on that page, not the one before",
  async () => {
    // a 192px content box: 16 lines of 12px fill page 1, the heading starts page 2
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `<p>Line ${i}.</p>`).join("");
    const html = `<!doctype html><meta charset="utf-8"><style>
${MARKER_CSS}
@page { size: 384px 240px; margin: 24px; @top-center { content: "HEAD " string(chapter); font: 9px monospace; } }
body { margin: 0; }
p, h2 { margin: 0; font: 12px/1 monospace; }
h2 { string-set: chapter content(); }
</style><h2>FIRST</h2>${lines(15)}<h2>SECOND</h2>${lines(10)}`;
    const dir = await fsp.mkdtemp(path.join(process.env.GP_FIXTURE_DIR ?? os.tmpdir(), "gp-anchor-top-"));
    const browser = await launchChromium();
    try {
      const file = path.join(dir, "book.html");
      await fsp.writeFile(file, html, "utf8");
      const result = await build({ input: pathToFileURL(file).href, browser, dpiFloor: 0 });
      const pdf = await getDocumentProxy(result.bytes);
      const heads: string[] = [];
      for (let n = 1; n <= pdf.numPages; n++) {
        const text = ((await (await pdf.getPage(n)).getTextContent()).items as Array<{ str: string }>).map((i) => i.str).join(" ");
        heads.push(text.match(/HEAD\s+(\w+)/)?.[1] ?? "");
      }
      expect(heads).toEqual(["FIRST", "SECOND"]);
    } finally {
      await browser.close();
      await fsp.rm(dir, { recursive: true, force: true });
    }
  },
  120_000,
);
