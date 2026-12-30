// Renders one mock-up concept to images.
//
//   node docs/product/sync-and-drafts/mockups/render.mjs <concept-folder>
//
// Every <section class="frame" data-name="s1-quiet"> in <concept-folder>/index.html becomes
// <concept-folder>/<name>.png (frames give themselves a fixed pixel width and height in CSS).
// A frame with data-theme="dark" is shot with the app's dark palette (theme.css switches on
// <html data-theme="dark">). Then all frames are laid out on one contact sheet, sheet.jpg.
import { createRequire } from "node:module";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

// require() finds the Playwright installed for the machine (or the repo), wherever this file sits.
const { chromium } = createRequire(import.meta.url)("playwright");

const dir = resolve(process.argv[2]);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(join(dir, "index.html")).href);
await page.waitForTimeout(300);

const shots = [];
const count = await page.locator("section.frame").count();
for (let i = 0; i < count; i++) {
  const frame = page.locator("section.frame").nth(i);
  const name = (await frame.getAttribute("data-name")) || `f${i + 1}`;
  const dark = (await frame.getAttribute("data-theme")) === "dark";
  await page.evaluate((d) => (d ? document.documentElement.setAttribute("data-theme", "dark") : document.documentElement.removeAttribute("data-theme")), dark);
  await page.waitForTimeout(50);
  const file = join(dir, `${name}.png`);
  await frame.screenshot({ path: file });
  shots.push({ name, file });
  console.log(file);
}

// Contact sheet: three frames per row, each scaled to 800 px wide, with its name above it.
const cells = shots
  .map((s) => `<figure><figcaption>${s.name}</figcaption><img src="${pathToFileURL(s.file).href}"></figure>`)
  .join("");
const sheet = await browser.newPage({ viewport: { width: 2460, height: 800 }, deviceScaleFactor: 1 });
await sheet.setContent(
  `<style>body{margin:0;padding:20px;background:#888;font:600 18px system-ui;display:grid;grid-template-columns:repeat(3,800px);gap:20px}
  figure{margin:0}figcaption{color:#fff;margin:0 0 6px}img{width:800px;display:block;background:#fff}</style>
  <h1 style="grid-column:1/-1;color:#fff;margin:0;font-size:28px">${basename(dir)}</h1>${cells}`,
);
await sheet.waitForTimeout(300);
await sheet.screenshot({ path: join(dir, "sheet.jpg"), fullPage: true, type: "jpeg", quality: 80 });
console.log(join(dir, "sheet.jpg"));
await browser.close();
