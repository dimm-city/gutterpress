/**
 * auto-sync/orchestrator.ts — the automatic-sync state machine, as an
 * injectable, unit-testable class.
 *
 * Every external touch-point — the lib, the credential/token store, settings,
 * the status emit, the clock, the watched-dir guard, and the operation-log
 * path — is INJECTED via `deps`, so tests drive it with fakes.
 *
 * Sync ALWAYS converges, so there is no conflict latch or per-kind recovery
 * routing. The class owns:
 *
 *   - the single-flight + runAgain guards and the periodic safety interval;
 *   - the PUSH CADENCE gate: every tick calls
 *     `lib.syncProject`, but only a tick whose push window
 *     (AUTO_SYNC_PUSH_INTERVAL_MINUTES) has elapsed passes `push: true` —
 *     the rest run pull-merge-only passes, so remote work keeps arriving
 *     every ~2 minutes while local work uploads in quiet ~15-minute batches
 *     plus one final pass on project close/app exit (runExitPush);
 *   - READERS (`workspace.role === "reader"`): they always get the latest on
 *     the default cadence, whatever "Back up online automatically" says, and
 *     never send — no push window, no exit pass. Their events still emit (the
 *     renderer reloads on `filesChanged`); the UI shows them nothing;
 *   - outcome → ambient status mapping (no conflict arm; the converge
 *     report — combinedFiles/keptBothFiles — rides on the payload; "synced"
 *     only when nothing is left to send, "unsent" when versions wait);
 *   - the same "unsent"/"synced" report, from refs alone, for a book whose
 *     automatic backing up is off (`reportUnsent`).
 *
 * Node/lib-side ONLY — never imported by the renderer.
 */

import { operationLogSlug } from "../recovery-paths";
import { gitIdentityFrom, type GitIdentityArgs, type GitIdentitySettings } from "../git-identity";
import type { WorkspaceRole } from "../../src/lib/platform/shared-types";
import type { KeptBothFile, SyncOutcome, TokenStore } from "gutterpress";

type LibModule = typeof import("gutterpress");

/** The `versionHistory` slice of AppSettings that the auto-sync policy reads.
 *  Derived from the lib's own delay-policy signature so it stays decoupled
 *  from main.ts's full AppSettings shape yet satisfies the callee. */
type VersionHistorySettings = NonNullable<Parameters<LibModule["autoSyncDelayMs"]>[0]>;

/**
 * Prompt-pull delay after a project opens — about a second (the book is
 * rendered and the immediate local status has been shown by then), NOT
 * coupled to the (much longer) snapshot debounce.
 */
export const AUTO_SYNC_OPEN_DELAY_MS = 1_000;

type Settings = Awaited<ReturnType<AutoSyncOrchestratorDeps["readSettings"]>>;

/** A reader only reads: the book is kept current for them, and never sent from here. */
const isReader = (settings: Settings): boolean => settings.workspace?.role === "reader";

/**
 * Per-project state for the auto-sync orchestrator. Keyed by projectDir.
 * NOT exported — external callers mutate this only through the orchestrator's
 * own methods (acquire/release/scheduleInitialSync), never by reaching into the bag.
 */
interface AutoSyncState {
  /** Periodic safety-sync interval handle. */
  intervalHandle: NodeJS.Timeout | null;
  /** True while syncProject is awaiting a network round-trip. */
  inFlight: boolean;
  /** Coalesce burst: run exactly one sync when the current one lands. */
  runAgain: boolean;
}

/**
 * Payload emitted on the `sync:status` channel. Must match the `SyncStatus`
 * shape in contract.ts EXACTLY — ElectronAdapter.onSyncStatus forwards the raw
 * push payload to the renderer typed as SyncStatus with no transform.
 */
export interface SyncStatusPayload {
  state:
    | "idle"
    | "syncing"
    // "synced" — the online copy has every version this computer has.
    | "synced"
    // "unsent" — the pass finished, but this computer has versions the online copy lacks.
    | "unsent"
    | "offline"
    | "auth"
    | "error"
    // "local" — a local-git project with NO usable remote (none, or SSH-only).
    | "local"
    // "connect" — the repo HAS an HTTPS remote but Gutterpress holds no usable
    // credential for it.
    | "connect";
  /** Absolute path of the project this status applies to. */
  projectDir: string;
  /**
   * ISO-8601 timestamp of the last completed sync attempt (success or failure),
   * or null when none has run in this session.
   */
  lastSyncAt: string | null;
  /** Plain-language outcome message — present on "error" when known. */
  message?: string;
  /** Operation log path — present on "error". */
  logFile?: string;
  /** "versions": the automatic-version safety net failed, not the online backup;
   *  "local" / "network": where an ordinary answer comes from (see below). */
  source?: "versions" | "local" | "network";
  /**
   * Where the answer comes from. "local": derived from refs on this computer
   * at open (instant; the network pass confirms it). "network": a pass just
   * finished. (`"versions"` above is the unrelated automatic-version failure.)
   */
  /** Why a status is an "error" the renderer can act on: the online copy's address answered "not found". */
  reason?: "not-found";
  /** With `reason: "not-found"`: the online copy is on GitHub. */
  host?: "github";
  /** With `reason: "not-found"` on GitHub: offering "Sign in again" / "Give access" can help. */
  canSignIn?: boolean;
  /** Versions on this computer the online copy lacks (the "unsent" count). */
  ahead?: number;
  /** The online copy, as last heard from, has versions this computer has not got. */
  behind?: boolean;
  /** On a draft other than the Main draft: versions the online Main draft has that this draft has not (#524). */
  fromMain?: number;
  /** Files that need the author's decision (combined with markers, or kept as a pair). */
  decide?: number;
  /** True when the completed sync changed files in the local worktree. */
  filesChanged?: boolean;
  /** Files whose text now holds BOTH versions inside git conflict markers. */
  combinedFiles?: string[];
  /** Files kept as a pair: ours at `path`, the online one at `onlinePath`. */
  keptBothFiles?: KeptBothFile[];
}

/** The last answer a pass gave for a book, kept between launches so the next open can show it at once. */
export interface LastKnownBackup {
  state: SyncStatusPayload["state"];
  /** ISO time the answer was given. */
  at: string;
  ahead?: number;
}

/** External touch-points injected into the orchestrator (all faked in tests). */
export interface AutoSyncOrchestratorDeps {
  /** Lazily load gutterpress. Cached by the caller. */
  loadLib: () => Promise<LibModule>;
  /** Credential store passed straight through to lib.syncProject / diagnosis. */
  tokenStore: TokenStore;
  /**
   * Read the live AppSettings. The auto-sync policy AND the author's configured
   * commit identity and role are re-checked on every run — `syncProject`
   * snapshots-first and can write merge commits, so those commits must carry
   * the same identity a manual "Save a version" does.
   */
  readSettings: () => Promise<
    { versionHistory: VersionHistorySettings; workspace?: { role: WorkspaceRole } } & GitIdentitySettings
  >;
  /** Emit a status event to the renderer (safe when no window exists). */
  emit: (payload: SyncStatusPayload) => void;
  /** Injectable clock (epoch ms). Real code passes `Date.now`; tests fake it. */
  now: () => number;
  /** The currently watched/open project dir, used to guard against switches. */
  getWatchedDir: () => string | null;
  /** Resolve the operation-log file path for a repo slug (project basename). */
  operationLogPath: (repoSlug: string) => string;
  /** The last network answer kept for `dir`, if any (read once at open). */
  readLastKnown?: (dir: string) => Promise<LastKnownBackup | null>;
  /** Forget the kept answer for `dir` (the online copy changed hands). */
  clearLastKnown?: (dir: string) => void;
  /** Keep the answer a network pass just gave (fire-and-forget; never throws). */
  saveLastKnown?: (dir: string, value: LastKnownBackup) => void;
}

export class AutoSyncOrchestrator {
  /** One orchestrator slot per directory (in practice 0 or 1 entries). */
  private readonly states = new Map<string, AutoSyncState>();
  /** Per-project last-sync timestamp, updated on every completed runAutoSync. */
  private readonly lastSyncAt = new Map<string, string | null>();
  /**
   * Per-project epoch-ms of the last COMPLETED push-enabled pass ("synced" or
   * "up-to-date" — either way local and remote agreed when it finished). No
   * entry = a push is due: the session's first tick pushes, which is what
   * delivers work an earlier session's exit pass could not send. Failed or
   * timed-out passes never set it, so the next 2-minute tick retries the push.
   */
  private readonly lastPushAt = new Map<string, number>();

  constructor(private readonly deps: AutoSyncOrchestratorDeps) {}

  /** True when this tick should also push: no completed push-enabled pass yet,
   *  or the push window has elapsed since the last one. */
  private isPushDue(dir: string, lib: LibModule): boolean {
    const last = this.lastPushAt.get(dir);
    if (last === undefined) return true;
    return this.deps.now() - last >= lib.AUTO_SYNC_PUSH_INTERVAL_MINUTES * 60_000;
  }

  private nowIso(): string {
    return new Date(this.deps.now()).toISOString();
  }

  /**
   * The tick interval under the live settings, or null when nothing runs by
   * itself. Readers always get the latest on the default cadence, whatever
   * "Back up online automatically" says.
   */
  private cadenceMs(lib: LibModule, settings: Settings): number | null {
    return lib.autoSyncDelayMs(isReader(settings) ? undefined : settings.versionHistory);
  }

  // ── State accessors ─────────────────────────────────────────────────────────

  getOrCreateState(dir: string): AutoSyncState {
    let s = this.states.get(dir);
    if (!s) {
      s = {
        intervalHandle: null,
        inFlight: false,
        runAgain: false,
      };
      this.states.set(dir, s);
    }
    return s;
  }

  getState(dir: string): AutoSyncState | undefined {
    return this.states.get(dir);
  }

  hasState(dir: string): boolean {
    return this.states.has(dir);
  }

  getLastSyncAt(dir: string): string | null {
    return this.lastSyncAt.get(dir) ?? null;
  }

  setLastSyncAt(dir: string, iso: string | null): void {
    this.lastSyncAt.set(dir, iso);
  }

  // ── External single-flight lock surface ─────────────────────────────────────

  /** Attempt to acquire the single-flight lock for `dir`. Returns false (doing
   *  nothing else) if a sync is already in flight. Never throws. */
  acquire(dir: string): boolean {
    const state = this.getOrCreateState(dir);
    if (state.inFlight) return false;
    state.inFlight = true;
    return true;
  }

  /** Release the single-flight lock for `dir`. No-op if `dir` has no tracked
   *  state (never creates one just to release it). */
  release(dir: string): void {
    const state = this.states.get(dir);
    if (state) state.inFlight = false;
  }

  // ── Timer management ────────────────────────────────────────────────────────

  /** Cancel the periodic safety-sync interval for `dir`. */
  cancelTimer(dir: string): void {
    const state = this.states.get(dir);
    if (!state) return;
    if (state.intervalHandle) {
      clearInterval(state.intervalHandle);
      state.intervalHandle = null;
    }
  }

  /**
   * Cancel ALL auto-sync activity for ALL tracked dirs. Called on project
   * switch/close so stale timers don't fire after the watcher has moved on.
   */
  cancelAll(): void {
    for (const dir of this.states.keys()) {
      this.cancelTimer(dir);
    }
    this.states.clear();
  }

  /**
   * Start the periodic safety-sync interval for `dir` (idempotent — no-op if
   * it's already running). Pulls/pushes every `autoSyncMinutes` (default 2 min)
   * so incoming changes arrive even when the author never edits anything.
   */
  async armInterval(dir: string): Promise<void> {
    try {
      const [lib, settings] = await Promise.all([this.deps.loadLib(), this.deps.readSettings()]);
      if (this.deps.getWatchedDir() !== dir) return; // project switched while awaiting
      const periodicMs = this.cadenceMs(lib, settings);
      if (periodicMs === null) return; // auto-sync disabled
      const state = this.getOrCreateState(dir);
      if (!state.intervalHandle) {
        state.intervalHandle = setInterval(() => {
          void this.run(dir);
        }, periodicMs);
        if (typeof state.intervalHandle.unref === "function") state.intervalHandle.unref();
      }
    } catch (e) {
      console.warn("[auto-sync] armAutoSyncInterval failed (non-fatal):", e);
    }
  }

  /**
   * Public "an edit happened" trigger: ensure the periodic safety interval is
   * running (idempotent). Fire-and-forget.
   *
   * There is deliberately NO file-change debounce. One keyed to the snapshot
   * delay (`autoSnapshotDelayMs + 30 s` — 10.5 min at defaults) would sit
   * under an interval that already ticks every `autoSyncMinutes` (2 min at
   * defaults) for as long as the project is open, so it could never cause a
   * sync the interval had not already caused. Raising `autoSyncMinutes` past 10.5 min
   * is the only way it would fire first, and that is a writer explicitly
   * asking to sync LESS often.
   */
  schedule(dir: string): void {
    void this.armInterval(dir);
  }

  // ── The single-flight sync engine ───────────────────────────────────────────

  /**
   * Execute one auto-sync for `dir`. This is the ONLY place auto-sync calls the
   * network — always via `lib.syncProject`. Maps the SyncOutcome to an ambient
   * status and emits it to the renderer.
   */
  async run(dir: string): Promise<void> {
    const state = this.getOrCreateState(dir);

    // Single-flight guard: if already in flight, arm the runAgain flag so we
    // run exactly once more after it completes.
    if (state.inFlight) {
      state.runAgain = true;
      return;
    }

    // Claim the single-flight slot NOW, synchronously, before the first await
    // (TOCTOU guard). Every "don't sync this time" exit below must
    // releaseFlight() so the slot is never stuck true.
    state.inFlight = true;
    const releaseFlight = (): void => {
      state.inFlight = false;
      if (state.runAgain) {
        state.runAgain = false;
        void this.run(dir);
      }
    };

    // Re-check live policy every run so a settings change applies immediately.
    let lib!: LibModule;
    let repoRoot = dir;
    let identity: GitIdentityArgs = {};
    let reader = false;
    try {
      const [loadedLib, settings] = await Promise.all([this.deps.loadLib(), this.deps.readSettings()]);
      lib = loadedLib;
      identity = gitIdentityFrom(settings);
      reader = isReader(settings);

      if (this.deps.getWatchedDir() !== dir) return releaseFlight();
      if (this.cadenceMs(lib, settings) === null) {
        // Nothing runs by itself, but the status can still say whether versions are waiting.
        releaseFlight();
        void this.reportUnsent(dir);
        return;
      }

      // Gate: local git folder + HTTPS remote + stored credential.
      const gate = await this.syncGate(lib, dir);
      if (!gate) return releaseFlight();
      repoRoot = gate.repoRoot;
    } catch (probeErr) {
      releaseFlight();
      throw probeErr;
    }

    this.deps.emit({ state: "syncing", projectDir: dir, lastSyncAt: this.getLastSyncAt(dir) });

    const logFile = this.deps.operationLogPath(operationLogSlug(repoRoot));

    // Push-cadence gate: every tick pulls (remote work keeps arriving
    // promptly); only a tick whose push window has elapsed also pushes. A
    // reader's ticks never do.
    const pushDue = !reader && this.isPushDue(dir, lib);

    let outcome: SyncOutcome;
    try {
      outcome = await lib.syncProject({
        projectDir: dir,
        tokenStore: this.deps.tokenStore,
        logFile,
        ...identity,
        push: pushDue,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(`[auto-sync] syncProject threw for ${dir}: ${msg}`);
      const now = this.nowIso();
      this.setLastSyncAt(dir, now);

      // Every throw is the same story for the writer: this sync didn't happen
      // and the work is still safely on disk. syncProject reports expected
      // failures through its outcome, so anything thrown here is unexpected —
      // a damaged history included. The status pill says so plainly and the
      // periodic timer keeps trying.
      this.deps.emit({ state: "error", projectDir: dir, lastSyncAt: now, logFile });
      releaseFlight();
      return;
    }

    state.inFlight = false;

    const completedAt = this.nowIso();
    this.setLastSyncAt(dir, completedAt);
    // A COMPLETED push-enabled pass resets the push window: "synced" pushed,
    // "up-to-date" verified there was nothing to push. Failures leave the
    // window armed so the next tick retries the push.
    if (pushDue && (outcome.status === "synced" || outcome.status === "up-to-date")) {
      this.lastPushAt.set(dir, this.deps.now());
    }

    // Map outcome → ambient status emit. There is no conflict arm — sync
    // always converges; the converge report rides on the payload.
    let payload: SyncStatusPayload;
    switch (outcome.status) {
      // "synced" means the online copy has every version this computer has: a
      // pass that sent them, or found nothing to send. A pull-merge-only pass
      // lands on `up-to-date` and, when it held the push (`pushDeferred`),
      // says "unsent" instead. It CAN also have combined files (both sides
      // moved), so the converge report is forwarded from either — keeping them
      // one arm is what stops the next field being added to only one of them.
      case "synced":
      case "up-to-date":
        payload = {
          state: outcome.status === "up-to-date" && outcome.pushDeferred ? "unsent" : "synced",
          projectDir: dir,
          lastSyncAt: completedAt,
          ...(outcome.filesChanged ? { filesChanged: true } : {}),
          ...(outcome.combinedFiles && outcome.combinedFiles.length > 0
            ? { combinedFiles: outcome.combinedFiles }
            : {}),
          ...(outcome.keptBothFiles && outcome.keptBothFiles.length > 0
            ? { keptBothFiles: outcome.keptBothFiles }
            : {}),
        };
        break;

      case "auth":
        payload = {
          state: "auth",
          projectDir: dir,
          lastSyncAt: completedAt,
          ...(outcome.filesChanged ? { filesChanged: true } : {}),
        };
        break;

      // The address answered "not found": say that, not "sign in again". The pill
      // shows it as an error carrying the plain-language message.
      case "not-found":
        payload = {
          state: "error",
          logFile,
          projectDir: dir,
          lastSyncAt: completedAt,
          message: outcome.message,
          // Machine-readable, so the renderer need not match the text. On GitHub
          // a 404 is often missing access, so a sign-in (or access) path is offered.
          reason: "not-found",
          ...(outcome.host ? { host: outcome.host, canSignIn: true } : {}),
          ...(outcome.filesChanged ? { filesChanged: true } : {}),
        };
        break;

      case "offline":
        payload = {
          state: "offline",
          projectDir: dir,
          lastSyncAt: completedAt,
          ...(outcome.filesChanged ? { filesChanged: true } : {}),
        };
        break;

      case "error":
      default:
        payload = {
          state: "error",
          logFile,
          projectDir: dir,
          lastSyncAt: completedAt,
          ...(outcome.message ? { message: outcome.message } : {}),
          ...(outcome.filesChanged ? { filesChanged: true } : {}),
        };
        break;
    }

    await this.emitPass(dir, lib, payload);

    // Single-flight follow-up: if a trigger fired while we were in-flight, run once.
    if (state.runAgain) {
      state.runAgain = false;
      void this.run(dir);
    }
  }

  /** The online copy changed hands (sign-in changed, disconnected): forget what was known about it. */
  forgetKnown(dir: string): void {
    this.lastSyncAt.delete(dir);
    this.deps.clearLastKnown?.(dir);
  }

  /**
   * Emit a finished pass's status with the contract extras (`source: "network"`,
   * the unsent count, whether the online copy is ahead, how many files need a
   * decision) and keep the answer for the next launch. The counts come from refs
   * on disk, so this adds no network time.
   */
  private async emitPass(dir: string, lib: LibModule, payload: SyncStatusPayload): Promise<void> {
    const full: SyncStatusPayload = { ...payload, source: "network" };
    if (payload.state === "synced" || payload.state === "unsent") {
      try {
        const local = await lib.localBackupStatus(dir, { countUnversioned: false });
        if (local) {
          if (payload.state === "unsent" && local.ahead > 0) full.ahead = local.ahead;
          if (local.behind) full.behind = true;
          // Always, after a pass: a 0 is what clears a prompt once the work is in (#524).
          full.fromMain = local.fromMain ?? 0;
        }
      } catch {
        // The counts are a nicety; the state itself stands.
      }
    }
    const decide = (payload.combinedFiles?.length ?? 0) + (payload.keptBothFiles?.length ?? 0);
    if (decide > 0) full.decide = decide;
    this.deps.emit(full);
    // Only a pass that reached the online copy updates what the next launch
    // shows; a failed one leaves the last good answer and its time alone.
    if (payload.lastSyncAt && (full.state === "synced" || full.state === "unsent")) {
      this.deps.saveLastKnown?.(dir, {
        state: full.state,
        at: payload.lastSyncAt,
        ...(full.ahead ? { ahead: full.ahead } : {}),
      });
    }
  }

  /**
   * The status a book shows the moment it opens, with no network: from refs on
   * disk, whether the online copy (as this computer last heard from it) has
   * every version here. The time shown is that of the last network answer kept
   * from an earlier launch, so the bar can say "Backed up 2 h ago" while the
   * pass at ~1 s confirms it. A book the sync engine will not sync (no online
   * copy, sign-in missing) is left to the preview controller's own emit.
   */
  async reportLocal(dir: string): Promise<void> {
    const payload = await this.localStatus(dir);
    if (payload) this.deps.emit(payload);
  }

  /**
   * The answer `reportLocal` would give, or null when there is none (a book
   * the sync engine will not sync, another book, a real answer already
   * exists, or nothing to compare and nothing kept). Also what the host
   * answers a renderer that asks before the first emit reached it.
   */
  async localStatus(dir: string): Promise<SyncStatusPayload | null> {
    try {
      const lib = await this.deps.loadLib();
      const kept = (await this.deps.readLastKnown?.(dir).catch(() => null)) ?? null;
      // At open the folder watcher may not have started yet (null); only a
      // different open book rules this one out.
      const watched = this.deps.getWatchedDir();
      if (watched !== null && watched !== dir) return null;
      if (!(await this.syncGate(lib, dir))) return null;
      // A real answer (a pass, or the unsent report) got here first: it is better.
      const superseded = (): boolean => Boolean(this.getState(dir)?.inFlight || this.lastSyncAt.get(dir));
      if (superseded()) return null;
      // A switch left part-way means the files are a mix: no honest answer from refs.
      if (await lib.unfinishedSwitchState(dir).catch(() => null)) return null;
      // `null` too on a detached or unborn HEAD: there is no revision to speak for.
      const local = await lib.localBackupStatus(dir);
      // The refs walk took time: a pass may have answered meanwhile.
      if (!local || superseded()) return null;
      return {
        state: local.state,
        projectDir: dir,
        lastSyncAt: kept?.at ?? null,
        source: "local",
        ...(local.state === "unsent" && local.ahead > 0 ? { ahead: local.ahead } : {}),
        ...(local.behind ? { behind: true } : {}),
        // At open nothing is known yet, so only news is worth saying (#524).
        ...(local.fromMain ? { fromMain: local.fromMain } : {}),
      };
    } catch {
      // The pass at ~1 s answers instead.
      return null;
    }
  }

  /**
   * "Can this project sync right now?" — the gate `run()` and `runExitPush()
   * must agree on. Kept in one place because the exit pass is the copy that
   * runs unwatched: a new source type or credential rule added to only one of
   * them would diverge silently.
   *
   * Passes the already-detected `source` to `diagnoseProjectRemote`, which
   * would otherwise re-run `detectProjectSource` itself.
   */
  private async syncGate(
    lib: LibModule,
    dir: string,
  ): Promise<{ repoRoot: string } | null> {
    const source = await lib.detectProjectSource(dir);
    if (source.type !== "local-git-folder") return null;
    const diag = await lib.diagnoseProjectRemote(dir, {
      source,
      tokenStore: this.deps.tokenStore,
    });
    if (!diag.canSync) return null;
    return { repoRoot: lib.repoRootForSource(source, dir) };
  }

  /**
   * The exit pass: one final PUSH-ENABLED sync at
   * the host's existing project-close/app-quit flush point, so work held back
   * by pull-only ticks goes online before the app goes away. Not `run()`:
   * that method is guarded on `dir` still being the watched project, and by
   * exit time the watcher has moved on (or is about to).
   *
   * - Respects the single-flight SYNCHRONOUSLY (main.ts calls this right
   *   before `cancelAll()` wipes the state bag): an in-flight tick and the
   *   exit pass never overlap — skip rather than wait, the next launch's
   *   first tick pushes whatever was pending.
   * - Runs to completion — never abandoned on a timer. Quitting while it
   *   wrote objects and refs is what left 0.11.6 repos with empty object
   *   files; the host waits for `lib.whenGitIdle()` before exiting. The
   *   network legs stay bounded by git-http's own idle/upload timeouts.
   * - No status emits: the pill has moved on with the project (or the window
   *   is gone); the operation log still records the pass.
   */
  async runExitPush(dir: string): Promise<void> {
    if (!this.acquire(dir)) return;
    try {
      const [lib, settings] = await Promise.all([this.deps.loadLib(), this.deps.readSettings()]);
      // Readers never send; with backing up off nothing is sent by itself.
      if (isReader(settings) || lib.autoSyncDelayMs(settings.versionHistory) === null) return;
      const gate = await this.syncGate(lib, dir);
      if (!gate) return;

      const logFile = this.deps.operationLogPath(operationLogSlug(gate.repoRoot));
      const outcome = await lib.syncProject({
        projectDir: dir,
        tokenStore: this.deps.tokenStore,
        logFile,
        ...gitIdentityFrom(settings),
        push: true,
      });
      if (outcome.status === "synced" || outcome.status === "up-to-date") {
        this.lastPushAt.set(dir, this.deps.now());
      } else {
        // Failed: whatever is unpushed stays safely local — and
        // clearing the window makes the next open's FIRST tick push it,
        // instead of waiting out the remainder of a 15-minute window.
        this.lastPushAt.delete(dir);
      }
    } catch {
      // syncProject reports expected failures via its outcome; a throw here is
      // unexpected (a damaged history, a probe failure). Either way: quit must
      // not hang on it.
      this.lastPushAt.delete(dir);
    } finally {
      this.release(dir);
    }
  }

  /**
   * With automatic backing up off no pass ever says whether versions are
   * waiting to go online, so look at the open revision's refs (no network) and
   * emit "unsent" or "synced". Called at open (the initial `run` lands here)
   * and whenever a version is saved or another revision is opened. With
   * passes running (backing up on, or a reader, who never sends) every pass
   * reports for itself, so this returns untouched; so it does for a book with
   * no usable online copy (the preview controller reports those) and while a
   * pass is in flight. `draftOpened`: another draft was just opened, so what
   * was last said is about the one left: it reports whoever else does, and
   * without the walk of the book's files, which are that draft's newest version.
   */
  async reportUnsent(dir: string, draftOpened = false): Promise<void> {
    try {
      const [lib, settings] = await Promise.all([this.deps.loadLib(), this.deps.readSettings()]);
      if (this.deps.getWatchedDir() !== dir || this.getState(dir)?.inFlight) return;
      if (!draftOpened && this.cadenceMs(lib, settings) !== null) return;
      if (!(await this.syncGate(lib, dir))) return;
      if (await lib.unfinishedSwitchState(dir).catch(() => null)) return;
      const local = await lib.localBackupStatus(dir, draftOpened ? { countUnversioned: false } : undefined);
      if (!local || this.getState(dir)?.inFlight) return;
      this.deps.emit({
        state: local.state,
        projectDir: dir,
        lastSyncAt: this.getLastSyncAt(dir),
        source: "local",
        ...(local.state === "unsent" && local.ahead > 0 ? { ahead: local.ahead } : {}),
        ...(local.behind ? { behind: true } : {}),
      });
    } catch {
      // The status simply stays as it was.
    }
  }

  /**
   * Arm a one-shot deferred `run(dir)` after `delayMs`, firing only if `dir` is
   * STILL the watched project when the timer expires. Unref'd so it never
   * blocks app quit.
   */
  private scheduleDeferredSync(dir: string, delayMs: number): void {
    const t = setTimeout(() => {
      if (this.deps.getWatchedDir() === dir) void this.run(dir);
    }, delayMs);
    if (typeof t.unref === "function") t.unref();
  }

  // ── Project open ────────────────────────────────────────────────────────────

  /**
   * Schedule the initial sync shortly after a project opens. Every project
   * type takes the same path — a damaged repo is not inspected here; if its
   * history is unreadable the sync itself reports that plainly.
   */
  scheduleInitialSync(dir: string): void {
    // The answer from refs on disk goes out at once; the network pass follows.
    void this.reportLocal(dir);
    this.scheduleDeferredSync(dir, AUTO_SYNC_OPEN_DELAY_MS);
  }
}
