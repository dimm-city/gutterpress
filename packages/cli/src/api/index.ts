/**
 * Runtime library API for gutterpress.
 *
 * Consumers (the bundled Electron + SvelteKit desktop, programmatic users)
 * import from `gutterpress` and call these functions with the same
 * shape the citty CLI builds from argv — no subprocess, no JSON IPC.
 *
 * Example:
 *   import { runBuild, startPreviewServer } from "gutterpress";
 *   const { url, stop } = await startPreviewServer({ input: "./book", installSignalHandlers: false });
 *   await runBuild({ inputDir: "./book", format: "pdf", outDir: "./out", rawArgs: {} });
 */

export {
  runBuild,
  splitOutPath,
  BuildError,
  type BuildFormat,
  type PdfxFlavor,
  type BuildRunnerOptions,
  type BuildRunnerResult,
  type SplitOutPath,
  type EngineBrowser,
  type EngineSession,
} from "../lib/build-runner";

// Host implementations of the EngineBrowser/EngineSession contract (the
// desktop's Electron host) share these contract-level values with the CLI's
// own CDP sessions — one definition of "document ready", one print-quality
// contract, and one milestone floor (every Browser producer asserts it at
// construction), so the hosts cannot drift.
export { DEFAULT_PRINT_OPTS, RENDERER_CRASHED, readyProbeExpr, assertMilestone } from "../engine/shared/cdp";

export {
  startPreviewServer,
  type PreviewServerHandle,
  type StartPreviewServerOptions,
} from "../server";

export type { PreviewServerOptions } from "../types";

export {
  loadManifestWithPath,
  resolveConfig,
  MANIFEST_FILENAMES,
  hasProjectManifest,
} from "../lib/manifest";

export type {
  GutterpressManifest,
  ResolvedConfig,
} from "../schema/manifest.types";

export type {
  GutterpressPlugin,
  GutterpressPluginExport,
  GutterpressPluginMetadata,
} from "../lib/markdown/plugins";

export {
  getSystemDiagnostics,
} from "../lib/diagnostics";

export type {
  ToolStatus,
  SystemDiagnostics,
} from "../lib/diagnostics";

export {
  detectProjectSource,
  capabilitiesFor,
  findEnclosingRepoDir,
  repoSubPath,
  repoRootForSource,
} from "../lib/project-source";

export type {
  ProjectSource,
  ProjectCapabilities,
} from "../lib/project-source";

// ── Project scaffolding (#25) ─────────────────────────────────────────────────
export {
  scaffoldProject,
  adoptFolder,
  slugifyProjectName,
  escapeYamlScalar,
} from "../lib/project-scaffold.ts";
export { ensureProjectGitignore } from "../lib/project-gitignore.ts";

export type {
  ProjectTemplateId,
  ProjectVersionHistoryMode,
  CreateProjectOptions,
  CustomPageOptions,
  AdoptFolderOptions,
  CreateProjectResult,
  CreateProjectErrorCode,
  CreateProjectError,
} from "../lib/project-scaffold.ts";

// ── Extension scaffolding (#233 / #245) ──────────────────────────────────────
// The sibling of `scaffoldProject`: creates a plugin or theme STARTER PACKAGE
// rather than a book. Shared by `gutterpress new --kind` and any desktop
// surface that offers the same thing, one implementation per CLAUDE.md §7.
export {
  scaffoldExtension,
  resolveExtensionPrefix,
  EXTENSION_KINDS,
  EXTENSION_KIND_ALIASES,
  extensionKindFor,
  RESERVED_PREFIX,
} from "../lib/extension-scaffold.ts";
export type {
  ExtensionKind,
  ExtensionKindAlias,
  ScaffoldExtensionOptions,
  ScaffoldExtensionResult,
} from "../lib/extension-scaffold.ts";

// ── Presets & publish targets (ADR 0008) ─────────────────────────────────────
// The registries are the single source of truth for pickers (the desktop
// wizard's preset choice, target selectors) and for CLI flag validation.
export { PRESET_IDS, PRESETS } from "../lib/presets.ts";
export type { PresetId, VendorPreset } from "../lib/presets.ts";
export {
  TARGETS,
  TARGET_IDS,
  bookTargets,
  canonicalTargetId,
  hasOwnRules,
  isOldPublishForm,
  publishTargetFor,
  ruleTargets,
  targetFormat,
} from "../lib/targets.ts";
export type { TargetFileFormat } from "../lib/targets.ts";
export type { PublishTarget, TargetOverlay } from "../lib/targets.ts";

// ── Project templates (#29) ───────────────────────────────────────────────────
export {
  listBuiltInTemplates,
  listCustomTemplates,
  saveProjectAsTemplate,
  importTemplateFromFolder,
  BUILT_IN_TEMPLATE_IDS,
} from "../lib/project-templates.ts";
export type {
  TemplateInfo,
  SaveProjectAsTemplateOptions,
} from "../lib/project-templates.ts";

// ── Snippets (#29) — book, extension (#242) and core levels ─────────────────
// See `snippets.ts`'s header for the levels and their precedence.
export {
  extractVariables,
  substituteVariables,
  listSnippets,
  saveSnippet,
  deleteSnippet,
  listMergedSnippets,
  listMarkerComponents,
  listLocationVariants,
  SNIPPETS_DIR,
} from "../lib/snippets.ts";
export type { LocationVariant, MarkerComponent, SnippetEntry, SnippetSource } from "../lib/snippets.ts";

// ── Extension manager (#265) — the one rail ──────────────────────────────────
export {
  listProjectExtensions,
  describeExtension,
  addExtension,
  checkExtensionUpdates,
  listNpmVersions,
  updateExtensions,
  removeExtension,
  setExtensionEnabled,
  reorderExtensions,
  validateProjectExtensions,
  readExtensionCss,
  listBundledExtensions,
  addBuiltInStyleSet,
  BUILT_IN_LOOKS,
  sameExtension,
  EXTENSIONS_DIR,
  PLUGINS_DIR,
} from "../lib/extension-manager.ts";
export type {
  ProjectExtensionEntry,
  ExtensionValidationResult,
  BundledExtensionInfo,
  ExtensionSourceKind,
  AddExtensionOptions,
  ExtensionUpdateCheck,
  ExtensionUpdateResult,
  CheckExtensionUpdatesOptions,
  UpdateExtensionsOptions,
} from "../lib/extension-manager.ts";
export {
  BUNDLED_EXTENSIONS,
  BUNDLED_EXTENSION_DETAILS,
  bundledExtension,
  isBundledExtension,
  isPathSpecifier,
  parseExtensionSpecifier,
} from "../lib/extension-specifier.ts";
export type { BundledExtension, ParsedExtensionSpecifier } from "../lib/extension-specifier.ts";

// ── Restoring pinned extensions ──────────────────────────────────────────────
// Downloaded copies are not in a book's git history; this downloads a missing
// pinned version again. Called by build/validate/preview and the desktop's
// book-open path — never by the (offline) loader.
export { restorePinnedExtensions, restoreFailureMessage } from "../lib/extension-restore.ts";
export type { RestorePinnedOptions, RestoreResult, RestoreFailure, RestoreProgress } from "../lib/extension-restore.ts";

// ── Extension package import — .zip / .css / URL ─────────────────────────────
// The zip/css sub-importers and pure decision helpers stay module-private
// (extension-import.ts exports them for its own unit tests).
export { importExtensionFromFile, importExtensionFromUrl } from "../lib/extension-import.ts";
export type { ExtensionImportResult, ExtensionImportWarning } from "../lib/extension-import.ts";

// ── Extension discovery (#246) — npm search ──────────────────────────────────
// npm IS the registry: a Gutterpress extension tags itself `gutterpress`, a
// plain markdown-it plugin is found by `markdown-it-plugin`. Fetched ON
// DEMAND by `gutterpress ext search` and the desktop's "Find more on npm" box
// — never by the loader/build/preview/validate paths.
export {
  MAX_SEARCH_BYTES,
  SEARCH_KEYWORDS,
  searchNpmExtensions,
} from "../lib/extension-search.ts";
export type {
  ExtensionSearchKind,
  NpmExtensionMatch,
  NpmExtensionSearchResult,
  SearchNpmExtensionsOptions,
} from "../lib/extension-search.ts";
export { DEFAULT_NPM_REGISTRY, npmRegistryUrl } from "../lib/npm-registry.ts";

// ── Unified extension package format (#241, #276) — package.json ─────────────
// The metadata reader + resolver `extension-manager.ts` (a look is "styles
// only") and `markdown/plugins.ts` (a plugin is "markdown only") both build
// on. One file describes every extension: npm's own `name`/`description`/
// `author`/`keywords`/`main`, plus a `"gutterpress"` block for
// `styles`/`markdown`/`snippets`/`components`/`preview`.
// Exported here — not just used internally — because a "list installed
// extensions" surface resolves a folder's full declared shape through
// exactly this, not a re-implementation. `snippets.ts`'s `listMergedSnippets`
// (#242, now implemented — see that module) is the first such surface;
// `pathEscapesFolder` is exported specifically for its tolerant per-field
// containment check. A future `components.yaml` catalog reader is the
// remaining one still to come.
export {
  EXTENSION_MANIFEST_FILENAME,
  readExtensionMeta,
  extensionStyleList,
  extensionEntry,
  extensionCarries,
  assertExtensionContained,
  pathEscapesFolder,
  resolveExtension,
} from "../lib/extension-manifest.ts";
export type {
  ExtensionMetadata,
  ResolvedExtension,
  ExtensionCarries,
} from "../lib/extension-manifest.ts";

// ── Stylesheet resolution (renderer links them; editor edits them — one source) ──
export { listProjectStyles, resolveActiveStyles } from "../lib/style-resolver.ts";
export type { ProjectStyle } from "../lib/style-resolver.ts";

// ── Project configuration view (#PCV) — author-facing manifest field writers ──
export {
  readManifestFields,
  setManifestFields,
  setActiveStyles,
} from "../lib/manifest-config.ts";
export type { ProjectConfigFields } from "../lib/manifest-config.ts";

// ── Page geometry (#357) — the manifest's size and margins, read and written there ──
export { readPageSetup, setPageSetup } from "../lib/page-size.ts";
export type { PageMargin, PageSetup, PageSetupChange, PageSizeChoice, PageSizePoints } from "../lib/page-size.ts";

export {
  providerFor,
  isNoChangesError,
  listUnversionedChanges,
  whenGitIdle,
  AUTO_SNAPSHOT_MESSAGE,
  RESTORE_BACKUP_MESSAGE,
  HISTORY_PAGE_LIMIT,
  listRevisions,
  createRevision,
  revisionNameFrom,
  switchBranch,
  repairInterruptedSwitch,
  takeSwitchRepairNotice,
  unfinishedSwitchMessage,
  unfinishedSwitchState,
  keepUnfinishedSwitchAsIs,
  listRepairCopies,
  restoreRepairCopy,
  discardRepairCopy,
  SWITCH_BRANCH_SNAPSHOT_MESSAGE,
} from "../lib/source-provider.ts";

export type {
  ListHistoryOptions,
  HistoryPage,
  UnversionedChanges,
  Revision,
  RevisionList,
  RepairCopy,
  UnfinishedSwitch,
  CreateRevisionOptions,
  SwitchBranchOptions,
  SwitchBranchResult,
} from "../lib/source-provider.ts";

// ── Versions view (#408): what a version changed, what is online, a version's files ──
export {
  describeVersions,
  listVersionChanges,
  compareVersionFile,
  compareWithOnline,
  compareWithOnlineFile,
  bookAtVersion,
} from "../lib/version-changes.ts";
export type { VersionEntry, VersionFileChange, ComparedFile, OnlineComparison } from "../lib/version-changes.ts";

// ── Drafts by file: compare, combine, put files back, decide a passage ────────
export {
  compareWithMainDraft,
  compareWithMainDraftFile,
  countNotInMainDraft,
  filesToDecide,
  combineDraft,
  restoreFiles,
  decidePassage,
} from "../lib/draft-changes.ts";
export type { DraftComparison, CombineDraftResult, RestoreSource, FileToDecide } from "../lib/draft-changes.ts";

// ── Host-timer cadence policy (auto-snapshot / auto-sync delays) ──────────────
export {
  autoSnapshotDelayMs,
  autoSyncDelayMs,
  isGitInternalPath,
  AUTO_SNAPSHOT_DEFAULT_MINUTES,
  AUTO_SYNC_MIN_MINUTES,
  AUTO_SYNC_MAX_MINUTES,
  AUTO_SYNC_DEFAULT_MINUTES,
  AUTO_SYNC_PUSH_INTERVAL_MINUTES,
} from "../lib/host-policy.ts";

export type {
  AutoSnapshotPolicy,
  AutoSyncPolicy,
} from "../lib/host-policy.ts";

// ── Remote Git: auth, discovery, clone (#15) ──────────────────────
export {
  FileTokenStore,
  defaultConfigDir,
  extractUrlCredential,
} from "../lib/remote-auth/token-store.ts";

export type {
  HostCredential,
  RedactedCredential,
  TokenStore,
  UrlCredentialExtraction,
} from "../lib/remote-auth/token-store.ts";

export { moveAppStores } from "../lib/remote-auth/move-app-stores.ts";
export type { MovedAppStores } from "../lib/remote-auth/move-app-stores.ts";

export {
  GitHubAuthProvider,
  resolveGitHubClientId,
  GITHUB_HOST,
} from "../lib/remote-auth/github-auth.ts";

export type {
  HostCallbacks,
  DeviceCodeInfo,
  GitHubAuthProviderOptions,
} from "../lib/remote-auth/github-auth.ts";

// ── Google Drive publish auth (#221) — mirrors the GitHub exports above ─────
export {
  GoogleAuthProvider,
  resolveGoogleClientId,
  resolveGoogleClientSecret,
  revokeGoogleCredential,
  requireGoogleClientCredentials,
  pkceChallengeFromVerifier,
  GDRIVE_HOST,
  GOOGLE_NOT_CONFIGURED_MESSAGE,
} from "../lib/publish/google-auth.ts";

export type {
  GoogleHostCallbacks,
  GoogleAuthProviderOptions,
} from "../lib/publish/google-auth.ts";

export { connectGoogleDrive } from "../lib/publish/connect-google.ts";
export { driveFolderForRun } from "../lib/publish/providers/gdrive.ts";
export type {
  ConnectGoogleDriveOptions,
  ConnectGoogleDriveResult,
} from "../lib/publish/connect-google.ts";

export {
  listGitHubRepositories,
  listGitHubRepositoriesPage,
  listGitHubBranches,
  listRepoBooks,
} from "../lib/remote-auth/github-repos.ts";

export type {
  RemoteRepository,
  RemoteBranch,
  RepoBook,
} from "../lib/remote-auth/github-repos.ts";

export {
  setUpOnlineBackup,
  isValidRepositoryName,
} from "../lib/remote-auth/online-backup.ts";

export type {
  BackupTarget,
  BackupSetupResult,
  BackupSetupFailureReason,
  BackupSetupStep,
  SetUpOnlineBackupOptions,
} from "../lib/remote-auth/online-backup.ts";

export {
  cloneRepository,
  sanitizeCloneFolderName,
} from "../lib/remote-auth/clone.ts";

export type {
  CloneRepositoryOptions,
  CloneRepositoryResult,
  CloneProgressEvent,
} from "../lib/remote-auth/clone.ts";

// ── Advanced Setup: diagnostics + generic token flow (#14) ──
export {
  testRemoteAccess,
  isSshRemoteUrl,
} from "../lib/remote-auth/test-access.ts";

export type {
  RemoteAccessResult,
  RemoteAccessFailureReason,
  TestRemoteAccessOptions,
} from "../lib/remote-auth/test-access.ts";

export {
  connectGenericHost,
  knownForgeTokenUrl,
} from "../lib/remote-auth/generic-auth.ts";

export type {
  GenericTokenConnectInput,
  GenericAuthOptions,
} from "../lib/remote-auth/generic-auth.ts";

export {
  diagnoseProjectRemote,
  parseRemoteOrigin,
  forgeKindForHost,
} from "../lib/remote-auth/diagnose.ts";

export type {
  ProjectRemoteDiagnosis,
  DiagnoseProjectRemoteOptions,
  RemoteProtocol,
  RemoteGuidanceId,
  ForgeKind,
} from "../lib/remote-auth/diagnose.ts";

// ── Sync (#15 sync phase) ───────────────────────────────────────
export {
  syncProject,
  refreshRemoteCopies,
  lastOnlineCheck,
  forgetOnlineCheckFor,
  localBackupStatus,
  checkRemoteUpdates,
  SYNC_SNAPSHOT_MESSAGE,
} from "../lib/remote-auth/sync.ts";
export { renameRevision, deleteRevision } from "../lib/remote-auth/revisions.ts";
export type { RenameRevisionOptions, DeleteRevisionOptions } from "../lib/remote-auth/revisions.ts";
export {
  repairOnlineBackup,
  previewRepair,
  REPAIR_SNAPSHOT_MESSAGE,
  type RepairPreview,
  type RepairOnlineBackupOptions,
  type RepairOnlineBackupResult,
} from "../lib/remote-auth/repair.ts";
export {
  scorchedEarth,
  type ScorchedEarthOptions,
  type ScorchedEarthResult,
} from "../lib/remote-auth/scorched-earth.ts";

export type {
  SyncOutcome,
  SyncProjectOptions,
  KeptBothFile,
} from "../lib/remote-auth/sync.ts";

export type {
  SnapshotEntry,
  InitVersionHistoryOptions,
  SnapshotOptions,
  RestoreSnapshotOptions,
  SourceProvider,
} from "../lib/source-provider.ts";

// ── Publish providers (#35) — node-side only; the renderer reaches these
// through the desktop's /api/publish/* server routes. ─────────────────────────
export {
  runPublish,
  resolvePublishRequest,
  resolvePublishFormat,
  checkTargetSetup,
} from "../lib/publish/run-publish.ts";
export type {
  RunPublishOptions,
  RunPublishResult,
} from "../lib/publish/run-publish.ts";

// ── The one publish run (ADR 0012): both views call this and show its progress.
export { publishBook, publishPlan, renderPhases } from "../lib/publish/publish-book.ts";
export { localPublishDir } from "../lib/publish/providers/local-folder.ts";
export type {
  PublishStep,
  PublishProgress,
  CheckFinding,
  PublishedFile,
  TargetStatus,
  TargetResult,
  PublishBookResult,
  PublishBookOptions,
  PublishBookDeps,
} from "../lib/publish/publish-book.ts";
export { explainBuildFailure, explainSendFailure, isCanceled } from "../lib/publish/explain.ts";
export type { Failure, FailureCode } from "../lib/publish/explain.ts";

export {
  listPublishProviders,
  publishProviderFor,
} from "../lib/publish/registry.ts";

// Publishing plugins (experimental, #381): built-ins plus a book's plugins.
export {
  listBookPublishProviders,
  resolvePublishProvider,
} from "../lib/publish/plugin-provider.ts";
export type { PublishBook } from "../lib/publish/plugin-provider.ts";

export { connectPublishProvider, disconnectPublishCredential } from "../lib/publish/connect.ts";
export type {
  ConnectPublishProviderOptions,
  DisconnectPublishCredentialOptions,
} from "../lib/publish/connect.ts";

export {
  publishConnectionStatus,
  publishCredentialKey,
  listPublishAccounts,
} from "../lib/publish/types.ts";
export type { PublishSavedAccount } from "../lib/publish/types.ts";

export { PublishSelectionsStore } from "../lib/publish/selections.ts";
export type { PublishAccountSelection } from "../lib/publish/selections.ts";

export {
  readPublishSettings,
  savePublishSettings,
  setBookTarget,
  setPublishProviderConfig,
} from "../lib/publish/manifest-publish.ts";

export type {
  PublishProvider,
  PublishProviderId,
  PublishProviderInfo,
  PublishProviderKind,
  PublishConfigField,
  PublishArtifact,
  PublishArtifactFormat,
  PublishAuthStatus,
  PublishDeps,
  PublishDestinationStatus,
  PublishListingMetadata,
  PublishOutcome,
  PublishProduct,
  PublishProject,
  PublishRequest,
  PreflightIssue,
  CommandRunner,
  CommandResult,
  PublishPluginContext,
  PublishPluginFunction,
  PublishPluginResult,
} from "../lib/publish/types.ts";


// Structured operation logger (node-side only; the SPA never value-imports it).
export { resolveLogger } from "../lib/remote-auth/operation-log.ts";
export type { OperationLogger, LogData } from "../lib/remote-auth/operation-log.ts";
