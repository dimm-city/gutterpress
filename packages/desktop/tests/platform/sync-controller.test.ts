import { expect, test } from "bun:test";
import { SyncController } from "../../src/lib/routes/sync-controller.svelte";
import type { SyncOutcome } from "../../src/lib/api";
import type { FileChoice, ProjectRemoteDiagnosis, ReviewFile, SyncStatus } from "../../src/lib/platform/contract";

// Bun imports the rune-bearing .svelte.ts module without Svelte's compiler in
// these unit tests. The production compiler replaces $state; the class only
// needs plain values for these behavior tests (same shim as
// page-nav-controller.test / export-controller.test).
(globalThis as unknown as { $state?: <T>(value: T) => T }).$state ??= (value) => value;

type Spy<A extends unknown[] = unknown[]> = ((...a: A) => void) & { calls: A[] };
const spy = <A extends unknown[] = unknown[]>(): Spy<A> => {
  const fn = ((...a: A) => {
    fn.calls.push(a);
  }) as Spy<A>;
  fn.calls = [];
  return fn;
};

/** A fake toast surface capturing success/info/error copy. */
function makeToast() {
  return {
    success: spy<[string]>(),
    info: spy<[string]>(),
    error: spy<[string]>(),
  };
}

class FakeSync {
  calls: string[] = [];
  next: SyncOutcome = { status: "up-to-date", message: "" };
  fn = (dir: string): Promise<SyncOutcome> => {
    this.calls.push(dir);
    return Promise.resolve(this.next);
  };
}

const DIAG: ProjectRemoteDiagnosis = {
  hasRemote: true,
  protocol: "https",
  host: "github.com",
  provider: "github",
  connected: true,
  connectionLabel: null,
  tokenSettingsUrl: null,
  canSync: true,
  guidance: "ready-to-sync",
} as unknown as ProjectRemoteDiagnosis;

interface Harness {
  ctrl: SyncController;
  sync: FakeSync;
  toast: ReturnType<typeof makeToast>;
  onSyncCompleted: Spy<[boolean, boolean]>;
  onFilesChanged: Spy<[]>;
  dir: string | null;
  diagnose: { next: ProjectRemoteDiagnosis | null; throws: boolean };
}

function make(): Harness {
  const sync = new FakeSync();
  const toast = makeToast();
  const onSyncCompleted = spy<[boolean, boolean]>();
  const onFilesChanged = spy<[]>();
  const h: Harness = {
    ctrl: null as unknown as SyncController,
    sync,
    toast,
    onSyncCompleted,
    onFilesChanged,
    dir: "/proj",
    diagnose: { next: DIAG, throws: false },
  };
  h.ctrl = new SyncController({
    syncChanges: (d) => sync.fn(d),
    repair: () => Promise.reject(new Error("not wired in this test")),
    diagnose: () =>
      h.diagnose.throws
        ? Promise.reject(new Error("diag down"))
        : Promise.resolve(h.diagnose.next as ProjectRemoteDiagnosis),
    currentDir: () => h.dir,
    toast: () => toast,
    onSyncCompleted: (merged, filesChanged) => onSyncCompleted(merged, filesChanged),
    onFilesChanged: () => onFilesChanged(),
  });
  return h;
}

/** A file changed in the same place here and online. */
const CLASH = { path: "images/cover.png", clash: 0, text: false, ids: { mine: "a", theirs: "b" } } as unknown as ReviewFile;
const CHOOSE: SyncOutcome = { status: "needs-choice", message: "", files: [CLASH] };
const CHOICES: FileChoice[] = [{ path: CLASH.path, mine: "a", online: "b", use: "mine" }];

// ── Initial state ────────────────────────────────────────────────────────────

test("initial public rune state", () => {
  const h = make();
  expect(h.ctrl.syncDiag).toBe(null);
  expect(h.ctrl.forceSyncing).toBe(false);
});

// ── handleForceSync ──────────────────────────────────────────────────────────

test("synced -> onSyncCompleted with merged/filesChanged flags", async () => {
  const h = make();
  h.sync.next = { status: "synced", message: "", mergedRemoteChanges: true, filesChanged: true };
  await h.ctrl.handleForceSync();
  expect(h.onSyncCompleted.calls).toEqual([[true, true]]);
  expect(h.ctrl.forceSyncing).toBe(false);
});

test("files that need the author's choice -> waiting, never called sent or up to date; no notice (the indicator says it)", async () => {
  const h = make();
  h.sync.next = CHOOSE;
  await h.ctrl.handleForceSync();
  expect(h.toast.info.calls).toEqual([]);
  expect(h.toast.error.calls).toEqual([]);
  expect(h.onSyncCompleted.calls).toEqual([]);
  expect(h.ctrl.backup).toMatchObject({ state: "unsent", decide: 1 });
});

test("up-to-date without changes -> info toast only", async () => {
  const h = make();
  h.sync.next = { status: "up-to-date", message: "" };
  await h.ctrl.handleForceSync();
  expect(h.toast.info.calls).toEqual([["Already up to date — nothing new to send."]]);
  expect(h.onSyncCompleted.calls).toEqual([]);
});

test("up-to-date WITH filesChanged -> onSyncCompleted(false, true)", async () => {
  const h = make();
  h.sync.next = { status: "up-to-date", message: "", filesChanged: true };
  await h.ctrl.handleForceSync();
  expect(h.onSyncCompleted.calls).toEqual([[false, true]]);
});

test("auth -> error toast; onFilesChanged only when filesChanged", async () => {
  const noChange = make();
  noChange.sync.next = { status: "auth", message: "" };
  await noChange.ctrl.handleForceSync();
  expect(noChange.toast.error.calls).toEqual([
    ["Not signed in to the online copy. Sign in to keep sending changes."],
  ]);
  expect(noChange.onFilesChanged.calls.length).toBe(0);

  const changed = make();
  changed.sync.next = { status: "auth", message: "", filesChanged: true };
  await changed.ctrl.handleForceSync();
  expect(changed.onFilesChanged.calls.length).toBe(1);
});

test("offline -> info toast", async () => {
  const h = make();
  h.sync.next = { status: "offline", message: "" };
  await h.ctrl.handleForceSync();
  expect(h.toast.info.calls).toEqual([["Couldn't reach the online copy. Check your internet connection, or try again later."]]);
});

test("error -> the outcome's authored guidance is shown, not a false 'we'll try again later'", async () => {
  // The lib's error-arm messages are ALL authored writer copy (the MSG_*
  // constants or an authored generic — transport.ts failureOutcome), and
  // some are actionable in a way a generic retry promise is not.
  const h = make();
  h.sync.next = {
    status: "error",
    message:
      "The online address points at a different book's files, so the two can't be combined. Check the book's online address.",
  };
  await h.ctrl.handleForceSync();
  expect(h.toast.error.calls).toEqual([
    [
      "The online address points at a different book's files, so the two can't be combined. Check the book's online address.",
    ],
  ]);
});

test("error with no message -> the fixed reassuring fallback", async () => {
  const h = make();
  h.sync.next = { status: "error", message: "" };
  await h.ctrl.handleForceSync();
  expect(h.toast.error.calls).toEqual([
    ["Couldn't finish sending. Your work is saved on this computer — we'll try again later."],
  ]);
});

test("rejection -> reassuring toast (no raw message); clears forceSyncing", async () => {
  const toast = makeToast();
  const ctrl = new SyncController({
    syncChanges: () => Promise.reject(new Error("net down")),
    diagnose: () => Promise.resolve(DIAG),
    currentDir: () => "/proj",
    toast: () => toast,
    onSyncCompleted: () => {},
    onFilesChanged: () => {},
  });
  await ctrl.handleForceSync();
  expect(toast.error.calls).toEqual([
    ["Couldn't finish sending. Your work is saved on this computer — we'll try again later."],
  ]);
  expect(ctrl.forceSyncing).toBe(false);
});

test("project switched mid-sync -> no state applied", async () => {
  const h = make();
  const inner = h.sync.fn;
  h.sync.next = {
    status: "synced",
    message: "",
    mergedRemoteChanges: true,
  };
  h.sync.fn = async (dir) => {
    h.dir = "/other"; // switch DURING the sync
    return inner(dir);
  };
  h.dir = "/proj";
  await h.ctrl.handleForceSync();
  expect(h.onSyncCompleted.calls).toEqual([]);
  expect(h.toast.info.calls).toEqual([]);
});

test("re-entry guarded by forceSyncing", async () => {
  const h = make();
  h.ctrl.forceSyncing = true;
  await h.ctrl.handleForceSync();
  expect(h.sync.calls).toEqual([]);
});

// ── refreshSyncDiag ──────────────────────────────────────────────────────────

test("refreshSyncDiag sets syncDiag for the current project", async () => {
  const h = make();
  await h.ctrl.refreshSyncDiag("/proj");
  expect(h.ctrl.syncDiag).toBe(DIAG);
});

test("refreshSyncDiag does NOT set syncDiag when the project changed mid-flight", async () => {
  const h = make();
  const p = h.ctrl.refreshSyncDiag("/proj");
  h.dir = "/other";
  await p;
  expect(h.ctrl.syncDiag).toBe(null);
});

test("refreshSyncDiag nulls syncDiag on a thrown diagnosis", async () => {
  const h = make();
  h.ctrl.syncDiag = DIAG;
  h.diagnose.throws = true;
  await h.ctrl.refreshSyncDiag("/proj");
  expect(h.ctrl.syncDiag).toBe(null);
});

test("a manual backup publishes its outcome for the status control (state + finish time)", async () => {
  const h = make();
  expect(h.ctrl.lastManual).toBeNull();
  h.sync.next = { status: "offline", message: "" };
  await h.ctrl.handleForceSync();
  expect(h.ctrl.lastManual).toMatchObject({ state: "offline" });
  expect(Number.isNaN(Date.parse(h.ctrl.lastManual!.at))).toBe(false);
  h.sync.next = { status: "up-to-date", message: "" };
  await h.ctrl.handleForceSync();
  expect(h.ctrl.lastManual!.state).toBe("synced");
  h.sync.next = { status: "auth", message: "" };
  await h.ctrl.handleForceSync();
  expect(h.ctrl.lastManual!.state).toBe("auth");
  h.sync.next = { status: "error", message: "" };
  await h.ctrl.handleForceSync();
  expect(h.ctrl.lastManual!.state).toBe("error");
});

test("with automatic sending off, a failure never promises an automatic retry", async () => {
  const toast = makeToast();
  const ctrl = new SyncController({
    syncChanges: () => Promise.reject(new Error("net down")),
    diagnose: () => Promise.resolve(DIAG),
    currentDir: () => "/proj",
    toast: () => toast,
    onSyncCompleted: () => {},
    onFilesChanged: () => {},
    autoBackup: () => false,
  });
  await ctrl.handleForceSync();
  expect(toast.error.calls).toEqual([
    ["Couldn't finish sending. Your work is saved on this computer — try again when you're ready."],
  ]);
  expect(ctrl.lastManual!.state).toBe("error");
});

// ── Repair the online copy ───────────────────────────────────────────────────

function makeWithRepair(result: { outcome: SyncOutcome; restoredFiles: string[] } | Error) {
  const h = make() as Harness & { calls: string[] };
  const calls: string[] = [];
  h.calls = calls;
  h.ctrl = new SyncController({
    syncChanges: (d) => h.sync.fn(d),
    repair: (d) => {
      calls.push(d);
      return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
    },
    diagnose: () => Promise.resolve(DIAG),
    currentDir: () => h.dir,
    toast: () => h.toast,
    onSyncCompleted: (m, f) => h.onSyncCompleted(m, f),
    onFilesChanged: () => h.onFilesChanged(),
  });
  return h;
}

test("handleRepair: a repaired book reports synced, toasts once, and reloads the files", async () => {
  const h = makeWithRepair({ outcome: { status: "synced", message: "", mergedRemoteChanges: false }, restoredFiles: ["b.md"] });
  await h.ctrl.handleRepair();
  expect(h.calls).toEqual(["/proj"]);
  expect(h.ctrl.lastManual?.state).toBe("synced");
  expect(h.toast.success.calls[0][0]).toContain("repaired");
  expect(h.toast.success.calls[0][0]).toContain("1 file");
  expect(h.onSyncCompleted.calls[0]).toEqual([true, true]);
});

test("handleRepair: a repair whose closing backup failed shows the lib's message and records error", async () => {
  const h = makeWithRepair({ outcome: { status: "error", message: "The online copy didn't accept the saved sign-in." }, restoredFiles: [] });
  await h.ctrl.handleRepair();
  expect(h.ctrl.lastManual?.state).toBe("error");
  expect(h.toast.error.calls[0][0]).toBe("The online copy didn't accept the saved sign-in.");
});

test("handleRepair: a thrown repair toasts the fixed failure line and records error", async () => {
  const h = makeWithRepair(new Error("ENOSPC"));
  await h.ctrl.handleRepair();
  expect(h.toast.error.calls[0][0]).toContain("The repair didn't finish");
  expect(h.ctrl.lastManual?.state).toBe("error");
});

test("handleRepair: a no-op when no project is open", async () => {
  const h = makeWithRepair({ outcome: { status: "synced", message: "", mergedRemoteChanges: false }, restoredFiles: [] });
  h.dir = null;
  await h.ctrl.handleRepair();
  expect(h.calls).toEqual([]);
});

// ── The "new changes online" prompt and Sync ────────────────────────────────

function makeManual(opts: { auto?: boolean; reader?: boolean; available?: boolean; reason?: string; host?: string; sync?: SyncOutcome | Error; latest?: SyncOutcome | Error; showless?: boolean } = {}) {
  const show = spy<[string, string?, number?, { label: string; onClick: () => void }?, string?]>();
  const dismissKey = spy<[string]>();
  const toast = { ...makeToast(), dismissKey, ...(opts.showless ? {} : { show }) };
  const onFilesChanged = spy<[]>();
  const onSyncCompleted = spy<[boolean, boolean]>();
  const checks: string[] = [];
  /** Full passes (Sync, Back up now): get the latest, then send. */
  const syncs: string[] = [];
  /** Get latest passes: the same pass with push: false, which never sends. */
  const pulls: string[] = [];
  /** What the author had chosen, for each pass. */
  const choices: (FileChoice[] | undefined)[] = [];
  const onReviewMainDraft = spy<[]>();
  /** Reads of this draft beside the online copy. */
  const reviews: string[] = [];
  const state = { dir: "/proj" as string | null, available: opts.available ?? true, reason: opts.reason as string | undefined, host: opts.host, mainMoved: false, mainCount: 0 };
  const outcome = opts.sync ?? { status: "synced", message: "", mergedRemoteChanges: true, filesChanged: true };
  // What the lib's push: false pass returns: always "up-to-date", never "synced".
  const latest = opts.latest ?? { status: "up-to-date", message: "", filesChanged: true };
  const ctrl = new SyncController({
    syncChanges: (d, c) => {
      syncs.push(d);
      choices.push(c);
      return outcome instanceof Error ? Promise.reject(outcome) : Promise.resolve(outcome);
    },
    getLatest: (d, c) => {
      pulls.push(d);
      choices.push(c);
      return latest instanceof Error ? Promise.reject(latest) : Promise.resolve(latest);
    },
    checkUpdates: (d) => {
      checks.push(d);
      return Promise.resolve({ available: state.available, ...(state.mainMoved ? { mainDraftMoved: true } : {}), ...(state.reason ? { reason: state.reason } : {}), ...(state.host ? { host: state.host } : {}) });
    },
    mainDraftAhead: () => Promise.resolve(state.mainCount),
    repair: () => Promise.reject(new Error("not wired")),
    diagnose: () => Promise.resolve(DIAG),
    currentDir: () => state.dir,
    toast: () => toast,
    onSyncCompleted: (merged, filesChanged) => onSyncCompleted(merged, filesChanged),
    onFilesChanged: () => onFilesChanged(),
    autoBackup: () => opts.auto ?? false,
    isReader: () => opts.reader ?? false,
    onReviewMainDraft,
    reviewOnline: (d) => {
      reviews.push(d);
      return Promise.resolve({ files: [CLASH] });
    },
    latestIncoming: () => Promise.resolve({ author: "Grace Ito", path: "chapter-05.md", at: 1 }),
  });
  return { ctrl, toast: toast as typeof toast & { show: typeof show }, show, dismissKey, onFilesChanged, onSyncCompleted, checks, syncs, pulls, choices, onReviewMainDraft, reviews, state };
}

test("checkForUpdates: automatic sending off -> no notice; the files are read for the indicator's count (#485)", async () => {
  const m = makeManual();
  await m.ctrl.refreshSyncDiag("/proj");
  await m.ctrl.checkForUpdates();
  await Promise.resolve();
  expect(m.ctrl.updatesAvailable).toBe(true);
  expect(m.show.calls).toEqual([]);
  expect(m.toast.info.calls).toEqual([]);
  expect(m.reviews.length).toBeGreaterThan(0);
  expect(m.ctrl.review?.files).toEqual([CLASH]);
});

test("Get latest receives the changes and sends nothing (#485)", async () => {
  const m = makeManual();
  await m.ctrl.refreshSyncDiag("/proj");
  await m.ctrl.checkForUpdates();
  await m.ctrl.handleGetLatest();
  expect(m.pulls).toEqual(["/proj"]);
  expect(m.syncs).toEqual([]); // no full pass: nothing was sent
  expect(m.ctrl.updatesAvailable).toBe(false);
  expect(m.ctrl.gettingLatest).toBe(false);
  expect(m.onFilesChanged.calls).toHaveLength(1);
  expect(m.onSyncCompleted.calls).toEqual([]); // never "Online — …"
  // One outcome toast, keyed so the next one replaces it.
  expect(m.toast.show.calls[0]).toEqual(["Got the changes from the online copy.", "success", undefined, undefined, "sync-outcome"]);
});

test("checkForUpdates: stays quiet while a Sync or a Get latest is in flight", async () => {
  const m = makeManual();
  await m.ctrl.refreshSyncDiag("/proj");
  const before = m.checks.length;
  m.ctrl.forceSyncing = true;
  await m.ctrl.checkForUpdates();
  m.ctrl.forceSyncing = false;
  m.ctrl.gettingLatest = true;
  await m.ctrl.checkForUpdates();
  expect(m.checks.length).toBe(before);
});

// ── Get latest (#485): the lib's own pass with push: false ───────────────────

test("handleGetLatest: this computer's own versions still unsent -> the status reads 'unsent'", async () => {
  const m = makeManual({ latest: { status: "up-to-date", message: "", pushDeferred: true } });
  await m.ctrl.handleGetLatest();
  expect(m.pulls).toEqual(["/proj"]);
  expect(m.syncs).toEqual([]);
  expect(m.ctrl.backup).toMatchObject({ state: "unsent" });
});

test("handleGetLatest: everything already online -> the status reads 'synced'", async () => {
  const m = makeManual({ latest: { status: "up-to-date", message: "" } });
  await m.ctrl.handleGetLatest();
  expect(m.ctrl.backup).toMatchObject({ state: "synced" });
});

test("handleGetLatest: nothing new -> info toast, no reload", async () => {
  const m = makeManual({ showless: true, latest: { status: "up-to-date", message: "" } });
  await m.ctrl.handleGetLatest();
  expect(m.onFilesChanged.calls).toEqual([]);
  expect(m.toast.info.calls).toEqual([["Already up to date — nothing new online."]]);
});

test("handleGetLatest: files that need a choice -> waiting, and the files are read again for the Choose sheet", async () => {
  const m = makeManual({ latest: CHOOSE });
  await m.ctrl.handleGetLatest();
  await Promise.resolve();
  expect(m.onFilesChanged.calls).toEqual([]);
  expect(m.show.calls).toEqual([]);
  expect(m.reviews).toEqual(["/proj"]);
  expect(m.ctrl.backup).toMatchObject({ state: "unsent", decide: 1 });
});

test("a send that can't go reads the files, sending automatically too: what waits to go, for the Problem sheet", async () => {
  const m = makeManual({ auto: true });
  m.ctrl.applyStatus({ state: "synced", projectDir: "/proj", lastSyncAt: null } as SyncStatus);
  await Promise.resolve();
  expect(m.reviews).toEqual([]);
  m.ctrl.applyStatus({ state: "offline", projectDir: "/proj", lastSyncAt: null } as SyncStatus);
  await Promise.resolve();
  expect(m.reviews).toEqual(["/proj"]);
});

test("what the author chose goes with either pass, and settling it leaves nothing to choose", async () => {
  const m = makeManual();
  await m.ctrl.handleGetLatest(CHOICES);
  await m.ctrl.handleForceSync(CHOICES);
  expect(m.choices).toEqual([CHOICES, CHOICES]);
  expect(m.ctrl.backup?.decide).toBeUndefined();
});

test("a pass that sent remembers when; a failure after it keeps that time", async () => {
  const m = makeManual({ sync: { status: "synced", message: "", mergedRemoteChanges: false } });
  expect(m.ctrl.lastSentAt).toBeNull();
  const before = Date.now();
  await m.ctrl.handleForceSync();
  const sent = m.ctrl.lastSentAt!;
  expect(sent).toBeGreaterThanOrEqual(before);
  m.ctrl.applyStatus(status({ state: "error", message: "full" }));
  expect(m.ctrl.lastSentAt).toBe(sent);
  m.ctrl.applyStatus(status({ state: "synced", lastSyncAt: new Date(sent + 60_000).toISOString() }));
  expect(m.ctrl.lastSentAt).toBe(sent + 60_000);
});

test("the newest change that came in is read when the book opens and after a pass of the host's", async () => {
  const m = makeManual({ auto: true });
  await m.ctrl.refreshSyncDiag("/proj");
  await Promise.resolve();
  expect(m.ctrl.incoming).toEqual({ author: "Grace Ito", path: "chapter-05.md", at: 1 });
});

test("handleGetLatest: not signed in or offline -> says so in the product's words", async () => {
  const auth = makeManual({ showless: true, latest: { status: "auth", message: "raw" } });
  await auth.ctrl.handleGetLatest();
  expect(auth.toast.error.calls).toEqual([["Not signed in to the online copy. Sign in to keep sending changes."]]);
  const offline = makeManual({ showless: true, latest: { status: "offline", message: "raw" } });
  await offline.ctrl.handleGetLatest();
  expect(offline.toast.info.calls).toEqual([["Couldn't reach the online copy. Check your internet connection, or try again later."]]);
});

test("handleGetLatest: a thrown call toasts the fixed failure and clears gettingLatest", async () => {
  const m = makeManual({ showless: true, latest: new Error("net down") });
  await m.ctrl.handleGetLatest();
  expect(m.toast.error.calls[0]![0]).toContain("Couldn't get the latest changes");
  expect(m.ctrl.gettingLatest).toBe(false);
});

test("Get latest and Sync never run at once", async () => {
  const m = makeManual();
  m.ctrl.forceSyncing = true;
  await m.ctrl.handleGetLatest();
  expect(m.pulls).toEqual([]);
  m.ctrl.forceSyncing = false;
  m.ctrl.gettingLatest = true;
  await m.ctrl.handleForceSync();
  expect(m.syncs).toEqual([]);
});

// ── Back up now (#485): the full pass, with automatic backing up on too ─────

test("Send now with automatic sending on: one full pass, and the status says Online", async () => {
  const m = makeManual({ auto: true, sync: { status: "synced", message: "", mergedRemoteChanges: false } });
  await m.ctrl.refreshSyncDiag("/proj");
  await m.ctrl.handleForceSync();
  expect(m.syncs).toEqual(["/proj"]);
  expect(m.pulls).toEqual([]);
  expect(m.onSyncCompleted.calls).toEqual([[false, false]]);
  expect(m.ctrl.backup).toMatchObject({ state: "synced" });
  expect(m.ctrl.forceSyncing).toBe(false);
});

test("checkForUpdates: automatic sending on never checks (it gets changes on its own)", async () => {
  const m = makeManual({ auto: true });
  await m.ctrl.refreshSyncDiag("/proj");
  await m.ctrl.checkForUpdates();
  expect(m.checks).toEqual([]);
  expect(m.ctrl.updatesAvailable).toBe(false);
});

test("checkForUpdates: a reader never checks or hears a prompt (they get the latest quietly)", async () => {
  const m = makeManual({ reader: true });
  await m.ctrl.refreshSyncDiag("/proj");
  await m.ctrl.checkForUpdates();
  expect(m.checks).toEqual([]);
  expect(m.toast.show.calls).toEqual([]);
});

test("checkForUpdates: a book that can't sync never checks", async () => {
  const m = makeManual();
  await m.ctrl.checkForUpdates(); // no diagnosis yet
  expect(m.checks).toEqual([]);
});

test("checkForUpdates: a check that couldn't tell (offline/auth) stays quiet", async () => {
  const m = makeManual({ available: false, reason: "offline" });
  await m.ctrl.refreshSyncDiag("/proj");
  await m.ctrl.checkForUpdates();
  expect(m.ctrl.updatesAvailable).toBe(false);
  expect(m.toast.show.calls).toEqual([]);
  expect(m.toast.error.calls).toEqual([]);
});

test("watchForUpdates: checks on focus and stops after cleanup", async () => {
  const m = makeManual({ available: false });
  await m.ctrl.refreshSyncDiag("/proj");
  const checksBefore = m.checks.length;
  const listeners: Array<() => void> = [];
  const win = {
    addEventListener: (_: string, fn: () => void) => listeners.push(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.splice(listeners.indexOf(fn), 1),
  } as unknown as Pick<Window, "addEventListener" | "removeEventListener">;
  const stop = m.ctrl.watchForUpdates(win);
  listeners[0]!();
  await Promise.resolve();
  expect(m.checks.length).toBe(checksBefore + 1);
  stop();
  expect(listeners).toEqual([]);
});

// ── The host's status stream ─────────────────────────────────────────────────

const status = (over: Partial<SyncStatus> = {}): SyncStatus => ({
  state: "synced",
  projectDir: "/proj",
  lastSyncAt: "2026-10-28T11:58:00Z",
  ...over,
});

test("applyStatus: the open book's newest event is what the online copy last did", () => {
  const h = make();
  expect(h.ctrl.backup).toBeNull();
  h.ctrl.applyStatus(status({ state: "offline" }));
  expect(h.ctrl.backup).toMatchObject({ state: "offline", lastSyncAt: "2026-10-28T11:58:00Z" });
  h.ctrl.applyStatus(status({ state: "unsent" }));
  expect(h.ctrl.backup).toMatchObject({ state: "unsent" });
});

test("applyStatus: another book's event is ignored, and so is the old book's after a switch", () => {
  const h = make();
  h.ctrl.applyStatus(status({ projectDir: "/other" }));
  expect(h.ctrl.backup).toBeNull();
  h.ctrl.applyStatus(status());
  h.dir = "/other";
  expect(h.ctrl.backup).toBeNull();
});

test("the newer of the stream and the last manual Sync wins", async () => {
  const h = make();
  h.ctrl.applyStatus(status({ state: "unsent" }));
  await new Promise((r) => setTimeout(r, 5));
  h.sync.next = { status: "synced", message: "", mergedRemoteChanges: false };
  await h.ctrl.handleForceSync();
  expect(h.ctrl.backup).toMatchObject({ state: "synced" });
  await new Promise((r) => setTimeout(r, 5));
  h.ctrl.applyStatus(status({ state: "offline" }));
  expect(h.ctrl.backup).toMatchObject({ state: "offline" });
});

test("a failing safety net is kept apart from the backup state, and a finished pass clears it", () => {
  const h = make();
  h.ctrl.applyStatus(status({ state: "synced" }));
  h.ctrl.applyStatus(status({ state: "error", source: "versions", message: "Close the other program." }));
  expect(h.ctrl.versionsProblem).toEqual({ dir: "/proj", message: "Close the other program." });
  expect(h.ctrl.backup).toMatchObject({ state: "synced" });
  h.ctrl.applyStatus(status({ state: "unsent" }));
  expect(h.ctrl.versionsProblem).toBeNull();
});

test("an answer worked out from refs at open does not clear the versions warning", () => {
  const h = make();
  h.ctrl.applyStatus(status({ state: "error", source: "versions", message: "Close the other program." }));
  h.ctrl.applyStatus(status({ state: "synced", source: "local" }));
  expect(h.ctrl.versionsProblem).not.toBeNull();
  h.ctrl.applyStatus(status({ state: "synced", source: "network" }));
  expect(h.ctrl.versionsProblem).toBeNull();
});

test("the newest operation log the host names is kept for Version history", () => {
  const h = make();
  expect(h.ctrl.logFile).toBeNull();
  h.ctrl.applyStatus(status({ state: "error", logFile: "/logs/book.log" }));
  h.ctrl.applyStatus(status({ state: "idle" }));
  expect(h.ctrl.logFile).toBe("/logs/book.log");
});

test("opening a book reads what the host kept, unless a live event beat it", async () => {
  const kept = status({ state: "auth" });
  const h = makeSeeded(kept);
  await h.ctrl.refreshSyncDiag("/proj");
  await Promise.resolve();
  expect(h.ctrl.backup).toMatchObject({ state: "auth" });

  const live = makeSeeded(kept);
  live.ctrl.applyStatus(status({ state: "synced" }));
  await live.ctrl.refreshSyncDiag("/proj");
  await Promise.resolve();
  expect(live.ctrl.backup).toMatchObject({ state: "synced" });
});

test("a sign-in that was just saved answers a rejected one", async () => {
  const h = makeSeeded(null);
  h.ctrl.applyStatus(status({ state: "auth" }));
  await h.ctrl.refreshSyncDiag("/proj");
  expect(h.ctrl.backup).toBeNull();
  h.ctrl.applyStatus(status({ state: "offline" }));
  await h.ctrl.refreshSyncDiag("/proj");
  expect(h.ctrl.backup).toMatchObject({ state: "offline" });
});

function makeSeeded(kept: SyncStatus | null) {
  const h = make();
  h.ctrl = new SyncController({
    syncChanges: (d) => h.sync.fn(d),
    repair: () => Promise.reject(new Error("not wired")),
    diagnose: () => Promise.resolve(DIAG),
    getStatus: () => Promise.resolve(kept),
    currentDir: () => h.dir,
    toast: () => h.toast,
    onSyncCompleted: () => {},
    onFilesChanged: () => {},
  });
  return h;
}

// ── Quieter, keyed notices and the host's new status fields (WP-A) ───────────

test("every outcome toast of an action shares one key, so the next replaces the last", async () => {
  const m = makeManual({ sync: { status: "synced", message: "", mergedRemoteChanges: false } });
  await m.ctrl.handleForceSync();
  await m.ctrl.handleForceSync();
  // The "Backed up" toast itself comes from the page (onSyncCompleted); a failure comes from here.
  const bad = makeManual({ sync: { status: "error", message: "The online copy is full." } });
  await bad.ctrl.handleForceSync();
  expect(bad.toast.show.calls[0]).toEqual(["The online copy is full.", "error", undefined, undefined, "sync-outcome"]);
});

test("the host's ahead / behind / decide fields are read when present and ignored when absent", () => {
  const h = make();
  h.ctrl.applyStatus({ state: "synced", projectDir: "/proj", lastSyncAt: null } as SyncStatus);
  expect(h.ctrl.backup).toMatchObject({ state: "synced" });
  expect(h.ctrl.backup?.ahead).toBeUndefined();
  h.ctrl.applyStatus({ state: "unsent", projectDir: "/proj", lastSyncAt: null, ahead: 3, behind: true, decide: 2, source: "local" } as unknown as SyncStatus);
  expect(h.ctrl.backup).toMatchObject({ state: "unsent", ahead: 3, behind: true, decide: 2, local: true });
  expect(h.ctrl.updatesAvailable).toBe(true);
});

test("a reload after a pass that wrote files stays quiet; one after a pass that wrote nothing does not", async () => {
  const wrote = makeManual({ sync: { status: "synced", message: "", mergedRemoteChanges: true, filesChanged: true } });
  expect(wrote.ctrl.passTouchedFiles).toBe(false);
  await wrote.ctrl.handleForceSync();
  expect(wrote.ctrl.passTouchedFiles).toBe(true);
  const none = makeManual({ sync: { status: "up-to-date", message: "" } });
  await none.ctrl.handleForceSync();
  expect(none.ctrl.passTouchedFiles).toBe(false);
  // The host's own pass reports its writes through the page.
  none.ctrl.noteFilesWritten();
  expect(none.ctrl.passTouchedFiles).toBe(true);
});

test("the first answer to the check for online changes is recorded", async () => {
  const m = makeManual({ available: false });
  expect(m.ctrl.checkedDir).toBe(null);
  await m.ctrl.refreshSyncDiag("/proj");
  await m.ctrl.checkForUpdates();
  expect(m.ctrl.checkedDir).toBe("/proj");
});

test("a pass that finds the online copy gone is recorded as not-found", async () => {
  const m = makeManual({ showless: true, sync: { status: "not-found", message: "x" } as unknown as SyncOutcome });
  await m.ctrl.handleForceSync();
  expect(m.ctrl.backup).toMatchObject({ state: "not-found" });
});

test("a host 'syncing' right after an instant local 'synced' does not flash 'Sending…'", () => {
  const h = make();
  h.ctrl.applyStatus({ state: "synced", projectDir: "/proj", lastSyncAt: null, source: "local" } as unknown as SyncStatus);
  h.ctrl.applyStatus({ state: "syncing", projectDir: "/proj", lastSyncAt: null } as SyncStatus);
  expect(h.ctrl.backup).toMatchObject({ state: "synced", local: true });
  h.ctrl.applyStatus({ state: "synced", projectDir: "/proj", lastSyncAt: "2026-11-07T10:00:00Z", source: "network" } as unknown as SyncStatus);
  expect(h.ctrl.backup?.local).toBeUndefined();
});

test("a host 'syncing' well after the local answer is a real pass and shows", () => {
  const h = make();
  const realNow = Date.now;
  let t = 1_000_000;
  Date.now = () => t;
  try {
    h.ctrl.applyStatus({ state: "synced", projectDir: "/proj", lastSyncAt: null, source: "local" } as unknown as SyncStatus);
    t += 10_000;
    h.ctrl.applyStatus({ state: "syncing", projectDir: "/proj", lastSyncAt: null } as SyncStatus);
    expect(h.ctrl.backup).toMatchObject({ state: "syncing" });
  } finally {
    Date.now = realNow;
  }
});

test("a 'syncing' after a network 'synced' shows, and a pass ending in error replaces the answer", () => {
  const h = make();
  h.ctrl.applyStatus({ state: "synced", projectDir: "/proj", lastSyncAt: "2026-11-07T10:00:00Z", source: "network" } as unknown as SyncStatus);
  h.ctrl.applyStatus({ state: "syncing", projectDir: "/proj", lastSyncAt: null } as SyncStatus);
  expect(h.ctrl.backup).toMatchObject({ state: "syncing" });
  h.ctrl.applyStatus({ state: "error", projectDir: "/proj", lastSyncAt: null, message: "The online copy is full." } as SyncStatus);
  expect(h.ctrl.backup).toMatchObject({ state: "error", message: "The online copy is full." });
});

test("a failed check for online changes is still an answer: the bar stops 'Checking online…'", async () => {
  for (const reason of ["offline", "auth", "not-found", "no-remote"]) {
    const m = makeManual({ reason, host: reason === "not-found" ? "github" : undefined });
    await m.ctrl.refreshSyncDiag("/proj");
    await m.ctrl.checkForUpdates();
    expect(m.ctrl.checkedDir).toBe("/proj");
    if (reason === "not-found") expect(m.ctrl.backup).toMatchObject({ state: "not-found", host: "github" });
    if (reason !== "no-remote") expect(m.ctrl.backup).toMatchObject({ state: reason });
  }
});

test("automatic passes read the files again when more join, never with a notice, and never for a reader", async () => {
  const m = makeManual({ auto: true });
  const found = (decide?: number) => m.ctrl.applyStatus(status({ state: "unsent", decide } as Partial<SyncStatus>));
  found(1);
  await Promise.resolve();
  const once = m.reviews.length;
  expect(once).toBeGreaterThan(0);
  found(1);
  expect(m.reviews.length).toBe(once);
  found(3);
  expect(m.reviews.length).toBeGreaterThan(once);
  expect(m.ctrl.backup).toMatchObject({ decide: 3 });
  expect(m.show.calls).toEqual([]);
  const reader = makeManual({ auto: true, reader: true });
  reader.ctrl.applyStatus(status({ state: "unsent", decide: 1 } as Partial<SyncStatus>));
  expect(reader.show.calls).toEqual([]);
});

test("offline, then a successful check: the failure is cleared and the bar can say something true again", async () => {
  const m = makeManual({ reason: "offline", available: false });
  await m.ctrl.refreshSyncDiag("/proj");
  await m.ctrl.checkForUpdates();
  expect(m.ctrl.backup).toMatchObject({ state: "offline" });
  m.state.reason = undefined;
  await m.ctrl.checkForUpdates();
  expect(m.ctrl.backup).toBe(null);
  expect(m.ctrl.checkedDir).toBe("/proj");
});

test("auth, then a sign-in (the diagnosis refresh): the 'sign in' record goes", async () => {
  const m = makeManual({ reason: "auth", available: false });
  await m.ctrl.refreshSyncDiag("/proj");
  await m.ctrl.checkForUpdates();
  expect(m.ctrl.backup).toMatchObject({ state: "auth" });
  m.state.reason = undefined;
  await m.ctrl.refreshSyncDiag("/proj");
  expect(m.ctrl.backup).toBe(null);
});

test("a failed record never lends its time to the host's status", () => {
  const h = make();
  h.ctrl.applyStatus({ state: "synced", projectDir: "/proj", lastSyncAt: null } as SyncStatus);
  (h.ctrl as unknown as { lastManual: unknown }).lastManual = { dir: "/proj", state: "offline", at: "2026-11-07T10:00:00Z" };
  expect(h.ctrl.backup?.lastSyncAt).toBe(null);
});

test("a host pass counts as touching files from its 'syncing' (even a skipped one) until its final status", () => {
  const h = make();
  h.ctrl.applyStatus({ state: "synced", projectDir: "/proj", lastSyncAt: null, source: "local" } as unknown as SyncStatus);
  expect(h.ctrl.passTouchedFiles).toBe(false);
  h.ctrl.applyStatus({ state: "syncing", projectDir: "/proj", lastSyncAt: null } as SyncStatus); // the flicker guard skips it
  expect(h.ctrl.backup).toMatchObject({ state: "synced" });
  expect(h.ctrl.passTouchedFiles).toBe(true);
  h.ctrl.applyStatus({ state: "synced", projectDir: "/proj", lastSyncAt: "2026-11-07T10:00:00Z" } as SyncStatus);
  expect(h.ctrl.passTouchedFiles).toBe(false);
});

// ── The Main draft's new work, on another draft (#524) ──────────────────────

const MAIN_PROMPT = (n: number) => `The Main draft has ${n} ${n === 1 ? "change" : "changes"} this draft doesn't have yet.`;

test("a tick that finds new Main draft work prompts once, with Bring in…", async () => {
  const m = makeManual({ auto: true });
  m.ctrl.applyStatus(status({ fromMain: 3 } as Partial<SyncStatus>));
  expect(m.ctrl.mainDraftAhead).toBe(3);
  expect(m.show.calls).toHaveLength(1);
  const [message, , duration, action, key] = m.show.calls[0]!;
  expect([message, duration, action?.label, key]).toEqual([MAIN_PROMPT(3), 0, "Bring in…", "new-main-draft"]);
  // The same count again is no news; more is.
  m.ctrl.applyStatus(status({ fromMain: 3 } as Partial<SyncStatus>));
  expect(m.show.calls).toHaveLength(1);
  m.ctrl.applyStatus(status({ fromMain: 5 } as Partial<SyncStatus>));
  expect(m.show.calls[1]![0]).toBe(MAIN_PROMPT(5));
  // Its button shows what there is to bring in; nothing happens by itself.
  action!.onClick();
  expect(m.onReviewMainDraft.calls).toHaveLength(1);
  expect(m.pulls).toEqual([]);
});

test("nothing waiting from the Main draft drops the prompt; a reader is never prompted", () => {
  const m = makeManual({ auto: true });
  m.ctrl.applyStatus(status({ fromMain: 2 } as Partial<SyncStatus>));
  m.ctrl.applyStatus(status({ fromMain: 0 } as Partial<SyncStatus>));
  expect(m.ctrl.mainDraftAhead).toBe(0);
  expect(m.dismissKey.calls).toContainEqual(["new-main-draft"]);
  const reader = makeManual({ auto: true, reader: true });
  reader.ctrl.applyStatus(status({ fromMain: 2 } as Partial<SyncStatus>));
  expect(reader.show.calls).toEqual([]);
});

test("with automatic backing up off, the update check counts the Main draft's work when it has moved", async () => {
  const m = makeManual({ available: false });
  m.state.mainMoved = true;
  m.state.mainCount = 4;
  await m.ctrl.refreshSyncDiag("/proj");
  await new Promise((r) => setTimeout(r, 0));
  expect(m.ctrl.mainDraftAhead).toBe(4);
  expect(m.show.calls.map((c) => c[0])).toEqual([MAIN_PROMPT(4)]);
  // Not moved: nothing is counted or said.
  const still = makeManual({ available: false });
  still.state.mainCount = 4;
  await still.ctrl.refreshSyncDiag("/proj");
  await new Promise((r) => setTimeout(r, 0));
  expect(still.ctrl.mainDraftAhead).toBe(0);
  expect(still.show.calls).toEqual([]);
});

// ── Review 01: failures in a row, the last send kept, the word held through a pass ──

test("two sends that fail in a row (not offline) put Repair beside Try again; a good send resets it", async () => {
  const h = make();
  h.sync.next = { status: "error", message: "Sending didn't finish." } as SyncOutcome;
  await h.ctrl.handleForceSync(undefined, true);
  expect(h.ctrl.failingAgain).toBe(false);
  await h.ctrl.handleForceSync(undefined, true);
  expect(h.ctrl.failingAgain).toBe(true);
  h.sync.next = { status: "synced", message: "", mergedRemoteChanges: false, filesChanged: false };
  await h.ctrl.handleForceSync(undefined, true);
  expect(h.ctrl.failingAgain).toBe(false);
});

test("the last successful send is kept across restarts in the store it is given", async () => {
  const kept = new Map<string, string>();
  const store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
  const first = new SyncController({
    syncChanges: () => Promise.resolve({ status: "synced", message: "", mergedRemoteChanges: false, filesChanged: false }),
    repair: () => Promise.reject(new Error("no")),
    diagnose: () => Promise.resolve(DIAG),
    currentDir: () => "/proj",
    toast: () => null,
    onSyncCompleted: () => {},
    onFilesChanged: () => {},
    store,
  });
  await first.handleForceSync(undefined, true);
  const at = first.lastSentAt;
  expect(at).toBeGreaterThan(0);
  // A new session: nothing sent yet in it, and still it knows.
  const later = new SyncController({ syncChanges: () => Promise.reject(new Error("offline")), repair: () => Promise.reject(new Error("no")), diagnose: () => Promise.resolve(DIAG), currentDir: () => "/proj", toast: () => null, onSyncCompleted: () => {}, onFilesChanged: () => {}, store });
  expect(later.lastSentAt).toBe(at);
});

test("while a pass runs, what the online copy said before it is held; after, the new word stands", async () => {
  let release: (o: SyncOutcome) => void = () => {};
  const h = make();
  h.sync.next = { status: "auth", message: "" } as SyncOutcome;
  await h.ctrl.handleForceSync(undefined, true);
  expect(h.ctrl.settledBackup?.state).toBe("auth");
  // Try again, still running.
  (h.sync as unknown as { fn: () => Promise<SyncOutcome> }).fn = () => new Promise<SyncOutcome>((r) => (release = r));
  const running = h.ctrl.handleForceSync(undefined, true);
  expect(h.ctrl.passing).toBe(true);
  expect(h.ctrl.settledBackup?.state).toBe("auth");
  release({ status: "error", message: "Sending didn't finish." } as SyncOutcome);
  await running;
  expect(h.ctrl.passing).toBe(false);
  expect(h.ctrl.settledBackup?.state).toBe("error");
});

test("Get latest asked for inline says why it failed and toasts nothing", async () => {
  const m = makeManual({ latest: { status: "offline", message: "" } as SyncOutcome });
  const r = await m.ctrl.handleGetLatest(undefined, true);
  expect(r.done).toBe(false);
  expect(r).toHaveProperty("message");
  expect(m.show.calls).toEqual([]);
});

test("a draft switch reads what waits again: never the counts of the draft before", async () => {
  const m = makeManual();
  await m.ctrl.loadReview();
  const before = m.reviews.length;
  m.ctrl.draftChanged();
  expect(m.ctrl.review).toBe(null);
  await Promise.resolve();
  expect(m.reviews.length).toBe(before + 1);
});
