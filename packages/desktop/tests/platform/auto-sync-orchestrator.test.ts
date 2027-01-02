import { expect, test } from "bun:test";
import {
  AUTO_SYNC_OPEN_DELAY_MS,
  AutoSyncOrchestrator,
  type AutoSyncOrchestratorDeps,
  type SyncStatusPayload,
} from "../../electron/auto-sync/orchestrator";

type LibModule = typeof import("gutterpress");

const DIR = "/book";

/** Wait for pending microtasks/timers to settle. */
const tick = () => new Promise((r) => setTimeout(r, 0));

/**
 * Poll until `pred()` holds, bounded by `timeoutMs`. Waits for the observable
 * effect of the orchestrator's REAL internal timers instead of sleeping a fixed
 * duration (which is fragile under full-suite concurrency).
 */
async function waitFor(pred: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = performance.now();
  while (!pred()) {
    if (performance.now() - start > timeoutMs) {
      throw new Error(`waitFor: condition not met within ${timeoutMs}ms`);
    }
    await new Promise((r) => setTimeout(r, 5));
  }
}

interface Harness {
  orch: AutoSyncOrchestrator;
  emitted: SyncStatusPayload[];
  /** Every answer handed to `saveLastKnown`. */
  saved: Array<[string, { state: string; at: string; ahead?: number }]>;
  /** The options every `localBackupStatus` call got. */
  localStatusCalls: Array<{ countUnversioned?: boolean } | undefined>;
  /** Every projectDir passed to lib.syncProject, in call order. */
  syncCalls: string[];
  /** Full args of every lib.syncProject call, in order. */
  syncArgs: unknown[];
  /** Advance the fake clock. */
  setClock: (ms: number) => void;
}

interface FakeLibOptions {
  /** The repo root the fake classification reports (a nested book's enclosing repo). */
  repoRoot?: string;
  /** The book's path relative to `repoRoot` ("" when the book IS the repo root). */
  subPath?: string;
  autoSyncDelayMs?: number | null;
  sourceType?: string;
  canSync?: boolean;
  /** Called per syncProject invocation; returns the SyncOutcome (or a promise). */
  syncProject?: (projectDir: string) => unknown;
  /** When set, diagnoseProjectRemote rejects with this — to exercise the
   *  probe-failure path in run() (code-review: must release the lock). */
  diagnoseThrows?: Error;
  /** The `gitIdentity` settings slice the orchestrator must honour. */
  gitIdentity?: { authorName?: string; authorEmail?: string };
  /** `workspace.role` in the settings (default "author"). */
  role?: "reader" | "author";
  /** The open revision `lib.listRevisions` reports (`null`: no list; a throw if omitted). */
  openRevision?: { where: "online" | "this-computer"; notBackedUp: boolean } | null;
  /** The watched project dir (default DIR). */
  watchedDir?: string;
  /** A switch left part-way (the fake `unfinishedSwitchState`). */
  unfinishedSwitch?: { message: string } | null;
  /** The online copy holds versions this computer lacks (the fake `localBackupStatus`). */
  behind?: boolean;
  /** On another draft: versions the online Main draft has that it lacks (the fake `localBackupStatus`, #524). */
  fromMain?: number;
  /** The last network answer kept from an earlier launch. */
  lastKnown?: { state: SyncStatusPayload["state"]; at: string; ahead?: number } | null;
}

function makeHarness(opts: FakeLibOptions = {}): Harness {
  const emitted: SyncStatusPayload[] = [];
  const syncCalls: string[] = [];
  const syncArgs: unknown[] = [];
  const saved: Array<[string, { state: string; at: string; ahead?: number }]> = [];
  const localStatusCalls: Array<{ countUnversioned?: boolean } | undefined> = [];
  let clock = 1_700_000_000_000;

  const lib = {
    // The real policy: no policy at all means the defaults (on, every 2 minutes).
    autoSyncDelayMs: (policy?: unknown) =>
      policy === undefined || opts.autoSyncDelayMs === undefined ? 120_000 : opts.autoSyncDelayMs,
    detectProjectSource: async () => ({
      type: opts.sourceType ?? "local-git-folder",
      // The real lib always reports the enclosing repo root for a
      // local-git-folder; the operation-log slug is derived from it.
      repoRoot: opts.repoRoot ?? DIR,
      subPath: opts.subPath ?? "",
    }),
    repoRootForSource: (source: { type?: string; repoRoot?: string }, fallbackDir: string) =>
      source?.type === "local-git-folder" ? source.repoRoot || fallbackDir : fallbackDir,
    diagnoseProjectRemote: async () => {
      if (opts.diagnoseThrows) throw opts.diagnoseThrows;
      return { canSync: opts.canSync ?? true };
    },
    syncProject: async (args: { projectDir: string }) => {
      const { projectDir } = args;
      syncCalls.push(projectDir);
      syncArgs.push(args);
      const r = opts.syncProject
        ? await opts.syncProject(projectDir)
        : { status: "synced" };
      return r;
    },
    listRevisions: async () =>
      opts.openRevision === null
        ? null
        : {
            current: "main",
            revisions: [
              { name: "other", current: false, where: "this-computer", notBackedUp: false },
              ...(opts.openRevision ? [{ name: "main", current: true, ...opts.openRevision }] : []),
            ],
          },
    unfinishedSwitchState: async () => opts.unfinishedSwitch ?? null,
    // The refs-only answer, derived from the same fake open revision.
    localBackupStatus: async (_dir: string, options?: { countUnversioned?: boolean }) => {
      localStatusCalls.push(options);
      const open = opts.openRevision;
      if (!open) return null;
      const main = opts.fromMain ? { fromMain: opts.fromMain } : {};
      if (open.where === "online" && !open.notBackedUp) return { state: "synced", ahead: 0, behind: false, ...main };
      return { state: "unsent", ahead: open.notBackedUp ? 2 : 0, behind: opts.behind ?? false, ...main };
    },
    resolveLogger: () => ({ info: () => {}, error: () => {} }),
    AUTO_SYNC_PUSH_INTERVAL_MINUTES: 15,
  } as unknown as LibModule;


  const deps: AutoSyncOrchestratorDeps = {
    loadLib: async () => lib,
    tokenStore: {} as AutoSyncOrchestratorDeps["tokenStore"],
    readSettings: async () => ({
      versionHistory: {} as never,
      workspace: { role: opts.role ?? "author" },
      ...(opts.gitIdentity ? { gitIdentity: opts.gitIdentity } : {}),
    }),
    emit: (p) => emitted.push(p),
    now: () => clock,
    getWatchedDir: () => opts.watchedDir ?? DIR,
    operationLogPath: (slug) => `/logs/${slug}.log`,
    readLastKnown: async () => opts.lastKnown ?? null,
    saveLastKnown: (dir, value) => saved.push([dir, value]),
  };

  return {
    orch: new AutoSyncOrchestrator(deps),
    emitted,
    saved,
    localStatusCalls,
    syncCalls,
    syncArgs,
      setClock: (ms) => {
      clock = ms;
    },
  };
}

test("concurrent triggers coalesce to exactly one queued follow-up run", async () => {
  // Gate the FIRST syncProject so it stays in flight while we fire more triggers.
  let firstCalledResolve: () => void;
  const firstCalled = new Promise<void>((r) => (firstCalledResolve = r));
  let releaseFirst: () => void;

  let n = 0;
  const h = makeHarness({
    syncProject: () => {
      n += 1;
      if (n === 1) {
        firstCalledResolve();
        return new Promise((res) => {
          releaseFirst = () => res({ status: "synced" });
        });
      }
      return { status: "synced" };
    },
  });

  const p1 = h.orch.run(DIR); // enters, awaits guards, sets inFlight, blocks in syncProject
  await firstCalled; // first sync is now in flight

  // Fire two more triggers while the first is still in flight: both must coalesce
  // into a SINGLE runAgain, not two queued syncs.
  await h.orch.run(DIR);
  await h.orch.run(DIR);

  releaseFirst!();
  await p1;
  await tick();

  // Total syncProject calls: the original + exactly one coalesced follow-up.
  expect(h.syncCalls.length).toBe(2);
});

test("a probe failure releases the single-flight lock (code-review: no wedge)", async () => {
  // With inFlight now claimed BEFORE the policy probes, a thrown probe must
  // still release it — otherwise every future trigger only arms runAgain and
  // auto-sync is wedged until restart.
  const opts: FakeLibOptions = { diagnoseThrows: new Error("network down") };
  const h = makeHarness(opts);

  await expect(h.orch.run(DIR)).rejects.toThrow("network down");
  // The lock is released, not stuck true.
  expect(h.orch.getState(DIR)?.inFlight).toBe(false);
  expect(h.syncCalls.length).toBe(0);

  // The probe recovers; the SAME orchestrator is NOT wedged — the next trigger
  // proceeds all the way through syncProject.
  opts.diagnoseThrows = undefined;
  await h.orch.run(DIR);
  expect(h.orch.getState(DIR)?.inFlight).toBe(false);
  expect(h.syncCalls.length).toBe(1);
});

// ── Configured commit identity ────────────────────────────────────────────────
//
// syncProject snapshots-first (and may write a merge commit), so auto-sync is a
// commit path too: it must carry the author's configured name/email exactly like
// the manual "Save a version" route. It used to pass neither, so every commit it
// produced was attributed to the lib's "Gutterpress" default.

test("run() passes the configured name + email to syncProject", async () => {
  const h = makeHarness({
    gitIdentity: { authorName: "Ada Lovelace", authorEmail: "ada@example.com" },
  });
  await h.orch.run(DIR);
  await tick();
  expect(h.syncArgs.length).toBe(1);
  expect(h.syncArgs[0]).toMatchObject({
    projectDir: DIR,
    authorName: "Ada Lovelace",
    authorEmail: "ada@example.com",
  });
});

test("run() omits blank identity fields instead of sending empty strings", async () => {
  const h = makeHarness({ gitIdentity: { authorName: "  ", authorEmail: "" } });
  await h.orch.run(DIR);
  await tick();
  expect(h.syncArgs[0]).not.toHaveProperty("authorName");
  expect(h.syncArgs[0]).not.toHaveProperty("authorEmail");
});

test("armInterval arms exactly one interval and cancelTimer cancels it", async () => {
  const h = makeHarness();

  await h.orch.armInterval(DIR);
  const handle1 = h.orch.getState(DIR)?.intervalHandle;
  expect(handle1).toBeTruthy();

  // Idempotent: a second arm does not replace the running interval.
  await h.orch.armInterval(DIR);
  expect(h.orch.getState(DIR)?.intervalHandle).toBe(handle1!);

  h.orch.cancelTimer(DIR);
  expect(h.orch.getState(DIR)?.intervalHandle).toBeNull();
});

test("armInterval is a no-op when auto-sync is disabled by policy", async () => {
  const h = makeHarness({ autoSyncDelayMs: null });
  await h.orch.armInterval(DIR);
  // No state row is even created for a disabled interval past the policy gate.
  expect(h.orch.getState(DIR)?.intervalHandle ?? null).toBeNull();
});

test("cancelAll clears every tracked dir and its timers", async () => {
  const h = makeHarness();
  await h.orch.armInterval(DIR);
  expect(h.orch.hasState(DIR)).toBe(true);
  h.orch.cancelAll();
  expect(h.orch.hasState(DIR)).toBe(false);
});

test("run is skipped for non-git projects", async () => {
  const h = makeHarness({ sourceType: "local-folder" });
  await h.orch.run(DIR);
  await tick();
  expect(h.syncCalls.length).toBe(0);
});

test("run is skipped when the project cannot sync (no credential)", async () => {
  const h = makeHarness({ canSync: false });
  await h.orch.run(DIR);
  await tick();
  expect(h.syncCalls.length).toBe(0);
});

test("a successful run emits syncing then synced with a fake-clock timestamp", async () => {
  const h = makeHarness({ syncProject: () => ({ status: "synced", filesChanged: true }) });
  h.setClock(1_700_000_123_000);
  await h.orch.run(DIR);
  await tick();

  expect(h.emitted[0]?.state).toBe("syncing");
  const done = h.emitted.find((e) => e.state === "synced");
  expect(done?.filesChanged).toBe(true);
  expect(done?.lastSyncAt).toBe(new Date(1_700_000_123_000).toISOString());
  expect(h.orch.getLastSyncAt(DIR)).toBe(new Date(1_700_000_123_000).toISOString());
});

test("an 'up-to-date' outcome emits the same 'synced' state as a sending sync", async () => {
  // Both mean the online copy has every version this computer has, so there is
  // ONE wire state. The lib's SyncOutcome still distinguishes them — that is
  // what the manual toast reads.
  const h = makeHarness({
    syncProject: () => ({ status: "up-to-date", filesChanged: true }),
  });
  await h.orch.run(DIR);
  await tick();

  expect(h.emitted.map((e) => e.state)).toEqual(["syncing", "synced"]);
  expect(h.emitted[1]?.filesChanged).toBe(true);
});

// ── Error-outcome message plumbing (code-review) ─────────────────────────────
// A SyncOutcome "error" always carries an author-language `message` (e.g. the
// insecure-transport guidance from sync-messages.ts). Ambient auto-sync must
// forward it on the status emit — otherwise manual sync shows the guidance
// while auto-sync users only ever see a generic error pill.

const INSECURE_MSG =
  "This book's online copy is at an address that isn't secure, so the saved sign-in wasn't sent — sign-ins are never sent over an insecure address. Switch the address to a secure one (starting with https) to back up.";

test("an 'error' outcome carries the outcome's plain-language message on the emit", async () => {
  const h = makeHarness({
    syncProject: () => ({ status: "error", message: INSECURE_MSG }),
  });
  await h.orch.run(DIR);
  await tick();

  const errEmit = h.emitted.find((e) => e.state === "error");
  expect(errEmit).toBeDefined();
  expect(errEmit?.message).toBe(INSECURE_MSG);
});

// ── External single-flight lock surface: acquire/release (finding #7) ────────
// These exist so a caller OUTSIDE run() can hold the exact same lock across a
// multi-step async flow without reaching into the state bag.

test("acquire succeeds when free and fails while held; release frees it again", () => {
  const h = makeHarness();
  expect(h.orch.acquire(DIR)).toBe(true);
  expect(h.orch.acquire(DIR)).toBe(false); // already held
  h.orch.release(DIR);
  expect(h.orch.acquire(DIR)).toBe(true);
});

test("release is a no-op for an untracked dir (never creates state)", () => {
  const h = makeHarness();
  h.orch.release("/never-tracked");
  expect(h.orch.hasState("/never-tracked")).toBe(false);
});

test("scheduleInitialSync never holds the single-flight lock", () => {
  // The repair preflight this replaced HELD the lock across its whole async
  // flow. Arming the initial sync must not: the deferred run() acquires it
  // for itself when it fires.
  const h = makeHarness();
  h.orch.scheduleInitialSync(DIR);
  expect(h.orch.acquire(DIR)).toBe(true);
});

// ── the operation log identifies the REPO, not the book ─────
//
// A sync is a whole-repository operation (R9), so its log is the repository's
// log. Keying it on `path.basename(dir)` — the opened BOOK — split one repo's
// sync history across a file per book and made two same-named books in
// different repos interleave into one file, against recovery-paths.ts's own
// "one file per project so logs from different projects don't interleave".

test("run() logs a nested book's sync under the REPO's slug, not the book's", async () => {
  const h = makeHarness({ repoRoot: "/repo", subPath: "books/field-guide" });
  await h.orch.run(DIR);
  await tick();
  expect(h.syncArgs.length).toBe(1);
  expect((h.syncArgs[0] as { logFile?: string }).logFile).toBe("/logs/repo.log");
});

test("run() keeps the project's own slug when the book IS the repo root", async () => {
  const h = makeHarness({ repoRoot: DIR, subPath: "" });
  await h.orch.run(DIR);
  await tick();
  expect((h.syncArgs[0] as { logFile?: string }).logFile).toBe("/logs/book.log");
});

// ── Push cadence (owner decision 2026-08-23) ─────────────────────────────────
//
// Every tick pulls; only a tick whose 15-minute push window has elapsed also
// pushes. The FIRST tick of a session pushes — that is what delivers work a
// previous session's exit pass could not send — and a COMPLETED push-enabled
// pass ("synced" or "up-to-date") resets the window. Failures leave it armed
// so the next 2-minute tick retries the push.

const pushFlagOf = (h: Harness, i: number): boolean | undefined =>
  (h.syncArgs[i] as { push?: boolean } | undefined)?.push;

test("ticks pull-only between push windows; an elapsed window re-enables the push", async () => {
  const T0 = 1_700_000_000_000;
  const h = makeHarness();
  h.setClock(T0);
  await h.orch.run(DIR); // first tick of the session: push
  h.setClock(T0 + 2 * 60_000);
  await h.orch.run(DIR); // 2 minutes later: pull-merge-only
  h.setClock(T0 + 15 * 60_000);
  await h.orch.run(DIR); // window elapsed: push again
  h.setClock(T0 + 17 * 60_000);
  await h.orch.run(DIR); // 2 minutes after that push: pull-only again
  expect([0, 1, 2, 3].map((i) => pushFlagOf(h, i))).toEqual([true, false, true, false]);
});

test("an up-to-date push-due pass also resets the push window (nothing to send = in sync)", async () => {
  const T0 = 1_700_000_000_000;
  const h = makeHarness({ syncProject: () => ({ status: "up-to-date" }) });
  h.setClock(T0);
  await h.orch.run(DIR);
  h.setClock(T0 + 2 * 60_000);
  await h.orch.run(DIR);
  expect([pushFlagOf(h, 0), pushFlagOf(h, 1)]).toEqual([true, false]);
});

test("a failed push-due pass leaves the push window armed — the next tick retries the push", async () => {
  const T0 = 1_700_000_000_000;
  const h = makeHarness({
    syncProject: () => ({ status: "offline", message: "You're offline right now." }),
  });
  h.setClock(T0);
  await h.orch.run(DIR); // push-due, fails
  h.setClock(T0 + 2 * 60_000);
  await h.orch.run(DIR); // still push-due — not silenced for 15 minutes
  expect([pushFlagOf(h, 0), pushFlagOf(h, 1)]).toEqual([true, true]);
});

test("a pull-only pass that combined files forwards the converge report on its emit", async () => {
  const h = makeHarness({
    syncProject: () => ({
      status: "up-to-date",
      filesChanged: true,
      combinedFiles: ["chapter-01.md"],
      keptBothFiles: [{ path: "cover.png", onlinePath: "cover.online.png" }],
    }),
  });
  await h.orch.run(DIR);
  await tick();
  const done = h.emitted.find((e) => e.state === "synced");
  expect(done?.combinedFiles).toEqual(["chapter-01.md"]);
  expect(done?.keptBothFiles).toEqual([{ path: "cover.png", onlinePath: "cover.online.png" }]);
});

// ── The exit pass (project close / app quit) ─────────────────────────────────
//
// One final push-enabled syncProject at the existing onStop flush point,
// BOUNDED — an app that hangs on quit because the network dropped is worse
// than an unpushed change (the next launch's first tick pushes it instead).

test("runExitPush runs one final push-enabled sync and resets the push window", async () => {
  const T0 = 1_700_000_000_000;
  const h = makeHarness();
  h.setClock(T0);
  await h.orch.runExitPush(DIR);
  expect(h.syncCalls.length).toBe(1);
  expect(pushFlagOf(h, 0)).toBe(true);
  // The window was reset: reopening within it starts with a pull-only tick.
  h.setClock(T0 + 2 * 60_000);
  await h.orch.run(DIR);
  expect(pushFlagOf(h, 1)).toBe(false);
});

test("runExitPush skips while a tick is in flight (single-flight, never overlap)", async () => {
  let releaseFirst!: () => void;
  let firstCalledResolve!: () => void;
  const firstCalled = new Promise<void>((r) => (firstCalledResolve = r));
  const h = makeHarness({
    syncProject: () =>
      new Promise((res) => {
        firstCalledResolve();
        releaseFirst = () => res({ status: "synced" });
      }),
  });
  const p1 = h.orch.run(DIR);
  await firstCalled;
  await h.orch.runExitPush(DIR); // must skip — never a second concurrent sync
  expect(h.syncCalls.length).toBe(1);
  releaseFirst();
  await p1;
});

test("runExitPush runs the sync to completion — never abandoned on a timer", async () => {
  // Abandoning the exit pass let quit kill git between its object and ref
  // writes, which left empty object files that broke every later merge.
  let finish!: () => void;
  const h = makeHarness({
    syncProject: () =>
      new Promise((resolve) => {
        finish = () => resolve({ status: "synced" });
      }),
  });
  let settled = false;
  const exit = h.orch.runExitPush(DIR).then(() => {
    settled = true;
  });
  await new Promise((r) => setTimeout(r, 100));
  expect(settled).toBe(false);
  // The single-flight slot stays held while the pass is still writing.
  expect(h.orch.getState(DIR)?.inFlight ?? false).toBe(true);
  finish();
  await exit;
  expect(h.orch.getState(DIR)?.inFlight ?? false).toBe(false);
});

test("runExitPush does nothing when the project cannot sync", async () => {
  const h = makeHarness({ canSync: false });
  await h.orch.runExitPush(DIR);
  expect(h.syncCalls.length).toBe(0);
});

test("a failed exit push re-arms the push for the next session's first tick", async () => {
  const T0 = 1_700_000_000_000;
  let calls = 0;
  const h = makeHarness({
    syncProject: () => {
      calls++;
      return calls === 2
        ? { status: "offline", message: "You're offline right now." }
        : { status: "synced" };
    },
  });
  h.setClock(T0);
  await h.orch.run(DIR); // successful push — window reset
  h.setClock(T0 + 60_000);
  await h.orch.runExitPush(DIR); // exit push fails (offline)
  h.setClock(T0 + 2 * 60_000);
  await h.orch.run(DIR); // "reopen": first tick pushes again, not in 13 minutes
  expect([pushFlagOf(h, 0), pushFlagOf(h, 1), pushFlagOf(h, 2)]).toEqual([true, true, true]);
});


test("background sync errors include the technical log path", async () => {
  for (const throws of [false, true]) {
    const h = makeHarness({ syncProject: () => {
      if (throws) throw new Error("unexpected sync failure");
      return { status: "error", message: "Sync did not complete" };
    } });
    await h.orch.run(DIR);
    const failure = h.emitted.find(p => p.state === "error");
    expect(failure?.logFile).toBe(h.syncArgs[0]?.logFile);
    expect(failure?.logFile).toMatch(/^\/logs\/.+\.log$/);
  }
});

// ── Honest "synced" (#448) ───────────────────────────────────────────────────
//
// "synced" means the online copy has every version this computer has. A
// pull-only pass that held the push says "unsent" instead.

test("a pull-only pass that held the push emits 'unsent', converge extras still forwarded", async () => {
  const h = makeHarness({
    syncProject: () => ({
      status: "up-to-date",
      pushDeferred: true,
      filesChanged: true,
      combinedFiles: ["chapter-01.md"],
    }),
  });
  await h.orch.run(DIR);
  expect(h.emitted.map((e) => e.state)).toEqual(["syncing", "unsent"]);
  expect(h.emitted[1]).toMatchObject({ filesChanged: true, combinedFiles: ["chapter-01.md"] });
});

test("'up-to-date' without a held push and a sending pass both emit 'synced'", async () => {
  for (const outcome of [{ status: "up-to-date" }, { status: "synced", mergedRemoteChanges: false }]) {
    const h = makeHarness({ syncProject: () => outcome });
    await h.orch.run(DIR);
    expect(h.emitted.map((e) => e.state)).toEqual(["syncing", "synced"]);
  }
});

// ── Readers always get the latest, and never send ────────────────────────────

test("a reader's interval is armed even when automatic backing up is off", async () => {
  const h = makeHarness({ role: "reader", autoSyncDelayMs: null });
  await h.orch.armInterval(DIR);
  expect(h.orch.getState(DIR)?.intervalHandle).toBeTruthy();
  h.orch.cancelAll();
});

test("a reader's passes get the latest (push: false) every tick, with automatic backing up on or off", async () => {
  const T0 = 1_700_000_000_000;
  for (const autoSyncDelayMs of [undefined, null]) {
    const h = makeHarness({ role: "reader", autoSyncDelayMs });
    h.setClock(T0);
    await h.orch.run(DIR); // the first tick of a session would push for an author
    h.setClock(T0 + 20 * 60_000);
    await h.orch.run(DIR); // and so would one past the push window
    expect([0, 1].map((i) => pushFlagOf(h, i))).toEqual([false, false]);
    // Events still emit: the renderer needs filesChanged to reload.
    expect(h.emitted.map((e) => e.state)).toEqual(["syncing", "synced", "syncing", "synced"]);
  }
});

test("a reader's pass that brought changes reports filesChanged", async () => {
  const h = makeHarness({
    role: "reader",
    autoSyncDelayMs: null,
    syncProject: () => ({ status: "up-to-date", filesChanged: true }),
  });
  await h.orch.run(DIR);
  expect(h.emitted.find((e) => e.state === "synced")?.filesChanged).toBe(true);
});

test("runExitPush does nothing for a reader", async () => {
  const h = makeHarness({ role: "reader" });
  await h.orch.runExitPush(DIR);
  expect(h.syncCalls.length).toBe(0);
});

test("runExitPush does nothing when automatic backing up is off", async () => {
  const h = makeHarness({ autoSyncDelayMs: null });
  await h.orch.runExitPush(DIR);
  expect(h.syncCalls.length).toBe(0);
});

// ── Automatic backing up off: refs-only "unsent"/"synced" ────────────────────

test("with automatic backing up off, the first run sends nothing and says whether versions are waiting", async () => {
  const cases = [
    [{ where: "online", notBackedUp: false }, "synced"],
    [{ where: "online", notBackedUp: true }, "unsent"],
    [{ where: "this-computer", notBackedUp: false }, "unsent"],
  ] as const;
  for (const [openRevision, state] of cases) {
    const h = makeHarness({ autoSyncDelayMs: null, openRevision });
    await h.orch.run(DIR);
    await tick();
    expect(h.syncCalls.length).toBe(0);
    expect(h.emitted).toEqual([
      {
        state,
        projectDir: DIR,
        lastSyncAt: null,
        source: "local",
        ...(openRevision.notBackedUp ? { ahead: 2 } : {}),
      },
    ]);
    expect(h.orch.getState(DIR)?.inFlight).toBe(false);
  }
});

test("reportUnsent reports the last pass time and re-reports after each saved version", async () => {
  const h = makeHarness({ autoSyncDelayMs: null, openRevision: { where: "online", notBackedUp: true } });
  h.orch.setLastSyncAt(DIR, "2026-01-01T00:00:00.000Z");
  await h.orch.reportUnsent(DIR);
  await h.orch.reportUnsent(DIR);
  const unsent = { state: "unsent", projectDir: DIR, lastSyncAt: "2026-01-01T00:00:00.000Z", source: "local", ahead: 2 };
  expect(h.emitted).toEqual([unsent, unsent]);
});

test("reportUnsent stays quiet when passes report for themselves, the book cannot sync, or it is not the open book", async () => {
  const quiet: FakeLibOptions[] = [
    { autoSyncDelayMs: undefined, openRevision: { where: "this-computer", notBackedUp: false } }, // backing up is on
    { autoSyncDelayMs: null, role: "reader", openRevision: { where: "this-computer", notBackedUp: false } },
    { autoSyncDelayMs: null, canSync: false, openRevision: { where: "this-computer", notBackedUp: false } },
    { autoSyncDelayMs: null, sourceType: "local-folder", openRevision: { where: "this-computer", notBackedUp: false } },
    { autoSyncDelayMs: null, watchedDir: "/another-book", openRevision: { where: "this-computer", notBackedUp: false } },
    { autoSyncDelayMs: null, openRevision: null }, // no revision list
    { autoSyncDelayMs: null }, // no open revision (detached HEAD)
  ];
  for (const opts of quiet) {
    const h = makeHarness(opts);
    await h.orch.reportUnsent(DIR);
    expect(h.emitted).toEqual([]);
  }
});

test("when another draft is opened its count is said at once, whoever else reports, with no walk of the book's files", async () => {
  // Backing up is on: passes report for themselves, but the last thing said is about the draft just left.
  const h = makeHarness({ autoSyncDelayMs: undefined, openRevision: { where: "online", notBackedUp: true } });
  await h.orch.reportUnsent(DIR, true);
  expect(h.emitted).toEqual([{ state: "unsent", projectDir: DIR, lastSyncAt: null, source: "local", ahead: 2 }]);
  // The files of a draft just opened are its newest version's.
  expect(h.localStatusCalls).toEqual([{ countUnversioned: false }]);
});

test("reportUnsent waits out a pass in flight, and never throws", async () => {
  const h = makeHarness({ autoSyncDelayMs: null, openRevision: { where: "this-computer", notBackedUp: false } });
  expect(h.orch.acquire(DIR)).toBe(true);
  await h.orch.reportUnsent(DIR);
  expect(h.emitted).toEqual([]);
  h.orch.release(DIR);

  const broken = makeHarness({ autoSyncDelayMs: null, canSync: true, diagnoseThrows: new Error("keyring locked") });
  await expect(broken.orch.reportUnsent(DIR)).resolves.toBeUndefined();
  expect(broken.emitted).toEqual([]);
});


// ── Immediate local status, and the network pass's contract fields ───────────

test("the open delay before the first network pass is about a second", () => {
  expect(AUTO_SYNC_OPEN_DELAY_MS).toBeLessThanOrEqual(1_000);
});

test("reportLocal answers from refs at once, with the time of the last network answer kept from before", async () => {
  const h = makeHarness({
    openRevision: { where: "online", notBackedUp: true },
    behind: true,
    lastKnown: { state: "synced", at: "2026-01-01T00:00:00.000Z" },
  });
  await h.orch.reportLocal(DIR);
  expect(h.syncCalls.length).toBe(0); // no network
  expect(h.emitted).toEqual([
    { state: "unsent", projectDir: DIR, lastSyncAt: "2026-01-01T00:00:00.000Z", source: "local", ahead: 2, behind: true },
  ]);
});

test("reportLocal says Backed up when the online copy has everything, and has no time before a first answer", async () => {
  const h = makeHarness({ openRevision: { where: "online", notBackedUp: false } });
  await h.orch.reportLocal(DIR);
  expect(h.emitted).toEqual([{ state: "synced", projectDir: DIR, lastSyncAt: null, source: "local" }]);
});

test("reportLocal never speaks for a detached or unborn HEAD, even with a kept answer", async () => {
  const kept = makeHarness({ openRevision: null, lastKnown: { state: "unsent", at: "2026-01-02T00:00:00.000Z", ahead: 3 } });
  await kept.orch.reportLocal(DIR);
  expect(kept.emitted).toEqual([]);
});

test("reportLocal and reportUnsent say nothing while a switch is left part-way", async () => {
  const h = makeHeadless();
  function makeHeadless() {
    return makeHarness({
      autoSyncDelayMs: null,
      openRevision: { where: "online", notBackedUp: false },
      unfinishedSwitch: { message: "part-way" },
    });
  }
  await h.orch.reportLocal(DIR);
  await h.orch.reportUnsent(DIR);
  expect(h.emitted).toEqual([]);
});

test("a pass that answers while the refs are being read wins over the local answer", async () => {
  const h = makeHarness({ openRevision: { where: "online", notBackedUp: false } });
  const pending = h.orch.localStatus(DIR);
  h.orch.setLastSyncAt(DIR, "2026-01-03T00:00:00.000Z"); // a pass finished meanwhile
  expect(await pending).toBeNull();
});

test("only a pass that reached the online copy updates the kept answer", async () => {
  const failed = makeHarness({ syncProject: () => ({ status: "offline" }) });
  await failed.orch.run(DIR);
  expect(failed.saved).toEqual([]);
  const ok = makeHarness({ openRevision: { where: "online", notBackedUp: false } });
  await ok.orch.run(DIR);
  expect(ok.saved.length).toBe(1);
});

test("forgetKnown drops the kept answer and the last pass time", async () => {
  const cleared: string[] = [];
  const h = makeHarness({ openRevision: { where: "online", notBackedUp: false } });
  (h.orch as unknown as { deps: { clearLastKnown: (d: string) => void } }).deps.clearLastKnown = (d) => cleared.push(d);
  h.orch.setLastSyncAt(DIR, "2026-01-03T00:00:00.000Z");
  h.orch.forgetKnown(DIR);
  expect(cleared).toEqual([DIR]);
  expect(h.orch.getLastSyncAt(DIR)).toBeNull();
});

test("reportLocal stays quiet for a book that cannot sync, another book, or once a real answer exists", async () => {
  const open = { where: "online", notBackedUp: false } as const;
  for (const opts of [
    { canSync: false, openRevision: open },
    { watchedDir: "/another-book", openRevision: open },
  ] satisfies FakeLibOptions[]) {
    const h = makeHarness(opts);
    await h.orch.reportLocal(DIR);
    expect(h.emitted).toEqual([]);
  }
  const answered = makeHarness({ openRevision: open });
  answered.orch.setLastSyncAt(DIR, "2026-01-03T00:00:00.000Z");
  await answered.orch.reportLocal(DIR);
  expect(answered.emitted).toEqual([]);
});

test("scheduleInitialSync emits the local answer immediately and starts the pass after the open delay", async () => {
  const h = makeHarness({ openRevision: { where: "online", notBackedUp: false } });
  h.orch.scheduleInitialSync(DIR);
  await tick();
  expect(h.emitted.map((e) => [e.state, e.source])).toEqual([["synced", "local"]]);
  expect(h.syncCalls.length).toBe(0);
  h.orch.cancelAll();
});

test("a finished pass carries source 'network', the unsent count, and the files to decide, and keeps the answer", async () => {
  const h = makeHarness({
    openRevision: { where: "online", notBackedUp: true },
    behind: true,
    syncProject: () => ({
      status: "up-to-date",
      pushDeferred: true,
      combinedFiles: ["a.md", "b.md"],
      keptBothFiles: [{ path: "c.png", onlinePath: "c.online.png" }],
    }),
  });
  await h.orch.run(DIR);
  const done = h.emitted.at(-1)!;
  expect(done).toMatchObject({ state: "unsent", source: "network", ahead: 2, behind: true, decide: 3 });
  expect(h.saved).toEqual([[DIR, { state: "unsent", at: done.lastSyncAt!, ahead: 2 }]]);
});

test("a clean synced pass carries no ahead/behind/decide", async () => {
  const h = makeHarness({ openRevision: { where: "online", notBackedUp: false } });
  await h.orch.run(DIR);
  const done = h.emitted.at(-1)!;
  expect(done.state).toBe("synced");
  expect(done.source).toBe("network");
  expect(done.ahead).toBeUndefined();
  expect(done.behind).toBeUndefined();
  expect(done.decide).toBeUndefined();
});

test("a 'not found' outcome is an error saying so, never the sign-in state", async () => {
  const h = makeHarness({
    syncProject: () => ({ status: "not-found", message: "Gutterpress can't find this online copy." }),
  });
  await h.orch.run(DIR);
  const done = h.emitted.at(-1)!;
  expect(done.state).toBe("error");
  expect(done.message).toBe("Gutterpress can't find this online copy.");
  expect(done.reason).toBe("not-found");
  expect(done.host).toBeUndefined();
  expect(done.canSignIn).toBeUndefined();
});

test("a 'not found' on GitHub says so in a field, and offers signing in", async () => {
  const h = makeHarness({
    syncProject: () => ({ status: "not-found", host: "github", message: "Gutterpress can't find this online copy on GitHub." }),
  });
  await h.orch.run(DIR);
  expect(h.emitted.at(-1)).toMatchObject({ state: "error", reason: "not-found", host: "github", canSignIn: true });
});

test("a finished pass asks for ahead/behind without the unversioned walk", async () => {
  const h = makeHarness({ openRevision: { where: "online", notBackedUp: true }, syncProject: () => ({ status: "up-to-date", pushDeferred: true }) });
  await h.orch.run(DIR);
  expect(h.localStatusCalls).toEqual([{ countUnversioned: false }]);
});


test("a finished pass on another draft says what the Main draft has that it lacks; 0 when nothing (#524)", async () => {
  const h = makeHarness({ openRevision: { where: "online", notBackedUp: false }, fromMain: 3, syncProject: () => ({ status: "up-to-date" }) });
  await h.orch.run(DIR);
  expect(h.emitted.at(-1)).toMatchObject({ state: "synced", source: "network", fromMain: 3 });
  const none = makeHarness({ openRevision: { where: "online", notBackedUp: false }, syncProject: () => ({ status: "up-to-date" }) });
  await none.orch.run(DIR);
  expect(none.emitted.at(-1)).toMatchObject({ source: "network", fromMain: 0 });
});
