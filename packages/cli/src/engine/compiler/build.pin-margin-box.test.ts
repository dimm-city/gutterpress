import { expect, test } from "bun:test";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { getDocumentProxy } from "unpdf";

import { MARKER_CSS } from "../../lib/markdown/markers.js";
import { GUTTERPRESS_CSS } from "../../lib/markdown/gutterpress-css.ts";
import { resolveChromiumExecutable } from "../../lib/chromium.ts";
import { launchChromium } from "../shared/cdp.ts";
import { build } from "./build.ts";

/**
 * Margin boxes on an edge a pin frees are re-homed into the page. A box that
 * prints nothing (`content: ""`, `none`, `normal`) has nothing to re-home and
 * raises no diagnostic; a folio on a freed edge still prints.
 */

const html = `<!doctype html><meta charset="utf-8"><style>
${MARKER_CSS}
${GUTTERPRESS_CSS}
@page {
  size: 384px 240px;
  margin: 24px;
  @top-left-corner { content: ""; }
  @top-right-corner { content: none; }
  @bottom-center { content: "Folio " counter(page); }
}
body { margin: 0; }
p { margin: 0; font: 12px/1 monospace; }
</style>
<div class="page"><p>Text.</p><p class="gp-pin gp-bottom gp-full-width gp-flush">FOOTPIN</p></div>`;

const chromium = await resolveChromiumExecutable();
const testIf = chromium ? test : test.skip;

testIf(
  "empty margin boxes on a freed edge raise nothing, and a folio there still prints",
  async () => {
    const dir = await fsp.mkdtemp(path.join(process.env.GP_FIXTURE_DIR ?? os.tmpdir(), "gp-pin-margin-box-"));
    const browser = await launchChromium();
    try {
      const file = path.join(dir, "book.html");
      await fsp.writeFile(file, html, "utf8");
      const result = await build({ input: pathToFileURL(file).href, browser, dpiFloor: 0 });
      const pdf = await getDocumentProxy(result.bytes);
      const text = ((await (await pdf.getPage(1)).getTextContent()).items as Array<{ str: string }>)
        .map((i) => i.str)
        .join(" ");
      expect(result.diagnostics.map((d) => d.code)).toEqual([]);
      expect(text).toContain("Folio 1");
      expect(text).toContain("FOOTPIN");
    } finally {
      await browser.close();
      await fsp.rm(dir, { recursive: true, force: true });
    }
  },
  120_000,
);
