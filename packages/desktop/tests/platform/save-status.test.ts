/**
 * The state -> words mapping behind the status bar's one indicator. Pure, so every
 * situation is asserted here: the text, the shape that carries the tone, and
 * the vocabulary (docs/ux-design-contract.md).
 */
import { describe, expect, test } from "bun:test";
import { bannedTermsIn } from "../../../cli/src/test-helpers/vocabulary";
import { NOTHING_NEW_NOTICE, indicator, saveFailureReason, statusLine, type BackupSyncState, type IndicatorInput, type StatusBackup, type StatusLineInput } from "../../src/lib/save-status";

const NOW = Date.parse("2026-09-30T12:00:00Z");
const MIN = 60_000;
const DAY = 86_400_000;
const ago = (ms: number) => new Date(NOW - ms).toISOString();

type Over = Partial<Omit<StatusLineInput, "backup">> & {
  sync?: BackupSyncState;
  message?: string;
  extra?: Partial<StatusBackup>;
};

function input(over: Over = {}): StatusLineInput {
  const { sync, message, extra, ...rest } = over;
  return {
    savePhase: "clean",
    autoSave: true,
    forceSaving: false,
    versionsProblem: null,
    backup: sync ? { state: sync, ...(message ? { message } : {}), ...extra } : null,
    hasRemote: false,
    backingUp: false,
    classified: true,
    now: NOW,
    ...rest,
  };
}

const text = (over?: Over) => statusLine(input(over)).text;
const key = (over?: Over) => statusLine(input(over)).key;

describe("statusLine: saving", () => {
  test("one message replaces the redundant local/online pair; save context stays available", () => {
    for (const sync of ["synced", "unsent", "offline", "auth", "error", "syncing"] as const) {
      const line = statusLine(input({ hasRemote: true, sync }));
      expect(line.text).not.toContain("Saved here");
      expect(line.text).not.toContain(" · ");
    }
    const unsaved = statusLine(input({ savePhase: "dirty", autoSave: false, saveKey: "Cmd+S" }));
    expect(unsaved.text).toBe("Unsaved changes");
    expect(unsaved.title).toContain("Cmd+S");
  });
  test("typing is 'Saving…', in flight, and a click does nothing", () => {
    for (const savePhase of ["dirty", "saving"] as const) {
      expect(statusLine(input({ savePhase }))).toMatchObject({ text: "Saving…", icon: "refresh-cw", tone: "pending" });
    }
    expect(text({ forceSaving: true })).toBe("Saving…");
  });

  test("with autosave off, unsaved work is 'Unsaved changes'", () => {
    expect(statusLine(input({ savePhase: "dirty", autoSave: false }))).toMatchObject({
      text: "Unsaved changes",
      icon: "pen-line",
      tone: "warn",
    });
    expect(text({ savePhase: "dirty", autoSave: false, forceSaving: true })).toBe("Saving…");
    expect(text({ savePhase: "dirty", autoSave: false, saveKey: "Cmd+S" })).toBe("Unsaved changes");
  });

  test("a failed save outranks everything", () => {
    const l = statusLine(input({ savePhase: "error", saveError: "The disk is full.", sync: "synced", decide: 2 }));
    expect(l).toMatchObject({ key: "save-failed", text: "Couldn't save", icon: "circle-x", tone: "error" });
  });
});

describe("statusLine: where it stands with the online copy", () => {
  const online = { hasRemote: true };

  test("an online copy with no answer yet says it is checking, never a bare 'Saved'", () => {
    expect(statusLine(input(online))).toMatchObject({ key: "checking", text: "Checking online…", tone: "pending" });
    expect(text({ ...online, sync: "idle" })).toBe("Checking online…");
  });

  test("once the renderer's own check has answered, it stops saying it is checking", () => {
    expect(statusLine(input({ ...online, checked: true }))).toMatchObject({ key: "nothing-new", text: "Nothing new online" });
  });

  test("online carries a relative time that follows the clock", () => {
    const at = ago(3 * MIN);
    expect(text({ ...online, sync: "synced", extra: { lastSyncAt: at } })).toBe("Sent 3 minutes ago");
    expect(statusLine(input({ ...online, sync: "synced", extra: { lastSyncAt: at }, now: NOW + 60 * MIN })).text).toBe("Sent 1 hour ago");
    expect(statusLine(input({ ...online, sync: "synced", extra: { lastSyncAt: ago(2 * 60 * MIN) } })).text).toBe("Sent 2 hours ago");
    expect(text({ ...online, sync: "synced", extra: { lastSyncAt: ago(0) } })).toBe("Sent just now");
    expect(text({ ...online, sync: "synced" })).toBe("Sent");
  });

  test("a local-only answer is marked as still being confirmed in the tooltip", () => {
    const l = statusLine(input({ ...online, sync: "synced", extra: { lastSyncAt: ago(2 * MIN), local: true } }));
    expect(l.text).toBe("Sent 2 minutes ago");
    expect(l.title).toContain("Checking online in the background");
  });

  test("sending, from the host or a manual pass", () => {
    expect(statusLine(input({ ...online, sync: "syncing" }))).toMatchObject({ key: "backing-up", text: "Sending…", tone: "pending" });
    expect(text({ ...online, backingUp: true, sync: "synced" })).toBe("Sending…");
    expect(text({ ...online, gettingLatest: true })).toBe("Getting the latest…");
  });

  test("Sending, from the host or the author, is only the status", () => {
    for (const state of [{ sync: "syncing" as const }, { backingUp: true, sync: "synced" as const }]) {
      expect(statusLine(input({ ...online, ...state }))).toMatchObject({ text: "Sending…" });
    }
  });

  test("sending outranks the ahead/behind it is about to fix", () => {
    expect(key({ ...online, backingUp: true, sync: "synced", updatesAvailable: true, extra: { ahead: 2 } })).toBe("backing-up");
  });

  test("ahead: a count when the host gave one", () => {
    const l = statusLine(input({ ...online, sync: "unsent", extra: { ahead: 3 } }));
    expect(l).toMatchObject({ key: "ahead", text: "3 versions not online yet", icon: "cloud-upload", tone: "warn" });
    expect(text({ ...online, sync: "synced", extra: { ahead: 1 } })).toBe("1 version not online yet");
    expect(text({ ...online, sync: "unsent" })).toBe("Not online yet");
  });

  test("behind: from the check or the host", () => {
    for (const over of [{ updatesAvailable: true, sync: "synced" as const }, { sync: "synced" as const, extra: { behind: true } }]) {
      const l = statusLine(input({ ...online, ...over }));
      expect(l).toMatchObject({ key: "behind", text: "New changes online", icon: "cloud-download", tone: "plain" });
    }
  });

  test("behind and ahead is one state", () => {
    const l = statusLine(input({ ...online, updatesAvailable: true, sync: "unsent", extra: { ahead: 2 } }));
    expect(l).toMatchObject({ key: "behind-ahead", text: "Changes here and online" });
  });

  test("offline", () => {
    expect(statusLine(input({ ...online, sync: "offline" }))).toMatchObject({
      key: "offline",
      text: "Offline — will send when you're back",
      icon: "cloud-off",
    });
  });

  test("a missing or rejected sign-in asks for one", () => {
    for (const sync of ["auth", "connect"] as const) {
      expect(statusLine(input({ ...online, sync }))).toMatchObject({
        key: "sign-in",
        text: "Sign in to send",
        icon: "key-round",
        tone: "warn",
      });
    }
    // No status yet, but the diagnosis already knows a sign-in is missing.
    expect(key({ ...online, remoteNeeds: "sign-in" })).toBe("sign-in");
  });

  test("an online copy that can't be found is its own state", () => {
    expect(statusLine(input({ ...online, sync: "not-found" }))).toMatchObject({ key: "not-found", text: "Can't find the online copy" });
  });

  test("the host's 'can't find this online copy' error reads as not found", () => {
    const message = "Gutterpress can't find this online copy. It may have been renamed or deleted, or your account may not have access to it. Check the address, or sign in again.";
    expect(key({ ...online, sync: "error", message })).toBe("not-found");
  });

  test("a paused backup shows the host's own explanation as the tooltip", () => {
    const l = statusLine(input({ ...online, sync: "error", message: "The online copy is full." }));
    expect(l).toMatchObject({ key: "paused", text: "Sending paused", title: "The online copy is full." });
  });

  test("an online copy Gutterpress can't send over is said plainly", () => {
    // Claims nothing about what is or isn't online.
    expect(text({ ...online, sync: "local" })).toBe("Online copy managed outside Gutterpress");
    expect(text({ ...online, remoteNeeds: "own-tools" })).toBe("Online copy managed outside Gutterpress");
  });
});

describe("statusLine: no online copy", () => {
  test("versions but no online copy", () => {
    expect(text({ sync: "local" })).toBe("Not online yet");
    expect(statusLine(input())).toMatchObject({ key: "no-online", icon: "laptop" });
  });

  test("a plain folder has no version history", () => {
    const l = statusLine(input({ noHistory: true }));
    expect(l).toMatchObject({ key: "no-history", text: "No version history", icon: "history" });
  });

  test("before the book is classified, nothing is claimed beyond 'Saved'", () => {
    expect(statusLine(input({ classified: false }))).toMatchObject({ key: "unknown", text: "Saved" });
  });
});

describe("statusLine: two takes", () => {
  test("outranks a quiet or noisy online copy, and counts passages", () => {
    const l = statusLine(input({ hasRemote: true, sync: "synced", decide: 2 }));
    expect(l).toMatchObject({ key: "decide", text: "2 passages to decide", icon: "triangle-alert", tone: "warn" });
    expect(text({ hasRemote: true, sync: "offline", decide: 1 })).toBe("1 passage to decide");
  });

  test("files a pass could not combine are to choose", () => {
    expect(statusLine(input({ hasRemote: true, sync: "unsent", extra: { decide: 3 } }))).toMatchObject({ key: "choose", text: "Choose what to keep", tone: "warn" });
    expect(text({ hasRemote: true, sync: "unsent", extra: { decide: 1 } })).toBe("Choose what to keep");
  });

  test("a failed save and unsaved changes still come first", () => {
    expect(key({ decide: 2, savePhase: "error" })).toBe("save-failed");
    expect(key({ decide: 2, savePhase: "dirty", autoSave: false })).toBe("unsaved");
  });
});

describe("statusLine: versions that need attention", () => {
  const problem = { message: "Close any other program using the folder." };

  test("outranks the quiet online states, with the host's explanation as the tooltip", () => {
    for (const sync of [undefined, "local", "synced", "unsent"] as const) {
      expect(statusLine(input({ versionsProblem: problem, sync }))).toMatchObject({
        key: "versions-failing",
        text: "Versions need attention",
        title: problem.message,
        icon: "triangle-alert",
        tone: "warn",
      });
    }
  });

  test("(per the precedence) outranks two takes", () => {
    expect(key({ versionsProblem: problem, decide: 1 })).toBe("versions-failing");
  });

  test("never hides a sign-in, a pause or a backup in flight", () => {
    const online = { hasRemote: true, versionsProblem: problem };
    expect(text({ ...online, sync: "auth" })).toBe("Sign in to send");
    expect(text({ ...online, sync: "error" })).toBe("Sending paused");
    expect(text({ ...online, sync: "syncing" })).toBe("Sending…");
  });

  test("does not hide a save in flight either", () => {
    expect(text({ versionsProblem: problem, savePhase: "saving" })).toBe("Saving…");
  });
});

describe("statusLine: precedence", () => {
  test("save failed > unsaved > saving > versions > decide > online trouble > behind/ahead > sending", () => {
    const everything: Over = { hasRemote: true, sync: "offline", updatesAvailable: true, decide: 1, versionsProblem: { message: null }, savePhase: "error", autoSave: false };
    expect(key(everything)).toBe("save-failed");
    expect(key({ ...everything, savePhase: "dirty" })).toBe("unsaved");
    expect(key({ ...everything, savePhase: "dirty", autoSave: true })).toBe("saving");
    expect(key({ ...everything, savePhase: "clean", sync: "synced" })).toBe("versions-failing");
    expect(key({ ...everything, savePhase: "clean", versionsProblem: null })).toBe("decide");
    expect(key({ ...everything, savePhase: "clean", versionsProblem: null, decide: 0 })).toBe("offline");
    expect(key({ ...everything, savePhase: "clean", versionsProblem: null, decide: 0, sync: "synced" })).toBe("behind");
  });
});

describe("statusLine: tooltips and tone shapes", () => {
  test("no state acts by itself: every state only describes itself", () => {
    const base = { hasRemote: true } as const;
    const states = [
      statusLine(input({ ...base, sync: "synced", extra: { lastSyncAt: ago(MIN) } })),
      statusLine(input({ ...base, checked: true })),
      statusLine(input({ ...base, sync: "unsent" })),
      statusLine(input({ ...base, sync: "behind" })),
      statusLine(input({ savePhase: "dirty", autoSave: false })),
      statusLine(input({ savePhase: "saving" })),
      statusLine(input({})),
    ];
    for (const l of states) {
      expect(l, l.key).not.toHaveProperty("click");
      expect(l, l.key).not.toHaveProperty("clickAction");
      expect(l.title, l.key).not.toMatch(/Click to (send|get|update|save)/);
    }
  });

  test("can't find: the host's reason wins over its message", () => {
    const l = statusLine(input({ hasRemote: true, sync: "error", extra: { reason: "not-found", host: "github" }, message: "something else" }));
    expect(l).toMatchObject({ key: "not-found" });
    expect(l.title).toContain("may no longer have access");
    // An error with a different reason, even with matching words, stays a pause.
    expect(key({ hasRemote: true, sync: "error", extra: { reason: "full" }, message: "Gutterpress can't find this online copy." })).toBe("paused");
  });

  test("a tooltip never says 'click for details'; it says what the state means", () => {
    const states: Over[] = [
      {},
      { noHistory: true },
      { hasRemote: true },
      { hasRemote: true, sync: "synced" },
      { hasRemote: true, sync: "unsent" },
      { hasRemote: true, sync: "offline" },
      { hasRemote: true, sync: "auth" },
      { hasRemote: true, sync: "not-found" },
      { hasRemote: true, sync: "error" },
      { hasRemote: true, updatesAvailable: true },
      { savePhase: "dirty", autoSave: false },
      { savePhase: "error" },
      { decide: 2 },
      { versionsProblem: { message: null } },
    ];
    for (const over of states) {
      const l = statusLine(input(over));
      expect(l.title).not.toContain("click for details");
      expect(l.title.length).toBeGreaterThan(20);
    }
  });

});

describe("vocabulary", () => {
  test("every state reads in the product's own words", () => {
    const states: BackupSyncState[] = ["idle", "syncing", "synced", "unsent", "offline", "auth", "error", "local", "connect", "not-found"];
    const lines = states.flatMap((sync) => [true, false].map((hasRemote) => statusLine(input({ sync, hasRemote }))));
    lines.push(
      statusLine(input({ versionsProblem: { message: null } })),
      statusLine(input({ savePhase: "error" })),
      statusLine(input({ savePhase: "dirty", autoSave: false })),
      statusLine(input({ noHistory: true })),
      statusLine(input({ decide: 2 })),
      statusLine(input({ hasRemote: true, updatesAvailable: true, sync: "unsent" })),
      statusLine(input({ hasRemote: true, remoteNeeds: "own-tools" })),
    );
    for (const l of lines) {
      for (const s of [l.text, l.title]) {
        expect(s.length).toBeGreaterThanOrEqual(0);
        expect(bannedTermsIn(s)).toEqual([]);
      }
    }
  });
});

describe("NOTHING_NEW_NOTICE", () => {
  test("never uses a banned term", () => {
    expect(bannedTermsIn(NOTHING_NEW_NOTICE)).toEqual([]);
  });
});

describe("saveFailureReason", () => {
  test("keeps the cause, drops the code and the path", () => {
    const raw = `Save failed: {"status":500,"message":"EACCES: permission denied, open '/home/a/book/ch1.md'"}`;
    const why = saveFailureReason(raw);
    expect(why).toContain("read-only");
    expect(why).not.toContain("EACCES");
    expect(why).not.toContain("/home");
    expect(saveFailureReason("ENOSPC: no space left on device")).toContain("disk is full");
    expect(saveFailureReason("EBUSY")).toContain("Another program");
    expect(saveFailureReason("???")).toContain("couldn't write the file");
  });

  test("always says the work is still in the editor, and uses no banned word", () => {
    for (const raw of ["EACCES", "ENOSPC", "EBUSY", "weird"]) {
      const why = saveFailureReason(raw);
      expect(why).toContain("still in the editor");
      expect(bannedTermsIn(why)).toEqual([]);
    }
  });
});

describe("an unfinished revision switch (#516)", () => {
  test("says saving is paused, in amber", () => {
    const l = statusLine(input({ switchPaused: true, hasRemote: true, sync: "synced" }));
    expect(l.key).toBe("switch-paused");
    expect(l.text).toBe("Saving is paused");
    expect(l.tone).toBe("warn");
    expect(bannedTermsIn(l.text + l.title)).toEqual([]);
  });

  test("outranks the backup states and the other warnings, but not a failed save", () => {
    const paused = { switchPaused: true, hasRemote: true, versionsProblem: { message: null }, decide: 2, problemsLoaded: true } as const;
    for (const sync of ["offline", "auth", "error", "unsent", "synced"] as const) {
      expect(statusLine(input({ ...paused, sync })).key).toBe("switch-paused");
    }
    expect(statusLine(input({ ...paused, savePhase: "error", sync: "synced" })).key).toBe("save-failed");
  });

  test("is gone once the switch is settled", () => {
    expect(statusLine(input({ switchPaused: false, hasRemote: true, sync: "synced" })).key).toBe("backed-up");
  });
});

describe("indicator: the status bar's one control", () => {
  const ind = (over: Over & Partial<Omit<IndicatorInput, keyof StatusLineInput>> = {}) => {
    const { autoSync = true, places, left, up, down, draft, lastSentAt, incoming, unsentDrafts, ...rest } = over;
    return indicator({ ...input({ hasRemote: true, checked: true, ...rest }), autoSync, places, left, up, down, draft, lastSentAt, incoming, unsentDrafts });
  };

  test("quiet is only the cloud, and the plain cloud means exactly everything is sent", () => {
    const q = ind({ sync: "synced", incoming: "Grace Ito changed Low Water at 10:42." });
    expect([q.key, q.sheet, q.text, q.icon, q.tone]).toEqual(["quiet", "quiet", "", "cloud", "quiet"]);
    expect(q.title).toBe("Everything is sent. Grace Ito changed Low Water at 10:42.");
    expect(q.headline).toBe("Everything is sent");
    // Sending automatically, work still on its way: no words, but not the plain cloud either.
    const soon = ind({ sync: "unsent", extra: { ahead: 2 } });
    expect([soon.key, soon.text, soon.icon]).toEqual(["quiet", "", "cloud-upload"]);
    expect(soon.title).not.toContain("Everything is sent");
    // Offline with nothing waiting is quiet too.
    expect(ind({ sync: "offline" }).key).toBe("quiet");
  });

  test("something to choose comes first, counted in places", () => {
    const c = ind({ sync: "unsent", extra: { decide: 2 }, places: 3 });
    expect([c.key, c.sheet, c.text, c.tone]).toEqual(["choose", "choose", "3 to choose", "warn"]);
    // Before the files are compared, the host's file count stands in.
    expect(ind({ sync: "unsent", extra: { decide: 2 } }).text).toBe("2 to choose");
    expect(ind({ sync: "auth", extra: { decide: 1 }, places: 1 }).key).toBe("choose");
    // The tooltip names who else changed the words, once the files were compared.
    expect(ind({ sync: "unsent", extra: { decide: 1 } }).title).toContain("You and someone online changed the same words.");
    expect(ind({ sync: "unsent", extra: { decide: 1 }, chooseWith: "Grace" }).title).toContain("You and Grace changed the same words.");
    // The merge icon, not a warning: nothing is broken.
    expect(ind({ sync: "unsent", places: 3 }).icon).toBe("git-merge");
  });

  test("the pill counts what is still to answer, as the Choose sheet's footer does; all answered, it waits to be applied", () => {
    expect(ind({ sync: "unsent", extra: { decide: 4 }, places: 40, left: 16 }).text).toBe("16 to choose");
    const ready = ind({ sync: "unsent", extra: { decide: 4 }, places: 40, left: 0 });
    expect([ready.key, ready.sheet, ready.text]).toEqual(["choose", "choose", "Ready to apply"]);
  });

  test("another draft that never went online is not 'everything is sent'", () => {
    const q = ind({ sync: "synced", unsentDrafts: ["Second edition"] });
    expect([q.key, q.text]).toEqual(["quiet", ""]);
    expect(q.title).toBe("This draft is sent. Second edition is only on this computer.");
    expect(q.headline).toBe("This draft is sent");
  });

  test("broken: the error pill, worded by cause, and by the risk once work has waited a day", () => {
    expect(ind({ sync: "auth" })).toMatchObject({ key: "problem", sheet: "problem", cause: "sign-in", text: "Sign in again", tone: "error" });
    expect(ind({ sync: "error", message: "The online copy is full." })).toMatchObject({ cause: "failing", text: "Can't send" });
    expect(ind({ sync: "not-found" })).toMatchObject({ cause: "not-found", text: "Can't send" });
    expect(ind({ sync: "auth", extra: { ahead: 3 }, lastSentAt: NOW - 4 * DAY - MIN }).text).toBe("Not sent for 4 days");
    expect(ind({ sync: "auth", extra: { ahead: 3 }, lastSentAt: NOW - 3 * 3600_000 }).text).toBe("Sign in again");
    expect(ind({ switchPaused: true, sync: "synced" })).toMatchObject({ cause: "switch-paused", text: "Saving is paused" });
    expect(ind({ savePhase: "error", sync: "synced" })).toMatchObject({ cause: "save-failed", text: "Couldn't save" });
    // Offline with work waiting: the neutral pill, in the existing words.
    expect(ind({ sync: "offline", extra: { ahead: 1 } })).toMatchObject({ cause: "offline", tone: "neutral", text: "Offline — will send when you're back" });
  });

  test("only on this computer opens Protect", () => {
    expect(ind({ hasRemote: false })).toMatchObject({ key: "only-here", sheet: "protect", text: "Only on this computer", tone: "quiet-warn" });
    expect(ind({ hasRemote: false, noHistory: true }).sheet).toBe("protect");
  });

  test("sending by hand with something waiting: what is not sent, else what is to get", () => {
    expect(ind({ autoSync: false, sync: "unsent", extra: { ahead: 1 }, up: 3, down: 2 })).toMatchObject({ key: "by-hand", sheet: "by-hand", text: "3 not sent", tone: "neutral" });
    expect(ind({ autoSync: false, sync: "synced", updatesAvailable: true, down: 2 }).text).toBe("2 to get");
    expect(ind({ autoSync: false, sync: "synced" }).key).toBe("quiet");
  });

  test("another draft shows its name; the Main draft shows nothing", () => {
    expect(ind({ sync: "synced", draft: "Alternate ending" })).toMatchObject({ key: "draft", sheet: "drafts", text: "Alternate ending", icon: "files" });
    expect(ind({ sync: "synced", draft: null }).key).toBe("quiet");
  });

  test("no Git words in any state", () => {
    const all = [ind({ sync: "synced" }), ind({ sync: "auth" }), ind({ hasRemote: false }), ind({ autoSync: false, sync: "unsent", up: 1 }), ind({ sync: "unsent", places: 2 })];
    for (const i of all) expect(bannedTermsIn(`${i.text} ${i.title} ${i.headline}`)).toEqual([]);
  });
});
