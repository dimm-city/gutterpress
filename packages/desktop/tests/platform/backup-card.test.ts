import { describe, expect, test } from "bun:test";
import { backupCard, type CardInput } from "../../src/lib/routes/backup-card";
import { versionTitle } from "../../src/lib/routes/version-timeline";

const NOW = Date.parse("2026-11-07T12:00:00Z");
const base: CardInput = { situation: "ready", backup: null, checking: false, github: true, now: NOW };
const card = (o: Partial<CardInput>) => backupCard({ ...base, ...o });
const synced = (extra = {}) => ({ state: "synced", lastSyncAt: new Date(NOW - 3 * 60_000).toISOString(), ...extra });

describe("backupCard", () => {
  test("plain folder and no online copy", () => {
    expect(card({ situation: "no-versions" })).toMatchObject({ title: "Version history is off", action: "turn-on-versions" });
    expect(card({ situation: "local-only" })).toMatchObject({ title: "Your book isn't online yet", action: "set-up-backup" });
  });
  test("checking, with the last known time when there is one", () => {
    expect(card({ backup: null, checking: true })).toMatchObject({ title: "Checking your online copy…", action: null });
    // Not checking and nothing heard yet: what is known, and the one action.
    expect(card({ backup: null, checking: false })).toMatchObject({ title: "Your online copy is set up", action: "back-up" });
    // A status that is not a backup (idle, local, connect) never earns "safe".
    expect(card({ backup: { state: "idle", lastSyncAt: null } }).title).toBe("Your online copy is set up");
    const c = card({ backup: { state: "unsent", lastSyncAt: new Date(NOW - 2 * 3600_000).toISOString() }, checking: true });
    expect(c.title).toBe("Checking your online copy…");
    expect(c.detail).toContain("2 hours ago");
  });
  test("safe says when it was last sent, and offers nothing to do: there is nothing to send", () => {
    const c = card({ backup: synced() });
    expect(c).toMatchObject({ title: "Your book is safe online", tone: "ok", action: null, answers: true });
    expect(c.detail).toBe("Last sent 3 minutes ago.");
  });
  test("ahead, behind, both", () => {
    expect(card({ backup: synced({ ahead: 3 }) })).toMatchObject({ title: "Your latest changes aren't online yet", detail: "", tone: "plain", action: "back-up" });
    expect(card({ backup: synced({ behind: true }) })).toMatchObject({ title: "There are new changes online", action: "get-changes" });
    expect(card({ backup: synced({ behind: true, ahead: 2 }) })).toMatchObject({ title: "There are new changes here and online", action: "update" });
  });
  test("two takes in the book's own text beat everything else", () => {
    expect(card({ passages: 2, backup: synced({ decide: 1, behind: true }) })).toMatchObject({ title: "2 passages need your decision", action: "review-decisions" });
  });
  test("files the last pass could not combine: the author chooses, and nothing has gone anywhere", () => {
    expect(card({ backup: synced({ decide: 2, behind: true }) })).toMatchObject({ title: "Choose what to keep in 2 files", detail: "Nothing is combined or sent until you do.", action: "update" });
  });
  test("offline, sign-in lost, can't find, paused", () => {
    expect(card({ backup: { state: "offline", lastSyncAt: null } })).toMatchObject({ title: "You're offline", action: "try-again" });
    expect(card({ backup: { state: "auth", lastSyncAt: null } })).toMatchObject({ title: "Your saved sign-in no longer works", action: "sign-in" });
    expect(card({ backup: { state: "not-found", lastSyncAt: null } })).toMatchObject({ title: "Can't find the online copy", action: "try-again", secondary: "sign-in" });
    expect(card({ backup: { state: "error", lastSyncAt: null, message: "Disk is full." } })).toMatchObject({ title: "Sending paused", action: "try-again" });
  });
  test("sign-in never shows a token word", () => {
    const c = card({ situation: "connect-server", github: false });
    expect(c.title).toBe("Sign in to send");
    expect(JSON.stringify(c)).not.toMatch(/token/i);
  });
});

describe("drafts and reassurance", () => {
  test("a book is only safe when the open draft is online", () => {
    const c = card({ backup: synced(), waiting: { up: 0, down: 0, choose: 0, draftOnlyHere: true } });
    expect(c).toMatchObject({ title: "This draft isn't online yet", tone: "plain", action: "back-up" });
    expect(card({ backup: synced(), waiting: { up: 0, down: 0, choose: 0 } })).toMatchObject({ title: "Your book is safe online", tone: "ok" });
  });
  test("the compared files decide the title only while the online copy answers, never on a problem card", () => {
    for (const b of [synced(), synced({ ahead: 1 }), synced({ behind: true }), synced({ behind: true, ahead: 1 }), { state: "unsent", lastSyncAt: null }, null]) {
      expect(card({ backup: b }).answers).toBe(true);
    }
    for (const b of [{ state: "offline", lastSyncAt: null }, { state: "auth", lastSyncAt: null }, { state: "error", lastSyncAt: null }, { state: "syncing", lastSyncAt: null }]) {
      expect(card({ backup: b }).answers).toBeUndefined();
    }
    expect(card({ backup: synced(), passages: 1 }).answers).toBeUndefined();
  });
  test("warning cards tell the author their work is safe", () => {
    for (const c of [
      card({ backup: { state: "auth", lastSyncAt: null } }),
      card({ backup: { state: "not-found", lastSyncAt: null } }),
      card({ backup: synced(), passages: 1 }),
      card({ backup: { state: "error", lastSyncAt: null, message: "ENOENT: /x/y/z at a.js:1:2" } }),
      card({ situation: "connect-server", github: false }),
    ]) expect(c.detail).toContain("safe on this computer");
  });
  test("a technical paused message becomes a plain sentence", () => {
    expect(card({ backup: { state: "error", lastSyncAt: null, message: "ENOENT: /x/y/z at a.js:1:2" } }).detail).toBe("Gutterpress couldn't send just now. Your work is safe on this computer.");
  });
});

describe("version row copy", () => {
  test("the author's note is the title, else the plain label", () => {
    expect(versionTitle("Sent to printer")).toBe("Sent to printer");
    expect(versionTitle("Automatic version")).toBe("Automatic version");
    expect(versionTitle("Saved a version")).toBe("Version saved by you");
  });
});

import { repairSetAsideText } from "../../src/lib/routes/backup-card";
describe("repairSetAsideText", () => {
  test("names the drafts and versions that exist only here, and points to the repair copies", () => {
    const t = repairSetAsideText({ revisions: ["Second-edition"], versions: 3 });
    expect(t).toContain('1 draft ("Second edition") and 3 versions');
    expect(t).toContain("only on this computer");
    expect(t).toContain("safety folder outside your book");
    expect(t).not.toContain("Saved copies");
  });
  test("says nothing is lost when everything is online, and stays generic without a preview", () => {
    expect(repairSetAsideText({ revisions: [], versions: 0 })).toContain("nothing would be lost");
    const g = repairSetAsideText(null);
    expect(g).toContain("Anything that exists only on this computer");
    expect(g).toContain("safety folder");
  });
  test("one version reads in the singular", () => {
    expect(repairSetAsideText({ revisions: [], versions: 1 })).toContain("1 version that is only");
  });
});

describe("what is waiting, once the files are compared", () => {
  test("the title names what is waiting and leaves the files to the list", () => {
    expect(card({ backup: synced(), waiting: { up: 7, down: 0, choose: 0 } })).toMatchObject({ title: "Your latest changes aren't online yet", detail: "", tone: "plain", action: "back-up" });
    expect(card({ backup: synced(), waiting: { up: 0, down: 1, choose: 0 } })).toMatchObject({ title: "There are new changes online", detail: "", tone: "plain", action: "get-changes" });
    expect(card({ backup: synced(), waiting: { up: 5, down: 2, choose: 0 } })).toMatchObject({ title: "There are new changes here and online", detail: "", tone: "plain", action: "update" });
  });
  test("while a file waits for a choice, that is what the title asks for", () => {
    expect(card({ backup: synced({ behind: true, ahead: 1 }), waiting: { up: 5, down: 2, choose: 1 } })).toMatchObject({ title: "Choose what to keep in 1 file", tone: "warn", action: "update" });
    // Everything is chosen: the host's count of the last pass no longer matters.
    expect(card({ backup: synced({ decide: 1 }), waiting: { up: 5, down: 2, choose: 0 } })).toMatchObject({ title: "There are new changes here and online", tone: "plain" });
  });
  test("nothing waiting keeps the state's own title", () => {
    expect(card({ backup: synced(), waiting: { up: 0, down: 0, choose: 0 } })).toMatchObject({ title: "Your book is safe online", tone: "ok", action: null });
    // Files waiting to go: Send now is offered even though the last pass said the copy was up to date.
    expect(card({ backup: synced(), waiting: { up: 7, down: 0, choose: 0 } }).action).toBe("back-up");
    expect(card({ backup: synced(), waiting: { up: 0, down: 0, choose: 0, draftOnlyHere: true } }).action).toBe("back-up");
    expect(card({ backup: null, waiting: { up: 0, down: 0, choose: 0 } }).title).toBe("Your online copy is set up");
    expect(card({ backup: synced({ ahead: 2 }), waiting: { up: 0, down: 0, choose: 0 } }).title).toBe("Your latest changes aren't online yet");
  });
  test("a problem outranks what is waiting", () => {
    expect(card({ backup: { state: "offline", lastSyncAt: null }, waiting: { up: 4, down: 1, choose: 0 } }).title).toBe("You're offline");
    expect(card({ backup: { state: "auth", lastSyncAt: null }, waiting: { up: 4, down: 1, choose: 0 } }).title).toBe("Your saved sign-in no longer works");
    expect(card({ backup: synced(), passages: 1, waiting: { up: 4, down: 1, choose: 0 } }).title).toBe("1 passage needs your decision");
    expect(card({ backup: { state: "offline", lastSyncAt: null }, waiting: { up: 0, down: 0, choose: 0, draftOnlyHere: true } }).title).toBe("You're offline");
  });
});
