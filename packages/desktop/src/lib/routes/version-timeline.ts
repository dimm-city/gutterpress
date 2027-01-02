import type { SnapshotEntry, VersionFileChange } from "#lib/api.ts";

/**
 * Writer-facing view helpers for the list of earlier versions (VersionsTab). `SnapshotEntry` has no `kind` field, so the stored
 * `message` string is the ONLY discriminator the renderer has. The machine
 * messages below are produced by the CLI lib and the vcs routes; they are
 * matched as LITERAL strings — never imported — both because the SPA never
 * value-imports the lib (§8) and because superseded spellings live
 * in existing project history forever, so every spelling ever shipped stays
 * listed. Anything unrecognized is a version the author saved by hand. Pure,
 * no runes — mirrors outline.ts / toc-tree.ts and is unit-tested directly.
 */
export type VersionKind = "automatic" | "combined" | "created" | "manual";

/** Automatic machine messages (folded into editing sessions). */
const AUTOMATIC_MESSAGES = new Set<string>([
  // Current spellings (docs/ux-design-contract.md, Vocabulary).
  "Automatic version",
  "Automatic version before backing up",
  "Automatic version before restoring",
  "Saved before switching revision",
  "Repaired the online copy",
  "Saved the edit you made while backing up",
  // converge-merge CONVERGE_PREPARE_MESSAGE (pre-combine equalization)
  "Getting your changes ready to combine with the online copy's changes",
  // Superseded spellings: existing history keeps them forever.
  "Automatic snapshot",
  "Automatic backup of your work",
  "Snapshot before syncing",
  "Saved the edit you made while syncing",
  "Automatic backup before restoring an earlier version",
  "Saved before switching copy",
  "Repaired online backup",
  "Getting your changes ready to combine with the online version",
]);

/** The delete route saves a version first: "Before deleting chapter-02.md". */
const BEFORE_DELETING = "Before deleting ";

const WITH_ONLINE = "Combined with the online copy";

/** Two places' work brought together, and the row title that says which. */
const COMBINED_MESSAGES = new Map<string, string>([
  // converge-merge CONVERGE_MERGE_MESSAGE
  ["Combined your changes with the online copy's", WITH_ONLINE],
  // converge-merge CONVERGE_RESTORE_MESSAGE (kept-both restore)
  ["Kept both takes of the files that can't be combined", WITH_ONLINE],
  // draft-changes COMBINE_MAIN_MESSAGE, COPY_DRAFT_MESSAGE
  ["Combined the Main draft's changes into this draft", "Combined with the Main draft"],
  ["Copied a draft's changes into the Main draft", "Copied from a draft"],
  // Superseded spellings: existing history keeps them forever.
  ["Combined your changes with the online version", WITH_ONLINE],
  ["Kept both versions of the files that can't be combined", WITH_ONLINE],
]);

/** History-start commits (enable-version-history route, project-scaffold). */
const CREATED_MESSAGES = new Set<string>([
  "First version",
  "Initial snapshot",
  "Created project",
  "Set up as a gutterpress book",
]);

/** The save-a-version route's default notes: a manual save, but never an author's own words. */
const DEFAULT_NOTES = new Set<string>(["Saved a version", "Saved snapshot"]);

export function versionKind(message: string): VersionKind {
  if (CREATED_MESSAGES.has(message)) return "created";
  if (AUTOMATIC_MESSAGES.has(message) || message.startsWith(BEFORE_DELETING)) return "automatic";
  if (COMBINED_MESSAGES.has(message)) return "combined";
  return "manual";
}

/** What kind of version it is, in plain words. */
export function versionLabel(message: string): string {
  switch (versionKind(message)) {
    case "automatic":
      return "Automatic version";
    case "combined":
      return COMBINED_MESSAGES.get(message)!;
    case "created":
      return "First version";
    case "manual":
      return "Version saved by you";
  }
}

/**
 * The author's own note for a manual save. Machine entries carry only their
 * recorded message, which the label already conveys, so they get none — and
 * neither do the save-a-version route's default notes (a manual save, but not
 * an author note).
 */
export function versionDescription(message: string): string | null {
  if (versionKind(message) !== "manual") return null;
  if (DEFAULT_NOTES.has(message)) return null;
  return message;
}

export interface VersionDay<T extends SnapshotEntry = SnapshotEntry> {
  /** Stable local-day key (yyyy-m-d) for `{#each}` keying. */
  key: string;
  /** Human day heading: "Today", "Yesterday", or a written date. */
  label: string;
  entries: T[];
}

function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/** "Today" or "Yesterday" when `ms` is on that calendar day, as of `now`; any other day, null. */
export function nearDay(ms: number, now: number): "Today" | "Yesterday" | null {
  const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(now) - midnight(ms)) / 86_400_000);
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : null;
}

function dayLabel(ms: number, now: number): string {
  const near = nearDay(ms, now);
  if (near) return near;
  try {
    return new Date(ms).toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
    });
  } catch {
    return "";
  }
}

/**
 * Group already time-ordered (newest-first) versions into consecutive day
 * buckets, preserving order. `now` is injected so the "Today"/"Yesterday"
 * labelling is pure and testable.
 */
export function groupVersionsByDay<T extends SnapshotEntry>(entries: T[], now: number): VersionDay<T>[] {
  const days: VersionDay<T>[] = [];
  for (const entry of entries) {
    const key = dayKey(entry.timestamp);
    const last = days[days.length - 1];
    if (last && last.key === key) last.entries.push(entry);
    else days.push({ key, label: dayLabel(entry.timestamp, now), entries: [entry] });
  }
  return days;
}

// ── Editing sessions ────────────────────────────────────────────────────────

/** A pause this long between automatic versions ends an editing session. */
export const SESSION_GAP_MS = 60 * 60_000;

/** One renderable timeline row: a single version, or an editing session of automatic versions. */
export type TimelineRow<T extends SnapshotEntry = SnapshotEntry> =
  | { kind: "version"; key: string; entry: T }
  | { kind: "session"; key: string; entries: T[] };

/**
 * Fold 2+ consecutive automatic versions of one (newest-first) day into an
 * editing session, so a busy writing day reads as a few lines and the
 * versions the author named stand out between them. A pause of
 * {@link SESSION_GAP_MS} starts a new session. Restore still targets the
 * individual versions inside. A session is keyed by its OLDEST version so
 * its identity (and whether it is open) survives newer versions arriving.
 */
export function editingSessions<T extends SnapshotEntry>(entries: T[]): TimelineRow<T>[] {
  const rows: TimelineRow<T>[] = [];
  let run: T[] = [];
  const flush = () => {
    if (run.length >= 2) rows.push({ kind: "session", key: `session-${run[run.length - 1]!.id}`, entries: run });
    else if (run.length === 1) rows.push({ kind: "version", key: run[0]!.id, entry: run[0]! });
    run = [];
  };
  for (const entry of entries) {
    if (versionKind(entry.message) !== "automatic") {
      flush();
      rows.push({ kind: "version", key: entry.id, entry });
      continue;
    }
    const prev = run[run.length - 1];
    if (prev && prev.timestamp - entry.timestamp >= SESSION_GAP_MS) flush();
    run.push(entry);
  }
  flush();
  return rows;
}

/** "Editing · 14 automatic versions". */
export function sessionTitle(count: number): string {
  return `Editing · ${count} automatic versions`;
}

/** A clock time; without its AM/PM when `period` is false. */
function clock(ms: number, period: boolean): string {
  try {
    const parts = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).formatToParts(new Date(ms));
    return (period ? parts : parts.filter((p) => p.type !== "dayPeriod"))
      .map((p) => p.value)
      .join("")
      .trim();
  } catch {
    return "";
  }
}

/** A session's span, oldest to newest (entries newest-first): "4:49–4:52 PM", "11:58 AM–4:52 PM", or one time. */
export function timeSpan(entries: SnapshotEntry[]): string {
  const newest = entries[0]!.timestamp;
  const oldest = entries[entries.length - 1]!.timestamp;
  const end = clock(newest, true);
  const start = clock(oldest, true);
  if (start === end) return end;
  // The same AM/PM on both ends is said once, at the end.
  const period = (ms: number, full: string) => full.slice(clock(ms, false).length);
  return `${period(oldest, start) === period(newest, end) ? clock(oldest, false) : start}–${end}`;
}

/** A file's name without its folders: "themes/book.css" → "book.css". */
export function fileName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** The folder a file is in; "" at the top. */
export function folderOf(path: string): string {
  return path.slice(0, Math.max(0, path.lastIndexOf("/")));
}

/**
 * The file a version opens to: the one the author had open, when this
 * version changed it too; else its first chapter or style sheet; else its first file.
 */
export function pickFile(files: VersionFileChange[], wanted: string | null): VersionFileChange | null {
  return files.find((f) => f.path === wanted) ?? files.find((f) => /\.(md|css)$/i.test(f.path)) ?? files[0] ?? null;
}

/** How many names a version's row gives: a folder of pictures brought in is thousands of them. */
const NAMED = 12;

/** Files by name, each named once: "ch03.md, ch04.md"; past the first few, how many more. */
export function fileNames(files: VersionFileChange[]): string {
  const names = [...new Set(files.map((f) => fileName(f.path)))];
  const more = names.length - NAMED;
  return more > 1 ? `${names.slice(0, NAMED).join(", ")} and ${more} more` : names.join(", ");
}

/**
 * A version row's title: the author's own note when there is one ("Sent to
 * printer"), what was brought together for a combined version, else the files
 * it changed (`files`, once they have loaded; until then, what kind it is).
 */
export function rowTitle(message: string, files: VersionFileChange[] | undefined): string {
  const note = versionDescription(message);
  if (note) return note;
  const kind = versionKind(message);
  return (kind === "automatic" || kind === "manual" ? files && fileNames(files) : "") || versionLabel(message);
}

/** "Today, 11:40 AM" / "Yesterday, 4:05 PM" / "Nov 5, 10:42 AM". */
export function whenShort(ms: number, now: number): string {
  const d = new Date(ms);
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return `${nearDay(ms, now) ?? d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${time}`;
}
