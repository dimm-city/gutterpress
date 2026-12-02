import { afterAll, expect, test } from "bun:test";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { getDocumentProxy } from "unpdf";

import { MARKER_CSS } from "../../lib/markdown/markers.js";
import { GUTTERPRESS_CSS } from "../../lib/markdown/gutterpress-css.ts";
import { resolveChromiumExecutable } from "../../lib/chromium.ts";
import { getAssetPath } from "../../lib/embedded-assets.ts";
import { launchChromium } from "../shared/cdp.ts";
import { closeBrowser, getBrowser } from "../viewer/test-support/browser.ts";
import { serveDir } from "../viewer/test-support/serve-dir.ts";
import { build } from "./build.ts";

/**
 * #519: a pin belongs to the printed page it is written on, not to its whole
 * page root, which can run across several pages. The same documents go
 * through the PDF build and the live preview, which must put each pin on the
 * same page: `.gp-bottom` at that page's foot, no edge in its middle, `.gp-top`
 * at its top, whatever the pin's height, however far pushed blocks have moved
 * the text, and without growing the page count.
 */

// a 240px sheet with 24px margins: a 192px content box, 16 lines of 12px
const lines = (n: number, from = 0) =>
  Array.from({ length: n }, (_, i) => `<p>Line ${from + i}.</p>`).join("");
const head = `<!doctype html><meta charset="utf-8"><style>
${MARKER_CSS}
${GUTTERPRESS_CSS}
@page { size: 384px 240px; margin: 24px; }
body { margin: 0; }
p { margin: 0; font: 12px/1 monospace; }
.tall { height: 150px; width: 100px; }
</style>`;
const PT = 0.75; // 1px in PDF points

const chromium = await resolveChromiumExecutable();
const testIf = chromium ? test : test.skip;
afterAll(async () => {
  await closeBrowser();
});

/** Where MARK prints (page, PDF y of its baseline), and the page count. */
async function printed(body: string, mark: string, css = "") {
  const dir = await fsp.mkdtemp(path.join(process.env.GP_FIXTURE_DIR ?? os.tmpdir(), "gp-pin-sheet-"));
  const browser = await launchChromium();
  try {
    const file = path.join(dir, "book.html");
    await fsp.writeFile(file, `${head.replace("</style>", `${css}</style>`)}${body}`, "utf8");
    const result = await build({ input: pathToFileURL(file).href, browser, dpiFloor: 0 });
    const pdf = await getDocumentProxy(result.bytes);
    const at: Array<{ page: number; y: number }> = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const tc = await (await pdf.getPage(n)).getTextContent();
      for (const i of tc.items as Array<{ str: string; transform: number[] }>)
        if (i.str.includes(mark)) at.push({ page: n, y: i.transform[5]! });
    }
    return { pages: result.pageCount, passes: result.passes, at };
  } finally {
    await browser.close();
    await fsp.rm(dir, { recursive: true, force: true });
  }
}

/** The page (1-based) the live preview puts the `.gp-pin` on, and its page count. */
async function previewed(body: string) {
  const dir = await fsp.mkdtemp(path.join(process.env.GP_FIXTURE_DIR ?? os.tmpdir(), "gp-pin-sheet-view-"));
  try {
    await fsp.writeFile(path.join(dir, "book.html"), `${head}${body}<script src="gutterpress-viewer.js"></script>`, "utf8");
    await fsp.copyFile(await getAssetPath("engine/gutterpress-viewer.js"), path.join(dir, "gutterpress-viewer.js"));
    const { url, close } = await serveDir(dir, "book.html");
    const page = await (await getBrowser()).newPage();
    try {
      await page.goto(url);
      await page.waitForFunction("window.Gutterpress?.totalPages > 0");
      return await page.evaluate<{ pages: number; page: number }>(
        `({ pages: Gutterpress.totalPages, page: Gutterpress.pageOf(document.querySelector(".gp-pin")) + 1 })`,
      );
    } finally {
      await page.close();
      await close();
    }
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
}

/** Print and preview put the pin on `page`, and agree on the page count. */
async function onPage(body: string, mark: string, page: number) {
  const [print, view] = await Promise.all([printed(body, mark), previewed(body)]);
  expect(print.at).toHaveLength(1);
  expect(print.at[0]!.page).toBe(page);
  expect(view.page).toBe(page);
  expect(view.pages).toBe(print.pages);
  return { print, view };
}

const FOOT = 24 * PT + 12; // within a line of the bottom margin

testIf(
  "a bottom pin at the end of a two-page root sits at the foot of page 2, with no extra page",
  async () => {
    for (const n of [22, 30, 31]) {
      const without = await printed(`<div class="page">${lines(n)}</div>`, "Line 0.");
      const { print } = await onPage(`<div class="page">${lines(n)}<p class="gp-pin gp-bottom">FOOTPIN</p></div>`, "FOOTPIN", without.pages);
      expect(print.pages).toBe(without.pages);
      expect(print.at[0]!.y).toBeLessThan(FOOT);
    }
  },
  240_000,
);

testIf(
  "a bottom pin written mid-root sits at the foot of its own page",
  async () => {
    const { print } = await onPage(`<div class="page">${lines(3)}<p class="gp-pin gp-bottom">FOOTPIN</p>${lines(19, 3)}</div>`, "FOOTPIN", 1);
    expect(print.at[0]!.y).toBeLessThan(FOOT);
  },
  120_000,
);

testIf(
  "a tall pin written early on page 2 stays on page 2, whatever its edge",
  async () => {
    // 17 lines: the pin is written one line into page 2 of a three-page root
    for (const edge of ["gp-bottom", "", "gp-top"]) {
      await onPage(`<div class="page">${lines(17)}<div class="gp-pin ${edge} tall">TALLPIN</div>${lines(20, 17)}</div>`, "TALLPIN", 2);
    }
  },
  360_000,
);

testIf(
  "a pin with no edge is in the middle of its page",
  async () => {
    const { print } = await onPage(`<div class="page">${lines(20)}<p class="gp-pin">MIDPIN</p>${lines(20, 20)}</div>`, "MIDPIN", 2);
    // the sheet is 240px (180pt): its middle is 90pt up, give or take the line
    expect(Math.abs(print.at[0]!.y - 90)).toBeLessThan(12);
  },
  120_000,
);

testIf(
  "blocks pushed to the next page take the pin with them",
  async () => {
    const block = `<div style="height:110px;break-inside:avoid">B</div>`;
    const body = (pin: string) =>
      `<div class="page">${lines(10)}${block}${lines(7)}${block}${lines(7)}${block}${lines(7)}${block}${pin}${lines(2)}</div>`;
    const text = await printed(body(`<p>DRIFT</p>`), "DRIFT");
    await onPage(body(`<p class="gp-pin gp-top">DRIFT</p>`), "DRIFT", text.at[0]!.page);
  },
  180_000,
);

testIf(
  "a pin's own inline top and bottom are left as the author wrote them",
  async () => {
    // centred by default; the author's top:0 / bottom:auto puts it at its page's top
    const { print } = await onPage(`<div class="page">${lines(3)}<p class="gp-pin" style="top:0;bottom:auto">STYLEPIN</p>${lines(30, 3)}</div>`, "STYLEPIN", 1);
    // the page's top line: 180pt tall, an 18pt top margin, a 12px line
    expect(print.at[0]!.y).toBeGreaterThan(180 - 24 * PT - 12);
  },
  120_000,
);

testIf(
  "a pin at the end of a long root adds no page when the engine appends its furniture layer after it",
  async () => {
    // a footer margin box on the freed bottom edge is re-homed into the pin
    // root as a `.gp-pin-furniture` layer, which follows the pin in the DOM
    const r = await printed(
      `<div class="page">${lines(22)}<p class="gp-pin gp-bottom gp-flush">FOOTPIN</p></div>`,
      "FOOTPIN",
      `@page { @bottom-center { content: "FOLIO"; font: 9px monospace; } }`,
    );
    expect(r.pages).toBe(2);
    expect(r.at[0]!.page).toBe(2);
  },
  120_000,
);

testIf(
  "a pin written right after a full page is on the next page, in print and the preview",
  async () => {
    // 16 lines fill page 1 exactly. Edge-free pins only: a .gp-bottom pin
    // frees its page's bottom margin, which makes room for more lines there.
    for (const pin of [`<p><span class="gp-pin">EDGEPIN</span></p>`, `<p class="gp-pin">EDGEPIN</p>`]) {
      await onPage(`<div class="page">${lines(16)}${pin}${lines(20, 16)}</div>`, "EDGEPIN", 2);
    }
  },
  240_000,
);

testIf(
  "the engine adds nothing an author's selectors can see: :last-child rules and a pin inside a line are unchanged",
  async () => {
    const css = `.page > :last-child { margin-bottom: 0 } p.big { margin-bottom: 200px }`;
    const next = `<div class="page"><p>NEXT</p></div>`;
    const without = await printed(`<div class="page">${lines(20)}<p class="big">END</p></div>${next}`, "NEXT", css);
    const withPin = await printed(`<div class="page">${lines(14)}<p class="gp-pin gp-top">PIN</p>${lines(6, 14)}<p class="big">END</p></div>${next}`, "NEXT", css);
    expect(withPin.pages).toBe(without.pages);

    const line = (pin: string) => `<div class="page">${lines(3)}<p>AAAA ${pin} BBBB</p>${lines(30, 3)}</div>`;
    const a = await printed(line(`<span class="gp-pin gp-top">INL</span>`), "BBBB");
    const b = await printed(line(`<span>INL</span>`), "BBBB");
    expect(a.at[0]).toEqual(b.at[0]!);
  },
  240_000,
);

testIf(
  "a pin on a page root that fits one page prints once",
  async () => {
    const r = await printed(`<div class="page">${lines(3)}<p class="gp-pin gp-bottom">FOOTPIN</p></div>`, "FOOTPIN");
    expect(r.pages).toBe(1);
    expect(r.passes).toBe(1);
  },
  120_000,
);

testIf(
  "art opening a section that starts a new page sits on that page",
  async () => {
    const css = `section.ch { break-before: page; }`;
    for (const before of [3, 20]) {
      const body = `<style>${css}</style><div class="page">${lines(before)}<section class="ch"><p class="gp-pin gp-top">OPENER</p>${lines(20, before)}</section></div>`;
      const text = await printed(body.replace('<p class="gp-pin gp-top">OPENER</p>', "<p>OPENER</p>"), "OPENER");
      await onPage(body, "OPENER", text.at[0]!.page);
    }
  },
  240_000,
);

testIf(
  "a pin after a paragraph that runs onto the next page sits on that next page",
  async () => {
    const tail = Array.from({ length: 30 }, (_, i) => `word${i}`).join(" ");
    const body = `<div class="page">${lines(12)}<p><a href="#x">LINK</a> ${tail} ${tail}</p><p class="gp-pin gp-top">TAILPIN</p>${lines(20, 12)}</div>`;
    const end = await printed(body.replace('<p class="gp-pin gp-top">TAILPIN</p>', "<p>TAILPIN</p>"), "TAILPIN");
    await onPage(body, "TAILPIN", end.at[0]!.page);
  },
  120_000,
);
