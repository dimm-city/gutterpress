#!/usr/bin/env node
/**
 * Online copy end-to-end check (#448), driven over raw CDP (launch pattern of
 * problems-panel.pw.mjs: xvfb when headless, throwaway HOME,
 * --remote-debugging-port).
 *
 * What it verifies against the BUILT app (out/main/main.js or a packaged exe):
 *   1. An author opens a temp git book whose online copy is on GitHub. The
 *      status bar has ONE status control ("Saved · …"), no second save
 *      indicator or sync pill, and clicking it opens Book setup on the
 *      Online tab: the answer with its one action, and the online copy.
 *   2. The Drafts tab lists the book's drafts. The
 *      four revision calls are STUBBED in the page (the
 *      list/create/rename/delete routes live in the host and are covered by
 *      their own tests): the open revision is first, the rest by name; each
 *      row says where it is kept and offers exactly the actions the design
 *      allows (never Delete on the open one; Switch and Delete… on an
 *      online-only one). Past five revisions the list scrolls in its own box
 *      and offers "Find a revision" (case-insensitive; "No revisions match.").
 *   3. Version history, on every draft's row, opens a screen of its own over Book
 *      setup (the editor pane untouched), on the newest version with its
 *      changed file already compared and nothing rendered. Versions are rows
 *      that name what they changed, loaded as they come into view; a search
 *      finds versions by a file they changed; Down moves the selection. The
 *      versions in the online copy and not on this computer yet are one
 *      banner row with Get latest (the online-versions call is STUBBED in the
 *      page); opened, they can be selected, compared only once here, never
 *      restored. Pages renders the selected version only when asked, and
 *      selecting another closes them. Restoring the whole book asks once; ×
 *      and Escape return to Book setup.
 *   4. New draft is the list's last row (Escape in its dialog cancels the
 *      dialog, not Book setup), previews the name, creates it and lists it; Rename… of an online
 *      revision shows the "also renames it in the online copy" note; Delete…
 *      asks once: the dialog already says how many versions are found nowhere
 *      else, and an online revision offers "this computer only" and
 *      "everywhere".
 *   5. Once sending can work (the diagnosis is stubbed as ready), Check the
 *      connection, Sign in again, Repair and Start over are in plain view.
 *      With automatic sending ON and changes on both sides (what differs from
 *      the online copy is STUBBED in the page), the files are in three groups:
 *      changed here and online, the author's own, new online. While a file
 *      changed in the same place waits for a choice, nothing can be got or
 *      sent; a click on it opens the passages, each with Mine, Online or Both.
 *      Undo puts a file back and Bring them back undoes that; an online change
 *      can be left out. Get latest (#485) runs the pass with `push: false`,
 *      carries what was chosen, and sends
 *      nothing; Send now runs one full pass; once nothing is waiting it
 *      says the book is safe online and the list goes, with no Send now. Send now, clicked like a
 *      person does, disables itself while it sends, which drops focus to
 *      <body>; Escape pressed then still closes Book setup (the original #448
 *      bug, fixed by dialogBehavior in #451).
 *   6. For a book that can back up (closing Accounts makes the app look at its
 *      online copy again, stubbed as ready) the status bar has one control for
 *      the online copy, the status itself, with automatic backing up on or off:
 *      no second button to get or send. New changes online raise a toast whose
 *      action is Get latest, the bar reads "New changes online", and a click
 *      on the status gets them (a pass with `push: false`); both clear once the
 *      changes are in. Online then still offers Back up
 *      now. The bar still fits with one status message and a quick Drafts picker,
 *      at 700px and 260px.
 *   7. The Settings, Accounts and Open from GitHub controls 0.11.22 had are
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
 *   8. A Reader sees no status control or new-changes toast,
 *      even in that state.
 *
 * Screenshots: <os tmpdir>/online-copy-{bar,bar-auto,bar-sync,bar-get-latest,
 * bar-sync-updates,bar-narrow,tab,tab-auto,tab-manual,filter,history,history-online,compare,
 * history-pages,rename,delete,delete-online,failing,settings-preview,
 * troubleshooting,github-dialog,accounts-token-link,reader}.png.
 *
 * Usage: node tests/integration/online-copy.pw.mjs [exe-or-main-js] [fixture-dir]
 * GUTTERPRESS_DRAFT_PICKER_ONLY=1 runs the real draft-action scene without the Online-copy fakes:
 * switch, create, another draft's history, bringing one draft into another with a choice, and delete.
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

const draftToggle = '.status-bar .draft-toggle';

// Real actions are a separate scene: its host status must not race the online scene's fakes.
if (draftsOnly) {
  // Quick Drafts picker: real host routes and real working-tree changes, before the fakes.
  await waitFor(`!document.querySelector('.toast')`, 10000);
  check(await waitFor(`document.querySelector('${draftToggle}')?.textContent.includes('Main draft')`), "the status bar names the checked-out Main draft");
  await click(draftToggle);
  check(await waitFor(`!!document.querySelector('.draft-panel input[type="search"]')`), "the name opens the quick Drafts picker");
  check(await evalJs(`document.activeElement === document.querySelector('.draft-panel input')`), "opening the picker focuses its search field");
  await screenshot(join(tmpdir(), 'draft-picker-list.png'));
  for (const width of [700, 260]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    const bounds = await evalJs(`(() => { const p = document.querySelector('.draft-panel').getBoundingClientRect(); return { left:p.left, right:p.right, bottom:p.bottom, height:innerHeight }; })()`);
    check(bounds.left >= 0 && bounds.right <= width && bounds.bottom <= bounds.height, `the quick picker stays inside a ${width}px window`);
    if (width === 260) await screenshot(join(tmpdir(), 'draft-picker-narrow.png'));
  }
  await send('Emulation.clearDeviceMetricsOverride');
  await sleep(300);

  await type('.find-draft', 'alternate');
  check(await waitFor(`document.querySelectorAll('.draft-option').length === 1`), "the picker filters draft names");
  await press('ArrowDown', 'ArrowDown', 40);
  check(await evalJs(`document.activeElement?.classList.contains('draft-option')`), "ArrowDown selects the matching draft");
  await press('Enter', 'Enter', 13);
  const switchedDraft = await waitFor(`!document.querySelector('.draft-panel') && document.querySelector('${draftToggle}')?.textContent.includes('alternate draft')`);
  if (!switchedDraft) {
    log('draft switch diagnostic: ' + JSON.stringify(await evalJs(`({panel:document.querySelector('.draft-panel')?.innerText,toggle:document.querySelector('${draftToggle}')?.textContent,focus:document.activeElement?.outerHTML})`)));
    await screenshot(join(tmpdir(), 'draft-picker-failure.png'));
  }
  check(switchedDraft, "the keyboard switches drafts and updates the displayed name");
  check(execFileSync('git', ['branch', '--show-current'], { cwd: bookDir, encoding: 'utf8' }).trim() === 'alternate-draft', "the actual checked-out draft changed");
  check(readFileSync(join(bookDir, '02-beta.md'), 'utf8').includes('Beta opening paragraph.'), "switching brings in the selected draft's actual files");
  await click(draftToggle);
  await click('.draft-panel .new-draft');
  check(await waitFor(`!!document.querySelector('.draft-panel form input')`), "New draft opens a name field in the quick picker");
  check(await evalJs(`document.querySelector('.draft-panel button[type="submit"]').disabled`), "an empty name cannot create a draft");
  await type('.draft-panel form input', 'Second proof');
  await screenshot(join(tmpdir(), 'draft-picker-new.png'));
  await click('.draft-panel button[type="submit"]');
  check(await waitFor(`!document.querySelector('.draft-panel') && document.querySelector('${draftToggle}')?.textContent.includes('Second proof')`), "creating a draft switches to it and shows its name");
  check(execFileSync('git', ['branch', '--show-current'], { cwd: bookDir, encoding: 'utf8' }).trim() === 'Second-proof', "the new draft really exists and is checked out");
  await click(draftToggle);
  await type('.find-draft', 'Main draft');
  check(await waitFor(`document.querySelectorAll('.draft-option').length === 1`), "Main draft is found by its friendly name");
  await click('.draft-option');
  check(await waitFor(`!document.querySelector('.draft-panel') && document.querySelector('${draftToggle}')?.textContent.includes('Main draft')`), "switching back returns to the Main draft");
  check(readFileSync(join(bookDir, '02-beta.md'), 'utf8').includes('A tighter beta opening.'), "switching back restores the Main draft's file content");
  await click(draftToggle);
  await click('.draft-panel .new-draft');
  await type('.draft-panel form input', 'Second proof');
  await click('.draft-panel button[type="submit"]');
  check(await waitFor(`!!document.querySelector('.draft-panel [role="alert"]')`), "a duplicate name shows the host's error in the picker");
  check(execFileSync('git', ['branch', '--show-current'], { cwd: bookDir, encoding: 'utf8' }).trim() === 'main', "a failed action leaves the actual draft unchanged");
  await click('.draft-panel button[type="button"]', 'Cancel');
  await press('Escape', 'Escape', 27);

  await click(draftToggle);
  await press('Escape', 'Escape', 27);
  check(await evalJs(`!document.querySelector('.draft-panel') && document.activeElement === document.querySelector('${draftToggle}')`), "Escape closes the picker and returns focus to the draft name");

  await click(draftToggle);
  await click('.draft-panel .manage');
  check(await waitFor(`!!document.querySelector('#project-settings-panel .revisions') && document.querySelector('#project-settings-tab-drafts')?.getAttribute('aria-selected') === 'true'`), "Manage drafts opens Drafts in Book setup");

  // Another draft's Version history, without switching to it: real host routes, the Main draft stays open.
  const headBefore = readFileSync(join(bookDir, '.git', 'HEAD'), 'utf8');
  const betaBefore = readFileSync(join(bookDir, '02-beta.md'), 'utf8');
  const versionTitles = `[...document.querySelectorAll('.vh .row:not(.skeleton) .t')].map((e) => e.textContent.trim())`;
  await click('#project-settings-panel button[aria-label="Version history of alternate draft"]');
  check(await waitFor(`!!document.querySelector('.vh .row:not(.skeleton)')`), "another draft's Version history opens");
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
  check(await waitFor(`!document.querySelector('.vh') && !!document.querySelector('#project-settings-panel .revisions')`), "Escape returns to Drafts");
  check(readFileSync(join(bookDir, '.git', 'HEAD'), 'utf8') === headBefore && readFileSync(join(bookDir, '02-beta.md'), 'utf8') === betaBefore, "the open draft and its files never changed");
  await click('#project-settings-panel button[aria-label="Version history of Main draft"]');
  check(await waitFor(`${versionTitles}.includes("Tightened the opening") && !!document.querySelector('.vh .restore > button')`), "the open draft's own history still offers Restore");
  check(await evalJs(`document.querySelector('#vh-title').textContent.trim() === "Version history"`), "and needs no name");
  await press("Escape", "Escape", 27);

  // Bring one draft into another, choosing what to keep: real host routes, real files.
  const beta = () => readFileSync(join(bookDir, "02-beta.md"), "utf8");
  const tip = (name) => execFileSync("git", ["rev-parse", name], { cwd: bookDir, encoding: "utf8" }).trim();
  const rewriteBefore = tip("rewrite");
  check(await waitFor(`!!document.querySelector('#project-settings-panel button[aria-label="Bring in rewrite"]')`), "each other draft offers Bring in…");
  await click('#project-settings-panel button[aria-label="Bring in rewrite"]');
  check(await waitFor(`document.querySelector('#draft-review-title')?.textContent.trim() === 'Choose what to keep in 1 file'`), "it lists what differs, and says one file needs a choice");
  const bringInButton = `document.querySelector('.draft-review .app-btn-primary')`;
  check(await evalJs(`(${bringInButton}).textContent.trim() === 'Bring into Main draft' && (${bringInButton}).disabled`), "nothing can be brought in before the choice");
  await click(".draft-review .stacks .file");
  check(await waitFor(`/A tighter beta opening\\./.test(document.querySelector('.draft-review .detail')?.textContent ?? '') && /A rewritten beta opening\\./.test(document.querySelector('.draft-review .detail')?.textContent ?? '')`), "the file opens on the passage as both drafts have it");
  await click(".draft-review .stacks .seg button", "The other draft");
  check(await waitFor(`!(${bringInButton}).disabled`), "the choice made, it can be brought in");
  await screenshot(join(tmpdir(), "draft-bring-in.png"));
  await click(".draft-review .app-btn-primary");
  check(await waitFor(`/Brought “rewrite” into Main draft/.test(document.querySelector('.draft-review [role="status"]')?.textContent ?? '')`, 20000), "it says what it did");
  check(beta().includes("A rewritten beta opening.") && !beta().includes("A tighter beta opening."), "the passage is the one chosen");
  check(readFileSync(join(bookDir, "04-delta.md"), "utf8").includes("Only in the rewrite."), "the other draft's own chapter came in");
  check(readFileSync(join(bookDir, "01-alpha.md"), "utf8").includes("Alpha revision 24."), "and the open draft's own work is still there");
  check(tip("rewrite") === rewriteBefore, "the other draft is as it was");

  // Delete it: one question, which already says whether anything would be lost.
  await click(".draft-review .back");
  await waitFor(`!!document.querySelector('#project-settings-panel button[aria-label="More for rewrite"]')`);
  await click('#project-settings-panel button[aria-label="More for rewrite"]');
  await click('#project-settings-panel .menu [role="menuitem"]', "Delete…");
  check(await waitFor(`/so none is lost/.test(document.querySelector('form.rev-dialog')?.textContent ?? '')`), "Delete… says nothing is lost: it was all brought in");
  await click("form.rev-dialog .dlg-actions button", "Delete");
  check(await waitFor(`!document.querySelector('form.rev-dialog') && !document.querySelector('#project-settings-panel button[aria-label="More for rewrite"]')`), "one click on Delete deletes it");
  check(!execFileSync("git", ["branch"], { cwd: bookDir, encoding: "utf8" }).includes("rewrite"), "and it is really gone");
  log("PASS: current draft, filtering, keyboard switch, real files, create, duplicate-name failure, Escape and narrow picker, another draft's Version history without switching, bringing a draft in with a choice, and deleting it in one step verified");
  cleanup();
  process.exit(0);
}

// ── 5. the revision calls, stubbed in the page ───────────────────────────────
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
  const real = window.fetch.bind(window);
  const json = (v) => new Response(JSON.stringify(v), { status: 200, headers: { "content-type": "application/json" } });
  const current = () => state.revisions.find((r) => r.current)?.name ?? null;
  window.fetch = async (input, init) => {
    const path = new URL(typeof input === "string" ? input : input.url, location.href).pathname;
    if (window.__diagnoseReady && path === "/api/remote/diagnose-project") {
      return json({
        classification: { type: "local-git-folder", path: "/book", repoRoot: "/book", subPath: "", hasRemote: true },
        remoteUrl: "https://github.com/ada/harbor-lights.git", remoteHost: "github.com", remoteProtocol: "https",
        credentialPresent: true, provider: "github", tokenSettingsUrl: null, canSync: true, guidance: "ready-to-sync",
      });
    }
    if (path === "/api/vcs/online-versions") return json(window.__online);
    if (path === "/api/vcs/version-changes") state.changesAsked.push(JSON.parse(init.body).id);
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

// Open Book setup on Online copy from the status bar. A click on the status always opens
// its popover; its "Online…" link goes there (or, when signing in is the fix, Sign in).
async function openTabFromBar() {
  await click(".status-bar .status-control");
  check(await waitFor(`!!document.querySelector('.status-popover')`), "a click on the status opens its popover");
  if (!(await click(".status-popover button", "Online…"))) await click(".status-popover button", "Sign in");
}

await click(draftToggle);
const pickerRefreshed = await waitFor(`document.querySelectorAll('.draft-option').length === 7`);
if (!pickerRefreshed) log('picker refresh diagnostic: ' + JSON.stringify(await evalJs(`({open:document.querySelector('.draft-toggle')?.getAttribute('aria-expanded'),panel:document.querySelector('.draft-panel')?.innerText,find:document.querySelector('.find-draft')?.value,rows:document.querySelectorAll('.draft-option').length,calls:window.__revisions.calls})`)));
check(pickerRefreshed, "the picker refreshes its list when reopened");
await press('Escape', 'Escape', 27);

// ── 6. one status control, which opens Book setup on Online copy ─────────────
check(await waitFor(`!!document.querySelector('.status-bar .status-control')`), "the status bar has a status control");
const bar = await evalJs(`(() => ({
  controls: document.querySelectorAll('.status-bar .status-control').length,
  text: document.querySelector('.status-bar .status-control')?.innerText.replace(/\\s+/g, ' ').trim(),
  oldIndicator: !!document.querySelector('.status-bar .save-indicator, .status-bar .sync-pill'),
}))()`);
check(bar.controls === 1 && !bar.oldIndicator, `exactly one status control, no save indicator or sync pill (${JSON.stringify(bar)})`);
check(!bar.text.includes("Saved here") && !bar.text.includes(" · "), `one status message replaces the duplicated saved status (${bar.text})`);
await screenshot(join(tmpdir(), "online-copy-bar.png"));
await openTabFromBar();
check(await waitFor(`document.querySelector('#project-settings-tab-online-copy')?.getAttribute('aria-selected') === 'true'`), "clicking it (or its popover's Online link) opens Book setup on the Online tab");

// ── 7. Online: the answer and the online copy; then the Drafts tab ───────────
check(await waitFor(`!!document.querySelector('#project-settings-panel .where')`), "the tab names the online copy");
const tab = await evalJs(`(() => {
  const panel = document.querySelector('#project-settings-panel');
  return {
    title: panel.querySelector('h3')?.textContent.trim(),
    headings: panel.querySelectorAll('h3').length,
    where: panel.querySelector('.where')?.textContent.trim(),
    signIn: [...panel.querySelectorAll('.status button')].some((b) => /Sign in/.test(b.textContent)),
    fixes: !!panel.querySelector('.fixes'),
    drafts: !!panel.querySelector('.revisions'),
  };
})()`);
log(`online: ${JSON.stringify(tab)}`);
check(tab.title === "Sign in to send" && tab.headings === 1 && tab.signIn, "one statement, and Sign in");
check(tab.where === "ada/harbor-lights on GitHub", "where the online copy is");
check(!tab.fixes && !tab.drafts, "no fixes until sending can work, and no drafts");
await sleep(400);
await screenshot(join(tmpdir(), "online-copy-tab.png"));

await click("#project-settings-tab-drafts");
check(await waitFor(`!!document.querySelector('#project-settings-panel .revisions .rev-list li.rev')`), "the Drafts tab lists the drafts");
await sleep(400);
await screenshot(join(tmpdir(), "online-copy-drafts.png"));
const drafts = await evalJs(`(() => {
  const panel = document.querySelector('#project-settings-panel');
  const list = panel.querySelector('.revisions .rev-list');
  return {
    last: panel.querySelector('.revisions .list-box > :last-child')?.textContent.trim(),
    find: !!panel.querySelector('.revisions input[aria-label="Find a draft"]'),
    showAll: panel.querySelector('.revisions .list-foot button')?.textContent.trim(),
    note: panel.querySelector('.revisions > .hint')?.textContent.trim(),
    innerScroll: list.scrollHeight > list.clientHeight + 1,
    rows: [...list.querySelectorAll('li.rev')].map((li) => ({
      name: li.querySelector('.rev-name')?.textContent.trim(),
      here: li.querySelector('.here')?.textContent.trim() ?? null,
      where: li.querySelector('.rev-where')?.textContent.replace(/\\s+/g, ' ').trim(),
      buttons: [...li.querySelectorAll('.rev-actions > button')].map((b) => b.textContent.trim()),
      more: !!li.querySelector('button[aria-label^="More for"]'),
    })),
  };
})()`);
log(`drafts: ${JSON.stringify(drafts)}`);
const row = (n) => drafts.rows.find((r) => r.name === n) ?? {};
check(drafts.last === "New draft", "New draft is the list's last row");
check(drafts.find, "more than five drafts offer Find a draft");
check(drafts.rows.map((r) => r.name).join(",") === "Main draft,appendix,editors pass,late draft,release 1", `five rows show, the open one first (${drafts.rows.map((r) => r.name)})`);
check(drafts.showAll === "Show all 7 drafts" && !drafts.innerScroll, "the rest are one click away (Show all), with no box scrolling inside the page");
check(row("Main draft").here === "You are here" && row("Main draft").where === "Changes not online yet" && row("Main draft").buttons.join("|") === "Version history" && row("Main draft").more, "the open draft: You are here, where it is kept, Version history and its menu (no Switch)");
check(row("editors pass").here === null && row("editors pass").where === "Online only" && row("editors pass").buttons.join("|") === "Bring in…|Switch|Version history" && row("editors pass").more, "an online-only draft: Bring in…, Switch, Version history and its menu");
check(row("appendix").where === "Only on this computer", "a draft only on this computer says so");
check(/drafts made elsewhere may be missing/.test(drafts.note ?? ""), "an online copy that could not be checked says so, once");

/** Open a row's "more" menu and choose an item. */
const menuAction = async (name, label) => {
  await click(`#project-settings-panel button[aria-label="More for ${name}"]`);
  await waitFor(`!!document.querySelector('#project-settings-panel .menu [role="menuitem"]')`, 3000);
  const items = await evalJs(`[...document.querySelectorAll('#project-settings-panel .menu [role="menuitem"]')].map((b) => b.textContent.trim()).join('|')`);
  const ok = await click(`#project-settings-panel .menu [role="menuitem"]`, label);
  return { ok, items };
};
const names = () => evalJs(`[...document.querySelectorAll('#project-settings-panel .revisions .rev-list > li .rev-name')].map((e) => e.textContent.trim()).join(',')`);
const dialogText = () => evalJs(`document.querySelector('form.rev-dialog')?.textContent.replace(/\\s+/g, ' ').trim() ?? ''`);
const dialogButtons = () => evalJs(`[...document.querySelectorAll('form.rev-dialog .dlg-actions button')].map((b) => b.textContent.trim()).join('|')`);
const dialogClick = (label) => click("form.rev-dialog .dlg-actions button", label);

// Every revision can be renamed; every one but the open one can be deleted.
const openMenu = await menuAction("Main draft", "Rename…");
check(openMenu.items === "Rename…", `the open revision's menu: Rename… only (${openMenu.items})`);
await dialogClick("Cancel");
const onlineOnlyMenu = await menuAction("editors pass", "Rename…");
check(onlineOnlyMenu.items === "Rename…|Delete…", `an online-only revision's menu: Rename… and Delete… (${onlineOnlyMenu.items})`);
await dialogClick("Cancel");
check(await waitFor(`!document.querySelector('form.rev-dialog')`, 3000), "Cancel closes the dialog");

// ── 7b. Find a revision ──────────────────────────────────────────────────────
await type('.revisions input[aria-label="Find a draft"]', "A");
await sleep(100);
check((await names()) === "Main draft,appendix,editors pass,late draft,release 1", `the filter ignores case and keeps the open revision first (${await names()})`);
await type('.revisions input[aria-label="Find a draft"]', "PASS");
await sleep(100);
check((await names()) === "editors pass", `matches names anywhere (${await names()})`);
await screenshot(join(tmpdir(), "online-copy-filter.png"));
await type('.revisions input[aria-label="Find a draft"]', "zzz");
await sleep(100);
check(await evalJs(`document.querySelector('#project-settings-panel .revisions .rev-list')?.textContent.includes('No drafts match.')`), "a filter that matches nothing says so");
await type('.revisions input[aria-label="Find a draft"]', "");
await click("#project-settings-panel .revisions .list-foot button", "Show all 7 drafts");
await sleep(100);
check((await names()).split(",").length === 7, "Show all lists every revision");

// ── 7c. Version history: a screen of its own, over Book setup ────────────────
const openHistory = `[...document.querySelectorAll('#project-settings-panel .rev-actions > button')].find((b) => b.textContent.trim() === 'Version history')`;
// A notice in the corner can cover the button for a moment, as it would for a person.
await waitFor(`!document.querySelector('.toast')`);
check(await mouseClick(openHistory), "Version history, clicked");
check(await waitFor(`!!document.querySelector('.vh .row')`), "it opens the Version history screen");
// It opens on the newest version, already showing what it changed: no empty "choose a version" pane.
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
    bookSetupUnder: !!document.querySelector('#project-settings-panel'),
    inEditorPane: !!document.querySelector('.editor-pane .vh, .editor-pane .row'),
  };
})()`);
log(`version history: ${JSON.stringify(vh)}`);
check(vh.title === "Version history" && vh.bookSetupUnder && !vh.inEditorPane, "it is its own screen, over Book setup, not in the editor");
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

// Closing returns to Book setup, where it was opened.
await click('.vh .vh-icon[aria-label="Close version history"]');
check(await waitFor(`!document.querySelector('.vh') && !!document.querySelector('#project-settings-panel .revisions .rev-list li.rev')`), "closing Version history returns to Drafts");

// Escape closes it too.
check(await mouseClick(openHistory), "Version history, clicked again");
check(await waitFor(`!!document.querySelector('.vh .row.selected')`), "it opens on the newest version");
await press("Escape", "Escape", 27);
check(await waitFor(`!document.querySelector('.vh') && !!document.querySelector('#project-settings-panel')`), "Escape closes Version history and leaves Book setup open");

// ── 8. New revision (a dialog) ───────────────────────────────────────────────
await click("#project-settings-panel .revisions .list-box > button", "New draft");
check(await waitFor(`!!document.querySelector('form.rev-dialog input')`, 3000), "New draft opens a dialog with a name field");
check(await evalJs(`document.activeElement === document.querySelector('form.rev-dialog input')`), "the name field has focus");
// Escape cancels the dialog only: Book setup stays open.
await press("Escape", "Escape", 27);
check(await waitFor(`!document.querySelector('form.rev-dialog')`, 3000), "Escape cancels the dialog");
check(await evalJs(`!!document.querySelector('#project-settings-panel .revisions')`), "and leaves Book setup open");
await click("#project-settings-panel .revisions .list-box > button", "New draft");
await waitFor(`!!document.querySelector('form.rev-dialog input')`, 3000);
await type("form.rev-dialog input", "Third edition");
await sleep(100);
const newText = await dialogText();
check(!newText.includes("It will be called"), `the dialog does not talk about hyphens (${newText})`);
check(newText.includes("starts from your book as it is now") && newText.includes("goes online the next time you send"), "and says what it does");
await screenshot(join(tmpdir(), "online-copy-new.png"));
await dialogClick("Create draft");
check(await waitFor(`!document.querySelector('form.rev-dialog') && document.querySelector('#project-settings-panel .revisions .rev:has(.here) .rev-name')?.textContent.trim() === 'Third edition'`), "the new draft is created, open, and listed");
const created = await evalJs(`window.__revisions.calls.find((c) => c.path === 'create-revision')?.body`);
check(created?.name === "Third edition", "the typed name went to the host (it normalises it)");
check((await names()).startsWith("Third edition,"), "and it moves to the top of the list");

// ── 9. Rename… (an online revision, and one only online) ─────────────────────
await menuAction("Main draft", "Rename…");
await type("form.rev-dialog input", "first edition");
await sleep(100);
check((await dialogText()).includes('This also renames it in the online copy. Anyone else working on "Main draft" keeps the old name until they switch to the new one.'), "an online rename says it renames online too");
await screenshot(join(tmpdir(), "online-copy-rename.png"));
await dialogClick("Rename");
check(await waitFor(`!document.querySelector('form.rev-dialog') && [...document.querySelectorAll('#project-settings-panel .rev-name')].some((e) => e.textContent.trim() === 'first edition')`), "the draft is renamed");
await menuAction("editors pass", "Rename…");
await type("form.rev-dialog input", "editors final");
await sleep(100);
check((await dialogText()).includes("It is renamed in the online copy. It isn't on this computer."), "an online-only rename says where it happens");
await dialogClick("Rename");
check(await waitFor(`[...document.querySelectorAll('#project-settings-panel .rev-name')].some((e) => e.textContent.trim() === 'editors final')`), "the online-only draft is renamed");
check(await evalJs(`window.__revisions.calls.some((c) => c.path === 'rename-revision' && c.body.from === 'editors-pass' && c.body.to === 'editors final')`), "the host was asked to rename it");

// ── 10. Delete… (one dialog, one confirmation) ───────────────────────────────
const deletable = `[...document.querySelectorAll('form.rev-dialog .dlg-actions button:not(.dlg-ghost)')].every((b) => !b.disabled)`;
const gone = (name) => waitFor(`!document.querySelector('form.rev-dialog') && ![...document.querySelectorAll('#project-settings-panel .rev-name')].some((e) => e.textContent.trim() === ${JSON.stringify(name)})`);
const deleteCalls = (name) => evalJs(`JSON.stringify(window.__revisions.calls.filter((c) => c.path === 'delete-revision' && c.body.name === ${JSON.stringify(name)}).map((c) => ({ everywhere: !!c.body.everywhere, discard: !!c.body.discard })))`);

await menuAction("release 1", "Delete…");
check(await waitFor(deletable), "Delete… opens one dialog");
check((await dialogButtons()) === "Cancel|Delete on this computer only|Delete everywhere", `an online revision offers this computer only, or everywhere (${await dialogButtons()})`);
check((await dialogText()).includes("Every version in it is also in another draft, so none is lost."), "and says nothing is lost");
await dialogClick("Delete everywhere");
check(await gone("release 1"), "deleted everywhere");
check((await deleteCalls("release-1")) === '[{"everywhere":true,"discard":false}]', `the host was asked once, to delete it everywhere (${await deleteCalls("release-1")})`);

await menuAction("second edition", "Delete…");
check(await waitFor(`/2 versions aren't in any other draft\\. Deleting it loses them for good/.test(document.querySelector('form.rev-dialog .warn')?.textContent.replace(/\\s+/g, ' ') ?? '')`), "a revision holding versions found nowhere else says so in the one dialog, naming how many");
await screenshot(join(tmpdir(), "online-copy-delete.png"));
await dialogClick("Delete");
check(await gone("second edition"), "and one click on Delete deletes it");
check((await deleteCalls("second-edition")) === '[{"everywhere":false,"discard":true}]', `with one call, which says the loss was agreed to (${await deleteCalls("second-edition")})`);

await menuAction("late draft", "Delete…");
check(await waitFor(deletable) && (await dialogText()).includes("It is only in the online copy.") && (await dialogButtons()) === "Cancel|Delete", "an online-only revision says where it is, with one Delete");
await screenshot(join(tmpdir(), "online-copy-delete-online.png"));
await dialogClick("Delete");
check(await gone("late draft"), "the online-only revision is gone");
check((await deleteCalls("late-draft")) === '[{"everywhere":true,"discard":false}]', "the host was asked to delete it from the online copy");

await menuAction("side project", "Delete…");
check(await waitFor(`/3 versions/.test(document.querySelector('form.rev-dialog .warn')?.textContent ?? '')`), "an online-only revision holding versions found nowhere else says so too");
await dialogClick("Delete");
check(await gone("side project"), "and is deleted in one step");

// Down to four revisions: no filter, no Show all.
check(await evalJs(`document.querySelectorAll('#project-settings-panel .revisions .rev-list > li.rev').length === 4 && !document.querySelector('#project-settings-panel .revisions input[aria-label="Find a draft"]') && !document.querySelector('#project-settings-panel .revisions .list-foot')`), "five revisions or fewer: no filter and no Show all");

// ── 11. Switch ───────────────────────────────────────────────────────────────
await click('#project-settings-panel button[aria-label="Switch to editors final"]');
check(await waitFor(`document.querySelector('#project-settings-panel .revisions .rev:has(.here) .rev-name')?.textContent.trim() === 'editors final'`), "Switch opens an online-only revision");

// ── 12. once sending can work: the fixes, and what to do with each change ────
const closeDialog = () => evalJs(`document.querySelector('[role="dialog"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`);
await closeDialog();
check(await waitFor(`!document.querySelector('#project-settings-panel')`), "Book setup closed");
await evalJs(`window.__diagnoseReady = true; true`);
// The passes and the update check, stubbed in the page: each /api/remote/sync call is
// kept (its body says whether it may send) and waits for release(), which answers as
// the lib does (a push: false pass is always "up-to-date").
await evalJs(`(() => {
  const real = window.fetch.bind(window);
  const json = (v) => new Response(JSON.stringify(v), { status: 200, headers: { "content-type": "application/json" } });
  window.__sync = { calls: [], putBack: [], release: null, updatesOnline: false, diagnosed: 0 };
  // What is waiting: an edit here, a file Grace changed too (two passages the same), and a picture she added.
  const minutesAgo = (n) => Date.now() - n * 60000;
  const changed = (n) => ({ kind: "changed", hint: \`\${n} paragraph\${n === 1 ? "" : "s"} changed\` });
  window.__files = {
    alpha: { path: "01-alpha.md", text: true, mine: changed(1), ids: { mine: "a".repeat(40), theirs: "b".repeat(40) } },
    gamma: { path: "03-gamma.md", text: true, clash: 2, mine: changed(2), theirs: { ...changed(2), author: "Grace", at: minutesAgo(5), message: "Wrote the gamma ending" }, ids: { mine: "c".repeat(40), theirs: "d".repeat(40) } },
    plate: { path: "art/plate-1.png", text: false, theirs: { kind: "added", hint: "added", author: "Grace", at: minutesAgo(20), message: "Automatic version" }, ids: { mine: null, theirs: "e".repeat(40) } },
  };
  window.__review = { files: Object.values(window.__files) };
  window.fetch = (input, init) => {
    const path = new URL(typeof input === "string" ? input : input.url, location.href).pathname;
    if (path === "/api/remote/diagnose-project") window.__sync.diagnosed++;
    if (path === "/api/remote/check-updates") return Promise.resolve(json({ available: window.__sync.updatesOnline }));
    // What differs from the online copy, by file; one file as both sides have it; and putting files back.
    if (path === "/api/vcs/review-online") return Promise.resolve(json(window.__review));
    if (path === "/api/vcs/review-file") {
      const take = (yours, online) => "<<<<<<< your version\\n" + yours + "\\n=======\\n" + online + "\\n>>>>>>> online version\\n";
      return Promise.resolve(json({ binary: false, mine: "Mine.\\n", theirs: "Theirs.\\n", combined: "# Gamma\\n\\n" + take("The storm broke early.", "The storm broke late.") + "\\nBetween them.\\n\\n" + take("She stayed.", "She left.") }));
    }
    if (path === "/api/vcs/put-files-back") {
      const body = JSON.parse(init.body);
      window.__sync.putBack.push(body);
      const alpha = window.__files.alpha;
      window.__review = { files: body.from ? [...window.__review.files, alpha] : window.__review.files.filter((f) => !body.files.includes(f.path)) };
      return Promise.resolve(json({ before: "f".repeat(40) }));
    }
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
await openTabFromBar();
const fixes = `[...document.querySelectorAll('#project-settings-panel .fixes button')].map((b) => b.textContent.trim()).join('|')`;
check(await waitFor(`${fixes} === 'Check the connection|Sign in again|Repair…|Start over…'`), `the fixes are in plain view once sending can work (${await evalJs(fixes)})`);
await click("#project-settings-panel .fixes button", "Repair…");
check(await waitFor(`document.querySelector('#fix-title')?.textContent.trim() === 'Repair the online copy?'`), "Repair… says what it will do before it does it");
await sleep(200);
await screenshot(join(tmpdir(), "online-copy-failing.png"));
await click(".fix-dialog button", "Cancel");
check(await waitFor(`!document.querySelector('#fix-title') && !!document.querySelector('#project-settings-panel')`), "Cancel leaves everything as it was");

// Automatic sending is on (the default): the answer says what is waiting, by file, with
// Get latest and send and, for getting alone, a quiet Get latest beside it (#485). While a
// file changed in the same place waits for the author's choice, neither can run.
const statusActions = `[...document.querySelectorAll('#project-settings-panel .status-action button')]`;
const cardButtons = () => evalJs(`${statusActions}.map((b) => b.textContent.trim() + (b.disabled ? ' (disabled)' : '')).join('|')`);
const cardTitle = () => evalJs(`document.querySelector('#project-settings-panel h3')?.textContent.trim()`);
check(await waitFor(`document.querySelector('#project-settings-panel h3')?.textContent.trim() === "Choose what to keep in 1 file"`), `a file changed in the same place on both sides waits for a choice (${await cardTitle()})`);
check((await cardButtons()) === "Get latest (disabled)|Get latest and send (disabled)", `until then nothing can be got or sent (${await cardButtons()})`);
check(await evalJs(`!!document.querySelector('#project-settings-panel label.setting input[role="switch"]:checked')`), "the Send changes automatically switch is on");
const groupsShown = () => evalJs(`[...document.querySelectorAll('#project-settings-panel .group')].map((g) => ({ title: g.querySelector('h4').textContent.trim(), rows: [...g.querySelectorAll('.change')].map((r) => [r.querySelector('.name'), r.querySelector('.what')].map((e) => e.textContent.replace(/\\s+/g, ' ').trim()).join('|')) }))`);
const files = await groupsShown();
log(`files: ${JSON.stringify(files)}`);
check(files.map((g) => g.title).join("|") === "Changed here and online|Your changes, not online yet|New online", "three groups: both, the author's own, new online");
check(/^Gamma Chapter\|You changed 2 paragraphs, Grace changed 2 paragraphs .+ ago: “Wrote the gamma ending”$/.test(files[0].rows[0]), `a file by its title, with who changed it and the note saved with it (${files[0].rows[0]})`);
check(files[1].rows.join() === "Alpha Chapter|You changed 1 paragraph" && /^plate-1\.png\|Grace added this .+ ago$/.test(files[2].rows[0]), `then the author's own, then what is new online (${files[1].rows} / ${files[2].rows})`);

// The passages, one by one.
const scrolled = `document.querySelector('#project-settings-panel').closest('.app-view').scrollTop`;
const before = await evalJs(scrolled);
await click("#project-settings-panel .stacks .file");
check(await waitFor(`document.querySelectorAll('#project-settings-panel .detail .passage').length === 2`), "a click on the file opens the two passages both changed");
await sleep(500);
check((await evalJs(scrolled)) === before, "and the page stays where it was");
const choose = (passage, label) => evalJs(`(() => { const r = [...document.querySelectorAll('#project-settings-panel .detail .passage')[${passage}].querySelectorAll('.seg button')].find((b) => b.textContent.trim() === ${JSON.stringify(label)}); r?.click(); return !!r; })()`);
check(await choose(0, "Mine"), "Mine, for the first passage");
check(await waitFor(`/1 of 2 left to choose/.test(document.querySelector('#project-settings-panel .stacks .act').textContent)`), "the file says one of two is left to choose");
check(await choose(1, "Online"), "Online, for the second");
check(await waitFor(`document.querySelector('#project-settings-panel h3')?.textContent.trim() === "There are new changes here and online"`), `all chosen, the answer is what is waiting (${await cardTitle()})`);
check((await cardButtons()) === "Get latest|Get latest and send", `and both ways to go on are there (${await cardButtons()})`);
await screenshot(join(tmpdir(), "online-copy-tab-auto.png"));

// Undo the author's own change to one file, and bring it back.
await waitFor(`!document.querySelector('.toast')`);
await click('#project-settings-panel button[aria-label="Undo your changes to Alpha Chapter"]');
check(await waitFor(`[...document.querySelectorAll('#project-settings-panel .group h4')].map((h) => h.textContent.trim()).join('|') === 'Changed here and online|New online'`), "Undo puts the file back, and it leaves the list");
check(await evalJs(`JSON.stringify(window.__sync.putBack) === JSON.stringify([{ projectDir: window.__sync.putBack[0].projectDir, files: ['01-alpha.md'] }])`), "only that file was put back");
await click("#project-settings-panel .status button", "Bring them back");
check(await waitFor(`!!document.querySelector('#project-settings-panel button[aria-label="Undo your changes to Alpha Chapter"]')`), "Bring them back returns it");
check(await evalJs(`window.__sync.putBack[1]?.from === 'f'.repeat(40)`), "from the version the undo saved");

// Leave out an online change, then get the rest: what was chosen goes with the pass.
await click('#project-settings-panel button[aria-label="Leave out plate-1.png"]');
check(await waitFor(`!!document.querySelector('#project-settings-panel button[aria-label="Take plate-1.png"]')`), "an online change can be left out, and taken after all");
await click("#project-settings-panel .status-action button", "Get latest");
check(await waitFor(`${statusActions}.map((b) => b.textContent.trim() + (b.disabled ? '*' : '')).join('|') === 'Getting the latest…*|Get latest and send*'`), `Get latest reads Getting the latest… while it runs (${await cardButtons()})`);
check(await evalJs(`window.__sync.calls.length === 1 && window.__sync.calls[0].push === false`), "Get latest asked for the pass that sends nothing (push: false)");
check(await evalJs(`JSON.stringify(window.__sync.calls[0].choices.map((c) => [c.path, c.use])) === '[["03-gamma.md",["mine","online"]],["art/plate-1.png","mine"]]'`), `with what the author chose (${JSON.stringify(await evalJs(`window.__sync.calls[0].choices`))})`);
// Grace's changes are in now; this computer's are still to send.
await evalJs(`window.__review = { files: [window.__files.alpha] }; window.__sync.release(); true`);
check(await waitFor(`${statusActions}.map((b) => b.textContent.trim()).join('|') === 'Send now'`), `with nothing left to get, Send now is the one button (${await cardButtons()})`);
check(await waitFor(`document.querySelector('#project-settings-panel h3')?.textContent.trim() === "Your latest changes aren't online yet"`), `the answer is what is left to send (${await cardTitle()})`);
await click("#project-settings-panel .status-action button", "Send now");
check(await waitFor(`${statusActions}.map((b) => b.textContent.trim() + (b.disabled ? '*' : '')).join('|') === 'Sending…*'`), "Send now reads Sending… while it runs");
check(await evalJs(`window.__sync.calls.length === 2 && window.__sync.calls[1].push === undefined`), "Send now ran one full pass, with automatic sending on");
// The pass sends everything: the open draft is online and nothing is waiting.
await evalJs(`window.__revisions.revisions.forEach((r) => { if (r.current) { r.where = 'online'; r.notBackedUp = false; } }); window.__review = { files: [] }; window.__sync.release(); true`);
check(await waitFor(`document.querySelector('#project-settings-panel h3')?.textContent.trim() === 'Your book is safe online' && !document.querySelector('#project-settings-panel .group')`), `it then says the book is safe online, and the list goes (${await cardTitle()})`);
check((await cardButtons()) === "", `safe online, there is nothing to send and no button (${await cardButtons()})`);
check(await evalJs(`!!document.querySelector('#project-settings-panel label.setting input[role="switch"]')`), "the Send changes automatically switch stays");
await screenshot(join(tmpdir(), "online-copy-tab-safe.png"));

// Another draft (#524): the online check says the Main draft has work this draft lacks;
// Bring them in… shows it file by file on the Drafts tab, and brings nothing in by itself.
const fromMainCard = `document.querySelector('#project-settings-panel .status .line')`;
check(await evalJs(`!${fromMainCard}`), "with nothing new on the Main draft, there is no Main draft line");
await evalJs(`window.__review = { files: [], mainDraft: { count: 4, authors: ["Hern"], latestAt: Date.now() - 86400000 } }; true`);
// Safe online there is no Send now to run a pass, so the author comes back to the tab: it checks again.
await closeDialog();
check(await waitFor(`!document.querySelector('#project-settings-panel')`), "Book setup closed");
await openTabFromBar();
check(await waitFor(`${fromMainCard}?.querySelector('span')?.textContent.trim() === "The Main draft has 4 changes by Hern this draft doesn't have yet."`), "the next online check says the Main draft has 4 changes this draft doesn't have yet, and who made them");
await screenshot(join(tmpdir(), "online-copy-from-main.png"));
const passesBefore = await evalJs(`window.__sync.calls.length`);
await click("#project-settings-panel .status .line button", "Bring them in…");
check(await waitFor(`document.querySelector('#project-settings-tab-drafts')?.getAttribute('aria-selected') === 'true' && !!document.querySelector('#draft-review-title')`), "Bring them in… opens what the Main draft has, on the Drafts tab");
check((await evalJs(`window.__sync.calls.length`)) === passesBefore, "and nothing ran");
await evalJs(`window.__review = { files: [] }; true`);

// Send now, then Escape: the button is disabled while it sends, so the focus a click gave
// it drops to <body>, outside Book setup. Escape must still close Book setup (#448, #451).
// A file waiting to go, so there is a Send now: the tab, opened again, checks.
await evalJs(`window.__review = { files: [window.__files.alpha] }; true`);
await closeDialog();
check(await waitFor(`!document.querySelector('#project-settings-panel')`), "Book setup closed");
await openTabFromBar();
check(await waitFor(`${statusActions}.some((b) => b.textContent.trim() === 'Send now')`), `with a file waiting to go, the tab offers Send now (${await cardButtons()})`);
const sendNowBtn = `${statusActions}.find((b) => b.textContent.trim() === 'Send now')`;
check(await mouseClick(sendNowBtn), "Send now, clicked");
check(await waitFor(`${statusActions}.some((b) => b.disabled)`), "it is disabled while it sends");
await evalJs(`window.__sync.release(); true`);
check(await waitFor(`!!(${sendNowBtn}) && !(${sendNowBtn}).disabled`, 20000), "Send now finished and is ready again");
const focusAfterSend = await evalJs(`document.activeElement === document.body ? "body" : document.activeElement?.closest('#project-settings-panel') ? "in Book setup" : String(document.activeElement?.tagName)`);
log(`focus after Send now: ${focusAfterSend}`);
await press("Escape", "Escape", 27);
check(await waitFor(`!document.querySelector('#project-settings-panel')`, 3000), `Escape after Send now closes Book setup (focus was ${focusAfterSend})`);

// ── 12b. the status is the one control for the online copy ──────────────────
// The passes and the update check are still stubbed (step 12). Closing Accounts makes
// the app look at the online copy again (stubbed as ready), so the book can back up.
// With automatic backing up on or off there is no second button to get or send: the
// status says what is waiting and a click on it does it.
await evalJs(`window.__sync.calls = []; window.__sync.diagnosed = 0; true`);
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

// Changes online: the toast names the action, the status says so, and its popover gets them.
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
check(shape.action === "Get latest", `the toast names the action (${shape.action})`);
check(/Click for details/.test(shape.title) && !/Click to/.test(shape.title), `the status's tooltip says a click shows details, not that it acts (${shape.title})`);
await onlyStatus("new changes online");
await sleep(600); // let the toast finish fading in
await screenshot(join(tmpdir(), "online-copy-bar-sync-updates.png"));
await click(".status-bar .status-control");
check(await waitFor(`!!document.querySelector('.status-popover')`), "a click on New changes online opens the popover");
await sleep(300);
check(await evalJs(`window.__sync.calls.length === 0`), "the click alone gets nothing: it only opens the popover");
check(await click(".status-popover button", "Get latest"), "the popover offers Get latest");
check(await waitFor(`${statusText} === 'Getting the latest…'`), "while it runs the status reads Getting the latest…");
check(await evalJs(`window.__sync.calls.length === 1 && window.__sync.calls[0].push === false`), "Get latest asked for the pass that sends nothing (push: false)");
await evalJs(`window.__sync.release(); true`);
check(await waitFor(`!(${prompt}) && /^(?!New changes)/.test(${statusText})`), "the cue and the stale toast clear once the changes are in");

// Online, with automatic backing up off: the same Send now (#485), and the switch says off.
await evalJs(`window.__review = { files: [window.__files.alpha] }; true`);
await openTabFromBar();
check(await waitFor(`${statusActions}.map((b) => b.textContent.trim()).join('|') === 'Send now'`), `with automatic sending off, the tab still offers Send now (${await cardButtons()})`);
check(await evalJs(`!!document.querySelector('#project-settings-panel label.setting input[role="switch"]:not(:checked)')`), "the switch shows sending automatically is off");
await screenshot(join(tmpdir(), "online-copy-tab-manual.png"));
await click("#project-settings-panel .status-action button", "Send now");
check(await waitFor(`${statusActions}.some((b) => b.textContent.trim() === 'Sending…')`), "Send now reads Sending… while it runs");
check(await evalJs(`window.__sync.calls.length === 2 && window.__sync.calls[1].push === undefined`), "Send now is the full pass");
await evalJs(`window.__sync.release(); true`);
check(await waitFor(`${statusActions}.map((b) => b.textContent.trim()).join('|') === 'Send now'`), "and it is ready again");
await closeDialog();
check(await waitFor(`!document.querySelector('#project-settings-panel')`), "Book setup closed");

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

// ── 12c. the Settings, Accounts and Open from GitHub controls 0.11.22 had (#481) ─
// 12b is done with new changes online: no more, and its toast goes, so none is
// left over (or raised while an Author here) when the Reader check below asks.
await evalJs(`window.__sync.updatesOnline = false; [...document.querySelectorAll('.toast')].filter((t) => t.querySelector('.toast-message')?.textContent.trim() === 'New changes are online for this book.').forEach((t) => t.querySelector('.toast-close')?.click()); true`);
check(await waitFor(`!(${prompt})`, 5000), "(no new-changes toast left from 12b)");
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
// Saving's Reset turns automatic backing up back on (12b turned it off); the Reader check below wants it off again.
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

// ── 13. a Reader sees none of it ─────────────────────────────────────────────
await click('.status-bar button[aria-label="Settings"]');
check(await waitFor(`!!document.querySelector('input[name="settings-role"][value="reader"]')`), "Settings opened");
await click('input[name="settings-role"][value="reader"]');
await evalJs(`document.querySelector('input[name="settings-role"][value="reader"]').dispatchEvent(new Event('change', { bubbles: true })); true`);
await closeDialog();
check(await waitFor(`!document.querySelector('input[name="settings-role"]')`), "Settings closed");
check(await waitFor(`!document.querySelector('.status-bar .status-control')`), "a Reader has no status control");
check(await evalJs(`!document.querySelector('.status-bar .draft-toggle')`), "a Reader has no Drafts picker");
const readerBar = await evalJs(`[...document.querySelectorAll('.status-bar button')].map((b) => b.getAttribute('aria-label') ?? b.textContent.trim())`);
check(!readerBar.some((l) => /Sync|Get latest|Send now|Back up now/.test(l)), `a Reader has no Get latest, Sync, Send now or Back up now, even with automatic sending off (${readerBar.join(", ")})`);
// New changes online again: a Reader is never asked (they get the latest on their own).
const checksBefore = await evalJs(`window.__sync.calls.length`);
await evalJs(`window.__sync.updatesOnline = true; window.dispatchEvent(new Event('focus')); true`);
await sleep(1500);
check(!(await evalJs(`!!(${prompt})`)), "a Reader hears no new-changes toast");
check((await evalJs(`window.__sync.calls.length`)) === checksBefore, "and nothing ran a pass for them from the page");
await screenshot(join(tmpdir(), "online-copy-reader.png"));

log("PASS: one status control, the Online copy tab, Version history inside it, revisions (find, new, rename, delete, switch), Send now and Get latest, the Settings, Accounts and Open from GitHub controls of 0.11.22, and the Reader's bare status bar all verified");
cleanup();
process.exit(0);
