<script lang="ts">
  import PreviewFrame from "#lib/components/PreviewFrame.svelte";
  import PreviewToolbar from "#lib/components/PreviewToolbar.svelte";
  import FindBar from "#lib/components/FindBar.svelte";
  import ExternalEditBanner from "#lib/components/ExternalEditBanner.svelte";
  import TwoVersionsPanel from "#lib/components/TwoVersionsPanel.svelte";
  import CrashRecoveryDialog from "#lib/components/CrashRecoveryDialog.svelte";
  import type { TroubleshootingTab } from "#lib/troubleshooting-tabs.ts";
  import { EditorBuffer } from "#lib/editor/buffer-state.svelte.ts";
  import { EditorFileSession } from "#lib/editor/editor-file-session.svelte.ts";
  import { chapterPath, isSafeChapterId } from "#lib/editor/chapter-path.ts";
  import {
    findTwoVersions,
    resolveTwoVersions,
    type RangeEdit,
    type TwoVersionsBlock,
    type TwoVersionsChoice,
  } from "#lib/editor/two-versions.ts";
  import { ExportController } from "#lib/export/export-controller.svelte.ts";
  import Toast from "#lib/components/Toast.svelte";
  import type { ToastController } from "#lib/components/Toast.svelte";
  import type { MarkdownFileLaunchEvent } from "#lib/platform/contract.ts";
  import type { ProblemEntry } from "#lib/platform/dtos.ts";
  import { buildProblems, checkProblems, mergeProblems, problemCounts } from "#lib/problems.ts";
  import { NOTHING_NEW_NOTICE, indicator as indicatorFor, saveFailureReason, type IndicatorInput, type ProblemCause, type SheetKind } from "#lib/save-status.ts";
  import StatusBar from "#lib/components/StatusBar.svelte";
  import ProblemsPanel from "#lib/components/ProblemsPanel.svelte";
  import ActivityIndicator from "#lib/components/ActivityIndicator.svelte";
  import Spinner from "#lib/components/Spinner.svelte";
  import { ActivityGate } from "#lib/loading/activity-gate.svelte.ts";
  import { deriveOpenStage, exportStage, UPDATING_STAGE } from "#lib/loading/activity-stage.ts";
  import NewProjectWizard from "#lib/components/NewProjectWizard.svelte";
  import GitHubDialog from "#lib/components/GitHubDialog.svelte";
  import OpenBookDialog from "#lib/components/OpenBookDialog.svelte";
  import PublishWizard from "#lib/components/PublishWizard.svelte";
  import Icon from "#lib/components/Icon.svelte";
  import AppToolbar from "#lib/components/AppToolbar.svelte";
  import FocusBar from "#lib/components/FocusBar.svelte";
  import VersionHistoryView from "#lib/components/VersionHistoryView.svelte";
  import ProjectSettingsView from "#lib/components/ProjectSettingsView.svelte";
  import QuietSheet from "#lib/components/sheets/QuietSheet.svelte";
  import ChooseSheet from "#lib/components/sheets/ChooseSheet.svelte";
  import ProblemSheet from "#lib/components/sheets/ProblemSheet.svelte";
  import ProtectSheet from "#lib/components/sheets/ProtectSheet.svelte";
  import ByHandSheet from "#lib/components/sheets/ByHandSheet.svelte";
  import DraftsSheet from "#lib/components/sheets/DraftsSheet.svelte";
  import { onlineCopyName } from "#lib/backup-state.ts";
  import { draftLabels, draftName } from "#lib/revision-name.ts";
  import SettingsView from "#lib/components/SettingsView.svelte";
  import AccountsView from "#lib/components/AccountsView.svelte";
  import EditorToolbar from "#lib/components/EditorToolbar.svelte";
  import type { ToolbarAction, ToolbarPayload } from "#lib/components/EditorToolbar.svelte";
  import SnippetPicker from "#lib/components/SnippetPicker.svelte";
  import { PreviewClient, type OutlineEntry, type PreviewEvent, type PreviewTarget } from "#lib/preview-client.ts";
  import { activeOutlineIndexForLine } from "#lib/routes/outline.ts";
  import * as onlineCopyCache from "#lib/routes/online-copy-cache.ts";
  import * as onlineView from "#lib/routes/online-view-cache.ts";
  import { choicesFrom, left as placesLeft, otherNames, whoElse, type Picks } from "#lib/routes/review-picks.ts";
  import { firstHeading, readableFileName } from "#lib/components/config/source-files.ts";
  import { PageNavController } from "#lib/routes/page-nav-controller.svelte.ts";
  import { ZoomViewController } from "#lib/routes/zoom-view-controller.svelte.ts";
  import { PreviewEventController } from "#lib/routes/preview-event-controller.ts";
  import { EditorPreviewSyncController } from "#lib/routes/editor-preview-sync-controller.ts";
  import { ContextMenuController } from "#lib/routes/context-menu-controller.svelte.ts";
  import ContextMenu from "#lib/components/ContextMenu.svelte";
  import TextPromptDialog from "#lib/components/TextPromptDialog.svelte";
  import ImagePropertiesDialog from "#lib/components/ImagePropertiesDialog.svelte";
  import type { ImagePropertiesValue } from "#lib/editor/image-classes.ts";
  import BlockPropertiesDialog from "#lib/components/BlockPropertiesDialog.svelte";
  import {
    editBlockProperties,
    type BlockPropertiesModel,
    type BlockPropertiesValue,
  } from "#lib/editor/block-properties.ts";
  import type { LinePatch } from "#lib/editor/block-attrs.ts";
  import { CommitEngine } from "#lib/editor/commit-engine.ts";
  import { SyncController, type Incoming, type SendResult } from "#lib/routes/sync-controller.svelte.ts";
  import { ProjectSessionController } from "#lib/routes/project-session-controller.svelte.ts";
  import { ProjectLifecycleController } from "#lib/routes/project-lifecycle-controller.svelte.ts";
  import { StartupController } from "#lib/routes/startup-controller.svelte.ts";
  import { CrashRecoveryController } from "#lib/routes/crash-recovery-controller.svelte.ts";
  import { PublishSectionController } from "#lib/routes/publish-section-controller.svelte.ts";
  import { buildCanvasBackgroundStyles } from "#lib/iframe-styles.ts";
  import { getPlatform } from "#lib/platform/index.ts";
  import type { ReadLayout, WorkspaceMode } from "#lib/platform/index.ts";
  import { api, type ClassCatalogEntry, type LocationVariant, type MarkerComponent, type OtherSide, type ReviewFile } from "#lib/api.ts";
  import { buildSourceList } from "#lib/components/config/source-files.ts";
  import { isEditableTarget } from "#lib/a11y.ts";
  import { invalidateDiscoveredProjects } from "#lib/projects-discover-cache.ts";
  import { basenameOf, joinPath, isPathAtOrUnder } from "#lib/platform/paths.ts";
  import { shouldReconcileAfterSync } from "#lib/sync-status.ts";
  import { onMount, tick } from "svelte";
  import {
    NARROW_BREAKPOINT,
    type MobileTab,
    paneModeForTab,
    keyboardOffset,
  } from "#lib/editor/mobile-layout.ts";
  import { commandForSaveShortcut } from "#lib/editor/save-shortcuts.ts";
  import { resolveGlobalShortcut, resolvePreviewNavCommand } from "#lib/routes/shortcuts.ts";
  import { escapeExitsFocus } from "#lib/routes/focus-mode.ts";
  import { splitTemplateColumns, shouldRefitPreview } from "#lib/editor/preview-layout.ts";
  import { useSettings, _loadSettings, settingsChangeGuard, onSettingsChange } from "#lib/settings.svelte.ts";
  import { clampPanelWidth, viewportWidth } from "#lib/left-panel-width.ts";
  import { showReadLayoutToggle, viewModeFor } from "#lib/read-layout.ts";
  import {
    overlayLayersFrom,
    overlayStyleFrom,
    type MarginOverlayLayers,
    type MarginOverlayStyle,
    type MarginOverlaySummary,
  } from "#lib/margin-overlay.ts";
  import LeftPanel from "#lib/components/LeftPanel.svelte";
  import type { PanelTab } from "#lib/components/LeftPanel.svelte";
  import WelcomeLanding from "#lib/components/WelcomeLanding.svelte";
  import { continueStatus, shouldReshowLanding } from "#lib/routes/startup-landing.ts";
  import {
    friendlyFolderError,
    friendlyHostError,
    friendlyPreviewError,
    unwrapRouteError,
  } from "#lib/errors.ts";
  import {
    PersistenceFailureNotifier,
    formatLastFlushFailureNotice,
  } from "#lib/persistence-failures.ts";
  import { UpdateController } from "#lib/update/update-controller.svelte.ts";
  import type {
    DiagnosticsTool,
    UrlPreviewBlockedEvent,
    PersistedProjectState,
  } from "#lib/routes/page-types.ts";

  const persistenceFailures = new PersistenceFailureNotifier();

  function reportIgnoredPersistenceFailure(): void {
    persistenceFailures.recordFailure(() => {
      if (!toast) return false;
      toast.warning("Some changes aren't being saved reliably. Use Save before closing your book.", 6000);
      return true;
    });
  }

  function trackPersistence(promise: Promise<unknown>): void {
    void promise.catch(() => reportIgnoredPersistenceFailure());
  }

  // Per-screen state
  // Session-identity / open-lifecycle state (previewUrl/currentDir/
  // currentFolderDisplayName/currentUrl/sourceMode/docTitle/busy/busyLabel/
  // rendering/renderProgressPage/renderCompleteOverlay/openError/
  // urlPreviewError/saveWarning/currentFolderHasManifest/
  // adoptBannerDismissed/adopting) lives on the ProjectLifecycleController —
  // see its instantiation below. The template reads the public rune getters
  // (`lifecycle.previewUrl` etc.) and calls the intent methods
  // (`lifecycle.startFolderPreview` / `setUpAsBook` / `stopPreview` /
  // `openUrl` / `cancelOpen`).
  //
  // Capabilities of the open project's source (#12) live on the
  // ProjectSessionController (projectSession.projectCapabilities), alongside the
  // classification wiring that populates them.
  // The toolbar's folder-name $derived (#49) reads lifecycle.* directly (not
  // through a closure), so it is declared AFTER `lifecycle` further down (right after its
  // instantiation) to satisfy TypeScript's block-scoping — svelte2tsx inlines
  // $derived expressions rather than deferring them like a real closure.
  // PDF export runs in a separate render window, so the UI stays usable — track
  // it separately with a NON-blocking status pill instead of the modal overlay.
  // The whole export FSM (state + 1s ticker + progress label) AND the
  // savePdf/cancelExport intents live in the ExportController; the view
  // drives it via intent methods and reads its rune getters. Host coupling
  // injected (§8): forward-references to page-local functions/state declared
  // further down (lifecycle, toast, getSaveReadinessWarning, …) are safe
  // closures, the same pattern pageNav's deps use below.
  const exportController = new ExportController(undefined, {
    checkSaveReadiness: () => getSaveReadinessWarning(),
    setSaveWarning: (message) => {
      lifecycle.saveWarning = message;
    },
    currentDir: () => lifecycle.currentDir,
    displayName: () => lifecycle.currentFolderDisplayName,
    isBusy: () => lifecycle.busy,
    sourceMode: () => lifecycle.sourceMode,
    chooseSavePath: (defaultName) => api.dialog.savePdf(defaultName),
    onBuildProgress: (cb) => getPlatform().onBuildProgress(cb),
    buildPdf: (input, outPath, opts) =>
      getPlatform()
        .build({
          input,
          out: outPath,
          // #163: opt-in per export, offered by the failure itself (see
          // ExportController.savePdf) — never a stored setting.
          allowShrink: opts?.allowShrink,
        })
        // Print-quality findings are only knowable once the book paginates,
        // so they arrive from the export rather than the source lint that
        // fills the panel. Held separately (see `buildProblems`) so the next
        // lint refresh — any file save — does not wipe them.
        .then((result) => {
          buildProblemEntries = buildProblems(result.diagnostics ?? []);
          return result;
        }),
    cancelExportHost: (exportId) => getPlatform().cancelExport(exportId),
    showInFolder: (path) => api.shell.showInFolder(path),
    toastSuccess: (message, durationMs, action) => toast?.success(message, durationMs, action),
    // `show` rather than `error`: the over-wide "Build anyway" offer (#163)
    // needs a duration and an action button, which `error()` does not take.
    toastError: (message, durationMs, action) =>
      toast?.show(message, "error", durationMs, action),
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  let diagnosticsTools = $state<DiagnosticsTool[] | null>(null);

  // Publishing (#35): the PublishSectionController drives the PublishWizard
  // opened from the toolbar. Constructed here so the wizard and the toolbar button share one
  // instance. Host coupling injected (§8) — api.publish.* / api.dialog.* /
  // api.shell.*; toast/lifecycle are safe forward-referenced closures.
  const publishController = new PublishSectionController({
    projectDir: () => lifecycle.currentDir,
    listProviders: (dir) => api.publish.listProviders(dir),
    setTarget: (dir, target, inBook) => api.publish.setTarget(dir, target, inBook),
    setConfig: (dir, providerId, values) => api.publish.setConfig(dir, providerId, values),
    readManifest: (dir) => api.manifest.read(dir),
    writeManifest: (dir, updates) => api.manifest.setFields(dir, updates),
    // #221 — provider-neutral destinations picker.
    listDestinations: (dir, providerId) => api.publish.listDestinations(dir, providerId),
    createDestination: (dir, providerId, name) => api.publish.createDestination(dir, providerId, name),
    destinationStatus: (dir, providerId) => api.publish.destinationStatus(dir, providerId),
    // The one publish run (ADR 0012), in main.
    publish: (args) => getPlatform().publish(args),
    cancelPublish: () => getPlatform().cancelPublish(),
    onProgress: (cb) => getPlatform().onPublishProgress(cb),
    openExternal: (url) => api.shell.openExternal(url),
    // The run's findings that need a built file (the build's diagnostics and
    // each target's PDF checks) join the Problems list, held apart from the
    // source lint like an export's (see `buildProblems`). Its source findings
    // are not kept: they are the live lint's own checks against the same
    // targets, and a copy held until the next run would go stale as the files
    // change (a line fixed or skipped kept its mark).
    onResult: (result, dir) => {
      if (lifecycle.currentDir !== dir) return;
      buildProblemEntries = [
        ...buildProblems(result.diagnostics ?? []),
        ...checkProblems(result.targets.flatMap((t) => t.findings), lifecycle.currentDir ?? ""),
      ];
    },
  });
  let publishOpen = $state(false);
  let printCheckStarting = $state(false);
  let printCheckDir = $state<string | null>(null);
  let printCheckMessage = $state<string | null>(null);

  async function runPrintChecks(): Promise<void> {
    const dir = lifecycle.currentDir;
    if (!dir || printCheckStarting || publishController.running || publishController.publishBusyId
      || lifecycle.busy || exportController.exporting) return;
    printCheckStarting = true;
    printCheckDir = dir;
    printCheckMessage = null;
    try {
      if (!(await leaveEditorBuffer()) || lifecycle.currentDir !== dir) return;
      await publishController.publish({ printCheck: true });
      if (lifecycle.currentDir === dir) {
        printCheckMessage = publishController.publishError
          || (publishController.result?.failure?.code === "CANCELED" ? "Print checks stopped." : publishController.result?.failure?.message)
          || "Print checks finished.";
      }
    } finally {
      printCheckStarting = false;
    }
  }

  // ── Left panel (#workspace-restructure) ───────────────────────────────────
  // State persisted via DesktopPrefs. Keyed separately from per-project state.
  let leftPanelOpen = $state(false);
  let leftPanelTab = $state<PanelTab>("projects");
  let leftPanelWidth = $state(300);
  let leftPanelToggleBtn = $state<HTMLButtonElement | undefined>(undefined);
  // Set true once we have loaded panel state from prefs (avoids flicker).
  let leftPanelPrefsLoaded = $state(false);


  // Frame state
  let client = $state<PreviewClient | undefined>(undefined);
  let previewUpdating = $state(false);
  // Ref to the mounted PreviewFrame component so callers can reach its own
  // <iframe> element (getBoundingClientRect for context-menu positioning,
  // clientWidth for fit-width zoom) instead of `document.querySelector("iframe")`.
  let previewFrameRef = $state<{ getIframe: () => HTMLIFrameElement | undefined } | null>(null);
  // Page-navigation FSM: owns currentPage/totalPages/
  // restoringSavedState + the host-driven navigation intents (including the
  // toolbar page-select's selectPage).
  // Host coupling is injected so the component stays a thin composition root.
  // Explicit type annotation breaks a circular-inference chain with `lifecycle`
  // below: pageNav's deps close over `lifecycle.rendering`/`lifecycle.currentDir`
  // (forward reference, safe at runtime), and `lifecycle`'s own deps embed
  // `pageNav` by direct reference — without an annotation TS tries to INFER
  // both from each other and gives up ("implicitly has type 'any' ... referenced
  // in its own initializer").
  const pageNav: PageNavController = new PageNavController({
    client: () => client,
    isRendering: () => lifecycle.rendering,
    viewMode: () => viewMode,
    savePrefs: (patch) => saveDesktopPrefs(patch),
    savePageDirect: (page) => {
      if (lifecycle.currentDir) {
        trackPersistence(api.app.setDesktopProjectState(lifecycle.currentDir, { currentPage: page }));
      }
    },
  });
  // Preview layout FSM: owns zoom / view-mode / fit-width / split-pane-drag
  // state + the intents that drive the host preview. Host coupling (client,
  // persist sinks, DOM measurements) is injected so the component stays a thin
  // composition root.
  const zoomView = new ZoomViewController({
    client: () => client,
    zoom: () => zoom,
    isNarrow: () => isNarrow,
    persistZoom: (value) => settings.set({ preview: { defaultZoom: value } }),
    persistSplitRatio: (value) => settings.set({ preview: { splitRatio: value } }),
    saveDesktopPrefs: (patch) => saveDesktopPrefs(patch),
    measureContainerWidth: () => {
      const iframe = previewFrameRef?.getIframe();
      return iframe?.clientWidth ?? window.innerWidth;
    },
    measureWorkspaceRect: () => {
      if (!workspaceEl) return null;
      const rect = workspaceEl.getBoundingClientRect();
      return { left: rect.left, width: rect.width };
    },
  });

  // ── Document outline + editor↔preview sync ────────────────────────────────
  // outline drives the chapter-jump dropdown; activeOutlineIndex tracks the
  // heading the reader is currently within (updated from sourceLineChanged).
  let outline = $state<OutlineEntry[]>([]);
  let activeOutlineIndex = $state(0);
  // One-way editor→preview anchor sync. Ordinary preview scrolling never moves
  // the editor; the explicit Go to source action owns that reverse direction.
  const editorSync = new EditorPreviewSyncController({
    client: () => client,
    rendering: () => lifecycle.rendering,
    syncPageAfterScroll: (page) =>
      pageNav.syncPageState({ currentPage: page, totalPages: pageNav.totalPages }),
  });
  // ── User settings (#45) ────────────────────────────────────────────────
  // bgColor and zoom are sourced from the persisted settings store (defaults
  // in DEFAULT_SETTINGS). Local mutations write back through
  // useSettings().set(). bgColor has no toolbar control; it is set in
  // Settings → Appearance only.
  const settings = useSettings();
  _loadSettings();
  let zoom = $derived(settings.current.preview.defaultZoom);
  let bgColor = $derived(settings.current.appearance.previewBg);
  // Edit/View single-pane mode for narrow viewports (persisted in settings #45).
  // Only consulted below the responsive breakpoint; above it the layout is the
  // side-by-side split regardless of this value.
  let paneMode = $derived(settings.current.preview.paneMode);
  let debug = $state(false);
  let pendingRestorePage = $state<number | null>(null);

  // Toast controller (populated by Toast.svelte via bind:api)
  let toast = $state<ToastController | null>(null);
  /** The Version history screen: the open draft's, or another draft's (`revision`). */
  let versionsFor = $state<{ revision?: string } | null>(null);
  /** The status bar, whose indicator takes focus back when its sheet closes. */
  let statusBarRef = $state<StatusBar | undefined>(undefined);
  /**
   * Settings: its own sheet (AppView), the same over a book and over the start
   * screen; closing it returns the author exactly where they were.
   */
  let settingsOpen = $state(false);
  function openSettings(): void {
    settingsOpen = true;
  }
  function toggleSettings(): void {
    if (settingsOpen) closeSettings();
    else openSettings();
  }
  function closeSettings(): void {
    settingsOpen = false;
    if (landingVisible) landingRef?.focusLayer();
  }
  /**
   * Accounts: its own sheet too, opened from the start screen, Settings, Book
   * setup → Online copy and the missing name & email banner (which opens it with
   * the cursor in Name), over whichever opened it; closing it returns there.
   */
  let accountsOpen = $state(false);
  let accountsFocus = $state<"name" | undefined>(undefined);
  function closeAccounts(): void {
    accountsOpen = false;
    accountsFocus = undefined;
    // A GitHub connect or a removed key may have changed whether the open book can back up.
    onConnectDialogClosed();
    // ...and which accounts the Publish wizard underneath can use.
    if (publishOpen) void publishController.loadPublish();
  }
  /**
   * No author name/email yet: what a project with version history keeps would
   * be attributed to a placeholder, so the workspace carries a persistent notice
   * with a one-click route to Accounts, cursor in Name. It clears itself the moment
   * both fields are filled.
   *
   * It waits until that is about to matter: the open project HAS version
   * history (`canSnapshot`) and a version was just saved by hand or a sync just
   * started — the two moments the renderer is told about (`identityNoticeArmed`,
   * set where they happen) — not the moment any book opens, plain folders
   * with no history included.
   *
   * Gated on `settings.loaded`: the in-memory defaults ARE empty strings, so an
   * ungated check would flash the banner on every launch in the window before
   * the persisted values arrive.
   */
  /**
   * "Not now" — session-scoped, like the adopt-a-folder banner's own dismiss.
   *
   * The check below reads the APP setting only, while the lib's
   * `resolveGitAuthor` falls back per field to the project's own
   * `.git/config` before using the placeholder. So an author whose repo
   * already carries a `user.name` / `user.email` is attributed correctly and
   * does not need this notice (PR #134). Rather than teach the
   * renderer to resolve the effective identity — a host round-trip per
   * project, for a notice — the notice is simply dismissible: anyone it is
   * wrong for silences it, and it returns next launch in case the setting
   * still matters to them.
   */
  let identityNoticeArmed = $state(false);
  let identityNoticeDismissed = $state(false);
  // `$derived.by`: reads `projectSession`, declared further down — a plain
  // `$derived(expr)` would evaluate it here, before that declaration.
  const needsGitIdentity = $derived.by(
    () =>
      settings.loaded &&
      identityNoticeArmed &&
      !identityNoticeDismissed &&
      !!projectSession.projectCapabilities?.canSnapshot &&
      (!settings.current.gitIdentity.authorName.trim() ||
        !settings.current.gitIdentity.authorEmail.trim()),
  );
  /** After a successful version restore, an undo, or a draft switch, new draft or rename in the
   * Drafts sheet (#273):
   * reconcile the open editor buffer against disk — same reconciliation the
   * folder watcher runs for any external change (see
   * `startFolderWatch`/`onSyncFilesChanged`) — and re-check for print
   * problems, since either operation can rewrite many files at once. */
  function onSnapshotRestored(): void {
    void buffer?.reconcileExternalChange();
    refreshProblems();
  }

  function onDraftChanged(dir: string): void {
    if (lifecycle.currentDir !== dir) return;
    onSnapshotRestored();
    // What waits is the new draft's: never the counts of the draft before.
    syncController.draftChanged();
    void projectSession.classify(dir);
    void syncController.refreshSyncDiag(dir);
  }

  // A loose markdown folder opens fine (no manifest = defaults), but has no
  // editable styles or version history. When the OPENED folder has no manifest,
  // offer a non-blocking "set it up as a book" affordance. Default true (on the
  // controller) so the banner stays hidden until a check proves the manifest is
  // absent.
  // NOTE: showAdoptBanner reads lifecycle.* directly (not through a closure),
  // so — like `folderName` above — it is declared AFTER
  // `lifecycle` further down, right after its instantiation.

  /** Turn an existing folder into a Gutterpress book (manifest + book.css + git),
   *  then (re)open it. Used by the successful-open no-manifest banner.
   *  Epoch/busy management lives on ProjectLifecycleController. */
  function setUpAsBook(dir: string): Promise<boolean> {
    return lifecycle.setUpAsBook(dir);
  }

  // ── Auto-update state ──────────────────────────────────────────────────
  // The whole update FSM (banner version state, check/download/apply intents,
  // and the mount-time status peek + event subscription) lives in the
  // UpdateController; the view drives it via intent methods and reads
  // its rune getters. Toast feedback is injected through an accessor seam.
  const updateController = new UpdateController(() => toast);

  // "Open from GitHub" flow (#15)
  let githubOpen = $state(false);
  let openBookOpen = $state(false);
  // New-project wizard (#25). Opening is exclusively via show() below — there
  // is no bindable `open` prop (the wizard owns that state).
  let newProjectWizardRef = $state<{ show: (t?: HTMLButtonElement) => void } | null>(null);
  // Manual force-save state for the status bar action button.
  let forceSaving = $state(false);
  // Sync-outcome routing + diagnosis state. Owns the syncDiag /
  // forceSyncing runes (sync always converges — 2026-08-14). Host coupling
  // injected so the routing is
  // unit-testable and PWA-clean (§8). onSyncCompleted / onSyncFilesChanged
  // stay component methods (they touch toast, the online-copy snapshot and
  // the buffer).
  const syncController = new SyncController({
    syncChanges: (dir, choices) => api.remote.syncChanges(dir, choices),
    getLatest: (dir, choices) => api.remote.getLatest(dir, choices),
    checkUpdates: (dir) => api.remote.checkUpdates(dir),
    mainDraftAhead: (dir) => api.vcs.onlineVersions(dir).then((r) => r.mainDraft?.count ?? 0),
    repair: (dir) => api.remote.repairOnlineBackup(dir),
    diagnose: (dir) => api.remote.diagnoseProjectRemote(dir),
    currentDir: () => lifecycle.currentDir,
    toast: () => toast,
    onSyncCompleted: (mergedRemoteChanges, filesChanged, quiet) =>
      onSyncCompleted(mergedRemoteChanges, filesChanged, quiet),
    onFilesChanged: () => onSyncFilesChanged(),
    autoBackup: () => settings.current.versionHistory.autoSync,
    getStatus: (dir) => api.sync.getStatus(dir),
    isReader: () => settings.current.workspace.role === "reader",
    onReviewMainDraft: () => openSheet("drafts", { draft: "main", online: true }),
    reviewOnline: (dir) => api.vcs.reviewOnline(dir),
    latestIncoming: (dir) => latestIncoming(dir),
    onPaths: (paths) => readTitles(paths),
    store: globalThis.localStorage,
  });

  // Why the book's automatic versions keep failing: only news while they are on.
  // What the online copy needs before it can back up, from the diagnosis: a sign-in, or nothing
  // Gutterpress can do (an address it can't back up over).
  const remoteNeeds = $derived.by((): "sign-in" | "own-tools" | null => {
    const g = syncController.syncDiag?.guidance;
    if (g === "connect-github-to-sync" || g === "https-connect-server") return "sign-in";
    if (g === "ssh-use-own-tools") return "own-tools";
    return null;
  });
  const versionsProblem = $derived(settings.current.versionHistory.autoSnapshot ? syncController.versionsProblem : null);

  // ── Project session capability state (#12) ───────────────────────────────────
  // The classification wiring (source detection → capabilities → subPath →
  // prefs hint) lives in the ProjectSessionController. The component
  // reset()s it and fires classify(dir) on folder open, and reads its rune
  // getters. Host coupling injected (§8): the classify round-trip and the
  // DesktopPrefs writer. The remote-diagnosis refresh lives on the lifecycle
  // controller (after currentDir is assigned) — see its refreshSyncDiag dep
  // below.
  const projectSession = new ProjectSessionController({
    classifyProject: (dir) => api.app.classifyProject(dir),
    setDesktopPrefs: (prefs) => api.app.setDesktopPrefs(prefs),
    // Saving paused by an unfinished revision switch (#516): the Drafts card's own reads (and its
    // "Put the book back" / "Keep the files as they are" refreshes) publish the shared snapshot,
    // which sets and clears the status bar's flag. No new reads here.
    followDrafts: (dir, onChange) =>
      onlineCopyCache.subscribe(dir, (snap) => {
        if (snap.revisions) onChange(!!snap.revisions.unfinishedSwitch);
      }),
  });

  // ── Project open/close lifecycle ─────────────────────────────────────────────
  // The folder-open pipeline (startFolderPreview + its epoch/superseded()
  // concurrency guard), setUpAsBook's epoch/busy management, stopPreview,
  // openUrl's reset path, and cancelOpen (the initial-open Cancel affordance)
  // all live on ProjectLifecycleController — including the ONE
  // resetWorkspace() every teardown path calls (divergent hand-rolled resets
  // shipped a Cancel-closes-project defect). Fields
  // this controller doesn't own (Problems panel, editor pane/buffer, folder
  // watcher, pageNav counters, crash-recovery scan state) are reset through
  // the single injected `resetExtras` callback below — a registered callback,
  // not a hand-list. Host coupling injected (§8): forward-references to
  // page-local functions/controllers declared further down (ensureEditorFile,
  // startFolderWatch, crashRecovery, dismissLanding, …) are safe closures,
  // the same pattern `pageNav`'s `savePrefs` already uses above.
  const lifecycle: ProjectLifecycleController = new ProjectLifecycleController({
    openExtensions: () => openBookExtensions(),
    startPreviewHost: (input) => getPlatform().startPreview({ input }),
    stopPreviewHost: () => getPlatform().stopPreview(),
    adoptFolder: (dir) => api.app.adoptFolder({ dir }),
    invalidateDiscoveredProjects: () => invalidateDiscoveredProjects(),
    projectSession,
    clearSyncDiag: () => {
      syncController.syncDiag = null;
    },
    refreshSyncDiag: (dir) => {
      followSnapshot(dir);
      void syncController.refreshSyncDiag(dir);
    },
    pageNav,
    zoomView,
    setSplitRatioSetting: (value) => settings.set({ preview: { splitRatio: value } }),
    setPendingRestore: (page) => {
      pendingRestorePage = page;
    },
    // Read by the controller for the RESOLVED book dir — the same key every
    // write below uses (`saveDesktopPrefs`/`setDesktopProjectState` are keyed to
    // `lifecycle.currentDir`). Keying it to the dir the user PICKED would
    // silently miss on any retargeted open.
    getDesktopProjectState: (dir) => api.app.getDesktopProjectState(dir).catch(() => null),
    resetFirstRenderGate: () => previewEvents.resetFirstRenderGate(),
    flushBuffer: () => flushEditorBuffer(),
    leaveBuffer: () => leaveEditorBuffer(),
    resetBuffer: () => resetEditorBuffer(),
    ensureEditorFile: () => void ensureEditorFile(),
    startFolderWatch: (dir) => startFolderWatch(dir),
    isLandingVisible: () => landingVisible,
    setPendingRecoveryScanDir: (dir) => {
      pendingRecoveryScanDir = dir;
    },
    scanForRecovery: (dir) => void crashRecovery.scan(dir),
    dismissLanding: (runPendingRecoveryScan) => dismissLanding(runPendingRecoveryScan),
    toast: () => toast,
    clearStaleProjectState: () => {
      problems = [];
      projectComponents = [];
      projectVariants = [];
      projectClasses = [];
      buildProblemEntries = [];
      problemsLoading = false;
      problemsError = null;
    },
    onProjectSwitch: () => setFocus(false),
    resetExtras: () => {
      stopFolderWatch();
      pageNav.totalPages = 0;
      pageNav.currentPage = 1;
      // A project closed while its settings view was up must not show that
      // view over the next project (or the empty workspace).
      projectSettingsOpen = false;
      sheet = null;
      chapterTitles = {};
      titlesAsked.clear();
      // Focus is per-book-session: closing drops it here (switching via
      // onProjectSwitch), so the next book never opens chromeless. The saved
      // mode is untouched (a reset is not a choice; forcing Read here once
      // saved it for good).
      focus = false;
      versionsFor = null;
      resetEditorBuffer();
      crashRecovery.reset();
      pendingRecoveryScanDir = null;
      problems = [];
      projectComponents = [];
      projectVariants = [];
      projectClasses = [];
      buildProblemEntries = [];
      problemsLoading = false;
      problemsError = null;
      problemsOpen = false;
    },
  });

  // Folder name (basename) for the toolbar label; the full path is the
  // tooltip. Prefer the adapter-precomputed FolderRef.displayName; fall back
  // to the basename of the key when the folder was opened by raw key
  // (reopened last project / typed path).
  let folderName = $derived(
    lifecycle.currentFolderDisplayName ?? (lifecycle.currentDir ? basenameOf(lifecycle.currentDir) : "")
  );
  // A loose markdown folder opens fine (no manifest = defaults), but has no
  // editable styles or version history. When the OPENED folder has no
  // manifest, offer a non-blocking "set it up as a book" affordance.
  let showAdoptBanner = $derived(
    !!lifecycle.currentDir &&
      lifecycle.sourceMode === "folder" &&
      !lifecycle.currentFolderHasManifest &&
      !lifecycle.adoptBannerDismissed,
  );
  // Book switcher: the toolbar label shows the active book's own title by
  // default. In a multi-book repo the
  // book title leads and is suffixed with the repo's folder name so the author
  // sees, at a glance, that switching books (`<BookSwitcher>` below) stays within
  // the same project — book-title-first per author feedback.
  let displayTitle = $derived(
    projectSession.repoRoot && projectSession.books.length > 1
      ? `${lifecycle.docTitle || folderName} — ${basenameOf(projectSession.repoRoot)}`
      : lifecycle.docTitle || folderName,
  );

  // ── Toolbar-facing deriveds ─────────────────────────────────────────────────
  // AppToolbar is purely presentational: it receives finished booleans/strings,
  // never lifecycle objects, so its contract stays small and testable.
  let toolbarProjectOpen = $derived(!!lifecycle.currentDir && lifecycle.sourceMode === "folder");
  let publishDisabled = $derived(
    lifecycle.busy || exportController.exporting || !lifecycle.currentDir || lifecycle.sourceMode === "url",
  );
  // Why-is-Publish-disabled notes. URL mode wins over the no-folder
  // message (currentDir is null there too, and "Open a folder first" would be
  // misleading while previewing a URL); the toolbar hides hints entirely in
  // URL mode anyway.
  let publishHints = $derived.by(() => {
    const hints: string[] = [];
    if (lifecycle.sourceMode === "url") hints.push("Not available for web previews");
    else if (!lifecycle.currentDir && !lifecycle.busy) hints.push("Open a folder first");
    return hints;
  });

  // ── Start screen (welcome landing) ──────────────────────────────────────────
  // The in-window start layer, also the app's empty state. At launch the
  // previous book starts PRE-RENDERING in the workspace underneath — the
  // landing is just an interactive cover (frosted,
  // translucent: the cross-origin preview iframe must keep visible pixels or
  // Chromium throttles its layout to ~1fps; see PreviewFrame.svelte). Pure
  // decision logic lives in startup-landing.ts.
  let landingReady = $state(false);
  // Explicit "stay up over a live workspace" flag: set when the startup
  // decision shows the landing over the pre-rendering previous book, cleared
  // by dismissLanding. Everything else about visibility is DERIVED from
  // workspace state (landingVisible below), so any path that empties the
  // workspace brings the start screen back structurally — there is no
  // per-site "remember to reshow" call to forget.
  let landingHold = $state(false);
  let landingShowPref = $state(true);
  // The book being reopened at startup — drives the continue card.
  let landingContinueDir = $state<string | null>(null);
  // Crash-recovery scan deferred while the start screen is up so the recovery
  // dialog never fights it for focus; runs when the landing dismisses.
  let pendingRecoveryScanDir = $state<string | null>(null);
  let appVersion = $state<string | null>(null);
  // Handle for reclaiming focus after a dialog opened FROM the landing closes
  // without opening a project (the dialogs' triggerEl focus restore targets
  // the inert workspace, which is a spec no-op).
  let landingRef = $state<{
    focusLayer: () => void;
    showTab: (tab: "projects" | "help" | "troubleshooting", sub?: TroubleshootingTab) => void;
  } | null>(null);
  // The global help and books buttons re-open the landing (on their tab)
  // OVER an open workspace; closing it returns the author exactly where they
  // left off (the workspace stays mounted, just inert, underneath). One
  // flag for both: they are the same affordance pointed at different tabs.
  let landingForcedOpen = $state(false);

  // The landing is the app's ONLY empty state: visible while explicitly held
  // open (startup pre-render behind it) and whenever nothing is open — a
  // failed open, a failed URL preview, a failed prefs read, or a canceled
  // render all bring it back on their own via this derived.
  // Explicit type annotation breaks a circular-inference chain with
  // `lifecycle` above: this derived reads lifecycle.busy/previewUrl/currentDir/
  // currentUrl/urlPreviewError directly, and lifecycle's own deps close over
  // `landingVisible` (isLandingVisible) — see the pageNav/lifecycle note above
  // for why an explicit annotation is required here.
  const landingVisible: boolean = $derived(
    landingReady &&
      (landingHold ||
        landingForcedOpen ||
        shouldReshowLanding({
          busy: lifecycle.busy,
          hasPreviewUrl: !!lifecycle.previewUrl,
          hasCurrentDir: !!lifecycle.currentDir,
          hasCurrentUrl: !!lifecycle.currentUrl,
          hasUrlPreviewError: !!lifecycle.urlPreviewError,
        })),
  );

  // A workspace exists behind the layer → the landing can be closed to
  // return to it (X button + Esc). Mirrors shouldReshowLanding's "something
  // is open" arm, so a dismiss always lands somewhere real.
  const landingDismissible: boolean = $derived(
    !!lifecycle.previewUrl ||
      !!lifecycle.currentDir ||
      (!!lifecycle.currentUrl && !lifecycle.urlPreviewError),
  );

  /** Open the start screen on its Help tab (the global help affordance). */
  function openHelp() {
    landingRef?.showTab("help");
    landingForcedOpen = true;
  }

  /** Open the start screen on its Books tab (the status bar's folder button). */
  function openBooks() {
    landingRef?.showTab("projects");
    landingForcedOpen = true;
  }

  /** Open Troubleshooting → Report a problem (from an error toast or the unsaved-changes dialog). */
  function openReportProblem() {
    landingRef?.showTab("troubleshooting", "report");
    landingForcedOpen = true;
  }

  // ── Loading indicators ────────────────────────────────────────────────────
  // ONE vocabulary for every "something is happening" surface: the stage of the
  // open (opening → downloading extensions → laying out pages → finishing), the
  // hot-reload update, and the PDF export. `activity` holds what is actually
  // ON SCREEN — each stage waits a short delay before it shows and stays a
  // minimum time once shown (so quick work never flashes). The start screen's
  // continue card reads the raw stage: it is a standing status line, not an
  // interruption.
  const openStage = $derived(
    deriveOpenStage({
      busy: lifecycle.busy,
      busyLabel: lifecycle.busyLabel,
      restore: lifecycle.restore,
      rendering: lifecycle.rendering,
      settling: lifecycle.renderCompleteOverlay,
      pages: lifecycle.renderProgressPage,
    }),
  );
  const activity = new ActivityGate();
  const activityStages = $derived({
    open: openStage,
    update: previewUpdating ? UPDATING_STAGE : null,
    exporting: exportController.exporting
      ? exportStage(exportController.pdfProgress, exportController.state)
      : null,
    workspaceOpen: !!lifecycle.currentDir,
  });
  // The extension download is pushed from the host while `startPreview` is
  // pending (no replay), so subscribe before any open can start.
  onMount(() => getPlatform().onRestoreProgress((event) => lifecycle.onRestoreProgress(event)));
  // With automatic backing up off, look for new online changes now and then
  // and prompt (SyncController.checkForUpdates).
  onMount(() => syncController.watchForUpdates());

  const landingStatus = $derived(
    continueStatus({ hasPreviewUrl: !!lifecycle.previewUrl, stage: openStage }),
  );
  // The continue card only shows while its target is actually open or opening —
  // if the workspace empties without an error (e.g. a canceled render), the
  // landing falls back to the plain welcome hero instead of a stale card.
  const landingContinueTitle = $derived(
    landingContinueDir && (lifecycle.busy || !!lifecycle.previewUrl || !!lifecycle.currentDir)
      ? (lifecycle.docTitle ?? lifecycle.currentFolderDisplayName ?? basenameOf(lifecycle.currentDir ?? landingContinueDir))
      : null,
  );
  const landingContinueDetail = $derived.by(() => {
    if (!landingContinueTitle) return null;
    if (projectSession.repoRoot && projectSession.books.length > 1) {
      return `${basenameOf(projectSession.repoRoot)} · ${projectSession.books.length} books`;
    }
    return lifecycle.currentDir ?? landingContinueDir;
  });
  const landingOtherBooks = $derived(
    landingContinueTitle
      ? projectSession.books
          .filter((b) => b.path !== (projectSession.activeBookDir ?? lifecycle.currentDir))
          .map((b) => ({ path: b.path, title: b.title }))
      : [],
  );
  const landingErrorTitle = $derived(
    lifecycle.openError ? "We couldn't open that book" : lifecycle.urlPreviewError ? "Preview unavailable" : null,
  );
  const landingErrorBody = $derived(
    lifecycle.openError ? friendlyFolderError(lifecycle.openError) : lifecycle.urlPreviewError,
  );

  /**
   * Leave the start screen. `runPendingRecoveryScan` is false when the user is
   * opening something OTHER than the pre-rendered book — the new open runs its
   * own scan, and the deferred one would pop the old project's recovery dialog
   * over the new project. The layer may legitimately stay visible after this
   * (nothing open = it IS the empty state); it actually leaves once an open
   * raises `lifecycle.busy` or a preview mounts, via the landingVisible derived.
   */
  function dismissLanding(runPendingRecoveryScan = true) {
    const pending = pendingRecoveryScanDir;
    pendingRecoveryScanDir = null;
    if (!landingVisible) return;
    landingHold = false;
    landingForcedOpen = false;
    if (runPendingRecoveryScan && pending && pending === lifecycle.currentDir) {
      void crashRecovery.scan(pending);
    }
    // Focus lands back in the workspace once the inert flag has lifted.
    void tick().then(() => leftPanelToggleBtn?.focus());
  }

  // There is deliberately NO launch-time Settings here. Opening Settings on a
  // missing git identity would open EVERY first run on account settings
  // instead of the author's books — the start screen's whole job is to pick
  // or continue a book. The missing-identity nudge is the workspace banner
  // (`needsGitIdentity` above, owner ruling 2026-07-30); the landing opens on
  // Books and stays there until the author asks for another tab.

  /**
   * The ONE open-a-project-folder pipeline behind the folder picker, the
   * Books panel, the start screen, the GitHub dialog, and the new-book
   * wizard: leave the start screen, restore the folder's saved per-project
   * state (#43), and hand off to startFolderPreview. There is NO await before
   * startFolderPreview, so the open epoch is claimed at user-intent time (last
   * click wins, never last-fetch-resolves wins) and `lifecycle.busy` covers the
   * whole span with no dead gap. The per-project restore-state read lives in
   * the lifecycle controller, which is the only place that knows the RESOLVED
   * book dir it must be keyed to.
   */
  function openProjectPath(path: string, label?: string): Promise<boolean> {
    dismissLanding(false); // no-op when the start screen is hidden
    lifecycle.busy = true;
    // No label: the lifecycle names the book ("Opening My Book…").
    lifecycle.busyLabel = label ?? `Opening ${basenameOf(path)}…`;
    return lifecycle.startFolderPreview(path, label, basenameOf(path));
  }

  // One OS folder picker at a time: a double-click on "Open a folder" must not
  // stack two native dialogs (plain flag, not $state — nothing renders it).
  let folderPickerOpen = false;

  /**
   * The ONE native-folder-picker flow behind both entry points — the start
   * screen's "Browse" (no workspace yet, the landing screen is itself the
   * "lifecycle.busy" surface while the OS dialog is up) and the in-workspace
   * "Open folder" action (a project is already open behind the native
   * dialog, so it needs its own lifecycle.busy overlay to stay legible while
   * the picker is up). `showBusyOverlay` is the only behavioral difference
   * between the two.
   */
  async function pickAndOpenFolder(
    options: { showBusyOverlay?: boolean; label?: string } = {},
  ): Promise<boolean> {
    if (folderPickerOpen) return false;
    folderPickerOpen = true;
    const { showBusyOverlay = false, label } = options;
    if (showBusyOverlay) {
      lifecycle.busy = true;
      lifecycle.busyLabel = "Opening folder…";
    }
    let handedOff = false;
    try {
      const pathStr = await api.dialog.openDirectory().catch(() => null);
      if (!pathStr) return false; // cancelled — stay where we were
      handedOff = true;
      return await openProjectPath(pathStr, label);
    } finally {
      folderPickerOpen = false;
      if (showBusyOverlay && !handedOff) {
        lifecycle.busy = false;
        lifecycle.busyLabel = "";
      }
    }
  }

  async function browseFromLanding(): Promise<void> {
    await pickAndOpenFolder();
  }

  const RELEASE_NOTES_URL = "https://github.com/dimm-city/Gutterpress/releases";
  function openReleaseNotes() {
    api.shell.openExternal(RELEASE_NOTES_URL).catch(() => {});
  }

  function setLandingStartupPref(show: boolean) {
    landingShowPref = show;
    trackPersistence(api.app.setDesktopPrefs({ showLandingAtStartup: show }));
  }

  // ── Crash recovery (#44) ──────────────────────────────────────────────────
  // scanForRecovery/restoreRecovery/discardRecovery live on
  // CrashRecoveryController; the
  // template reads `crashRecovery.items` and calls the intent methods
  // (scan/restore/discard/dismiss). Host coupling injected (§8):
  // forward-references to page-local functions/state declared further down
  // (ensureBuffer, editorRef, mode, …) are safe closures, the same
  // pattern `lifecycle`'s deps use.
  const crashRecovery = new CrashRecoveryController({
    listRecovery: (dir) => api.recovery.list(dir),
    clearRecovery: (filePath) => api.recovery.clear(filePath),
    readRecoveryFile: (path) => api.fs.readFile(path),
    restoreIntoBuffer: (filePath, content) => restoreRecoveredFile(filePath, content),
    showEditor: () => {
      openEditorPane({ ensureFile: false });
      if (isNarrow && paneMode !== "edit") setPaneMode("edit");
    },
    toast: () => toast,
    friendlyHostError: (message) => friendlyHostError(message),
  });

  function onSyncFilesChanged() {
    void buffer?.reconcileExternalChange();
    refreshProblems();
  }

  // Backing up completed. Online changes may land on disk even when the final outcome
  // is "up-to-date" (the pass got the latest first, then there was nothing to send), so the
  // file-change signal is separate from the user-facing merge/backup copy.
  // `quiet`: the caller already told the author what happened (a repair, or a
  // pass that found two takes), so this adds no second toast.
  function onSyncCompleted(mergedRemoteChanges: boolean, filesChanged = mergedRemoteChanges, quiet = false) {
    if (!quiet) {
      // The same key as every other sync outcome: one message per action.
      toast?.show(
        mergedRemoteChanges
          ? "Sent. Changes from the online copy are in."
          : "Sent — your changes are in the online copy.",
        "success",
        undefined,
        undefined,
        "sync-outcome",
      );
    }
    // Sending may add versions (both sending and getting latest): the
    // drafts and Version history read the book again.
    if (lifecycle.currentDir) {
      onlineCopyCache.dropVersionsPage(lifecycle.currentDir);
      void onlineCopyCache.refresh(lifecycle.currentDir, { network: false });
    }
    // If remote changes landed on disk, re-lint immediately (the preview
    // file-watcher re-renders and fires refreshProblems via renderingComplete,
    // but a manual refresh here catches edge cases where no re-render fires).
    if (filesChanged) onSyncFilesChanged();
  }

  // A sign-in dialog closing may mean a new credential was just stored —
  // re-check whether the book can back up so the status control and the
  // Online copy tab reflect it without a project reload. Called by onClosed
  // on GitHubDialog and when Accounts closes.
  function onConnectDialogClosed() {
    if (lifecycle.currentDir && lifecycle.sourceMode === "folder") {
      void syncController.refreshSyncDiag(lifecycle.currentDir);
    }
    // Opened from the start screen and closed without opening anything: the
    // dialog's own triggerEl focus restore targets the inert workspace, so
    // reclaim focus for the landing (keeps its Esc handling alive).
    if (landingVisible) landingRef?.focusLayer();
  }

  // ── Status subscription ─────────────────────────────────────────────────────
  // The host's sync:status channel feeds the sync controller (the status control
  // and the Online tab read it). A reader gets the latest quietly: files
  // reload, no toasts. Per §8: runs in the SPA, no lib value imports, all host
  // work through getPlatform().
  onMount(() => {
    const off = getPlatform().onSyncStatus((status) => {
      // Scope to the currently open project.
      if (status.projectDir !== lifecycle.currentDir) return;
      syncController.applyStatus(status);
      if (shouldReconcileAfterSync(status)) {
        syncController.noteFilesWritten();
        onSyncFilesChanged();
      }
      if (!readerMode && status.state === "syncing") identityNoticeArmed = true;
    });
    return () => off?.();
  });

  // Official setup guide for first-time writers (MVP "Download starter template").
  const SETUP_GUIDE_URL =
    "https://github.com/dimm-city/gutterpress/blob/main/examples/gutterpress-user-guide/01-getting-started.md";

  function openSetupGuide() {
    api.shell.openExternal(SETUP_GUIDE_URL).catch(() => {});
  }

  // ── In-app markdown editor (#38) + unsaved-changes (#44) ──────────────────
  // The workspace mode decides whether the file-tree + editor split shows.
  // EditorBuffer (#44) is the single owner of ONE FILE's edit lifecycle: path,
  // in-memory content, the dirty/save state machine, the debounced disk write
  // (which the preview file-watcher picks up to re-render), debounced
  // crash-recovery snapshots, the close/navigate flush, and external-edit
  // reconciliation. The editor owns exactly one file buffer at a time.
  // The ONE workspace-layout switch (see `WorkspaceMode`). Declared here
  // (before the deriveds that read it) so it is initialised ahead of them.
  // A local $state that `setMode` writes through to settings and `modeSink`
  // below reads back on load.
  // Reader or author (Settings → How you use Gutterpress). A reader only
  // reads: the workspace stays in Read, and the toolbar hides Edit/Read, Setup
  // and Publish. The author's saved Edit/Read choice is kept untouched underneath.
  let readerMode = $derived(settings.current.workspace.role === "reader");
  const effectiveMode = (s: typeof settings.current): WorkspaceMode =>
    s.workspace.role === "reader" ? "viewer" : s.preview.mode;
  let mode = $state<WorkspaceMode>(effectiveMode(settings.current));
  // Focus: a SESSION-ONLY toggle layered on top of Edit or Read (see
  // focus-mode.ts). It hides the chrome and nothing else — it never touches
  // `mode` or the persisted left-panel setting, so leaving it restores exactly
  // what was there. Not persisted on purpose: a restart never wakes chromeless.
  let focus = $state(false);
  // The "how to leave Focus" toast shows the first time Focus is entered in an
  // app session only — the Focus tooltip carries the same words permanently,
  // and a writer who lives in Focus should not be told every time.
  let focusHintShown = false;
  let editorVisible = $derived(mode !== "viewer");
  let workspaceEl = $state<HTMLElement | undefined>(undefined);
  let editorRef = $state<{
    focus: () => void;
    revealLine: (line: number, focusEditor?: boolean, column?: number) => void;
    undo: () => boolean;
    runToolbarAction: (action: ToolbarAction, payload?: ToolbarPayload) => void;
    getSelectionText: () => string;
    insertSnippet: (text: string) => void;
    updateContent: (content: string) => void;
    /** Switch which file is open — called explicitly whenever
     * the buffer's open file changes; MarkdownEditor has no reactive effect
     * of its own (this repo bans `$effect`). */
    switchFile: (path: string | null, content: string) => void;
    /** Whether the live document is this file
     * (commit-engine.ts). */
    hasFile: (path: string) => boolean;
    /** Apply a `[from, to)` character-range edit to one file as a single
     * undoable transaction (commit-engine.ts).
     * Offsets are into THAT FILE, not into the document. */
    applyRangeEditIn: (path: string, from: number, to: number, insert: string) => void;
    /** The document text and the caret's 0-based line (Block properties, Alt+Enter). */
    getCaretContext: () => { source: string; line: number } | null;
    /** Apply a planned line patch as one undoable transaction; false when the document no longer matches it. */
    applyLinePatch: (patch: LinePatch) => boolean;
  } | null>(null);

  // Snippet picker (#29) — opened via the toolbar button or Ctrl/Cmd+Shift+S.
  let snippetPickerRef = $state<{ show: (t?: HTMLButtonElement) => void } | null>(null);
  let snippetPickerOpen = $state(false);

  function openSnippetPicker() {
    if (!lifecycle.currentDir) return;
    contextMenu.close();
    snippetPickerRef?.show();
  }

  // ── Book setup view ────────────────────────────────────────────────────
  // Book setup opens in the shared AppView layer, like every task screen:
  // the workspace underneath is inert until the writer closes them (X or
  // Esc) — a sidebar tab or docked panel squeezes manifest editing, theme
  // browsing and plugin management into a strip.
  let projectSettingsOpen = $state(false);

  /** One button → the whole Book setup view (book, look, extensions,
   *  backup, advanced), covering the workspace. */
  function openProjectConfig(): void {
    if (!lifecycle.currentDir || lifecycle.sourceMode !== "folder") return;
    projectSettingsTab = "book";
    projectSettingsOpen = true;
  }

  // Book setup opens on Book (or Extensions, from a failed download's toast).
  let projectSettingsTab = $state<"book" | "extensions">("book");

  // ── The sync sheet ─────────────────────────────────────────────────────
  // The status bar's indicator opens one sheet, docked over the tree and the
  // editor (SyncSheet), whose content fixes the one thing the indicator says:
  // choose, a problem, keep a copy online, send by hand, drafts, or (quiet)
  // drafts, versions and the auto-send switch. Not modal; opening another
  // state replaces the content. The host passes each content every state and
  // action it needs.
  let sheet = $state<SheetKind | null>(null);
  /** The Drafts sheet opens straight into bringing this side in (the Main-draft notice). */
  let sheetBringIn = $state<OtherSide | null>(null);

  function openSheet(kind: SheetKind, bringIn: OtherSide | null = null): void {
    const dir = lifecycle.currentDir;
    if (!dir || lifecycle.sourceMode !== "folder") return;
    // Never over another full-window view.
    closeProjectSettings();
    versionsFor = null;
    picks = picksFor(dir);
    sheetBringIn = bringIn;
    sheet = kind;
    if (kind === "choose" || kind === "problem" || kind === "by-hand") void readReview();
    // The drafts as they are now: one made or deleted outside Gutterpress shows when the list opens.
    if (kind === "quiet" || kind === "drafts") void onlineCopyCache.refresh(dir, { network: false });
  }

  /** Close the sheet. `focus`: give focus back to the indicator; not when a screen opens in the sheet's place and takes it. */
  function closeSheet(focus = true): void {
    sheet = null;
    sheetBringIn = null;
    if (focus) void tick().then(() => statusBarRef?.focusIndicator());
  }

  /** A click on the indicator: its sheet (again: closes it), or its one action. */
  function clickIndicator(): void {
    const state = syncIndicator;
    if (!state) return;
    if (state.sheet) return state.sheet === shownSheet ? closeSheet() : openSheet(state.sheet);
    if (state.action === "save") void handleForceSave();
    else if (state.action === "open-problems") openProblemsList();
  }

  // The book's drafts and online copy, as the shared snapshot last said (the indicator's draft name, the Drafts sheet).
  let snap = $state<onlineCopyCache.OnlineCopySnapshot | null>(null);
  let snapDir: string | null = null;
  let stopSnap = (): void => {};
  function followSnapshot(dir: string): void {
    if (snapDir === dir) return;
    stopSnap();
    snapDir = dir;
    // The book's picks, so the indicator counts only what is still to choose.
    picks = picksFor(dir);
    snap = onlineCopyCache.peek(dir) ?? null;
    stopSnap = onlineCopyCache.subscribe(dir, (next) => {
      if (snapDir === dir) snap = next;
    });
    void onlineCopyCache.get(dir).then((next) => {
      if (snapDir === dir) snap = next;
    }, () => {});
  }
  const bookSnap = $derived(snapDir === lifecycle.currentDir ? snap : null);
  /** The open draft's name, when it is not the Main draft. */
  const openDraft = $derived.by(() => {
    const list = bookSnap?.revisions;
    if (!list?.current) return null;
    const name = draftLabels(list.revisions.map((r) => r.name)).get(list.current) ?? draftName(list.current);
    return name === "Main draft" ? null : name;
  });

  // What the author picked against the online copy (and ticked): kept per book, across closing the
  // sheet and restarts. A pick about a file that changed since is asked again (review-picks `seen`).
  let picks = $state<Picks>({});
  const picksKey = (dir: string): string => `gutterpress.picks:${dir}`;
  function picksFor(dir: string): Picks {
    const kept = onlineView.picks(dir);
    if (Object.keys(kept).length) return kept;
    try {
      return JSON.parse(globalThis.localStorage?.getItem(picksKey(dir)) ?? "{}") as Picks;
    } catch {
      return {};
    }
  }
  function keepPicks(next: Picks): void {
    const dir = lifecycle.currentDir;
    if (!dir) return;
    // Only the files still waiting are remembered.
    const paths = new Set(reviewFiles.map((f) => f.path));
    picks = Object.fromEntries(Object.entries(next).filter(([path]) => paths.has(path)));
    onlineView.keepPicks(dir, picks);
    try {
      globalThis.localStorage?.setItem(picksKey(dir), JSON.stringify(picks));
    } catch {
      // Storage full or off: the picks still last until the app closes.
    }
  }

  const reviewFiles = $derived(syncController.review?.files ?? []);
  const clashFiles = $derived(reviewFiles.filter((f) => f.clash !== undefined));
  /** What the author picked against the online copy, for a pass. */
  const onlineChoices = (dir: string | null) => (dir && dir === lifecycle.currentDir ? choicesFrom(reviewFiles, picksFor(dir)) : []);

  /**
   * Chapter titles for the sheets, read once each when a review or an incoming change names the
   * file (never while drawing); until then, and for anything else, a readable file name.
   * The book's styles are its Look; a picture is its name without the extension.
   */
  let chapterTitles = $state<Record<string, string>>({});
  const titlesAsked = new Set<string>();
  function readTitles(paths: string[]): void {
    const root = projectSession.repoRoot ?? lifecycle.currentDir;
    const dir = lifecycle.currentDir;
    if (!root || !dir) return;
    for (const path of paths) {
      if (!/\.md$/i.test(path) || titlesAsked.has(path)) continue;
      titlesAsked.add(path);
      // A chapter that is only online yet (coming in): its title as it is there.
      const online = async (): Promise<string> => {
        const r = await api.vcs.reviewFile(dir, path, {});
        return r && !r.binary ? r.theirs : "";
      };
      void api.fs.readFile(joinPath(root, path)).catch(online).then((text) => {
        const title = firstHeading(text);
        if (title) chapterTitles = { ...chapterTitles, [path]: title };
      }, () => {});
    }
  }
  function chapterName(path: string): string {
    if (/\.css$/i.test(path)) return "Look";
    if (!/\.md$/i.test(path)) {
      // "map.online.png", the online one kept beside yours: "map (online copy)".
      const [, name = basenameOf(path), online] = /^(.*?)(\.online)?\.[^.]+$/.exec(basenameOf(path)) ?? [];
      return online ? `${name} (online copy)` : name;
    }
    return chapterTitles[path] ?? readableFileName(path);
  }

  /** The files compared with the online copy, read again; a read that fails says so (the Choose sheet's retry). */
  let reviewFailed = $state(false);
  async function readReview(): Promise<void> {
    reviewFailed = false;
    const r = await syncController.loadReview();
    reviewFailed = !r && !syncController.review;
  }

  /** The newest change someone else made that is in the book: their newest version, and its first chapter. */
  async function latestIncoming(dir: string): Promise<Incoming | null> {
    const me = settings.current.gitIdentity.authorName.trim();
    if (!me) return null;
    const page = await api.vcs.listSnapshotsPage(dir);
    const theirs = page.entries.find((e) => e.author && e.author !== me);
    if (!theirs?.author) return null;
    const changes = await api.vcs.versionChanges(dir, theirs.id);
    const file = changes.files.find((f) => /\.md$/i.test(f.path)) ?? changes.files[0];
    return file ? { author: theirs.author, path: file.path, at: theirs.timestamp } : null;
  }
  /** "Grace Ito changed Low Water at 10:42." */
  const incomingLine = $derived.by(() => {
    const c = syncController.incoming;
    if (!c) return null;
    const d = new Date(c.at);
    const today = d.toDateString() === new Date(clock).toDateString();
    const when = today
      ? `at ${d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`
      : `on ${d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}`;
    return `${c.author} changed ${chapterName(c.path)} ${when}.`;
  });

  // The clock behind "Not sent for 4 days": once a minute.
  let clock = $state(Date.now());
  onMount(() => {
    const timer = setInterval(() => (clock = Date.now()), 60_000);
    return () => clearInterval(timer);
  });
  // Cmd on a Mac, Ctrl elsewhere: the key the "Unsaved changes" tooltip names.
  const saveKey = typeof navigator !== "undefined" && /mac/i.test(navigator.platform ?? "") ? "Cmd+S" : "Ctrl+S";

  /** The status bar's one indicator: null for a reader or a web page. */
  const syncIndicator = $derived.by(() => {
    if (!lifecycle.currentDir || lifecycle.sourceMode !== "folder" || readerMode) return null;
    return indicatorFor(indicatorInput());
  });
  /** Everything the indicator goes by. */
  function indicatorInput(): IndicatorInput {
    const autoSync = settings.current.versionHistory.autoSync;
    return {
      savePhase: editorSavePhase === "error" && !shownSaveError ? "clean" : editorSavePhase,
      saveError: shownSaveError,
      autoSave: settings.current.versionHistory.autoSave,
      forceSaving,
      versionsProblem,
      switchPaused: projectSession.switchUnfinished,
      backup: syncController.backup,
      hasRemote: projectSession.projectHasRemote,
      classified: projectSession.projectCapabilities !== null,
      noHistory: projectSession.projectCapabilities?.canEnableVersionHistory === true,
      remoteNeeds,
      checked: syncController.checkedDir === lifecycle.currentDir,
      decide: decideCount,
      saveKey,
      updatesAvailable: syncController.updatesAvailable,
      backingUp: syncController.forceSyncing,
      gettingLatest: syncController.gettingLatest,
      now: clock,
      autoSync,
      places: clashFiles.reduce((n, f) => n + (f.clash || 1), 0),
      left: placesLeft(clashFiles, picks),
      up: reviewFiles.filter((f) => f.mine).length,
      down: reviewFiles.filter((f) => f.theirs).length,
      draft: openDraft,
      lastSentAt: syncController.lastSentAt,
      incoming: incomingLine,
      chooseWith: whoElse(clashFiles),
      unsentDrafts,
    };
  }

  /** Drafts other than the open one that are only on this computer, while the book has an online copy. */
  const unsentDrafts = $derived.by(() => {
    const list = bookSnap?.revisions;
    if (!list || !bookSnap?.diag?.remoteUrl) return [];
    const labels = draftLabels(list.revisions.map((r) => r.name));
    return list.revisions.filter((r) => !r.current && (r.where === "this-computer" || r.notBackedUp)).map((r) => labels.get(r.name) ?? draftName(r.name));
  });

  /**
   * What the sheets go by: the indicator, but with what the online copy said before a running pass
   * (a Try again, the host's own pass) held until the pass ends, so a Problem or By-hand sheet keeps
   * what it said, and what was typed, through it.
   */
  const settledIndicator = $derived.by(() => {
    if (!syncIndicator || !syncController.passing) return syncIndicator;
    return indicatorFor({ ...indicatorInput(), backup: syncController.settledBackup, backingUp: false, gettingLatest: false });
  });
  /** The problem the Problem sheet is about. */
  const problemCause = $derived<ProblemCause | null>(settledIndicator?.cause ?? null);

  /**
   * The content the open sheet shows. A problem or a by-hand sheet whose state cleared gives way to
   * what the indicator says now: another problem, something to choose, else the Quiet sheet.
   */
  const shownSheet = $derived.by((): SheetKind | null => {
    if (sheet !== "problem" && sheet !== "by-hand") return sheet;
    const now = settledIndicator?.sheet ?? null;
    const shown = now === sheet ? sheet : now === "problem" || now === "choose" || now === "by-hand" ? now : "quiet";
    return shown === "problem" && !problemCause ? "quiet" : shown;
  });

  /** Where the online copy is, as the author says it: "github.com/ada/the-toll-road". */
  const onlineAddress = $derived(syncController.syncDiag?.remoteUrl ? onlineCopyName(syncController.syncDiag.remoteUrl) : null);

  /** A pass a sheet asked for: its failure is thrown, for the sheet to say (nothing toasts). */
  function orThrow(r: SendResult): SendResult {
    if (!r.done && !r.choose) throw new Error(r.message ?? "Couldn't send just now. Your work is safe on this computer.");
    return r;
  }

  /** Choose → Apply: sending automatically, the picks go with a full pass; by hand, a Get latest uses them. */
  async function applyChoices(): Promise<void> {
    const dir = lifecycle.currentDir;
    if (!dir) return;
    const choices = onlineChoices(dir);
    orThrow(settings.current.versionHistory.autoSync ? await syncController.handleForceSync(choices, true) : await syncController.handleGetLatest(choices, true));
    // Changed again while the author was choosing: what is new is asked about.
    await syncController.loadReview();
    if (lifecycle.currentDir !== dir) return;
    // Applied: what was picked about these files has done its work.
    keepPicks({});
    if (!clashFiles.length) closeSheet();
  }

  /** Undo the author's changes to these files: as they are online. Saves the editor first. */
  async function undoFiles(files: ReviewFile[]): Promise<string | null> {
    const dir = lifecycle.currentDir;
    if (!dir || !(await leaveEditorBuffer())) return null;
    await api.vcs.putFilesBack(dir, files.map((f) => f.path));
    onSnapshotRestored();
    await syncController.loadReview();
    return `Undid your changes to ${files.length === 1 ? chapterName(files[0]!.path) : `${files.length} chapters`}.`;
  }

  /** "Check the connection": whether the online copy answers and the sign-in works, in plain words. */
  async function checkConnection(): Promise<{ ok: boolean; message: string }> {
    const url = syncController.syncDiag?.remoteUrl;
    if (!url) return { ok: false, message: "This book has no online copy." };
    try {
      const r = await api.remote.testRemoteAccess(url);
      if (r.ok) return { ok: true, message: "Gutterpress can reach the online copy and your sign-in works." };
      // The author's words for the common answers; the rest as the check says them.
      const plain: Record<string, string> = {
        auth: "The online copy didn't accept the saved sign-in. Sign in again, then try again.",
        unreachable: "Couldn't reach the online copy. Check your internet connection, then try again.",
      };
      if (r.reason && plain[r.reason]) return { ok: false, message: plain[r.reason]! };
      // A raw transport string could carry an address (with a credential in it): never show one.
      const safe = r.message.replace(/https?:\/\/\S+/g, "(address hidden)").slice(0, 200).trim();
      return { ok: false, message: safe || "The check failed. See Troubleshooting > Logs for details." };
    } catch (e) {
      return { ok: false, message: friendlyHostError(unwrapRouteError(e instanceof Error ? e.message : String(e))) };
    }
  }

  /** Start over from the online copy, then close the book it reset; the outcome is a toast. */
  async function startOver(): Promise<void> {
    const dir = lifecycle.currentDir;
    if (!dir) return;
    const notify = toast;
    let message: string | null = null;
    let failure: string | null = null;
    try {
      const r = await api.remote.scorchedEarth(dir);
      message = `Started over from the online copy, with your files put back on top. A safety folder with everything as it was is kept at ${r.backupDir}. Open the book and send to save the result.`;
    } catch (e) {
      failure = `${unwrapRouteError(e instanceof Error ? e.message : String(e))} See Troubleshooting > Logs for details.`;
    }
    sheet = null;
    const closed = await lifecycle.stopPreview().catch(() => false);
    if (!closed) failure = `${failure ? `${failure} ` : ""}The book couldn't be closed. Close it before you keep working.`;
    if (failure) notify?.error(failure);
    else if (message) notify?.success(message);
  }

  /** A switch that didn't finish: the host puts it right when it reads the list again. True when it did. */
  async function putBookBack(): Promise<boolean> {
    const dir = lifecycle.currentDir;
    if (!dir) return false;
    const next = await onlineCopyCache.refresh(dir, { network: false });
    if (next.revisions?.unfinishedSwitch) return false;
    onDraftChanged(dir);
    return true;
  }

  /** "Keep the files as they are" for a switch that couldn't be put right. */
  async function keepSwitchAsIs(): Promise<void> {
    const dir = lifecycle.currentDir;
    if (!dir || !(await leaveEditorBuffer())) return;
    await api.vcs.keepUnfinishedSwitch(dir);
    await onlineCopyCache.refresh(dir, { network: false });
    onDraftChanged(dir);
  }

  /** The online copy was just set up or signed in to: read the book's state again. */
  function onlineSetUp(dir: string): void {
    onlineCopyCache.invalidate(dir);
    void projectSession.classify(dir);
    void syncController.refreshSyncDiag(dir);
  }

  /** Settings → Saving "Send changes automatically", from the Quiet sheet. */
  function setAutoSync(on: boolean): void {
    settings.set({ versionHistory: { autoSync: on } });
    void api.sync.setAutoSync(on).catch(() => {});
  }

  // A failed extension download's toast sends writers to Extensions, where the
  // row's Install button retries it.
  function openBookExtensions(): void {
    openProjectConfig();
    projectSettingsTab = "extensions";
  }

  function closeProjectSettings(): void {
    projectSettingsOpen = false;
  }

  /**
   * Open one of the book's files (absolute path) in the shared editor and
   * reveal it: Book setup's Advanced (Open manifest.yaml, a stylesheet's Open).
   */
  async function openFileInEditor(absPath: string): Promise<void> {
    if (!(await selectEditorFile(absPath))) return;
    if (mode === "viewer") setMode("editor");
    // Narrow single-pane layout keys editor visibility off paneMode, not
    // the workspace mode — switch panes too, or the loaded file stays hidden
    // behind the preview with no way to reveal it (the Markdown tab would
    // swap the file away first).
    if (isNarrow && paneMode !== "edit") setPaneMode("edit");
    loadEditorModule();
    focusEditorWhenReady();
  }

  // The Publish button element — the wizard's focus-restore target.
  let publishBtnEl = $state<HTMLButtonElement | undefined>(undefined);
  let projectSettingsBtnEl = $state<HTMLButtonElement | undefined>(undefined);

  // True below the single-pane breakpoint. Assigned by the matchMedia
  // subscription further down; declared here so the derived below can read it.
  let isNarrow = $state(false);

  // Reading gets two pages side by side; editing gets one page beside the
  // editor. `isNarrow` is a CLAMP on that, not a competing decider — there is
  // no room for a second page below the breakpoint.
  // Within Read, the author picks one page or a spread (Preview toolbar);
  // `viewModeFor` is the one rule, and Edit never changes the stored choice.
  let readLayout = $derived(settings.current.preview.readLayout);
  let viewMode = $derived(viewModeFor(mode, isNarrow, readLayout));
  // Print overlays: one durable master switch for Read AND Edit, with the
  // layers it shows; the viewer draws them, and reports what it found (the
  // toolbar count) as it repaints.
  let marginOverlay = $derived(settings.current.preview.marginOverlay);
  let overlayLayers = $derived(overlayLayersFrom(settings.current.preview.overlayLayers));
  let overlayStyle = $derived(
    overlayStyleFrom(settings.current.preview.overlayColors, settings.current.preview.marginOverlayStrength),
  );
  let overlaySummary = $state<MarginOverlaySummary | null>(null);

  // Whether the editor pane is shown. A persisted narrow Edit preference
  // alone never opens it.
  let editorPaneOpen = $derived(
    !!lifecycle.currentDir &&
      lifecycle.sourceMode === "folder" &&
      editorVisible &&
      (!isNarrow || paneMode === "edit"),
  );
  // ── Global find (Ctrl+F) — VIEWER only (owner ruling 2026-08-15) ──────────
  // The FindBar drives the native window find over the preview (the only way
  // to search the cross-origin frame). Editing a found word goes through the
  // preview's "Go to source"; the editor has no search surface of its own.
  let findBarOpen = $state(false);
  let findBarRef = $state<{ focusInput: () => void } | null>(null);
  const viewerVisibleForFind = $derived(!!lifecycle.previewUrl && !(isNarrow && editorPaneOpen));

  let splitGridColumns = $derived(
    editorPaneOpen && !isNarrow
      ? splitTemplateColumns(zoomView.splitPaneRatio)
      : "",
  );


  // MarkdownEditor wraps the full CodeMirror 6 stack (+ lang-markdown's
  // code-language loaders), a ~300 KB chunk. The editor pane is closed by
  // default and is desktop-folder-only, so importing it statically would parse
  // + evaluate all of CodeMirror on every launch — the dominant cold-start
  // cost. Load it lazily the first time the editor pane is actually opened so
  // app startup never pays for it. One-time import; the resolved component is
  // cached in MarkdownEditor for the lifetime of the app.
  let MarkdownEditor = $state<
    typeof import("#lib/components/MarkdownEditor.svelte")["default"] | null
  >(null);
  let editorModuleLoading = $state(false);
  // Set when the lazy import of the editor chunk fails, so the load logic does
  // NOT immediately retry (which spammed an infinite error-toast loop). Cleared
  // by an explicit user "Retry".
  let editorModuleFailed = $state(false);

  /** Kick off the lazy MarkdownEditor import if needed. Guards against duplicate
   * loads: no-ops when it's already loading, loaded, or failed. */
  function loadEditorModule() {
    if (!editorVisible || !lifecycle.currentDir || MarkdownEditor || editorModuleLoading || editorModuleFailed) return;
    editorModuleLoading = true;
    import("#lib/components/MarkdownEditor.svelte")
      .then((m) => {
        MarkdownEditor = m.default;
      })
      .catch((e) => {
        // Mark as failed so repeated calls don't retry — that turned a single
        // failed chunk fetch into an infinite error-toast loop. Surface ONE
        // error; the editor pane shows a Retry affordance.
        editorModuleFailed = true;
        toast?.error(
          `Could not open the editor: ${e instanceof Error ? e.message : String(e)}`,
        );
      })
      .finally(() => {
        editorModuleLoading = false;
      });
  }

  function retryEditorLoad() {
    editorModuleFailed = false;
    loadEditorModule();
  }
  function focusEditorWhenReady() {
    // If the editor component isn't mounted yet, retry via rAF until it is
    // (bounded to 120 frames, ~2 s at 60 fps) — same pattern as tryInsert below.
    let tries = 0;
    const tryFocus = () => {
      if (editorRef) {
        requestAnimationFrame(() => editorRef?.focus());
      } else if (tries++ < 120) {
        requestAnimationFrame(tryFocus);
      }
    };
    requestAnimationFrame(tryFocus);
  }

  /**
   * Insert an image even when no chapter is open yet (the Media "Insert" button
   * must not dead-end behind a disabled state). If no markdown chapter is open,
   * open one and the editor pane, then insert once the editor has mounted AND
   * loaded that chapter — a bounded rAF retry, so there's no race (we never
   * insert into an unloaded doc) and no infinite loop (gives up with a clear
   * toast).
   */
  function insertImageIntoChapter(payload: { src: string; alt?: string }) {
    const isMd = (p: string | null) => !!p && /\.(md|markdown)$/i.test(p);
    if (!isMd(editorFilePath)) {
      if (mode === "viewer") setMode("editor");
      void ensureEditorFile();
    }
    let tries = 0;
    const tryInsert = () => {
      if (editorRef && isMd(editorFilePath)) {
        editorRef.runToolbarAction("image", { src: payload.src, alt: payload.alt ?? "" });
        focusEditorWhenReady();
        return;
      }
      if (tries++ < 120) {
        requestAnimationFrame(tryInsert);
      } else {
        toast?.info?.("Open a markdown chapter, then insert the image.");
      }
    };
    requestAnimationFrame(tryInsert);
  }

  // One session owns one active file and performs atomic buffer handoffs.
  const editorFiles = new EditorFileSession({
    createBuffer: () => createEditorBuffer(),
    flush: (target) => leaveEditorBuffer(target),
    onActivate: (target) => {
      if (target.filePath) showEditorContent(target.filePath, target.content);
      trackPersistence(api.app.setDirtyState(target.hasPendingSave));
    },
    onClear: () => editorRef?.switchFile(null, ""),
    onSelectionError: () => toast?.error("Could not open that file."),
  });
  let buffer = $derived(editorFiles.active);

  let editorFilePath = $derived(buffer?.filePath ?? null);
  let editorContent = $derived(buffer?.content ?? "");
  let editorChapter = $derived.by(() => {
    if (!editorFilePath) return null;
    const file = editorFilePath.replace(/\\/g, "/");
    const dir = lifecycle.currentDir?.replace(/\\/g, "/").replace(/\/+$/, "");
    if (dir && file.startsWith(dir + "/")) return file.slice(dir.length + 1);
    return basenameOf(file);
  });
  let editorSavePhase = $derived(buffer?.phase ?? "clean");
  /** Why the last save failed, for the status bar's "Couldn't save · see why". */
  let saveError = $state<string | null>(null);
  const shownSaveError = $derived(editorSavePhase === "error" ? saveError : null);
  let externalChange = $derived(buffer?.externalChange ?? null);
  let externalFileName = $derived(editorFilePath ? basenameOf(editorFilePath) : "");

  // ── Two takes after getting the latest (#407) ──────────────────────────────────────
  // Passages the converge merge left with both versions, read from the live
  // buffer so a choice removes its passage from the panel at once. A choice
  // is an ordinary editor edit: it goes through the mounted CodeMirror view
  // (one undoable transaction) and from there down the usual save → preview
  // reload → Problems refresh path, so the check's entry clears on its own.
  // CodeMirror holds every file with "\n" line breaks whatever the file on
  // disk uses, and a choice is applied to THAT document, so the offsets are
  // found in the same text: a CRLF file read as written put every offset a
  // line break short and a choice ate the line after the passage.
  let twoVersionsBlocks = $derived(findTwoVersions(editorContent.replace(/\r\n?/g, "\n")));

  function applyTwoVersionsEdits(edits: RangeEdit[]): void {
    const path = editorFilePath;
    const target = buffer;
    if (!path || !target || edits.length === 0) return;
    if (editorRef?.hasFile(path)) {
      for (const e of edits) editorRef.applyRangeEditIn(path, e.from, e.to, e.insert);
      return;
    }
    // The editor module is still loading: write the buffer directly (same
    // fallback the commit engine uses), losing only the undo step.
    let text = target.content.replace(/\r\n?/g, "\n");
    for (const e of edits) text = text.slice(0, e.from) + e.insert + text.slice(e.to);
    target.edit(text);
  }

  /**
   * The last passage in this file is settled: hand focus back to the text;
   * point at the next file that still holds two takes, if any (the
   * Problems list knows them); and, for a stylesheet that had kept the
   * preview from starting, try the preview again once the choice is saved.
   */
  async function onTwoVersionsSettled(): Promise<void> {
    editorRef?.focus();
    const here = editorFilePath;
    const elsewhere = problems.filter(
      (p) => p.source === "source.sync.merge-markers" && !!p.filePath && p.filePath !== here,
    );
    const files = new Set(elsewhere.map((p) => p.filePath));
    if (files.size > 0) {
      const next = elsewhere[0]!;
      // Long enough to be read and taken; not so long that it is still
      // claiming "this file" after the author has moved on by hand.
      toast?.show(
        `All settled in this file. ${files.size === 1 ? "One more file has" : `${files.size} more files have`} two takes.`,
        "info",
        10_000,
        { label: "Next file", onClick: () => openProblem(next) },
      );
    }
    // A stylesheet or the manifest with two takes takes the preview down;
    // with the file settled, the preview comes back without a trip to the
    // error card's button.
    if (lifecycle.previewError) {
      await buffer?.flush().catch(() => {});
      void lifecycle.retryPreview();
    }
  }

  /** Apply one choice and confirm it where the author is looking, with the way back. */
  let keptToast: number | null = null;
  function keepVersion(block: TwoVersionsBlock, choice: TwoVersionsChoice): void {
    applyTwoVersionsEdits([resolveTwoVersions(block, choice)]);
    const kept =
      choice === "yours" ? "Kept yours" : choice === "online" ? "Kept the online one" : "Kept both";
    // Undo reverses the LAST choice, so only the last choice's message
    // offers it: a stack of two, each saying Undo, would undo the wrong one.
    if (keptToast !== null) toast?.dismiss(keptToast);
    keptToast = toast?.success(`${kept}.`, undefined, { label: "Undo", onClick: () => editorRef?.undo() }) ?? null;
  }

  function showEditorContent(path: string, content: string): void {
    if (editorRef?.hasFile(path)) editorRef.updateContent(content);
    else editorRef?.switchFile(path, content);
  }

  function createEditorBuffer(): EditorBuffer {
    let instance: EditorBuffer;
    instance = new EditorBuffer({
      platform: getPlatform(),
      autoSave: () => settings.current.versionHistory.autoSave,
      onError: (msg) => {
        if (!editorFiles.isActive(instance)) return;
        if (/^Save failed:/i.test(msg)) {
          // The bar's "see why" says it in plain words, without the route's JSON. This is the one
          // toast for a failed save, whether the debounce or an explicit Save ran it.
          saveError = saveFailureReason(msg);
          toast?.error(`Couldn't save. ${saveError}`);
        } else {
          // Opening a file failed (not a save): say what the editor said, and don't call it a save.
          saveError = null;
          toast?.error(msg);
        }
      },
      onContentReplaced: (path, content) => {
        if (editorFiles.isActive(instance) && instance.filePath === path) showEditorContent(path, content);
      },
      onAutoReloaded: () => {
        // A reload that follows a pass that wrote files (an update, a combine, a repair) is that
        // pass's own doing, and its outcome toast already said so.
        if (editorFiles.isActive(instance) && !syncController.passTouchedFiles) {
          toast?.show("This file was changed outside Gutterpress, so it was refreshed.", "info", undefined, undefined, "reloaded");
        }
      },
      onDirty: (pending) => {
        if (editorFiles.isActive(instance)) {
          trackPersistence(api.app.setDirtyState(pending));
        }
      },
    });
    return instance;
  }

  function ensureBuffer(): EditorBuffer {
    return editorFiles.ensure();
  }

  function resetEditorBuffer(): void {
    editorFiles.reset();
  }

  /** The window lost focus or was hidden: save a pending edit now. The gates
   *  (autosave on, no external-change banner, not in an error state) live in
   *  {@link EditorBuffer.flushOnFocusLoss}. */
  async function flushIfAutosaving(): Promise<void> {
    await buffer?.flushOnFocusLoss(settings.current.versionHistory.autoSave);
  }

  async function flushEditorBuffer(
    target: EditorBuffer | null = buffer,
    recordMarker = true,
  ): Promise<boolean> {
    if (!target) return true;
    const projectDir = lifecycle.currentDir;
    try {
      await target.flush();
      return true;
    } catch {
      reportIgnoredPersistenceFailure();
      if (recordMarker) {
        void api.app.recordFlushFailure(projectDir).catch(() => {});
      }
      return false;
    }
  }

  /**
   * Leaving a file (switching files, books or projects). With "Save edits
   * automatically" off and unsaved edits, ask Save / Don't Save / Cancel;
   * otherwise save as before. Resolves false when the author cancels or the
   * save fails, which stops the switch.
   */
  async function leaveEditorBuffer(target: EditorBuffer | null = buffer): Promise<boolean> {
    if (!target?.filePath || !target.isDirty || settings.current.versionHistory.autoSave) {
      return flushEditorBuffer(target);
    }
    let choice: "save" | "discard" | "cancel";
    try {
      choice = await api.dialog.confirmUnsaved(basenameOf(target.filePath));
    } catch {
      choice = "save"; // no prompt available: keep the edits
    }
    if (choice === "cancel") return false;
    if (choice === "discard") {
      await target.discard();
      return true;
    }
    return flushEditorBuffer(target);
  }

  // Imperative settings side-effects go through the store's single
  // onSettingsChange channel ($effect is banned in the SPA — see CLAUDE.md and
  // the store header; the store's replaceState choke point owns the notify, so
  // a setter can't forget to notify). Each sink is
  // wrapped in settingsChangeGuard so it fires only when ITS field changed:
  // - previewBg → re-inject desktop canvas styles; initial injection happens in
  //   the renderingComplete handler, this catches live changes. The ready()
  //   check keeps a pre-mount change from being dropped (it re-fires once the
  //   preview client exists).
  const previewBgSink = settingsChangeGuard<string>(
    (bg) => {
      // The viewer honours this background rule directly. See
      // buildCanvasBackgroundStyles' doc comment.
      client?.injectStyles("desktop-canvas", buildCanvasBackgroundStyles(bg));
    },
    () => !!client,
  );
  // Split ratio (#103): the durable settings value seeds the controller (which
  // holds the live $state), so the last-dragged ratio survives restart. The
  // guard fires only when splitRatio itself changes — an unrelated settings
  // change won't clobber a per-project ratio applied at project-open, and the
  // controller's own persist writes this same value back (idempotent).
  const splitRatioSink = settingsChangeGuard<number>((r) => zoomView.restoreSplitRatio(r));
  // Context menu: imperative teardown on toggle —
  // if the author flips the setting off while the menu happens to be open,
  // close it immediately rather than leaving a now-disabled affordance on
  // screen until the next dismissal event.
  const contextMenuSettingSink = settingsChangeGuard<boolean>((enabled) => {
    if (!enabled) contextMenu.close();
  });
  // Workspace mode: the live value is local $state, so the async settings load
  // has to be pushed into it. The guard dedupes against the last value seen,
  // so setMode's own write-back is a no-op.
  // Restoring a persisted `editor` mode assigns `mode` directly rather than
  // going through setMode, so it has to kick the lazy import the way setMode
  // does. The settings fetch and the auto-open of the last project are
  // independent async starts: when settings land LAST, the project-open path
  // already ran `ensureEditorFile()` while the workspace still looked like
  // viewer mode, and nothing else would ever load the editor component.
  // A role change (Settings → How you use Gutterpress) arrives here too, and
  // it changes the derived view mode: push it to the viewer the way setMode
  // does, or the pages stay in the old column count until the next full render.
  const modeSink = settingsChangeGuard<WorkspaceMode>((m) => {
    mode = m;
    zoomView.applyViewMode(viewMode);
    if (m !== "viewer") loadEditorModule();
  });
  // Autosave: the buffer reads the setting per edit, so turning it back ON
  // would otherwise leave edits made while it was off unsaved until the next
  // keystroke. Save them now through the failure-aware flush every other
  // flush point uses (a clean buffer's flush is a no-op).
  const autoSaveSink = settingsChangeGuard<boolean>((on) => {
    if (on) void flushEditorBuffer();
  });
  // Read layout (one page / spread): push the derived view mode into the
  // viewer when the toggle — or a settings load — changes it.
  const readLayoutSink = settingsChangeGuard<ReadLayout>(() => zoomView.applyViewMode(viewMode));
  // Print overlays: push the switch into the viewer when the toggle — or a
  // settings load — changes it. An old viewer without the command just
  // rejects, which is the same as not having the feature.
  // The layers to show (false while the master switch is off) and the look
  // (a colour per layer, strength) ride along together, so one sink covers all
  // of it; a change of look alone restyles without repainting.
  const marginOverlaySink = settingsChangeGuard<string>(
    (key) => {
      const { state, style } = JSON.parse(key) as { state: false | MarginOverlayLayers; style: MarginOverlayStyle };
      if (!state) overlaySummary = null;
      client?.call("setMarginOverlay", [state, style]).catch(() => {});
    },
    () => !!client,
  );
  onMount(() =>
    onSettingsChange((s) => {
      previewBgSink(s.appearance.previewBg);
      splitRatioSink(s.preview.splitRatio);
      contextMenuSettingSink(s.preview.contextMenu);
      modeSink(effectiveMode(s));
      autoSaveSink(s.versionHistory.autoSave);
      readLayoutSink(s.preview.readLayout);
      marginOverlaySink(
        JSON.stringify({
          state: s.preview.marginOverlay && overlayLayersFrom(s.preview.overlayLayers),
          style: overlayStyleFrom(s.preview.overlayColors, s.preview.marginOverlayStrength),
        }),
      );
    }),
  );

  // External-edit detection (#44): watch the open folder; on any debounced
  // change, ask the buffer to reconcile the open document against disk.
  // Managed imperatively: started in startFolderPreview, stopped in stopPreview / openUrl.
  let _watchFolderOff: (() => void) | undefined;
  function startFolderWatch(dir: string) {
    _watchFolderOff?.();
    _watchFolderOff = getPlatform().watchFolder(dir, () => {
      buffer?.reconcileExternalChange().catch(() => {});
    }) ?? undefined;
  }
  function stopFolderWatch() {
    _watchFolderOff?.();
    _watchFolderOff = undefined;
  }

  // Window close gate (#44): when main asks the renderer to flush before
  // closing, flush the buffer — or, when the author chose Don't Save in the
  // close prompt main showed, discard it. The preload wrapper signals main
  // when done.
  onMount(() => {
    const off = getPlatform().onFlushBeforeClose(async (mode) => {
      if (mode === "discard") {
        await buffer?.discard();
        return true;
      }
      return flushEditorBuffer(buffer, false);
    });
    return () => off?.();
  });

  /**
   * Run `fn` once the (lazily imported) editor component has mounted, or give
   * up after ~2s. Same bounded-rAF pattern as `focusEditorWhenReady` /
   * `insertImageIntoChapter` below.
   *
   * This waits only for a component to mount, and once it has, the chapter and
   * the line are both already in the document — no waiting on an async FILE
   * LOAD that would reset the editor's scroll underneath a reveal.
   */
  function whenEditorReady(fn: () => void): void {
    let tries = 0;
    const attempt = () => {
      if (editorRef) fn();
      else if (tries++ < 120) requestAnimationFrame(attempt);
    };
    requestAnimationFrame(attempt);
  }

  /**
   * Explicit navigation: switch to the source file and reveal the line.
   *
   * `focus` also places the caret (see MarkdownEditor.revealLine) — right for a
   * deliberate "take me there" action, wrong for a click in the book, which
   * should scroll the editor without stealing the caret or the selection.
   *
   * The cross-chapter file switch below is DELIBERATE for both callers
   * (owner-ratified 2026-08-26): clicking a block from another chapter in the
   * preview follows the author's attention there — the editor loads that
   * chapter, flushing the outgoing buffer first via selectEditorFile's atomic
   * handoff, so no edit is lost. `focus` governs only caret placement, never
   * whether the follow happens.
   */
  async function revealInEditor(
    chapter: string | null,
    line: number,
    focus = true,
  ): Promise<void> {
    if (!chapter) {
      const path = editorFilePath;
      if (path) {
        whenEditorReady(() => {
          if (editorRef?.hasFile(path)) editorRef.revealLine(line, focus);
        });
      }
      return;
    }
    if (!isSafeChapterId(chapter)) return;
    const dir = lifecycle.currentDir;
    if (!dir) return;
    const path = chapterPath(dir, chapter);
    if (path !== editorFilePath) {
      if (!(await selectEditorFile(path))) return;
    }
    whenEditorReady(() => {
      if (editorRef?.hasFile(path)) editorRef.revealLine(line, focus);
    });
  }

  /**
   * User-initiated file switch (Focus Chapter select, Files tab): select the
   * file, then emit one top-of-viewport ("scroll") anchor so the preview follows. Loading a
   * file emits no anchor of its own, and the editor opens every file at line 1
   * (no per-file position is restored). Deliberately NOT inside
   * `selectEditorFile`: go-to-source and other programmatic callers reveal a
   * specific line afterwards and must not top-scroll first.
   */
  async function openChapter(path: string): Promise<void> {
    if (!(await selectEditorFile(path))) return;
    whenEditorReady(() => {
      if (editorRef?.hasFile(path)) editorSync.onEditorAnchorLine(1, "scroll", editorChapter);
    });
  }

  /**
   * Make `path` the file the author is working in.
   *
   * The session keeps the outgoing file active while the target reads and
   * performs one atomic handoff after any required flush succeeds.
   */
  async function selectEditorFile(
    path: string,
  ): Promise<boolean> {
    return editorFiles.select(path);
  }

  /**
   * FileTree row actions: the tree performs the actual
   * create/rename/delete host calls itself; these three hooks are the ONLY
   * point where the open-file buffer needs to react. The buffer's own
   * external-edit reconciliation is driven by the folder watcher, which is a
   * single NON-RECURSIVE `fs.watch` on the project ROOT — it can't observe a
   * rename/delete of a file in a nested folder, so this app's own tree
   * actions must tell the buffer directly rather than rely on that watcher.
   */

  /**
   * Called BEFORE the rename API call fires, when `path` (the item being
   * renamed) IS the open file OR is an ancestor DIRECTORY of it — `path` can
   * name a folder, and renaming a folder moves everything nested under it,
   * including a dirty open file several levels down. Symmetric with
   * `onTreeFileRenamed`/`onTreeFileDeleted` below, which already use
   * `isPathAtOrUnder` for exactly this reason; an exact-match-only check here
   * would skip the flush for a folder rename and let the edit be carried
   * away, unsaved, under its still-old path.
   *
   * Must run BEFORE the rename, not after: the rename call only moves
   * whatever is on disk right now, so a flush AFTER renaming would stat the
   * buffer's still-old `filePath`, find it missing, and (per
   * EditorBuffer.externalChangeBeforeSave's own safety check) refuse to
   * write at all — raising a spurious "this file was deleted" conflict
   * banner off the author's OWN rename, with the edit stranded in the dirty
   * buffer under neither name. Flushing is a no-op when nothing is dirty,
   * so it's safe to await unconditionally.
   */
  async function onTreeBeforeRename(path: string): Promise<boolean> {
    if (buffer?.filePath && isPathAtOrUnder(buffer.filePath, path)) {
      return flushEditorBuffer(buffer);
    }
    return true;
  }

  async function onTreeBeforeDelete(path: string): Promise<boolean> {
    if (buffer?.filePath && isPathAtOrUnder(buffer.filePath, path)) {
      return flushEditorBuffer(buffer);
    }
    return true;
  }

  /**
   * Repoint the open buffer when its file (or an ancestor directory) moved.
   */
  function onTreeFileRenamed(oldPath: string, newPath: string): void {
    if (editorFilePath && isPathAtOrUnder(editorFilePath, oldPath)) {
      void selectEditorFile(newPath + editorFilePath.slice(oldPath.length));
    }
  }

  /**
   * Called after a successful delete. Drop the deleted file rather than leaving
   * a buffer pointing at a path that doesn't exist (a stray edit afterward
   * would otherwise silently recreate the deleted file). FileTree can
   * delete directories recursively, so this must catch every open file at or
   * under the deleted path, not just an exact match.
   */
  function onTreeFileDeleted(path: string): void {
    if (editorFilePath && isPathAtOrUnder(editorFilePath, path)) {
      resetEditorBuffer();
    }
  }

  function onEditorChange(value: string) {
    ensureBuffer().edit(value);
  }

  async function defaultEditorFile(dir: string, markdownOnly = false): Promise<string | null> {
    const files = (await api.fs.listDir(dir)).filter((entry) => !entry.isDir);
    const markdown = files
      .filter((entry) => /\.md$/i.test(entry.name))
      .sort((a, b) => a.name.localeCompare(b.name))[0];
    return markdown?.path ??
      (markdownOnly ? null : files.find((entry) => /\.(md|css)$/i.test(entry.name))?.path ?? null);
  }

  // When the editor opens with nothing loaded, choose one real file.
  //
  // Loading the lazy editor chunk belongs here, not at each call site: every
  // caller wants a USABLE editor, and the buffer alone is not one. The
  // project-open path (ProjectLifecycleController -> deps.ensureEditorFile)
  // called only this function, so a book opened while the workspace was
  // already in Edit mode filled the buffer behind a pane still showing
  // "Loading editor…" — nothing on that path ever imported the component.
  // `loadEditorModule()` self-guards on `editorVisible`, so this stays a no-op
  // while the book is being previewed in viewer mode.
  async function ensureEditorFile() {
    if (!lifecycle.currentDir) return;
    loadEditorModule();
    // Fire-and-forget continuation: capture the dir and bail if a different
    // project took over during the listing, or this would load the OLD
    // project's chapters (and auto-save edits into the wrong book on disk).
    const dir = lifecycle.currentDir;
    try {
      await editorFiles.ensureDefault(async () => {
        const path = await defaultEditorFile(dir);
        return dir === lifecycle.currentDir ? path : null;
      });
    } catch {
      /* non-fatal: the user can still pick a file from the tree */
    }
  }

  function reloadExternal() {
    // acceptExternal() fires the buffer's onContentReplaced callback above,
    // which pushes the reloaded content into the editor — no separate
    // updateContent call needed here.
    buffer?.acceptExternal();
  }

  function keepMineExternal() {
    buffer?.keepMine();
  }

  /**
   * Load crash-recovered bytes into the one-file buffer.
   */
  async function restoreRecoveredFile(filePath: string, content: string): Promise<boolean> {
    return editorFiles.restore(filePath, content);
  }

  // ── Persist left panel state on change ────────────────────────────────────
  function persistLeftPanelPrefs() {
    if (!leftPanelPrefsLoaded) return;
    trackPersistence(
      api.app.setDesktopPrefs({ leftPanel: { open: leftPanelOpen, activeTab: leftPanelTab, width: leftPanelWidth } } as Record<string, unknown>),
    );
  }

  function toggleLeftPanel() {
    leftPanelOpen = !leftPanelOpen;
    persistLeftPanelPrefs();
  }

  /**
   * Open the editor pane: mark it open, lazy-load the editor module, ensure a
   * file is loaded, and move focus into it. `focus` and `ensureFile`
   * cover the sites that intentionally differ (the file-tree selection path
   * already has a file; go-to-source places its own caret).
   */
  function openEditorPane(opts: { focus?: boolean; ensureFile?: boolean } = {}) {
    if (readerMode) return;
    const { focus = true, ensureFile = true } = opts;
    if (mode === "viewer") setMode("editor");
    loadEditorModule();
    if (ensureFile) void ensureEditorFile();
    if (focus) focusEditorWhenReady();
  }

  /**
   * The preview context menu's one editor-opening action. It opens the Markdown
   * editor, loads the owning file, then places the caret on the source line.
   */
  function goToSource(chapter: string, line: number): void {
    openEditorPane({ focus: false, ensureFile: false });
    if (isNarrow && paneMode !== "edit") setPaneMode("edit");
    void revealInEditor(chapter, line);
  }

  function toggleEditor() {
    if (!lifecycle.currentDir || lifecycle.sourceMode !== "folder") return;
    // Closing the editor always lands on the viewer — there is no stored
    // "what was showing before" to consult, and nothing else it could mean.
    if (editorVisible) {
      setMode("viewer");
      return;
    }
    // On open, move keyboard focus into the editor so Ctrl+E acts as a
    // focus-switch into the editing surface (#38). Closing returns focus to
    // the document (preview iframe / window) implicitly.
    openEditorPane();
  }

  // ── Problems panel (#28) ───────────────────────────────────────────────────
  // The list sits at the bottom of the editor pane; its badge is on the editor
  // toolbar. Opening moves focus into the list, which hands it back to the badge.
  let problemsPanelRef = $state<{ focusList: () => void } | null>(null);
  let problemsToggleEl = $state<HTMLButtonElement | null>(null);
  function toggleProblems(trigger: HTMLButtonElement): void {
    problemsToggleEl = trigger;
    problemsOpen = !problemsOpen;
    if (problemsOpen) void tick().then(() => problemsPanelRef?.focusList());
  }
  /** Open the Problems list from outside the toolbar (a toast's Review
   *  button). The list lives in the editor pane, so show that first — the
   *  same pane handling `openProblem` does. */
  function openProblemsList(): void {
    if (isNarrow) {
      setPaneMode("edit");
    } else if (!editorVisible) {
      setMode("editor");
    }
    problemsOpen = true;
    void tick().then(() => problemsPanelRef?.focusList());
  }
  // Lint findings for the open project, refreshed after every live-preview
  // rebuild (the renderingComplete event — which fires for the initial render
  // AND every watcher-triggered re-render). The toggle button lives in the
  // toolbar with an errors+warnings count badge.
  let problemsOpen = $state(false);
  let problems = $state<ProblemEntry[]>([]);
  /** Passages with two takes waiting for a decision (the status bar's "to decide"). */
  const decideCount = $derived(problems.filter((p) => p.source === "source.sync.merge-markers" && p.severity === "error").length);
  /** Findings from the last export (see the `buildPdf` wrapper above). */
  let buildProblemEntries = $state<ProblemEntry[]>([]);
  let problemsLoading = $state(false);
  // Distinct from "problems === [] because the project is clean" — set
  // when the lint API call itself failed, so the panel can render a neutral
  // "we couldn't check" row instead of a false green all-clear.
  let problemsError = $state<string | null>(null);
  let previewErrorDisplay = $derived(
    lifecycle.previewError ? friendlyPreviewError(lifecycle.previewError) : null,
  );
  let displayedProblems = $derived<ProblemEntry[]>(
    previewErrorDisplay
      ? [
          {
            severity: "error",
            message: `${previewErrorDisplay.title} ${previewErrorDisplay.message}`,
            source: "desktop.preview",
          },
          ...mergeProblems(problems, buildProblemEntries),
        ]
      : mergeProblems(problems, buildProblemEntries),
  );
  let problemBadge = $derived(problemCounts(displayedProblems).badge);

  function showPreviewFiles(): void {
    leftPanelOpen = true;
    leftPanelTab = "files";
  }

  /** The page / chapter / section variant words for `@page ` etc., refreshed with the components. */
  let projectVariants = $state<LocationVariant[]>([]);

  /** The project's plugin components for `@` autocomplete and the snippet
   *  picker — refreshed alongside problems, after every render, so enabling
   *  or editing an extension shows up without another event. */
  let projectComponents = $state<MarkerComponent[]>([]);

  /** The classes the project's extensions document and its stylesheets use, for `.class`
   *  autocomplete and the Block properties modifiers; refreshed with the components. */
  let projectClasses = $state<ClassCatalogEntry[]>([]);

  function refreshComponents(dir: string) {
    api.snip.classes(dir)
      .then((list) => {
        if (lifecycle.currentDir === dir) projectClasses = list;
      })
      .catch(() => {
        // Class autocomplete just keeps core's vocabulary.
        if (lifecycle.currentDir === dir) projectClasses = [];
      });
    api.snip.variants(dir)
      .then((list) => {
        if (lifecycle.currentDir === dir) projectVariants = list;
      })
      .catch(() => {
        if (lifecycle.currentDir === dir) projectVariants = [];
      });
    api.snip.components(dir)
      .then((list) => {
        if (lifecycle.currentDir === dir) projectComponents = list;
      })
      .catch(() => {
        // Autocomplete just loses the components; Problems reports load errors.
        if (lifecycle.currentDir === dir) projectComponents = [];
      });
  }

  function refreshProblems() {
    if (!lifecycle.currentDir || lifecycle.sourceMode !== "folder") return;
    const dir = lifecycle.currentDir;
    refreshComponents(dir);
    problemsLoading = true;
    api.lint.project(dir)
      .then((entries) => {
        // The project may have changed while the lint was in flight.
        if (lifecycle.currentDir === dir) {
          problems = entries;
          problemsError = null;
        }
      })
      .catch(() => {
        // Lint failing must never break the preview, but it must also never
        // present as a false "no problems found" all-clear — surface a
        // distinct error state instead of silently clearing to [].
        if (lifecycle.currentDir === dir) {
          problems = [];
          problemsError = "We couldn't check your book this time.";
        }
      })
      .finally(() => {
        // Without this guard, a stale in-flight lint from a project the
        // author has since navigated away from can clear the NEW project's
        // loading indicator out from under it.
        if (lifecycle.currentDir === dir) problemsLoading = false;
      });
  }

  // Problems are cleared in stopPreview() and openUrl() — no reactive effect needed.

  /**
   * Open the problem's file in the editor at the offending line. Reuses the
   * existing file-selection + reveal path — no new navigation machinery.
   */
  function openProblem(p: ProblemEntry) {
    if (!p.filePath || !lifecycle.currentDir) return;
    if (p.source.startsWith("asset.")) {
      void api.shell.showInFolder(p.filePath).catch(() => toast?.error("Couldn't show this file in its folder."));
      return;
    }
    // A Two takes entry opens its file under the two-takes panel,
    // which is that file's own list of these problems: closing the Problems
    // list keeps the editor from being squeezed between the two.
    if (p.source === "source.sync.merge-markers") problemsOpen = false;
    // Make sure the editor pane is visible first (narrow = Edit mode pane;
    // wide = the editor split).
    if (isNarrow) {
      setPaneMode("edit");
    } else if (!editorVisible) {
      setMode("editor");
    }
    void selectEditorFile(p.filePath).then((selected) => {
      if (selected && p.line) {
        const path = p.filePath!;
        whenEditorReady(() => {
          if (editorRef?.hasFile(path)) editorRef.revealLine(p.line!, true, p.column);
        });
      }
    });
    focusEditorWhenReady();
  }

  // Canvas styles are injected by the renderingComplete handler (which already
  // calls client.injectStyles).

  onMount(() => {
    api.doctor()
      .then((data) => {
        diagnosticsTools = data.tools ?? [];
        appVersion = data.desktopVersion ?? null;
      })
      .catch(() => {});
  });

  // lifecycle.saveWarning is cleared in startFolderPreview (lifecycle.saveWarning = null at top) and
  // in the renderingComplete handler. No reactive effect needed.

  onMount(() => {
    const off = getPlatform().onUrlPreviewBlocked((event: UrlPreviewBlockedEvent) => {
      if (lifecycle.sourceMode !== "url") return;
      if (!lifecycle.previewUrl) return;
      lifecycle.previewUrl = null;
      lifecycle.urlPreviewError = event.reason;
    });
    return () => off?.();
  });

  // ── Startup: reopen the last project behind the start screen ─────────────────
  // The landing/prefs/last-project continuation lives on `startup`
  // (StartupController) — the pure predicates it calls (decideStartupScreen)
  // stay in startup-landing.ts. Host coupling injected (§8):
  // forward-references to page-local state/functions declared elsewhere
  // (lifecycle, landing* state, leftPanel* state, startFolderPreview) are safe
  // closures, the same pattern every other controller uses.
  const startup = new StartupController({
    isWorkspaceEngaged: () =>
      !!(lifecycle.previewUrl || lifecycle.currentDir || lifecycle.currentUrl || lifecycle.busy || lifecycle.openError || lifecycle.urlPreviewError),
    isSomethingOpen: () =>
      !!(lifecycle.previewUrl || lifecycle.currentDir || lifecycle.currentUrl || lifecycle.busy),
    getDesktopPrefs: () => api.app.getDesktopPrefs(),
    showLastFlushFailure: (marker) => {
      if (!toast) return false;
      toast.warning(formatLastFlushFailureNotice(marker), 0);
      return true;
    },
    acknowledgeFlushFailure: (failedAt) => api.app.acknowledgeFlushFailure(failedAt),
    isLeftPanelPrefsLoaded: () => leftPanelPrefsLoaded,
    applyLeftPanelPrefs: (panelPrefs) => {
      leftPanelPrefsLoaded = true;
      // Validate against the live tab set: this comes from a JSON file on
      // disk, so an unknown id must not become the active tab.
      const validTabs: PanelTab[] = ["projects", "toc", "files", "media"];
      if (panelPrefs?.activeTab && (validTabs as string[]).includes(panelPrefs.activeTab)) {
        leftPanelTab = panelPrefs.activeTab as PanelTab;
      }
      // Same clamp the panel itself applies (#lib/left-panel-width): a width
      // persisted under the older 200px floor is raised to the readable 300,
      // and a window too narrow for that gets the relaxed bounds instead. One
      // shared function, or the two clamps fight each other on restore.
      if (typeof panelPrefs?.width === "number") {
        leftPanelWidth = clampPanelWidth(panelPrefs.width, viewportWidth());
      }
      // No saved choice (first run): show the panel — unless the window is
      // narrow, where it is an overlay that would cover the page.
      leftPanelOpen = panelPrefs?.open ?? !isNarrow;
    },
    setLandingShowPref: (show) => {
      landingShowPref = show;
    },
    setLandingReady: (ready) => {
      landingReady = ready;
    },
    setLandingHold: (hold) => {
      landingHold = hold;
    },
    setLandingContinueDir: (dir) => {
      landingContinueDir = dir;
    },
    setBusy: (busy, label) => {
      lifecycle.busy = busy;
      lifecycle.busyLabel = label;
    },
    startFolderPreview: (dir, label) => startFolderPreview(dir, label),
  });

  let markdownFileLaunchGeneration = 0;

  /** Route an OS-opened chapter through the same project and editor flows as UI clicks. */
  function handleMarkdownFileLaunch(
    event: MarkdownFileLaunchEvent,
    generation: number,
  ): void {
    if (event.type === "ready") return;
    if (generation !== markdownFileLaunchGeneration) return;
    // File launches replace the normal startup decision, so make the landing
    // available as a fallback if resolution/opening fails.
    landingReady = true;

    if (event.type === "error") {
      toast?.error(event.message);
      return;
    }

    void (async () => {
      const opened = await openProjectPath(
        event.projectDir,
        `Opening ${basenameOf(event.filePath)}…`,
      );
      if (
        !opened ||
        generation !== markdownFileLaunchGeneration ||
        lifecycle.currentDir !== event.projectDir ||
        lifecycle.openError
      ) {
        return;
      }

      if (!(await selectEditorFile(event.filePath))) return;
      if (generation !== markdownFileLaunchGeneration) return;
      if (isNarrow && paneMode !== "edit") setPaneMode("edit");
      else openEditorPane({ ensureFile: false });
    })();
  }

  onMount(() => {
    // Main replays every path queued before hydration, then emits `ready`.
    // Only fall back to last-project startup when that replay was empty, so a
    // double-clicked chapter always wins over the previous-session project.
    let initialFileLaunchSeen = false;
    let initialFileLaunchSetup: Promise<void> | null = null;
    let initialReplayComplete = false;
    const off = getPlatform().onOpenMarkdownFile((event) => {
      if (event.type === "ready") {
        initialReplayComplete = true;
        // Settings first: whether the editor opens with the book depends on
        // the saved reader/author choice, not the in-memory default.
        if (!initialFileLaunchSeen) void _loadSettings().then(() => startup.run());
        return;
      }
      initialFileLaunchSeen = true;
      const generation = ++markdownFileLaunchGeneration;
      if (initialReplayComplete) {
        handleMarkdownFileLaunch(event, generation);
        return;
      }
      initialFileLaunchSetup ??= startup.run(false);
      void initialFileLaunchSetup.then(() => handleMarkdownFileLaunch(event, generation));
    });
    return () => off?.();
  });

  // ----------------------------------------------------------------
  // Commit engine — the single write path for context-menu mutations
  // (ADR 0009 decision 3). Pure logic + injected
  // seams; never writes a file itself (buffer.edit/flush + applyRangeEdit do
  // that, exactly like every other write path in the app).
  // ----------------------------------------------------------------
  const commitEngine = new CommitEngine({
    currentDir: () => lifecycle.currentDir,
    rendering: () => lifecycle.rendering,
    buffer: () => buffer,
    // reveal:false — a committed menu action must not also scroll the author's
    // editor to the top of the chapter it happened to touch.
    selectEditorFile: (path) => selectEditorFile(path),
    editorHasFile: (path) => editorRef?.hasFile(path) ?? false,
    applyRangeEdit: (path, from, to, insert) =>
      editorRef?.applyRangeEditIn(path, from, to, insert),
  });

  let textPrompt = $state<{
    title: string;
    label: string;
    initialValue: string;
    options?: readonly { value: string; label: string }[];
    confirmLabel?: string;
    resolve: (value: string | null) => void;
  } | null>(null);

  async function promptText(opts: {
    title: string;
    label: string;
    initialValue: string;
    options?: readonly { value: string; label: string }[];
    confirmLabel?: string;
  }): Promise<string | null> {
    return new Promise((resolve) => {
      textPrompt = { ...opts, resolve };
    });
  }

  function finishTextPrompt(value: string | null): void {
    const pending = textPrompt;
    textPrompt = null;
    pending?.resolve(value);
  }

  let imagePropertiesPrompt = $state<{
    initialValue: ImagePropertiesValue;
    resolve: (value: ImagePropertiesValue | null) => void;
  } | null>(null);

  async function promptImageProperties(
    initialValue: ImagePropertiesValue,
  ): Promise<ImagePropertiesValue | null> {
    return new Promise((resolve) => {
      imagePropertiesPrompt = { initialValue, resolve };
    });
  }

  function finishImageProperties(value: ImagePropertiesValue | null): void {
    const pending = imagePropertiesPrompt;
    imagePropertiesPrompt = null;
    pending?.resolve(value);
  }

  let blockPropertiesPrompt = $state<{
    model: BlockPropertiesModel;
    initialValue: BlockPropertiesValue;
    resolve: (value: BlockPropertiesValue | null) => void;
  } | null>(null);

  function promptBlockProperties(
    model: BlockPropertiesModel,
    initialValue: BlockPropertiesValue,
  ): Promise<BlockPropertiesValue | null> {
    return new Promise((resolve) => {
      blockPropertiesPrompt = { model, initialValue, resolve };
    });
  }

  function finishBlockProperties(value: BlockPropertiesValue | null): void {
    const pending = blockPropertiesPrompt;
    blockPropertiesPrompt = null;
    pending?.resolve(value);
  }

  function isSelfClosingMarker(name: string): boolean {
    return projectComponents.some((c) => c.name === name && c.selfClosing === true);
  }

  /**
   * Block properties for the marker line under the source editor's caret
   * (Alt+Enter). The preview's right-click menu reaches the same dialog and the
   * same planner (`editBlockProperties`); the difference is only where the
   * patch lands — here straight into the editor's undo history.
   */
  async function openBlockPropertiesAtCaret(): Promise<void> {
    const at = editorRef?.getCaretContext();
    if (!at) return;
    const outcome = await editBlockProperties({
      source: at.source,
      line: at.line,
      catalog: projectClasses,
      isSelfClosingMarker,
      prompt: promptBlockProperties,
    });
    if (outcome.kind === "unreadable") {
      toast?.info?.("Put the cursor on a marker line such as @section or @skill, then press Alt+Enter.");
    } else if (outcome.kind === "error") {
      toast?.error(outcome.message);
    } else if (outcome.kind === "patch" && !editorRef?.applyLinePatch(outcome.patch)) {
      toast?.error("The file changed while the dialog was open. Try again.");
    }
    editorRef?.focus();
  }

  async function copyToClipboard(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      toast?.error?.("Couldn't copy to the clipboard.");
    }
  }

  function openMediaPanel(): void {
    leftPanelOpen = true;
    leftPanelTab = "media";
  }

  // ----------------------------------------------------------------
  // Preview right-click / Shift+F10 context menu. Subscribes to the preview
  // client via its OWN client.on() listener — separate from previewEvents' switch below (PR 0 already owns
  // the elementActivated case there).
  // ----------------------------------------------------------------
  const contextMenu = new ContextMenuController({
    client: () => client,
    enabled: () => settings.current.preview.contextMenu,
    rendering: () => lifecycle.rendering,
    currentDir: () => lifecycle.currentDir,
    openContent: (path) => (buffer?.filePath === path ? buffer.content : null),
    readFile: (path) => getPlatform().readFile(path),
    commitEngine,
    getIframeOrigin: () => {
      const rect = previewFrameRef?.getIframe()?.getBoundingClientRect();
      return rect ? { left: rect.left, top: rect.top } : null;
    },
    getWorkspaceRect: () => {
      if (!workspaceEl) return null;
      const rect = workspaceEl.getBoundingClientRect();
      return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    },
    promptText,
    promptImageProperties,
    promptBlockProperties,
    classCatalog: () => projectClasses,
    isSelfClosingMarker,
    goToSource,
    openMediaPanel,
    copyToClipboard,
    toastSuccess: (message) => toast?.success(message),
    toastError: (message) => toast?.error(message),
  });

  // ----------------------------------------------------------------
  // Preview-frame event router. Owns the post-render settle sequence (view-mode
  // auto-selection, the fit-width-vs-numeric-zoom reveal race, page restore,
  // outline rebuild, re-lint) + sourceLineChanged outline tracking. Host
  // coupling is injected so the ordering that
  // prevents the visible page JUMP is unit-tested in isolation. Composes
  // pageNav + zoomView rather than duplicating their logic.
  const previewEvents = new PreviewEventController({
    client: () => client,
    pageNav,
    zoomView,
    editorSync: {
      invalidatePending: () => editorSync.invalidatePending(),
      updateActiveOutline: (line) => updateActiveOutline(line),
      revealEditorLine: (chapter, line) => syncOpenEditorTo(chapter, line, false),
    },
    zoom: () => zoom,
    viewMode: () => viewMode,
    bgColor: () => bgColor,
    marginOverlayState: () => marginOverlay && overlayLayers,
    marginOverlayStyle: () => overlayStyle,
    setOverlaySummary: (summary) => (overlaySummary = summary),
    setRendering: (v) => (lifecycle.rendering = v),
    getRendering: () => lifecycle.rendering,
    setRenderProgressPage: (v) => (lifecycle.renderProgressPage = v),
    getRenderProgressPage: () => lifecycle.renderProgressPage,
    setRenderCompleteOverlay: (v) => (lifecycle.renderCompleteOverlay = v),
    setPreviewUpdating: (v) => (previewUpdating = v),
    resetOutline: () => {
      outline = [];
      activeOutlineIndex = 0;
    },
    consumePendingRestore: () => {
      const restore = { page: pendingRestorePage };
      pendingRestorePage = null;
      return restore;
    },
    refreshOutline: () => refreshOutline(),
    refreshProblems: () => refreshProblems(),
    revealSettledPages: () => revealSettledPages(),
    toastSuccess: (message) => toast?.success(message),
    scheduleMicrotask: (fn) => queueMicrotask(fn),
  });

  // Subscribe to PreviewClient events when a client is created by PreviewFrame.
  // Hooked via onClientReady callback on the PreviewFrame component (imperative,
  // not $effect). Cleanup is handled when the client is replaced (PreviewFrame
  // remounts on lifecycle.previewUrl change via {#key lifecycle.previewUrl}).
  //
  // This is also where the client's postMessage security is wired up.
  // PreviewFrame calls attach() itself on the very next line of its own mount,
  // so `setExpectedOrigin`/`lockDown` must
  // happen HERE, synchronously, ahead of that — PreviewFrame cannot read the
  // pinned origin from the cross-origin iframe's own window.location (that
  // throws), and in URL-preview mode the SAME component loads an arbitrary
  // third-party page, which must never get the command/event bridge wired up
  // at all (a locked client's later attach() call is a permanent no-op).
  /**
   * Esc pressed inside the preview. The preview is a cross-origin iframe, so
   * its keystrokes never reach this window; preview-bridge.js forwards an Esc
   * nothing in the book consumed.
   * Same rule as the window's Esc: leave Focus only if nothing else owns it.
   */
  function onPreviewEscape(e: PreviewEvent): void {
    if (e.name !== "escapePressed" || !inFocus) return;
    if (escapeExitsFocus({ key: "Escape", defaultPrevented: false }, document, findBarOpen)) {
      setFocus(false);
    }
  }

  function onClientReady(c: PreviewClient) {
    previewUpdating = false;
    if (lifecycle.sourceMode === "url") {
      c.lockDown();
      return;
    }
    c.setExpectedOrigin(lifecycle.previewUrl);
    previewEvents.subscribe(c);
    contextMenu.subscribe(c);
    c.on(onPreviewEscape);
  }

  // ----------------------------------------------------------------
  // Auto-update: status peek on mount + event subscription
  // ----------------------------------------------------------------

  // Surface the restart banner if an update was already downloaded (this
  // session's background check, or a prior session that never restarted),
  // then subscribe to future events. Owned by the UpdateController.
  onMount(() => updateController.init());

  // ----------------------------------------------------------------
  // Keyboard shortcuts: global (available without a loaded document) +
  // preview navigation (active whenever a preview is open). ONE keydown
  // registration: `onGlobalKey`/`onPreviewNavKey` keep independently-scoped
  // bodies (each function's own internal `return`s only skip that function's
  // remaining checks); `onKeydown` calls both, in order, from one
  // `addEventListener`.
  // ----------------------------------------------------------------
  onMount(() => {
    function onGlobalKey(e: KeyboardEvent) {
      const command = resolveGlobalShortcut({
        ctrlOrMeta: e.ctrlKey || e.metaKey,
        shift: e.shiftKey,
        key: e.key,
      });
      // Cmd/Ctrl+, opens the Settings panel (toggles closed if already open).
      if (command === "settings") {
        e.preventDefault();
        toggleSettings();
        return;
      }
      // The start screen and Settings own the rest of the keyboard while they
      // are up (their own Esc handling); workspace shortcuts must not act on
      // the inert UI behind them.
      if (landingVisible || settingsOpen || accountsOpen) return;
      // Esc leaves Focus, but ONLY when nothing else wants the key: an open
      // dialog/menu/popover, the find bar, or a handler that already consumed
      // it (editor, context menu) keeps Esc. An Esc pressed inside the preview
      // never reaches this window — see onPreviewEscape.
      if (inFocus && escapeExitsFocus(e, document, findBarOpen)) {
        e.preventDefault();
        setFocus(false);
        return;
      }
      // Cmd/Ctrl+F finds in the VIEWER only (owner ruling 2026-08-15): the
      // FindBar drives the native window find over the preview. To edit a
      // found word, the writer uses the preview's "Go to source" — the
      // editor keeps no search surface of its own.
      if (command === "find") {
        if (viewerVisibleForFind) {
          e.preventDefault();
          if (findBarOpen) findBarRef?.focusInput();
          else findBarOpen = true;
        }
        return;
      }
      // Cmd/Ctrl+E toggles the in-app editor (#38) when a folder is open.
      if (command === "toggle-editor") {
        e.preventDefault();
        toggleEditor();
      }
      // Cmd/Ctrl+\ toggles the left panel
      if (command === "toggle-left-panel") {
        e.preventDefault();
        toggleLeftPanel();
      }
      // Cmd/Ctrl+Shift+S opens the snippet picker (#29) when a project is open.
      if (command === "snippet") {
        e.preventDefault();
        openSnippetPicker();
        return;
      }
      const saveCommand = commandForSaveShortcut({
        key: e.key,
        ctrlOrMeta: e.ctrlKey || e.metaKey,
        shift: e.shiftKey,
        editorFileOpen: !!editorFilePath,
      });
      if (saveCommand !== "none") {
        e.preventDefault();
        if (saveCommand === "save-source") void handleForceSave();
        else void exportController.savePdf();
      }
    }

    function onPreviewNavKey(e: KeyboardEvent) {
      // Only active when a preview URL is loaded.
      if (!lifecycle.previewUrl) return;
      if (e.defaultPrevented) return;
      // Never page/zoom the preview from behind the start screen, Settings or Accounts.
      if (landingVisible || settingsOpen || accountsOpen) return;
      // Don't intercept when focus is in a form control or the CodeMirror
      // editor (#38) — preview-nav keys (arrows, Home/End, +/-/=, f) must
      // never hijack editing. Shared guard: #lib/a11y isEditableTarget.
      if (isEditableTarget(e.target)) return;

      const command = resolvePreviewNavCommand({
        ctrlOrMeta: e.ctrlKey || e.metaKey,
        shift: e.shiftKey,
        key: e.key,
      });

      switch (command) {
        // Cmd/Ctrl+Shift+E explicitly exports PDF. Plain Cmd/Ctrl+S is handled by
        // the global shortcut above as "save source edits" when an editor file is
        // open, so it never surprises writers by opening PDF export.
        case "export-pdf":
          e.preventDefault();
          exportController.savePdf();
          return;
        case "next":
          e.preventDefault();
          pageNav.nextPage();
          break;
        case "prev":
          e.preventDefault();
          pageNav.prevPage();
          break;
        case "first":
          e.preventDefault();
          pageNav.firstPage();
          break;
        case "last":
          e.preventDefault();
          pageNav.lastPage();
          break;
        case "zoom-in":
          e.preventDefault();
          contextMenu.close();
          zoomView.stepZoom(0.25);
          break;
        case "zoom-out":
          e.preventDefault();
          contextMenu.close();
          zoomView.stepZoom(-0.25);
          break;
        case "fit-width":
          e.preventDefault();
          contextMenu.close();
          zoomView.applyZoom("fit-width");
          break;
        // No 'D' shortcut for debug — non-technical writers should not
        // accidentally trigger debug mode.
      }
    }

    function onKeydown(e: KeyboardEvent) {
      onGlobalKey(e);
      onPreviewNavKey(e);
    }

    function onHidden() {
      if (document.visibilityState === "hidden") void flushIfAutosaving();
    }

    function onWindowBlur() {
      void flushIfAutosaving();
    }

    window.addEventListener("keydown", onKeydown);
    window.addEventListener("blur", onWindowBlur);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("keydown", onKeydown);
      window.removeEventListener("blur", onWindowBlur);
      document.removeEventListener("visibilitychange", onHidden);
    };
  });

  // ----------------------------------------------------------------
  // Actions
  // ----------------------------------------------------------------

  /**
   * The ONE open-a-project-folder pipeline (epoch/superseded() concurrency
   * guard included) lives on ProjectLifecycleController; this is a thin
   * delegate for call sites that pass it as a bare reference.
   */
  function startFolderPreview(
    dir: string,
    label?: string,
    displayName: string | null = null,
  ): Promise<boolean> {
    return lifecycle.startFolderPreview(dir, label, displayName);
  }

  /**
   * Switch the active book within the open repo (BookSwitcher). A full
   * re-open at the sibling book's folder — the simplest correct mechanism:
   * classify() resolves the same repoRoot/books (it's the
   * same repo), so session identity is unchanged; only the content pipeline
   * (preview/editor/watch) retargets to the chosen book.
   */
  async function switchBook(path: string) {
    if (lifecycle.busy || path === lifecycle.currentDir) return;
    dismissLanding(false); // switching from a landing chip enters the workspace
    await lifecycle.startFolderPreview(path);
  }

  async function openFolder(): Promise<void> {
    await pickAndOpenFolder({ showBusyOverlay: true });
  }

  /** Load a URL preview. Reset/epoch-supersede logic lives on ProjectLifecycleController. */
  function openUrl(url: string) {
    void lifecycle.openUrl(url);
  }

  function openInBrowser() {
    if (!lifecycle.currentUrl) return;
    api.shell.openExternal(lifecycle.currentUrl).catch(() => {});
  }

  function getSaveReadinessWarning(): string | null {
    if (lifecycle.sourceMode !== "folder" || !lifecycle.currentDir) {
      return "Open a book before saving a PDF.";
    }
    // A preview that failed is not still loading: say what the build would.
    if (lifecycle.previewError) {
      return "The book has problems to fix before the PDF can be made. The preview shows what they are.";
    }
    if (lifecycle.rendering || !lifecycle.previewUrl) {
      return "Your document is still loading. Wait a moment and try again.";
    }
    const missingRequiredTool = diagnosticsTools?.find(
      (tool) =>
        !tool.found &&
        tool.usedBy.some(
          (use) => use.severity === "required" && /save pdf/i.test(use.feature)
        )
    );
    if (missingRequiredTool) {
      return `PDF export needs ${missingRequiredTool.name} on this computer before you can save.`;
    }
    return null;
  }

  function saveDesktopPrefs(patch: Partial<PersistedProjectState>) {
    if (!lifecycle.currentDir || lifecycle.sourceMode !== "folder" || lifecycle.rendering || pageNav.restoringSavedState) return;
    // Per-project state (#43): write to the folder-keyed bucket so this never
    // overwrites another project's saved page/view. The main process also
    // updates lastProjectDir, so reopening lands on this project.
    trackPersistence(api.app.setDesktopProjectState(lifecycle.currentDir, patch as Record<string, unknown>));
  }

  // ── Document outline + editor↔preview sync ────────────────────────────────
  function refreshOutline() {
    if (!client) return;
    client
      .getOutline()
      .then((entries) => {
        outline = entries ?? [];
        activeOutlineIndex = 0;
      })
      .catch(() => {
        outline = [];
      });
  }

  // Mark the deepest heading at/above the given source line as active (drives
  // the dropdown's current-chapter label + highlight).
  function updateActiveOutline(line: number) {
    if (outline.length === 0) return;
    activeOutlineIndex = activeOutlineIndexForLine(outline, line);
  }

  /**
   * Keep an ALREADY-OPEN editor in step with a preview navigation. Never opens
   * the pane — the explicit "Go to source" action owns opening the editor.
   *
   * Shared by the two preview→editor navigations: a TOC jump (`focus`, because
   * the author asked to go there) and a click on a block in the book (no
   * focus — the click may be the start of a text selection in the viewer, and
   * stealing focus mid-gesture would break selecting/copying from the book).
   */
  function syncOpenEditorTo(chapter: string | null, line: number | null, focus: boolean) {
    if (line == null || !editorPaneOpen) return;
    void revealInEditor(chapter, line, focus);
  }

  // Jump the preview (and, if open, the editor) to a heading.
  function jumpToOutline(entry: OutlineEntry) {
    if (!client) return;
    // Set active index optimistically so the clicked entry highlights immediately
    // (the async scrollTo may take a frame; without this there's a visible lag).
    const idx = outline.findIndex((o) => o.index === entry.index);
    if (idx >= 0) activeOutlineIndex = idx;
    const target: PreviewTarget =
      entry.id != null
        ? { id: entry.id }
        : entry.sourceLine != null
          ? { line: entry.sourceLine, chapter: entry.chapter }
          : { page: entry.page };
    syncOpenEditorTo(entry.chapter, entry.sourceLine, true);
    client
      .scrollTo(target, { block: "start" })
      .then((res) => {
        if (res?.page) pageNav.syncPageState({ currentPage: res.page, totalPages: pageNav.totalPages });
      })
      .catch(() => {});
  }

  /**
   * Dismiss the loading overlay once the post-render zoom has settled.
   * Waits one animation frame so the zoom reflow has painted before the
   * overlay fades out (out:fade) — a single reveal path, no timers.
   */
  function revealSettledPages() {
    requestAnimationFrame(() => {
      lifecycle.renderCompleteOverlay = false;
    });
  }

  function toggleDebug() {
    debug = !debug;
    client?.call("toggleDebugMode").catch(() => {});
  }

  // ── Responsive single-pane (narrow viewport) ───────────────────────────────
  // Below this width the editor + preview can't sit side by side, so the
  // workspace collapses to one pane and the Edit / View toggle picks which one
  // shows. Above it, the side-by-side split is used and paneMode is ignored.
  const NARROW_QUERY = `(max-width: ${NARROW_BREAKPOINT}px)`;
  // matchMedia subscription (a genuine lifecycle subscription — the idiomatic
  // use of $effect). On a resize INTO narrow while in edit mode, make sure a
  // file is loaded so the editor isn't empty (the tree is hidden when narrow).
  onMount(() => {
    const mq = window.matchMedia(NARROW_QUERY);
    isNarrow = mq.matches;
    const onChange = (e: MediaQueryListEvent) => {
      isNarrow = e.matches;
      // isNarrow clamps the derived view mode, so crossing the breakpoint can
      // change it. Push it, the same way setMode does.
      zoomView.applyViewMode(viewMode);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  });

  function previewPaneResize(node: HTMLElement) {
    if (typeof ResizeObserver === "undefined") return;
    let lastWidth = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const observer = new ResizeObserver((entries) => {
      const nextWidth = entries[0]?.contentRect.width ?? 0;
      if (!shouldRefitPreview(zoom, lastWidth, nextWidth)) {
        lastWidth = nextWidth;
        return;
      }
      lastWidth = nextWidth;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void zoomView.applyFitWidthZoom();
      }, 80);
    });
    observer.observe(node);
    return {
      destroy() {
        observer.disconnect();
        if (timer) clearTimeout(timer);
      },
    };
  }

  function setPaneMode(mode: "edit" | "view") {
    settings.set({ preview: { paneMode: mode } });
    // Switching to the edit pane should open the editor + focus it (folder only).
    if (mode === "edit" && lifecycle.currentDir && lifecycle.sourceMode === "folder") {
      // Only steal focus if the editor was previously closed.
      // Callers that need a default file request it explicitly; navigation
      // callers already have a target and must not race a background default.
      openEditorPane({ focus: !editorVisible, ensureFile: false });
    }
  }

  /**
   * The ONE writer of `mode`: persists it, pushes the derived page layout into
   * the viewer, and guarantees the editor module is loading whenever the
   * editor pane is about to be on screen (the pane renders "Loading editor…"
   * until it is).
   */
  function setMode(next: WorkspaceMode): void {
    if (next === mode) return;
    if (next === "editor" && readerMode) return;
    settings.set({ preview: { mode: next } });
    mode = next;
    zoomView.applyViewMode(viewMode);
    if (next !== "viewer") loadEditorModule();
  }

  /** Focus applies while a project workspace is open; it is never persisted. */
  let inFocus = $derived(focus && toolbarProjectOpen);

  /**
   * Edit+Focus file switcher: the book's markdown files in book order — the
   * manifest's `sourceFiles` when pinned, else every top-level .md in natural
   * order (the same list the Details section edits, via `buildSourceList`).
   */
  let focusFiles = $state<string[]>([]);
  async function loadFocusFiles(): Promise<void> {
    const dir = lifecycle.currentDir;
    if (!dir) return;
    try {
      const [{ md }, cfg] = await Promise.all([api.fs.listProjectFiles(dir), api.manifest.read(dir)]);
      if (dir !== lifecycle.currentDir) return;
      focusFiles = buildSourceList(md, cfg.sourceFiles ?? null)
        .filter((e) => e.included && !e.missing)
        .map((e) => e.path);
    } catch {
      focusFiles = [];
    }
  }

  /**
   * Turn Focus on/off. It only hides chrome (see `focus`), so neither the mode
   * nor the left-panel setting is touched and leaving restores exactly what
   * was visible. `returnFocus` puts keyboard focus back on the toolbar's Focus
   * button, which the minimal bar's Exit button replaced.
   */
  function setFocus(on: boolean, returnFocus = false): void {
    if (on === focus || (on && !toolbarProjectOpen)) return;
    contextMenu.close();
    focus = on;
    if (on) void loadFocusFiles();
    if (on && !focusHintShown) {
      focusHintShown = true;
      toast?.show?.("Focus: press Esc to exit", "info", 6000, undefined, "focus");
    }
    if (!on) toast?.dismissKey?.("focus");
    if (!on && returnFocus) {
      void tick().then(() => document.getElementById("focus-toggle-btn")?.focus());
    }
  }

  // Split-pane drag ratio/state lives on `zoomView` (ZoomViewController); these
  // thin handlers own only the DOM pointer-capture side effects.
  function startSplitDrag(e: PointerEvent) {
    if (!zoomView.beginSplitDrag(e.clientX)) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    e.preventDefault();
  }

  function moveSplitDrag(e: PointerEvent) {
    zoomView.moveSplitDrag(e.clientX);
  }

  function stopSplitDrag(e: PointerEvent) {
    if (!zoomView.endSplitDrag(e.clientX)) return;
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
  }

  // Double-click the splitter → reset to the breakpoint default (#103).
  function resetSplit() {
    zoomView.resetSplitRatio();
  }

  // Keyboard resize (#103, WCAG 2.2 SC 2.5.7): Arrow keys nudge the focused
  // splitter by ~2% — the non-drag alternative to dragging.
  function onSplitKeydown(e: KeyboardEvent) {
    let direction = 0;
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") direction = -1;
    else if (e.key === "ArrowRight" || e.key === "ArrowDown") direction = 1;
    else return;
    e.preventDefault();
    zoomView.nudgeSplit(direction);
  }

  // ── Mobile tab bar (#34): Markdown / Preview ───────────────────────────────
  // The single-column (narrow) layout switches the one visible pane between the
  // editor and the preview. `editorPaneOpen` is the visible source of truth;
  // the persisted paneMode is only consulted after the editor was explicitly
  // opened. Project styling lives in the Book setup view, not a tab.
  //
  // Single source of truth: whether the shared editor is on a CSS file is
  // derived SOLELY from the open file's extension (`openFileIsCss`) — no
  // parallel state that could get stuck on "css" when no CSS file is open.
  let openFileIsCss = $derived(
    !!editorFilePath && /\.css$/i.test(editorFilePath),
  );
  // Active mobile tab follows the pane that is actually visible.
  let mobileTab = $derived<MobileTab>(editorPaneOpen ? "markdown" : "preview");

  /**
   * Switch the visible mobile pane. Preview → view mode; Markdown → edit mode
   * with the first markdown file loaded.
   */
  async function selectMobileTab(tab: MobileTab): Promise<void> {
    if (tab === "markdown") {
      if (openFileIsCss && lifecycle.currentDir) {
        const path = await defaultEditorFile(lifecycle.currentDir, true);
        if (path) await selectEditorFile(path);
      } else {
        void ensureEditorFile();
      }
      setPaneMode(paneModeForTab(tab));
      focusEditorWhenReady();
      return;
    }
    setPaneMode(paneModeForTab(tab));
  }

  /** The minimal bar's Edit/Read switch: a mode on wide layouts, a tab on narrow. */
  function selectFocusView(view: "edit" | "read"): void {
    if (isNarrow) void selectMobileTab(view === "edit" ? "markdown" : "preview");
    else setMode(view === "edit" ? "editor" : "viewer");
  }
  let focusView = $derived<"edit" | "read">(
    (isNarrow ? mobileTab === "markdown" : mode !== "viewer") ? "edit" : "read",
  );

  // ── Virtual-keyboard handling (#34) ────────────────────────────────────────
  // When the on-screen keyboard opens on a touch device, the visual viewport
  // shrinks while the layout viewport stays put — pushing the editor toolbar
  // (anchored at the top of the editor pane) fine, but leaving the content area
  // partly hidden behind the keyboard. We expose the occluded height as a CSS
  // custom property (--kbd-offset) the narrow editor pane uses to shrink its
  // height so the toolbar + content stay above the keyboard. Pure computation
  // lives in keyboardOffset(); this is the DOM glue. onMount (NOT $effect) per
  // the runes rule: a real lifecycle subscription with an explicit teardown.
  let keyboardInset = $state(0);
  onMount(() => {
    const vv = window.visualViewport;
    if (!vv) return; // No visualViewport support: nothing to adjust.
    const update = () => {
      keyboardInset = keyboardOffset(window.innerHeight, vv.height, vv.offsetTop);
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  });

  /**
   * Hide the render-progress overlay, and ONLY hide it. This backs the
   * pane overlay used for an initial/retry render; save-triggered hot reloads
   * are double-buffered and remain ambient. Routing this through stopPreview()
   * would silently close the whole project. The render itself
   * is NOT aborted: the iframe stays mounted and visible to avoid Chromium's
   * cross-origin throttle. lifecycle.currentDir/editor/buffer stay untouched.
   *
   * Real cancel-and-close is offered only on the INITIAL open, before a
   * project session/preview exists yet — see handleCancelOpen below, wired
   * to the variant="app" overlay.
   */
  function handleCancelRender() {
    lifecycle.rendering = false;
    lifecycle.renderCompleteOverlay = false;
  }

  /**
   * Real cancel-and-close, for the initial open ONLY. Backs the
   * variant="app" overlay, which by construction only shows before any
   * folder workspace exists (`!lifecycle.currentDir`) — there is no live workspace to interrupt
   * yet, so a full teardown is safe here in a way it is not once the preview
   * pane is up (see handleCancelRender above). Bumping the epoch supersedes
   * whatever `startFolderPreview` call is in flight, the same mechanism
   * `openUrl` uses to abort an in-flight open — its own guarded state writes
   * become no-ops once superseded.
   */
  function handleCancelOpen() {
    lifecycle.cancelOpen();
  }

  // ── Save now / Save a version ─────────────────────────────────────────────
  /**
   * Immediately flush the editor buffer to disk, bypassing the debounce.
   * Mirrors the same flush path used on project-switch and window-close.
   */
  async function handleForceSave() {
    if (!buffer || forceSaving) return;
    forceSaving = true;
    try {
      await buffer.flush();
    } catch {
      // The buffer's own onError already showed the one error toast, and the bar says why.
    } finally {
      forceSaving = false;
    }
  }

  /**
   * Save a version now (the status bar). Resolves
   * "unchanged" when there was nothing new to save: a calm result, not a failure.
   */
  async function saveVersion(): Promise<"saved" | "unchanged"> {
    const dir = lifecycle.currentDir;
    if (!dir) return "unchanged";
    // What is typed but not yet on disk belongs in this version: write it first, then ask what changed.
    await buffer?.flush().catch(() => {});
    // Nothing new since the last version: say so without asking for a name first.
    try {
      const pending = await api.vcs.unversionedChanges(dir);
      if (pending.files?.length === 0 && !pending.stale) return "unchanged";
    } catch {
      // Can't tell: let the save itself say so.
    }
    // A milestone ("Sent to printer") is worth a name; blank keeps the plain note.
    const name = await promptText({
      title: "Save a version",
      label: "Name this version (optional), for example: Sent to printer",
      initialValue: "",
      confirmLabel: "Save version",
    });
    // Cancelled: nothing saved, nothing said. Callers treat a throw as "the page already spoke".
    if (name === null) throw new Error("cancelled");
    try {
      await api.vcs.saveSnapshot(dir, name.trim() || undefined);
      identityNoticeArmed = true;
      toast?.show("Saved a version.", "success", undefined, undefined, "version-saved");
      return "saved";
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // Local copy of the lib's isNoChangesError (the SPA can't import it).
      if (/nothing new to save/i.test(msg)) return "unchanged";
      toast?.error(friendlyHostError(unwrapRouteError(msg)));
      throw e;
    }
  }

  /** The status bar's "No version history": turn it on for this plain folder. */
  async function turnOnVersionHistory(): Promise<void> {
    const dir = lifecycle.currentDir;
    if (!dir) return;
    try {
      await api.vcs.enableVersionHistory(dir);
      await projectSession.classify(dir);
      void syncController.refreshSyncDiag(dir);
      toast?.success("Version history is on. The first version is saved.");
    } catch {
      toast?.error("Couldn't turn on version history. Your book is unchanged. Try again, and check the app log if it keeps happening.");
    }
  }

</script>

<Toast bind:api={toast} onReportProblem={openReportProblem} />

<CrashRecoveryDialog
  items={crashRecovery.items}
  onRestore={(item) => crashRecovery.restore(item)}
  onDiscard={(item) => crashRecovery.discard(item)}
  onDismiss={() => crashRecovery.dismiss()}
  onReportProblem={openReportProblem}
/>

<!-- App-level open overlay: an open that began with no workspace (no preview
     pane yet) — a first open. It covers the area below the toolbar, sits under
     every dialog, and stays centred in the window for the WHOLE open (download,
     layout, finishing) so the card never jumps when the workspace appears
     (activity.openOnApp is fixed when the open starts). This is the ONE place a
     real cancel-and-close is offered — safe while no project session/preview
     exists yet (see handleCancelOpen); during layout, cancel only hides it. -->
<ActivityIndicator
  stage={activity.open && activity.openOnApp && !landingVisible ? activity.open : null}
  anchor="app"
  onCancel={activity.open?.id === "opening" || activity.open?.id === "downloading"
    ? handleCancelOpen
    : activity.open?.id === "layout" ? handleCancelRender : undefined}
/>

<!-- Non-blocking PDF export progress: a corner pill that leaves the preview
     fully interactive (the build runs in a separate render window). -->
<ActivityIndicator
  stage={publishOpen ? null : activity.exporting}
  kind="pill"
  anchor="app"
  onCancel={activity.exporting?.cancelable ? () => exportController.cancelExport() : undefined}
  cancelDisabled={!exportController.activeExportId}
/>

<svelte:head>
  <title>{`${lifecycle.docTitle ? `${lifecycle.docTitle} — ` : ""}Gutterpress${appVersion ? ` v${appVersion}` : ""}`}</title>
</svelte:head>

<!-- inert while the start screen or Book setup is up: the workspace keeps
      rendering (a stylesheet written from Book setup re-renders the preview
      live) but never accepts interaction underneath the layer. -->
<div class="app-root" inert={landingVisible || settingsOpen || accountsOpen || projectSettingsOpen || publishOpen} use:activity.track={activityStages}>
{#if (updateController.readyVersion || updateController.availableVersion) && !updateController.bannerDismissed}
  <div class="update-banner" role="status" aria-live="polite">
    {#if updateController.readyVersion}
      <span class="update-banner-msg">Update ready (v{updateController.readyVersion})</span>
      <button class="update-apply" onclick={() => updateController.applyNow()}>Restart &amp; update</button>
    {:else}
      <span class="update-banner-msg">Update available (v{updateController.availableVersion})</span>
      <button class="update-apply" onclick={() => updateController.download()} disabled={updateController.downloading}>
        {updateController.downloading
          ? updateController.availableAction === "open-release" ? "Opening…" : "Downloading…"
          : updateController.availableAction === "open-release" ? "Download from GitHub" : "Download"}
      </button>
    {/if}
    <button class="update-later" onclick={() => updateController.dismissBanner()}>Later</button>
  </div>
{/if}

<!-- Missing author identity — a standing notice, not a toast: it stays until
     the two fields exist, because every version saved without them records the
     wrong author. role="status" (not "alert"): a standing condition the author
     can act on whenever, never an interruption to announce over their typing.
     Dismissible, because the check reads the app setting only and a project's
     own .git/config may already supply the identity — see the
     identityNoticeDismissed note above. -->
{#if needsGitIdentity}
  <div class="identity-banner" role="status">
    <span class="identity-banner-msg">
      Add your name and email so the changes you save are credited to you.
    </span>
    <button class="identity-action" onclick={() => { accountsFocus = "name"; accountsOpen = true; }}>
      Add your name &amp; email
    </button>
    <button class="identity-dismiss" onclick={() => (identityNoticeDismissed = true)}>
      Not now
    </button>
  </div>
{/if}

<div class="shell">
  {#if inFocus}
    <FocusBar
      view={focusView}
      {readerMode}
      onSelectView={(v) => { contextMenu.close(); selectFocusView(v); }}
      onExit={() => setFocus(false, true)}
      {pageNav}
      showPageNav={focusView === "read" && !!lifecycle.previewUrl}
      rendering={lifecycle.rendering}
      files={focusView === "edit" ? focusFiles : []}
      currentFile={editorFilePath ? basenameOf(editorFilePath) : null}
      onSelectFile={(name) => lifecycle.currentDir ? openChapter(joinPath(lifecycle.currentDir, name)) : undefined}
    />
  {:else}
  <AppToolbar
    bind:panelToggleEl={leftPanelToggleBtn}
    {leftPanelOpen}
    onToggleLeftPanel={toggleLeftPanel}
    sourceMode={lifecycle.sourceMode}
    currentUrl={lifecycle.currentUrl}
    docTitle={lifecycle.docTitle}
    folderTitle={lifecycle.currentDir ? displayTitle : null}
    folderTooltip={lifecycle.currentDir}
    onOpenInBrowser={openInBrowser}
    {isNarrow}
    {mobileTab}
    onSelectMobileTab={selectMobileTab}
    editorTabDisabled={!toolbarProjectOpen}
    previewTabDisabled={!lifecycle.previewUrl && !lifecycle.previewError}
    {mode}
    onSetMode={(next) => { contextMenu.close(); setMode(next); }}
    editorToggleDisabled={!toolbarProjectOpen}
    {publishDisabled}
    onPublish={() => (publishOpen = true)}
    bind:publishBtnEl
    bind:projectSettingsBtnEl
    {publishHints}
    publishWarning={lifecycle.saveWarning}
    showProjectSettings={toolbarProjectOpen}
    {readerMode}
    onOpenProjectSettings={openProjectConfig}
    {focus}
    onToggleFocus={() => setFocus(!focus)}
  />
  {/if}

  <!-- Global left panel — available in both preview and edit modes -->
  <div id="left-panel-region" class="left-panel-region" class:panel-open={leftPanelOpen} class:in-focus={inFocus} style="--left-panel-width: {leftPanelWidth}px">
    <LeftPanel
      bind:open={leftPanelOpen}
      bind:width={leftPanelWidth}
      bind:activeTab={leftPanelTab}
      {readerMode}
      projectDir={lifecycle.currentDir}
      projectDisplayName={lifecycle.currentFolderDisplayName}
      projectCapabilities={projectSession.projectCapabilities}
      editorFilePath={editorFilePath}
      sourceMode={lifecycle.sourceMode}
      outline={outline}
      activeOutlineIndex={activeOutlineIndex}
      toggleBtn={leftPanelToggleBtn}
      onJumpToOutline={jumpToOutline}
      onSelectEditorFile={(path) => {
        void openChapter(path);
        if (!editorVisible && lifecycle.currentDir && lifecycle.sourceMode === "folder") {
          // A file was just selected in the tree, so no ensureEditorFile needed.
          openEditorPane({ ensureFile: false });
        }
      }}
      onBeforeRenameOpenFile={onTreeBeforeRename}
      onBeforeDeleteOpenFile={onTreeBeforeDelete}
      onFileRenamed={onTreeFileRenamed}
      onFileDeleted={onTreeFileDeleted}
      {toast}
      onInsertImage={(payload) => insertImageIntoChapter(payload)}
      onProjectChosen={(path) => void openProjectPath(path)}
      onOpenUrl={openUrl}
      onOpenBook={() => { contextMenu.close(); openBookOpen = true; }}
      onNewProject={() => { contextMenu.close(); newProjectWizardRef?.show(); }}
      onPanelStateChange={persistLeftPanelPrefs}
    />

    <!-- Main content area (preview + editor) -->
    <div class="main-content">

  <!-- Loose-folder nudge: a plain folder renders fine but has no manifest,
       editable styles, or version history. Offer a one-click setup (adopt). -->
  {#if showAdoptBanner}
    <div class="adopt-banner" role="status">
      <span class="adopt-banner-text">
        This folder isn't set up as a book yet — set it up to edit its design and keep version history.
      </span>
      <div class="adopt-banner-actions">
        <button class="primary app-btn-primary" onclick={() => lifecycle.currentDir && setUpAsBook(lifecycle.currentDir)} disabled={lifecycle.adopting}>
          {lifecycle.adopting ? "Setting up…" : "Set up as a book"}
        </button>
        <button class="ghost" onclick={() => (lifecycle.adoptBannerDismissed = true)} disabled={lifecycle.adopting} aria-label="Dismiss">
          Not now
        </button>
      </div>
    </div>
  {/if}

  {#if lifecycle.previewUrl || (lifecycle.sourceMode === "folder" && lifecycle.currentDir)}
    <div
      class="workspace"
      class:editor-open={editorPaneOpen}
      class:narrow={isNarrow}
      class:show-edit={isNarrow && editorPaneOpen}
      class:show-view={isNarrow && !editorPaneOpen}
      bind:this={workspaceEl}
      style="--kbd-offset: {keyboardInset}px; {splitGridColumns ? `grid-template-columns: ${splitGridColumns};` : ''}"
    >
      {#if editorPaneOpen}
        <section
          class="pane editor-pane"
          id="mobile-panel-editor"
          role={isNarrow ? "tabpanel" : undefined}
          aria-label={openFileIsCss ? "CSS editor" : "Markdown editor"}
        >
          {#if externalChange}
            <ExternalEditBanner
              fileName={externalFileName}
              onReload={reloadExternal}
              onKeepMine={keepMineExternal}
            />
          {/if}
          <!-- Editor toolbar (#31): compact formatting bar, visible only when a
               markdown file is open. Placed above the editor, within the pane. -->
          {#if !inFocus}
          <EditorToolbar
            filePath={editorFilePath}
            projectDir={lifecycle.currentDir}
            onAction={(action, payload) => {
              if (action === "snippet") {
                openSnippetPicker();
                return;
              }
              editorRef?.runToolbarAction(action, payload);
            }}
            onSave={handleForceSave}
            savePending={editorSavePhase !== "clean"}
            saving={forceSaving}
            problems={displayedProblems}
            problemsLoading={problemsLoading || lifecycle.rendering}
            {problemsError}
            {problemsOpen}
            onToggleProblems={toggleProblems}
          />
          {/if}
          {#if editorFilePath && twoVersionsBlocks.length > 0}
            <!-- Passages with two takes after getting the latest (#407): pick, right
                 above the text they rewrite. Shown in Focus too — the
                 markers are in the text either way, and this is the way
                 to settle them. Keyed on the file: another file's card
                 starts at its first passage, with the text folded away. -->
            {#key editorFilePath}
            <TwoVersionsPanel
              blocks={twoVersionsBlocks}
              isCss={openFileIsCss}
              onChoose={keepVersion}
              onReveal={(line) => {
                // The editor and the preview both go to the passage in
                // question. A programmatic reveal does not echo to the
                // preview on its own, so the preview is sent the same
                // top-anchored target the editor's scrolling would send.
                whenEditorReady(() => editorRef?.revealLine(line, false));
                editorSync.onEditorAnchorLine(line, "scroll", editorChapter);
              }}
              onSettled={() => void onTwoVersionsSettled()}
            />
            {/key}
          {/if}
          {#if MarkdownEditor}
            <!-- No per-file `{#key}` remount: MarkdownEditor keeps ONE
                 EditorView, while EditorFileSession gives it exactly ONE
                 source file via a synchronous switchFile() handoff. -->
            <MarkdownEditor
              bind:this={editorRef}
              filePath={editorFilePath}
              content={editorContent}
              onChange={onEditorChange}
              onSave={() => void handleForceSave()}
              onAnchorLine={(line, origin) =>
                editorSync.onEditorAnchorLine(line, origin, editorChapter)}
              components={projectComponents}
              variants={projectVariants}
              classes={projectClasses}
              problems={displayedProblems}
              onBlockProperties={() => void openBlockPropertiesAtCaret()}
            />
          {:else if editorModuleFailed}
            <div class="editor-loading" role="alert">
              <p>The editor failed to load.</p>
              <button class="primary app-btn-primary" onclick={retryEditorLoad}>Retry</button>
            </div>
          {:else}
            <div class="editor-loading" role="status" aria-live="polite">
              <Spinner size={14} />
              Loading editor…
            </div>
          {/if}
          {#if !inFocus}
            <ProblemsPanel
              bind:this={problemsPanelRef}
              problems={displayedProblems}
              loading={problemsLoading || lifecycle.rendering}
              error={problemsError}
              bind:open={problemsOpen}
              onSelect={openProblem}
              toggleEl={problemsToggleEl}
              onRunPrintChecks={() => void runPrintChecks()}
              onStopPrintChecks={publishController.cancel}
              printChecking={publishController.running && printCheckDir === lifecycle.currentDir}
              printChecksDisabled={printCheckStarting || publishController.running || !!publishController.publishBusyId || lifecycle.busy || exportController.exporting}
              printCheckMessage={printCheckDir === lifecycle.currentDir
                ? (publishController.running ? publishController.progress.at(-1)?.message ?? "Checking print files…" : printCheckMessage)
                : null}
            />
          {/if}
        </section>
        {#if !isNarrow}
          <!-- Focusable separator (ARIA window-splitter pattern): drag, or
               Arrow-key resize / double-click reset for the non-drag path
               (#103, WCAG 2.2 SC 2.5.7). A <div>, not a <button> — a button
               may not take role="separator". A focusable role="separator" IS
               interactive per the ARIA spec; the svelte a11y linter doesn't
               model that pattern (mirrors LeftPanel's resize-handle). -->
          <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
          <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
          <div
            class="splitter"
            class:dragging={zoomView.draggingSplit}
            role="separator"
            aria-orientation="vertical"
            aria-controls="mobile-panel-editor mobile-panel-preview"
            tabindex="0"
            aria-label="Resize editor and preview panes"
            aria-valuenow={Math.round(zoomView.splitPaneRatio * 100)}
            aria-valuemin={25}
            aria-valuemax={75}
            title="Resize editor and preview panes. Drag or use arrow keys; double-click to reset."
            onpointerdown={startSplitDrag}
            onpointermove={moveSplitDrag}
            onpointerup={stopSplitDrag}
            onpointercancel={stopSplitDrag}
            ondblclick={resetSplit}
            onkeydown={onSplitKeydown}
          ></div>
        {/if}
      {/if}
      <section
        class="pane preview-pane"
        use:previewPaneResize
        id="mobile-panel-preview"
        role={isNarrow ? "tabpanel" : undefined}
        aria-labelledby={isNarrow ? "mobile-tab-preview" : undefined}
        inert={isNarrow && editorPaneOpen ? true : undefined}
      >
        {#if !inFocus && lifecycle.previewUrl}
          <!-- Page navigation and zoom sit on the pane they act on (the
               editor pane has its own toolbar the same way). Focus keeps the
               preview bare: the FocusBar carries page nav for reading. -->
          <PreviewToolbar
            {pageNav}
            rendering={lifecycle.rendering}
            {zoom}
            zoomDisabled={!lifecycle.previewUrl}
            showLayoutToggle={showReadLayoutToggle(mode, isNarrow)}
            {readLayout}
            onSetReadLayout={(next) => settings.set({ preview: { readLayout: next } })}
            {marginOverlay}
            {overlayLayers}
            overlayColors={overlayStyle.colors}
            {overlaySummary}
            onToggleMarginOverlay={() => settings.set({ preview: { marginOverlay: !marginOverlay } })}
            onToggleOverlayLayer={(layer) =>
              settings.set({
                preview: {
                  overlayLayers: { ...overlayLayers, [layer]: !overlayLayers[layer] },
                  // ticking a layer while the overlay is off is asking to see it
                  marginOverlay: marginOverlay || !overlayLayers[layer],
                },
              })}
            onApplyZoom={(val) => { contextMenu.close(); zoomView.applyZoom(val); }}
          />
        {/if}
        <FindBar bind:this={findBarRef} bind:open={findBarOpen} {client} />
        {#if lifecycle.previewUrl}
          <div class="preview-frames">
            <div class="frame-slot">
              {#key lifecycle.previewUrl}
                <PreviewFrame
                  bind:this={previewFrameRef}
                  url={lifecycle.previewUrl}
                  bind:client
                  onClientReady={onClientReady}
                  onError={(msg) => {
                    if (lifecycle.sourceMode === "url") {
                      lifecycle.urlPreviewError = "This website could not be previewed inside Gutterpress.";
                    } else {
                      toast?.error(msg);
                    }
                  }}
                />
              {/key}
            </div>
          </div>
        {:else if previewErrorDisplay}
          <div class="preview-error-view" role="alert">
            <div class="preview-error-card">
              <h2>{previewErrorDisplay.title}</h2>
              <p>{previewErrorDisplay.message}</p>
              <div class="preview-error-actions">
                <button
                  class="primary app-btn-primary"
                  onclick={() => void lifecycle.retryPreview()}
                  disabled={lifecycle.busy}
                >
                  {lifecycle.busy ? "Trying preview…" : "Try preview again"}
                </button>
                <button class="ghost" onclick={showPreviewFiles}>Show files</button>
              </div>
              <details>
                <summary>Technical details</summary>
                <pre>{previewErrorDisplay.details}</pre>
              </details>
            </div>
          </div>
        {/if}
        <!-- Pane-scoped indicators — absolutely positioned inside .preview-pane
             (position:relative), so they cover ONLY the preview area; the
             editor pane, toolbar, and all dialogs stay fully interactive.
             The overlay covers the first layout of a book; the pill is the
             subtle, non-blocking cue for a hot-reload update behind a
             visible book. onCancel (handleCancelRender) only HIDES the
             overlay; it does NOT tear down the project. -->
        <ActivityIndicator stage={activity.update} kind="pill" />
        <ActivityIndicator
          stage={activity.open && !activity.openOnApp && lifecycle.currentDir ? activity.open : null}
          onCancel={activity.open?.id === "layout" ? handleCancelRender : undefined}
        />
        <ContextMenu controller={contextMenu} />
      </section>
    </div>
  {/if}

    </div> <!-- /main-content -->

    <!-- The sync sheet: docked over the tree and the editor, the preview still in view. -->
    {#if sheet && lifecycle.currentDir && !inFocus}
      {@const dir = lifecycle.currentDir}
      {#key dir}
        <!-- The drafts list, compact: in the Quiet sheet, and in the Protect sheet of a book with versions. -->
        {#snippet sheetDrafts()}
          <DraftsSheet compact projectDir={dir} repoRoot={projectSession.repoRoot} drafts={bookSnap?.revisions ?? null}
            hasOnlineCopy={!!bookSnap?.diag?.remoteUrl} checking={bookSnap?.checking ?? false}
            paused={projectSession.switchUnfinished} fileName={chapterName} readNames={readTitles}
            beforeChange={() => leaveEditorBuffer()} onChanged={onDraftChanged}
            onBrowseVersions={(revision) => { closeSheet(false); versionsFor = { revision }; }}
            onExpand={(bringIn) => openSheet("drafts", bringIn ?? null)} onClose={closeSheet} />
        {/snippet}
        {#if shownSheet === "choose"}
          <!-- Nothing until the files are read, never the Quiet sheet in its place. -->
          <!-- Read again (remounted) when a file to choose in changes: never the takes of before. -->
          {#key clashFiles.map((f) => `${f.path} ${f.ids.mine} ${f.ids.theirs}`).join()}
            <ChooseSheet projectDir={dir} files={clashFiles} reading={!syncController.review} failed={reviewFailed} onRetry={() => void readReview()}
              bind:picks={() => picks, keepPicks} fileName={chapterName}
              sends={settings.current.versionHistory.autoSync} onApply={applyChoices} onClose={closeSheet} />
          {/key}
        {:else if shownSheet === "problem" && problemCause}
          <ProblemSheet projectDir={dir} cause={problemCause}
            message={problemCause === "save-failed" ? shownSaveError : problemCause === "versions" ? (versionsProblem?.message ?? null) : (syncController.backup?.message ?? null)}
            diag={syncController.syncDiag} github={syncController.syncDiag?.provider === "github" || syncController.backup?.host === "github"}
            lastSentAt={syncController.lastSentAt} now={clock}
            others={otherNames([...reviewFiles, { theirs: { author: syncController.incoming?.author } } as ReviewFile])}
            waiting={reviewFiles.filter((f) => f.mine)} fileName={chapterName} failingAgain={syncController.failingAgain}
            busy={syncController.forceSyncing || syncController.gettingLatest}
            unfinishedSwitch={bookSnap?.revisions?.unfinishedSwitch ?? null}
            onTryAgain={() => syncController.handleForceSync(onlineChoices(dir), true)}
            onSignedIn={() => { onlineSetUp(dir); return syncController.handleForceSync(onlineChoices(dir), true); }}
            onUndo={undoFiles} onCheckConnection={checkConnection}
            onRepair={async () => { const folder = await syncController.handleRepair(); onlineSetUp(dir); return folder; }}
            onStartOver={startOver} onSave={() => handleForceSave()}
            onSaveVersion={() => saveVersion().then((r) => { if (r === "unchanged") toast?.show(NOTHING_NEW_NOTICE, "info", undefined, undefined, "version-saved"); })}
            onPutBack={putBookBack} onKeepAsIs={keepSwitchAsIs} onClose={closeSheet} />
        {:else if shownSheet === "protect"}
          <ProtectSheet projectDir={dir} bookTitle={displayTitle}
            noHistory={projectSession.projectCapabilities?.canEnableVersionHistory === true}
            onTurnOnHistory={turnOnVersionHistory}
            drafts={projectSession.projectCapabilities?.canSnapshot ? sheetDrafts : undefined}
            onBrowseVersions={projectSession.projectCapabilities?.canSnapshot ? () => { closeSheet(false); versionsFor = {}; } : undefined}
            onDone={() => { onlineSetUp(dir); toast?.show("Copied online. New writing is sent as you go.", "success", undefined, undefined, "sync-outcome"); closeSheet(); }}
            onFailed={(message) => { toast?.error(message); onlineSetUp(dir); }}
            onClose={closeSheet} />
        {:else if shownSheet === "by-hand"}
          <ByHandSheet projectDir={dir} review={syncController.review} bind:picks={() => picks, keepPicks} fileName={chapterName} now={clock}
            busy={syncController.gettingLatest ? "get" : syncController.forceSyncing ? "send" : null}
            onSend={async () => { orThrow(await syncController.handleForceSync(onlineChoices(dir), true)); await syncController.loadReview(); }}
            onGetOnly={async () => { orThrow(await syncController.handleGetLatest(onlineChoices(dir), true)); await syncController.loadReview(); }}
            onUndo={undoFiles} onChoose={() => openSheet("choose")} onClose={closeSheet} />
        {:else if shownSheet === "drafts"}
          <DraftsSheet projectDir={dir} repoRoot={projectSession.repoRoot} drafts={bookSnap?.revisions ?? null}
            hasOnlineCopy={!!bookSnap?.diag?.remoteUrl} checking={bookSnap?.checking ?? false}
            paused={projectSession.switchUnfinished} bringIn={sheetBringIn} fileName={chapterName} readNames={readTitles}
            beforeChange={() => leaveEditorBuffer()} onChanged={onDraftChanged}
            onBrowseVersions={(revision) => { closeSheet(false); versionsFor = { revision }; }}
            onClose={closeSheet} />
        {:else}
          <QuietSheet title={syncIndicator?.key === "quiet" ? syncIndicator.headline : "Everything is sent"}
            address={onlineAddress} incoming={incomingLine}
            canSync={!!syncController.syncDiag?.canSync} autoSync={settings.current.versionHistory.autoSync} onAutoSync={setAutoSync}
            drafts={projectSession.projectCapabilities?.canSnapshot ? sheetDrafts : undefined}
            onBrowseVersions={() => { closeSheet(false); versionsFor = {}; }} onClose={closeSheet} />
        {/if}
      {/key}
    {/if}
  </div> <!-- /left-panel-region -->

  <!-- StatusBar: always-visible bottom bar with the book switcher, the one
       status control and app actions. Sits below the left-panel-region in the
       .shell flex column so it spans the full window width. Never covers the
       preview iframe (normal layout flow). -->
  {#if !inFocus}
  <StatusBar
    bind:this={statusBarRef}
    projectDir={lifecycle.currentDir}
    sourceMode={lifecycle.sourceMode}
    indicator={syncIndicator}
    sheetOpen={!!shownSheet && shownSheet === syncIndicator?.sheet}
    onIndicator={clickIndicator}
    books={projectSession.books}
    activeBookDir={projectSession.activeBookDir}
    onSwitchBook={(path) => void switchBook(path)}
    onOpenSettings={() => openSettings()}
    onOpenHelp={openHelp}
    onOpenAccounts={() => (accountsOpen = true)}
    onOpenBooks={openBooks}
  />
  {/if}
</div>
</div>

<!-- Start screen: interactive cover over the (pre-rendering) workspace. Sits
     outside .app-root so it is never inert. -->
<WelcomeLanding
  bind:this={landingRef}
  visible={landingVisible}
  continueTitle={landingContinueTitle}
  continueDetail={landingContinueDetail}
  status={landingStatus}
  otherBooks={landingOtherBooks}
  booksDisabled={lifecycle.busy}
  errorTitle={landingErrorTitle}
  errorBody={landingErrorBody}
  version={appVersion}
  showAtStartup={landingShowPref}
  projectDir={lifecycle.currentDir}
  dismissible={landingDismissible}
  updateReadyVersion={updateController.readyVersion}
  updateAvailableVersion={updateController.availableVersion}
  updateAvailableAction={updateController.availableAction}
  updateDownloading={updateController.downloading}
  checkingUpdates={updateController.checking}
  onContinue={() => dismissLanding()}
  onOpenPath={(path) => void openProjectPath(path)}
  onSwitchBook={(path) => void switchBook(path)}
  onOpenUrl={openUrl}
  onBrowse={() => void browseFromLanding()}
  onNewProject={() => newProjectWizardRef?.show()}
  onOpenGitHub={() => (githubOpen = true)}
  onOpenGuide={openSetupGuide}
  onWhatsNew={openReleaseNotes}
  onToggleShowAtStartup={setLandingStartupPref}
  onUpdateApply={() => updateController.applyNow()}
  onUpdateDownload={() => updateController.download()}
  onCheckForUpdates={() => updateController.check()}
  onDismiss={() => dismissLanding()}
  onOpenSettings={() => openSettings()}
  onOpenAccounts={() => (accountsOpen = true)}
/>
{#if projectSettingsOpen}
  <!-- Book setup (manifest), in the shared AppView layer. Mounted fresh per
       open; a project switch closes it (lifecycle resetExtras), so no stale
       section state can outlive its project. No {#key} wrapper: Svelte 5
       transitions are local, and a key block between the {#if} and the view
       would swallow AppView's fade in both directions. -->
  <ProjectSettingsView
    projectDir={lifecycle.currentDir}
    repoRoot={projectSession.repoRoot}
    initialTab={projectSettingsTab}
    {toast}
    triggerEl={projectSettingsBtnEl}
    onClose={closeProjectSettings}
    onOpenFile={(path) => { closeProjectSettings(); openFileInEditor(path); }}
  />
{/if}
{#if versionsFor && lifecycle.currentDir}
  <!-- Version history, from the sheets: the open draft's or another's, without switching. -->
  <VersionHistoryView
    projectDir={lifecycle.currentDir}
    hasRemote={projectSession.projectHasRemote}
    logFilePath={syncController.logFile}
    revision={versionsFor.revision}
    onClose={() => { versionsFor = null; void tick().then(() => statusBarRef?.focusIndicator()); }}
    onRestored={onSnapshotRestored}
    onGetLatest={() => syncController.handleGetLatest()}
  />
{/if}
{#if settingsOpen}
  <SettingsView onClose={closeSettings} onOpenAccounts={() => (accountsOpen = true)} />
{/if}
{#if accountsOpen}
  <AccountsView onClose={closeAccounts} focus={accountsFocus} />
{/if}

{#if openBookOpen}
  <OpenBookDialog
    onClose={() => (openBookOpen = false)}
    onLocal={() => { openBookOpen = false; void pickAndOpenFolder(); }}
    onGitHub={() => { openBookOpen = false; githubOpen = true; }}
  />
{/if}

<GitHubDialog
  bind:open={githubOpen}
  onOpened={(projectDir) => {
    invalidateDiscoveredProjects(); // a fresh clone is a new discoverable book
    return openProjectPath(projectDir);
  }}
  onOpenAccounts={() => (accountsOpen = true)}
  onClosed={onConnectDialogClosed}
  triggerEl={leftPanelToggleBtn}
/>
{#if publishOpen}
  <!-- Mounted fresh on open so the wizard loads providers in onMount and resets
       to step 1 (no $effect, per CLAUDE.md §8). -->
  <PublishWizard
    controller={publishController}
    projectDir={lifecycle.currentDir ?? ""}
    onReviewProblems={() => {
      publishOpen = false;
      openProblemsList();
    }}
    pickFolder={(defaultPath) => api.dialog.pickOutputFolder(defaultPath)}
    onShowInFolder={(path) => void api.shell.showInFolder(path).catch(() => {})}
    triggerEl={publishBtnEl}
    onClose={() => (publishOpen = false)}
    onManageAccounts={() => (accountsOpen = true)}
    onNavigate={(entry) => {
      // A finding's "Go to" — close the view, then reveal the finding in the
      // editor via the shared Problems-panel navigation affordance.
      publishOpen = false;
      openProblem(entry);
    }}
  />
{/if}
<NewProjectWizard
  bind:this={newProjectWizardRef}
  onCreated={(projectDir) => {
    invalidateDiscoveredProjects(); // the new book must show up in lists now
    // Creating a book is authoring: a reader who creates one becomes an
    // author, so the new book opens with Edit, Setup and Publish in reach.
    if (settings.current.workspace.role === "reader") settings.set({ workspace: { role: "author" } });
    return openProjectPath(projectDir);
  }}
  onClosed={() => {
    if (landingVisible) landingRef?.focusLayer();
  }}
/>
<!-- Snippet picker (#29): insert a reusable markdown fragment at the cursor,
     prompting for {{variable}} placeholders. Desktop-only (file IO host gate). -->
<SnippetPicker
  bind:this={snippetPickerRef}
  bind:open={snippetPickerOpen}
  projectDir={lifecycle.currentDir}
  getSelectionText={() => editorRef?.getSelectionText() ?? ""}
  onInsert={(text) => editorRef?.insertSnippet(text)}
/>
{#if textPrompt}
  <TextPromptDialog
    title={textPrompt.title}
    label={textPrompt.label}
    initialValue={textPrompt.initialValue}
    options={textPrompt.options}
    confirmLabel={textPrompt.confirmLabel}
    onDone={finishTextPrompt}
  />
{/if}

{#if imagePropertiesPrompt}
  <ImagePropertiesDialog
    initialValue={imagePropertiesPrompt.initialValue}
    onDone={finishImageProperties}
  />
{/if}

{#if blockPropertiesPrompt}
  <BlockPropertiesDialog
    model={blockPropertiesPrompt.model}
    initialValue={blockPropertiesPrompt.initialValue}
    onDone={finishBlockProperties}
  />
{/if}

<style>
  :global(html, body) {
    margin: 0;
    height: 100%;
    background: var(--app-bg);
    color: var(--app-text);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
  }

  /* The frame (app root down to the panes) never scrolls: `overflow: clip`, not
     `hidden`. A `hidden` box is still a scroll container, so focusing or
     scrolling to a descendant (a screen-reader-only label, a focused row)
     scrolled it, sliding the panels under the toolbar and leaving a gap above
     the status bar. A `clip` box cannot be scrolled at all. */
  .app-root {
    display: flex;
    flex-direction: column;
    height: 100vh;
    overflow: clip;
  }
  .shell {
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-height: 0;
    overflow: clip;
  }

  /* ── Left panel layout region ───────────────────────────────────────────── */
  /* The left-panel-region is a horizontal flex row containing the LeftPanel
     component (which manages its own width + transform) and the .main-content.
     The panel's translateX(-100%) when closed collapses it to zero effective
     width, so .main-content always gets the full remaining space. */
  .left-panel-region {
    display: flex;
    flex-direction: row;
    flex: 1 1 auto;
    min-height: 0;
    overflow: clip;
    position: relative;
  }
  /* When panel is closed, the LeftPanel keeps its width (300px by default)
     but translateX(-100%)
     so it's off-screen. Margin-left on .main-content compensates: 0 when open,
     that width when closed so main-content fills the full width. */
  .left-panel-region .main-content {
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-height: 0;
    overflow: clip;
    /* Animate alongside the panel transition */
    transition: margin-left 0.18s ease-out;
    margin-left: 0;
  }
  /* Panel closed: pull .main-content leftward to fill the panel's "ghost" space.
     The LeftPanel is always in DOM but translateX(-100%) so its flex width
     even when off-screen. We compensate with a negative margin-left. */
  .left-panel-region:not(.panel-open) .main-content {
    margin-left: calc(-1 * var(--left-panel-width, 300px));
  }
  /* Focus hides the panel WITHOUT touching `leftPanelOpen` (the persisted
     setting): display:none drops it from layout and the tab order, and
     main-content takes the full width whether the panel was open or closed.
     Leaving Focus just removes the class. */
  .left-panel-region.in-focus > :global(.left-panel),
  .left-panel-region.in-focus > :global(.panel-scrim) {
    display: none;
  }
  .left-panel-region.in-focus .main-content {
    margin-left: 0;
  }
  /* Narrow screens: panel overlays, so main-content never shifts */
  @media screen and (max-width: 820px) {
    .left-panel-region:not(.panel-open) .main-content {
      margin-left: 0;
    }
  }

  /* ---- Editor workspace: [file-tree | editor | preview] (#38) ---- */
  /* When the editor is closed the preview takes the full width, preserving
     the prior single-pane behaviour exactly. */
  .workspace {
    display: grid;
    grid-template-columns: 1fr;
    flex: 1 1 auto;
    min-height: 0;
    overflow: clip;
  }
  /* Editor open: [editor | preview]. The preview is weighted heaviest
     since it's the primary output for a writer. */
  .workspace.editor-open {
    grid-template-columns: minmax(280px, 1fr) 6px minmax(360px, 1.4fr);
  }
  .pane {
    min-width: 0;
    min-height: 0;
    overflow: clip;
    display: flex;
    flex-direction: column;
  }
  .editor-pane {
    border-right: 1px solid var(--app-border);
  }
  .splitter {
    width: 6px;
    min-width: 6px;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: var(--app-border-subtle);
    cursor: col-resize;
    touch-action: none;
  }
  .splitter:hover,
  .splitter.dragging {
    background: var(--app-focus-ring);
    outline: none;
  }
  /* WCAG 2.2 SC 2.4.7: the keyboard-resizable splitter needs a visible focus
     ring (it's a focusable separator / window splitter). */
  .splitter:focus-visible {
    background: var(--app-focus-ring);
    outline: 2px solid var(--app-focus-ring);
    outline-offset: 1px;
  }

  @media (prefers-reduced-motion: reduce) {
    /* Honour reduced motion for the layout shift a panel toggle triggers. */
    .left-panel-region .main-content {
      transition: none;
    }
  }
  .editor-loading {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 24px;
    color: var(--app-text-muted);
    font-size: 13px;
  }
  .preview-pane {
    position: relative;
    /* Named container for PreviewToolbar's own collapse stages. */
    container-type: inline-size;
    container-name: preview-pane;
  }
  /* The live frame. */
  .preview-frames {
    flex: 1;
    min-height: 0;
    display: flex;
  }
  .frame-slot {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
  }
  .preview-error-view {
    flex: 1;
    min-height: 0;
    overflow: auto;
    display: grid;
    place-items: center;
    padding: clamp(20px, 5vw, 64px);
    background: var(--app-bg);
  }
  .preview-error-card {
    width: min(680px, 100%);
    padding: clamp(22px, 4vw, 38px);
    border: 1px solid var(--app-error-border);
    border-radius: 8px;
    background: var(--app-surface-raised);
  }
  .preview-error-card h2 {
    margin: 0 0 10px;
    color: var(--app-text);
    font-size: 20px;
    font-weight: 600;
  }
  .preview-error-card > p {
    margin: 0;
    color: var(--app-text-muted);
    line-height: 1.55;
  }
  .preview-error-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 22px;
  }
  .preview-error-card details {
    margin-top: 22px;
    border-top: 1px solid var(--app-border-subtle);
    padding-top: 14px;
    color: var(--app-text-muted);
  }
  .preview-error-card summary {
    cursor: pointer;
    font-size: 12px;
    font-weight: 600;
  }
  .preview-error-card pre {
    max-height: 220px;
    margin: 12px 0 0;
    overflow: auto;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font: 12px/1.5 ui-monospace, SFMono-Regular, Consolas, monospace;
    color: var(--app-text);
  }
  /* Narrow widths: give editor + preview equal space. */
  @media screen and (max-width: 1100px) {
    .workspace.editor-open {
      grid-template-columns: minmax(240px, 1fr) 6px minmax(280px, 1.1fr);
    }
  }

  /* ---- Non-blocking PDF export progress pill ---- */
  /* ---- Toolbar ----
     The toolbar markup, layout, and responsive collapse rules live in
     AppToolbar.svelte now (a 3-column grid + container queries). Only the
     generic button primitives shared by the remaining +page surfaces
     (banners, dialogs) stay here. */

  /* ---- Buttons & inputs ---- */
  /* Geometry shared by ALL +page buttons (banner actions,
     save-as-template dialog), including the primary variants (they inherit
     padding/radius/border box from here; only their COLOUR differs). border
     is split into width/style so a variant's own border-COLOUR isn't
     clobbered. */
  button {
    border-width: 1px;
    border-style: solid;
    padding: 5px 10px;
    border-radius: 6px;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
  }
  /* Neutral fill — NON-primary, NON-active buttons only. The exclusion is
     load-bearing: a bare `button { background }` rule is (0,1,1) once Svelte
     scopes it, which would beat both the global `.app-btn-primary` recipe
     (0,1,0) and leave primary buttons rendering as neutral controls.
     `.primary` buttons always carry
     `.app-btn-primary`, so excluding that class is the precise gate. */
  button:not(.app-btn-primary):not(.active) {
    background: var(--app-control-bg);
    border-color: var(--app-control-border);
    color: var(--app-control-text);
  }
  button:not(.app-btn-primary):not(.active):hover:not(:disabled) {
    background: var(--app-control-hover-bg);
    border-color: var(--app-control-hover-border);
  }
  /* The primary-button color recipe (fill/hover/border-color/font-weight)
     lives in theme.css's `.app-btn-primary` (the ONE primary variant); every
     `class="primary"` button in this file's template also carries
     `app-btn-primary`, which supplies the color. `.primary` itself is kept as
     a plain semantic marker class with no CSS of its own. */
  button:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  /* Explicit focus ring for all toolbar interactive elements — replaces UA
     default (browser-specific yellow ring) with the app's consistent ring. */
  button:focus-visible {
    outline: 2px solid var(--app-focus-ring);
    outline-offset: 2px;
  }

  /* (Toolbar control styles — icon buttons, menus, segmented groups, page
     select, titles, separators, hints — moved to AppToolbar.svelte.) */

  /* (Empty-state hero styles removed — the WelcomeLanding component is the
     app's single "nothing open" surface and carries its own styles.) */

  .adopt-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding: 8px 14px;
    background: var(--app-info-bg);
    border-bottom: 1px solid var(--app-border);
    font-size: 13px;
    color: var(--app-text);
    flex-shrink: 0;
  }
  .adopt-banner-text { flex: 1 1 240px; min-width: 0; }
  .adopt-banner-actions { display: flex; gap: 8px; flex-shrink: 0; }
  .adopt-banner-actions button {
    padding: 5px 12px;
    font-size: 12px;
    border-radius: 6px;
    cursor: pointer;
    /* Width/style only — .app-btn-primary / .ghost own border-color. */
    border-width: 1px;
    border-style: solid;
  }
  /* Primary colors come from the shared .app-btn-primary recipe (theme.css). */
  .adopt-banner-actions .ghost { background: transparent; color: var(--app-text-secondary); border-color: var(--app-border); }
  .adopt-banner-actions .ghost:hover:not(:disabled) { background: var(--app-control-hover-bg); }
  .adopt-banner-actions button:disabled { opacity: 0.6; cursor: default; }

  /* ---- Auto-update banner ---- */
  .update-banner {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 16px;
    background: var(--app-success-bg);
    border-bottom: 1px solid var(--app-success-border);
    color: var(--app-success-text);
    font-size: 13px;
    flex-shrink: 0;
  }
  .update-banner-msg { flex: 1; }
  .update-apply {
    background: var(--app-success-strong);
    border: 1px solid var(--app-success-border);
    color: var(--app-text-on-accent);
    border-radius: 6px;
    padding: 4px 12px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }
  .update-apply:hover { background: var(--app-success-strong); }
  .update-later {
    background: transparent;
    border: 1px solid var(--app-success-border);
    color: var(--app-success-text);
    border-radius: 6px;
    padding: 4px 10px;
    font-size: 12px;
    cursor: pointer;
  }
  .update-later:hover { background: var(--app-scrim-strong); }

  /* Missing-identity notice — same banner geometry as the updater's, in the
     warning palette so the two never read as the same kind of message. */
  .identity-banner {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 16px;
    background: var(--app-warning-bg);
    border-bottom: 1px solid var(--app-warning-border);
    color: var(--app-warning-text);
    font-size: 13px;
    flex-shrink: 0;
  }
  .identity-banner-msg { flex: 1; }
  /* Geometry only. `button:not(.app-btn-primary):not(.active)` above owns the
     fill, border-COLOR and text of every non-primary button in this file and
     wins on specificity (0,3,1 vs a scoped class's 0,2,0) — so this action
     takes the same neutral control look the update banner's buttons do, and
     restating those three properties here would be dead CSS. Border width and
     style still have to be declared: the shared rule sets only the color. */
  .identity-action {
    border: 1px solid;
    border-radius: 6px;
    padding: 4px 12px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }
  .identity-action:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: 2px; }
  /* "Not now" reads as the quieter of the two: no border of its own. Fill and
     text still come from the shared non-primary rule (see above), so only the
     border is declared here. */
  .identity-dismiss {
    border: none;
    border-radius: 6px;
    padding: 4px 10px;
    font-size: 12px;
    cursor: pointer;
    white-space: nowrap;
  }
  .identity-dismiss:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: 2px; }

  /* ---- Small-screen single-pane layout (#responsive) ----
     Below NARROW_QUERY (820px) the editor + preview can't sit side by side.
     The workspace stays a single column and the Edit/View toggle decides which
     pane is visible. The preview iframe is NEVER unmounted (it owns the live
     PreviewClient); inactive panes are hidden with `display:none`. */
  @media screen and (max-width: 820px) {
    .workspace.narrow,
    .workspace.narrow.editor-open {
      grid-template-columns: 1fr;
    }
    /* DEFAULT narrow = preview only. Driving the single-pane choice from CSS
       defaults (not from the show-* classes alone) means an unset/undefined
       paneMode can never leave BOTH panes stacked in the single column. */
    .workspace.narrow .editor-pane { display: none; }
    /* Edit mode: show only the editor; keep the preview mounted but hidden. */
    .workspace.narrow.show-edit .editor-pane {
      display: flex;
      border-right: none;
    }
    .workspace.narrow.show-edit .preview-pane {
      /* Keep the cross-origin preview iframe MOUNTED and rendered (just collapsed
         to 0x0 + clipped) when the editor tab is active — never opacity:0 / a
         cover, per the "never hide the preview iframe" rule (that throttled
         Chromium to ~1fps in 0.4.1). overflow:hidden + 0x0 hides it without the
         opacity throttle trigger; it returns to full size on the Preview tab. */
      position: absolute;
      width: 0;
      height: 0;
      overflow: hidden;
      pointer-events: none;
    }

    /* #34 No horizontal scroll at 390px: the workspace + its panes never exceed
       the single column. The split-mode minmax() track floors (280px editor /
       360px preview) would force overflow on a 390px screen, so collapse them. */
    .workspace.narrow {
      width: 100%;
      max-width: 100%;
      overflow-x: hidden;
    }
    .workspace.narrow .pane {
      min-width: 0;
      max-width: 100%;
    }

    /* #34 Virtual-keyboard handling: when the on-screen keyboard is open,
       --kbd-offset (computed from visualViewport) is the occluded height. Shrink
       the visible editor pane by that amount so its toolbar + content stay above
       the keyboard instead of being covered. 0 when no keyboard (default). */
    .workspace.narrow.show-edit .editor-pane {
      max-height: calc(100% - var(--kbd-offset, 0px));
    }
  }

  /* #34 Touch targets on coarse pointers: the editor's own formatting toolbar
     buttons are finger-driven on a phone (the main toolbar's touch sizing
     lives in AppToolbar.svelte). */
  @media (pointer: coarse) {
    .editor-pane :global(.tb-btn) {
      min-width: 40px;
      min-height: 40px;
    }
  }

  /* #34 Pinch-to-zoom on the preview. The preview is a cross-origin iframe with
     a JS `zoom` control (the toolbar). On touch devices we additionally allow
     the OS pinch gesture to scale the preview container natively: touch-action
     `pinch-zoom` opts the pane into browser-native pinch scaling without the
     pane intercepting it for scrolling. This is purely additive — the existing
     toolbar zoom (postMessage → iframe setZoom) is unchanged, and on a desktop
     (fine pointer) nothing here applies. We never hide/opacity the iframe (that
     would trigger the Chromium 1fps throttle), so the gesture scales the live,
     visible preview. */
  @media (pointer: coarse) {
    .preview-pane {
      touch-action: pinch-zoom;
    }
  }

</style>
