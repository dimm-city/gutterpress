#!/usr/bin/env node
/**
 * Problems panel (#28) end-to-end check, driven over raw CDP (launch pattern
 * xvfb when headless, throwaway HOME,
 * --remote-debugging-port).
 *
 * What it verifies against the BUILT app (out/main/main.js or a packaged exe):
 *   1. Opens a temp COPY of the multichapter fixture seeded with three
 *      deliberate lint findings: a broken local image ref (warning,
 *      source.links.local-refs) and a `filter:` declaration in a CSS file
 *      (warning, source.stylelint / printsafe risky-props), and oversized art.
 *   2. After the preview renders, the toolbar Problems button shows counts.
 *   3. Opening the panel lists source and image findings (file, line, message), in a row of
 *      its own between the workspace and the status bar (never over either, #307).
 *      Keyboard: opening moves focus into the list, Escape closes it and puts
 *      focus back on the toggle, Enter on the toggle re-opens it (#307).
 *   3a. The window title ends "— Gutterpress v<version>".
 *   3b. No frame box (app root, panel region, workspace, panes, side panel)
 *      moves when any element is scrolled into view: they clip, so a focused
 *      descendant cannot slide the panels under the toolbar.
 *   4. Clicking the broken-ref entry opens the editor on 01-alpha.md with the
 *      offending line scrolled into view.
 *   4b. Hovering that line shows its tooltip a line clear of it; clicking its
 *      gutter marker opens a popup above the line (not covering it) whose
 *      "Skip this check on this line" inserts the skip comment above it; saved,
 *      the line's marker goes (then undone and saved back).
 *   5. At 700px window width the toolbar still has zero pairwise overlaps
 *      (getBoundingClientRect audit of every visible toolbar control), and the
 *      status bar still shows its indicator (a pill keeps its words) and the Problems badge (#316),
 *      its controls read Books, the indicator, then settings and help, left to right,
 *      none overlapping or spilling past the bar, and the left-panel drawer
 *      stops at the status bar's top edge (#307).
 *
 * Screenshots: <os tmpdir>/problems-panel-{wide,narrow}.png.
 * Prints the audit JSON for the report.
 *
 * Usage: node tests/integration/problems-panel.pw.mjs [exe-or-main-js] [fixture-dir]
 * Exit 0 on pass, 1 on fail.
 */
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, existsSync, appendFileSync, writeFileSync, readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const desktopDir = resolve(here, "..", "..");
const require_ = createRequire(join(desktopDir, "package.json"));
const PORT = 9800 + Math.floor(Math.random() * 150);

const log = (m) => console.log(`[problems-panel] ${m}`);
let child = null;
let fakeHome = null;
let bookDir = null;
let cleaned = false;
function cleanup() {
  if (cleaned) return;
  cleaned = true;
  // POSIX: signal the whole detached process group. Windows: no process
  // groups / negative PIDs — kill the direct child instead.
  // SIGKILL, not SIGTERM: Electron does not reliably die on SIGTERM — Chromium
  // begins a graceful shutdown that outlives this script, so the app survives the
  // run. Measured on CI, a 10-run leg left exactly 10 orphan Electrons, and every
  // leaked instance kept competing for the runner (see the diagnosis in
  // editor-opens-with-content.pw.mjs's header). SIGKILL cannot be caught, so the
  // process group actually ends.
  try { process.kill(-child.pid, "SIGKILL"); } catch { try { child?.kill("SIGKILL"); } catch {} }
  // Throwaway dirs created BY THIS SCRIPT via mkdtemp — safe to remove.
  try { if (fakeHome) rmSync(fakeHome, { recursive: true, force: true }); } catch {}
  try { if (bookDir) rmSync(bookDir, { recursive: true, force: true }); } catch {}
}
const fail = (m) => {
  console.error(`[problems-panel] FAIL: ${m}`);
  cleanup();
  process.exit(1);
};
process.on("exit", cleanup);
process.on("SIGINT", () => { cleanup(); process.exit(130); });

// ── 1. fixture copy with deliberate lint findings ───────────────────────────
const [, , exeArg, fixtureArg] = process.argv;
const srcFixture = resolve(fixtureArg ?? join(here, "fixtures", "multichapter"));
if (!existsSync(srcFixture)) fail(`fixture not found: ${srcFixture}`);
 bookDir = mkdtempSync(join(tmpdir(), "gutterpress-problems-fixture-"));
cpSync(srcFixture, bookDir, { recursive: true });
// Error: local image reference that does not exist on disk (source.links.local-refs).
// A blank line first: the fixture has no final newline, and the image must be
// a block of its own for the marker popup to offer its skip action (7b).
appendFileSync(join(bookDir, "01-alpha.md"), "\n\n![Missing art](./missing-art.png)\n");
// Asset warnings must appear during editing, before any PDF or publish run.
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
writeFileSync(join(bookDir, "large-art.png"), Buffer.concat([png, Buffer.alloc(11_000_000)]));
appendFileSync(join(bookDir, "01-alpha.md"), "\n![Large art](./large-art.png)\n");
// Warning: risky print property (source.stylelint → printsafe/no-risky-print-effects).
// The CSS lint runs over the manifest's `styles` list, so add extra.css to the
// EXISTING styles array — appending a new `styles:` key would produce a
// duplicate YAML key which breaks manifest parsing.
writeFileSync(join(bookDir, "extra.css"), "h1 {\n  filter: blur(1px);\n}\n");
const manifestPath = join(bookDir, "manifest.yaml");
const manifest = readFileSync(manifestPath, "utf8");
writeFileSync(manifestPath, manifest.replace(/^(styles:.*\n(?:  - .*\n)*)/m, "$1  - extra.css\n"));
log(`seeded fixture: ${bookDir}`);

// ── 2. launch the built app ─────────────────────────────────────────────────
const target = exeArg ? resolve(exeArg) : join(desktopDir, "out", "main", "main.js");
if (!existsSync(target)) fail(`no ${target} — run \`npm run build && npm run electron:build\` first`);
const isMainJs = target.endsWith(".js");
const electronBin = isMainJs ? require_("electron") : target;
 fakeHome = mkdtempSync(join(tmpdir(), "gutterpress-problems-home-"));
// The drive edits, so it runs as an author (the app defaults to a reader, who
// has no editor and so no Problems badge).
const userDataDir = join(fakeHome, "user-data");
mkdirSync(userDataDir, { recursive: true });
writeFileSync(join(userDataDir, "app-settings.json"), JSON.stringify({ workspace: { role: "author" } }));
const appArgv = [...(isMainJs ? [target] : []), `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`, "--no-sandbox"];

// xvfb is a Linux-only headless fallback; Windows/macOS never have DISPLAY.
const useXvfb = process.platform === "linux" && !process.env.DISPLAY;
const cmd = useXvfb ? "xvfb-run" : electronBin;
const cmdArgs = useXvfb ? ["-a", "-s", "-screen 0 1600x1000x24", electronBin, ...appArgv] : appArgv;
log(`launching: ${cmd} ${cmdArgs.join(" ")} (HOME=${fakeHome}${useXvfb ? ", via xvfb-run" : ""})`);
child = spawn(cmd, cmdArgs, {
  cwd: desktopDir,
  detached: true,
  stdio: ["ignore", "pipe", "pipe"],
  env: {
    ...process.env,
    HOME: fakeHome,
    XDG_CONFIG_HOME: join(fakeHome, ".config"),
    XDG_CACHE_HOME: join(fakeHome, ".cache"),
    XDG_DATA_HOME: join(fakeHome, ".local", "share"),
    ELECTRON_DISABLE_GPU: "1",
  },
});
child.stdout.on("data", () => {});
child.stderr.on("data", () => {});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── 3. CDP attach ────────────────────────────────────────────────────────────
async function getWsUrl() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await r.json();
      const page = list.find((t) => t.type === "page" && String(t.url).startsWith("app://"));
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(1000);
  }
  fail("CDP endpoint / app:// page target never appeared (60s)");
}
// Node < 22 has no global WebSocket (the CI runner's setup-node is 20) — fall
// back to playwright-core's bundled `ws` client, which mirrors the browser
// onopen/onmessage/onerror surface.
const WebSocketImpl =
  globalThis.WebSocket ?? require_("playwright-core/lib/utilsBundle").ws;
const ws = new WebSocketImpl(await getWsUrl());
let msgId = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(String(ev.data));
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
};
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
function send(method, params = {}) {
  return new Promise((res) => {
    const id = ++msgId;
    pending.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evalJs(expression) {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) {
    fail(`page eval threw: ${JSON.stringify(r.result.exceptionDetails).slice(0, 400)}`);
  }
  return r.result?.result?.value;
}
async function screenshot(file) {
  const r = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(file, Buffer.from(r.result.data, "base64"));
  log(`screenshot: ${file}`);
}
// A real key press through CDP (not a synthetic DOM event), so a focused
// button activates on Enter the way it does for a person at the keyboard.
const KEYS = {
  Enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
  Escape: { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 },
};
async function press(name) {
  const { text, ...k } = KEYS[name];
  await send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", text, ...k });
  await send("Input.dispatchKeyEvent", { type: "keyUp", ...k });
}
await send("Page.bringToFront");

// ── 4. open the seeded fixture via the left panel Books tab ──────────────────
let spaReady = false;
for (let i = 0; i < 60; i++) {
  if (await evalJs(`!!document.querySelector('button[aria-label="Toggle left panel"]')`)) { spaReady = true; break; }
  await sleep(1000);
}
if (!spaReady) fail("SPA never became interactive (left panel toggle not found in 60s)");

// Wait for the Books tab to auto-open (it opens when no book is loaded)
let panelReady = false;
for (let i = 0; i < 20; i++) {
  const hasInput = await evalJs(`!!document.querySelector('.projects-body .location-input')`);
  if (hasInput) { panelReady = true; break; }
  await sleep(500);
}
if (!panelReady) {
  await evalJs(`document.querySelector('button[aria-label="Toggle left panel"]').click(); true`);
  await sleep(500);
  await evalJs(`(() => {
    const tabs = [...document.querySelectorAll('.panel-tab')];
    const t = tabs.find(b => b.textContent.trim().toUpperCase().includes('BOOKS'));
    if (t) t.click();
    return !!t;
  })()`);
  await sleep(300);
}

await evalJs(`(async () => {
  const inp = document.querySelector('.projects-body .location-input');
  if (!inp) return false;
  inp.focus();
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(inp, ${JSON.stringify(bookDir)});
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 200));
  inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  return true;
})()`);
log("books panel driven; waiting for book to open…");

// Wait for the Contents outline to populate — same signal the editor-dropdown-sync
// test uses (120s). This fires once markdown-it has parsed the files and the
// outline is built, long before full viewer layout completes.
let projectOpen = false;
for (let i = 0; i < 120; i++) {
  const open = await evalJs(`!!(document.querySelector('.toc-item') || document.querySelector('.file-item'))`);
  if (open) { projectOpen = true; break; }
  await sleep(1000);
}
if (!projectOpen) fail("project never opened — no TOC items or file items appeared (120s)");
log("project opened");

// ── 5. counts on the problems strip ──────────────────────────────────────────
// The strip sits on the editor toolbar (problems are an editing concern) and
// shows error/warning counts without a dedicated badge element. It is a
// button only while there is something to list (#307) — a clean project shows
// the same badge, inert — so it appears with the counts.
//
// Those counts are downstream of the FIRST FULL RENDER, not of the project-open
// gate above: the app calls refreshProblems() from its renderingComplete
// handler, while that gate fires as soon as the sources are parsed (measured on
// a green CI run: ~9s after "project opened"). Budget it like the project-open
// gate above, since it waits on the same pipeline, and report what the strip
// actually showed on the way out: a render that never finished, a lint that
// errored, and a lint that found nothing must be distinguishable, and only one
// of the three is fixed by waiting longer.
const readStrip = () => evalJs(`(() => {
  const strip = document.querySelector('.toggle-strip');
  if (!strip) return { strip: false };
  return {
    strip: true,
    errs: strip.querySelector('.error-count')?.textContent?.trim() ?? null,
    warns: strip.querySelector('.warning-count')?.textContent?.trim() ?? null,
    status: /couldn't check/.test(strip.getAttribute('aria-label') ?? '') ? "Couldn't check" : null,
    stillRendering: !!document.querySelector('.region.overlay .layer'),
  };
})()`);
const hasCounts = (s) => !!(s?.errs || s?.warns);
let stripCounts = await readStrip();
const stripDeadline = Date.now() + 120000;
// "Couldn't check" is lint reporting its own failure: the counts are never
// coming, so sitting out the budget would only delay the same verdict.
while (!hasCounts(stripCounts) && stripCounts?.status !== "Couldn't check" && Date.now() < stripDeadline) {
  await sleep(500);
  stripCounts = await readStrip();
}
if (!hasCounts(stripCounts)) {
  fail(`problems strip never showed error/warning counts — last strip state ${JSON.stringify(stripCounts)}`);
}
log(`strip counts: ${JSON.stringify(stripCounts)}`);

// ── 6. open the panel; verify the seeded findings render ───────────────────────────
await evalJs(`document.querySelector('.toggle-strip').click(); true`);
await sleep(500);
const panel = await evalJs(`(() => {
  const panel = document.querySelector('.problems-panel');
  if (!panel) return null;
  return {
    headerCounts: panel.querySelector('.panel-counts')?.innerText ?? "",
    groups: [...panel.querySelectorAll('.group')].map((g) => ({
      file: g.querySelector('.group-file-name')?.textContent,
      entries: [...g.querySelectorAll('.entry')].map((e) => ({
        message: e.querySelector('.entry-message')?.textContent,
        source: e.querySelector('.entry-source')?.textContent,
        line: e.querySelector('.entry-line')?.textContent,
        severity: e.querySelector('.entry-severity')?.className ?? "",
      })),
    })),
  };
})()`);
if (!panel) fail("problems panel did not open");
log(`panel contents: ${JSON.stringify(panel, null, 2)}`);
const allEntries = panel.groups.flatMap((g) => g.entries.map((e) => ({ ...e, file: g.file })));
const brokenRef = allEntries.find((e) => (e.message ?? "").includes("missing-art.png"));
if (!brokenRef) fail("broken local-ref finding not listed");
if (brokenRef.file !== "01-alpha.md") fail(`broken-ref grouped under ${brokenRef.file}, expected 01-alpha.md`);
// A missing IMAGE is a warning, not an error, and deliberately so: the
// asset planner substitutes a loud magenta placeholder, so the build still
// produces a book (checks/source/local-refs.ts — `kind === "image" ?
// "warning" : "error"`). A missing link has no such fallback and stays an
// error. This assertion read `sev-error` and had been failing ever since,
// unnoticed because no workflow ran this drive.
if (!/warning/.test(brokenRef.severity)) fail(`broken-ref severity class ${brokenRef.severity}, expected sev-warning`);
const risky = allEntries.find((e) => (e.message ?? "").includes("filter"));
if (!risky) fail("risky print-property (filter) finding not listed");
if (risky.file !== "extra.css") fail(`risky finding grouped under ${risky.file}, expected extra.css`);
if (!/warning/.test(risky.severity)) fail(`risky severity class ${risky.severity}, expected sev-warning`);
const largeArt = allEntries.find((e) => e.source === "Image file size");
if (!largeArt || largeArt.file !== "large-art.png" || !/warning/.test(largeArt.severity)) {
  fail(`live asset warning missing or misplaced: ${JSON.stringify(largeArt)}`);
}
const pdfNotice = await evalJs(`document.querySelector('.pdf-checks-note')?.textContent ?? ''`);
if (!/Run print checks.*ink coverage.*Nothing is sent/s.test(pdfNotice)) fail(`Direct print checks not offered: ${pdfNotice}`);
log("source and live image findings listed with correct file/severity; PDF check scope explained");
// The list lives at the bottom of the editor pane, in normal flow: inside the
// editor's column, never over the preview, never over the status bar (#307).
const rows = await evalJs(`(() => {
  const body = document.querySelector('.problems-panel .panel-body').getBoundingClientRect();
  const editor = document.querySelector('.editor-pane').getBoundingClientRect();
  const preview = document.querySelector('.preview-pane')?.getBoundingClientRect() ?? null;
  return {
    bodyLeft: body.left, bodyRight: body.right, bodyTop: body.top, bodyBottom: body.bottom,
    editorLeft: editor.left, editorRight: editor.right, editorBottom: editor.bottom,
    previewLeft: preview?.left ?? null,
    barTop: document.querySelector('.status-bar').getBoundingClientRect().top,
  };
})()`);
if (rows.bodyLeft < rows.editorLeft - 1 || rows.bodyRight > rows.editorRight + 1) {
  fail(`problems list is not inside the editor pane: ${JSON.stringify(rows)}`);
}
if (rows.previewLeft !== null && rows.bodyRight > rows.previewLeft + 1) {
  fail(`problems list covers the preview: ${JSON.stringify(rows)}`);
}
if (rows.bodyBottom > rows.barTop + 1) {
  fail(`problems list overlaps the status bar: list bottom ${rows.bodyBottom} > bar top ${rows.barTop}`);
}
log(`list sits inside the editor pane: ${JSON.stringify(rows)}`);
// #307 keyboard access: the list comes BEFORE the bar in the DOM, so a keyboard
// user who opens it from the toggle could not Tab into it. Opening therefore
// moves focus into the list, and Escape from inside closes it and hands focus
// back to the toggle (the way the editor toolbar's popups behave).
const focusState = () => evalJs(`(() => {
  const toggle = document.querySelector('.toggle-strip');
  const list = document.getElementById('problems-body');
  return {
    expanded: toggle?.getAttribute('aria-expanded') ?? null,
    inList: !!list && list.contains(document.activeElement),
    onToggle: !!toggle && document.activeElement === toggle,
    active: (document.activeElement?.className ?? '').toString().slice(0, 60),
  };
})()`);
let keyboard = await focusState();
// The click that opened the list above must already have put focus inside it.
if (keyboard.expanded !== "true" || !keyboard.inList) {
  fail(`opening the list did not move focus into it: ${JSON.stringify(keyboard)}`);
}
await press("Escape");
await sleep(300);
keyboard = await focusState();
if (keyboard.expanded !== "false" || !keyboard.onToggle) {
  fail(`Escape did not close the list and return focus to the toggle: ${JSON.stringify(keyboard)}`);
}
await press("Enter"); // focus is on the toggle: re-open it the way a keyboard user does
await sleep(500);
keyboard = await focusState();
if (keyboard.expanded !== "true" || !keyboard.inList) {
  fail(`Enter on the toggle did not open the list with focus inside: ${JSON.stringify(keyboard)}`);
}
log("keyboard: opening puts focus in the list; Escape closes it back to the toggle");
await screenshot(join(tmpdir(), "problems-panel-wide.png"));

// ── 6b. no part of the frame can be scrolled out of place ────────────────────
// A frame box with `overflow: hidden` is still a scroll container: scrolling to
// a descendant (a focused row, a screen-reader-only label) scrolled it, sliding
// the panels under the toolbar and leaving a gap above the status bar. Scroll
// every element into view; no hidden-overflow ancestor may move.
const scrolledFrames = await evalJs(`(() => {
  const moved = {};
  for (const el of document.querySelectorAll('.app-root *')) {
    el.scrollIntoView({ block: 'end', inline: 'end' });
    for (let a = el.parentElement; a; a = a.parentElement) {
      if ((a.scrollTop || a.scrollLeft) && getComputedStyle(a).overflowY === 'hidden') {
        moved[a.className] = el.tagName.toLowerCase() + '.' + el.className;
        a.scrollTop = 0;
        a.scrollLeft = 0;
      }
    }
  }
  return moved;
})()`);
if (Object.keys(scrolledFrames).length > 0) fail(`frame boxes scrolled by a descendant: ${JSON.stringify(scrolledFrames)}`);
log("no frame box can be scrolled by a descendant");

// The window title names the book and the app's version.
const appVersion = JSON.parse(readFileSync(join(desktopDir, "package.json"), "utf8")).version;
const title = await evalJs("document.title");
if (!title.endsWith(` — Gutterpress v${appVersion}`)) fail(`window title lacks the version: ${JSON.stringify(title)}`);
log(`window title: ${title}`);

// ── 7. click the broken-ref entry → editor opens 01-alpha.md at the line ────
await evalJs(`(() => {
  const entry = [...document.querySelectorAll('.problems-panel .entry')]
    .find((e) => e.textContent.includes('missing-art.png'));
  entry.click();
  return true;
})()`);
let editorState = null;
for (let i = 0; i < 30; i++) {
  editorState = await evalJs(`(() => {
    const cm = document.querySelector('.cm-editor');
    if (!cm) return null;
    const selected = document.querySelector('.file-tree [aria-current="true"]')?.textContent?.trim() ?? null;
    const lineVisible = [...cm.querySelectorAll('.cm-line')].some((l) => l.textContent.includes('missing-art'));
    return { selected, lineVisible };
  })()`);
  if (editorState?.lineVisible) break;
  await sleep(1000);
}
if (!editorState) fail("editor never opened after clicking the problem entry");
if (!(editorState.selected ?? "").includes("01-alpha.md")) {
  fail(`editor opened the wrong file: ${JSON.stringify(editorState.selected)}`);
}
if (!editorState.lineVisible) fail("offending line not scrolled into view in the editor");
log(`click-through OK: editor on ${editorState.selected}, line visible`);

// ── 7b. hovering the line shows its tooltip a line clear of it; a click on its
// marker opens a popup above the line (clear of it) with the skip action, which
// inserts the skip comment above the line. Undone afterwards, so the file is
// unchanged. ──
async function mouse(type, x, y) {
  await send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 });
}
async function click(x, y) {
  await mouse("mouseMoved", x, y);
  await mouse("mousePressed", x, y);
  await mouse("mouseReleased", x, y);
}
const markerGeom = await evalJs(`(() => {
  const line = [...document.querySelectorAll('.cm-line')].find((l) => l.textContent.includes('missing-art'));
  const r = line.getBoundingClientRect();
  const marker = [...document.querySelectorAll('.cm-gutter-lint .cm-lint-marker')]
    .find((m) => { const mr = m.getBoundingClientRect(); return mr.top < r.bottom && mr.bottom > r.top; });
  if (!marker) return null;
  const mr = marker.getBoundingClientRect();
  const next = line.nextElementSibling?.getBoundingClientRect();
  const prev = line.previousElementSibling?.getBoundingClientRect();
  // Hover over a character, near its top: CodeMirror opens a hover tooltip only
  // inside the box it measures for the character, which sits a few pixels above
  // the glyph the browser draws.
  const textNode = document.createTreeWalker(line, NodeFilter.SHOW_TEXT).nextNode();
  const range = document.createRange();
  range.setStart(textNode, 1);
  range.setEnd(textNode, 2);
  const text = range.getBoundingClientRect();
  return { lineTop: r.top, nextBottom: next?.bottom ?? r.bottom, prevTop: prev?.top ?? r.top, lineX: text.left + text.width / 2, lineY: text.top + 3, mx: mr.left + mr.width / 2, my: mr.top + mr.height / 2 };
})()`);
if (!markerGeom) fail("no problem marker beside the missing-art line");
// Move across the text as a pointer does: CodeMirror shows a hover tooltip
// once the pointer has rested over the text after moving there.
for (let step = 0; step <= 6; step++) {
  await mouse("mouseMoved", markerGeom.lineX + 60 - step * 10, markerGeom.lineY - 60 + step * 10);
  await sleep(40);
}
// The tooltip closes when the diagnostics are replaced (a Problems refresh),
// so look for it while the pointer rests, not at one instant.
let hoverTip = null;
for (let i = 0; i < 40 && !hoverTip; i++) {
  await sleep(100);
  hoverTip = await evalJs(`(() => { const t = document.querySelector('.cm-tooltip-lint')?.closest('.cm-tooltip'); if (!t) return null; const r = t.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; })()`);
}
if (!hoverTip) fail("hovering a problem line shows no tooltip");
const below = hoverTip.top >= markerGeom.lineTop;
if (below ? hoverTip.top < markerGeom.nextBottom - 1 : hoverTip.bottom > markerGeom.prevTop + 1) {
  fail(`the hover tooltip covers the line next to the problem: ${JSON.stringify({ hoverTip, markerGeom })}`);
}
await mouse("mouseMoved", markerGeom.mx + 400, 5);
await sleep(300);
await click(markerGeom.mx, markerGeom.my);
await sleep(300);
const popup = await evalJs(`(() => {
  const p = document.querySelector('.cm-gp-problem-popup');
  if (!p) return null;
  const b = [...p.querySelectorAll('button')].find((x) => x.textContent === 'Skip this check on this line');
  const br = b?.getBoundingClientRect();
  return { bottom: p.getBoundingClientRect().bottom, text: p.textContent, button: br ? { x: br.left + br.width / 2, y: br.top + br.height / 2 } : null };
})()`);
if (!popup) fail("clicking the problem marker opened no popup");
if (popup.bottom > markerGeom.lineTop) fail(`the popup covers its line (popup bottom ${popup.bottom}, line top ${markerGeom.lineTop})`);
if (!popup.button) fail(`the popup offers no skip action: ${popup.text}`);
await click(popup.button.x, popup.button.y);
await sleep(300);
const afterSkip = await evalJs(`(() => {
  const lines = [...document.querySelectorAll('.cm-line')].map((l) => l.textContent);
  const i = lines.findIndex((t) => t.includes('missing-art'));
  return { above: lines[i - 1] ?? null, popupOpen: !!document.querySelector('.cm-gp-problem-popup') };
})()`);
if (!/^<!-- gp-check-disable-next-line \S+ -->$/.test(afterSkip.above ?? "")) fail(`skip did not insert the comment above the line: ${JSON.stringify(afterSkip)}`);
if (afterSkip.popupOpen) fail("the popup stayed open after its action");
async function ctrl(key) {
  const code = `Key${key.toUpperCase()}`;
  const vk = key.toUpperCase().charCodeAt(0);
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code, windowsVirtualKeyCode: vk, modifiers: 2 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk, modifiers: 2 });
}
const markerOnLine = `(() => {
  const line = [...document.querySelectorAll('.cm-line')].find((l) => l.textContent.includes('missing-art'));
  const r = line.getBoundingClientRect();
  return [...document.querySelectorAll('.cm-gutter-lint .cm-lint-marker')]
    .some((m) => { const mr = m.getBoundingClientRect(); return mr.top < r.bottom && mr.bottom > r.top; });
})()`;
// Saved, the next Problems refresh drops the skipped finding, and its marker goes.
await ctrl("s");
let skipped = false;
for (let i = 0; i < 30 && !skipped; i++) {
  await sleep(1000);
  skipped = !(await evalJs(markerOnLine));
}
if (!skipped) fail("after saving the skip comment, the line still has its problem marker");
await ctrl("z");
await sleep(300);
await ctrl("s");
if (await evalJs(`[...document.querySelectorAll('.cm-line')].some((l) => l.textContent.includes('gp-check-disable-next-line'))`)) fail("undo did not remove the skip comment");
log(`marker popup OK: above its line, skip inserted ${afterSkip.above}, and once saved the marker went`);

// Close the problems panel before doing toolbar audit (panel overlays at 700px)
await evalJs(`(() => {
  const strip = document.querySelector('.toggle-strip[aria-expanded="true"]');
  if (strip) strip.click();
  return true;
})()`);
await sleep(300);

// ── 8. 700px toolbar overlap audit ───────────────────────────────────────────
// Close any open dropdown menus before auditing so menu panel items don't
// contribute false overlap readings against each other.
await evalJs(`(() => {
  document.querySelectorAll('details[open]').forEach((d) => { d.open = false; });
  return true;
})()`);
await sleep(200);
// Emulate a 700px-wide layout viewport — the toolbar uses container queries
// keyed to its own inline size, which tracks the layout viewport width here.
await send("Emulation.setDeviceMetricsOverride", {
  width: 700,
  height: 900,
  deviceScaleFactor: 1,
  mobile: false,
});
await sleep(1500);
const audit = await evalJs(`(() => {
  const els = [...document.querySelectorAll('.toolbar button, .toolbar select, .toolbar summary, .toolbar .doc-title, .toolbar .path')]
    .filter((el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      // Exclude elements inside open menu panels (dropdown items overlap by design)
      if (el.closest('.menu-panel')) return false;
      return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
    });
  const rects = els.map((el) => ({
    label: (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent.trim()).slice(0, 40),
    rect: (({ left, right, top, bottom, width }) => ({ left, right, top, bottom, width }))(el.getBoundingClientRect()),
  }));
  const overlaps = [];
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i].rect, b = rects[j].rect;
      // Skip containment (menu summary inside details, nested groups).
      if (els[i].contains(els[j]) || els[j].contains(els[i])) continue;
      const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (x > 1 && y > 1) overlaps.push({ a: rects[i].label, b: rects[j].label, x: +x.toFixed(1), y: +y.toFixed(1) });
    }
  }
  const tb = document.querySelector('.toolbar').getBoundingClientRect();
  const overflow = rects.filter((r) => r.rect.right > tb.right + 1 || r.rect.left < tb.left - 1).map((r) => r.label);
  return { viewport: window.innerWidth, controls: rects.length, overlaps, overflow, rects };
})()`);
console.log(`[problems-panel] 700px toolbar audit: ${JSON.stringify({ viewport: audit.viewport, controls: audit.controls, overlaps: audit.overlaps, overflow: audit.overflow }, null, 2)}`);
console.log(`[problems-panel] 700px rects: ${JSON.stringify(audit.rects)}`);
if (audit.overlaps.length > 0) fail(`toolbar overlaps at 700px: ${JSON.stringify(audit.overlaps)}`);
if (audit.overflow.length > 0) fail(`toolbar controls overflow at 700px: ${JSON.stringify(audit.overflow)}`);
await screenshot(join(tmpdir(), "problems-panel-narrow.png"));

// Below 820px the editor is a tab; the save state and the Problems badge live
// on its toolbar, so bring the Markdown tab forward first.
await evalJs(`document.querySelector('#mobile-tab-markdown')?.click(); true`);
await sleep(600);

// ── 9. #316: the indicator keeps its words at 700px ──────────────────────────
// The indicator in the status bar: a pill must not collapse to a bare icon at this
// width (the quiet cloud has no words, only its tooltip); the Problems control on the editor toolbar is a compact
// badge (icon + count, no text label) with an accessible name that carries the
// breakdown.
const bar = await evalJs(`(() => {
  const shown = (sel) => {
    const el = document.querySelector(sel);
    return !!el && el.getClientRects().length > 0 && getComputedStyle(el).display !== 'none';
  };
  return {
    indicator: shown('.status-bar .online-indicator'),
    indicatorState: document.querySelector('.status-bar .online-indicator')?.dataset.state ?? null,
    indicatorTitle: document.querySelector('.status-bar .online-indicator')?.title ?? '',
    pillText: document.querySelector('.status-bar .online-indicator .text')?.textContent?.trim() ?? null,
    pillTextShown: !document.querySelector('.status-bar .online-indicator .text') || shown('.status-bar .online-indicator .text'),
    stripShown: shown('.toggle-strip'),
    stripCountShown: shown('.toggle-strip .error-count, .toggle-strip .warning-count'),
    stripHasText: /problems/i.test(document.querySelector('.toggle-strip')?.textContent ?? ''),
    stripLabel: document.querySelector('.toggle-strip')?.getAttribute('aria-label') ?? null,
  };
})()`);
console.log(`[problems-panel] 700px indicator + Problems badge: ${JSON.stringify(bar)}`);
if (!bar.indicator || !bar.indicatorTitle || !bar.pillTextShown || (bar.indicatorState !== 'quiet' && !bar.pillText)) fail(`the indicator (or its pill's words) is not visible at 700px: ${JSON.stringify(bar)}`);
if (!bar.stripShown || !bar.stripCountShown) fail(`Problems badge (icon + count) is not visible at 700px: ${JSON.stringify(bar)}`);
if (bar.stripHasText) fail(`Problems badge should carry no visible text label: ${JSON.stringify(bar)}`);
if (!/^Problems: .*(error|warning)/.test(bar.stripLabel ?? "")) fail(`Problems badge accessible name is wrong: ${JSON.stringify(bar)}`);

// The status bar's own controls: Books, the indicator, then settings and
// help at the far right; none overlapping, none past the bar's edge.
const sb = await evalJs(`(() => {
  const bar = document.querySelector('.status-bar').getBoundingClientRect();
  const els = [...document.querySelectorAll('.status-bar button')].filter((b) => b.getClientRects().length > 0);
  const rects = els.map((el) => ({ label: (el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 30), r: el.getBoundingClientRect() }));
  const overlaps = [];
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      if (Math.min(rects[i].r.right, rects[j].r.right) - Math.max(rects[i].r.left, rects[j].r.left) > 1) overlaps.push([rects[i].label, rects[j].label]);
    }
  }
  return {
    labels: rects.map((x) => x.label),
    statusIndex: els.findIndex((el) => el.classList.contains('online-indicator')),
    lefts: rects.map((x) => Math.round(x.r.left)),
    overlaps,
    spill: rects.filter((x) => x.r.right > bar.right + 1 || x.r.left < bar.left - 1).map((x) => x.label),
  };
})()`);
console.log(`[problems-panel] 700px status bar: ${JSON.stringify(sb)}`);
if (sb.overlaps.length > 0 || sb.spill.length > 0) fail(`status bar controls overlap or spill at 700px: ${JSON.stringify(sb)}`);
if (!/^Books/.test(sb.labels[0]) || sb.statusIndex !== 1 || sb.labels.slice(-3).join() !== "Settings,Accounts,Help" || sb.lefts.some((x, i) => i > 0 && x <= sb.lefts[i - 1])) {
  fail(`status bar order at 700px should be Books, the indicator, Settings, Accounts, Help: ${JSON.stringify(sb)}`);
}

// ── 10. #307: at 700px the left-panel drawer overlays the workspace but stops
// at the status bar's top edge — viewport-fixed with bottom:0 it would run
// underneath the bar and hide its own footer buttons (New book).
await evalJs(`(() => {
  if (!document.querySelector('.left-panel.open')) {
    document.querySelector('button[aria-label="Toggle left panel"]').click();
  }
  return true;
})()`);
await sleep(600);
const drawer = await evalJs(`(() => {
  const panel = document.querySelector('.left-panel.open');
  if (!panel) return null;
  return {
    bottom: panel.getBoundingClientRect().bottom,
    barTop: document.querySelector('.status-bar').getBoundingClientRect().top,
  };
})()`);
if (!drawer) fail("left panel did not open at 700px");
console.log(`[problems-panel] 700px drawer: ${JSON.stringify(drawer)}`);
if (Math.abs(drawer.bottom - drawer.barTop) > 1) {
  fail(`left-panel drawer does not stop at the status bar's top edge: ${JSON.stringify(drawer)}`);
}

await evalJs(`document.querySelector('.status-bar button[aria-label="Accounts"]').click(); true`);
await sleep(500);
if (!(await evalJs(`!!document.querySelector('button[aria-label="Close accounts"]')`))) fail("Accounts icon did not open Accounts");

log("PASS: live image warnings, direct print-check button, Accounts, navigation, focus and narrow layout verified");
cleanup();
process.exit(0);
