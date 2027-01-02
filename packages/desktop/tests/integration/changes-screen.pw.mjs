#!/usr/bin/env node
/**
 * Changes, History and Drafts, end to end in the BUILT app, with a
 * real online copy: a git server on this computer that asks for a sign-in, and
 * a collaborator (Grace) who sends to it from a copy of her own. Nothing in the
 * page is stubbed; what is checked is the screen, the book's files, and what
 * the online copy holds.
 *
 * Scenes, each in an app of its own (run one with its name, or all of them):
 *   online  Get; Send; a passage changed in both places, decided on the screen
 *           and in the editor.
 *   unsent  two versions not online yet that change the same file: each
 *           file row shows its own version's text, and one is sent alone.
 *   versions  Restore this file over unsaved typing; History: save,
 *           restore one file, as pages, restore the whole book;
 *           a list of over a hundred.
 *   drafts  a draft's changes beside the Main draft; Get from the Main draft;
 *           Copy to the Main draft, one file left out; copying over a passage
 *           the Main draft changed too; rename, a name already taken, delete.
 *   states  every state that stops sending, and its one button; a Reader has
 *           none of it.
 *   narrow  the list as a drawer, keyboard only, and every control's name.
 *
 * Usage: node tests/integration/changes-screen.pw.mjs [scene…]
 *   SHOTS=<dir> also writes a screenshot of each step there.
 * Needs a build: npm run build && npm run electron:build. Exit 0 on pass.
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { waitForAppWindow } from "./app-window.mjs";
import { SIGN_IN, startServer } from "./git-server.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const desktopDir = resolve(here, "..", "..");
const require_ = createRequire(join(desktopDir, "package.json"));
const { _electron } = require_("playwright-core");
const mainJs = join(desktopDir, "out", "main", "main.js");
if (!existsSync(mainJs)) throw new Error(`no ${mainJs} — run \`npm run build && npm run electron:build\` first`);

const work = mkdtempSync(join(tmpdir(), "gutterpress-changes-"));
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

let scene = "";
const check = (ok, what) => {
  if (!ok) throw new Error(what);
  console.log(`[${scene}] ok: ${what}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, test, ms = 20_000) {
  const end = Date.now() + ms;
  for (;;) {
    if (await test()) return check(true, what);
    if (Date.now() > end) throw new Error(`never: ${what}`);
    await sleep(150);
  }
}

// ── The online copy, and the people who share it ─────────────────────────────

/** git in `dir`, as `name`. */
const git = (dir, name, ...args) => raw(dir, name, ...args).trim();
const raw = (dir, name, ...args) =>
  execFileSync("git", ["-c", `user.name=${name}`, "-c", `user.email=${name.toLowerCase()}@example.com`, "-c", "commit.gpgsign=false", ...args], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

const BOOK = join(here, "fixtures", "multichapter");

/** A book with an online copy, a copy of it for Ada (the app's) and one for Grace. */
async function sharedBook(name) {
  const root = join(work, name);
  const online = join(root, "harbor-lights.git");
  const ada = join(root, "harbor-lights");
  const grace = join(root, "grace");
  mkdirSync(root, { recursive: true });
  cpSync(BOOK, ada, { recursive: true });
  git(ada, "Ada", "init", "-q", "-b", "main");
  git(ada, "Ada", "add", "-A");
  git(ada, "Ada", "commit", "-q", "-m", "First version");
  git(root, "Ada", "clone", "-q", "--bare", ada, online);
  git(online, "Ada", "config", "http.receivepack", "true");
  git(root, "Grace", "clone", "-q", online, grace);
  const server = startServer(root);
  await server.open(0);
  running.push({ server });
  const url = `http://127.0.0.1:${server.port}/harbor-lights.git`;
  git(ada, "Ada", "remote", "add", "origin", url);
  git(ada, "Ada", "fetch", "-q", online, "+refs/heads/*:refs/remotes/origin/*");
  git(ada, "Ada", "config", "user.name", "Ada");
  git(ada, "Ada", "config", "user.email", "ada@example.com");
  return {
    dir: ada,
    url,
    server,
    read: (file) => readFileSync(join(ada, file), "utf8"),
    write: (file, text) => writeFileSync(join(ada, file), text),
    /** What the online copy holds. */
    online: (file, draft = "main") => raw(online, "Ada", "show", `${draft}:${file}`),
    /** Grace rewrites `from` as `to` in `file` and sends it. */
    graceChanges(edits, message = "Automatic version") {
      git(grace, "Grace", "pull", "-q", "--ff-only");
      for (const [file, from, to] of edits) {
        const text = readFileSync(join(grace, file), "utf8");
        if (!text.includes(from)) throw new Error(`Grace's ${file} has no "${from}"`);
        writeFileSync(join(grace, file), text.replace(from, to));
      }
      git(grace, "Grace", "commit", "-q", "-am", message);
      git(grace, "Grace", "push", "-q");
    },
  };
}

// ── The app ──────────────────────────────────────────────────────────────────

const SCREEN = "section.changes-screen";

/** The scene's app and server, closed when it ends. */
let running = [];

async function launch(name, { role = "author", autoSend = false, autoSave = true, size = [1440, 900] } = {}) {
  const home = join(work, `${name}-home`);
  const userData = join(home, "user-data");
  mkdirSync(userData, { recursive: true });
  writeFileSync(
    join(userData, "app-settings.json"),
    JSON.stringify({ workspace: { role }, versionHistory: { autoSync: autoSend, autoSave } }),
  );
  const app = await _electron.launch({
    executablePath: require_("electron"),
    args: [mainJs, `--user-data-dir=${userData}`, "--no-sandbox", "--disable-gpu", "--password-store=basic"],
    cwd: desktopDir,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, ".config"), XDG_CACHE_HOME: join(home, ".cache"), XDG_DATA_HOME: join(home, ".local/share") },
    timeout: 60_000,
  });
  running.push({ app });
  const page = await waitForAppWindow(app);
  page.setDefaultTimeout(20_000);
  const resize = async ([w, h]) => {
    await (await app.browserWindow(page)).evaluate((win, [w, h]) => { win.setMinimumSize(200, 200); win.setContentSize(w, h); }, [w, h]);
    await page.waitForFunction((w) => Math.abs(innerWidth - w) < 3, w);
  };
  await resize(size);

  // "Save your changes to …?" is the system's own dialog, which a script can't click: answered Save, and noted.
  await app.evaluate(({ dialog }) => {
    globalThis.asked = [];
    dialog.showMessageBox = async (...args) => (globalThis.asked.push(args.at(-1).message), { response: 0, checkboxChecked: false });
  });

  const screen = page.locator(SCREEN);
  const ui = {
    app,
    page,
    resize,
    screen,
    status: page.locator(".status-bar .status-control"),
    draft: page.locator(".status-bar .draft-toggle"),
    shots: 0,
    async shot(label) {
      if (!shots) return;
      await sleep(350);
      await page.screenshot({ path: join(shots, `${name}-${String(++ui.shots).padStart(2, "0")}-${label}.png`) });
    },
    /** Open a book from the Books list. */
    async open(dir) {
      ui.dir = dir;
      // The screen covers the status bar, where the Books button is.
      if (await screen.count()) {
        await page.keyboard.press("Escape");
        await screen.waitFor({ state: "detached" });
      }
      const input = page.locator(".projects-body .location-input");
      await page.waitForSelector(".landing, .toc-item, .file-item");
      if (!(await input.isVisible())) await page.locator('button[aria-label="Books — open the start screen"]').click();
      await input.fill(dir);
      await input.press("Enter");
      await page.waitForFunction((d) => document.querySelector(".toc-item, .file-item") && !document.querySelector(".landing"), dir, { timeout: 120_000 });
    },
    async closeBookSetup() {
      await page.getByRole("dialog", { name: "Book setup" }).getByRole("button", { name: "Close this screen" }).click();
      await page.locator("#project-settings-panel").waitFor({ state: "detached" });
    },
    signIn: (url) => page.evaluate((body) => fetch("/api/remote/connect-generic-host", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.ok), { ...SIGN_IN, host: url, repoUrl: url }),
    /** Open a chapter in the editor, in Edit. */
    async edit(file) {
      await page.locator(".panel-tab", { hasText: /files/i }).click();
      await page.locator(".file-item", { hasText: file }).first().click();
      const firstLine = readFileSync(join(ui.dir, file), "utf8").split("\n")[0];
      await until(`the editor has ${file}`, async () => (await ui.editorText()).startsWith(firstLine));
    },
    editorText: () => page.evaluate(() => [...document.querySelectorAll("#left-panel-region .cm-content .cm-line")].map((l) => l.textContent).join("\n")),
    /** Replace `from` with `to` in the open file by typing over it. */
    async retype(from, to) {
      await page.locator("#left-panel-region .cm-line", { hasText: from }).first().click({ clickCount: 3 });
      await page.keyboard.type(to);
    },
    tab: (label) => screen.getByRole("tab", { name: label, exact: true }),
    group: (title) => screen.locator("nav h2", { hasText: title }),
    async groups() {
      return screen.locator("nav h2").allInnerTexts().then((t) => t.map((x) => x.replace(/\s+/g, " ").trim()));
    },
    list: (title) => screen.getByRole("list", { name: title, exact: true }),
    /** The file names listed under a heading, comma-joined. */
    files: async (title) => (await ui.list(title).locator(".cs-name").allInnerTexts()).join(),
    pick: (file, title) => (title ? ui.list(title) : screen).locator(".cs-row", { hasText: file }).first().click(),
    nothingWaiting: () => until("nothing is waiting", async () => (await screen.innerText()).includes("Everything is online")),
    /** Open Changes, closed first if it is open: opening it is what looks again. */
    async changes() {
      if (await screen.count()) {
        await page.keyboard.press("Escape");
        await screen.waitFor({ state: "detached" });
      }
      await ui.status.click();
      await screen.waitFor();
    },
    button: (label) => screen.getByRole("button", { name: label, exact: true }),
    /** The button of "Not online yet": Send, or Send all once there is more than one thing to send. */
    send: () => ui.group("Not online yet").getByRole("button"),
    toast: (text) => page.locator(".toast", { hasText: text }),
    async confirm(label) {
      await page.locator(".dlg-shell").getByRole("button", { name: label, exact: true }).click();
      await page.locator(".dlg-shell").waitFor({ state: "detached" });
    },
    filled: (locator) => locator.evaluate((b) => b.classList.contains("app-btn-primary")),
  };
  return ui;
}

// ── Scenes ───────────────────────────────────────────────────────────────────

const scenes = {
  async online() {
    const book = await sharedBook("online");
    const ui = await launch("online");
    const { page, screen, status } = ui;
    check(await ui.signIn(book.url), "signed in to the online copy");
    await ui.open(book.dir);
    await ui.edit("02-beta.md");

    // 1. Something new online, got into the open editor.
    book.graceChanges([["02-beta.md", "Beta opening paragraph.", "Beta opens with the harbour at dawn."]]);
    await ui.changes();
    await until("Changes lists what is new online", async () => (await ui.group("New changes online").count()) === 1);
    check((await ui.files("New changes online")) === "02-beta.md", "by file name");
    check((await ui.list("New changes online").innerText()).includes("Grace"), "with who changed it");
    await until("Get is the filled button", () => ui.filled(ui.button("Get")));
    await until("the status says so too", async () => (await status.innerText()).includes("New changes online"));
    await until("no message goes on announcing it", async () => (await ui.toast("New changes are online").count()) === 0);
    await until("the file is compared", async () => (await screen.locator(".cm-editor").count()) > 0);
    await ui.shot("new-online");
    await ui.button("Get").click();
    await ui.nothingWaiting();
    check(book.read("02-beta.md").includes("harbour at dawn"), "the file on disk has Grace's text");
    await ui.shot("everything-online");
    check(await page.evaluate(() => document.elementFromPoint(40, window.innerHeight - 8)?.closest(".changes-screen") !== null), "the screen covers the status bar: nothing toggles it");
    await ui.button("Close this screen").click();
    await until("Close closes the screen", async () => (await screen.count()) === 0);
    await until("the open editor shows it", async () => (await ui.editorText()).includes("harbour at dawn"));

    // 2. A change here, sent.
    await ui.retype("More beta body text", "More beta body text, told again by Ada.");
    await until("it is saved", async () => book.read("02-beta.md").includes("told again by Ada"));
    await ui.changes();
    await until("Changes lists it", async () => (await ui.files("Not online yet")) === "02-beta.md");
    check(await ui.filled(ui.send()), "Send is the filled button");
    await ui.shot("not-online-yet");
    await ui.send().click();
    await ui.nothingWaiting();
    await until("the status says Sent just now", async () => (await status.innerText()).trim() === "Sent just now");
    check(book.online("02-beta.md").includes("told again by Ada"), "the online copy has it");

    // 3. The same passage changed in both places, in three files: one for each answer.
    const both = [
      ["01-alpha.md", "Closing section of the alpha chapter.", "Ada closes alpha.", "Grace closes alpha.", "Keep yours"],
      ["02-beta.md", "Beta opens with the harbour at dawn.", "Ada opens beta.", "Grace opens beta.", "Keep online"],
      ["03-gamma.md", "More gamma body text.", "Ada ends gamma.", "Grace ends gamma.", "Keep both"],
    ];
    book.graceChanges(both.map(([file, was, , grace]) => [file, was, grace]));
    for (const [file, was, ada] of both) book.write(file, book.read(file).replace(was, ada));
    await ui.changes();
    await until("both lists name the three files", async () => (await ui.files("New changes online")).split(",").length === 3 && (await ui.files("Not online yet")).split(",").length === 3);
    check((await screen.getByRole("img", { name: "Changed in both places" }).count()) === 6, "each marked as changed in both places");
    check(await ui.send().isDisabled(), "Send waits");
    check((await ui.group("Not online yet").innerText()).includes("Get the new changes first"), "and says what for, under its title");
    await ui.shot("both-places");
    await ui.button("Get").click();
    await until("three passages to decide come first", async () => (await ui.groups())[0] === "3 passages to decide");
    await until("the status says so too", async () => (await status.innerText()).trim() === "3 passages to decide");
    await ui.shot("decide");
    for (const [file, , , , answer] of both) {
      await ui.pick(file);
      const take = screen.getByRole("group", { name: "Passage 1 of 1" });
      check((await take.locator(".label").allInnerTexts()).join() === "Your take,Online take", `${file}: the two takes are named`);
      await take.getByRole("button", { name: answer, exact: true }).click();
      await until(`${file}: ${answer} settles it`, async () => !book.read(file).includes("<<<<<<<"));
      await until("and its row goes", async () => !(await ui.list(/to decide$/).count()) || !(await ui.list(/to decide$/).innerText()).includes(file));
    }
    await until("then Send is the filled button", async () => (await ui.send().count()) === 1 && (await ui.filled(ui.send())) && (await ui.send().isEnabled()));
    await ui.send().click();
    await ui.nothingWaiting();
    const sent = both.map(([file]) => book.online(file));
    check(sent[0].includes("Ada closes") && !sent[0].includes("Grace closes"), "online: Keep yours kept Ada's");
    check(sent[1].includes("Grace opens") && !sent[1].includes("Ada opens"), "online: Keep online kept Grace's");
    check(sent[2].includes("Ada ends") && sent[2].includes("Grace ends"), "online: Keep both kept both");
    check(!sent.some((t) => /<<<<<<<|=======|>>>>>>>/.test(t)), "online: no markers went up");

    // 4. The same, decided in the editor.
    book.graceChanges([["01-alpha.md", "Ada closes alpha.", "Grace has the last word."]]);
    book.write("01-alpha.md", book.read("01-alpha.md").replace("Ada closes alpha.", "Ada has the last word."));
    await ui.changes();
    await ui.button("Get").click();
    await until("one passage to decide", async () => (await ui.groups())[0] === "1 passage to decide");
    await ui.button("View in editor").click();
    await screen.waitFor({ state: "detached" });
    const card = page.locator(".tv-panel");
    await card.waitFor();
    check((await card.locator(".label").allInnerTexts()).join() === "Your take,Online take", "View in editor opens the file, with its two takes");
    await sleep(600); // past the closing screen's fade
    check(await page.evaluate(() => !!document.activeElement?.closest(".cm-editor")), "and the keyboard is in the editor, not handed back to the status bar");
    await ui.shot("view-in-editor");
    await card.getByRole("button", { name: "Keep yours" }).click();
    await card.waitFor({ state: "detached" });
    await until("it is saved", async () => !book.read("01-alpha.md").includes("<<<<<<<"));
    await ui.changes();
    await until("nothing is left to decide, and it can be sent", async () => (await ui.groups()).join() === "Not online yet Send");
    await ui.send().click();
    await ui.nothingWaiting();
    check(book.online("01-alpha.md").includes("Ada has the last word."), "online: Ada's");

    // Escape goes back to where the author was.
    await page.keyboard.press("Escape");
    await screen.waitFor({ state: "detached" });
    check(await status.evaluate((b) => b === document.activeElement), "Escape closes the screen, focus back on the status");
  },

  async unsent() {
    // Two versions not online yet that change the same file.
    const book = await sharedBook("unsent");
    const ui = await launch("unsent", { autoSave: false });
    const { screen, status } = ui;
    check(await ui.signIn(book.url), "signed in to the online copy");
    // Saved before the app opens the book: a `git commit` from outside, landing while the app reads the book, is not what this scene is about.
    book.write("02-beta.md", book.read("02-beta.md").replace("Beta opening paragraph.", "First take."));
    git(book.dir, "Ada", "commit", "-q", "-am", "First take");
    book.write("02-beta.md", book.read("02-beta.md").replace("First take.", "Second take."));
    book.write("01-alpha.md", `${book.read("01-alpha.md")}\nAlpha too.\n`);
    git(book.dir, "Ada", "commit", "-q", "-am", "Second take");
    await ui.open(book.dir);
    await ui.changes();
    const compared = async () => (await screen.locator(".cm-content").allInnerTexts()).join("\n");
    const current = () => screen.locator('.cs-row[aria-current="true"]');

    await until("both are listed, as many as the status counts, and the list's button sends all", async () => (await ui.groups()).join() === "Not online yet 2 versions Send all");
    await until("the status counts the same two", async () => (await status.innerText()).trim() === "2 versions not online yet");
    const newest = ui.list("Files of Second take");
    await until("the newest is open to its files", async () => (await newest.locator(".cs-name").allInnerTexts()).join() === "01-alpha.md,02-beta.md");
    check((await screen.getByRole("button", { name: "Second take", exact: false }).first().getAttribute("aria-expanded")) === "true", "and says it is open");
    check((await screen.getByRole("button", { name: "Send this version" }).count()) === 1 && (await screen.getByRole("button", { name: "Send this and earlier" }).count()) === 0, "only the older one has its own Send: the newest one's is the list's");

    // The same file under each version is its own row, with that version's text.
    await newest.locator(".cs-row", { hasText: "02-beta.md" }).click();
    await until("under the newest version: the file as it is now", async () => (await compared()).includes("Second take."));
    check((await ui.button("Restore this file").count()) === 1, "which can be put back to how it is online");
    await screen.getByRole("button", { name: /^First take/ }).click();
    const older = ui.list("Files of First take");
    await older.locator(".cs-row", { hasText: "02-beta.md" }).click();
    await until("under the older version: the file as that version has it", async () => (await compared()).includes("First take.") && !(await compared()).includes("Second take."));
    check((await screen.innerText()).includes("This version"), "and the text is named This version");
    check((await current().count()) === 1, "one row is the current one, not both rows of the file");
    check((await ui.button("Restore this file").count()) === 0, "a file as an older version has it is not what Restore would put back");
    await ui.shot("unsent-versions");

    // Its own Send stops there.
    await screen.getByRole("button", { name: "Send this version" }).click();
    await until("the older version is online", async () => book.online("02-beta.md").includes("First take."));
    await until("and is off the list, which is back to one version and a plain Send", async () => (await ui.groups()).join() === "Not online yet 1 version Send");
    check(!book.online("02-beta.md").includes("Second take.") && !book.online("01-alpha.md").includes("Alpha too."), "the later version is not online");
    await ui.send().click();
    await ui.nothingWaiting();
    check(book.online("02-beta.md").includes("Second take.") && book.online("01-alpha.md").includes("Alpha too."), "Send sends the rest");
  },

  async versions() {
    // Saving automatically is off, so there is typing that isn't saved when a file is put back.
    const book = await sharedBook("versions");
    const ui = await launch("versions", { autoSave: false });
    const { page, screen, draft } = ui;
    check(await ui.signIn(book.url), "signed in to the online copy");
    await ui.open(book.dir);
    await ui.edit("02-beta.md");

    // 5. Restore this file over unsaved typing.
    book.write("02-beta.md", book.read("02-beta.md").replace("Beta opening paragraph.", "Ada's saved opening."));
    await until("the editor has the saved text", async () => (await ui.editorText()).includes("Ada's saved opening."));
    await ui.retype("More beta body text", "Typed and never saved.");
    await until("the status says Unsaved changes", async () => (await ui.status.innerText()).trim() === "Unsaved changes");
    await ui.status.click();
    await page.getByRole("dialog").getByRole("button", { name: "Save now" }).waitFor();
    check((await screen.count()) === 0, "a click there opens its own small panel, not the screen");
    await ui.shot("unsaved-panel");
    await page.keyboard.press("Escape");
    await draft.click();
    await page.getByRole("button", { name: "Manage drafts" }).click();
    await ui.tab("Changes").click();
    await until("Changes lists the file", async () => (await ui.files("Not online yet")) === "02-beta.md");
    await ui.button("Restore this file").click();
    await ui.shot("restore-ask");
    check((await page.locator(".dlg-shell").innerText()).includes("How it is now is kept in History."), "it says what happens to the file as it is");
    await ui.confirm("Restore");
    await ui.toast("02-beta.md restored").waitFor();
    check((await ui.app.evaluate(() => globalThis.asked)).join() === "Save your changes to 02-beta.md?", "the typing is asked about first");
    await until("the version just saved is still to send, and the file put back is a change since it", async () => (await ui.groups()).join() === "Not online yet 1 version Send all" && /Changes since the last version\s+1 file\s+02-beta\.md[\s\S]*Send this version/.test(await ui.list("Not online yet").innerText()));
    check(book.read("02-beta.md") === book.online("02-beta.md"), "the file is as it is online");
    check(git(book.dir, "Ada", "show", "HEAD:02-beta.md").includes("Typed and never saved."), "what was typed is in a version");
    await page.keyboard.press("Escape");
    await screen.waitFor({ state: "detached" });
    await until("the editor shows the restored text", async () => (await ui.editorText()).includes("Beta opening paragraph.") && !(await ui.editorText()).includes("never saved"));

    // 6. History.
    for (const [file, was, now] of [["01-alpha.md", "Alpha opening paragraph", "Alpha before the rewrite"], ["03-gamma.md", "Gamma opening paragraph", "Gamma before the rewrite"]]) book.write(file, book.read(file).replace(was, now));
    await ui.changes();
    await ui.tab("History").click();
    await ui.button("Save a version").click();
    await page.locator(".dlg-shell input").fill("Before the rewrite");
    await ui.shot("save-a-version");
    await ui.confirm("Save version");
    await ui.toast("Version saved").waitFor();
    const row = (title) => screen.locator("button.cs-version", { hasText: title });
    await until("the new version is at the top, and open", async () => (await screen.locator("button.cs-version").first().innerText()).includes("Before the rewrite") && (await row("Before the rewrite").getAttribute("aria-current")) === "true");
    await until("with the three files it changed", async () => (await ui.files("Files in this version")) === "01-alpha.md,02-beta.md,03-gamma.md");
    await until("nothing to restore: the book is the same", () => ui.button("Restore this file").isDisabled());
    const shown = async () => (await screen.locator(".cs-filehead h2").innerText()).trim();
    const opened = await shown();
    await page.keyboard.press("ArrowRight");
    await until("→ shows the version's next file", async () => (await shown()) !== opened);
    await page.keyboard.press("ArrowLeft");
    await until("and ← the one before", async () => (await shown()) === opened);
    for (const [file, was] of [["01-alpha.md", "Alpha before the rewrite"], ["03-gamma.md", "Gamma before the rewrite"]]) book.write(file, book.read(file).replace(was, "Rewritten"));
    await ui.changes();
    await ui.tab("History").click();
    await row("Before the rewrite").click();
    await until("the version beside the book now", async () => (await screen.locator(".file").innerText()).includes("Your book now"));
    await until("Restore this file is offered", () => ui.button("Restore this file").isEnabled());
    await ui.shot("history");
    await ui.button("Restore this file").click();
    await ui.confirm("Restore");
    await until("the one file is back, the other is not", async () => book.read("01-alpha.md").includes("Alpha before the rewrite") && book.read("03-gamma.md").includes("Rewritten"));
    await until("the version is still the one shown", async () => (await row("Before the rewrite").getAttribute("aria-current")) === "true");
    check(await ui.button("Restore 01-alpha.md").isDisabled(), "nothing to restore in the list either, for the one that is back");
    await ui.button("Restore 03-gamma.md").click(); // from the list, while another file is the one shown
    await ui.confirm("Restore");
    await until("and it is back too", async () => book.read("03-gamma.md").includes("Gamma before the rewrite"));
    check((await ui.button("Text").getAttribute("aria-pressed")) === "true", "Text is the view that is on");
    await ui.button("Pages").click();
    await screen.locator(".pages iframe").waitFor({ timeout: 40_000 });
    check((await ui.button("Pages").getAttribute("aria-pressed")) === "true" && (await ui.button("Text").getAttribute("aria-pressed")) === "false", "the version as pages, and the switch says so");
    await sleep(2500);
    await ui.shot("as-pages");
    await row("First version").click();
    await until("another version is shown as pages too", async () => (await ui.button("Pages").getAttribute("aria-pressed")) === "true" && (await screen.locator(".pages iframe").count()) === 1);
    await ui.button("Text").click();
    await until("and compared again when that is turned off", async () => (await screen.locator(".file").innerText()).includes("This version"));

    // The whole book: back to the first version, then forward again to how it was before that.
    const unlike = (version) => git(book.dir, "Ada", "diff", "--name-only", version) + git(book.dir, "Ada", "ls-files", "--others", "--exclude-standard");
    const first = git(book.dir, "Ada", "rev-list", "--max-parents=0", "HEAD");
    book.write("99-added-later.md", "# Added later\n");
    await ui.button("Restore the whole book to this version…").click();
    await ui.shot("restore-book-ask");
    await ui.confirm("Cancel");
    check(existsSync(join(book.dir, "99-added-later.md")), "Cancel changes nothing");
    await ui.button("Restore the whole book to this version…").click();
    await ui.confirm("Restore");
    await ui.toast("Whole book restored").waitFor();
    check(unlike(first) === "" && !existsSync(join(book.dir, "99-added-later.md")), "every file is as it was in that version, and one added since is gone");
    check(git(book.dir, "Ada", "diff", "--name-only").includes("01-alpha.md"), "what came back is unsaved work, for the next version to hold");
    check((await row("First version").getAttribute("aria-current")) === "true", "the version is still the one shown");
    const before = git(book.dir, "Ada", "rev-parse", "HEAD");
    await screen.locator("button.cs-version").first().click(); // the automatic versions, folded
    await screen.locator(".session button.cs-version").first().click();
    await ui.button("Restore the whole book to this version…").click();
    await ui.confirm("Restore");
    await until("how the book was is back", async () => existsSync(join(book.dir, "99-added-later.md")) && book.read("03-gamma.md").includes("Gamma before the rewrite"));
    await ui.button("Save a version").click();
    await page.locator(".dlg-shell input").fill("As it was");
    await ui.confirm("Save version");
    await until("and a version holds it, whole", async () => (await screen.locator("button.cs-version").first().innerText()).includes("As it was") && unlike(before) === "");

    // A long history: what is open stays where it is while the list is read again.
    await page.keyboard.press("Escape");
    await screen.waitFor({ state: "detached" });
    let tip = git(book.dir, "Ada", "rev-parse", "HEAD");
    for (let i = 1; i <= 130; i++) tip = git(book.dir, "Ada", "commit-tree", "HEAD^{tree}", "-p", tip, "-m", `Read-through ${i}.`);
    git(book.dir, "Ada", "update-ref", "HEAD", tip);
    book.write("03-gamma.md", book.read("03-gamma.md").replace("Gamma before the rewrite", "Changed since the read-through"));
    await ui.changes();
    await ui.tab("History").click();
    await row("Read-through 130.").waitFor();
    check((await row("Before the rewrite").count()) === 0, "a long list starts with its newest versions");
    await ui.button("Show older versions").click();
    await row("Before the rewrite").click();
    await screen.locator(".cs-row", { hasText: "03-gamma.md" }).click();
    await until("the file can be restored", () => ui.button("Restore this file").isEnabled());
    await ui.button("Restore this file").click();
    await ui.confirm("Restore");
    await until("the newest version is the one kept before the restore", async () => !(await screen.locator("button.cs-version").first().innerText()).includes("Read-through"));
    check((await row("Before the rewrite").getAttribute("aria-current")) === "true", "the older versions are still listed, and the one open still is");
  },

  async drafts() {
    const book = await sharedBook("drafts");
    const ui = await launch("drafts");
    const { page, screen, status, draft } = ui;
    check(await ui.signIn(book.url), "signed in to the online copy");
    await ui.open(book.dir);
    const panel = page.locator(".draft-panel");
    const onDraft = (name) => until(`${name} is open`, async () => (await draft.innerText()).trim() === name);

    // 7. A new draft, two files changed in it, one put back.
    await draft.click();
    check(!(await panel.innerText()).includes("Copy to the Main draft"), "on the Main draft the panel has nothing to copy");
    await ui.shot("panel-main");
    await panel.getByRole("button", { name: "New draft" }).click();
    await page.locator(".dlg-shell input").fill("Second edition");
    await ui.shot("new-draft");
    await ui.confirm("Create draft");
    await onDraft("Second edition");
    check(git(book.dir, "Ada", "branch", "--show-current") === "Second-edition", "and it is the one on disk");
    book.write("01-alpha.md", book.read("01-alpha.md").replace("Alpha opening paragraph", "Second edition alpha"));
    book.write("02-beta.md", book.read("02-beta.md").replace("Beta opening paragraph.", "Second edition beta."));
    await ui.changes();
    await until("Changes lists what the Main draft hasn't got", async () => (await ui.files("Not in the Main draft")) === "01-alpha.md,02-beta.md");
    check((await ui.group("Not in the Main draft").getByRole("button").count()) === 0, "with no button: copying is on Drafts");
    await ui.shot("draft-changes");
    await ui.pick("01-alpha.md", "Not in the Main draft");
    await ui.button("Restore this file").click();
    await ui.confirm("Restore");
    await until("one file put back, one left", async () => (await ui.files("Not in the Main draft")) === "02-beta.md");
    check(book.read("01-alpha.md") === raw(book.dir, "Ada", "show", "main:01-alpha.md"), "the file is as it is in the Main draft");

    // 8. The Main draft moves on; the draft gets it.
    await page.keyboard.press("Escape");
    await screen.waitFor({ state: "detached" });
    await draft.click();
    await ui.shot("panel-draft");
    await panel.getByRole("button", { name: "Open Main draft" }).click();
    await onDraft("Main draft");
    check(book.read("02-beta.md").includes("Beta opening paragraph."), "the Main draft's own files are on disk");
    book.write("02-beta.md", book.read("02-beta.md").replace("Beta opening paragraph.", "The Main draft's beta."));
    book.write("03-gamma.md", book.read("03-gamma.md").replace("More gamma body text.", "The Main draft's gamma."));
    await draft.click();
    await panel.getByRole("button", { name: "Open Second edition" }).click();
    await onDraft("Second edition");
    await ui.changes();
    await until("Changes lists what is new in the Main draft", async () => (await ui.files("New in the Main draft")) === "02-beta.md,03-gamma.md");
    await ui.shot("new-in-main");
    await ui.group("New in the Main draft").getByRole("button", { name: "Get" }).click();
    await until("the passage both changed is asked about", async () => (await ui.groups())[0] === "1 passage to decide");
    const take = screen.getByRole("group", { name: "Passage 1 of 1" });
    check((await take.locator(".label").allInnerTexts()).join() === "Your take,Main draft’s take", "the takes say whose they are");
    await ui.shot("decide-main");
    await take.getByRole("button", { name: "Keep yours" }).click();
    await until("nothing is new in the Main draft any more", async () => !(await ui.groups()).some((g) => /to decide|New in/.test(g)));
    check(book.read("03-gamma.md").includes("The Main draft's gamma.") && book.read("02-beta.md").includes("Second edition beta."), "the draft has the Main draft's other file, and its own take");

    // 9. Copy to the Main draft, one file left out.
    book.write("01-alpha.md", book.read("01-alpha.md").replace("Alpha opening paragraph", "Second edition alpha"));
    await ui.changes();
    await ui.tab("Drafts").click();
    const notInMain = screen.getByRole("list", { name: "Not in the Main draft yet" });
    await until("the draft's row says how much it has", async () => /Second edition[\s\S]*2 files/.test(await notInMain.innerText().catch(() => "")));
    check((await screen.locator(".drafts li.row").first().innerText()).startsWith("Main draft"), "the Main draft comes first");
    check((await screen.locator('.drafts li.row[aria-current="true"]').innerText()).includes("You are here"), "the open draft's row says so");
    check(await screen.getByRole("button", { name: "Delete Second edition" }).isDisabled(), "the open draft can't be deleted");
    await ui.shot("drafts");
    await screen.getByRole("button", { name: "Copy Second edition to the Main draft" }).click();
    await page.locator(".dlg-shell label", { hasText: "01-alpha.md" }).locator("input").uncheck();
    await ui.shot("copy-ask");
    await ui.confirm("Copy");
    await onDraft("Main draft");
    await ui.toast("1 file copied from Second edition to the Main draft").waitFor();
    await until("it lands on the Main draft's Changes", async () => (await ui.tab("Changes").getAttribute("aria-selected")) === "true" && (await ui.files("Not online yet")).includes("02-beta.md"));
    check(book.read("02-beta.md").includes("Second edition beta.") && !book.read("01-alpha.md").includes("Second edition"), "only the picked file came over");
    await ui.shot("copied");
    await ui.send().click();
    await ui.nothingWaiting();
    check(book.online("02-beta.md").includes("Second edition beta."), "and it goes online from there");
    await ui.tab("Drafts").click();
    await until("the draft's row has one file left", async () => /Second edition[\s\S]*1 file\b/.test(await notInMain.innerText().catch(() => "")));

    // 10. Copy over a passage the Main draft changed since.
    book.write("01-alpha.md", book.read("01-alpha.md").replace("Alpha opening paragraph", "The Main draft's alpha"));
    await screen.getByRole("button", { name: "Copy Second edition to the Main draft" }).click();
    await ui.confirm("Copy");
    await until("the passage both changed is asked about", async () => (await ui.groups())[0] === "1 passage to decide");
    check((await take.locator(".label").allInnerTexts()).join() === "Main draft’s take,Second edition’s take", "each take under its draft's name");
    await ui.shot("decide-copied");
    await take.getByRole("button", { name: "Keep Second edition’s" }).click();
    await until("the draft's take is in the Main draft", async () => book.read("01-alpha.md").includes("Second edition alpha") && !book.read("01-alpha.md").includes("<<<<<<<"));

    // Rename, a name already taken, and delete.
    await ui.tab("Drafts").click();
    await screen.getByRole("button", { name: "Rename Second edition" }).click();
    await page.locator(".dlg-shell input").fill("Pocket edition");
    await ui.shot("rename");
    await ui.confirm("Rename");
    await until("the draft has its new name", async () => (await screen.locator(".drafts .box").innerText()).includes("Pocket edition"));
    await ui.button("New draft").click();
    await page.locator(".dlg-shell input").fill("Pocket edition");
    await page.locator(".dlg-shell").getByRole("button", { name: "Create draft" }).click();
    await page.locator('.dlg-shell [role="alert"]').waitFor();
    await ui.shot("name-taken");
    check(git(book.dir, "Ada", "branch", "--show-current") === "main", "a name already taken changes nothing");
    await ui.confirm("Cancel");
    await screen.getByRole("button", { name: "Delete Pocket edition" }).click();
    check((await page.locator(".dlg-shell").innerText()).includes("Everything in this draft is already in the Main draft."), "delete says what would be lost");
    await ui.shot("delete");
    await page.locator(".dlg-shell .danger").last().click();
    // All of it was copied, so nothing is lost and there is no second question.
    await ui.toast("Draft deleted").waitFor();
    await until("the draft is gone", async () => !(await screen.getByRole("list", { name: "Drafts" }).innerText()).includes("Pocket edition"));
  },

  async states() {
    const ui = await launch("states");
    const { page, screen, status } = ui;
    /** The status, the line at the top of Changes, and its one button; nothing else on the tab is filled. */
    async function blocked(text, headline, label) {
      await until(`the status says "${text}"`, async () => (await status.innerText()).trim() === text, 30_000);
      await ui.shot(headline.toLowerCase().replace(/\W+/g, "-"));
      const line = screen.locator(".cs-first");
      await until(`first comes "${headline}", with "${label}"`, async () => (await line.innerText().catch(() => "")).replace(/\s+/g, " ").trim() === `${headline} ${label}`);
      check((await screen.locator(".app-btn-primary").count()) === 1, "the tab's one filled button");
    }

    // No version history: a plain folder.
    const plain = join(work, "plain");
    cpSync(BOOK, plain, { recursive: true });
    await ui.open(plain);
    await status.click();
    check((await ui.tab("History").getAttribute("aria-selected")) === "true", "No version history opens History");
    for (const tab of ["History", "Changes", "Drafts"]) {
      await ui.tab(tab).click();
      await blocked("No version history", "No version history", "Turn on version history");
      check((await screen.locator("button.cs-version, .cs-row, .drafts li").count()) === 0, `${tab} has nothing else`);
    }
    await ui.button("Turn on version history").click();

    // No online copy.
    await until("turned on, there is no online copy yet", async () => (await status.innerText()).trim() === "Not online yet");
    await ui.tab("Changes").click();
    await blocked("Not online yet", "Not online yet", "Put this book online…");
    await ui.button("Put this book online…").click();
    await until("the button opens Book setup on Online", async () => (await page.locator("#project-settings-tab-online-copy").getAttribute("aria-selected").catch(() => null)) === "true");
    await ui.shot("put-online");
    await ui.closeBookSetup();
    await until("closing it comes back to Changes", async () => (await ui.tab("Changes").getAttribute("aria-selected")) === "true");

    // An online copy that needs a sign-in.
    const book = await sharedBook("states");
    await ui.open(book.dir);
    await status.click();
    await blocked("Sign in to send", "Sign in to send", "Sign in");
    await ui.button("Sign in").click();
    await until("the button opens Online at its sign-in", async () => (await page.locator("#project-settings-panel input").count()) > 0);
    await ui.shot("sign-in-form");
    check(await ui.signIn(book.url), "signed in");
    await ui.closeBookSetup();
    await sleep(1200);
    await until("the status stops asking for a sign-in, and doesn't start again", async () => (await status.innerText()).trim() !== "Sign in to send");

    // Offline, then back.
    book.write("02-beta.md", book.read("02-beta.md").replace("Beta opening paragraph.", "Written offline."));
    const port = book.server.port;
    await book.server.close();
    await ui.changes();
    await blocked("Offline — will send when you're back", "You're offline", "Try again");
    await until("what is waiting is still listed", async () => (await ui.files("Not online yet")) === "02-beta.md");
    check(await ui.send().isDisabled(), "but can't be sent");
    await book.server.open(port);
    await ui.button("Try again").click();
    await until("Try again sends it once there is a connection", async () => book.online("02-beta.md").includes("Written offline."));
    await ui.nothingWaiting();

    // The online copy takes nothing, then is not there at all.
    book.write("02-beta.md", book.read("02-beta.md").replace("Written offline.", "Written on a bad day."));
    await ui.changes();
    await until("it can be sent", () => ui.send().isEnabled());
    book.server.refusing = true;
    await ui.send().click();
    await blocked("Sending paused", "Sending paused", "Try again");
    book.server.refusing = false;
    book.server.missing = true;
    await ui.button("Try again").click();
    await blocked("Can't find the online copy", "Can't find the online copy", "Check the online link");
    await ui.button("Check the online link").click();
    await until("the button opens Online", async () => (await page.locator("#project-settings-tab-online-copy").getAttribute("aria-selected").catch(() => null)) === "true");
    await ui.shot("online-tab-not-found");
    book.server.missing = false;

    // An online copy only the author's own tools can reach.
    const own = join(work, "own-tools");
    cpSync(BOOK, own, { recursive: true });
    git(own, "Ada", "init", "-q", "-b", "main");
    git(own, "Ada", "add", "-A");
    git(own, "Ada", "commit", "-q", "-m", "First version");
    git(own, "Ada", "remote", "add", "origin", "git@git.example.com:ada/harbor-lights.git");
    await ui.closeBookSetup();
    await ui.open(own);
    await status.click();
    await blocked("Online copy managed outside Gutterpress", "Managed outside Gutterpress", "Open Online");

    // 13. A Reader has none of it.
    const reader = await launch("reader", { role: "reader" });
    await reader.open(book.dir);
    await sleep(1500);
    await reader.shot("bar");
    check((await reader.status.count()) === 0 && (await reader.draft.count()) === 0, "a Reader has no status control and no drafts panel");
    await reader.page.keyboard.press("Escape");
    check((await reader.screen.count()) === 0, "and no way to the screen");
  },

  async narrow() {
    const book = await sharedBook("narrow");
    const ui = await launch("narrow", { size: [900, 760] });
    const { page, screen, status, draft } = ui;
    check(await ui.signIn(book.url), "signed in to the online copy");
    await ui.open(book.dir);
    for (const file of ["01-alpha.md", "02-beta.md", "03-gamma.md"]) book.write(file, book.read(file).replace(/opening paragraph/, "opening page"));
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent?.replace(/\s+/g, " ").trim());
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

    // 12. Keyboard only.
    await status.focus();
    await page.keyboard.press("Enter");
    await screen.waitFor();
    check((await focused()) === "Changes", "opened from the keyboard, focus is on the tab");
    await until("the files are listed", async () => (await ui.files("Not online yet")) === "01-alpha.md,02-beta.md,03-gamma.md");
    const list = screen.getByRole("navigation", { name: "Changes" });
    check(await list.isVisible(), "the list is open to begin with");
    await ui.shot("drawer");
    await page.keyboard.press("ArrowRight");
    check((await ui.tab("History").getAttribute("aria-selected")) === "true", "arrow keys move between the tabs");
    await page.keyboard.press("ArrowLeft");
    await until("and back", async () => (await ui.files("Not online yet")).includes("02-beta.md"));
    for (let i = 0; i < 12 && !(await focused())?.startsWith("02-beta.md"); i++) await page.keyboard.press("Tab");
    check((await focused())?.startsWith("02-beta.md"), "Tab reaches the files");
    await page.keyboard.press("Enter");
    await until("choosing a file puts the list away", async () => !(await list.isVisible()));
    check((await screen.locator(".cs-filehead h2").innerText()) === "02-beta.md", "and shows that file");
    await until("compared in one column", async () => (await screen.locator('[aria-pressed="true"], [aria-selected="true"]').allInnerTexts()).some((t) => t.includes("Inline")));
    await ui.shot("file");
    await ui.button("Changes").click();
    await until("the button brings the list back", () => list.isVisible());
    for (const width of [900, 640, 400]) {
      await ui.resize([width, 760]);
      check((await overflow()) <= 0, `nothing runs off a ${width}px window`);
      await ui.shot(`at-${width}`);
    }
    const unnamed = await screen.evaluate((root) =>
      [...root.querySelectorAll("button, input, [role=tab]")].filter((b) => !(b.getAttribute("aria-label") || b.textContent.trim() || b.labels?.length)).map((b) => b.outerHTML.slice(0, 120)));
    check(unnamed.length === 0, `every control has a name ${unnamed.join()}`);
    await page.keyboard.press("Escape");
    await screen.waitFor({ state: "detached" });
    check(await status.evaluate((b) => b === document.activeElement), "Escape closes it, focus back on the status");

    // The drafts panel, from the keyboard and in a narrow window.
    await draft.focus();
    await page.keyboard.press("Enter");
    const box = await page.locator(".draft-panel").boundingBox();
    check(box.x >= 0 && box.x + box.width <= 400, "the drafts panel stays inside a 400px window");
    await ui.shot("drafts-panel");
    await page.keyboard.press("Escape");
    check((await page.locator(".draft-panel").count()) === 0 && (await draft.evaluate((b) => b === document.activeElement)), "Escape closes the panel, focus back on the draft's name");
    await draft.click();
    await page.getByRole("button", { name: "Manage drafts" }).click();
    check((await ui.tab("Drafts").getAttribute("aria-selected")) === "true", "Manage drafts opens Drafts");
    check((await overflow()) <= 0, "which fits too");
    await ui.shot("drafts");
  },
};

// ── Run ──────────────────────────────────────────────────────────────────────

const wanted = process.argv.slice(2);
let failed = false;
for (const name of wanted.length ? wanted : Object.keys(scenes)) {
  scene = name;
  try {
    await scenes[name]();
    console.log(`[${name}] PASS`);
  } catch (e) {
    failed = true;
    console.error(`[${name}] FAIL: ${e.stack ?? e}`);
    for (const { app } of running) {
      const page = app?.windows().find((w) => w.url().startsWith("app://"));
      if (shots && page) await page.screenshot({ path: join(shots, `${name}-failed.png`) }).catch(() => {});
      if (page) console.error(await page.evaluate(() => [...document.querySelectorAll(".changes-screen, .dlg-shell")].map((e) => e.innerText).join("\n---\n") || document.body.innerText.slice(0, 1500)).catch(() => ""));
    }
  }
  for (const { app, server } of running) {
    // SIGKILL: Electron does not reliably go on SIGTERM, and a leaked app slows every later drive.
    app?.process().kill("SIGKILL");
    await server?.close();
  }
  running = [];
}
await sleep(300);
rmSync(work, { recursive: true, force: true, maxRetries: 5 });
process.exit(failed ? 1 : 0);
