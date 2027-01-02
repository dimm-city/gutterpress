import { describe, expect, test } from "bun:test";
import { backupCard, repairSetAsideText, type CardInput } from "../../src/lib/routes/backup-card";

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
    expect(card({ backup: null, checking: false })).toMatchObject({ title: "Your online copy is set up", action: "open-changes" });
    // A status that is not a backup (idle, local, connect) never earns "safe".
    expect(card({ backup: { state: "idle", lastSyncAt: null } }).title).toBe("Your online copy is set up");
    const c = card({ backup: { state: "unsent", lastSyncAt: new Date(NOW - 2 * 3600_000).toISOString() }, checking: true });
    expect(c.title).toBe("Checking your online copy…");
    expect(c.detail).toContain("2 hours ago");
  });
  test("safe says when it was last sent, and offers nothing to do: there is nothing to send", () => {
    const c = card({ backup: synced() });
    expect(c).toMatchObject({ title: "Your book is safe online", tone: "ok", action: null });
    expect(c.detail).toBe("Last sent 3 minutes ago.");
  });
  test("ahead, behind, both: said here, acted on in Changes", () => {
    expect(card({ backup: synced({ ahead: 3 }) })).toMatchObject({ title: "Your latest changes aren't online yet", detail: "", tone: "plain", action: "open-changes" });
    expect(card({ backup: { state: "unsent", lastSyncAt: null } })).toMatchObject({ title: "Your latest changes aren't online yet", action: "open-changes" });
    expect(card({ backup: synced({ behind: true }) })).toMatchObject({ title: "There are new changes online", action: "open-changes" });
    expect(card({ backup: synced({ behind: true, ahead: 2 }) })).toMatchObject({ title: "There are new changes here and online", action: "open-changes" });
  });
  test("decide beats everything else", () => {
    expect(card({ backup: synced({ decide: 2, behind: true }) })).toMatchObject({ title: "2 passages need your decision", action: "open-changes" });
  });
  test("offline, sign-in lost, can't find, paused", () => {
    expect(card({ backup: { state: "offline", lastSyncAt: null } })).toMatchObject({ title: "You're offline", action: "try-again" });
    expect(card({ backup: { state: "auth", lastSyncAt: null } })).toMatchObject({ title: "Your saved sign-in no longer works", action: "sign-in" });
    expect(card({ backup: { state: "not-found", lastSyncAt: null } })).toMatchObject({ title: "Can't find the online copy", action: "check-address", secondary: "sign-in" });
    expect(card({ backup: { state: "error", lastSyncAt: null, message: "Disk is full." } })).toMatchObject({ title: "Sending paused", action: "try-again" });
  });
  test("sign-in never shows a token word", () => {
    const c = card({ situation: "connect-server", github: false });
    expect(c.title).toBe("Sign in to send");
    expect(JSON.stringify(c)).not.toMatch(/token/i);
  });
});

describe("reassurance", () => {
  test("warning cards tell the author their work is safe", () => {
    for (const c of [
      card({ backup: { state: "auth", lastSyncAt: null } }),
      card({ backup: { state: "not-found", lastSyncAt: null } }),
      card({ backup: synced({ decide: 1 }) }),
      card({ backup: { state: "error", lastSyncAt: null, message: "ENOENT: /x/y/z at a.js:1:2" } }),
      card({ situation: "connect-server", github: false }),
    ]) expect(c.detail).toContain("safe on this computer");
  });
  test("a technical paused message becomes a plain sentence", () => {
    expect(card({ backup: { state: "error", lastSyncAt: null, message: "ENOENT: /x/y/z at a.js:1:2" } }).detail).toBe("Gutterpress couldn't send just now. Your work is safe on this computer.");
  });
});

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
