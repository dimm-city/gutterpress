/**
 * save-status.ts — the pure state → words mapping behind the status bar's one
 * indicator: `statusLine` reads the save and the online copy's state by
 * precedence, and `indicator` turns it into the pill (or the quiet cloud) and
 * the sheet a click opens.
 *
 * One status shows, unsaved work and failures over online-copy news. A shape
 * carries the tone, never colour alone. Vocabulary: docs/ux-design-contract.md.
 *
 * Pure: no DOM, no host imports, no clock reads (callers pass `now`). Never
 * claims a fact it wasn't given.
 */
import type { SyncState } from "./platform/contract";

/** The online copy's last word. `not-found` is the online copy's address leading nowhere (the host's 404 outcome). */
export type BackupSyncState = SyncState | "not-found";

export interface StatusBackup {
  state: BackupSyncState;
  message?: string;
  /** The host's machine-readable cause for an `error` (`not-found`), preferred over matching the message. */
  reason?: string;
  /** `github` when the online copy is on GitHub, where a 404 usually means no access. */
  host?: string;
  /** ISO time of the last finished pass. */
  lastSyncAt?: string | null;
  /** Versions on this computer the online copy lacks (the host, when it counted). */
  ahead?: number;
  /** The online copy has changes this computer lacks (the host, when it checked). */
  behind?: boolean;
  /** Files changed in the same place here and online, waiting for the author's choice. */
  decide?: number;
  /** The answer came from local records only; the network pass has not confirmed it yet. */
  local?: boolean;
}

export interface StatusLineInput {
  /** Editor buffer save phase. */
  savePhase: "clean" | "dirty" | "saving" | "error";
  /** Settings → Saving "Save changes automatically". */
  autoSave: boolean;
  /** A manual Save is in progress. */
  forceSaving: boolean;
  /** Why the last save failed, when the editor said. */
  saveError?: string | null;
  /** The platform's save shortcut as written ("Ctrl+S", "Cmd+S"). */
  saveKey?: string;
  /** The host said automatic versions keep failing (and why). */
  versionsProblem: { message: string | null } | null;
  /** The online copy's last word: the host's stream or the last manual pass (`null` until the first). */
  backup: StatusBackup | null;
  /** The book has an online copy at all (any address), so an unknown state is not "only on this computer". */
  hasRemote: boolean;
  /** A manual Back up / Update is in progress. */
  backingUp: boolean;
  /** A manual "get the changes" is in progress. */
  gettingLatest?: boolean;
  /** The book was classified (so "no online copy" is a fact, not a gap in what we know yet). */
  classified?: boolean;
  /** The folder keeps no version history (a plain folder). */
  noHistory?: boolean;
  /** The remote diagnosis says what the online copy needs: a sign-in, or nothing Gutterpress can do (your own tools). */
  remoteNeeds?: "sign-in" | "own-tools" | null;
  /** The last check for online changes found some (manual mode). */
  updatesAvailable?: boolean;
  /** The renderer's own check for online changes has answered once. */
  checked?: boolean;
  /** Passages with two takes (counted from the Problems list). */
  decide?: number;
  /** A revision switch is unresolved: saving is paused until it is settled (the Problem sheet). */
  switchPaused?: boolean;
  /** Clock, for "3 minutes ago". */
  now?: number;
}

export type StatusKey =
  | "saving"
  | "unsaved"
  | "save-failed"
  | "versions-failing"
  | "switch-paused"
  | "decide"
  | "choose"
  | "offline"
  | "sign-in"
  | "not-found"
  | "paused"
  | "own-tools"
  | "behind"
  | "behind-ahead"
  | "ahead"
  | "backing-up"
  | "checking"
  | "backed-up"
  | "nothing-new"
  | "no-online"
  | "no-history"
  | "unknown";

export interface StatusLine {
  key: StatusKey;
  /** The single status message, such as "Backed up 3 minutes ago". */
  text: string;
  /** The tooltip: what it means and what a click does. */
  title: string;
  icon: "circle-check" | "refresh-cw" | "pen-line" | "cloud-upload" | "triangle-alert" | "circle-x" | "cloud" | "cloud-download" | "cloud-off" | "key-round" | "laptop" | "history";
  /** `pending` is in flight (a spinner); `warn` needs the author; `error` is a failed save; `plain` is information. */
  tone: "ok" | "pending" | "warn" | "error" | "plain";
}

const SAVED = "Saved";

interface Spec {
  key: StatusKey;
  right: string;
  title: string;
  icon: StatusLine["icon"];
  tone: StatusLine["tone"];
}

function make(s: Spec): StatusLine {
  const text = s.right;
  return { key: s.key, text, title: s.title, icon: s.icon, tone: s.tone };
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** "just now", "3 minutes ago", "2 hours ago": spelled out, never "mins" or "hrs". */
export function ago(ms: number, now: number): string {
  const min = Math.round((now - ms) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} ${min === 1 ? "minute" : "minutes"} ago`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.round(hours / 24);
  if (days < 14) return `${days} ${days === 1 ? "day" : "days"} ago`;
  try {
    return `on ${new Date(ms).toLocaleDateString()}`;
  } catch {
    return "a while ago";
  }
}

const SAFE = "Your work is safe on this computer.";

/**
 * The one line in the status bar, by precedence:
 * save failed > switch paused > unsaved > saving > versions failing > decide > choose > (offline | sign-in |
 * can't find | paused) > (behind and/or ahead) > backing up > checking > backed up >
 * no online copy > no history. An action in flight (backing up) outranks the
 * "behind/ahead" it is about to fix, so the bar never keeps saying "New changes
 * online" while the author's Update is running.
 */
export function statusLine(i: StatusLineInput): StatusLine {
  const now = i.now ?? Date.now();
  const b = i.backup;
  // The host's machine-readable `reason` first; the message text is only a fallback for an older host.
  const missing =
    b?.state === "not-found" ||
    (b?.state === "error" && (b.reason === "not-found" || (b.reason === undefined && /can't find this online copy/i.test(b.message ?? ""))));
  const st: BackupSyncState | null = missing ? "not-found" : b && b.state !== "idle" ? b.state : null;
  const lastAt = Date.parse(b?.lastSyncAt ?? "");
  const lastKnown = Number.isNaN(lastAt) ? null : lastAt;

  // 3. A failed save outranks everything.
  if (i.savePhase === "error") {
    return make({
      key: "save-failed",
      right: "Couldn't save",
      title: "Your latest changes couldn't be saved to this computer. Click to see why and try again.",
      icon: "circle-x",
      tone: "error",
    });
  }
  // An unfinished revision switch pauses saving: above every backup state, below a failed save.
  if (i.switchPaused) {
    return make({
      key: "switch-paused",
      right: "Saving is paused",
      title: "Switching drafts didn't finish, so saving is paused. Click for what you can do.",
      icon: "triangle-alert",
      tone: "warn",
    });
  }
  // 2. Autosave off: the author's own Save is the fix.
  if (i.savePhase === "dirty" && !i.autoSave && !i.forceSaving) {
    const key = i.saveKey ?? "Ctrl+S";
    return make({
      key: "unsaved",
      right: "Unsaved changes",
      title: `Your changes aren't saved to this computer yet. Click for details, or press ${key} to save.`,
      icon: "pen-line",
      tone: "warn",
    });
  }
  // 1. Typing, autosave on.
  if (i.forceSaving || i.savePhase === "saving" || i.savePhase === "dirty") {
    return make({
      key: "saving",
      right: "Saving…",
      title: "Saving your latest changes to this computer.",
      icon: "refresh-cw",
      tone: "pending",
    });
  }
  // 17. A failing safety net is a different problem from the online copy.
  if (i.versionsProblem && (st === null || st === "local" || st === "synced" || st === "unsent")) {
    return make({
      key: "versions-failing",
      right: "Versions need attention",
      title: i.versionsProblem.message || "Earlier versions aren't being saved automatically. Click to see what you can do.",
      icon: "triangle-alert",
      tone: "warn",
    });
  }
  // 12. Two takes of a passage in the book's own text: stays until decided, over any backup news.
  const decide = i.decide ?? 0;
  if (decide > 0) {
    return make({
      key: "decide",
      right: `${plural(decide, "passage", "passages")} to decide`,
      title: `${plural(decide, "passage was", "passages were")} changed in both places, and the book holds both. Click for details.`,
      icon: "triangle-alert",
      tone: "warn",
    });
  }
  // The same place changed here and online: nothing is combined or sent until the author chooses.
  const choose = b?.decide ?? 0;
  if (choose > 0 && !i.backingUp && !i.gettingLatest) {
    return make({
      key: "choose",
      right: "Choose what to keep",
      title: "You and someone online changed the same words. Click to choose what to keep.",
      icon: "triangle-alert",
      tone: "warn",
    });
  }

  const inFlight = i.backingUp || !!i.gettingLatest || st === "syncing";
  const behind = !!b?.behind || !!i.updatesAvailable;
  const ahead = (b?.ahead ?? 0) > 0 || st === "unsent";
  const hasOnline = i.hasRemote || (st !== null && st !== "local");

  if (hasOnline && !inFlight) {
    // 13-16. Something is stopping the online copy.
    if (st === "offline") {
      return make({
        key: "offline",
        right: "Offline — will send when you're back",
        title: `${SAFE} It will send online when you're connected again. Click for options.`,
        icon: "cloud-off",
        tone: "plain",
      });
    }
    if (st === "auth" || st === "connect" || (st === null && i.remoteNeeds === "sign-in")) {
      return make({
        key: "sign-in",
        right: "Sign in to send",
        title: "The online copy needs you to sign in. Click for details.",
        icon: "key-round",
        tone: "warn",
      });
    }
    if (st === "not-found") {
      return make({
        key: "not-found",
        right: "Can't find the online copy",
        title: "Gutterpress can't find the online copy. It may have been renamed or deleted, or your account may no longer have access. Click for options.",
        icon: "triangle-alert",
        tone: "warn",
      });
    }
    if (st === "error") {
      return make({
        key: "paused",
        right: "Sending paused",
        title: b?.message || "Sending is paused. Click to see why.",
        icon: "triangle-alert",
        tone: "warn",
      });
    }
    // 9-11. Out of step with the online copy.
    if (behind && ahead) {
      return make({
        key: "behind-ahead",
        right: "Changes here and online",
        title: "Both this computer and the online copy have changes the other lacks. Click for details.",
        icon: "cloud",
        tone: "plain",
      });
    }
    if (behind) {
      return make({
        key: "behind",
        right: "New changes online",
        title: "Someone, or another computer, changed this book online. Click for details.",
        icon: "cloud-download",
        tone: "plain",
      });
    }
    if (ahead) {
      const n = b?.ahead ?? 0;
      const right = n > 0 ? `${plural(n, "version", "versions")} not online yet` : "Not online yet";
      return make({
        key: "ahead",
        right,
        title: `${n > 0 ? `${plural(n, "version is", "versions are")}` : "Your latest changes are"} saved on this computer but not in the online copy yet. Click for details.`,
        icon: "cloud-upload",
        tone: "warn",
      });
    }
  }
  // 8. Backing up (or getting changes).
  if (inFlight) {
    const gettingOnly = i.gettingLatest && !i.backingUp && st !== "syncing";
    return make({
      key: "backing-up",
      right: gettingOnly ? "Getting the latest…" : "Sending…",
      title: "Gutterpress is talking to the online copy. Your work is safe on this computer. Click for details.",
      icon: "refresh-cw",
      tone: "pending",
    });
  }
  if (hasOnline) {
    // An address Gutterpress can't back up over: claim nothing about what is or isn't online.
    if (st === "local" || (st === null && i.remoteNeeds === "own-tools")) {
      return make({
        key: "own-tools",
        right: "Online copy managed outside Gutterpress",
        title: "This book's online copy is managed outside Gutterpress, so Gutterpress doesn't send it or check it. Click for details.",
        icon: "cloud",
        tone: "plain",
      });
    }
    // 6. No real answer yet: say so, never a bare "Saved".
    if (st === null && !i.checked) {
      return make({
        key: "checking",
        right: "Checking online…",
        title: "Checking whether the online copy is up to date. Your work is safe on this computer. Click for details.",
        icon: "refresh-cw",
        tone: "pending",
      });
    }
    // 7. Sent.
    if (st === "synced") {
      const when = lastKnown === null ? "" : ` ${ago(lastKnown, now)}`;
      return make({
        key: "backed-up",
        right: `Sent${when}`,
        title: `Your latest work is in the online copy${lastKnown === null ? "" : ` (last sent ${ago(lastKnown, now)})`}.${b?.local ? " Checking online in the background." : ""} Click for details.`,
        icon: "circle-check",
        tone: "ok",
      });
    }
    // Checked, nothing new online, but nothing said what this computer has to send.
    return make({
      key: "nothing-new",
      right: "Nothing new online",
      title: "Nothing new in the online copy. Click for details.",
      icon: "circle-check",
      tone: "ok",
    });
  }
  // 4. A plain folder.
  if (i.noHistory) {
    return make({
      key: "no-history",
      right: "No version history",
      title: "Nothing is keeping earlier versions of this book, so you can't go back. Click for details.",
      icon: "history",
      tone: "plain",
    });
  }
  // 5. Versions, but no online copy.
  if (st === "local" || i.classified === true) {
    return make({
      key: "no-online",
      right: "Not online yet",
      title: "Your book is saved on this computer only. Click for details.",
      icon: "laptop",
      tone: "plain",
    });
  }
  // Not classified yet: claim nothing beyond what was written.
  return make({
    key: "unknown",
    right: SAVED,
    title: "Your changes are saved on this computer.",
    icon: "circle-check",
    tone: "ok",
  });
}

/**
 * Why a save failed, in words an author can act on. The host's own text
 * ("EACCES: permission denied, open '/…/ch1.md'") names an error code and a path;
 * this keeps the cause and drops the rest. Your changes stay in the editor either way.
 */
export function saveFailureReason(raw: string): string {
  const stay = "Your changes are still in the editor.";
  if (/EACCES|EPERM|read-only|EROFS/i.test(raw)) return `This computer won't let Gutterpress write to the file. Check that it isn't read-only, then try again. ${stay}`;
  if (/ENOSPC|no space/i.test(raw)) return `The disk is full. Free up some space, then try again. ${stay}`;
  if (/EBUSY|ETXTBSY|locked/i.test(raw)) return `Another program is using the file. Close it, then try again. ${stay}`;
  return `Gutterpress couldn't write the file. Try again, and check the app log if it keeps happening. ${stay}`;
}

export const NOTHING_NEW_NOTICE = "Nothing new to save — your last version already has everything.";

// ── The status bar's one indicator (SyncIndicator) ─────────────────────────

/** The sheet a click on the indicator opens (SyncSheet's contents). */
export type SheetKind = "choose" | "problem" | "protect" | "by-hand" | "drafts" | "quiet";

/** What the Problem sheet is about: one cause, one fix. */
export type ProblemCause = "save-failed" | "switch-paused" | "versions" | "sign-in" | "not-found" | "failing" | "offline";

export interface IndicatorInput extends StatusLineInput {
  /** Settings → "Send changes automatically". */
  autoSync: boolean;
  /** Places (sentences and pictures) both sides changed, when the files were compared; else the host's file count stands in. */
  places?: number;
  /** Of those, the places the author has not answered yet (their picks are kept); absent: all of them. */
  left?: number;
  /** Drafts other than the open one that are only on this computer, while the book has an online copy. */
  unsentDrafts?: string[];
  /** Files changed here and not sent, and files changed online and not got, when the files were compared. */
  up?: number;
  down?: number;
  /** The open draft's name, when it is not the Main draft. */
  draft?: string | null;
  /** When this book was last sent successfully (ms), when known. */
  lastSentAt?: number | null;
  /** The newest change that came in: "Grace Ito changed Low Water at 10:42." */
  incoming?: string | null;
  /** Who changed the same words online, once the files were compared: "Grace", or "others". */
  chooseWith?: string | null;
}

export interface Indicator {
  /** The state, for tests and `data-state`. */
  key: "decide" | "choose" | "problem" | "only-here" | "unsaved" | "by-hand" | "draft" | "quiet";
  /** What a click opens; null: it acts instead (`action`). */
  sheet: SheetKind | null;
  action?: "save" | "open-problems";
  cause?: ProblemCause;
  /** The pill's words; empty: only the icon shows (quiet). */
  text: string;
  /** The tooltip and accessible name. */
  title: string;
  /** The Quiet sheet's title ("Everything is sent"). */
  headline: string;
  tone: "warn" | "error" | "quiet-warn" | "neutral" | "quiet";
  icon: StatusLine["icon"] | "files" | "git-merge";
}

const DAY = 24 * 60 * 60_000;

/**
 * The one control at the bottom left, by precedence: a failed save > something to choose > broken >
 * only on this computer > unsaved (autosave off) > sending by hand with something waiting > another
 * draft > quiet. Quiet shows only the cloud; its tooltip says what is true, and the plain cloud means
 * exactly "everything is sent" (work still on its way shows the upload cloud, without words).
 */
export function indicator(i: IndicatorInput): Indicator {
  const line = statusLine(i);
  const now = i.now ?? Date.now();
  const b = i.backup;
  const waiting = (i.up ?? 0) > 0 || (b?.ahead ?? 0) > 0 || b?.state === "unsent";
  const quiet = (title: string, headline: string, icon: Indicator["icon"] = "cloud"): Indicator => ({
    key: "quiet", sheet: "quiet", text: "", title, headline, tone: "quiet", icon,
  });
  const problem = (cause: ProblemCause, text: string, icon: Indicator["icon"] = "cloud-off", tone: Indicator["tone"] = "error"): Indicator => {
    // Work waiting that has not gone for over a day says how long: the risk, in the author's terms.
    const days = i.lastSentAt ? Math.floor((now - i.lastSentAt) / DAY) : 0;
    const said = cause !== "offline" && cause !== "save-failed" && waiting && days >= 1 ? `Not sent for ${plural(days, "day", "days")}` : text;
    return { key: "problem", sheet: "problem", cause, text: said, title: `${line.title.replace(/ Click.*$/, "")}`, headline: said, tone, icon };
  };

  if (line.key === "save-failed") return problem("save-failed", "Couldn't save", "circle-x");
  if (line.key === "decide") {
    return { key: "decide", sheet: null, action: "open-problems", text: line.text, title: line.title, headline: line.text, tone: "warn", icon: "triangle-alert" };
  }
  const places = i.places || b?.decide || 0;
  if (line.key === "choose" || (places > 0 && !i.backingUp && !i.gettingLatest)) {
    // The count the Choose sheet's footer says: what is still to answer. All answered, it waits to be applied.
    const open = i.places ? (i.left ?? places) : places || 1;
    const text = open > 0 ? `${open} to choose` : "Ready to apply";
    const who = i.chooseWith || "someone online";
    const title = open > 0 ? `You and ${who} changed the same words. Click to choose what to keep.` : "Every place has an answer. Click to apply your choices.";
    return { key: "choose", sheet: "choose", text, title, headline: text, tone: "warn", icon: "git-merge" };
  }
  switch (line.key) {
    case "switch-paused": return problem("switch-paused", "Saving is paused", "triangle-alert");
    case "versions-failing": return problem("versions", "Versions need attention", "triangle-alert");
    case "sign-in": return problem("sign-in", "Sign in again", "key-round");
    case "not-found": return problem("not-found", "Can't send");
    case "paused": return problem("failing", "Can't send");
    case "offline":
      if (waiting) return problem("offline", line.text, "cloud-off", "neutral");
      return quiet("You're offline. Nothing is waiting to be sent.", "Everything is sent", "cloud-off");
    case "no-online":
    case "no-history":
      return { key: "only-here", sheet: "protect", text: "Only on this computer", title: "Your book is only on this computer. Click to keep a copy online.", headline: "Only on this computer", tone: "quiet-warn", icon: "laptop" };
    case "unsaved":
      return { key: "unsaved", sheet: null, action: "save", text: line.text, title: line.title.replace(/Click for details, or press/, "Click or press"), headline: line.text, tone: "neutral", icon: "pen-line" };
  }
  if (!i.autoSync && (line.key === "ahead" || line.key === "behind" || line.key === "behind-ahead" || (i.up ?? 0) > 0 || (i.down ?? 0) > 0)) {
    const up = i.up ?? 0, down = i.down ?? 0;
    const text = up > 0 ? `${up} not sent` : down > 0 ? `${down} to get` : line.key === "behind" ? "Changes to get" : "Not sent";
    return { key: "by-hand", sheet: "by-hand", text, title: `${text}. Click to send or get changes.`, headline: text, tone: "neutral", icon: up > 0 || line.key !== "behind" ? "cloud-upload" : "cloud-download" };
  }
  if (i.draft) {
    return { key: "draft", sheet: "drafts", text: i.draft, title: `You are writing in ${i.draft}. Click for drafts.`, headline: i.draft, tone: "neutral", icon: "files" };
  }
  const incoming = i.incoming ? ` ${i.incoming}` : "";
  switch (line.key) {
    case "saving": return quiet("Saving…", "Saving…");
    case "backing-up": return quiet(line.text, line.text, "cloud-upload");
    case "checking": return quiet("Checking online…", "Checking online…");
    case "own-tools": return quiet("This book's online copy is managed outside Gutterpress.", "Managed outside Gutterpress");
    case "unknown": return quiet("Saved on this computer.", "Saved on this computer");
    case "ahead":
    case "behind-ahead":
      // Sending automatically: on its way, not yet there. The plain cloud would claim more.
      return quiet(`Your latest changes go online in a few minutes.${incoming}`, "Sending soon", "cloud-upload");
  }
  // Another draft that never went online is not "everything": say which, without a pill (nothing is wrong).
  const drafts = i.unsentDrafts ?? [];
  if (drafts.length) {
    const which = drafts.length === 1 ? `${drafts[0]} is` : drafts.length === 2 ? `${drafts[0]} and ${drafts[1]} are` : `${drafts.length} other drafts are`;
    return quiet(`This draft is sent. ${which} only on this computer.${incoming}`, "This draft is sent");
  }
  return quiet(`Everything is sent.${incoming}`, "Everything is sent");
}
