/**
 * SyncController — the single owner of the online copy's outcome routing.
 *
 * It is the manual passes — Send now (`handleForceSync`: get the latest, then
 * send) and Get latest (`handleGetLatest`: get the latest, send nothing) — the
 * per-project remote diagnosis refresh (`refreshSyncDiag`), what the host's
 * status stream last said about the open book (`applyStatus`, read by the
 * status control and Book setup → Online), and the toasts that say what is
 * new and what waits for the author's choice (made in Book setup → Online).
 *
 * Host coupling is injected so this stays testable with fakes and PWA-clean
 * (§8). `SyncOutcome` / `ProjectRemoteDiagnosis` / `FileChoice` are type-only
 * imports — ZERO `node:*` / lib value imports.
 */

import type { SyncOutcome } from "../api";
import type { LastBackup } from "../backup-state";
import type { FileChoice, ProjectRemoteDiagnosis, SyncState, SyncStatus } from "../platform/contract";

/** Minimal toast surface the controller drives. */
interface SyncToast {
  success(message: string): void;
  info?(message: string): void;
  error(message: string): void;
  /**
   * A toast with an optional action button, and an optional `key`: a toast with
   * the same key is replaced in place instead of stacking.
   */
  show?(
    message: string,
    type?: "info" | "success" | "error",
    duration?: number,
    action?: { label: string; onClick: () => void },
    key?: string,
  ): void;
  /** Take away the toast with this key, if it is still up. */
  dismissKey?(key: string): void;
}

/** One outcome toast per author action, and one for "new changes online": a newer one replaces the older. */
const OUTCOME_KEY = "sync-outcome";
const NEW_ONLINE_KEY = "new-online";
/** The prompt for the Main draft's new work, on another draft (#524). */
const NEW_MAIN_KEY = "new-main-draft";
/** The prompt for files that wait for the author's choice, whichever pass found them. */
const CHOOSE_KEY = "choose-files";
/** Prompts that say what the Online tab shows: opening it answers them. */
export const ONLINE_PROMPTS = [NEW_ONLINE_KEY, NEW_MAIN_KEY, CHOOSE_KEY];

/** A host `syncing` this soon after the instant local answer is the pass that confirms it, not news. */
export const LOCAL_ANSWER_QUIET_MS = 3000;

/** How often to look for new online changes while automatic backup is off. */
export const UPDATE_CHECK_INTERVAL_MS = 5 * 60_000;

export interface SyncControllerDeps {
  /** Host round-trip: a full pass (get the latest, then send) for the given project dir, with what the author chose. */
  syncChanges: (dir: string, choices?: FileChoice[]) => Promise<SyncOutcome>;
  /** Host round-trip: "Get latest", the same pass with `push: false`: fetch and merge, never send. */
  getLatest: (dir: string, choices?: FileChoice[]) => Promise<SyncOutcome>;
  /** Host round-trip: has the book's open revision moved online? (reads refs only; never throws) */
  checkUpdates: (dir: string) => Promise<{ available: boolean; mainDraftMoved?: boolean; reason?: string; host?: string }>;
  /** Host round-trip: how many versions the online Main draft has that the open draft has not, after an online check (#524). */
  mainDraftAhead?: (dir: string) => Promise<number>;
  /** Host round-trip: "Repair the online copy" for the given project dir. */
  repair: (dir: string) => Promise<{ outcome: SyncOutcome; restoredFiles: string[]; movedGitTo?: string }>;
  /** Host round-trip: diagnose the project's remote (protocol/credential/provider). */
  diagnose: (dir: string) => Promise<ProjectRemoteDiagnosis>;
  /** The currently open project dir, or null when none is open. */
  currentDir: () => string | null;
  /** The live toast surface, or null when unavailable. */
  toast: () => SyncToast | null;
  /** Backing up completed: toast.success + history refresh + optional reconcile (in the component). */
  onSyncCompleted: (mergedRemoteChanges: boolean, filesChanged: boolean, quiet?: boolean) => void;
  /** Remote changes landed on disk: buffer reconcile + re-lint (in the component). */
  onFilesChanged: () => void;
  /** Settings → Saving "Back up online automatically". Decides whether a
   *  failure toast may promise an automatic retry. Defaults to on. */
  autoBackup?: () => boolean;
  /** Host round-trip: the status the host last kept for a book, read when the book opens
   *  (the push stream has no replay). */
  getStatus?: (dir: string) => Promise<SyncStatus | null>;
  /** Readers only get the latest, on their own and without a word. Defaults to an author. */
  isReader?: () => boolean;
  /** Open the Online tab, where the author chooses what to keep. */
  onChoose?: () => void;
  /** Open what the online Main draft has that this draft has not, to bring it in (#524). */
  onReviewMainDraft?: () => void;
}

/**
 * The outcome of the last MANUAL pass (Sync, Back up now, Get latest), in the ambient status
 * vocabulary. Manual passes bypass the host orchestrator (the only emitter
 * of sync:status), so `backup` reads this to learn what a manual backup just did.
 */
export interface ManualBackup {
  dir: string;
  state: SyncState | "not-found";
  /** ISO time the attempt finished. */
  at: string;
  /** `github` when the online copy is on GitHub (kept so the "Sign in again" secondary still shows). */
  host?: string;
  /** Files waiting for the author's choice. */
  decide?: number;
}

/** A state that is a problem to fix, not an answer: a later good check or a sign-in clears it. */
const FAILURE_STATES: ReadonlySet<string> = new Set(["offline", "auth", "not-found"]);

/** The newest status event the host sent for a book, and when it arrived. */
interface StreamedStatus extends LastBackup {
  dir: string;
  seenAt: number;
}

/** A pass's outcome in the ambient status vocabulary the status control reads. */
function outcomeState(outcome: SyncOutcome): SyncState | "not-found" {
  // The host reports an online copy that is gone as "not-found" (it was "auth" before).
  if ((outcome.status as string) === "not-found") return "not-found";
  if (outcome.status === "synced" || outcome.status === "up-to-date") {
    // A Get latest pass leaves this computer's own versions unsent.
    return outcome.status === "up-to-date" && outcome.pushDeferred ? "unsent" : "synced";
  }
  // Nothing was combined or sent: this computer's versions still wait.
  if (outcome.status === "needs-choice") return "unsent";
  return outcome.status === "auth" || outcome.status === "offline" ? outcome.status : "error";
}

const NOT_SIGNED_IN = "Not signed in to the online copy. Sign in to keep sending changes.";
const OFFLINE = "Couldn't reach the online copy. Check your internet connection, or try again later.";

export class SyncController {
  // ── Public rune state (read by the template; mutated only via methods) ──────
  /** The remote diagnosis for the open project, or null before/while unknown. */
  syncDiag = $state<ProjectRemoteDiagnosis | null>(null);
  /** True while a manual force-sync is in flight (guards re-entry). */
  forceSyncing = $state(false);
  /** The last manual backup's outcome, or null before any this session. */
  lastManual = $state<ManualBackup | null>(null);
  /** True while a manual "Get latest" is in flight. */
  gettingLatest = $state(false);
  /** The online copy has changes this one has not got (last check said so). */
  updatesAvailable = $state(false);
  /** On a draft other than the Main draft: versions the online Main draft has that this draft has not (#524). */
  mainDraftAhead = $state(0);
  /** The newest status event for a book: the host's stream, seeded with what it kept when the book opened. */
  private streamed = $state<StreamedStatus | null>(null);
  /** The book whose online changes this session has checked for at least once (manual mode's first real answer). */
  checkedDir = $state<string | null>(null);
  /** When a pass last wrote files into the book (the host's or a manual one), so the editor's reload after it stays quiet. */
  private filesWrittenAt = 0;
  /** When the host's own pass last said "syncing" and has not yet sent its final status (0 = none running). */
  private hostPassStartedAt = 0;
  /** True while a pass is running, or just wrote files: a reload then is that pass's own doing. */
  get passTouchedFiles(): boolean {
    const hostPass = this.hostPassStartedAt > 0 && Date.now() - this.hostPassStartedAt < 120_000;
    return this.forceSyncing || this.gettingLatest || hostPass || Date.now() - this.filesWrittenAt < 10_000;
  }
  /** A pass wrote files into the book (called for the host's own passes too). */
  noteFilesWritten(): void {
    this.filesWrittenAt = Date.now();
  }
  /** The book's automatic versions keep failing (a `source: "versions"` status) until a backup pass succeeds. */
  private versionsProblemOf = $state<{ dir: string; message: string | null } | null>(null);
  /** The newest operation log the host named for a book ("Technical details" in Version history). */
  private logOf = $state<{ dir: string; path: string } | null>(null);
  private deps: SyncControllerDeps;

  constructor(deps: SyncControllerDeps) {
    this.deps = deps;
  }

  /** What the open book's online copy last did: the newer of the host's stream and the last manual pass. */
  get backup(): LastBackup | null {
    const dir = this.deps.currentDir();
    const s = this.streamed?.dir === dir ? this.streamed : null;
    const m = this.lastManual?.dir === dir ? this.lastManual : null;
    if (m && (!s || Date.parse(m.at) >= s.seenAt)) return { state: m.state, lastSyncAt: m.at, ...(m.host ? { host: m.host } : {}), ...(m.decide ? { decide: m.decide } : {}) };
    // The host's status may not carry a time (none has run in its session): a manual pass that backed up can
    // (a failed one has no backup time to lend).
    if (s && !s.lastSyncAt && m?.state === "synced") return { ...s, lastSyncAt: m.at };
    return s;
  }

  /** Why the open book's automatic versions need attention, or null when they do not. */
  get versionsProblem(): { message: string | null } | null {
    return this.versionsProblemOf?.dir === this.deps.currentDir() ? this.versionsProblemOf : null;
  }

  /** The open book's newest operation log, once the host has named one. */
  get logFile(): string | null {
    return this.logOf?.dir === this.deps.currentDir() ? this.logOf.path : null;
  }

  /** One status event from the host's stream (`SyncStatus`), for the open book only. */
  applyStatus(status: SyncStatus): void {
    if (status.projectDir !== this.deps.currentDir()) return;
    if (status.logFile) this.logOf = { dir: status.projectDir, path: status.logFile };
    if (status.source === "versions") {
      // Not a backing-up state: leave that alone.
      this.versionsProblemOf = { dir: status.projectDir, message: status.message ?? null };
      return;
    }
    // WP-C's fields, all optional: absent from an older host.
    const extra = status as unknown as { ahead?: number; behind?: boolean; fromMain?: number; decide?: number; source?: string; reason?: string; host?: string };
    // The first network pass right after an instant local "Backed up" usually just confirms it:
    // keep the answer on screen instead of flashing "Backing up…" (the pass's own result replaces it).
    // Only a `syncing` that comes straight after it (the orchestrator's first pass starts about a second
    // after open): a later one is a real pass, and a real push must show.
    // The host's pass may pull changes and reload the editor before its final status arrives: note it
    // running before the guard below can return, and clear it on the terminal status.
    this.hostPassStartedAt = status.state === "syncing" ? Date.now() : 0;
    const prev = this.streamed;
    if (
      status.state === "syncing" &&
      prev?.dir === status.projectDir &&
      prev.local &&
      prev.state === "synced" &&
      Date.now() - prev.seenAt < LOCAL_ANSWER_QUIET_MS
    ) {
      return;
    }
    this.streamed = {
      dir: status.projectDir,
      state: status.state,
      lastSyncAt: status.lastSyncAt,
      message: status.message,
      seenAt: Date.now(),
      ...(typeof extra.ahead === "number" ? { ahead: extra.ahead } : {}),
      ...(typeof extra.behind === "boolean" ? { behind: extra.behind } : {}),
      ...(typeof extra.decide === "number" ? { decide: extra.decide } : {}),
      ...(extra.source === "local" ? { local: true } : {}),
      ...(typeof extra.reason === "string" ? { reason: extra.reason } : {}),
      ...(typeof extra.host === "string" ? { host: extra.host } : {}),
    };
    // The host knows the online copy has moved on (or has not): keep the status's cue in step.
    if (typeof extra.behind === "boolean") this.updatesAvailable = extra.behind;
    if (typeof extra.fromMain === "number") this.noteMainDraft(extra.fromMain);
    if ((status.state === "synced" || status.state === "unsent") && status.source !== "local") {
      // A finished pass makes a version first, so it also proves the automatic versions work again.
      this.versionsProblemOf = null;
      this.noteChoices(extra.decide ?? 0);
    }
  }

  /** The stream has no replay: read what the host kept for a book that just opened, unless a live event beat it. */
  private async seedStatus(dir: string): Promise<void> {
    const kept = await this.deps.getStatus?.(dir).catch(() => null);
    if (kept && this.streamed?.dir !== dir) this.applyStatus(kept);
  }

  async refreshSyncDiag(dir: string): Promise<void> {
    this.updatesAvailable = false;
    if (this.checkedDir !== dir) this.checkedDir = null;
    if (this.streamed?.dir !== dir) this.choicesNoted = 0;
    if (this.streamed?.dir !== dir) void this.seedStatus(dir);
    // A sign-in that was just saved answers a "didn't accept the saved sign-in".
    else if (this.streamed.state === "auth" || this.streamed.state === "connect") this.streamed = null;
    if (this.lastManual?.dir === dir && this.lastManual.state === "auth") this.lastManual = null;
    try {
      const diag = await this.deps.diagnose(dir);
      // Project may have changed while the diagnosis was in flight.
      if (this.deps.currentDir() !== dir) return;
      this.syncDiag = diag;
      void this.checkForUpdates();
    } catch {
      this.syncDiag = null;
    }
  }

  /**
   * Look for changes online the author has not got, and prompt once per
   * discovery. Only while automatic backing up is off (it gets them on its own
   * every few minutes), only for a book that can back up, and never for a
   * reader (who gets them quietly either way). Quiet on every failure: the
   * next check, or the author's own Get latest or Sync, tries again.
   */
  async checkForUpdates(): Promise<void> {
    const dir = this.deps.currentDir();
    if (!dir || !this.syncDiag?.canSync || (this.deps.autoBackup?.() ?? true) || this.deps.isReader?.()) return;
    if (this.forceSyncing || this.gettingLatest) return;
    let result: { available: boolean; mainDraftMoved?: boolean; reason?: string; host?: string };
    try {
      result = await this.deps.checkUpdates(dir);
    } catch {
      return;
    }
    if (this.deps.currentDir() !== dir) return;
    // Any answer is an answer: record it, so the bar stops saying "Checking online…". An offline or
    // rejected check is also the online copy's latest word, in place of an older local one.
    this.checkedDir = dir;
    if (result.reason === "offline" || result.reason === "auth" || result.reason === "not-found") {
      this.recordManual(dir, result.reason, result.host);
      return;
    }
    if (result.reason) return;
    // A good answer: an earlier "offline" or "can't find" from a check no longer holds.
    if (this.lastManual?.dir === dir && FAILURE_STATES.has(this.lastManual.state)) this.lastManual = null;
    const discovered = result.available && !this.updatesAvailable;
    this.updatesAvailable = result.available;
    if (!result.available) this.deps.toast()?.dismissKey?.(NEW_ONLINE_KEY);
    if (discovered) {
      const t = this.deps.toast();
      const message = "New changes are online for this book.";
      if (t?.show) t.show(message, "info", 0, { label: "Get latest", onClick: () => void this.handleGetLatest() }, NEW_ONLINE_KEY);
      else t?.info?.(`${message} Click the status at the bottom left to get them.`);
    }
    // On another draft, the same check looks at the Main draft (#524): when it has
    // moved, one online check counts what it has that this draft has not.
    if (result.mainDraftMoved && this.deps.mainDraftAhead) {
      const count = await this.deps.mainDraftAhead(dir).catch(() => null);
      if (count !== null && this.deps.currentDir() === dir) this.noteMainDraft(count);
    }
  }

  /**
   * What the online Main draft has that the open draft has not (#524): prompt
   * once when it grows, as "New changes are online" does on the Main draft,
   * and drop the prompt once nothing is waiting. Never for a reader.
   */
  private noteMainDraft(count: number): void {
    const discovered = count > this.mainDraftAhead;
    this.mainDraftAhead = count;
    const t = this.deps.toast();
    if (count === 0) {
      t?.dismissKey?.(NEW_MAIN_KEY);
      return;
    }
    if (!discovered || this.deps.isReader?.()) return;
    const message = `The Main draft has ${count} ${count === 1 ? "change" : "changes"} this draft doesn't have yet.`;
    if (t?.show) t.show(message, "info", 0, this.deps.onReviewMainDraft && { label: "Bring them in", onClick: this.deps.onReviewMainDraft }, NEW_MAIN_KEY);
    else t?.info?.(message);
  }

  /** The files the prompt on screen is about, for `noteChoices`. */
  private choicesNoted = 0;

  /**
   * Files changed in the same place here and online: nothing is combined or
   * sent until the author chooses. Said once, and again only when more join
   * them (every automatic pass finds them anew); taken away once none wait.
   */
  private noteChoices(count: number): void {
    const more = count > this.choicesNoted;
    this.choicesNoted = count;
    const t = this.deps.toast();
    if (count === 0) t?.dismissKey?.(CHOOSE_KEY);
    if (!more || this.deps.isReader?.()) return;
    const message = `${count === 1 ? "1 file" : `${count} files`} changed in the same place here and online. Choose what to keep.`;
    if (t?.show) t.show(message, "info", 0, this.deps.onChoose && { label: "Choose", onClick: this.deps.onChoose }, CHOOSE_KEY);
    else t?.info?.(message);
  }

  /**
   * Check now, then every UPDATE_CHECK_INTERVAL_MS and whenever the window
   * comes back into focus. Returns the cleanup.
   */
  watchForUpdates(win: Pick<Window, "addEventListener" | "removeEventListener"> = window): () => void {
    const check = () => void this.checkForUpdates();
    const timer = setInterval(check, UPDATE_CHECK_INTERVAL_MS);
    win.addEventListener("focus", check);
    return () => {
      clearInterval(timer);
      win.removeEventListener("focus", check);
    };
  }

  /**
   * The outcome toast for an author action. One at a time: a newer outcome
   * replaces the last instead of stacking (a toast surface without `show`
   * falls back to its plain methods).
   */
  private notify(kind: "success" | "info" | "error", message: string, action?: { label: string; onClick: () => void }): void {
    const t = this.deps.toast();
    if (!t) return;
    if (t.show) t.show(message, kind, undefined, action, OUTCOME_KEY);
    else if (kind === "success") t.success(message);
    else if (kind === "info") (t.info ?? t.success).call(t, message);
    else t.error(message);
  }

  /** A pass finished fine: the "new changes online" prompt is stale now. */
  private clearNewOnline(): void {
    this.deps.toast()?.dismissKey?.(NEW_ONLINE_KEY);
  }

  /**
   * "Get latest": bring in the online changes without sending anything back.
   * The lib's own pass with `push: false` (the one PDF export uses): edits not
   * in a version yet are kept (it saves a version first when it has something
   * to combine). `choices`: what the author picked on the Online tab.
   */
  async handleGetLatest(choices?: FileChoice[]): Promise<void> {
    const dir = this.deps.currentDir();
    if (!dir || this.gettingLatest || this.forceSyncing) return;
    this.gettingLatest = true;
    const failed = "Couldn't get the latest changes. Your work is saved on this computer — try again when you're ready.";
    try {
      const outcome = await this.deps.getLatest(dir, choices);
      if (this.deps.currentDir() !== dir) return;
      if (outcome.filesChanged) this.filesChanged();
      if (outcome.status === "synced" || outcome.status === "up-to-date") {
        this.arrived(dir, outcome);
        if (outcome.filesChanged) this.notify("success", "Got the changes from the online copy.");
        else this.notify("info", "Already up to date — nothing new online.");
      } else if (outcome.status === "needs-choice") {
        this.waitForChoices(dir, outcome.files.length);
      } else if (outcome.status === "auth") {
        this.notify("error", NOT_SIGNED_IN);
      } else if (outcome.status === "offline") {
        this.notify("info", OFFLINE);
      } else {
        this.notify("error", outcome.message || failed);
      }
    } catch {
      this.notify("error", failed);
    } finally {
        if (this.deps.currentDir() === dir) this.gettingLatest = false;
    }
  }

  /** A pass brought in everything that is online: nothing is new there, and nothing waits for a choice. */
  private arrived(dir: string, outcome: SyncOutcome): void {
    this.updatesAvailable = false;
    this.clearNewOnline();
    this.noteChoices(0);
    this.recordManual(dir, outcomeState(outcome));
  }

  /** A pass found files only the author can settle: the status says so until they do. */
  private waitForChoices(dir: string, files: number): void {
    this.recordManual(dir, "unsent", undefined, files);
    // They asked for this pass, so they are told even when the prompt was up before.
    this.choicesNoted = 0;
    this.noteChoices(files);
  }

  /**
   * Send now: get the latest changes from the online copy, then send this
   * computer's. One full pass, the same syncChanges() path the
   * auto-orchestrator uses, whatever "Send changes automatically" says.
   * Only offered when the project canSync (StatusBar's showManualSync, the
   * Online tab's ready state). `choices`: as in {@link handleGetLatest}.
   */
  async handleForceSync(choices?: FileChoice[]): Promise<void> {
    const dir = this.deps.currentDir();
    if (!dir || this.forceSyncing || this.gettingLatest) return;
    this.forceSyncing = true;
    const retry = (this.deps.autoBackup?.() ?? true)
      ? "we'll try again later."
      : "try again when you're ready.";
    const failed = `Couldn't finish sending. Your work is saved on this computer — ${retry}`;
    try {
      const outcome = await this.deps.syncChanges(dir, choices);
      if (this.deps.currentDir() !== dir) return; // Project switched mid-sync.
      if (outcome.status === "synced") {
        this.arrived(dir, outcome);
        this.completed(outcome.mergedRemoteChanges, outcome.filesChanged === true, false);
        return;
      }
      if (outcome.status === "up-to-date") {
        this.arrived(dir, outcome);
        if (outcome.filesChanged) this.completed(false, true, false);
        else this.notify("info", "Already up to date — nothing new to send.");
        return;
      }
      if (outcome.filesChanged) this.filesChanged();
      if (outcome.status === "needs-choice") return this.waitForChoices(dir, outcome.files.length);
      this.recordManual(dir, outcomeState(outcome));
      if (outcome.status === "auth") {
        this.notify("error", NOT_SIGNED_IN);
      } else if (outcome.status === "offline") {
        this.notify("info", OFFLINE);
      } else {
        // Error state. The lib's error-arm messages are ALL authored writer
        // copy (the MSG_* constants or an authored generic — transport.ts
        // failureOutcome; never raw git text), and some carry the actual fix
        // ("Check the book's online address"), so show them. The fixed
        // fallback covers an empty message and keeps stating what remains
        // safe (a failure must state what remains safe).
        this.notify("error", outcome.message || failed);
      }
    } catch {
      if (this.deps.currentDir() === dir) this.recordManual(dir, "error");
      this.notify("error", failed);
    } finally {
        if (this.deps.currentDir() === dir) this.forceSyncing = false;
    }
  }

  private filesChanged(): void {
    this.noteFilesWritten();
    this.deps.onFilesChanged();
  }

  private completed(merged: boolean, filesChanged: boolean, quiet: boolean): void {
    if (filesChanged) this.noteFilesWritten();
    this.deps.onSyncCompleted(merged, filesChanged, quiet);
  }

  private recordManual(dir: string, state: SyncState | "not-found", host?: string, decide?: number): void {
    this.lastManual = { dir, state, at: new Date().toISOString(), ...(host ? { host } : {}), ...(decide ? { decide } : {}) };
  }

  /**
   * "Repair the online copy" (lib remote-auth/repair.ts): one fixed sequence,
   * no diagnosis. Re-entry is guarded by the Online copy tab's own "running" phase.
   */
  /** Resolves with the folder the old history was set aside in (for "Show in folder"), when the repair finished. */
  async handleRepair(): Promise<string | null> {
    const dir = this.deps.currentDir();
    if (!dir || this.forceSyncing) return null;
    const failed = "The repair didn't finish. Your work is saved on this computer — see Troubleshooting → Logs for details.";
    try {
      const { outcome, restoredFiles, movedGitTo } = await this.deps.repair(dir);
      if (this.deps.currentDir() !== dir) return null;
      const state = outcomeState(outcome);
      this.recordManual(dir, state);
      if (state !== "synced") {
        this.notify("error", outcome.message || failed);
        return null;
      }
      const n = restoredFiles.length;
      this.clearNewOnline();
      this.notify(
        "success",
        n > 0
          ? `Online copy repaired, and ${n} file${n === 1 ? "" : "s"} only the online copy had ${n === 1 ? "is" : "are"} back.`
          : "Online copy repaired. Your book is online.",
      );
      // The repair's own toast above is the one message: no second "Backed up".
      this.completed(true, n > 0 || outcome.filesChanged === true, true);
      return movedGitTo ?? null;
    } catch {
      if (this.deps.currentDir() === dir) this.recordManual(dir, "error");
      this.notify("error", failed);
      return null;
    }
  }
}
