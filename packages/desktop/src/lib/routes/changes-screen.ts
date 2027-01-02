/**
 * The rules of the Changes, History and Drafts screen (ChangesScreen):
 * which tab a click on the status opens, what has to happen first, what each
 * group on Changes holds and which of its buttons is the blue one, whose the
 * two takes of a passage are, and how the drafts are listed.
 *
 * A list carries the one button that acts on it, and at most one button is blue
 * at a time: Get, then decide, then Send. That order is the whole explanation.
 *
 * Pure: no reads, no clock (callers pass `now`). Words: docs/ux-design-contract.md.
 */
import type { ComparedFile, DraftComparison, FileToDecide, OnlineComparison, RestoreSource, Revision, VersionEntry, VersionFileChange } from "#lib/api.ts";
import { agoShort } from "#lib/format.ts";
import { draftName } from "#lib/revision-name.ts";
import type { StatusKey, StatusLine } from "#lib/save-status.ts";
import { fileName, rowTitle, whenShort } from "./version-timeline.ts";

/** The stored name of the draft every book starts with. */
export const MAIN = "main";

export type ScreenTab = "changes" | "versions" | "drafts";

/** The tab a click on the status opens; null for the states about saving to this computer, which keep their panel. */
export function tabForStatus(key: StatusKey): ScreenTab | null {
  switch (key) {
    case "saving":
    case "unsaved":
    case "save-failed":
      return null;
    case "no-history":
    case "versions-failing":
      return "versions";
    case "switch-paused":
      return "drafts";
    default:
      return "changes";
  }
}

const STOPS_SENDING: ReadonlySet<StatusKey> = new Set(["no-online", "sign-in", "offline", "paused", "not-found", "own-tools"]);

/** The status line when it says what has to happen before `tab` can work: shown at its top, with its button. */
export function firstLine(tab: ScreenTab, line: StatusLine): StatusLine | null {
  const shown = line.key === "no-history" || (tab === "changes" && STOPS_SENDING.has(line.key)) || (tab === "versions" && line.key === "versions-failing");
  return shown ? line : null;
}

/** How many rows a list of files starts with; a button shows the rest. A folder of pictures brought in is thousands of them. */
export const FEW = 100;

export const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

// ── Changes ─────────────────────────────────────────────────────────────────

export interface ChangeRow {
  /** Unique on the screen: a file changed in both places has two rows. */
  id: string;
  path: string;
  kind: ComparedFile["kind"];
  /** Changed in both places. */
  clash: boolean;
  /** "Grace · 10 min ago". */
  meta: string;
  /** The names over the two texts, left and right. */
  labels: [string, string];
  /** What the open draft is compared with, and whether the open draft's text is the one on the left. */
  beside: "online" | "main";
  hereFirst: boolean;
  /** Restore this file: where it goes back to, and how the question says it. */
  restore?: { from: RestoreSource; to: string };
  /** The version whose text is compared, in place of the file as it is now: a file of a version not online yet. */
  version?: string;
  /** The file's passages with two takes, in the group to decide. */
  decide?: FileToDecide;
}

export interface ChangeGroup {
  key: "decide" | "get" | "send" | "get-main" | "not-in-main";
  title: string;
  icon: "triangle-alert" | "cloud-download" | "cloud-upload" | "arrow-left" | "arrow-right";
  warn?: true;
  rows: ChangeRow[];
  /** In place of rows. */
  note?: string;
  button?: { label: string; running: string; enabled: boolean; primary: boolean; why?: string };
}

export interface ChangesInput {
  /** The open draft's name as shown; null on the Main draft, and in a book that has none. */
  draft: string | null;
  decide: FileToDecide[];
  /** This computer beside the online copy; null with no online copy, or not read yet. */
  online: OnlineComparison | null;
  /** The open draft beside the Main draft; null when there is nothing to compare. */
  main: DraftComparison | null;
  status: StatusKey;
  /** Something has to happen first ({@link firstLine}): nothing can be got from, or sent to, the online copy. */
  blocked: boolean;
  now: number;
}

/** The groups on Changes, top to bottom; one with nothing in it is left out. */
export function changeGroups(i: ChangesInput): ChangeGroup[] {
  const groups: ChangeGroup[] = [];
  const has = (files: ComparedFile[] | null | undefined, path: string) => !!files?.some((f) => f.path === path);
  const deciding = new Set(i.decide.map((f) => f.path));
  const row = (key: ChangeGroup["key"], f: ComparedFile, clash: boolean, more: Pick<ChangeRow, "labels" | "beside" | "hereFirst" | "restore"> & { meta?: string }): ChangeRow => ({
    id: `${key}:${f.path}`, path: f.path, kind: f.kind, clash, meta: "", ...more,
  });

  if (i.decide.length) {
    groups.push({
      key: "decide",
      title: `${count(i.decide.reduce((n, f) => n + f.passages.length, 0), "passage")} to decide`,
      icon: "triangle-alert",
      warn: true,
      rows: i.decide.map((f) => ({
        id: `decide:${f.path}`, path: f.path, kind: "changed", clash: false, meta: "", labels: ["", ""], beside: "online", hereFirst: true, decide: f,
      })),
    });
  }

  const coming = i.online?.online ?? [];
  const going = (i.online?.here ?? []).filter((f) => !deciding.has(f.path));
  const ahead = i.online && (i.status === "ahead" || i.status === "behind-ahead");
  const neverSent = i.online?.here === null;
  const fromMain = i.main?.newInMain ?? [];
  const get = coming.length > 0;

  if (get) {
    groups.push({
      key: "get",
      title: "New changes online",
      icon: "cloud-download",
      rows: coming.map((f) =>
        row("get", f, has(i.online!.here, f.path), {
          meta: [f.author, f.at && agoShort(f.at, i.now)].filter(Boolean).join(" · "),
          labels: ["Yours now", f.author ? `${f.author}’s` : "Online"],
          beside: "online",
          hereFirst: true,
        }),
      ),
      button: { label: "Get", running: "Getting…", enabled: !i.blocked, primary: !i.blocked },
    });
  }
  if (going.length || neverSent || (ahead && !deciding.size)) {
    const enabled = !i.blocked && !get && !deciding.size;
    groups.push({
      key: "send",
      title: "Not online yet",
      icon: "cloud-upload",
      rows: going.map((f) =>
        row("send", f, has(coming, f.path), {
          labels: ["Online", "Yours"],
          beside: "online",
          hereFirst: false,
          restore: { from: { online: true }, to: "how it is online" },
        }),
      ),
      ...(neverSent && { note: "This draft isn't online yet, so all of it will be sent." }),
      button: {
        label: "Send", running: "Sending…", enabled, primary: enabled && !fromMain.length,
        ...(get && { why: "Get the new changes first" }),
      },
    });
  }

  if (i.draft && i.main) {
    const mine = i.main.notInMain.filter((f) => !deciding.has(f.path));
    if (fromMain.length) {
      groups.push({
        key: "get-main",
        title: "New in the Main draft",
        icon: "arrow-left",
        rows: fromMain.map((f) =>
          row("get-main", f, has(i.main!.notInMain, f.path), { labels: [i.draft!, draftName(MAIN)], beside: "main", hereFirst: true }),
        ),
        button: { label: "Get", running: "Getting…", enabled: true, primary: !i.blocked && !get },
      });
    }
    if (mine.length) {
      groups.push({
        key: "not-in-main",
        title: "Not in the Main draft",
        icon: "arrow-right",
        rows: mine.map((f) =>
          row("not-in-main", f, has(fromMain, f.path), {
            labels: [draftName(MAIN), i.draft!],
            beside: "main",
            hereFirst: false,
            restore: { from: { draft: MAIN }, to: "how it is in the Main draft" },
          }),
        ),
      });
    }
  }
  return groups;
}

/** The Send on the row of one version not online yet; `earlier`: how many older ones go with it, null when more than are listed. */
export function sendUpTo(earlier: number | null): { label: string; tip: string } {
  return earlier === 0
    ? { label: "Send this version", tip: "Sends this version only. Later versions are not sent now." }
    : { label: "Send this and earlier", tip: `Sends this version and the ${earlier === null ? "ones" : count(earlier, "version")} before it. Later versions are not sent now.` };
}

/** One row of Not online yet that opens to its files: a version, or the changes in no version yet. */
export interface UnsentRow {
  /** The version's id; "loose" for the changes in no version yet. */
  id: string;
  title: string;
  under: string;
  /** Once read. */
  files?: ChangeRow[];
  /** Its own Send; none on the row the list's Send stops at. */
  send: ReturnType<typeof sendUpTo> | null;
}

export interface UnsentInput {
  /** The Not online yet group's rows: each file as it is now, beside the online one. */
  rows: ChangeRow[];
  /** The versions not online yet, newest first. */
  versions: VersionEntry[];
  /** Older ones are not online either, and are not listed. */
  more: boolean;
  /** Files changed since the last version. */
  loose: string[];
  /** What each version changed, by id, once read. */
  changed: Record<string, VersionFileChange[] | undefined>;
  now: number;
}

/** What Not online yet lists once a version is to send: the changes in no version yet, then the versions, newest first. */
export function unsentRows(i: UnsentInput): UnsentRow[] {
  const now = new Map(i.rows.map((r) => [r.path, r]));
  // The file as it is now beside the online one; made here for a file that is as it is online again.
  const fileNow = (path: string): ChangeRow =>
    now.get(path) ?? { id: `send:${path}`, path, kind: "changed", clash: false, meta: "", labels: ["Online", "Yours"], beside: "online", hereFirst: false };
  const versions = i.versions.map((v, at): UnsentRow => {
    const changed = i.changed[v.id];
    return {
      id: v.id,
      title: rowTitle(v.message, changed),
      under: [whenShort(v.timestamp, i.now), v.author, changed && count(changed.length, "file")].filter(Boolean).join(" · "),
      files: changed?.map(({ path }): ChangeRow => {
        const r = fileNow(path);
        // The newest version's file, unchanged since, is the file as it is now. Any other is compared as its version has it.
        if (at === 0 && !i.loose.includes(path)) return r;
        return { id: `send:${v.id}:${path}`, path, kind: r.kind, clash: r.clash, meta: "", labels: ["Online", "This version"], beside: "online", hereFirst: false, version: v.id };
      }),
      // The newest one's Send would be the list's own, unless newer changes are in no version yet.
      send: at > 0 || i.loose.length ? sendUpTo(i.more ? null : i.versions.length - 1 - at) : null,
    };
  });
  return i.loose.length
    ? [{ id: "loose", title: "Changes since the last version", under: count(i.loose.length, "file"), files: i.loose.map(fileNow), send: null }, ...versions]
    : versions;
}

// ── A passage changed in two places ──────────────────────────────────────────

export interface TakeWords {
  /** Over each take. */
  yours: string;
  other: string;
  keepYours: string;
  keepOther: string;
  /** Keeping both says something: neither take is empty. */
  both: boolean;
}

/**
 * The words for one passage's two takes, by where they came from (`from`; the
 * online copy when absent). Keeping a take with no text deletes the passage,
 * so that button says so.
 */
export function takeWords(passage: { yours: string; other: string }, from?: FileToDecide["from"]): TakeWords {
  const other = from && draftName(from.other);
  const mine = from && from.yours === MAIN ? draftName(from.yours) : null;
  const noYours = !passage.yours.trim();
  const noOther = !passage.other.trim();
  const keep = (name: string | null | undefined, plain: string, text: string, empty: boolean, alone: boolean) =>
    empty && !alone ? "Delete it" : alone && !empty ? `Keep ${name ? `${name}’s` : text} text` : `Keep ${name ? `${name}’s` : plain}`;
  return {
    yours: mine ? `${mine}’s take` : "Your take",
    other: other ? `${other}’s take` : "Online take",
    keepYours: keep(mine, "yours", "your", noYours, noOther),
    keepOther: keep(other, "online", "the online", noOther, noYours),
    both: !noYours && !noOther,
  };
}

// ── Drafts ───────────────────────────────────────────────────────────────────

export interface DraftGroups {
  main?: Revision;
  /** With files the Main draft lacks, and any that couldn't be compared with it. */
  notInMain: Revision[];
  /** With none. */
  inMain: Revision[];
}

/**
 * The Drafts list: the Main draft, then the others by `files` (how many files each has that the Main
 * draft lacks; null when it couldn't be compared), each group newest first. A draft not counted yet
 * is left out, so it is never listed in one place and then moved.
 */
export function draftGroups(drafts: Revision[], files: Record<string, number | null>): DraftGroups {
  const others = drafts.filter((r) => r.name !== MAIN && r.name in files).sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
  return { main: drafts.find((r) => r.name === MAIN), notInMain: others.filter((r) => files[r.name] !== 0), inMain: others.filter((r) => files[r.name] === 0) };
}

/** When a draft was last saved and by whom: "Today · Ada", "Dec 12 · Hern"; with the year when it isn't this one. */
export function lastSaved(r: Revision, now: number): string {
  if (r.savedAt === undefined) return "";
  const [then, today] = [new Date(r.savedAt), new Date(now)];
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(today) - midnight(then)) / 86_400_000);
  const day =
    days === 0 ? "Today"
    : days === 1 ? "Yesterday"
    : then.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(then.getFullYear() !== today.getFullYear() && { year: "numeric" }) });
  return [day, r.savedBy].filter(Boolean).join(" · ");
}

/** Where a draft is kept. */
export const draftKept = (r: Revision): string =>
  r.where === "online" ? "This computer and online" : r.where === "online-only" ? "Only online" : "Only on this computer";

/** The Main draft first, the others as they are listed (by name): the status bar's menu. */
export const draftsInOrder = (drafts: Revision[]): Revision[] => [...drafts.filter((r) => r.name === MAIN), ...drafts.filter((r) => r.name !== MAIN)];

export const copiedText = (files: number, from: string): string => `${count(files, "file")} copied from ${from} to the Main draft`;

// ── Restore ──────────────────────────────────────────────────────────────────

/**
 * What restoring `file`, or the whole book (null), asks first, and says after; `to` is "this version" or
 * "how it is online", and `gone`: the file is not there, so it goes from here too.
 */
export function restoreAsk(file: string | null, to: string, gone = false): { title: string; body: string; done: string } {
  if (file === null) {
    return {
      title: `Restore the whole book to ${to}?`,
      body: "Every file goes back to how it was then, and files added since are removed. How they are now is kept in History.",
      done: "Whole book restored",
    };
  }
  return {
    title: `Restore ${fileName(file)}?`,
    body: `It goes back to ${to}${gone ? ", which removes it" : ""}. How it is now is kept in History.`,
    done: `${fileName(file)} restored`,
  };
}
