#!/usr/bin/env node
/**
 * Online copy end-to-end check (#448), driven over raw CDP (launch pattern of
 * problems-panel.pw.mjs: xvfb when headless, throwaway HOME,
 * --remote-debugging-port).
 *
 * What it verifies against the BUILT app (out/main/main.js or a packaged exe).
 * Changes, History and Drafts have their own script, against a real
 * online copy: changes-screen.pw.mjs.
 *   1. An author opens a temp git book whose online copy is on GitHub. The
 *      status bar has ONE status control and no second save indicator or sync
 *      pill. Not signed in, a click on it opens Changes, whose Sign in goes to
 *      Book setup's Online tab: the answer with its one action, and where the
 *      online copy is.
 *   2. Once sending can work (the diagnosis is stubbed as ready), "Fix a
 *      problem" opens Check the connection, Sign in again, Repair and Start
 *      over. With changes on both sides the answer says so, and its one button
 *      opens Changes.
 *   3. For a book that can send (closing Accounts makes the app look at its
 *      online copy again, stubbed as ready) the status bar has one control for
 *      the online copy, the status itself, with automatic sending on or off:
 *      no second button to get or send. New changes online raise a toast whose
 *      action is Get (a pass with `push: false`), and the bar reads "New
 *      changes online"; both clear once the changes are in. The bar still fits
 *      with one status message and the drafts panel's button, at 700px and 260px.
 *   4. The Settings, Accounts and Open from GitHub controls 0.11.22 had are
 *      back (#481). Settings is How you use Gutterpress, Appearance, Preview,
 *      Editor, Saving and Accounts, with a Reset on each group of settings.
 *      Preview background, Default zoom (the preview follows it), Print overlay
 *      strength and each overlay colour save their 0.11.22 keys at once. With
 *      the right-click menu off, neither a right-click on a block nor Shift+F10
 *      opens it (both do before, as a control); Preview's Reset puts the whole
 *      section back and the menu works again; Appearance's, Editor's and
 *      Saving's Resets do the same for theirs. Open from GitHub links to
 *      Accounts ("Open Accounts", which closes the dialog), where Your name and
 *      email has its Reset and typing a Gitea server's address links to that
 *      server's own token page (an unknown one, to the guide). Troubleshooting
 *      is pictured as it is.
 *   5. A Reader sees no status control or new-changes toast,
 *      even in that state.
 *
 * Screenshots: <os tmpdir>/online-copy-{bar,tab,failing,bar-auto,bar-updates,
 * bar-narrow,settings-preview,troubleshooting,github-dialog,
 * accounts-token-link,reader}.png.
 *
 * Usage: node tests/integration/online-copy.pw.mjs [exe-or-main-js] [fixture-dir]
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
git("remote", "add", "origin", "https://github.com/ada/harbor-lights.git");
log(`seeded book: ${bookDir}`);

// ── 2. launch the built app, as an author ────────────────────────────────────
const target = exeArg ? resolve(exeArg) : join(desktopDir, "out", "main", "main.js");
if (!existsSync(target)) fail(`no ${target} — run \`npm run build && npm run electron:build\` first`);
const isMainJs = target.endsWith(".js");
const electronBin = isMainJs ? require_("electron") : target;
fakeHome = mkdtempSync(join(tmpdir(), "gutterpress-online-copy-home-"));
const userDataDir = join(fakeHome, "user-data");
mkdirSync(userDataDir, { recursive: true });
writeFileSync(join(userDataDir, "app-settings.json"), JSON.stringify({ workspace: { role: "author" } }));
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

// ── 5. the host's answers about the online copy, stubbed in the page ─────────
// Each /api/remote/sync call is kept (its body says whether it may send) and waits for
// release(), which answers as the lib does (a push: false pass is always "up-to-date").
await evalJs(`(() => {
  const real = window.fetch.bind(window);
  const json = (v) => new Response(JSON.stringify(v), { status: 200, headers: { "content-type": "application/json" } });
  window.__sync = { ready: false, calls: [], release: null, updatesOnline: false, diagnosed: 0 };
  // What differs: an edit here, and a file Grace changed.
  window.__compare = { here: [{ path: "01-alpha.md", kind: "changed", text: true }], online: [{ path: "03-gamma.md", kind: "changed", text: true, author: "Grace", at: Date.now() - 300000 }], checkedAt: null };
  window.fetch = async (input, init) => {
    const path = new URL(typeof input === "string" ? input : input.url, location.href).pathname;
    if (path === "/api/remote/diagnose-project") {
      window.__sync.diagnosed++;
      if (window.__sync.ready) return json({
        classification: { type: "local-git-folder", path: "/book", repoRoot: "/book", subPath: "", hasRemote: true },
        remoteUrl: "https://github.com/ada/harbor-lights.git", remoteHost: "github.com", remoteProtocol: "https",
        credentialPresent: true, provider: "github", tokenSettingsUrl: null, canSync: true, guidance: "ready-to-sync",
      });
    }
    if (window.__sync.ready && path === "/api/remote/check-updates") return json({ available: window.__sync.updatesOnline });
    if (window.__sync.ready && path === "/api/vcs/online-compare") return json(window.__compare);
    if (path === "/api/vcs/online-compare-file") return json({ binary: false, online: "The online text.\\n", here: "The text on this computer.\\n" });
    if (path === "/api/remote/sync") {
      const body = JSON.parse(init.body);
      window.__sync.calls.push(body);
      const outcome = body.push === false ? { status: "up-to-date", message: "" } : { status: "synced", message: "", mergedRemoteChanges: false };
      return new Promise((resolve) => { window.__sync.release = () => resolve(json(outcome)); });
    }
    return real(input, init);
  };
  return true;
})()`);

/** Book setup on the Online tab, from the toolbar. */
async function openOnline() {
  await click(".toolbar button, header button", "Setup");
  check(await waitFor(`!!document.querySelector('#project-settings-tab-online-copy')`), "Book setup opened");
  await click("#project-settings-tab-online-copy");
}
// The one on top: Book setup opens over Changes, which is a dialog too.
const closeDialog = () => evalJs(`[...document.querySelectorAll('[role="dialog"]')].at(-1)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`);
const changes = `document.querySelector('section.changes-screen')`;

// ── 6. one status control, which opens Changes ───────────────────────────────
check(await waitFor(`!!document.querySelector('.status-bar .status-control')`), "the status bar has a status control");
const bar = await evalJs(`(() => ({
  controls: document.querySelectorAll('.status-bar .status-control').length,
  text: document.querySelector('.status-bar .status-control')?.innerText.replace(/\\s+/g, ' ').trim(),
  oldIndicator: !!document.querySelector('.status-bar .save-indicator, .status-bar .sync-pill'),
}))()`);
check(bar.controls === 1 && !bar.oldIndicator, `exactly one status control, no save indicator or sync pill (${JSON.stringify(bar)})`);
check(!bar.text.includes("Saved here") && !bar.text.includes(" · "), `one status message replaces the duplicated saved status (${bar.text})`);
await screenshot(join(tmpdir(), "online-copy-bar.png"));
await click(".status-bar .status-control");
check(await waitFor(`/^Sign in to send\\s*Sign in$/.test(${changes}?.querySelector('.cs-first')?.innerText.trim() ?? '')`), "not signed in, a click on it opens Changes, which says so first");
await click("section.changes-screen .cs-first button");
check(await waitFor(`document.querySelector('#project-settings-tab-online-copy')?.getAttribute('aria-selected') === 'true'`), "its Sign in opens Book setup on the Online tab");

// ── 7. Online: the answer and the online copy ────────────────────────────────
check(await waitFor(`!!document.querySelector('#project-settings-panel .where')`), "the tab names the online copy");
const tab = await evalJs(`(() => {
  const panel = document.querySelector('#project-settings-panel');
  return {
    title: panel.querySelector('h3')?.textContent.trim(),
    headings: panel.querySelectorAll('h3').length,
    where: panel.querySelector('.where')?.textContent.trim(),
    signIn: [...panel.querySelectorAll('.status button')].some((b) => /Sign in/.test(b.textContent)),
    fixes: /Fix a problem/.test(panel.textContent),
  };
})()`);
log(`online: ${JSON.stringify(tab)}`);
check(tab.title === "Sign in to send" && tab.headings === 1 && tab.signIn, "one statement, and Sign in");
check(tab.where === "ada/harbor-lights on GitHub", "where the online copy is");
check(!tab.fixes, "no fixes until sending can work");
await sleep(400);
await screenshot(join(tmpdir(), "online-copy-tab.png"));

await closeDialog();
check(await waitFor(`!document.querySelector('#project-settings-panel')`), "Book setup closed");
await press("Escape", "Escape", 27);
check(await waitFor(`!${changes}`), "and Escape closes Changes");

// ── 8. once sending can work: Fix a problem ──────────────────────────────────
// Closing Accounts makes the app look at the online copy again (stubbed as ready from here on).
await evalJs(`window.__sync.ready = true; window.__sync.diagnosed = 0; true`);
const openSettings = async () => {
  await click('.status-bar button[aria-label="Settings"]');
  check(await waitFor(`!!document.querySelector('#settings-autosync')`), "Settings opened");
};
const closeSettings = async () => {
  await click('button[aria-label="Close settings"]');
  check(await waitFor(`!document.querySelector('#settings-autosync')`), "Settings closed");
};
await openSettings();
await click("button", "Accounts…");
check(await waitFor(`!!document.querySelector('button[aria-label="Close accounts"]')`), "Accounts opened over Settings");
await click('button[aria-label="Close accounts"]');
check(await waitFor(`window.__sync.diagnosed > 0`), "closing Accounts made the app look at the online copy again");
await closeSettings();
await sleep(500);
await click(".status-bar .status-control");
check(await waitFor(`[...${changes}?.querySelectorAll('.cs-name') ?? []].map((e) => e.textContent).join() === '03-gamma.md,01-alpha.md' && !${changes}.querySelector('.cs-first')`), "signed in, Changes lists what differs, with nothing to do first");
await press("Escape", "Escape", 27);
check(await waitFor(`!${changes}`), "Escape closes it");
await openOnline();
const tools = `document.querySelector('#project-settings-panel button[aria-controls="online-fixes"]')`;
check(await waitFor(`!!(${tools})`), "Fix a problem is there once sending can work");
check(await evalJs(`!document.querySelector('#project-settings-panel #online-fixes') && (${tools}).getAttribute('aria-expanded') === 'false'`), "and starts closed");
check(await mouseClick(tools), "Fix a problem, clicked");
const failing = await evalJs(`(() => ({
  rows: [...document.querySelectorAll('#project-settings-panel #online-fixes button')].map((b) => b.textContent.trim()),
  title: document.querySelector('#project-settings-panel h3')?.textContent.trim(),
}))()`);
log(`ready tab: ${JSON.stringify(failing)}`);
// Technical details comes last, once a pass has left a log.
check(/^Check the connection\|Sign in again\|Repair…\|Start over…(\|Technical details)?$/.test(failing.rows.join("|")), "the fixes: Check the connection, Sign in again, Repair, Start over");
await sleep(200);
await screenshot(join(tmpdir(), "online-copy-failing.png"));
check(await mouseClick(tools), "and clicked again");
check(await waitFor(`!document.querySelector('#project-settings-panel #online-fixes')`), "closes them");
check(!/safe|Everything is online/.test(failing.title ?? ""), `the status does not claim a backup it has not heard of (${failing.title})`);

// The answer is a sentence and one way on: Changes has the files, and Get and Send.
const answer = `document.querySelector('#project-settings-panel h3')?.textContent.trim()`;
check(await evalJs(`!!document.querySelector('#project-settings-panel label.setting input[role="switch"]:checked')`), "the Send changes automatically switch is on");
const actions = await evalJs(`[...document.querySelectorAll('#project-settings-panel .status-action button')].map((b) => b.textContent.trim()).join('|')`);
check(actions === "Open Changes", `one button, Open Changes (${await evalJs(answer)}: ${actions})`);
await click("#project-settings-panel .status-action button", "Open Changes");
check(await waitFor(`!document.querySelector('#project-settings-panel') && [...${changes}?.querySelectorAll('.cs-name') ?? []].map((e) => e.textContent).join() === '03-gamma.md,01-alpha.md'`), "it closes Book setup and opens Changes, with what differs");
await press("Escape", "Escape", 27);
check(await waitFor(`!${changes}`), "Escape closes it");

// ── 9. the status is the one control for the online copy ──────────────────
// With automatic sending on or off there is no second button to get or send.
const barButtons = `[...document.querySelectorAll('.status-bar .status-left button')].map((b) => b.getAttribute('aria-label') ?? b.textContent.trim())`;
const onlyStatus = async (what) => {
  const labels = await evalJs(barButtons);
  check(!labels.some((l) => /^(Update|Updating…|Get changes|Send now|Get latest|Sync)$/.test(l)), `${what}: no second button to get or send (${labels.join(", ")})`);
};
await onlyStatus("automatic sending on");
await screenshot(join(tmpdir(), "online-copy-bar-auto.png"));
await openSettings();
await evalJs(`(() => { const sw = document.querySelector('#settings-autosync'); sw.checked = false; sw.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
await closeSettings();
await sleep(500);
await onlyStatus("automatic sending off");

// Changes online: the toast names the action and gets them, and the status says so.
// First nothing new, seen on Changes: what the author has looked at is not announced again.
await evalJs(`window.__compare = { here: [], online: [], checkedAt: null }; true`);
await click(".status-bar .status-control");
check(await waitFor(`${changes}?.innerText.includes('Everything is online')`), "with nothing waiting, Changes says everything is online");
await press("Escape", "Escape", 27);
await evalJs(`window.__sync.updatesOnline = true; window.dispatchEvent(new Event('focus')); true`);
const prompt = `[...document.querySelectorAll('.toast')].find((t) => t.querySelector('.toast-message')?.textContent.trim() === 'New changes are online for this book.')`;
const statusText = `document.querySelector('.status-bar .status-control').innerText.replace(/\\s+/g, ' ').trim()`;
const newsReady = await waitFor(`!!(${prompt}) && ${statusText} === 'New changes online'`);
if (!newsReady) log('online news diagnostic: ' + JSON.stringify(await evalJs(`({state:document.querySelector('.status-control')?.dataset.state,text:document.querySelector('.status-control')?.textContent,toasts:[...document.querySelectorAll('.toast')].map(t=>t.textContent),sync:window.__sync})`)));
check(newsReady, "new changes online raise the toast and the status says so");
const shape = await evalJs(`(() => {
  const control = document.querySelector('.status-bar .status-control');
  return {
    title: control.title,
    action: (${prompt}).querySelector('.toast-action')?.textContent.trim(),
  };
})()`);
log(`status with news: ${JSON.stringify(shape)}`);
check(shape.action === "Get", `the toast names the action (${shape.action})`);
check(/Click for details/.test(shape.title) && !/Click to/.test(shape.title), `the status's tooltip says a click shows details, not that it acts (${shape.title})`);
await onlyStatus("new changes online");
await sleep(600); // let the toast finish fading in
await screenshot(join(tmpdir(), "online-copy-bar-updates.png"));
check(await evalJs(`window.__sync.calls.length === 0`), "nothing is got by itself");
await click(".toast .toast-action", "Get");
check(await waitFor(`${statusText} === 'Getting the latest…'`), "while it runs the status reads Getting the latest…");
check(await evalJs(`window.__sync.calls.length === 1 && window.__sync.calls[0].push === false`), "Get asked for the pass that sends nothing (push: false)");
await evalJs(`window.__sync.release(); true`);
check(await waitFor(`!(${prompt}) && /^(?!New changes)/.test(${statusText})`), "the cue and the stale toast clear once the changes are in");

// Narrow: the single message gives way (ellipsis); the draft and action controls still fit.
for (const width of [700, 260]) {
  await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(800);
  const narrow = await evalJs(`(() => {
    const bar = document.querySelector('.status-bar').getBoundingClientRect();
    const control = document.querySelector('.status-bar .status-control');
    const text = document.querySelector('.status-bar .status-text');
    const here = control.querySelector('.here');
    const rects = [...document.querySelectorAll('.status-bar button')].map((b) => b.getBoundingClientRect());
    return {
      spill: rects.some((r) => r.right > bar.right + 1 || r.left < bar.left - 1),
      hereHidden: !here || here.getClientRects().length === 0,
      tooltipHasContext: control.title.length > control.textContent.trim().length,
      ellipsis: getComputedStyle(text).textOverflow === 'ellipsis' && getComputedStyle(text).overflow === 'hidden',
      updateBeforeSettings: control.getBoundingClientRect().right <= document.querySelector('.status-bar button[aria-label="Settings"]').getBoundingClientRect().left,
    };
  })()`);
  check(!narrow.spill && narrow.hereHidden && narrow.tooltipHasContext && narrow.ellipsis && narrow.updateBeforeSettings, `at ${width}px it still fits, with one message and its explanatory tooltip (${JSON.stringify(narrow)})`);
  if (width === 260) await screenshot(join(tmpdir(), "online-copy-bar-narrow.png"));
}
await send("Emulation.clearDeviceMetricsOverride");
await sleep(500);

// ── 10. the Settings, Accounts and Open from GitHub controls 0.11.22 had (#481) ─
// Step 9 is done with new changes online: no more, and its toast goes, so none is
// left over (or raised while an Author here) when the Reader check below asks.
await evalJs(`window.__sync.updatesOnline = false; [...document.querySelectorAll('.toast')].filter((t) => t.querySelector('.toast-message')?.textContent.trim() === 'New changes are online for this book.').forEach((t) => t.querySelector('.toast-close')?.click()); true`);
check(await waitFor(`!(${prompt})`, 5000), "(no new-changes toast left from step 9)");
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
// Saving's Reset turns automatic sending back on (step 9 turned it off); the Reader check below wants it off again.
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

// ── 11. a Reader sees none of it ─────────────────────────────────────────────
await click('.status-bar button[aria-label="Settings"]');
check(await waitFor(`!!document.querySelector('input[name="settings-role"][value="reader"]')`), "Settings opened");
await click('input[name="settings-role"][value="reader"]');
await evalJs(`document.querySelector('input[name="settings-role"][value="reader"]').dispatchEvent(new Event('change', { bubbles: true })); true`);
await closeDialog();
check(await waitFor(`!document.querySelector('input[name="settings-role"]')`), "Settings closed");
check(await waitFor(`!document.querySelector('.status-bar .status-control')`), "a Reader has no status control");
check(await evalJs(`!document.querySelector('.status-bar .draft-toggle')`), "a Reader has no Drafts picker");
const readerBar = await evalJs(`[...document.querySelectorAll('.status-bar button')].map((b) => b.getAttribute('aria-label') ?? b.textContent.trim())`);
check(!readerBar.some((l) => /^(Get|Send|Sync)\b/.test(l)), `a Reader has nothing to get or send with, even with automatic sending off (${readerBar.join(", ")})`);
// New changes online again: a Reader is never asked (they get the latest on their own).
const checksBefore = await evalJs(`window.__sync.calls.length`);
await evalJs(`window.__sync.updatesOnline = true; window.dispatchEvent(new Event('focus')); true`);
await sleep(1500);
check(!(await evalJs(`!!(${prompt})`)), "a Reader hears no new-changes toast");
check((await evalJs(`window.__sync.calls.length`)) === checksBefore, "and nothing ran a pass for them from the page");
await screenshot(join(tmpdir(), "online-copy-reader.png"));

log("PASS: one status control, the Online tab and its fixes, the news toast, the Settings, Accounts and Open from GitHub controls, and the Reader's bare status bar all verified");
cleanup();
process.exit(0);
