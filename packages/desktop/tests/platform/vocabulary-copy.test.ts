/**
 * The words an Author reads on the screens #448 reshaped (docs/ux-design-contract.md,
 * Vocabulary): one idea per word, and the Git words stay out. The pure copy is
 * pinned beside its module (save-status, backup-state, version-timeline,
 * sync-controller); this pins the prose that lives in the templates.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(`../../src/${rel}`, import.meta.url), "utf8");

/** A component's markup: no script, style or comments, so what is left is what is drawn (and the expressions that draw it). */
function markup(rel: string): string {
  return read(rel)
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<style[\s\S]*?<\/style>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
}

// Never shown to an Author. Three exceptions: "(GitHub calls it a repository)" where the author acts on
// github.com, the command pasted into their own Git tool, and the Sync button's own words (the contract's
// **Sync** row): its labels and tooltips, and prose naming the button.
const BANNED = [
  /\b(commits?|branch(es)?|push(ed|ing)?|pull(ed|ing)?|merge[ds]?|remote|repositor(y|ies)|snapshots?|sync(ing|ed)?|clone[ds]?|online backups?|previous versions|reconnect(ing)?)\b/gi,
  /\bHEAD\b/g,
];
const EXCEPTIONS = [
  /GitHub calls it a repository/g,
  /<code>git remote set-url origin https:\/\/…<\/code>/g,
  // The Sync button: "Sync" / "Sync now" / "Syncing…", the tooltips, and prose naming it (<em>/<strong>Sync</strong>).
  /"Sync now"/g,
  /"Syncing…"/g,
  /"Sync"/g,
  /"Sync — new changes are online: get them, then back up yours"/g,
  /"Sync: get the latest changes from the online copy, then back up yours"/g,
  /"Sync — new changes are online"/g,
  /<(em|strong)>Sync<\/\1>/g,
];

/** The banned words a component draws. */
function gitWords(rel: string): string[] {
  const text = EXCEPTIONS.reduce((t, rx) => t.replace(rx, ""), markup(rel));
  return BANNED.flatMap((rx) => [...text.matchAll(rx)].map((m) => m[0]));
}

describe("the screens that were reshaped use the product's words", () => {
  for (const file of [
    "lib/components/HelpContent.svelte",
    "lib/components/DraftReview.svelte",
    "lib/components/ReviewFiles.svelte",
    "lib/components/ReviewOne.svelte",
    "lib/components/sheets/ChooseSheet.svelte",
    "lib/components/sheets/ProblemSheet.svelte",
    "lib/components/sheets/ProtectSheet.svelte",
    "lib/components/sheets/ByHandSheet.svelte",
    "lib/components/VersionHistoryView.svelte",
    "lib/components/StatusBar.svelte",
    "lib/components/SyncIndicator.svelte",
    "lib/components/SyncSheet.svelte",
    "lib/components/sheets/QuietSheet.svelte",
    "lib/components/sheets/DraftsSheet.svelte",
    "lib/components/SettingsView.svelte",
    "lib/components/CrashRecoveryDialog.svelte",
    "lib/components/TwoVersionsPanel.svelte",
    "lib/components/LogsPanel.svelte",
  ]) {
    test(`${file} draws no Git word`, () => {
      expect(gitWords(file)).toEqual([]);
    });
  }
});

describe("Get latest and Send now", () => {
  test("the status bar has no second button for getting or sending: the indicator opens a sheet that does it", () => {
    const bar = read("lib/components/StatusBar.svelte");
    for (const gone of ["Updating…", "line.button", '"Sync"', '"Get latest"', "New online"]) expect(bar).not.toContain(gone);
    // No notice offers it either: the indicator's count says there is something to get.
    expect(read("lib/routes/sync-controller.svelte.ts")).not.toMatch(/New changes are online|Choose what to keep/);
  });

  test("Help names the By-hand sheet's buttons, Send and get and Get only", () => {
    const help = markup("lib/components/HelpContent.svelte");
    expect(help).toContain("<em>Send and get</em>");
    expect(help).toContain("<em>Get only</em>");
    expect(help).not.toMatch(/Send now|Get latest|Setup<\/em> &gt;|save status/);
  });
});

describe("Book setup → Online", () => {
  test("Book setup has no Online or Drafts tab: the indicator's sheets hold them", () => {
    const view = read("lib/components/ProjectSettingsView.svelte");
    expect(view).not.toMatch(/id: "online-copy"|id: "drafts"|id: "backup"|ProjectConnectionsSection|RevisionsList/);
    const page = read("routes/+page.svelte");
    expect(page).not.toMatch(/"online-copy"|"backup"|ProjectConnectionsSection/);
    expect(page).toContain('let projectSettingsTab = $state<"book" | "extensions">("book");');
  });

  test("Version history is a screen of its own, opened from the Quiet sheet or any draft, never in the editor pane", () => {
    expect(markup("lib/components/sheets/QuietSheet.svelte")).toContain('onclick={onBrowseVersions}><Icon name="history" size={14} />Version history…</button>');
    const page = read("routes/+page.svelte");
    expect(page).toContain("<VersionHistoryView");
    expect(page).not.toMatch(/ProjectActivityView|showActivityView|editorView|paneViewRestore|versionPreview|lookAtVersion/);
  });

  test("Drafts: the drafts, then New draft; the open one marked, every other row says what a click does", () => {
    const sheet = markup("lib/components/sheets/DraftsSheet.svelte");
    const order = ['<ul class="drafts" aria-label="Drafts">', 'aria-current={here ? "true" : undefined}', '<span class="cue">Switch</span>', "New draft</button>"].map((t) => sheet.indexOf(t));
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  test("Drafts: the actions and the notes", () => {
    const sheet = read("lib/components/sheets/DraftsSheet.svelte");
    for (const text of [
      "Not online yet",
      "Not on this computer yet",
      "Bring into ${currentLabel}…",
      "Bring into Main draft…",
      "Version history",
      "Rename…",
      "Delete…",
      "New draft",
      "Create draft",
      "Delete on this computer only",
      "Delete everywhere",
      "It is only in the online copy.",
      "It is renamed in the online copy.",
      "Find a draft",
      "No drafts match.",
      "This also renames it in the online copy. Anyone else working on it",
      "Couldn't check the online copy, so drafts made elsewhere may be missing.",
      "Copies kept after a repair",
    ]) {
      expect(sheet).toContain(text);
    }
  });

  test("Drafts: Rename… for every draft, Delete… for all but the open one; Rename and Delete ask in the row, never in a dialog", () => {
    const source = read("lib/components/sheets/DraftsSheet.svelte");
    const menu = source.slice(source.indexOf("function menuItems"), source.indexOf("return items;"));
    const guard = menu.lastIndexOf("if (!r.current)");
    expect(menu.indexOf("Rename…")).toBeGreaterThan(-1);
    expect(menu.indexOf("Rename…")).toBeLessThan(guard);
    expect(guard).toBeLessThan(menu.indexOf("Delete…"));
    expect(markup("lib/components/sheets/DraftsSheet.svelte")).not.toMatch(/dlg-shell|dialogBehavior|<AppView/);
  });

  test("Bring in happens in one sheet: what both drafts changed first (the drafts' names as sides), then the chapters with a tick each", () => {
    const review = markup("lib/components/DraftReview.svelte");
    expect(review).toContain("<SyncSheet");
    expect(review.indexOf("<ChoosePlaces")).toBeGreaterThan(-1);
    expect(review.indexOf("<ChoosePlaces")).toBeLessThan(review.indexOf("<ReviewFiles"));
    expect(review).toContain("draftNames={{ mine: intoName, other: sideName }}");
    expect(review).toContain('{working ?? "Bring in"}');
    expect(review).not.toContain("Choose…");
    expect(review).not.toMatch(/<AppView|passage/i);
    expect(read("lib/components/DraftReview.svelte")).toContain("Bring into ${intoName}");
  });
});

describe("sync is seen only when something is wrong", () => {
  test("when all is well the indicator is a cloud with no words, and its sheet lists no files", () => {
    expect(read("lib/save-status.ts")).toContain('key: "quiet", sheet: "quiet", text: ""');
    const quiet = markup("lib/components/sheets/QuietSheet.svelte");
    expect(quiet).not.toMatch(/<ReviewFiles|<ChooseSheet/);
  });

  test("what both changed is chosen in the Choose sheet: the places, both sides, one primary", () => {
    const choose = markup("lib/components/sheets/ChooseSheet.svelte");
    const places = markup("lib/components/sheets/ChoosePlaces.svelte");
    expect(choose).toContain("<SyncSheet");
    expect(choose).toContain("<ChoosePlaces");
    expect(choose).not.toContain("<AppView");
    expect(read("lib/components/sheets/ChoosePlaces.svelte")).toContain("pickAll(");
    expect(choose.match(/app-btn-primary/g)).toHaveLength(1);
    expect(places).toContain('type="radio"');
    // A row of the chapters, never a drop-down.
    expect(places).not.toContain("<select");
    expect(choose + places).not.toMatch(/Click the one|On this computer|Online copy|Keep all mine/);
    // The side not chosen is muted, never struck through.
    expect(read("lib/components/sheets/ChoosePlaces.svelte")).not.toContain("line-through");
  });

  test("the files listed for an author who sends by hand are names and one button each", () => {
    expect(read("lib/components/ReviewFiles.svelte")).not.toMatch(/whoChanged|agoFull/);
    expect(markup("lib/components/ReviewOne.svelte")).toContain("whoChanged(");
  });
});

describe("Version history", () => {
  const view = markup("lib/components/VersionHistoryView.svelte");

  test("the screen: versions on the left, the selected one's Changes or Pages, a restore that says it is the whole book", () => {
    expect(view).toContain("/> Version history{revision");
    expect(view).toContain("Restore the whole book to this version…");
    expect(read("lib/components/VersionHistoryView.svelte")).toContain("Restored the whole book to");
    expect(view).toContain(">Changes</button>");
    expect(view).toContain(">Pages</button>");
    expect(view).toContain("Your current work is saved as a version first.");
    expect(view).toContain("Not online yet");
    expect(view).not.toContain("Go back to this version");
  });

  test("versions online and not here yet: one banner, and Get latest", () => {
    expect(view).toContain(">{getting ? \"Getting the latest…\" : \"Get latest\"}</button>");
    expect(view).toContain('aria-label="Online, not yet on this computer"');
  });

  test("the search says what it looks through", () => {
    expect(view).toContain('placeholder="Find a version or a file — e.g. ch07"');
    expect(view).toContain("Older versions match once they are listed.");
  });
});

describe("Settings and Help", () => {
  test("Settings: Keep version history, and backing up is for books with an online copy", () => {
    const settings = read("lib/components/SettingsView.svelte");
    expect(settings).toContain('"Keep version history"');
    expect(settings).toContain("For books with an online copy.");
    expect(settings).toContain("Turn on Keep version history first.");
  });

  test("Help says the author chooses, and that nothing is combined or sent before", () => {
    const help = markup("lib/components/HelpContent.svelte");
    expect(help).not.toMatch(/lists each file|Where your work is kept|Edits saved/i);
    expect(help).toContain("nothing is combined or sent until you choose");
    expect(help).not.toContain("two takes");
    expect(help).toContain("online copy");
    expect(help).toContain("the button at the bottom left of the window");
  });
});
