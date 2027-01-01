#!/usr/bin/env node
/**
 * desktop-screenshots.mjs — retake the screenshots in docs/desktop-guide/images/
 * from the real desktop app, so the how-to guides show the app as it is.
 *
 *   npm run screenshots            # from website/ (needs the app built, see below)
 *   xvfb-run -a node scripts/desktop-screenshots.mjs   # headless Linux / CI
 *
 * It launches the built Electron app (packages/desktop/out/ + build/) with an
 * isolated profile, opens a throwaway copy of the user guide set up to show
 * every screen at its best (a few book snippets, some version history, one
 * missing image for the Problems panel), clicks through the screens the guides
 * describe, and writes each one cropped and resized as a JPEG. Cropping and
 * resizing use Electron's own nativeImage, so nothing else is needed.
 *
 * Build the app first (from packages/desktop):
 *   bun run --cwd ../cli build:library && npx vite build && npx electron-vite build
 * and make sure Electron's binary is downloaded (node install.js in
 * node_modules/electron). The Pages workflow does both before it runs this.
 *
 * A screen that fails is reported and its committed image is left alone; the
 * script exits 1 if any did, so a broken selector is noticed.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { SIGN_IN, startServer } from "../../packages/desktop/tests/integration/git-server.mjs";

const repo = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const desktop = join(repo, "packages/desktop");
const outDir = join(repo, "docs/desktop-guide/images");
const { _electron } = createRequire(join(desktop, "package.json"))("playwright-core");

const electronBin = join(desktop, "node_modules/electron/dist/electron");
for (const [path, hint] of [
  [join(desktop, "out/main/main.js"), "build the app (see the header of this script)"],
  [join(desktop, "build/client"), "build the app (see the header of this script)"],
  [electronBin, "download Electron: node install.js in packages/desktop/node_modules/electron"],
]) {
  if (!existsSync(path)) throw new Error(`desktop-screenshots: missing ${path} — ${hint}`);
}

// ── the demo book ───────────────────────────────────────────────────────

const work = mkdtempSync(join(tmpdir(), "gp-shots-"));
const book = join(work, "Gutterpress User Guide");
const home = join(work, "home");
cpSync(join(repo, "examples/gutterpress-user-guide"), book, { recursive: true });
mkdirSync(join(book, "snippets"));
const snippets = {
  "pull-quote.md": "@section .pull-quote\n\n> {{quote}}\n\n— {{speaker}}\n\n@end-section\n",
  "chapter-opener.md": "@chapter {{number}}\n\n# {{title}}\n\n{{opening paragraph}}\n",
  "two-columns.md": "@columns 2\n\nWrite the first column here. It flows into the second column on its own.\n\n@end-columns\n",
  "tip.md": "> [!TIP]\n> {{tip}}\n",
};
for (const [name, body] of Object.entries(snippets)) writeFileSync(join(book, "snippets", name), body);

// A few versions and a second draft, so Earlier versions and Drafts have something
// to show. The fixture is test data, so plain git is fine here.
const gitAs = (name, cwd, ...args) => {
  const email = `${name.split(" ")[0].toLowerCase()}@example.com`;
  const r = spawnSync("git", args, { cwd, env: { ...process.env, GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email } });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
};
const git = (...args) => gitAs("Ada Writer", book, ...args);
/** Change `from` to `to` in a file under `dir`. */
const rewrite = (dir, file, from, to) => {
  const text = readFileSync(join(dir, file), "utf8");
  if (!text.includes(from)) throw new Error(`${file} has no "${from}"`);
  writeFileSync(join(dir, file), text.replace(from, to));
};
git("init", "-q", "-b", "main");
git("add", "-A");
git("commit", "-qm", "Start the user guide");
git("config", "user.name", "Ada Writer");
git("config", "user.email", "ada@example.com");
rewrite(book, "08-publishing.md", "When your book is built, Gutterpress can send it", "Gutterpress can send your finished book");
rewrite(book, "06-validation.md", "## ", "## First, ");
git("commit", "-qam", "Edit Publishing");
// One missing image, so the Problems panel has a problem to show.
const ch1 = join(book, "01-getting-started.md");
writeFileSync(ch1, readFileSync(ch1, "utf8").replace("## Installation", "![A map of the book](images/map.png)\n\n## Installation"));
git("commit", "-qam", "Add a map");
rewrite(book, "08-publishing.md", "Gutterpress can send your finished book", "Once your book is built, Gutterpress can send it");
git("commit", "-qam", "A clearer start for Publishing");
git("switch", "-qc", "second-edition");
rewrite(book, "02-writing-content.md", "Six heading levels map to standard HTML:", "There are six levels of heading:");
git("commit", "-qam", "Plainer words for the headings");
git("switch", "-q", "main");

// ── the app ─────────────────────────────────────────────────────────────

const W = 1440, H = 900;
const app = await _electron.launch({
  executablePath: electronBin,
  args: ["--no-sandbox", "--disable-gpu", "out/main/main.js"],
  cwd: desktop,
  env: { ...process.env, HOME: home },
  timeout: 60_000,
});
const page = await app.firstWindow();
page.setDefaultTimeout(8000);
await (await app.browserWindow(page)).evaluate((win, [w, h]) => win.setSize(w, h), [W, H]);
await page.waitForTimeout(4000);

const failures = [];
/** Screenshot the window, crop and resize it in Electron, and write a JPEG. */
async function shot(name, { crop, width } = {}) {
  await page.waitForTimeout(1200);
  const png = (await page.screenshot()).toString("base64");
  const jpeg = await app.evaluate(({ nativeImage }, [b64, c, w]) => {
    let img = nativeImage.createFromBuffer(Buffer.from(b64, "base64"));
    if (c) img = img.crop({ x: c[0], y: c[1], width: c[2], height: c[3] });
    if (w && img.getSize().width > w) img = img.resize({ width: w, quality: "best" });
    return img.toJPEG(82).toString("base64");
  }, [png, crop, width]);
  writeFileSync(join(outDir, `${name}.jpg`), Buffer.from(jpeg, "base64"));
  console.log(`  ✓ ${name}.jpg`);
}
/** One screen: run the steps, then shoot. A failure is reported, not fatal. */
async function screen(name, steps, opts) {
  try {
    await steps();
    await shot(name, opts);
  } catch (error) {
    failures.push(name);
    console.log(`  ✗ ${name}: ${error.message.split("\n")[0]}`);
  }
}
const click = (sel) => page.click(sel);
const press = (key) => page.keyboard.press(key);
const wait = (ms) => page.waitForTimeout(ms);

const CENTRE = [360, 0, 720, 560];        // a start-screen column
const DIALOG = [450, 215, 540, 470];        // the new-book wizard
const SETTINGS = [240, 0, 960, 900];        // a full-window settings page
const TALL = [240, 0, 960, 530];           // Publish

console.log("desktop-screenshots: start screen and new book");
await screen("start-screen", async () => {}, { crop: CENTRE, width: 760 });
// A fresh profile is a Reader, who has no Edit, Setup or Publish: choose Author here, so every
// screen after this one shows them. The radio by value: both role descriptions mention "Author".
await screen("settings", async () => {
  await click(".landing button:has-text('Settings')");
  await click("input[name='settings-role'][value='author']");
}, { crop: [370, 0, 700, 590], width: 700 });
// Off for the picture of Changes: with it on, the app gets and sends by itself and nothing waits.
await click("#settings-autosync");
await press("Escape");
await wait(800);
await screen("new-book-name", async () => {
  await click("button:has-text('Create a new book')");
  // The wizard needs a title before Next does anything.
  await page.fill("input[placeholder='My First Book']", "Harbor Lights");
  await page.fill("input[placeholder='Your name']", "Ada Writer");
}, { crop: DIALOG });
await screen("new-book-template", () => click("button:text-is('Next')"), { crop: DIALOG });
await screen("new-book-print", () => click("button:text-is('Next')"), { crop: DIALOG });
await press("Escape");
await wait(800);

console.log("desktop-screenshots: the workspace");
await page.fill("input[placeholder^='Search your books']", book);
await press("Enter");
await wait(10_000); // the preview paginates the whole book
await screen("workspace-edit", async () => {
  await click("button:has-text('Getting Started')");
  await wait(2500);
}, { width: 1200 });
await screen("workspace-read", async () => {
  await click("button:has-text('Read')");
  await wait(2000);
  for (let i = 0; i < 3; i++) await press("PageDown");
  await wait(1500);
}, { width: 1200 });
await click("button:has-text('Edit')");
await wait(2000);
await screen("left-panel-files", () => click("button:has-text('Files')"), { crop: [0, 0, 640, 500] });
await click("button:has-text('TOC')");
await screen("problems-panel", async () => {
  await click("[aria-label^='Problems']");
  await wait(1500);
}, { width: 1200 });
await press("Escape");
await screen("snippet-picker", async () => {
  await press("Control+Shift+S");
  await wait(1200);
}, { width: 1200 });
await screen("snippet-fill", async () => {
  await page.fill("input[placeholder^='Search snippets']", "quote");
  await press("Enter");
  await wait(1000);
}, { width: 1200 });
await press("Escape");
await press("Escape");
await wait(600);

console.log("desktop-screenshots: Book setup");
await screen("book-settings-details", async () => {
  await click("[aria-label='Book setup']");
  await wait(1500);
}, { crop: SETTINGS, width: 960 });
// Further down the Book tab: the page size and the margins.
await screen("book-settings-page", async () => {
  await page.locator("#details-margin-outside").scrollIntoViewIfNeeded();
  await wait(600);
}, { crop: SETTINGS, width: 960 });
// The demo book lists no extensions, so choose a look: Look then shows the
// look's six settings beside the sample page. Extensions then adds an extra
// to the list and searches npm, and Advanced shows the stylesheets above every
// design setting.
await screen("book-settings-design", async () => {
  await click("[role=tab]:has-text('Look')");
  await click("input[name='book-look'][value='clean-book']");
  await wait(2500); // a choice is written once it stops changing
  await page.locator(".app-view :text('Choose a look')").first().scrollIntoViewIfNeeded();
}, { crop: SETTINGS, width: 960 });
await screen("book-settings-extensions", async () => {
  await click("[role=tab]:has-text('Extensions')");
  await click("button[aria-label='Add Highlight']");
  await wait(1500);
}, { crop: SETTINGS, width: 960 });
// npm answers over the network, so this screen needs the internet.
await screen("extensions-search", async () => {
  await page.fill("#search-npm", "emoji");
  await press("Enter");
  await wait(6000);
  await page.locator("h4:has-text('Find one on npm')").evaluate((el) => el.scrollIntoView({ block: "start" }));
}, { crop: SETTINGS, width: 960 });
await screen("book-settings-advanced", () => click("[role=tab]:has-text('Advanced')"), { crop: SETTINGS, width: 960 });
// Take both out again, so the preview in the shots below is unchanged. A
// removed row takes the focus with it, so close with the X, not Esc.
await click("[role=tab]:has-text('Extensions')");
await click("[aria-label='Remove Highlight']");
await click("[aria-label='Remove Clean book']");
await wait(1500);
await click("[aria-label='Close this screen']");
await wait(800);

console.log("desktop-screenshots: publishing and versions");
await screen("publish-targets", async () => {
  await click("button:has-text('Publish')");
  await wait(1500);
  await click(".add-row:has-text('DriveThruRPG (print)') button");
  await wait(1000);
}, { crop: TALL, width: 960 });
await press("Escape");
await wait(800);
await screen("online-copy", async () => {
  await click("[aria-label='Book setup']");
  await click("[role=tab]:has-text('Online')");
  await wait(2000);
}, { crop: [150, 0, 1140, 300], width: 960 });
await click("[aria-label='Close this screen']");
await wait(800);
await screen("drafts", async () => {
  await click(".draft-toggle");
  await click("button:text-is('Manage drafts')");
}, { crop: [0, 0, 1140, 400], width: 960 });
await screen("earlier-versions", async () => {
  await click(".changes-screen [role=tab]:has-text('Earlier versions')");
  await click(".changes-screen .version:has-text('Edit Publishing')");
  await click(".changes-screen .files .cs-row:has-text('08-publishing.md')");
  await wait(1000); // the comparison
}, { width: 1200 });
await press("Escape");

// Changes needs an online copy: one served from this computer, which Grace has
// changed, and a change of Ada's own. Opening the book again finds it.
const online = join(work, "harbor-lights.git");
const grace = join(work, "grace");
const server = startServer(work);
await screen("changes", async () => {
  gitAs("Ada Writer", work, "clone", "-q", "--bare", book, online);
  git("-C", online, "config", "http.receivepack", "true");
  gitAs("Grace Editor", work, "clone", "-q", online, grace);
  await server.open(0);
  const url = `http://127.0.0.1:${server.port}/harbor-lights.git`;
  git("remote", "add", "origin", url);
  git("fetch", "-q", online, "+refs/heads/*:refs/remotes/origin/*");
  rewrite(grace, "03-visual-elements.md", "# ", "# More ");
  gitAs("Grace Editor", grace, "commit", "-qam", "A new title");
  gitAs("Grace Editor", grace, "push", "-q");
  rewrite(book, "08-publishing.md", "without leaving the app.", "without leaving Gutterpress.");
  await page.evaluate((body) => fetch("/api/remote/connect-generic-host", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), { ...SIGN_IN, host: url, repoUrl: url });
  await click("[aria-label='Books — open the start screen']");
  await page.fill("input[placeholder^='Search your books']", book);
  await press("Enter");
  await wait(8000);
  await click(".status-control");
  await click(".changes-screen .cs-row:has-text('08-publishing.md')");
  await wait(1500); // the comparison
}, { width: 1200 });

await app.close();
await server.close();
rmSync(work, { recursive: true, force: true });
if (failures.length) {
  console.error(`desktop-screenshots: ${failures.length} screen(s) failed, their images left as they were: ${failures.join(", ")}`);
  process.exit(1);
}
console.log(`desktop-screenshots: done → ${outDir}`);
