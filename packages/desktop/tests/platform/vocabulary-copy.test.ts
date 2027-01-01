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
    "lib/components/ProjectConnectionsSection.svelte",
    "lib/components/ChangesScreen.svelte",
    "lib/components/FirstLine.svelte",
    "lib/components/ChangesTab.svelte",
    "lib/components/VersionsTab.svelte",
    "lib/components/VersionCompareView.svelte",
    "lib/components/DraftsTab.svelte",
    "lib/components/DraftDialogs.svelte",
    "lib/components/StatusBar.svelte",
    "lib/components/StatusPopover.svelte",
    "lib/components/DraftPicker.svelte",
    "lib/components/SettingsView.svelte",
    "lib/components/CrashRecoveryDialog.svelte",
    "lib/components/TwoVersionsPanel.svelte",
    "lib/components/TakeColumns.svelte",
    "lib/components/LogsPanel.svelte",
  ]) {
    test(`${file} draws no Git word`, () => {
      expect(gitWords(file)).toEqual([]);
    });
  }
});

describe("Get and Send", () => {
  const OLD = /Get latest|Send now|Bring them in|Get the changes|Get changes|Get latest and send/;

  test("one word each, on the Changes screen and nowhere else", () => {
    for (const file of [
      "lib/components/StatusBar.svelte",
      "lib/components/StatusPopover.svelte",
      "lib/components/ProjectConnectionsSection.svelte",
      "lib/components/ChangesTab.svelte",
      "lib/components/HelpContent.svelte",
    ]) {
      expect(markup(file), file).not.toMatch(OLD);
    }
    for (const file of ["lib/save-status.ts", "lib/routes/backup-card.ts", "lib/routes/changes-screen.ts"]) expect(read(file), file).not.toMatch(OLD);
    expect(read("lib/routes/sync-controller.svelte.ts")).not.toMatch(/label: "(Get latest|Bring them in|Send now)"/);
  });

  test("Help names them, and where they are", () => {
    const help = markup("lib/components/HelpContent.svelte");
    for (const word of ["<strong>Changes</strong>", "<strong>Earlier versions</strong>", "<strong>Drafts</strong>", "<em>Get</em>", "<em>Send</em>", "<em>Copy to the Main draft</em>"]) expect(help).toContain(word);
  });
});

describe("Changes, Earlier versions and Drafts", () => {
  test("three tabs, in order, on one screen; nothing else lists versions, drafts or changes", () => {
    const screen = read("lib/components/ChangesScreen.svelte");
    const order = ['label: "Changes"', 'label: "Earlier versions"', 'label: "Drafts"'].map((t) => screen.indexOf(t));
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    const page = read("routes/+page.svelte");
    expect(page).toContain("<ChangesScreen");
    expect(page).not.toMatch(/VersionHistoryView|RevisionsList|WaitingChanges/);
  });

  test("Earlier versions: the actions the design names, and no whole-book restore", () => {
    const view = markup("lib/components/VersionsTab.svelte");
    for (const text of ["Save a version", "Restore this file", "Restore all", "View as pages"]) expect(view).toContain(text);
    expect(read("lib/components/VersionsTab.svelte")).not.toMatch(/whole book/i);
  });

  test("Drafts: where each draft stands, and the actions the design names", () => {
    const view = markup("lib/components/DraftsTab.svelte");
    for (const text of ["You are here", "Copy to the Main draft", "Open", "New draft", "Open another draft first"]) expect(view).toContain(text);
    expect(view).not.toMatch(/Switch<|Find a draft|Version history/);
    // The last thing on the tab, after every draft.
    expect(view.lastIndexOf("New draft")).toBeGreaterThan(view.lastIndexOf("Copy to the Main draft"));
  });

  test("the drafts panel has one filled button, and no search", () => {
    const view = markup("lib/components/DraftPicker.svelte");
    expect(view.match(/app-btn-primary/g)).toHaveLength(1);
    for (const text of ["Copy to the Main draft", "New draft", "Manage drafts"]) expect(view).toContain(text);
    expect(view).not.toContain("<input");
  });
});

describe("Book setup → Online", () => {
  test("the tab is Online, id online-copy; drafts and versions are not in Book setup", () => {
    const view = read("lib/components/ProjectSettingsView.svelte");
    expect(view).toContain('{ id: "online-copy", label: "Online" }');
    expect(view).not.toMatch(/id: "(backup|drafts)"|label: "(Backup|Drafts)"/);
    expect(read("routes/+page.svelte")).toContain('"online-copy"');
  });

  test("one subject, in order: the statement, the online copy and its fixes", () => {
    const tab = markup("lib/components/ProjectConnectionsSection.svelte");
    const order = ['id="online-status-title"', ">Online copy</span>", "Send changes automatically", "Check the connection", "Sign in again</button>", "Repair…", "Start over…", "Technical details"].map((t) => tab.indexOf(t));
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    const src = read("lib/components/ProjectConnectionsSection.svelte");
    // The fixes open by themselves after sends keep failing; the author's choice wins.
    expect(src).toContain("const toolsOpen = $derived(troubleOpen ?? failingAgain);");
    // A switch that didn't finish, or files a repair kept, are pointed to from here.
    expect(tab).toContain("{#if onOpenDrafts && (drafts?.unfinishedSwitch || drafts?.repairCopies?.length)}");
  });

  test("each situation's action is worded as the design says", () => {
    // The button labels live in the script (LABELS), the fixes' in the markup.
    const tab = read("lib/components/ProjectConnectionsSection.svelte");
    for (const text of ["Turn on version history", "Put this book online…", "Open Changes", "Try again", "Sign in", "Check the online link"]) {
      expect(tab).toContain(text);
    }
  });
});

describe("Settings and Help", () => {
  test("Settings: Keep version history, and backing up is for books with an online copy", () => {
    const settings = read("lib/components/SettingsView.svelte");
    expect(settings).toContain('"Keep version history"');
    expect(settings).toContain("For books with an online copy.");
    expect(settings).toContain("Turn on Keep version history first.");
  });

  test("Help describes the combine-and-mark model, not a list of files to choose from", () => {
    const help = markup("lib/components/HelpContent.svelte");
    expect(help).not.toMatch(/lists each file|Where your work is kept|Edits saved/i);
    expect(help).toContain("marks the overlapping passage as two takes");
    expect(help).toContain("online copy");
    expect(help).toContain("Online");
  });
});
