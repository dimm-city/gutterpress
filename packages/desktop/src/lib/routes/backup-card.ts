/**
 * The top of Book setup → Online: one title, one primary action and, when the
 * title can't say it all, one line for each situation the book can be in.
 * Pure, so the whole table is unit-tested. ProjectConnectionsSection draws it.
 *
 * Inputs the host may not send yet (`ahead`, `behind`, a "not-found" outcome)
 * are optional: without them the card falls back to the states the
 * host does report (safe, not backed up yet, offline, sign-in, paused).
 */
import { draftName } from "#lib/revision-name.ts";
import type { BackupState } from "#lib/backup-state.ts";

import { agoFull } from "#lib/format.ts";
export { agoFull };
const relativeTime = agoFull;

export type CardTone = "ok" | "warn" | "pending" | "plain";
/** What the one primary button does; the section maps each to its own handler. */
export type CardAction =
  | "turn-on-versions"
  | "set-up-backup"
  | "back-up"
  | "get-changes"
  | "update"
  | "try-again"
  | "sign-in"
  | "review-decisions"
  | "repair"
  | null;

export interface CardInput {
  situation: BackupState;
  /** The host's last word: a SyncStatus (state names as sent), plus the optional newer fields. */
  backup: { state: string; lastSyncAt: string | null; message?: string; ahead?: number; behind?: boolean; decide?: number } | null;
  /** The online copy is being checked right now (the shared snapshot). */
  checking: boolean;
  /** The "Sign in" step needs the GitHub flow (true) or a server's form (false). */
  github: boolean;
  now: number;
  /** Passages in the book's own text that hold two takes (books combined by an earlier Gutterpress). */
  passages?: number;
  /**
   * What is waiting, once compared (the tab lists the files): how many changed here, how many
   * changed online, and how many still need the author's choice; `draftOnlyHere`: the open draft has
   * never been sent, so all of it goes.
   */
  waiting?: { up: number; down: number; choose: number; draftOnlyHere?: boolean };
}

export interface CardView {
  tone: CardTone;
  title: string;
  detail: string;
  action: CardAction;
  /** A second button beside the primary one ("Sign in again" beside "Try again"). */
  secondary?: CardAction;
  /** The online copy answers, so what is waiting (`waiting`) decides the title. */
  answers?: boolean;
}

/** A host message as one plain sentence, or null when it looks technical (a path, a URL, a code, very long). */
function plainSentence(m: string | undefined): string | null {
  const t = (m ?? "").replace(/\s+/g, " ").trim();
  if (!t || t.length > 140 || /https?:|[\\/]\w+\/|\b[A-Z_]{4,}\b|\bat \S+:\d+/.test(t)) return null;
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/**
 * What a book whose online copy answers says once the files are compared. The tab lists
 * them, so the title only names what is waiting. With nothing waiting the state's own title stays.
 */
function withWaiting(view: CardView, w: CardInput["waiting"]): CardView {
  if (!w) return view;
  if (w.draftOnlyHere) return { ...view, tone: "plain", title: "This draft isn't online yet", detail: "", action: "back-up" };
  if (w.choose > 0) return { ...view, ...toChoose(w.choose) };
  if (w.up > 0 && w.down > 0) return { ...view, ...BOTH };
  if (w.down > 0) return { ...view, ...NEW_ONLINE };
  if (w.up > 0) return { ...view, ...NOT_SENT };
  return view;
}

const BOTH = { tone: "plain", title: "There are new changes here and online", detail: "", action: "update" } as const;
const NEW_ONLINE = { tone: "plain", title: "There are new changes online", detail: "", action: "get-changes" } as const;
/** Waiting to go online is how sending works, not a problem: said calmly. */
const NOT_SENT = { tone: "plain", title: "Your latest changes aren't online yet", detail: "", action: "back-up" } as const;
/** The same place changed here and online: the list below asks, file by file. */
const toChoose = (n: number) => ({
  tone: "warn" as const,
  title: `Choose what to keep in ${plural(n, "file", "files")}`,
  detail: "Nothing is combined or sent until you do.",
  action: "update" as const,
});

export function backupCard(i: CardInput): CardView {
  const view = situationCard(i);
  return view.answers ? withWaiting(view, i.waiting) : view;
}

function situationCard(i: CardInput): CardView {
  switch (i.situation) {
    case "no-versions":
      return { tone: "plain", title: "Version history is off", detail: "Turn it on so you can go back to earlier versions. They stay on this computer.", action: "turn-on-versions" };
    case "local-only":
      return {
        tone: "plain",
        title: "Your book isn't online yet",
        detail: "If this computer is lost or broken, so is your book. A free online copy on GitHub keeps it safe.",
        action: "set-up-backup",
      };
    case "connect-github":
    case "connect-server":
      return { tone: "warn", title: "Sign in to send", detail: "Your work is safe on this computer.", action: "sign-in" };
    case "own-tools":
      return { tone: "plain", title: "Kept online with your own tool", detail: "", action: null };
    case "ready":
      break;
  }

  const b = i.backup;
  const state = b?.state;
  // The host's own `reason` first; the wording regex only for an older host that sends none.
  const reason = (b as { reason?: string } | null)?.reason;
  const lost = state === "not-found" || (state === "error" && (reason === "not-found" || (reason === undefined && /can'?t find/i.test(b?.message ?? ""))));
  const onGitHub = i.github || (b as { host?: string } | null)?.host === "github";
  if ((i.passages ?? 0) > 0) {
    const n = i.passages!;
    return { tone: "warn", title: `${plural(n, "passage needs", "passages need")} your decision`, detail: "The same passage was changed here and online. Nothing is lost. Your work is safe on this computer.", action: "review-decisions" };
  }
  if (state === "auth") {
    return { tone: "warn", title: "Your saved sign-in no longer works", detail: "Sign in again to keep sending changes. Your work is safe on this computer.", action: "sign-in" };
  }
  if (lost) {
    return { tone: "warn", title: "Can't find the online copy", detail: `It may have been renamed or deleted, or your account may not have access.${onGitHub ? " On GitHub that often means Gutterpress needs you to sign in again." : ""} Your work is safe on this computer.`, action: "try-again", secondary: "sign-in" };
  }
  if (state === "offline") {
    return { tone: "plain", title: "You're offline", detail: "Your work is saved on this computer.", action: "try-again" };
  }
  if (state === "error") {
    return { tone: "warn", title: "Sending paused", detail: `${plainSentence(b?.message) ?? "Gutterpress couldn't send just now."} Your work is safe on this computer.`, action: "try-again" };
  }
  if ((b?.decide ?? 0) > 0) return { ...toChoose(b!.decide!), answers: true };
  const ahead = b?.ahead ?? 0;
  const behind = b?.behind === true;
  if (behind && ahead > 0) {
    return { ...BOTH, answers: true };
  }
  if (behind) {
    return { ...NEW_ONLINE, answers: true };
  }
  if (ahead > 0) {
    return { ...NOT_SENT, answers: true };
  }
  if (state === "syncing") {
    return { tone: "pending", title: "Sending…", detail: "", action: null };
  }
  const at = Date.parse(b?.lastSyncAt ?? "");
  const known = !Number.isNaN(at);
  if (i.checking && state !== "synced" && state !== "up-to-date") {
    return { tone: "pending", title: "Checking your online copy…", detail: known ? `Last sent ${relativeTime(at, i.now)}.` : "", action: null };
  }
  if (!b || (state !== "synced" && state !== "up-to-date" && state !== "unsent")) {
    // Nothing heard yet (the host reports once its first pass has run), or only that nothing has run: say what is known, offer the one action.
    return { tone: "plain", title: "Your online copy is set up", detail: "", action: "back-up", answers: true };
  }
  if (state === "unsent") {
    return { ...NOT_SENT, answers: true };
  }
  // Safe online: nothing to send, so nothing is offered (withWaiting adds Send now if files are waiting).
  return { tone: "ok", title: "Your book is safe online", detail: known ? `Last sent ${relativeTime(at, i.now)}.` : "", action: null, answers: true };
}

/**
 * What a repair would set aside, as the confirm says it (`setAside` is the host's preview; null when it has none).
 * A repair moves this book's whole old version history into a safety folder outside the book and starts from
 * the online copy's, so what exists only here leaves the book's history. It is kept, not deleted.
 */
export function repairSetAsideText(setAside: { revisions: string[]; versions: number } | null, savedCopies = 0): string {
  const copies = savedCopies > 0 ? ` The ${savedCopies === 1 ? "saved copy" : `${savedCopies} saved copies`} from earlier repairs go${savedCopies === 1 ? "es" : ""} into the safety folder too.` : "";
  const KEPT = "It stays in a safety folder outside your book. It is not deleted, but it won't show in your book's history.";
  // The current draft, if only here, keeps its files and name: only its earlier history goes aside.
  const DRAFT = " If the draft you are on is one of them, its current files stay and are sent online as that draft; only its earlier history goes to the safety folder.";
  if (!setAside) {
    return `Anything that exists only on this computer, such as a draft or versions that were never sent online, is set aside too. ${KEPT}${DRAFT}${copies}`;
  }
  const { revisions, versions } = setAside;
  if (revisions.length === 0 && versions === 0) return `Everything on this computer is already online, so nothing would be lost from your history.${copies}`;
  const parts = [
    revisions.length ? `${revisions.length} ${revisions.length === 1 ? "draft" : "drafts"} (${revisions.map((n) => `"${draftName(n)}"`).join(", ")})` : "",
    versions ? `${versions} ${versions === 1 ? "version" : "versions"}` : "",
  ].filter(Boolean);
  return `This will set aside ${parts.join(" and ")} that ${revisions.length + versions === 1 ? "is" : "are"} only on this computer. ${KEPT}${revisions.length ? DRAFT : ""}${copies}`;
}
