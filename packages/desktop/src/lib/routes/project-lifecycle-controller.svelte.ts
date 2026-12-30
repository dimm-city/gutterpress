/**
 * ProjectLifecycleController — the single owner of the open/close project
 * lifecycle, following the rune-class-controller pattern of
 * `ProjectSessionController` / `SyncController` / `PageNavController`.
 *
 * Owns the folder-open pipeline (`startFolderPreview` and its
 * `folderOpenEpoch`/`superseded()` concurrency guard), `setUpAsBook`'s
 * epoch/busy management, `stopPreview`, `openUrl`'s reset path, and
 * `cancelOpen` (the initial-open "Cancel" affordance) — every call site that
 * touches `folderOpenEpoch`.
 *
 * `stopPreview`, `openUrl`, and `startFolderPreview`'s catch all funnel through
 * ONE `resetWorkspace()` — teardown paths that each hand-list a subset of the
 * same 30+ `$state` fields diverge (that is how a Cancel-closes-project defect
 * slipped in). It directly resets the session-identity fields this controller
 * owns, then calls the single injected `deps.resetExtras()` for state that must
 * stay page-local (the Problems panel, the editor pane/buffer, the folder
 * watcher, pageNav's counters, and the crash-recovery scan state) — a single
 * registered callback, not a hand-list. Fields that are genuinely NOT part of
 * "workspace reset" (`openError` / `urlPreviewError` / `saveWarning` / `busy` /
 * `busyLabel`) are deliberately left OUT of `resetWorkspace()` — they are set
 * explicitly by whichever flow needs them; unifying them here would blur
 * error-display state with workspace-empty state.
 *
 * Host coupling is injected (mirroring every other controller) so
 * this stays testable with fakes and PWA-clean (§8): the preview
 * start/stop round-trips, `ProjectSessionController` (composed by reference,
 * not duplicated), the shared `pageNav` / `zoomView` controller instances,
 * the editor buffer's flush/reset, the folder watcher, the crash-recovery
 * scan trigger, and the toast surface. `PersistedProjectState` /
 * `ProjectBookEntry` are type-only imports — ZERO `node:*` / lib value
 * imports. `basenameOf` is a pure string helper (see `platform/paths.ts`'s
 * own PWA-clean header) and is safe to import directly.
 *
 * Export (`ExportController`) and the crash-recovery scan
 * (`CrashRecoveryController`) are NOT owned here — this controller is scoped
 * to the open/reset lifecycle only. `resetExtras` still reaches into the
 * crash-recovery reset (`crashRecovery.reset()`) and
 * `pendingRecoveryScanDir` so every teardown clears them.
 */

import { basenameOf } from "../platform/paths";
import { reduceRestore, type RestoreView } from "../loading/activity-stage";
import type { RestoreProgressEvent } from "../platform/shared-types";
import type { ProjectBookEntry } from "./project-session-controller.svelte";
import type { PersistedProjectState } from "./page-types";

/** Minimal toast surface the controller drives (mirrors `SyncController`'s `SyncToast`). */
interface ProjectLifecycleToast {
  info?(message: string): void;
  error(message: string): void;
  show(message: string, type: "warning" | "error", duration?: number, action?: { label: string; onClick: () => void }): void;
}

/** The bits of `startPreview`'s result this controller reads. */
export type ProjectLifecyclePreviewResult =
  | {
      previewStarted: true;
      url: string;
      title: string | null;
      restoredExtensions?: ProjectLifecycleRestore;
    }
  | {
      previewStarted: false;
      title: string | null;
      error: string;
      restoredExtensions?: ProjectLifecycleRestore;
    };

/** Pinned extensions the host downloaded (or failed to) while opening the book. */
export interface ProjectLifecycleRestore {
  installed: string[];
  failed: Array<{ use: string; message: string }>;
  /** npm could not be reached, so nothing in `failed` was downloaded. */
  offline?: boolean;
}

/** Composed `ProjectSessionController` surface (the bits this controller drives/reads). */
interface ProjectLifecycleProjectSession {
  repoRoot: string | null;
  books: ProjectBookEntry[];
  activeBookDir: string | null;
  activeBookHasManifest: boolean;
  /** Set when opening put an interrupted revision switch right. */
  repairNotice?: string | null;
  /** A switch is still unfinished after the repair: saving is paused. */
  switchUnfinished?: boolean;
  /** Read after classify() resolves — gates the post-open diagnosis refresh. */
  projectCapabilities: { canSnapshot: boolean } | null;
  reset(): void;
  classify(dir: string): Promise<void>;
}

/** Composed `PageNavController` surface touched during an open (teardown counters live in `resetExtras`). */
interface ProjectLifecyclePageNav {
  totalPages: number;
  currentPage: number;
}

/** Composed `ZoomViewController` surface touched by per-project restore. */
interface ProjectLifecycleZoomView {
  restoreSplitRatio(ratio: number): void;
}

export interface ProjectLifecycleDeps {
  /** Host round-trip: start the preview server for a folder. */
  startPreviewHost: (input: {
    key: string;
    displayName: string;
  }) => Promise<ProjectLifecyclePreviewResult>;
  /** Host round-trip: stop the preview server. */
  stopPreviewHost: () => Promise<unknown>;
  /** Host round-trip: scaffold manifest/book.css/git for a loose folder. */
  adoptFolder: (dir: string) => Promise<unknown>;
  /** Invalidate the cached discovered-projects list after adopting a folder. */
  invalidateDiscoveredProjects: () => void;
  /** The composed classification controller (reset + fired on every open). */
  projectSession: ProjectLifecycleProjectSession;
  /** Clear the composed SyncController's diagnosis before classifying a new dir. */
  clearSyncDiag: () => void;
  /**
   * Refresh the composed SyncController's remote diagnosis for the opened
   * project. MUST be called only after `currentDir` is assigned (the
   * SyncController's stale-guard compares the diagnosed dir against
   * currentDir, so an earlier call — e.g. from the classify() chain — is
   * deterministically discarded on every open) and keyed to the SAME
   * targetDir that currentDir was assigned (the picked dir may have been
   * retargeted to a book).
   */
  refreshSyncDiag: (dir: string) => void;
  /** The composed PageNavController instance (shared reference). */
  pageNav: ProjectLifecyclePageNav;
  /** The composed ZoomViewController instance (shared reference). */
  zoomView: ProjectLifecycleZoomView;
  /** Seed the settings store's split-ratio override on restore (#103) — keeps
   * the durable default and the just-restored per-project ratio consistent so
   * the async settings-load can't clobber it. */
  setSplitRatioSetting: (value: number) => void;
  /** Seed the pending page restore consumed by PreviewEventController. */
  setPendingRestore: (page: number | null) => void;
  /**
   * Read the per-project page/split state for a directory.
   *
   * Owned by this controller rather than passed in by the caller: the state is
   * WRITTEN under the RESOLVED book dir, while a caller only knows the dir the
   * user PICKED — which differ exactly when the session retargets (an open
   * keyed to the repo root, or to a folder inside a book), so a caller-keyed
   * read misses and the book opens at page 1. Only this controller knows the
   * resolved target, so only it can key the read correctly.
   */
  getDesktopProjectState: (dir: string) => Promise<PersistedProjectState | null>;
  /** Re-arm PreviewEventController's first-render-only success toast gate. */
  resetFirstRenderGate: () => void;
  /** Flush the editor buffer's pending save; false means the transition must stop. */
  flushBuffer: () => Promise<boolean>;
  /**
   * Leaving the open file (opening/switching a project or book, closing the
   * project): like `flushBuffer`, but with autosave off it asks Save / Don't
   * Save / Cancel first. False means the transition must stop. Defaults to
   * `flushBuffer`; "Try preview again" keeps `flushBuffer` — it isn't leaving.
   */
  leaveBuffer?: () => Promise<boolean>;
  /** Reset the editor buffer's in-memory state (no-op if there is no buffer). */
  resetBuffer: () => void;
  /** Fire-and-forget: preload the first file into the editor buffer. */
  ensureEditorFile: () => void;
  /** Start watching the opened folder for external edits. */
  startFolderWatch: (dir: string) => void;
  /** Whether the start-screen landing layer is currently visible. */
  isLandingVisible: () => boolean;
  /** Defer the crash-recovery scan until the landing dismisses. */
  setPendingRecoveryScanDir: (dir: string | null) => void;
  /** Run the crash-recovery scan immediately (landing already dismissed). */
  scanForRecovery: (dir: string) => void;
  /** Leave the start screen (see +page.svelte's dismissLanding doc). */
  dismissLanding: (runPendingRecoveryScan?: boolean) => void;
  /** The live toast surface, or null when unavailable. */
  toast: () => ProjectLifecycleToast | null;
  /** Open Book setup on its Extensions tab (where a missing extension's Install button is). */
  openExtensions?: () => void;
  /** Clear stale problems/log-path state for the project a new open targets. */
  clearStaleProjectState: () => void;
  /**
   * The single page-local reset hook for state this controller does not own:
   * the Problems panel (`problems`/`problemsError`/`problemsOpen`), the
   * workspace `mode` switch, the
   * editor buffer, the folder watcher, `pageNav`'s counters, and
   * the crash-recovery scan state (`crashRecovery.reset()` and
   * `pendingRecoveryScanDir`). Called once from `resetWorkspace()` so every
   * teardown path clears the SAME set.
   */
  resetExtras: () => void;
  /**
   * Fired once a folder open/switch is committed (the buffer flushed), before
   * anything is replaced. For session-scoped view state that must not follow
   * the writer into the next book (Focus). Close/URL paths use `resetExtras`.
   */
  onProjectSwitch?: () => void;
}

export class ProjectLifecycleController {
  // ── Public rune state (read by the template; mutated only via methods) ──────
  previewUrl = $state<string | null>(null);
  currentDir = $state<string | null>(null);
  /** Adapter-precomputed display name (#49) for the open folder, or null when opened by raw key. */
  currentFolderDisplayName = $state<string | null>(null);
  currentUrl = $state<string | null>(null);
  sourceMode = $state<"folder" | "url">("folder");
  docTitle = $state<string | null>(null);
  busy = $state(false);
  busyLabel = $state("");
  /**
   * The open-time extension download in flight (pushed from the host while
   * `startPreviewHost` is still pending), or null. Feeds the open indicator's
   * "Downloading extensions" stage; the end result still arrives as the toast.
   */
  restore = $state<RestoreView | null>(null);
  rendering = $state(false);
  renderProgressPage = $state(0);
  renderCompleteOverlay = $state(false);
  openError = $state<string | null>(null);
  /** Preview generation failed, but the folder workspace remains open/editable. */
  previewError = $state<string | null>(null);
  urlPreviewError = $state<string | null>(null);
  saveWarning = $state<string | null>(null);
  /** Default true (banner hidden) until host classification proves the manifest is absent. */
  currentFolderHasManifest = $state(true);
  adoptBannerDismissed = $state(false);
  adopting = $state(false);

  private deps: ProjectLifecycleDeps;

  // Single-flight guard for the open pipeline: every open intent
  // (startFolderPreview's default param, setUpAsBook, openUrl, cancelOpen)
  // claims the epoch synchronously at its entry point with no await before the
  // claim, so "last user action wins" is guaranteed at the intent boundary,
  // never "last fetch to resolve wins". A superseded call's continuations bail
  // after every await instead of overwriting the newer open's state.
  private folderOpenEpoch = 0;

  constructor(deps: ProjectLifecycleDeps) {
    this.deps = deps;
  }

  /**
   * ONE workspace-reset function every teardown path calls. Resets the
   * session-identity state this controller owns, then delegates to the single
   * injected `resetExtras()` for the page-local state. Deliberately does NOT
   * touch `openError`/`urlPreviewError`/`saveWarning`/`busy`/`busyLabel` —
   * those are error/busy signals each flow sets explicitly, not "workspace"
   * state.
   */
  private resetWorkspace(): void {
    this.previewUrl = null;
    this.currentDir = null;
    this.currentFolderDisplayName = null;
    this.currentUrl = null;
    this.docTitle = null;
    this.previewError = null;
    this.rendering = false;
    this.renderProgressPage = 0;
    this.renderCompleteOverlay = false;
    this.deps.projectSession.reset();
    this.deps.clearSyncDiag();
    this.deps.resetExtras();
  }

  /** Fold a pushed restore event into `restore` (subscribed once by the page). */
  onRestoreProgress(event: RestoreProgressEvent): void {
    // Only an open in flight can be waiting on a download; a stray event from a
    // superseded or already-finished open must not paint a stale stage.
    this.restore = this.busy ? reduceRestore(this.restore, event) : null;
  }

  /**
   * The ONE open-a-project-folder pipeline.
   *
   * The per-project restore state is fetched HERE, keyed to the RESOLVED book
   * dir, instead of being handed in by the caller — a caller could only key
   * it to the dir the user PICKED, which is the wrong key whenever
   * classification retargets (see `getDesktopProjectState`'s doc comment).
   * The read is a local prefs file; doing it after classify costs a
   * millisecond and is correct. The epoch is
   * claimed synchronously at call time, so "last click wins" holds.
   *
   * `epoch` defaults to claiming a fresh epoch; callers with work between their
   * intent and this call (setUpAsBook's adopt) pass their pre-claimed epoch.
   */
  async startFolderPreview(
    dir: string,
    label?: string,
    displayName: string | null = null,
    epoch = ++this.folderOpenEpoch,
  ): Promise<boolean> {
    const d = this.deps;
    const superseded = () => epoch !== this.folderOpenEpoch;
    this.busy = true;
    // Say WHICH book is opening; callers with a more specific verb pass their own.
    this.busyLabel = label ?? `Opening ${displayName ?? basenameOf(dir)}…`;
    this.restore = null;
    try {
      // Flush before classification resets the current ProjectSession. The
      // dirty-state POST to main is only best-effort; this direct result is the
      // authority for whether replacing the workspace is safe.
      const flushed = await (d.leaveBuffer ?? d.flushBuffer)();
      if (superseded()) return false;
      if (!flushed) return false;
      this.openError = null;
      this.previewError = null;
      this.urlPreviewError = null;
      this.saveWarning = null;
      this.renderCompleteOverlay = false;
      // A new project/document session is starting — re-arm the first-render
      // success toast so this session's initial render still gets one.
      d.resetFirstRenderGate();
      d.onProjectSwitch?.();
      // Book switcher: classify the PICKED folder first, before any content
      // pipeline opens — see ProjectSessionController's book-switcher note.
      const previousRepoRoot = d.projectSession.repoRoot;
      d.projectSession.reset();
      d.clearSyncDiag();
      await d.projectSession.classify(dir);
      if (superseded()) return false;
      const targetDir = d.projectSession.activeBookDir ?? dir;
      // The book was repaired before anything read it; say so. One that couldn't be put back is
      // the indicator's "Saving is paused", not a notice as well.
      if (d.projectSession.repairNotice && !d.projectSession.switchUnfinished) d.toast()?.show(d.projectSession.repairNotice, "warning", 15000);
      // One quiet notice when the tracked "project" turns out to be a whole
      // repo rather than just the folder the author picked. Once per repo per
      // session — not on every subsequent switch between known books.
      if (
        d.projectSession.repoRoot &&
        d.projectSession.repoRoot !== previousRepoRoot &&
        (targetDir !== dir || dir !== d.projectSession.repoRoot)
      ) {
        d.toast()?.info?.(
          `This book is part of ${basenameOf(d.projectSession.repoRoot)} — opened the whole folder.`,
        );
      }
      // #49: the app-facing contract takes a FolderRef. Once retargeted,
      // prefer the resolved book's own title over the caller-supplied
      // displayName, which described the picked folder.
      const targetDisplayName =
        targetDir === dir
          ? (displayName ?? basenameOf(targetDir))
          : (d.projectSession.books.find((b) => b.path === targetDir)?.title ?? basenameOf(targetDir));
      // New folder: clear any file selected from the previous project now that
      // its flush has succeeded, so the editor does not point at a stale path.
      // The flush MUST happen BEFORE startPreviewHost below (#7 fix): the host
      // establishes the NEW workspace's fs-route authorization root before it
      // attempts preview generation. Flushing
      // AFTER that call would race the pending write for the OLD project
      // against the root having already moved — the write would fall outside
      // the new root, get rejected 403, and the buffer would still be reset,
      // silently discarding the edit with no disk write.
      if (this.currentDir !== targetDir) {
        d.resetBuffer();
      }
      // Keyed to the RESOLVED book, and started before the (slow) preview host
      // call so the read still overlaps it.
      const restoreState = d.getDesktopProjectState(targetDir).catch(() => null);
      const data = await d.startPreviewHost({ key: targetDir, displayName: targetDisplayName });
      if (superseded()) return false;
      this.announceRestore(data.restoredExtensions);
      this.sourceMode = "folder";
      this.currentDir = targetDir;
      this.currentFolderDisplayName = targetDisplayName;
      this.currentUrl = null;
      // Refresh the remote diagnosis for any local-git project — NOW, after
      // currentDir is assigned and keyed to the same targetDir, so the
      // SyncController's stale-guard accepts the result. (Fired from
      // projectSession.classify() with the PICKED dir before currentDir is set,
      // it would be discarded on every open, leaving syncDiag null all session:
      // Sync-now hidden and reconnect routing broken.) Gated on canSnapshot —
      // true exactly for local-git-folder sources; the diagnosis itself decides
      // syncability.
      if (d.projectSession.projectCapabilities?.canSnapshot) {
        d.refreshSyncDiag(targetDir);
      }
      // Classification uses the lib's one recognized-filename list. A loose
      // folder still opens successfully, then gets the non-blocking setup banner.
      this.currentFolderHasManifest = d.projectSession.activeBookHasManifest;
      this.adoptBannerDismissed = false;
      // Clear stale problems/log-path from the previous project immediately so
      // the badge/panel/Version history don't show the old project's data while
      // the new one renders.
      d.clearStaleProjectState();
      // Preload the first file into the editor buffer when a folder opens.
      void d.ensureEditorFile();
      this.docTitle = data.title ?? null;
      // A folder is open regardless of whether its preview could be generated.
      // Force iframe remount by nulling first; a failure gets an in-pane repair
      // view while the file tree/editor remain usable.
      this.previewUrl = null;
      this.previewError = data.previewStarted ? null : data.error;
      this.rendering = false;
      this.renderProgressPage = 0;
      d.pageNav.totalPages = 0;
      d.pageNav.currentPage = 1;
      if (data.previewStarted) {
        await Promise.resolve();
        if (superseded()) return false;
        this.previewUrl = data.url;
        this.rendering = true;
      }
      // Settle the restore-state read here, where it is applied.
      const restored = await restoreState;
      if (superseded()) return false;
      d.setPendingRestore(
        restored?.currentPage && restored.currentPage > 1 ? restored.currentPage : null,
      );
      if (typeof restored?.splitPaneRatio === "number") {
        d.zoomView.restoreSplitRatio(restored.splitPaneRatio);
        // Mirror the durable settings value to the per-project ratio so the
        // async settings load / onSettingsChange sink can't overwrite it.
        d.setSplitRatioSetting(restored.splitPaneRatio);
      }
      // A startup preview failure must reveal the retained workspace error pane
      // instead of leaving the welcome layer held over it indefinitely.
      const landingWasVisible = d.isLandingVisible();
      if (!data.previewStarted && landingWasVisible) d.dismissLanding(false);
      // Crash-recovery offer (#44): defer only while a successful preview is
      // intentionally rendering behind the startup landing.
      if (data.previewStarted && landingWasVisible) d.setPendingRecoveryScanDir(targetDir);
      else d.scanForRecovery(targetDir);
      // Start watching for external edits.
      d.startFolderWatch(targetDir);
      return true;
    } catch (e) {
      // A superseded open must not clear the newer open's state or surface
      // its own stale error.
      if (superseded()) return false;
      // Route through the SAME resetWorkspace() the other two teardown paths
      // use, never a narrower hand-list — so a failed open also clears
      // Problems/pageNav/the editor pane/the buffer/the folder watcher/the
      // crash-recovery scan state.
      this.resetWorkspace();
      this.openError = e instanceof Error ? e.message : String(e);
      // The start screen re-appears on its own (landingVisible derived: the
      // workspace is empty again) and shows the error alongside recents and
      // create/open actions.
      return false;
    } finally {
      if (!superseded()) {
        this.busy = false;
        this.busyLabel = "";
        this.restore = null;
      }
    }
  }

  /**
   * Say what opening the book downloaded, through the toast every other
   * ambient notice uses. A failed download is not an open failure: the book
   * opens and the extension's row in Book setup › Extensions is the way to retry.
   */
  private announceRestore(restore: ProjectLifecycleRestore | undefined): void {
    if (!restore) return;
    const toast = this.deps.toast();
    if (restore.installed.length > 0) {
      toast?.info?.(`Downloaded ${restore.installed.join(", ")}, pinned in this book's manifest.`);
    }
    // One notice however many failed: the advice is the same for each, so
    // repeating it per package only stacks identical toasts. It stays until
    // dismissed (the book is rendering without formatting its author chose,
    // and a 4-second notice is gone before its button can be reached), with a
    // button to where Install is. Offline is an error — nothing can be fixed
    // until the author is online; any other failure is a warning.
    const [first, ...others] = restore.failed;
    if (first) {
      const uses = restore.failed.map((f) => f.use).join(", ");
      const message = restore.offline
        ? `You're offline, and this book's ${others.length === 0 ? "extension isn't" : "extensions aren't"} installed yet (${uses}). ` +
          `Connect to the internet to install ${others.length === 0 ? "it" : "them"}. The book opened without ${others.length === 0 ? "it" : "them"}.`
        : others.length === 0
          ? `Couldn't download ${first.use} (${first.message.replace(/[.\s]+$/, "")}). The book opened without it.`
          : `Couldn't download ${restore.failed.length} extensions (${uses}). The book opened without them.`;
      const open = this.deps.openExtensions;
      toast?.show(message, restore.offline ? "error" : "warning", 0, open ? { label: "Open Book setup", onClick: open } : undefined);
    }
  }

  /** Retry only preview generation for the already-open folder workspace. */
  async retryPreview(): Promise<boolean> {
    const d = this.deps;
    const dir = this.currentDir;
    if (!dir || this.sourceMode !== "folder" || this.busy) return false;
    const epoch = ++this.folderOpenEpoch;
    this.busy = true;
    this.busyLabel = "Trying preview again…";
    this.restore = null;
    try {
      if (!(await d.flushBuffer())) return false;
      if (epoch !== this.folderOpenEpoch) return false;
      d.resetFirstRenderGate();
      const data = await d.startPreviewHost({
        key: dir,
        displayName: this.currentFolderDisplayName ?? basenameOf(dir),
      });
      if (epoch !== this.folderOpenEpoch) return false;
      this.announceRestore(data.restoredExtensions);
      this.docTitle = data.title ?? this.docTitle;
      this.previewUrl = null;
      this.renderProgressPage = 0;
      d.pageNav.totalPages = 0;
      d.pageNav.currentPage = 1;
      if (!data.previewStarted) {
        this.previewError = data.error;
        this.rendering = false;
        return false;
      }
      this.previewError = null;
      await Promise.resolve();
      if (epoch !== this.folderOpenEpoch) return false;
      this.previewUrl = data.url;
      this.rendering = true;
      return true;
    } catch (e) {
      if (epoch !== this.folderOpenEpoch) return false;
      this.previewError = e instanceof Error ? e.message : String(e);
      this.rendering = false;
      return false;
    } finally {
      if (epoch === this.folderOpenEpoch) {
        this.busy = false;
        this.busyLabel = "";
        this.restore = null;
      }
    }
  }

  /**
   * Turn an existing folder into a Gutterpress book (manifest + book.css + git),
   * then (re)open it. Adopting is an open intent: claim the epoch NOW so an
   * already-running open is superseded, and so an open the user starts DURING
   * the adopt supersedes us (re-checked before touching shared state below).
   */
  async setUpAsBook(dir: string): Promise<boolean> {
    const d = this.deps;
    if (!dir) return false;
    const epoch = ++this.folderOpenEpoch;
    const flushed = await (d.leaveBuffer ?? d.flushBuffer)();
    if (epoch !== this.folderOpenEpoch || !flushed) return false;
    d.dismissLanding(false);
    this.adopting = true;
    this.busy = true;
    this.busyLabel = "Setting up your book…";
    try {
      await d.adoptFolder(dir);
      d.invalidateDiscoveredProjects();
      if (epoch !== this.folderOpenEpoch) return false; // user opened something else meanwhile
      this.openError = null;
      this.adoptBannerDismissed = true;
      return await this.startFolderPreview(dir, "Setting up your book…", null, epoch);
    } catch (e) {
      // Never stomp a newer open's error state with a stale adopt failure.
      if (epoch !== this.folderOpenEpoch) return false;
      this.openError = e instanceof Error ? e.message : String(e);
      // A failed adopt leaves the workspace empty — the start screen returns
      // on its own (landingVisible derived) and surfaces the error.
      return false;
    } finally {
      this.adopting = false;
      if (epoch === this.folderOpenEpoch && !this.previewUrl) {
        // Adopt failed (or bailed) without handing off to an open: clear the
        // busy we raised. On the success path startFolderPreview owns busy.
        this.busy = false;
        this.busyLabel = "";
      }
    }
  }

  /**
   * Load a URL preview. A URL preview is an open intent: bump the epoch so an
   * in-flight folder open (e.g. the startup pre-render) is superseded and
   * can't resolve later and silently replace this preview with the old book.
   * The superseded open's `finally` doesn't own busy, so clear it here.
   */
  async openUrl(url: string): Promise<boolean> {
    const d = this.deps;
    const epoch = ++this.folderOpenEpoch;
    // A URL is another project-switch target. Flush before resetWorkspace()
    // clears the old folder's buffer, exactly as folder-to-folder switching does.
    const flushed = await (d.leaveBuffer ?? d.flushBuffer)();
    if (epoch !== this.folderOpenEpoch || !flushed) return false;
    this.busy = false;
    this.busyLabel = "";
    d.dismissLanding(false);
    this.openError = null;
    this.previewError = null;
    this.urlPreviewError = null;
    this.saveWarning = null;
    // The SAME resetWorkspace() stopPreview/the catch use — so this also
    // clears the crash-recovery scan state/workspace mode/pageNav's counters.
    await d.stopPreviewHost().catch(() => {});
    if (epoch !== this.folderOpenEpoch) return false;
    this.resetWorkspace();
    this.sourceMode = "url";
    this.currentUrl = url;
    // Force iframe remount by nulling first.
    this.previewUrl = null;
    queueMicrotask(() => {
      if (epoch !== this.folderOpenEpoch) return;
      this.previewUrl = url;
      this.rendering = false;
      this.renderProgressPage = 0;
      d.pageNav.totalPages = 0;
      d.pageNav.currentPage = 1;
    });
    return true;
  }

  /** Flush any pending edit, tear down the host preview, then reset the workspace. */
  async stopPreview(): Promise<boolean> {
    const d = this.deps;
    // Flush any pending edit before tearing down so closing the project never
    // drops an in-flight auto-save (#44).
    if (!(await (d.leaveBuffer ?? d.flushBuffer)())) return false;
    await d.stopPreviewHost().catch(() => {});
    this.resetWorkspace();
    // The start screen is the app's empty state — it returns on its own once
    // the workspace is empty (landingVisible derived).
    return true;
  }

  /**
   * Real cancel-and-close, for the initial open ONLY (the caller only
   * offers this before any preview exists — there is no live workspace to
   * interrupt yet). Bumping the epoch supersedes whatever `startFolderPreview`
   * call is in flight, the same mechanism `openUrl` uses to abort an in-flight
   * open — its own guarded state writes become no-ops once superseded.
   */
  cancelOpen(): void {
    this.folderOpenEpoch++;
    this.busy = false;
    this.busyLabel = "";
    this.restore = null;
    void this.stopPreview().catch(() => {});
  }
}
