/**
 * The Problem sheet's words: a title by cause and one sentence that says the
 * cause and what is at risk, with the real numbers (how long nothing has gone,
 * who can't see it). Pure, so the whole table is unit-tested. ProblemSheet draws it.
 */
import { draftName } from "#lib/revision-name.ts";
import type { ProblemCause } from "#lib/save-status.ts";

const DAY = 24 * 60 * 60_000;

export interface ProblemInput {
  cause: ProblemCause;
  /** The online copy is on GitHub. */
  github: boolean;
  /** The service the online copy is on, when not GitHub ("git.example.com"). */
  host?: string | null;
  /** A sign-in is saved for the online copy, so signing in is "again". */
  again: boolean;
  /** The host's own words (a failed send's message, a failed save's reason). */
  message?: string | null;
  /** When the book was last sent (ms), when known. */
  lastSentAt?: number | null;
  now: number;
  /** Chapters changed here and not sent. */
  waiting: number;
  /** First names of the other people who write in this book. */
  others: string[];
}

/** A host message as one plain sentence, or null when it looks technical (a path, a URL, a code, very long). */
function plainSentence(m: string | null | undefined): string | null {
  const t = (m ?? "").replace(/\s+/g, " ").trim();
  if (!t || t.length > 140 || /https?:|[\\/]\w+\/|\b[A-Z_]{4,}\b|\bat \S+:\d+/.test(t)) return null;
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

/** The host's words without the reassurance and the advice the sheet gives itself ("Your work is saved on this computer", "please try again"). */
function causeOnly(m: string | null | undefined): string | null {
  const kept = (m ?? "").split(/(?<=[.!?])\s+/).filter((s) => !/this computer|try again/i.test(s)).join(" ");
  return plainSentence(kept);
}

/** "Grace", "Grace and Sam", "the others". */
function names(others: string[]): string {
  if (others.length === 1) return others[0]!;
  if (others.length === 2) return `${others[0]} and ${others[1]}`;
  return "the others";
}

/** "Until you sign in, 4 days of work are only on this computer and Grace can't see them." */
function risk(i: ProblemInput): string {
  const days = i.lastSentAt ? Math.floor((i.now - i.lastSentAt) / DAY) : 0;
  const [what, one] = days >= 1 ? [`${days} ${days === 1 ? "day" : "days"} of work`, days === 1] : i.waiting > 0 ? ["your latest changes", false] : [null, false];
  if (!what) return "Your work is safe on this computer.";
  const until = i.cause === "sign-in" ? "Until you sign in" : i.cause === "offline" ? "Until you're back online" : "Until this is fixed";
  const who = i.others.length ? ` and ${names(i.others)} can't see ${one ? "it" : "them"}` : "";
  return `${until}, ${what} ${one ? "is" : "are"} only on this computer${who}.`;
}

/** The services authors know by name; any other is its address. */
const SERVICES: Record<string, string> = { "github.com": "GitHub", "gitlab.com": "GitLab", "bitbucket.org": "Bitbucket", "codeberg.org": "Codeberg" };

export function problemCopy(i: ProblemInput): { title: string; text: string } {
  const host = (i.host ?? "").replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").split("/")[0]!.toLowerCase();
  const service = i.github ? "GitHub" : SERVICES[host.replace(/^www\./, "")] ?? host;
  switch (i.cause) {
    case "sign-in":
      return {
        title: service ? `Sign in to ${service}${i.again ? " again" : ""}` : "Sign in again",
        text: `${i.again ? `Your sign-in${service ? ` to ${service}` : ""} no longer works.` : `${service || "The online copy"} needs you to sign in before Gutterpress can send.`} ${risk(i)}`,
      };
    case "not-found":
      return {
        title: "Can't find the online copy",
        text: `It may have been renamed or deleted, or your account may not have access.${i.github ? " On GitHub, signing in again often fixes this." : ""} ${risk(i)}`,
      };
    case "failing":
      return { title: "Can't send to the online copy", text: `${causeOnly(i.message) ?? "Gutterpress couldn't send just now."} ${risk(i)}` };
    case "offline":
      return { title: "You're offline", text: `Gutterpress can't reach the online copy. It sends when you're connected again. ${risk(i)}` };
    case "save-failed": {
      const why = plainSentence(i.message);
      return { title: "Couldn't save", text: `Your latest changes couldn't be saved to this computer.${why ? ` ${why}` : ""} Keep Gutterpress open until they are.` };
    }
    case "versions":
      return {
        title: "Versions aren't being saved",
        text: `${plainSentence(i.message) ?? "Earlier versions aren't being saved automatically."} If saving a version fails too, close any other program that might be using your book folder.`,
      };
    case "switch-paused":
      return {
        title: "Switching drafts didn't finish",
        text: "Your files may be a mix of two drafts, so saving is paused. Put the book back as it was before the switch, or keep the files as they are.",
      };
  }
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
