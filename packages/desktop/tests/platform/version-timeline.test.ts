import { describe, test, expect } from "bun:test";
import { bannedTermsIn } from "../../../cli/src/test-helpers/vocabulary";
import {
  versionKind,
  versionLabel,
  versionDescription,
  groupVersionsByDay,
  editingSessions,
  SESSION_GAP_MS,
  sessionTitle,
  timeSpan,
  fileName,
  fileNames,
  pickFile,
  rowTitle,
  nearDay,
} from "../../src/lib/routes/version-timeline";
import type { SnapshotEntry, VersionFileChange } from "../../src/lib/api";

function snap(over: Partial<SnapshotEntry> & { timestamp: number }): SnapshotEntry {
  return { id: `id-${over.timestamp}`, message: "note", ...over };
}

function change(path: string): VersionFileChange {
  return { path, kind: "changed" };
}

// Every message the app itself records into history — current spellings AND
// superseded ones (existing history keeps old spellings forever, so both are
// part of the string contract the timeline classifies).
const AUTOMATIC_MESSAGES = [
  "Automatic version", // source-provider AUTO_SNAPSHOT_MESSAGE
  "Automatic version before backing up", // sync-messages SYNC_SNAPSHOT_MESSAGE
  "Automatic version before restoring", // RESTORE_BACKUP_MESSAGE
  "Saved before switching revision", // SWITCH_BRANCH_SNAPSHOT_MESSAGE
  "Repaired the online copy", // repair REPAIR_SNAPSHOT_MESSAGE
  "Saved the edit you made while backing up", // sync-messages SYNC_LATE_EDIT_MESSAGE
  "Before deleting chapter-02.md", // fs/delete route (a prefix match)
  "Getting your changes ready to combine with the online copy's changes", // CONVERGE_PREPARE_MESSAGE
  // Superseded spellings:
  "Automatic snapshot",
  "Automatic backup of your work", // SYNC_SNAPSHOT_MESSAGE (0.10.1+)
  "Snapshot before syncing", // SYNC_SNAPSHOT_MESSAGE (pre-0.10.1 history)
  "Saved the edit you made while syncing",
  "Automatic backup before restoring an earlier version",
  "Saved before switching copy",
  "Repaired online backup",
  "Getting your changes ready to combine with the online version",
];
/** Combining the open draft with the Main draft, and what its row says. */
const DRAFT_MESSAGES: [string, string][] = [
  ["Combined the Main draft's changes into this draft", "Combined with the Main draft"], // COMBINE_MAIN_MESSAGE
  ["Copied a draft's changes into the Main draft", "Copied from a draft"], // COPY_DRAFT_MESSAGE
];
const COMBINED_MESSAGES = [
  "Combined your changes with the online copy's", // CONVERGE_MERGE_MESSAGE
  "Kept both takes of the files that can't be combined", // CONVERGE_RESTORE_MESSAGE
  // Superseded spellings:
  "Combined your changes with the online version",
  "Kept both versions of the files that can't be combined",
];
const CREATED_MESSAGES = [
  "First version", // enable-version-history route
  "Initial snapshot", // enable-version-history route (superseded)
  "Created project", // project-scaffold (new project)
  "Set up as a gutterpress book", // project-scaffold (adopted folder)
];
const ALL_MACHINE_MESSAGES = [...AUTOMATIC_MESSAGES, ...COMBINED_MESSAGES, ...DRAFT_MESSAGES.map(([m]) => m), ...CREATED_MESSAGES];

describe("versionKind / versionLabel — writer-facing classification from message", () => {
  test("every automatic machine message (old and new spellings) is automatic", () => {
    for (const m of AUTOMATIC_MESSAGES) {
      expect(versionKind(m)).toBe("automatic");
      expect(versionLabel(m)).toBe("Automatic version");
    }
  });

  test("the converge commits read as combined-with-the-online-copy", () => {
    for (const m of COMBINED_MESSAGES) {
      expect(versionKind(m)).toBe("combined");
      expect(versionLabel(m)).toBe("Combined with the online copy");
    }
  });

  test("combining drafts says which way it went", () => {
    for (const [m, label] of DRAFT_MESSAGES) {
      expect(versionKind(m)).toBe("combined");
      expect(versionLabel(m)).toBe(label);
    }
  });

  test("history-start versions read as the first version", () => {
    for (const m of CREATED_MESSAGES) {
      expect(versionKind(m)).toBe("created");
      expect(versionLabel(m)).toBe("First version");
    }
  });

  test("any other message is a manual version saved by the author", () => {
    expect(versionKind("Before rewriting the intro")).toBe("manual");
    expect(versionLabel("Before rewriting the intro")).toBe("Version saved by you");
  });

  test("only manual versions carry a description (the author's own note)", () => {
    expect(versionDescription("Before rewriting the intro")).toBe("Before rewriting the intro");
    for (const m of ALL_MACHINE_MESSAGES) {
      expect(versionDescription(m)).toBeNull();
    }
  });

  test("the save-a-version route's default note is machine copy, not an author note", () => {
    // "Save a version" with no note records "Saved a version" (before 0.11.23,
    // "Saved snapshot") — a manual save (the writer clicked it), but the
    // placeholder is never echoed.
    for (const m of ["Saved a version", "Saved snapshot"]) {
      expect(versionKind(m)).toBe("manual");
      expect(versionDescription(m)).toBeNull();
    }
  });

  test("nothing a writer sees uses a banned term", () => {
    for (const m of [...ALL_MACHINE_MESSAGES, "Saved a version", "Saved snapshot", "hand note"]) {
      const visible = `${versionLabel(m)} ${versionDescription(m) ?? ""}`;
      // "hand note" is the author's own text and may say anything; machine
      // rows must surface only the label.
      if (m !== "hand note") {
        expect(bannedTermsIn(visible)).toEqual([]);
      } else {
        expect(bannedTermsIn(versionLabel(m))).toEqual([]);
      }
    }
  });
});

describe("editingSessions — automatic saves fold into editing sessions", () => {
  const MIN = 60_000;
  const auto = (ts: number, msg = "Automatic version") => snap({ timestamp: ts, message: msg });

  test("2+ consecutive automatic versions become one session, versions kept in order", () => {
    const entries = [auto(3 * MIN, "Automatic version before backing up"), auto(2 * MIN), auto(MIN)];
    const rows = editingSessions(entries);
    expect(rows.length).toBe(1);
    if (rows[0]!.kind !== "session") throw new Error("unreachable");
    expect(rows[0]!.entries.map((e) => e.timestamp)).toEqual([3 * MIN, 2 * MIN, MIN]);
  });

  test("a lone automatic version stays a row of its own", () => {
    expect(editingSessions([auto(MIN)])).toEqual([{ kind: "version", key: `id-${MIN}`, entry: auto(MIN) }]);
  });

  test("a named version is a landmark: it ends a session and is never folded", () => {
    const entries = [
      auto(6 * MIN),
      snap({ timestamp: 5 * MIN, message: "Before rewriting the intro" }),
      snap({ timestamp: 4 * MIN, message: "Combined your changes with the online version" }),
      auto(3 * MIN),
      auto(2 * MIN),
    ];
    const rows = editingSessions(entries);
    expect(rows.map((r) => r.kind)).toEqual(["version", "version", "version", "session"]);
  });

  test("a pause of an hour or more starts a new session", () => {
    const entries = [auto(200 * MIN), auto(197 * MIN), auto(197 * MIN - SESSION_GAP_MS), auto(190 * MIN - SESSION_GAP_MS)];
    const rows = editingSessions(entries);
    expect(rows.map((r) => (r.kind === "session" ? r.entries.length : 1))).toEqual([2, 2]);
  });

  test("a session is keyed by its OLDEST version, so the key (and whether it is open) survives newer saves", () => {
    const [before] = editingSessions([auto(2 * MIN), auto(MIN)]);
    const [after] = editingSessions([auto(3 * MIN), auto(2 * MIN), auto(MIN)]);
    expect(before!.key).toBe(after!.key);
    expect(before!.key).toContain(`id-${MIN}`);
  });

  test("empty input yields no rows", () => {
    expect(editingSessions([])).toEqual([]);
  });
});

describe("a session's row copy", () => {
  test('"Editing · N automatic versions", in plain words', () => {
    expect(sessionTitle(14)).toBe("Editing · 14 automatic versions");
    expect(bannedTermsIn(sessionTitle(3))).toEqual([]);
  });

  test("the span runs oldest to newest, its AM/PM said once when both ends share it", () => {
    const at = (h: number, m: number) => new Date(2026, 10, 12, h, m).getTime();
    const span = timeSpan([snap({ timestamp: at(16, 52) }), snap({ timestamp: at(16, 49) })]);
    const end = new Date(at(16, 52)).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    expect(span.endsWith(`–${end}`)).toBe(true);
    expect(span.startsWith("4:49") || span.startsWith("16:49")).toBe(true);
    expect(span.split(/AM|PM/).length).toBeLessThanOrEqual(2);
  });

  test("a same-minute session shows the time once", () => {
    const t = new Date(2026, 10, 12, 9, 5).getTime();
    expect(timeSpan([snap({ timestamp: t + 500 }), snap({ timestamp: t })])).not.toContain("–");
  });

  test("the files it touched, each named once, without folders", () => {
    expect(fileNames([change("text/ch05.md"), change("themes/book.css"), change("text/ch05.md")])).toBe("ch05.md, book.css");
    expect(fileNames([])).toBe("");
    expect(fileName("themes/book.css")).toBe("book.css");
  });
});

describe("rowTitle — a version's row says what it is by its note, or by its files", () => {
  const files = [change("ch03.md"), change("text/ch04.md")];

  test("the author's own note wins", () => {
    expect(rowTitle("Sent to printer", files)).toBe("Sent to printer");
  });

  test("without one, the files it changed, for automatic versions and ones saved without a note", () => {
    expect(rowTitle("Automatic version", files)).toBe("ch03.md, ch04.md");
    expect(rowTitle("Saved a version", files)).toBe("ch03.md, ch04.md");
  });

  test("a first version, and work brought together, say so", () => {
    expect(rowTitle("First version", files)).toBe("First version");
    expect(rowTitle("Combined your changes with the online copy's", files)).toBe("Combined with the online copy");
    expect(rowTitle("Copied a draft's changes into the Main draft", files)).toBe("Copied from a draft");
  });

  test("until its files have loaded, and when it changed none, what kind it is", () => {
    expect(rowTitle("Automatic version", undefined)).toBe("Automatic version");
    expect(rowTitle("Saved a version", [])).toBe("Version saved by you");
  });
});

test("a version that brought in a folder of pictures names the first few, not thousands", () => {
  const many = Array.from({ length: 5000 }, (_, i) => change(`images/p${i}.jpg`));
  expect(rowTitle("Automatic version", many)).toBe(`${Array.from({ length: 12 }, (_, i) => `p${i}.jpg`).join(", ")} and 4988 more`);
});

describe("pickFile — the file a version opens to", () => {
  const files = [change("images/plate.png"), change("ch05.md"), change("ch19.md")];

  test("the file the author had open, when this version changed it too", () => {
    expect(pickFile(files, "ch19.md")?.path).toBe("ch19.md");
  });

  test("else its first chapter or style sheet, else its first file, else nothing", () => {
    expect(pickFile(files, "ch01.md")?.path).toBe("ch05.md");
    expect(pickFile(files, null)?.path).toBe("ch05.md");
    expect(pickFile([change("a.png")], null)?.path).toBe("a.png");
    expect(pickFile([], "ch05.md")).toBeNull();
  });
});

describe("groupVersionsByDay — chronological day buckets", () => {
  const DAY = 86_400_000;
  const now = 1_700_000_000_000; // fixed "now" so Today/Yesterday are deterministic

  test("consecutive same-day entries share one bucket, order preserved", () => {
    const entries = [
      snap({ timestamp: now - 1000 }),
      snap({ timestamp: now - 2000 }),
      snap({ timestamp: now - DAY - 1000 }),
    ];
    const days = groupVersionsByDay(entries, now);
    expect(days.length).toBe(2);
    expect(days[0].label).toBe("Today");
    expect(days[0].entries.map((e) => e.timestamp)).toEqual([now - 1000, now - 2000]);
    expect(days[1].label).toBe("Yesterday");
    expect(days[1].entries.length).toBe(1);
  });

  test("day keys are stable and unique per calendar day", () => {
    const days = groupVersionsByDay([snap({ timestamp: now }), snap({ timestamp: now - 2 * DAY })], now);
    expect(days.length).toBe(2);
    expect(new Set(days.map((d) => d.key)).size).toBe(2);
  });

  test("older days get a written date label, not Today/Yesterday", () => {
    const days = groupVersionsByDay([snap({ timestamp: now - 5 * DAY })], now);
    expect(days[0].label).not.toBe("Today");
    expect(days[0].label).not.toBe("Yesterday");
    expect(days[0].label.length).toBeGreaterThan(0);
  });

  test("empty input yields no day buckets", () => {
    expect(groupVersionsByDay([], now)).toEqual([]);
  });
});

describe("nearDay", () => {
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();
  test("Today and Yesterday go by the calendar day, not by how many hours ago", () => {
    const now = at(20, 1);
    expect(nearDay(at(20, 0), now)).toBe("Today");
    expect(nearDay(at(19, 23), now)).toBe("Yesterday");
    expect(nearDay(at(19, 0), now)).toBe("Yesterday");
    expect(nearDay(at(18, 23), now)).toBeNull();
  });
});
