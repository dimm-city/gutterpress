#!/usr/bin/env node
/**
 * Online copy and drafts end-to-end check (#448, the status-bar sheet), driven
 * over raw CDP (launch pattern of problems-panel.pw.mjs: xvfb when headless,
 * throwaway HOME, --remote-debugging-port).
 *
 * What it verifies against the BUILT app (out/main/main.js or a packaged exe):
 *   1. An author opens a temp git book whose online copy is on GitHub. The
 *      status bar has ONE indicator (`.online-indicator`) and no status
 *      control, draft picker, save indicator or sync pill. Not signed in, it is
 *      the "Sign in again" pill; a click opens the Problem sheet beside the
 *      preview (not modal, focus inside), Escape closes it and focus goes back
 *      to the indicator. Book setup has no Online or Drafts tab.
 *   2. The revision calls are STUBBED in the page (the routes live in the host
 *      and have their own tests), and so are the diagnosis (ready to send), the
 *      update check, what differs from the online copy and the passes. Quiet,
 *      the indicator is only the cloud: its tooltip says "Everything is sent."
 *      Its sheet says where the online copy is, lists the drafts (the open one
 *      marked, every other row with a visible Switch cue, Find a draft past
 *      five, no drafts match), the menus the design allows, Version history and
 *      the Send changes automatically switch.
 *   3. Version history, from a draft's menu, is a screen of its own (the sheet
 *      closes first, the editor pane untouched), on the newest version with its
 *      changed file already compared and nothing rendered; rows name what they
 *      changed, loaded as they come into view; a search finds versions by a
 *      file; Down moves the selection; the versions online and not here yet are
 *      one banner row with Get latest; Pages renders only when asked; Restore
 *      asks once; × and Escape close it.
 *   4. New draft asks in the sheet (Escape closes the question, not the sheet),
 *      creates it and switches: the indicator becomes the draft's name, and a
 *      click opens the Drafts sheet. Rename… says when it renames online too;
 *      Delete… asks in the row, says how many versions only that draft has, and
 *      an online draft offers "this computer only" and "everywhere". The Main
 *      draft notice's Bring in… opens bringing it in, in the sheet, running
 *      nothing. Switching back to the Main draft makes the indicator quiet.
 *   5. Sending by hand (automatic sending off): two places both changed are
 *      "2 to choose"; the Choose sheet shows them as prose with a radio per
 *      side, "2 left" and Apply disabled until both are answered; the choices
 *      stay when the sheet is closed and opened again; Apply runs Get latest
 *      (`push: false`) with them. Then "1 not sent": the By-hand sheet lists
 *      what comes in (a tick each) and what goes; an opened chapter has Undo,
 *      which asks first; an unticked file goes with Get only; Send and get runs
 *      one full pass. A pass that fails turns the sheet into the Problem sheet:
 *      Other fixes… (a menu: Check the connection, Sign in again, Repair…, Start over…),
 *      Repair asks first; a failed Try again keeps the sheet and says why; once
 *      it works the Quiet sheet takes its place. Escape still closes a sheet
 *      after its clicked button disabled itself (focus on <body>, #448/#451).
 *   6. No second button gets or sends, with automatic sending on or off; no
 *      notice says what the indicator says; the bar fits at 700px and 260px and
 *      the sheet is a bottom sheet at 390px.
 *   7. The Settings, Accounts and Open from GitHub controls 0.11.22 had are
 *      back (#481), as before.
 *   8. A Reader sees no indicator, and no notice even with new changes online.
 *
 * Screenshots: <os tmpdir>/online-copy-*.png.
 *
 * Usage: node tests/integration/online-copy.pw.mjs [exe-or-main-js] [fixture-dir]
 * GUTTERPRESS_DRAFT_PICKER_ONLY=1 runs the real draft-action scene without the fakes, in the Quiet
 * sheet's Drafts list: switch (by keyboard too), create, a duplicate name, another draft's history,
 * bringing one draft into another with a choice, and delete.
 * Exit 0 on pass, 1 on fail.
 */
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, existsSync, writeFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const desktopDir = resolve(here, "..", "..");
const require_ = createRequire(join(desktopDir, "package.json"));
const PORT = 9800 + Math.floor(Math.random() * 150);
const draftsOnly = process.env.GUTTERPRESS_DRAFT_PICKER_ONLY === "1";

const log = (m) => console.log(`[online-copy] ${m}`);
let child = null;
let fakeHome = null;
let bookDir = null;
let cleaned = false;
function cleanup() {
  if (cleaned) return;
  cleaned = true;
  // SIGKILL the whole process group: Electron does not reliably die on SIGTERM
  // (see problems-panel.pw.mjs).
  try { process.kill(-child.pid, "SIGKILL"); } catch { try { child?.kill("SIGKILL"); } catch {} }
  try { if (fakeHome) rmSync(fakeHome, { recursive: true, force: true }); } catch {}
  try { if (bookDir) rmSync(bookDir, { recursive: true, force: true }); } catch {}
}
const fail = (m) => {
  console.error(`[online-copy] FAIL: ${m}`);
  cleanup();
  process.exit(1);
};
const check = (ok, m) => {
  if (!ok) fail(m);
  log(`ok: ${m}`);
};
process.on("exit", cleanup);
process.on("SIGINT", () => { cleanup(); process.exit(130); });

// ── 1. a git book whose online copy is on GitHub ─────────────────────────────
const [, , exeArg, fixtureArg] = process.argv;
const srcFixture = resolve(fixtureArg ?? join(here, "fixtures", "multichapter"));
if (!existsSync(srcFixture)) fail(`fixture not found: ${srcFixture}`);
bookDir = mkdtempSync(join(tmpdir(), "gutterpress-online-copy-fixture-"));
cpSync(srcFixture, bookDir, { recursive: true });
const git = (...args) => execFileSync("git", ["-c", "user.name=Ada", "-c", "user.email=ada@example.com", ...args], { cwd: bookDir, stdio: "ignore" });
git("init", "-q", "-b", "main");
git("add", "-A");
git("commit", "-q", "-m", "First version");
if (draftsOnly) {
  git("branch", "alternate-draft");
  // A draft that rewrote the same passage as the Main draft will below, and has a chapter of its own.
  git("checkout", "-q", "-b", "rewrite");
  writeFileSync(join(bookDir, "02-beta.md"), readFileSync(join(bookDir, "02-beta.md"), "utf8").replace("Beta opening paragraph.", "A rewritten beta opening."));
  writeFileSync(join(bookDir, "04-delta.md"), "# Delta Chapter\n\nOnly in the rewrite.\n");
  git("add", "-A");
  git("commit", "-q", "-m", "Rewrote beta, added delta");
  git("checkout", "-q", "main");
}
// Enough versions that the list runs past the screen, so cards below it wait to be seen (#484).
for (let i = 1; i <= 24; i++) {
  writeFileSync(join(bookDir, "01-alpha.md"), `${readFileSync(join(bookDir, "01-alpha.md"), "utf8")}\nAlpha revision ${i}.\n`);
  git("commit", "-q", "-am", `Revised alpha, pass ${i}`);
}
// A version that changed ten files (its card lists eight, "and 2 more") and one that changed none.
mkdirSync(join(bookDir, "notes"));
for (let i = 1; i <= 10; i++) writeFileSync(join(bookDir, "notes", `note-${String(i).padStart(2, "0")}.md`), `Note ${i}.\n`);
git("add", "-A");
git("commit", "-q", "-m", "Added research notes");
git("commit", "-q", "--allow-empty", "-m", "Checked the proofs");
// The newest version, so the screen has another one to select.
writeFileSync(join(bookDir, "02-beta.md"), readFileSync(join(bookDir, "02-beta.md"), "utf8").replace("Beta opening paragraph.", "A tighter beta opening."));
git("commit", "-q", "-am", "Tightened the opening");
// The drafts scene: an SSH address, which Gutterpress leaves to the author's own tools, so the
// indicator is quiet and no fake is needed. The online scene: GitHub, not signed in.
git("remote", "add", "origin", draftsOnly ? "git@github.com:ada/harbor-lights.git" : "https://github.com/ada/harbor-lights.git");
log(`seeded book: ${bookDir}`);

// ── 2. launch the built app, as an author ────────────────────────────────────
const target = exeArg ? resolve(exeArg) : join(desktopDir, "out", "main", "main.js");
if (!existsSync(target)) fail(`no ${target} — run \`npm run build && npm run electron:build\` first`);
const isMainJs = target.endsWith(".js");
const electronBin = isMainJs ? require_("electron") : target;
fakeHome = mkdtempSync(join(tmpdir(), "gutterpress-online-copy-home-"));
const userDataDir = join(fakeHome, "user-data");
mkdirSync(userDataDir, { recursive: true });
// The online scene's author is Sam: Ada's versions are someone else's, so the quiet cloud says who changed what last.
writeFileSync(join(userDataDir, "app-settings.json"), JSON.stringify({ workspace: { role: "author" }, ...(draftsOnly ? {} : { gitIdentity: { authorName: "Sam", authorEmail: "sam@example.com" } }) }));
const appArgv = [...(isMainJs ? [target] : []), `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`, "--no-sandbox"];
const useXvfb = process.platform === "linux" && !process.env.DISPLAY;
const cmd = useXvfb ? "xvfb-run" : electronBin;
const cmdArgs = useXvfb ? ["-a", "-s", "-screen 0 1600x1000x24", electronBin, ...appArgv] : appArgv;
log(`launching: ${cmd} ${cmdArgs.join(" ")}`);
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
const WebSocketImpl = globalThis.WebSocket ?? require_("playwright-core/lib/utilsBundle").ws;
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
  if (r.result?.exceptionDetails) fail(`page eval threw: ${JSON.stringify(r.result.exceptionDetails).slice(0, 400)}`);
  return r.result?.result?.value;
}
async function screenshot(file) {
  const r = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(file, Buffer.from(r.result.data, "base64"));
  log(`screenshot: ${file}`);
}
async function waitFor(expression, ms = 15000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await evalJs(expression)) return true;
    await sleep(250);
  }
  return false;
}
/** Click the first element matching `selector` whose trimmed text is `text` (or any, when `text` is null). */
const click = (selector, text = null) =>
  evalJs(`(() => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => ${text === null ? "true" : `e.textContent.trim() === ${JSON.stringify(text)}`});
    el?.click();
    return !!el;
  })()`);
/** Click the element `expr` finds the way a person does: a real mouse press, which also focuses it. */
async function mouseClick(expr) {
  const at = await evalJs(`(() => {
    const el = ${expr};
    if (!el) return null;
    el.scrollIntoView({ block: "center" });
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  if (!at) return false;
  for (const type of ["mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
  }
  return true;
}
/** Type into the input matching `selector` the way a person does (fires input events). */
const type = (selector, value) =>
  evalJs(`(() => {
    const inp = document.querySelector(${JSON.stringify(selector)});
    if (!inp) return false;
    inp.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(inp, ${JSON.stringify(value)});
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
/** Press a key the way a person does: through the browser, to whatever has focus. */
const press = async (key, code = key, keyCode = 0) => {
  await send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: keyCode, ...(key === "Enter" ? { text: "\r", unmodifiedText: "\r" } : {}) });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: keyCode });
};
await send("Page.bringToFront");

// ── 4. open the seeded book via the left panel Books tab ─────────────────────
check(await waitFor(`!!document.querySelector('button[aria-label="Toggle left panel"]')`, 60000), "the app is interactive");
if (!(await waitFor(`!!document.querySelector('.projects-body .location-input')`, 10000))) {
  await click('button[aria-label="Toggle left panel"]');
  await sleep(500);
  await evalJs(`[...document.querySelectorAll('.panel-tab')].find((b) => b.textContent.trim().toUpperCase().includes('BOOKS'))?.click(); true`);
}
await evalJs(`(async () => {
  const inp = document.querySelector('.projects-body .location-input');
  if (!inp) return false;
  inp.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(inp, ${JSON.stringify(bookDir)});
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 200));
  inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  return true;
})()`);
check(await waitFor(`!!(document.querySelector('.toc-item') || document.querySelector('.file-item'))`, 120000), "the book opened");

// ── the indicator and its sheet ──────────────────────────────────────────────
const ind = ".status-bar .online-indicator";
const indState = `document.querySelector('${ind}')?.dataset.state`;
const indText = `(document.querySelector('${ind}')?.textContent.trim() ?? null)`;
const sheet = ".side-sheet";
const sheetTitle = `(document.querySelector('${sheet} h2')?.textContent.trim() ?? null)`;
const focusInSheet = `!!document.activeElement?.closest('${sheet}')`;
const focusOnIndicator = `document.activeElement === document.querySelector('${ind}')`;
async function openSheet(what) {
  await waitFor(`!document.querySelector('.toast')`, 8000);
  await click(ind);
  check(await waitFor(`!!document.querySelector('${sheet}')`), `${what}: a click on the indicator opens its sheet`);
}
async function escapeSheet(what) {
  await press("Escape", "Escape", 27);
  check(await waitFor(`!document.querySelector('${sheet}')`, 3000) && (await waitFor(focusOnIndicator, 3000)), `${what}: Escape closes the sheet and focus goes back to the indicator`);
}
const draftNames = `[...document.querySelectorAll('${sheet} .drafts li[data-draft] .name')].map((e) => e.textContent.trim())`;
/** Open "Other fixes…" in the Problem sheet; returns its items, then closes it unless one is picked. */
async function otherFixes(item) {
  await click(`${sheet} button[aria-haspopup="menu"]`);
  await waitFor(`!!document.querySelector('.sheet-menu [role="menuitem"]')`, 3000);
  const items = await evalJs(`[...document.querySelectorAll('.sheet-menu [role="menuitem"]')].map((b) => b.textContent.trim()).join('|')`);
  if (item) await click('.sheet-menu [role="menuitem"]', item);
  else await press("Escape", "Escape", 27);
  await waitFor(`!document.querySelector('.sheet-menu')`, 3000);
  return items;
}
/** Open a draft row's menu and pick an item; returns the menu's items. */
async function draftMenu(name, item) {
  await click(`${sheet} button[aria-label="More for ${name}"]`);
  await waitFor(`!!document.querySelector('.sheet-menu [role="menuitem"]')`, 3000);
  const items = await evalJs(`[...document.querySelectorAll('.sheet-menu [role="menuitem"]')].map((b) => b.textContent.trim()).join('|')`);
  if (item) await click('.sheet-menu [role="menuitem"]', item);
  else await press("Escape", "Escape", 27);
  return items;
}
const branch = () => execFileSync("git", ["branch", "--show-current"], { cwd: bookDir, encoding: "utf8" }).trim();

// Real actions are a separate scene: its host status must not race the online scene's fakes.
if (draftsOnly) {
  await waitFor(`!document.querySelector('.toast')`, 10000);
  check(await waitFor(`${indState} === 'quiet'`, 30000), `an online copy Gutterpress leaves to the author's own tools: the indicator is quiet (${await evalJs(indState)})`);
  check(await evalJs(`${indText} === '' && !document.querySelector('.status-bar .draft-toggle, .status-bar .status-control')`), "only the cloud, and no separate draft picker or status control");
  await openSheet("quiet");
  check(await waitFor(`${draftNames}.join('|') === 'Main draft|alternate draft|rewrite'`), `the Quiet sheet lists the drafts, the open one first (${await evalJs(draftNames)})`);
  check(await evalJs(focusInSheet), "focus moves into the sheet");
  check(await evalJs(`document.querySelector('${ind}').getAttribute('aria-expanded') === 'true'`), "the indicator says its sheet is open");
  check(await evalJs(`(() => {
    const open = document.querySelector('${sheet} li[data-draft="main"] .draft');
    const other = document.querySelector('${sheet} li[data-draft="alternate-draft"] .draft');
    return open.getAttribute('aria-current') === 'true' && !open.querySelector('.cue') && other.querySelector('.cue')?.textContent.trim() === 'Switch';
  })()`), "the open draft is marked; every other row shows Switch before any hover");
  await screenshot(join(tmpdir(), "draft-sheet-list.png"));
  for (const width of [700, 390]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: false });
    await sleep(400);
    const b = await evalJs(`(() => { const r = document.querySelector('${sheet}').getBoundingClientRect(); return { left: r.left, right: r.right, bottom: r.bottom, width: r.width, h: innerHeight }; })()`);
    check(b.left >= 0 && b.right <= width + 0.5 && b.bottom <= b.h + 0.5 && b.width >= width - 1, `below 900px the sheet takes the window's width (${width}px: ${JSON.stringify(b)})`);
    if (width === 390) await screenshot(join(tmpdir(), "draft-sheet-390.png"));
  }
  await send("Emulation.clearDeviceMetricsOverride");
  await sleep(400);

  // Switch with the keyboard: the row is a button.
  await evalJs(`document.querySelector('${sheet} button[aria-label="Switch to alternate draft"]').focus(); true`);
  await press("Enter", "Enter", 13);
  const switched = await waitFor(`${indText} === 'alternate draft' && ${indState} === 'draft'`, 20000);
  if (!switched) await screenshot(join(tmpdir(), "draft-sheet-failure.png"));
  check(switched, `Enter on a row switches, and the indicator shows the draft's name (${await evalJs(indText)})`);
  check(branch() === "alternate-draft", "the actual checked-out draft changed");
  check(readFileSync(join(bookDir, "02-beta.md"), "utf8").includes("Beta opening paragraph."), "switching brings in the selected draft's actual files");

  // New draft: a name asked in the sheet.
  await click(`${sheet} .new-draft`);
  check(await waitFor(`!!document.querySelector('${sheet} form[aria-label="New draft"] input')`), "New draft asks for a name in the sheet");
  check(await evalJs(`document.querySelector('${sheet} form[aria-label="New draft"] button[type="submit"]').disabled`), "an empty name cannot create a draft");
  await type(`${sheet} form[aria-label="New draft"] input`, "Second proof");
  await screenshot(join(tmpdir(), "draft-sheet-new.png"));
  await click(`${sheet} form[aria-label="New draft"] button[type="submit"]`);
  check(await waitFor(`${indText} === 'Second proof'`, 20000), "creating a draft switches to it and the indicator shows its name");
  check(branch() === "Second-proof", "the new draft really exists and is checked out");
  await click(`${sheet} button[aria-label="Switch to Main draft"]`);
  check(await waitFor(`${indState} === 'quiet'`, 20000), "switching back to the Main draft makes the indicator quiet again");
  check(readFileSync(join(bookDir, "02-beta.md"), "utf8").includes("A tighter beta opening."), "switching back restores the Main draft's files");
  await click(`${sheet} .new-draft`);
  await type(`${sheet} form[aria-label="New draft"] input`, "Second proof");
  await click(`${sheet} form[aria-label="New draft"] button[type="submit"]`);
  check(await waitFor(`!!document.querySelector('${sheet} [role="alert"]')`), "a duplicate name shows the host's error in the sheet");
  check(branch() === "main", "a failed action leaves the actual draft unchanged");
  await press("Escape", "Escape", 27);
  check(await waitFor(`!document.querySelector('${sheet} form[aria-label="New draft"]') && !!document.querySelector('${sheet}')`, 3000), "Escape closes the question, not the sheet");
  await escapeSheet("drafts");

  // Another draft's Version history, without switching to it: real host routes, the Main draft stays open.
  const headBefore = readFileSync(join(bookDir, ".git", "HEAD"), "utf8");
  const betaBefore = readFileSync(join(bookDir, "02-beta.md"), "utf8");
  const versionTitles = `[...document.querySelectorAll('.vh .row:not(.skeleton) .t')].map((e) => e.textContent.trim())`;
  await openSheet("quiet");
  await waitFor(`!!document.querySelector('${sheet} button[aria-label="More for alternate draft"]')`);
  const otherMenu = await draftMenu("alternate draft", "Version history");
  check(otherMenu === "Bring into Main draft…|Version history|Rename…|Delete…", `another draft's menu: Bring into Main draft…, Version history, Rename…, Delete… (${otherMenu})`);
  check(await waitFor(`!!document.querySelector('.vh .row:not(.skeleton)') && !document.querySelector('${sheet}')`), "another draft's Version history opens, in place of the sheet");
  check(await waitFor(`!!document.activeElement?.closest('.vh')`, 3000), "and takes focus");
  const other = await evalJs(`({ title: document.querySelector('#vh-title').textContent.trim(), versions: ${versionTitles}, restore: !!document.querySelector('.vh .restore'), text: document.querySelector('.vh .dhead').textContent.replace(/\\s+/g, ' ') })`);
  log(`another draft's history: ${JSON.stringify(other)}`);
  check(other.title === "Version history: alternate draft", "the screen says whose history it is");
  check(other.versions.includes("First version") && !other.versions.includes("Tightened the opening"), "it lists that draft's versions, not the open draft's");
  check(!other.restore && other.text.includes("To restore this version, switch to this draft first."), "it offers no Restore into the open draft, and says how to get one");
  check(await waitFor(`!!document.querySelector('.vh .compare-view .cm-editor')`, 15000), "its changed file is compared");
  await screenshot(join(tmpdir(), "draft-history-other.png"));
  await click('.vh [role="tab"]', "Pages");
  check(await waitFor(`!!document.querySelector('.vh .pages iframe')`, 30000), "its pages are shown");
  await sleep(2500);
  await screenshot(join(tmpdir(), "draft-history-other-pages.png"));
  await press("Escape", "Escape", 27);
  check(await waitFor(`!document.querySelector('.vh')`), "Escape closes Version history");
  check(await waitFor(focusOnIndicator, 3000), "and focus goes back to the indicator");
  check(readFileSync(join(bookDir, ".git", "HEAD"), "utf8") === headBefore && readFileSync(join(bookDir, "02-beta.md"), "utf8") === betaBefore, "the open draft and its files never changed");
  await openSheet("quiet");
  await waitFor(`!!document.querySelector('${sheet} button[aria-label="More for Main draft"]')`);
  const openMenu = await draftMenu("Main draft", "Version history");
  check(openMenu === "Version history|Rename…", `the open Main draft's menu: no Delete, no Bring in (${openMenu})`);
  check(await waitFor(`${versionTitles}.includes("Tightened the opening") && !!document.querySelector('.vh .restore > button')`), "the open draft's own history still offers Restore");
  check(await evalJs(`document.querySelector('#vh-title').textContent.trim() === "Version history"`), "and needs no name");
  await press("Escape", "Escape", 27);
  await waitFor(`!document.querySelector('.vh')`);

  // Bring one draft into another, choosing what to keep: real host routes, real files.
  const beta = () => readFileSync(join(bookDir, "02-beta.md"), "utf8");
  const tip = (name) => execFileSync("git", ["rev-parse", name], { cwd: bookDir, encoding: "utf8" }).trim();
  const rewriteBefore = tip("rewrite");
  await openSheet("quiet");
  await waitFor(`!!document.querySelector('${sheet} button[aria-label="More for rewrite"]')`);
  await draftMenu("rewrite", "Bring into Main draft…");
  check(await waitFor(`${sheetTitle} === 'Bring into Main draft' && !!document.querySelector('${sheet} .review-files')`, 20000), `bringing in opens in the sheet, with the chapters that come in (${await evalJs(sheetTitle)})`);
  const foot = `document.querySelector('${sheet} .sheet-foot')?.innerText.replace(/\\s+/g, ' ').trim()`;
  check(await waitFor(`${foot} === '1 left Bring in'`), `a sentence both drafts changed is chosen first, in the same sheet (${await evalJs(foot)})`);
  await screenshot(join(tmpdir(), "draft-bring-in.png"));
  const rows = `[...document.querySelectorAll('${sheet} .choose .row')].map((r) => r.innerText.replace(/\\s+/g, ' ').trim())`;
  check(await waitFor(`${rows}.join('|') === 'Main draft A tighter beta opening.|rewrite A rewritten beta opening.'`), `the sentence as each draft has it, named by the drafts (${await evalJs(rows)})`);
  check(await evalJs(`document.querySelector('${sheet} .sheet-foot .app-btn-primary').disabled && document.querySelector('${sheet} .foot-note').textContent.trim() === '1 left'`), "nothing is brought in before it has an answer");
  await evalJs(`document.querySelectorAll('${sheet} .choose .row input[type="radio"]')[1].click(); true`);
  check(await waitFor(`!document.querySelector('${sheet} .sheet-foot .app-btn-primary').disabled && document.querySelector('${sheet} .sheet-foot .app-btn-primary').textContent.trim() === 'Bring in'`), "the choice made, it can be brought in");
  await screenshot(join(tmpdir(), "draft-bring-in-choose.png"));
  await click(`${sheet} .sheet-foot .app-btn-primary`);
  check(await waitFor(`${sheetTitle} === 'rewrite is in Main draft'`, 20000), `it says what it did (${await evalJs(sheetTitle)})`);
  check(beta().includes("A rewritten beta opening.") && !beta().includes("A tighter beta opening."), "the passage is the one chosen");
  check(readFileSync(join(bookDir, "04-delta.md"), "utf8").includes("Only in the rewrite."), "the other draft's own chapter came in");
  check(readFileSync(join(bookDir, "01-alpha.md"), "utf8").includes("Alpha revision 24."), "and the open draft's own work is still there");
  check(tip("rewrite") === rewriteBefore, "the other draft is as it was");

  // Delete it: one question in the row, which already says whether anything would be lost.
  await click(`${sheet} .sheet-foot button`, "All drafts");
  check(await waitFor(`!!document.querySelector('${sheet} button[aria-label="More for rewrite"]')`), "All drafts goes back to the list");
  await draftMenu("rewrite", "Delete…");
  const asks = `document.querySelector('${sheet} [role="group"][aria-label="Delete rewrite"]')`;
  check(await waitFor(`/so none is lost/.test(${asks}?.textContent ?? '')`), "Delete… asks in the row and says nothing is lost: it was all brought in");
  check(await evalJs(`!document.querySelector('[aria-modal="true"], .dlg-shell')`), "never in a dialog");
  await evalJs(`[...${asks}.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Delete')?.click(); true`);
  check(await waitFor(`!(${asks}) && !document.querySelector('${sheet} button[aria-label="More for rewrite"]')`), "one click on Delete deletes it");
  check(!execFileSync("git", ["branch"], { cwd: bookDir, encoding: "utf8" }).includes("rewrite"), "and it is really gone");
  log("PASS: the quiet indicator and its Drafts list, keyboard switch, real files, create, duplicate-name failure, Escape, narrow widths, another draft's Version history without switching, bringing a draft in with a choice, and deleting it in one step verified");
  cleanup();
  process.exit(0);
}

// ── the online scene: not signed in, then the revision calls and the passes stubbed in the page ──
const settingsFile = () => JSON.parse(readFileSync(join(userDataDir, "app-settings.json"), "utf8"));
/** Wait until the settings file on disk says what `pick` looks for (the app saves each change at once). */
async function saved(pick, want, ms = 8000) {
  const deadline = Date.now() + ms;
  let got;
  while (Date.now() < deadline) {
    try { got = pick(settingsFile()); } catch { got = undefined; }
    if (JSON.stringify(got) === JSON.stringify(want)) return true;
    await sleep(200);
  }
  log(`settings file has ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
  return false;
}
const openSettings = async () => {
  await click('.status-bar button[aria-label="Settings"]');
  check(await waitFor(`!!document.querySelector('#settings-autosync')`), "Settings opened");
};
const closeSettings = async () => {
  await click('button[aria-label="Close settings"]');
  check(await waitFor(`!document.querySelector('#settings-autosync')`), "Settings closed");
};
const footButtons = () => evalJs(`[...document.querySelectorAll('${sheet} .sheet-foot .foot-actions button')].map((b) => b.textContent.trim() + (b.disabled ? '*' : '')).join('|')`);
const footClick = (label) => click(`${sheet} .sheet-foot .foot-actions button`, label);
const prompt = `[...document.querySelectorAll('.toast')].find((t) => /New changes are online/.test(t.querySelector('.toast-message')?.textContent ?? ''))`;

// ── 1. one indicator; not signed in, the Problem sheet ───────────────────────
check(await waitFor(`!!document.querySelector('${ind}')`, 30000), "the status bar has the indicator");
const bar = await evalJs(`(() => ({
  indicators: document.querySelectorAll('.status-bar .online-indicator').length,
  old: [...document.querySelectorAll('.status-bar .status-control, .status-bar .draft-toggle, .status-bar .save-indicator, .status-bar .sync-pill')].map((e) => e.className),
}))()`);
check(bar.indicators === 1 && bar.old.length === 0, `exactly one indicator: no status control, draft picker, save indicator or sync pill (${JSON.stringify(bar)})`);
check(await waitFor(`${indState} === 'problem' && ${indText} === 'Sign in again'`, 20000), `not signed in to GitHub, the indicator is the "Sign in again" pill (${await evalJs(indText)})`);
const signInTitle = await evalJs(`document.querySelector('${ind}').title`);
check(/sign in/i.test(signInTitle) && !/Click for details/.test(signInTitle), `its tooltip says what is wrong (${signInTitle})`);
await screenshot(join(tmpdir(), "online-copy-bar.png"));

// Book setup has no Online or Drafts tab any more.
await click('button[aria-label="Book setup"]');
check(await waitFor(`!!document.querySelector('#project-settings-panel')`), "Book setup opened");
const setupTabs = await evalJs(`[...document.querySelectorAll('[id^="project-settings-tab-"]')].map((t) => t.textContent.trim()).join('|')`);
check(setupTabs === "Book|Look|Extensions|Advanced" && !(await evalJs(`!!document.querySelector('#project-settings-tab-online-copy, #project-settings-tab-drafts')`)), `Book setup: Book, Look, Extensions, Advanced; no Online or Drafts (${setupTabs})`);
await evalJs(`document.querySelector('[role="dialog"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`);
check(await waitFor(`!document.querySelector('#project-settings-panel')`), "Book setup closed");

await openSheet("sign in");
const problem = await evalJs(`(() => {
  const s = document.querySelector('${sheet}');
  return {
    modal: s.getAttribute('aria-modal'), role: s.getAttribute('role'),
    title: s.querySelector('h2')?.textContent.trim(), lead: s.querySelector('.lead')?.textContent.trim(),
    editor: !!document.querySelector('.editor-pane'), preview: document.querySelector('.preview-pane')?.getBoundingClientRect().width ?? 0,
    expanded: document.querySelector('${ind}').getAttribute('aria-expanded'),
  };
})()`);
log(`problem sheet: ${JSON.stringify(problem)}`);
check(problem.role === "dialog" && problem.modal === "false" && problem.preview > 200, "the sheet sits beside the preview, not modal");
check(await evalJs(focusInSheet) && problem.expanded === "true", "focus moves into it, and the indicator says it is open");
check(problem.title === "Sign in to GitHub" && /needs you to sign in/.test(problem.lead ?? ""), `it says what is wrong, plainly (${problem.title}: ${problem.lead})`);
check((await footButtons()) === "Sign in to GitHub", `with the one fix (${await footButtons()})`);
const signInFixes = await otherFixes();
check(signInFixes === "Check the connection|Repair…|Start over…", `Other fixes…: Check the connection, Repair…, Start over… (${signInFixes})`);
await screenshot(join(tmpdir(), "online-copy-problem.png"));
await otherFixes("Repair…");
check(await waitFor(`${sheetTitle} === 'Repair the online copy?'`), "Repair… says what it will do before it does it");
check(await waitFor(`/Nothing you wrote is deleted/.test(document.querySelector('${sheet} .sheet-body')?.textContent ?? '')`), "and that nothing written is deleted");
await sleep(300);
await screenshot(join(tmpdir(), "online-copy-repair.png"));
await footClick("Cancel");
check(await waitFor(`${sheetTitle} === 'Sign in to GitHub'`), "Cancel goes back, with nothing changed");
await escapeSheet("sign in");

// ── 2. the revision calls, stubbed in the page ───────────────────────────────
await evalJs(`(() => {
  const state = {
    calls: [],
    revisions: [
      { name: "main", current: true, where: "online", notBackedUp: true },
      { name: "second-edition", current: false, where: "this-computer", notBackedUp: false },
      { name: "release-1", current: false, where: "online", notBackedUp: false },
      { name: "editors-pass", current: false, where: "online-only", notBackedUp: false },
      { name: "late-draft", current: false, where: "online-only", notBackedUp: false },
      { name: "side-project", current: false, where: "online-only", notBackedUp: false },
      { name: "appendix", current: false, where: "this-computer", notBackedUp: false },
    ],
    /** The versions whose changes Version history asked the host for, in order (#484). */
    changesAsked: [],
  };
  window.__revisions = state;
  // What the online copy has that this computer hasn't got (#484): a collaborator's two versions.
  const minutesAgo = (n) => Date.now() - n * 60000;
  window.__online = {
    entries: [
      {
        id: "c".repeat(40), message: "Wrote the gamma ending", timestamp: minutesAgo(5), author: "Grace", backedUp: true,
        changes: [{ path: "03-gamma.md", kind: "changed", hint: "2 paragraphs changed", text: true }], moreChanges: 0,
      },
      {
        id: "d".repeat(40), message: "Automatic version", timestamp: minutesAgo(20), author: "Grace", backedUp: true,
        changes: Array.from({ length: 8 }, (_, i) => ({ path: \`art/plate-\${i + 1}.png\`, kind: "added", hint: "added", text: false })), moreChanges: 3,
      },
    ],
  };
  // The passes and the update check: each /api/remote/sync call is kept (its body says whether it
  // may send) and waits for release(), which answers as the lib does (a push: false pass is
  // "up-to-date"), or with window.__sync.fail.
  window.__sync = { calls: [], putBack: [], release: null, updatesOnline: false, mainDraftMoved: false, fail: null, diagnosed: 0 };
  const changed = (n) => ({ kind: "changed", hint: \`\${n} paragraph\${n === 1 ? "" : "s"} changed\` });
  window.__files = {
    alpha: { path: "01-alpha.md", text: true, mine: changed(1), ids: { mine: "a".repeat(40), theirs: "b".repeat(40) } },
    gamma: { path: "03-gamma.md", text: true, clash: 2, mine: changed(2), theirs: { ...changed(2), author: "Grace Ito", at: minutesAgo(5), message: "Wrote the gamma ending" }, ids: { mine: "c".repeat(40), theirs: "d".repeat(40) } },
    plate: { path: "art/plate-1.png", text: false, theirs: { kind: "added", hint: "added", author: "Grace Ito", at: minutesAgo(20), message: "Automatic version" }, ids: { mine: null, theirs: "e".repeat(40) } },
  };
  window.__review = { files: [] };
  const real = window.fetch.bind(window);
  const json = (v) => new Response(JSON.stringify(v), { status: 200, headers: { "content-type": "application/json" } });
  const current = () => state.revisions.find((r) => r.current)?.name ?? null;
  window.fetch = async (input, init) => {
    const path = new URL(typeof input === "string" ? input : input.url, location.href).pathname;
    if (path === "/api/remote/diagnose-project") {
      window.__sync.diagnosed++;
      return json({
        classification: { type: "local-git-folder", path: "/book", repoRoot: "/book", subPath: "", hasRemote: true },
        remoteUrl: "https://github.com/ada/harbor-lights.git", remoteHost: "github.com", remoteProtocol: "https",
        credentialPresent: true, provider: "github", tokenSettingsUrl: null, canSync: true, guidance: "ready-to-sync",
      });
    }
    // What the host last said about this book is about the real, signed-out online copy: not this one.
    if (path === "/api/sync/status") return json(null);
    if (path === "/api/remote/check-updates") return json({ available: window.__sync.updatesOnline, mainDraftMoved: window.__sync.mainDraftMoved });
    if (path === "/api/vcs/online-versions") return json(window.__online);
    if (path === "/api/vcs/version-changes") state.changesAsked.push(JSON.parse(init.body).id);
    // What differs from the online copy, by file; one file as both sides have it; and putting files back.
    if (path === "/api/vcs/review-online") return json(window.__review);
    if (path === "/api/vcs/review-file") {
      const take = (yours, online) => "<<<<<<< your version\\n" + yours + "\\n=======\\n" + online + "\\n>>>>>>> online version\\n";
      return json({ binary: false, mine: "Mine.\\n", theirs: "Theirs.\\n", combined: "# Gamma\\n\\n" + take("The storm broke early.", "The storm broke late.") + "\\nBetween them.\\n\\n" + take("She stayed.", "She left.") });
    }
    if (path === "/api/vcs/put-files-back") {
      const body = JSON.parse(init.body);
      window.__sync.putBack.push(body);
      window.__review = { files: window.__review.files.filter((f) => !body.files.includes(f.path)) };
      return json({ before: "f".repeat(40) });
    }
    if (path === "/api/remote/sync") {
      const body = JSON.parse(init.body);
      window.__sync.calls.push(body);
      return new Promise((resolve) => {
        window.__sync.release = () => {
          const outcome = window.__sync.fail ? { status: "error", message: window.__sync.fail }
            : body.push === false ? { status: "up-to-date", message: "" } : { status: "synced", message: "", mergedRemoteChanges: false };
          resolve(json(outcome));
        };
      });
    }
    if (!/^\\/api\\/vcs\\/(list-revisions|create-revision|rename-revision|delete-revision|versions-lost|switch-branch)$/.test(path)) return real(input, init);
    const body = init?.body ? JSON.parse(init.body) : {};
    state.calls.push({ path: path.slice("/api/vcs/".length), body });
    switch (path) {
      case "/api/vcs/list-revisions":
        return json({ current: current(), revisions: [...state.revisions].sort((a, b) => a.name.localeCompare(b.name)), checkedOnline: false });
      case "/api/vcs/create-revision": {
        const name = body.name.trim().replace(/\\s+/g, "-");
        state.revisions.forEach((r) => (r.current = false));
        state.revisions.push({ name, current: true, where: "this-computer", notBackedUp: false });
        return json({ current: name });
      }
      case "/api/vcs/rename-revision": {
        const r = state.revisions.find((x) => x.name === body.from);
        r.name = body.to.trim().replace(/\\s+/g, "-");
        return json({ current: current(), name: r.name });
      }
      case "/api/vcs/versions-lost":
        return json({ "second-edition": { here: 2, everywhere: 2 }, "side-project": { here: 0, everywhere: 3 } }[body.name] ?? { here: 0, everywhere: 0 });
      case "/api/vcs/delete-revision": {
        state.revisions = state.revisions.filter((r) => r.name !== body.name);
        return json({ deleted: true });
      }
      default: {
        state.revisions.forEach((r) => (r.current = r.name === body.branch));
        return json({ current: body.branch, changedFiles: [] });
      }
    }
  };
  return true;
})()`);
// Closing Accounts makes the app look at the online copy again: now ready to send.
await openSettings();
await click("button", "Accounts…");
check(await waitFor(`!!document.querySelector('button[aria-label="Close accounts"]')`), "Accounts opened over Settings");
await click('button[aria-label="Close accounts"]');
check(await waitFor(`window.__sync.diagnosed > 0`), "closing Accounts made the app look at the online copy again");
await closeSettings();
check(await waitFor(`${indState} === 'quiet' && ${indText} === ''`, 20000), `ready to send, nothing waiting: the indicator is only the cloud (${await evalJs(indState)} ${await evalJs(indText)})`);

// ── 3. the Quiet sheet: where the online copy is, the drafts, Version history, the switch ─
await openSheet("quiet");
check(await waitFor(`${draftNames}.length === 7`), `the Quiet sheet lists the drafts (${await evalJs(draftNames)})`);
await sleep(400);
await screenshot(join(tmpdir(), "online-copy-quiet.png"));
const quiet = await evalJs(`(() => {
  const s = document.querySelector('${sheet}');
  const rows = [...s.querySelectorAll('.drafts li[data-draft]')];
  return {
    note: s.querySelector('.note')?.textContent.trim(),
    sections: [...s.querySelectorAll('.sheet-body section h3')].map((h) => h.textContent.trim()),
    find: !!s.querySelector('input.find[aria-label="Find a draft"]'),
    names: rows.map((li) => li.querySelector('.name').textContent.trim()),
    meta: Object.fromEntries(rows.map((li) => [li.querySelector('.name').textContent.trim(), li.querySelector('.meta')?.textContent.trim() ?? ''])),
    cues: rows.filter((li) => li.querySelector('.cue')?.textContent.trim() === 'Switch').length,
    note2: [...s.querySelectorAll('.drafts-sheet > p.muted')].map((p) => p.textContent.trim()).join(' '),
    autoSwitch: s.querySelector('.sheet-body input[role="switch"]')?.checked,
    history: [...s.querySelectorAll('.sheet-body .row-btn')].some((b) => b.textContent.trim() === 'Version history…'),
  };
})()`);
log(`quiet sheet: ${JSON.stringify(quiet)}`);
check(/^Online at github\.com\/ada\/harbor-lights\./.test(quiet.note ?? ""), `it says where the online copy is (${quiet.note})`);
check(quiet.sections.join("|") === "Drafts", `one section, Drafts, then Version history… as a row (${quiet.sections})`);
check(quiet.names[0] === "Main draft" && quiet.cues === 6, `the open draft first, every other row with a Switch cue (${quiet.names})`);
check(quiet.find, "more than five drafts offer Find a draft");
check(/Not online yet/.test(quiet.meta.appendix) && !/Not online yet/.test(quiet.meta["editors pass"]), `a draft only on this computer says it isn't online yet (${JSON.stringify(quiet.meta)})`);
check(/drafts made elsewhere may be missing/.test(quiet.note2), "an online copy that could not be checked says so, once");
check(quiet.autoSwitch === true && quiet.history, "Version history…, and the Send changes automatically switch (on)");

// The menus: the open draft can be renamed, every other one brought in, renamed or deleted.
const mainMenu = await draftMenu("Main draft");
check(mainMenu === "Version history|Rename…", `the open draft's menu: Version history, Rename… (${mainMenu})`);
const passMenu = await draftMenu("editors pass");
check(passMenu === "Bring into Main draft…|Version history|Rename…|Delete…", `another draft's menu (${passMenu})`);

// Find a draft.
const find = `${sheet} input.find`;
await type(find, "A");
await sleep(150);
check((await evalJs(draftNames)).join(",") === "Main draft,appendix,editors pass,late draft,release 1", `the filter ignores case (${await evalJs(draftNames)})`);
await type(find, "PASS");
await sleep(150);
check((await evalJs(draftNames)).join(",") === "editors pass", `and matches names anywhere (${await evalJs(draftNames)})`);
await type(find, "zzz");
await sleep(150);
check(await evalJs(`document.querySelector('${sheet} .drafts')?.textContent.includes('No drafts match.')`), "a filter that matches nothing says so");
await type(find, "");
await sleep(150);
check((await evalJs(draftNames)).length === 7, "cleared, every draft is listed again");

// ── 4. Version history: a screen of its own, in place of the sheet ───────────
await waitFor(`!document.querySelector('.toast')`);
await click(`${sheet} .row-btn`, "Version history…");
check(await waitFor(`!!document.querySelector('.vh .row') && !document.querySelector('${sheet}')`), "Version history… closes the sheet and opens the Version history screen");
check(await waitFor(`!!document.activeElement?.closest('.vh')`, 3000), "it takes focus");
check(await waitFor(`!!document.querySelector('.vh .compare-view .cm-editor')`, 15000), "it opens on the newest version with its changed file already compared");
const vh = await evalJs(`(() => {
  const root = document.querySelector('.vh');
  const rows = [...root.querySelectorAll('.vh-scroll > ul:not(.online) .row:not(.skeleton)')];
  return {
    title: root.querySelector('#vh-title')?.textContent.trim(),
    selected: root.querySelectorAll('.row.selected').length,
    firstSelected: rows[0]?.classList.contains('selected'),
    head: root.querySelector('.dhead h2')?.textContent.trim(),
    restore: root.querySelector('.restore > button')?.textContent.trim(),
    chips: [...root.querySelectorAll('.files .file')].map((b) => b.textContent.replace(/\\s+/g, ' ').trim()),
    tabs: [...root.querySelectorAll('.tabs [role="tab"]')].map((b) => b.textContent.trim()),
    inEditorPane: !!document.querySelector('.editor-pane .vh, .editor-pane .row'),
  };
})()`);
log(`version history: ${JSON.stringify(vh)}`);
check(vh.title === "Version history" && !vh.inEditorPane, "it is its own screen, not in the editor");
check(vh.selected === 1 && vh.firstSelected && vh.head === "Tightened the opening", `the newest version is selected and named at the top (${vh.head})`);
check(vh.chips.join("|") === "02-beta.md 1 paragraph", `its changed files are chips (${vh.chips.join(" | ")})`);
check(vh.restore === "Restore the whole book to this version…", `restoring says what it restores (${vh.restore})`);
check(vh.tabs.join("|") === "Changes|Pages" && !(await evalJs(`!!document.querySelector('.vh .pages, .vh iframe')`)), `Changes is shown and no pages are rendered (${vh.tabs.join(", ")})`);
await sleep(400);
await screenshot(join(tmpdir(), "online-copy-history.png"));
// The versions in the online copy and not here yet: one banner row, opened on request (#484).
check(await waitFor(`!!document.querySelector('.vh .banner')`), "the versions in the online copy and not on this computer yet are announced");
const banner = await evalJs(`(() => {
  const b = document.querySelector('.vh .banner');
  return { text: b.querySelector('.banner-toggle')?.textContent.trim(), get: b.querySelector('.get')?.textContent.trim(), listed: !!document.querySelector('.vh ul.online') };
})()`);
check(banner.text === "2 versions from Grace aren't on this computer yet" && banner.get === "Get latest" && !banner.listed, `as one row, with Get latest, closed (${JSON.stringify(banner)})`);
await click(".vh .banner-toggle");
const online = await evalJs(`[...document.querySelectorAll('.vh ul.online .row')].map((r) => ({ title: r.querySelector('.t')?.textContent.trim(), files: r.querySelector('.f')?.textContent.replace(/\\s+/g, ' ').trim() }))`);
log(`online list: ${JSON.stringify(online)}`);
check(online.length === 2 && online[0].title === "Wrote the gamma ending" && /03-gamma\.md · 2 paragraphs · Grace/.test(online[0].files), `opened, it lists them with their files and author (${JSON.stringify(online[0])})`);
await evalJs(`document.querySelector('.vh ul.online .row').click(); true`);
check(await waitFor(`/Online, not on this computer yet/.test(document.querySelector('.vh .dhead')?.textContent ?? '') && document.querySelector('.vh .restore > button')?.disabled === true`), "selecting one says where it is, and it can't be restored from here");
check(await waitFor(`/can be compared once this version is on this computer/.test(document.querySelector('.vh .vh-detail')?.textContent ?? '')`), "and its files are compared once it is on this computer");
await screenshot(join(tmpdir(), "online-copy-history-online.png"));

// Every row says what its version changed, loaded as it comes into view (#484).
const rowsListed = `[...document.querySelectorAll('.vh .vh-scroll > ul:not(.online) .row:not(.skeleton)')].filter((b) => b.getClientRects().length).map((b) => ({
  title: b.querySelector('.t')?.textContent.trim(),
  files: b.querySelector('.f')?.textContent.replace(/\\s+/g, ' ').trim() || null,
}))`;
check(await waitFor(`${rowsListed}.slice(0, 4).every((r) => r.files)`), "the rows in view list the files their versions changed");
await sleep(500);
const rows = await evalJs(rowsListed);
log(`rows: ${JSON.stringify(rows.map((r) => [r.title, r.files]))}`);
const vrow = (title) => rows.find((r) => r.title === title) ?? {};
check(/^02-beta\.md · 1 paragraph/.test(vrow("Tightened the opening").files ?? ""), `a row names the file and how much changed (${vrow("Tightened the opening").files})`);
check(/^No changes/.test(vrow("Checked the proofs").files ?? ""), `a version that changed nothing says No changes (${vrow("Checked the proofs").files})`);
const asked = await evalJs(`window.__revisions.changesAsked.length`);
check(rows.length >= 20 && vrow("First version").files === null && asked < rows.length, `rows below the view are not asked for yet (${asked} asked for ${rows.length} rows)`);
await evalJs(`document.querySelector('.vh .vh-scroll').scrollTop = 1e6; true`);
check(await waitFor(`/01-alpha\\.md/.test(${rowsListed}.find((r) => r.title === 'First version')?.files ?? '')`), "scrolled into view, the oldest row lists its files too");
await evalJs(`document.querySelector('.vh .vh-scroll').scrollTop = 0; true`);
await sleep(300);

// Find: by a version's note or a file it changed.
await type('.vh .find input', "02-beta");
check(await waitFor(`(() => { const r = ${rowsListed}; return r.length > 0 && r.some((x) => x.title === 'Tightened the opening') && !r.some((x) => x.title === 'Checked the proofs'); })()`, 10000), "finding a file lists only the versions that changed it");
await type('.vh .find input', "");
check(await waitFor(`${rowsListed}.some((r) => r.title === 'Checked the proofs')`), "and clearing it lists them all again");

// The keyboard moves through the list.
await evalJs(`document.querySelector('.vh .vh-scroll > ul:not(.online) .row').click(); true`);
check(await waitFor(`document.querySelector('.vh .dhead h2')?.textContent.trim() === 'Tightened the opening'`), "clicking a row selects it");
await evalJs(`document.querySelector('.vh .row.selected').focus(); true`);
await press("ArrowDown", "ArrowDown", 40);
check(await waitFor(`document.querySelector('.vh .dhead h2')?.textContent.trim() !== 'Tightened the opening' && document.activeElement?.classList.contains('selected')`), "Down selects the next version and follows it with focus");
await evalJs(`document.querySelector('.vh .vh-scroll > ul:not(.online) .row').click(); true`);
check(await waitFor(`!!document.querySelector('.vh .compare-view .cm-editor')`), "a changed text file opens its comparison");
await screenshot(join(tmpdir(), "online-copy-compare.png"));

// Pages renders the selected version when asked for; selecting another closes them.
await click(".vh .tabs [role='tab']", "Pages");
check(await waitFor(`!!document.querySelector('.vh .pages iframe') || /Couldn't show/.test(document.querySelector('.vh .pages')?.textContent ?? '')`, 60000), "Pages renders the selected version when asked");
const pagesUrl = await evalJs(`document.querySelector('.vh .pages iframe')?.src ?? null`);
await sleep(1500);
await screenshot(join(tmpdir(), "online-copy-history-pages.png"));
await evalJs(`[...document.querySelectorAll('.vh .vh-scroll > ul:not(.online) .row')].find((b) => b.querySelector('.t')?.textContent.trim() === 'Checked the proofs').click(); true`);
check(await waitFor(`document.querySelector('.vh .dhead h2')?.textContent.trim() === 'Checked the proofs' && !document.querySelector('.vh .pages') && /This version changed nothing/.test(document.querySelector('.vh .vh-detail').textContent)`), "selecting another version shows what it changed, not pages");
if (pagesUrl) {
  let closed = false;
  for (let i = 0; i < 40 && !closed; i++) {
    closed = await fetch(pagesUrl).then(() => false, () => true);
    if (!closed) await sleep(250);
  }
  check(closed, "and the pages it was showing are closed");
}

// Restore asks once, in a box over the page.
await click(".vh .restore > button");
check(await waitFor(`/saved as a version first/.test(document.querySelector('.vh .confirm')?.textContent ?? '')`, 3000), "Restoring says your current work is saved as a version first");
check((await evalJs(`[...document.querySelectorAll('.vh .confirm button')].map((b) => b.textContent.trim()).join('|')`)) === "Cancel|Restore the whole book", "and asks Cancel or Restore the whole book");
await click(".vh .confirm button", "Cancel");

// Closing gives focus back to the indicator; Escape closes it too.
await click('.vh .vh-icon[aria-label="Close version history"]');
check(await waitFor(`!document.querySelector('.vh')`) && (await waitFor(focusOnIndicator, 3000)), "× closes Version history, and focus goes back to the indicator");
await openSheet("quiet");
await click(`${sheet} .row-btn`, "Version history…");
check(await waitFor(`!!document.querySelector('.vh .row.selected')`), "opened again, it is on the newest version");
await press("Escape", "Escape", 27);
check(await waitFor(`!document.querySelector('.vh')`) && (await waitFor(focusOnIndicator, 3000)), "Escape closes Version history, and focus goes back to the indicator");

// ── 5. New draft, asked in the sheet ─────────────────────────────────────────
await openSheet("quiet");
const newForm = `${sheet} form[aria-label="New draft"]`;
await click(`${sheet} .new-draft`);
check(await waitFor(`!!document.querySelector('${newForm} input')`, 3000), "New draft asks for a name in the sheet");
check(await waitFor(`document.activeElement === document.querySelector('${newForm} input')`, 3000), "the name field has focus");
await press("Escape", "Escape", 27);
check(await waitFor(`!document.querySelector('${newForm}')`, 3000) && (await evalJs(`!!document.querySelector('${sheet}')`)), "Escape closes the question, not the sheet");
await click(`${sheet} .new-draft`);
await waitFor(`!!document.querySelector('${newForm} input')`, 3000);
await type(`${newForm} input`, "Third edition");
await sleep(100);
const newText = await evalJs(`document.querySelector('${newForm}').textContent.replace(/\\s+/g, ' ')`);
check(!newText.includes("It will be called") && newText.includes("It starts as a copy of Main draft, and you switch to it."), `it says what it does, and nothing about hyphens (${newText})`);
await screenshot(join(tmpdir(), "online-copy-new.png"));
await click(`${newForm} button[type="submit"]`);
check(await waitFor(`${indState} === 'draft' && ${indText} === 'Third edition'`, 15000), `the new draft is open: the indicator is its name (${await evalJs(indText)})`);
const draftTitle = await evalJs(`document.querySelector('${ind}').title`);
check(draftTitle === "You are writing in Third edition. Click for drafts.", `its tooltip (${draftTitle})`);
const created = await evalJs(`window.__revisions.calls.find((c) => c.path === 'create-revision')?.body`);
check(created?.name === "Third edition", "the typed name went to the host (it normalises it)");
await press("Escape", "Escape", 27);
await waitFor(`!document.querySelector('${sheet}')`, 3000);
await openSheet("draft");
check(await waitFor(`${sheetTitle} === 'Drafts' && ${draftNames}[0] === 'Third edition' && ${draftNames}[1] === 'Main draft'`), `the draft pill opens the Drafts sheet: the open draft, then the Main draft (${await evalJs(draftNames)})`);
check(!(await evalJs(`!!document.querySelector('${sheet} input[role="switch"]')`)), "with no switch in it");
await screenshot(join(tmpdir(), "online-copy-drafts.png"));

// ── 6. Rename… (an online draft, and one only online) ────────────────────────
const askText = (sel) => evalJs(`document.querySelector(${JSON.stringify(sel)})?.textContent.replace(/\\s+/g, ' ').trim() ?? ''`);
await draftMenu("release 1", "Rename…");
const renameForm = `${sheet} form.rename`;
check(await waitFor(`!!document.querySelector('${renameForm} input')`), "Rename… asks in the row");
await type(`${renameForm} input`, "first edition");
await sleep(100);
check((await askText(renameForm)).includes("This also renames it in the online copy. Anyone else working on it keeps the old name until they switch to the new one."), "an online rename says it renames online too");
await screenshot(join(tmpdir(), "online-copy-rename.png"));
await click(`${renameForm} button[type="submit"]`);
check(await waitFor(`!document.querySelector('${renameForm}') && ${draftNames}.includes('first edition')`), "the draft is renamed");
await draftMenu("editors pass", "Rename…");
await waitFor(`!!document.querySelector('${renameForm} input')`);
await type(`${renameForm} input`, "editors final");
await sleep(100);
check((await askText(renameForm)).includes("It is renamed in the online copy."), "an online-only rename says where it happens");
await click(`${renameForm} button[type="submit"]`);
check(await waitFor(`${draftNames}.includes('editors final')`), "the online-only draft is renamed");
check(await evalJs(`window.__revisions.calls.some((c) => c.path === 'rename-revision' && c.body.from === 'editors-pass' && c.body.to === 'editors final')`), "the host was asked to rename it");

// ── 7. Delete… (one question in the row, one confirmation) ───────────────────
const deleteAsk = (name) => `${sheet} [role="group"][aria-label="Delete ${name}"]`;
const askButtons = (name) => evalJs(`[...document.querySelectorAll('${deleteAsk(name)} button')].map((b) => b.textContent.trim()).join('|')`);
const askReady = (name) => waitFor(`(() => { const b = [...document.querySelectorAll('${deleteAsk(name)} button')]; return b.length > 1 && b.every((x) => !x.disabled); })()`);
const askClick = (name, label) => click(`${deleteAsk(name)} button`, label);
const gone = (name) => waitFor(`!document.querySelector('${deleteAsk(name)}') && !${draftNames}.includes(${JSON.stringify(name)})`);
const deleteCalls = (name) => evalJs(`JSON.stringify(window.__revisions.calls.filter((c) => c.path === 'delete-revision' && c.body.name === ${JSON.stringify(name)}).map((c) => ({ everywhere: !!c.body.everywhere, discard: !!c.body.discard })))`);

await draftMenu("first edition", "Delete…");
check(await askReady("first edition"), "Delete… asks once, in the row");
check((await askButtons("first edition")) === "Cancel|Delete on this computer only|Delete everywhere", `an online draft offers this computer only, or everywhere (${await askButtons("first edition")})`);
check((await askText(deleteAsk("first edition"))).includes("Every version in it is also in another draft, so none is lost."), "and says nothing is lost");
check(await evalJs(`!document.querySelector('[aria-modal="true"]')`), "never in a dialog");
await askClick("first edition", "Delete everywhere");
check(await gone("first edition"), "deleted everywhere");
check((await deleteCalls("first-edition")) === '[{"everywhere":true,"discard":false}]', `the host was asked once, to delete it everywhere (${await deleteCalls("first-edition")})`);

await draftMenu("second edition", "Delete…");
check(await waitFor(`/2 versions aren't in any other draft\\. Deleting it loses them for good/.test(document.querySelector('${deleteAsk("second edition")} .warn')?.textContent.replace(/\\s+/g, ' ') ?? '')`), "a draft holding versions found nowhere else says so in the one question, naming how many");
await screenshot(join(tmpdir(), "online-copy-delete.png"));
await askReady("second edition");
await askClick("second edition", "Delete");
check(await gone("second edition"), "and one click on Delete deletes it");
check((await deleteCalls("second-edition")) === '[{"everywhere":false,"discard":true}]', `with one call, which says the loss was agreed to (${await deleteCalls("second-edition")})`);

await draftMenu("late draft", "Delete…");
check(await askReady("late draft") && (await askText(deleteAsk("late draft"))).includes("It is only in the online copy.") && (await askButtons("late draft")) === "Cancel|Delete", "an online-only draft says where it is, with one Delete");
await askClick("late draft", "Delete");
check(await gone("late draft"), "the online-only draft is gone");
check((await deleteCalls("late-draft")) === '[{"everywhere":true,"discard":false}]', "the host was asked to delete it from the online copy");

await draftMenu("side project", "Delete…");
check(await waitFor(`/3 versions/.test(document.querySelector('${deleteAsk("side project")} .warn')?.textContent ?? '')`), "an online-only draft holding versions found nowhere else says so too");
await askReady("side project");
await askClick("side project", "Delete");
check(await gone("side project"), "and is deleted in one step");
check(await evalJs(`${draftNames}.length === 4 && !document.querySelector('${sheet} input.find')`), "five drafts or fewer: no Find");

// ── 8. Switch ────────────────────────────────────────────────────────────────
await click(`${sheet} button[aria-label="Switch to editors final"]`);
check(await waitFor(`${indText} === 'editors final' && ${draftNames}[0] === 'editors final'`, 15000), "Switch opens an online-only draft, and the indicator follows");
await click(`${sheet} button[aria-label="Switch to Main draft"]`);
check(await waitFor(`${indState} === 'quiet' && ${indText} === ''`, 15000), "back on the Main draft, the indicator is the quiet cloud again");
await escapeSheet("drafts");

// ── 9. sending by hand: the switch in the Quiet sheet, then the quiet cloud's tooltip ─
await openSheet("quiet");
await click(`${sheet} .sheet-body input[role="switch"]`);
check(await saved((s) => s.versionHistory.autoSync, false), "turning the switch off in the Quiet sheet saves it");
await escapeSheet("quiet");
await evalJs(`window.dispatchEvent(new Event('focus')); true`);
const quietTitle = `document.querySelector('${ind}').title`;
// Two drafts were never sent: the cloud does not say "Everything is sent".
check(await waitFor(`/^This draft is sent\\. appendix and Third edition are only on this computer\\. Ada changed Beta Chapter (at|on) /.test(${quietTitle})`, 15000), `checked, nothing waiting: the cloud's tooltip says this draft is sent, which drafts are only here, and who changed what last (${await evalJs(quietTitle)})`);
check(await evalJs(`document.querySelector('${ind}').getAttribute('aria-label') === ${quietTitle}`), "the same words for a screen reader");
await screenshot(join(tmpdir(), "online-copy-bar-quiet.png"));
await openSheet("quiet");
check(/^Online at github\.com\/ada\/harbor-lights\. Ada changed Beta Chapter/.test((await evalJs(`document.querySelector('${sheet} .note')?.textContent.trim()`)) ?? ""), "the Quiet sheet says it too, under where the online copy is");
check(await evalJs(`document.querySelector('${sheet} .sheet-body input[role="switch"]').checked === false`), "and the switch shows sending by hand");
await escapeSheet("quiet");

// ── 10. two places both changed: "2 to choose", and the Choose sheet ─────────
await evalJs(`window.__review = { files: Object.values(window.__files) }; window.__sync.updatesOnline = true; window.dispatchEvent(new Event('focus')); true`);
check(await waitFor(`${indState} === 'choose' && ${indText} === '2 to choose'`, 15000), `a file changed in the same two places on both sides: "2 to choose" (${await evalJs(indText)})`);
const chooseTitle = await evalJs(`document.querySelector('${ind}').title`);
check(chooseTitle === "You and Grace changed the same words. Click to choose what to keep.", `its tooltip names who, by first name (${chooseTitle})`);
await sleep(1500);
check(!(await evalJs(`!!(${prompt})`)), "no notice says what the indicator says (no new-changes toast)");
await openSheet("choose");
const places = `[...document.querySelectorAll('${sheet} .choose fieldset.place')]`;
const answers = () => evalJs(`${places}.map((f) => [...f.querySelectorAll('input[type="radio"]')].map((r) => (r.checked ? 'x' : '-')).join('')).join('|')`);
check(await waitFor(`${places}.length === 2 && ${places}.every((f) => f.querySelectorAll('.row').length === 2)`), "both places are in the sheet, each with its two sides");
const choose = await evalJs(`(() => {
  const s = document.querySelector('${sheet}');
  return {
    title: s.querySelector('h2').textContent.trim(), note: s.querySelector('.note')?.textContent.trim(),
    first: [...s.querySelectorAll('fieldset.place')][0].innerText.replace(/\\s+/g, ' ').trim(),
    left: s.querySelector('.foot-note')?.textContent.trim(),
    primary: s.querySelector('.sheet-foot .app-btn-primary')?.textContent.trim(), disabled: s.querySelector('.sheet-foot .app-btn-primary')?.disabled,
  };
})()`);
log(`choose sheet: ${JSON.stringify(choose)}`);
check(choose.title === "You and Grace both changed Gamma Chapter" && choose.note === "Grace gets what you keep when you send.", `it says who changed what, and who gets the answer (${choose.title} / ${choose.note})`);
check(choose.first.includes("You The storm broke early. Grace The storm broke late."), `each side as prose, named (${choose.first})`);
check(choose.left === "2 left" && choose.disabled && choose.primary === "Apply 2 choices", `nothing applies before each has an answer; the button says what it will apply (${choose.left}, ${choose.primary})`);
check((await answers()) === "--|--", "no side is picked for the author");
await screenshot(join(tmpdir(), "online-copy-choose.png"));
await evalJs(`${places}[0].querySelectorAll('input[type="radio"]')[1].click(); true`);
check(await waitFor(`document.querySelector('${sheet} .foot-note')?.textContent.trim() === '1 left'`), `one answered: "1 left" (${await answers()})`);
check(await evalJs(`!!${places}[0].querySelector('.row.chosen .edit[aria-label="Edit"]')`), "the side kept can be edited (the pencil)");
// Closed and opened again, the answer is still there.
await escapeSheet("choose");
await openSheet("choose");
check(await waitFor(`${places}.length === 2`) && (await answers()) === "-x|--", `the choice made is kept across closing the sheet (${await answers()})`);
check(await evalJs(`document.querySelector('${sheet} .foot-note')?.textContent.trim() === '1 left'`), "and so is what is left");
await evalJs(`${places}[1].querySelectorAll('input[type="radio"]')[0].click(); true`);
check(await waitFor(`(() => { const b = document.querySelector('${sheet} .sheet-foot .app-btn-primary'); return !b.disabled && b.textContent.trim() === 'Apply 2 choices'; })()`), "all answered, Apply 2 choices");
const passesBefore = await evalJs(`window.__sync.calls.length`);
await click(`${sheet} .sheet-foot .app-btn-primary`);
check(await waitFor(`window.__sync.calls.length === ${passesBefore + 1}`), "Apply runs one pass");
const applied = await evalJs(`window.__sync.calls.at(-1)`);
check(applied.push === false && JSON.stringify(applied.choices.map((c) => [c.path, c.use])) === '[["03-gamma.md",["online","mine"]]]', `sending by hand, it is Get latest (push: false) with what the author chose (${JSON.stringify(applied)})`);
check(await waitFor(`document.querySelector('${sheet} .sheet-foot .app-btn-primary')?.textContent.trim() === 'Applying…'`), "Apply reads Applying… while it runs");
// Grace's changes are in; this computer's change and her picture wait.
await evalJs(`window.__review = { files: [window.__files.alpha, window.__files.plate] }; window.__sync.updatesOnline = false; window.__sync.release(); true`);
check(await waitFor(`!document.querySelector('${sheet}')`, 10000), "nothing left to choose: the sheet closes");

// ── 11. "1 not sent": the By-hand sheet ──────────────────────────────────────
check(await waitFor(`${indState} === 'by-hand' && ${indText} === '1 not sent'`, 10000), `what is left to send: "1 not sent" (${await evalJs(indText)})`);
check((await evalJs(`document.querySelector('${ind}').title`)) === "1 not sent. Click to send or get changes.", "its tooltip says a click sends or gets");
await openSheet("by-hand");
const groupsText = `[...document.querySelectorAll('${sheet} .review-files section')].map((g) => g.querySelector('h4').textContent.trim() + ': ' + [...g.querySelectorAll('.file .name')].map((n) => n.textContent.trim()).join(', ')).join(' | ')`;
check(await waitFor(`${groupsText} === 'Coming in from Grace Ito: plate-1 | Going online: Alpha Chapter'`), `it lists what comes in and what goes, by name (${await evalJs(groupsText)})`);
check((await evalJs(sheetTitle)) === "Changes to send and get" && (await footButtons()) === "Get only|Send and get", `Get only and Send and get (${await evalJs(sheetTitle)}: ${await footButtons()})`);
await screenshot(join(tmpdir(), "online-copy-by-hand.png"));
// A name opens the chapter: who changed it, and Undo, which asks first.
await click(`${sheet} .file[data-path="01-alpha.md"]`);
check(await waitFor(`${sheetTitle} === 'Alpha Chapter' && document.querySelector('${sheet} .head .in')?.textContent.trim() === 'You changed 1 paragraph'`), "a name opens the chapter, with who changed it");
check(await evalJs(`!!document.querySelector('${sheet} .sheet-head button[aria-label="All changes"]')`), "and the way back to all changes");
await click(`${sheet} .head .act button`, "Undo");
check(await waitFor(`/Your changes will be lost/.test(document.querySelector('${sheet} .head.ask')?.textContent ?? '')`), "Undo asks first, saying what is lost");
await click(`${sheet} .head.ask button`, "Cancel");
check(await waitFor(`!document.querySelector('${sheet} .head.ask')`) && (await evalJs(`window.__sync.putBack.length === 0`)), "Cancel undoes nothing");
await click(`${sheet} .head .act button`, "Undo");
await waitFor(`!!document.querySelector('${sheet} .head.ask')`);
await click(`${sheet} .head.ask button`, "Undo changes");
check(await waitFor(`window.__sync.putBack.length === 1`) && (await evalJs(`JSON.stringify(window.__sync.putBack[0].files) === '["01-alpha.md"]'`)), "Undo changes puts only that chapter back");
check(await waitFor(`${groupsText} === 'Coming in from Grace Ito: plate-1' && /^Undid your changes to Alpha Chapter/.test(document.querySelector('${sheet} .said')?.textContent.trim() ?? '')`), `it leaves the list, and the sheet says what it did (${await evalJs(groupsText)})`);
// Leave out the picture, then get only: what was chosen goes with the pass.
await click(`${sheet} input.take[aria-label="Take plate-1"]`);
check(await waitFor(`!document.querySelector('${sheet} input.take').checked && /What you leave out is undone online too/.test(document.querySelector('${sheet} .review-files')?.textContent ?? '')`), "an incoming change can be left out, and the sheet says what that means");
await footClick("Get only");
check(await waitFor(`window.__sync.calls.length === ${passesBefore + 2}`), "Get only runs one pass");
check(await waitFor(`document.querySelector('${sheet} .sheet-foot .foot-actions button')?.textContent.trim() === 'Getting…'`), `Get only reads Getting… while it runs (${await footButtons()})`);
const gotOnly = await evalJs(`window.__sync.calls.at(-1)`);
check(gotOnly.push === false && JSON.stringify(gotOnly.choices.map((c) => [c.path, c.use])) === '[["art/plate-1.png","mine"]]', `it sends nothing (push: false), and leaves the picture out (${JSON.stringify(gotOnly.choices)})`);
// The author writes on: one chapter to send.
await evalJs(`window.__review = { files: [window.__files.alpha] }; window.__sync.release(); true`);
check(await waitFor(`${groupsText} === 'Going online: Alpha Chapter' && ${sheetTitle} === '1 not sent'`, 10000), `then only what goes is listed (${await evalJs(groupsText)})`);
check((await footButtons()) === "Get only|Send and get", `the buttons stay put with nothing to get: Get only and Send and get (${await footButtons()})`);

// ── 12. a send that fails: the Problem sheet takes the By-hand sheet's place ─
await evalJs(`window.__sync.fail = "The online copy refused the changes."; true`);
await footClick("Send and get");
check(await waitFor(`window.__sync.calls.length === ${passesBefore + 3} && window.__sync.calls.at(-1).push === undefined`), "Send and get runs one full pass");
check(await waitFor(`document.querySelector('${sheet} .sheet-foot .foot-actions .app-btn-primary')?.textContent.trim() === 'Sending…'`), "it reads Sending… while it runs");
await evalJs(`window.__sync.release(); true`);
check(await waitFor(`${indState} === 'problem' && ${indText} === "Can't send"`, 10000), `the indicator says it can't send (${await evalJs(indText)})`);
check(await waitFor(`${sheetTitle} === "Can't send to the online copy"`, 5000), `the open sheet becomes the Problem sheet (${await evalJs(sheetTitle)})`);
await sleep(800);
check(!(await evalJs(`[...document.querySelectorAll('.toast')].some((t) => /refused|Couldn't finish sending/.test(t.textContent))`)), "and no notice repeats what the sheet says");
const waitingLine = `document.querySelector('${sheet} .waiting')?.textContent.replace(/\\s+/g, ' ').trim()`;
check(await waitFor(`${waitingLine} === 'Waiting to go: Alpha Chapter'`), `it names what is waiting to go, on one line (${await evalJs(waitingLine)})`);
await screenshot(join(tmpdir(), "online-copy-failing.png"));
const fixes = await otherFixes();
check(fixes === "Check the connection|Sign in again|Repair…|Start over…", `Other fixes…, once sending can work (${fixes})`);
check((await footButtons()).endsWith("Try again"), `and Try again (${await footButtons()})`);
// Try again, clicked the way a person does: the button disables itself and focus drops to <body>.
const tryAgain = `[...document.querySelectorAll('${sheet} .sheet-foot .foot-actions button')].find((b) => /Try again|Sending…/.test(b.textContent))`;
check(await mouseClick(tryAgain), "Try again, clicked");
check(await waitFor(`!!(${tryAgain})?.disabled`), "it is disabled while it sends");
await evalJs(`window.__sync.release(); true`);
check(await waitFor(`/couldn't|refused|Still/i.test(document.querySelector('${sheet} .said[role="alert"]')?.textContent ?? '') && ${sheetTitle} === "Can't send to the online copy"`, 10000), `a failed Try again keeps the sheet, and says why (${await evalJs(`document.querySelector('${sheet} .said')?.textContent.trim()`)})`);
const focusAfter = await evalJs(`document.activeElement === document.body ? "body" : document.activeElement?.closest('${sheet}') ? "in the sheet" : String(document.activeElement?.tagName)`);
log(`focus after Try again: ${focusAfter}`);
await press("Escape", "Escape", 27);
check(await waitFor(`!document.querySelector('${sheet}')`, 3000), `Escape after Try again still closes the sheet (focus was ${focusAfter})`);
// It works now.
await evalJs(`window.__sync.fail = null; window.__review = { files: [] }; true`);
await openSheet("problem");
const passesNow = await evalJs(`window.__sync.calls.length`);
await mouseClick(tryAgain);
check(await waitFor(`window.__sync.calls.length === ${passesNow + 1}`), "Try again, once more, runs one pass");
await evalJs(`window.__sync.release(); true`);
check(await waitFor(`${indState} === 'quiet' && ${sheetTitle} === 'This draft is sent'`, 10000), `once it works, the Quiet sheet takes the Problem sheet's place (${await evalJs(sheetTitle)})`);
await escapeSheet("quiet");

// ── 13. another draft (#524): the Main draft has work this draft lacks ───────
await openSheet("quiet");
await click(`${sheet} button[aria-label="Switch to appendix"]`);
check(await waitFor(`${indText} === 'appendix'`, 15000), "on another draft, the indicator is its name");
await escapeSheet("drafts");
await evalJs(`window.__online.mainDraft = { count: 4 }; window.__sync.mainDraftMoved = true; window.dispatchEvent(new Event('focus')); true`);
const mainNotice = `[...document.querySelectorAll('.toast')].find((t) => t.querySelector('.toast-message')?.textContent.trim() === "The Main draft has 4 changes this draft doesn't have yet.")`;
check(await waitFor(`!!(${mainNotice})`, 15000), "the next online check says the Main draft has 4 changes this draft doesn't have yet");
await screenshot(join(tmpdir(), "online-copy-from-main.png"));
const passesBeforeMain = await evalJs(`window.__sync.calls.length`);
await evalJs(`(${mainNotice}).querySelector('.toast-action')?.click(); true`);
check(await waitFor(`/^Bring into appendix$/.test(${sheetTitle} ?? '')`), `Bring in… opens bringing it in, in the sheet (${await evalJs(sheetTitle)})`);
check((await evalJs(`window.__sync.calls.length`)) === passesBeforeMain, "and nothing ran");
await press("Escape", "Escape", 27);
await waitFor(`!document.querySelector('${sheet}')`, 3000);
await evalJs(`window.__sync.mainDraftMoved = false; delete window.__online.mainDraft; true`);
await openSheet("draft");
await click(`${sheet} button[aria-label="Switch to Main draft"]`);
check(await waitFor(`${indState} === 'quiet'`, 15000), "back on the Main draft");
await escapeSheet("drafts");

// ── 14. no second button gets or sends; automatic sending on or off ─────────
const barButtons = `[...document.querySelectorAll('.status-bar .status-left button')].map((b) => (b.querySelector('.text')?.textContent.trim() || b.getAttribute('aria-label') || b.textContent.trim()))`;
const onlyIndicator = async (what) => {
  const labels = await evalJs(barButtons);
  check(!labels.some((l) => /^(Update|Updating…|Get changes|Send now|Get latest|Send and get|Get only|Sync)$/.test(l)), `${what}: no second button to get or send (${labels.join(", ")})`);
};
await onlyIndicator("automatic sending off");
await openSettings();
await evalJs(`(() => { const sw = document.querySelector('#settings-autosync'); sw.checked = true; sw.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
check(await saved((s) => s.versionHistory.autoSync, true), "Settings turns automatic sending back on");
await closeSettings();
await openSheet("quiet");
check(await evalJs(`document.querySelector('${sheet} .sheet-body input[role="switch"]').checked`), "the Quiet sheet's switch follows Settings");
await escapeSheet("quiet");
await onlyIndicator("automatic sending on");
await screenshot(join(tmpdir(), "online-copy-bar-auto.png"));

// ── 15. narrow: the bar still fits; the sheet is a bottom sheet ──────────────
await evalJs(`window.__review = { files: [window.__files.alpha, window.__files.plate] }; window.__sync.updatesOnline = true; true`);
await openSettings();
await evalJs(`(() => { const sw = document.querySelector('#settings-autosync'); sw.checked = false; sw.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
check(await saved((s) => s.versionHistory.autoSync, false), "(sending by hand again, so there is a pill to fit)");
await closeSettings();
await evalJs(`window.dispatchEvent(new Event('focus')); true`);
check(await waitFor(`${indText} === '1 not sent'`, 10000), `a pill: "1 not sent" (${await evalJs(indText)})`);
for (const width of [700, 260]) {
  await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(800);
  const narrow = await evalJs(`(() => {
    const bar = document.querySelector('.status-bar').getBoundingClientRect();
    const pill = document.querySelector('${ind}');
    const text = pill.querySelector('.text');
    const rects = [...document.querySelectorAll('.status-bar button')].map((b) => b.getBoundingClientRect());
    return {
      spill: rects.some((r) => r.right > bar.right + 1 || r.left < bar.left - 1),
      tooltip: pill.title.length > pill.textContent.trim().length,
      ellipsis: !text || (getComputedStyle(text).textOverflow === 'ellipsis' && getComputedStyle(text).overflow === 'hidden'),
      beforeSettings: pill.getBoundingClientRect().right <= document.querySelector('.status-bar button[aria-label="Settings"]').getBoundingClientRect().left,
    };
  })()`);
  check(!narrow.spill && narrow.tooltip && narrow.ellipsis && narrow.beforeSettings, `at ${width}px the bar still fits, the pill before Settings, with its full sentence in the tooltip (${JSON.stringify(narrow)})`);
  if (width === 260) await screenshot(join(tmpdir(), "online-copy-bar-narrow.png"));
}
await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
await sleep(800);
await openSheet("by-hand, 390px");
await sleep(400);
const bottom = await evalJs(`(() => { const r = document.querySelector('${sheet}').getBoundingClientRect(); const s = document.querySelector('.status-bar').getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width, bottom: r.bottom, barTop: s.top }; })()`);
check(bottom.left >= 0 && bottom.width >= 389 && bottom.bottom <= bottom.barTop + 1, `at 390px the sheet is a bottom sheet across the window, above the bar (${JSON.stringify(bottom)})`);
await screenshot(join(tmpdir(), "online-copy-sheet-390.png"));
await escapeSheet("by-hand, 390px");
await send("Emulation.clearDeviceMetricsOverride");
await sleep(500);

// ── 16. the Settings, Accounts and Open from GitHub controls 0.11.22 had (#481) ─
check(!(await evalJs(`!!(${prompt})`)), "(no new-changes toast)");
/** Set a field's value and fire the event the page listens for. */
const setField = (selector, value, event) =>
  evalJs(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    el.value = ${JSON.stringify(value)};
    el.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true }));
    return true;
  })()`);
const resetIn = (group) => `document.querySelector('[aria-labelledby="${group}"] button.reset')`;
const menuOpen = `!!document.querySelector('[role="menu"]')`;
/** Shift+F10 in the preview: its listener lives in the book frame, so a click on `spot` puts the keyboard there first. */
async function shiftF10(spot) {
  await send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", buttons: 1, clickCount: 1, ...spot });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", buttons: 0, clickCount: 1, ...spot });
  await sleep(500);
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "F10", code: "F10", windowsVirtualKeyCode: 121, modifiers: 8 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "F10", code: "F10", windowsVirtualKeyCode: 121, modifiers: 8 });
}
/** Right-click the preview at `spot` the way a person does. */
async function rightClick(spot) {
  await send("Input.dispatchMouseEvent", { type: "mousePressed", button: "right", buttons: 2, clickCount: 1, ...spot });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "right", buttons: 0, clickCount: 1, ...spot });
}

// A point on the first page that the preview answers with a menu target.
await evalJs(`(() => {
  let id = 800000;
  window.__ask = (cmd, args) => new Promise((res) => {
    const f = document.querySelector('iframe');
    if (!f) return res(null);
    const myId = ++id;
    const h = (e) => {
      if (e.data?.type === 'gutterpress:reply' && e.data.id === myId) { window.removeEventListener('message', h); res(e.data.result); }
    };
    window.addEventListener('message', h);
    f.contentWindow.postMessage({ type: 'gutterpress:cmd', id: myId, cmd, args }, '*');
    setTimeout(() => { window.removeEventListener('message', h); res(null); }, 4000);
  });
  return true;
})()`);
/** A point the preview answers with a block (the viewer answers whether or not the menu is on). */
async function findBlock() {
  for (let i = 0; i < 60; i++) {
    const at = await evalJs(`(async () => {
      const f = document.querySelector('iframe');
      if (!f) return null;
      const r = f.getBoundingClientRect();
      for (let y = 40; y < r.height - 40; y += 16) for (let x = 20; x < r.width - 20; x += 24) {
        const t = await window.__ask('getContextTargetAt', [{ x, y }]);
        if (t && t.kind === 'block') return { x: Math.round(r.left + x), y: Math.round(r.top + y) };
      }
      return null;
    })()`);
    if (at) return at;
    await sleep(1000);
  }
  return null;
}
let spot = await findBlock();
check(!!spot, `the preview has a block to right-click (${JSON.stringify(spot)})`);
await rightClick(spot);
check(await waitFor(menuOpen, 8000), "(control) right-clicking a block in the preview opens its menu");
await press("Escape", "Escape", 27);
check(await waitFor(`!${menuOpen}`, 3000), "(control) Escape closes it");
await shiftF10(spot);
check(await waitFor(menuOpen, 8000), "(control) so does Shift+F10");
await press("Escape", "Escape", 27);
check(await waitFor(`!${menuOpen}`, 3000), "(control) Escape closes it");

// Settings: the groups, each with its Reset, and the Preview controls.
await click('.status-bar button[aria-label="Settings"]');
check(await waitFor(`!!document.querySelector('#settings-preview')`), "Settings opened");
const groups = await evalJs(`[...document.querySelectorAll('.app-view section.group')].map((g) => ({ title: g.querySelector('h2').textContent.trim(), reset: !!g.querySelector('button.reset') }))`);
check(
  JSON.stringify(groups) === JSON.stringify([
    { title: "How you use Gutterpress", reset: false },
    { title: "Appearance", reset: true },
    { title: "Preview", reset: true },
    { title: "Editor", reset: true },
    { title: "Saving", reset: true },
    { title: "Accounts", reset: false },
  ]),
  `Settings: How you use Gutterpress, Appearance, Preview, Editor, Saving, Accounts, a Reset on each group of settings (${JSON.stringify(groups)})`,
);
const previewControls = await evalJs(`(() => {
  const g = document.querySelector('[aria-labelledby="settings-preview"]');
  return {
    zoom: g.querySelector('#settings-zoom')?.value,
    zoomOptions: [...g.querySelectorAll('#settings-zoom option')].map((o) => o.textContent.trim()),
    contextMenu: g.querySelector('#settings-context-menu')?.checked,
    strength: [...g.querySelectorAll('input[name="settings-overlay-strength"]')].map((r) => r.value + (r.checked ? "*" : "")),
    colours: [...g.querySelectorAll('input[type="color"]')].map((c) => document.querySelector('label[for="' + c.id + '"]').textContent.trim() + " " + c.value),
  };
})()`);
log(`Preview group: ${JSON.stringify(previewControls)}`);
check(previewControls.zoom === "fit-width" && previewControls.zoomOptions.join() === "Fit to width,25%,50%,75%,100%,125%,150%,200%", "Default zoom: Fit to width, from the zoom menu's levels");
check(previewControls.contextMenu === true, "Right-click menu in the preview: on");
check(previewControls.strength.join() === "subtle,normal*,strong", "Print overlay strength: Subtle, Normal (chosen), Strong");
check(
  previewControls.colours.join("|") === "Bleed #e5484d|Safe area: text #2f80ed|Safe area: art #a855f7|Page margins #1a9c6b",
  "one overlay colour per layer, each with its default",
);
check(await evalJs(`document.querySelector('#settings-preview-bg')?.value === '#5a5a5a'`), "Appearance has the Preview background, #5a5a5a");

// Each control saves its 0.11.22 key at once.
await setField("#settings-preview-bg", "#203040", "input");
check(await saved((s) => s.appearance.previewBg, "#203040"), "Preview background saves appearance.previewBg");
await setField("#settings-zoom", "1.5", "change");
check(await saved((s) => s.preview.defaultZoom, "1.5"), "Default zoom saves preview.defaultZoom");
check(await waitFor(`document.querySelector('.zoom-menu .zoom-label')?.textContent.trim() === '150%'`), "the preview's zoom follows it (150%)");
await click('input[name="settings-overlay-strength"][value="strong"]');
check(await saved((s) => s.preview.marginOverlayStrength, "strong"), "Strong saves preview.marginOverlayStrength");
await setField("#settings-overlay-color-bleed", "#ff8800", "input");
check(await saved((s) => s.preview.overlayColors, { bleed: "#ff8800", safe: "#2f80ed", art: "#a855f7", margins: "#1a9c6b" }), "a layer's colour saves preview.overlayColors, the others kept");
await click("#settings-context-menu");
check(await saved((s) => s.preview.contextMenu, false), "turning the right-click menu off saves preview.contextMenu: false");
await screenshot(join(tmpdir(), "online-copy-settings-preview.png"));
await click('button[aria-label="Close settings"]');
check(await waitFor(`!document.querySelector('#settings-preview')`), "Settings closed");

// Off means off: no menu from the mouse or Shift+F10, on a point that is a block at this zoom.
spot = await findBlock();
check(!!spot, `the preview still has a block to right-click at 150% (${JSON.stringify(spot)})`);
await rightClick(spot);
await sleep(1500);
check(!(await evalJs(menuOpen)), "with it off, right-clicking the same block opens no menu");
await shiftF10(spot);
await sleep(1500);
check(!(await evalJs(menuOpen)), "nor does Shift+F10");

// Preview's Reset puts the whole section back: the menu works again, the zoom fits the width.
await click('.status-bar button[aria-label="Settings"]');
check(await waitFor(`!!document.querySelector('#settings-preview')`), "Settings opened");
check(await evalJs(`(${resetIn("settings-preview")}).getAttribute('aria-label') === 'Reset Preview'`), "Preview's Reset is named for its group");
await evalJs(`(${resetIn("settings-preview")}).click(); true`);
check(await saved((s) => [s.preview.contextMenu, s.preview.defaultZoom, s.preview.marginOverlayStrength, s.preview.overlayColors.bleed], [true, "fit-width", "normal", "#e5484d"]), "Reset (Preview) saves the defaults: menu on, Fit to width, Normal, the bleed colour");
check(await evalJs(`document.querySelector('#settings-context-menu').checked && document.querySelector('#settings-zoom').value === 'fit-width' && document.querySelector('input[name="settings-overlay-strength"][value="normal"]').checked && document.querySelector('#settings-overlay-color-bleed').value === '#e5484d'`), "and the controls show them");
check(await evalJs(`document.querySelector('#settings-preview-bg').value === '#203040'`), "Preview's Reset leaves Appearance alone");
await evalJs(`(${resetIn("settings-appearance")}).click(); true`);
check(await saved((s) => s.appearance.previewBg, "#5a5a5a"), "Reset (Appearance) puts the Preview background back");
await evalJs(`(() => { const sw = document.querySelector('#settings-problems'); sw.checked = false; sw.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
check(await saved((s) => s.editor.highlightProblems, false), "Mark problems in the editor, off");
await evalJs(`(${resetIn("settings-editor")}).click(); true`);
check(await saved((s) => s.editor.highlightProblems, true), "Reset (Editor) turns it back on");
// Saving's Reset turns automatic sending back on (it was off); the Reader check below wants it off again.
await evalJs(`(${resetIn("settings-saving")}).click(); true`);
check(await saved((s) => s.versionHistory.autoSync, true), "Reset (Saving) puts Send changes online automatically back on");
check(await evalJs(`document.querySelector('#settings-autosync').checked`), "and the switch shows it");
await evalJs(`(() => { const sw = document.querySelector('#settings-autosync'); sw.checked = false; sw.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
check(await saved((s) => s.versionHistory.autoSync, false), "(and off again, for the Reader check)");
await click('button[aria-label="Close settings"]');
check(await waitFor(`!document.querySelector('#settings-preview')`), "Settings closed");
spot = await findBlock();
await rightClick(spot);
check(await waitFor(menuOpen, 8000), "after the Reset, right-clicking a block opens its menu again");
await press("Escape", "Escape", 27);
check(await waitFor(`!${menuOpen}`, 3000), "Escape closes it");

// Open from GitHub (the start screen, from the status bar's Books) links to Accounts for any other Git host.
await click('.status-bar button[aria-label^="Books"]');
check(await waitFor(`!!document.querySelector('#landing-tab-troubleshooting')`), "the start screen opened");
// Troubleshooting is as it was (#481 leaves it alone): a picture for the record.
await click("#landing-tab-troubleshooting");
check(await waitFor(`!!document.querySelector('#landing-troubleshooting-tab-diagnostics')`), "Troubleshooting opened");
await click("#landing-troubleshooting-tab-diagnostics");
await waitFor(`!!document.querySelector('.troubleshooting .versions')`, 15000);
await screenshot(join(tmpdir(), "online-copy-troubleshooting.png"));
await click("#landing-tab-projects");
check(await waitFor(`[...document.querySelectorAll('.action-card')].some((b) => b.textContent.includes('Open from GitHub'))`), "the Books tab offers Open from GitHub");
await evalJs(`[...document.querySelectorAll('.action-card')].find((b) => b.textContent.includes('Open from GitHub'))?.click(); true`);
check(await waitFor(`!!document.querySelector('#github-dialog-title')`), "Open from GitHub opened");
const hint = await evalJs(`[...document.querySelectorAll('.dialog-body .hint.subtle')].map((p) => p.textContent.replace(/\\s+/g, " ").trim()).find((t) => t.startsWith('Using a different service'))`);
check(/^Using a different service \(GitLab, Gitea, Bitbucket…\)\? Open Accounts to sign in to it/.test(hint ?? ""), `it says where another service goes, with a link (${hint})`);
await screenshot(join(tmpdir(), "online-copy-github-dialog.png"));
await click(".dialog-body .link-btn", "Open Accounts");
check(await waitFor(`!!document.querySelector('button[aria-label="Close accounts"]') && !document.querySelector('#github-dialog-title')`), "Open Accounts closes Open from GitHub and opens Accounts");

// Accounts: Your name and email has its Reset; a known server links to its token page.
await setField("#accounts-name", "Ada Lovelace", "change");
check(await saved((s) => s.gitIdentity.authorName, "Ada Lovelace"), "a name typed in Accounts is saved");
await evalJs(`(${resetIn("accounts-identity")}).click(); true`);
check(await saved((s) => s.gitIdentity, { authorName: "", authorEmail: "" }), "Reset (Your name and email) clears them");
check(await evalJs(`document.querySelector('#accounts-name').value === ''`), "and the Name field shows it");
await click("button", "Add another service…");
check(await waitFor(`!!document.querySelector('.server-form input[placeholder="git.example.com"]')`), "Add another service… opens the form");
const tokenLink = `[...document.querySelectorAll('.server-form button.link')].map((b) => b.textContent.trim())[0]`;
check((await evalJs(tokenLink)) === "Show me how", "with no address, the link is the guide");
await type('.server-form input[placeholder="git.example.com"]', "gitea.example.com");
check(await waitFor(`${tokenLink} === 'Show me how on gitea.example.com'`), "typing a Gitea server links to its own token page");
await screenshot(join(tmpdir(), "online-copy-accounts-token-link.png"));
await type('.server-form input[placeholder="git.example.com"]', "git.example.com");
check(await waitFor(`${tokenLink} === 'Show me how'`), "a server Gutterpress doesn't know goes back to the guide");
await click(".server-form button", "Cancel");
await click('button[aria-label="Close accounts"]');
check(await waitFor(`!document.querySelector('button[aria-label="Close accounts"]')`), "Accounts closed, back on the start screen");
await click('button[aria-label="Close this screen"]');
check(await waitFor(`!document.querySelector('#landing-tab-troubleshooting')`), "back to the book");

check(!(await evalJs(`!!(${prompt})`)), "(and none raised while Settings and Accounts were open)");

// ── 17. a Reader sees none of it ─────────────────────────────────────────────
await click('.status-bar button[aria-label="Settings"]');
check(await waitFor(`!!document.querySelector('input[name="settings-role"][value="reader"]')`), "Settings opened");
await click('input[name="settings-role"][value="reader"]');
await evalJs(`document.querySelector('input[name="settings-role"][value="reader"]').dispatchEvent(new Event('change', { bubbles: true })); true`);
await evalJs(`document.querySelector('[role="dialog"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`);
check(await waitFor(`!document.querySelector('input[name="settings-role"]')`), "Settings closed");
check(await waitFor(`!document.querySelector('${ind}')`), "a Reader has no indicator");
const readerBar = await evalJs(`[...document.querySelectorAll('.status-bar button')].map((b) => b.getAttribute('aria-label') ?? b.textContent.trim())`);
check(!readerBar.some((l) => /Sync|Get latest|Send now|Send and get|Get only|Back up now|Drafts/.test(l)), `a Reader has no Get latest, Send, Sync or Drafts, even with automatic sending off (${readerBar.join(", ")})`);
// New changes online again: a Reader is never asked (they get the latest on their own).
const checksBefore = await evalJs(`window.__sync.calls.length`);
await evalJs(`window.__sync.updatesOnline = true; window.__review = { files: Object.values(window.__files) }; window.dispatchEvent(new Event('focus')); true`);
await sleep(1500);
check(!(await evalJs(`!!(${prompt})`)) && !(await evalJs(`!!document.querySelector('${ind}, ${sheet}')`)), "a Reader hears no notice, and sees no indicator or sheet");
check((await evalJs(`window.__sync.calls.length`)) === checksBefore, "and nothing ran a pass for them from the page");
await screenshot(join(tmpdir(), "online-copy-reader.png"));

log("PASS: one indicator; the Problem sheet when not signed in; the Quiet sheet with its drafts, Version history and switch; drafts (find, new, rename, delete, switch) and the Main draft notice; the quiet cloud's tooltip; Choose with choices kept across closing; the By-hand sheet (open, Undo, leave out, Get only, Send and get); a failed send in the Problem sheet with Other fixes and Escape; narrow widths; the Settings, Accounts and Open from GitHub controls of 0.11.22; and the Reader's bare status bar all verified");
cleanup();
process.exit(0);
