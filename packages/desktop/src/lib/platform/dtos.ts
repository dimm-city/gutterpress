/**
 * Desktop-facing DTOs — plain data shapes returned by the
 * server routes under `src/routes/api/**`, plus a handful of app-local view
 * types (extension manager, style resolver, media panel, …).
 *
 * These are NOT part of the `HostServices`/`ElectronBridge`/`Platform` seam
 * (that lives in `./contract.ts`) — they are the request/response payload
 * shapes `#lib/api.ts` and its consumers use. Most mirror an equivalent type
 * in `gutterpress` (the lib) and are defined locally here so the SPA
 * never value-imports the lib into the renderer bundle (§8).
 *
 * Pure type/interface/type-alias declarations ONLY — no runtime values, no
 * imports from `./contract` (that would create a cycle; `contract.ts` is the
 * one that imports FROM this file, not the reverse).
 */
import type { ProjectSource, ProjectCapabilities, NpmExtensionMatch } from "gutterpress";

// ── Unsaved-changes / recovery types (#44) ────────────────────────────────────
//
// `RecoveryEntry` is the DTO the /api/recovery/* routes return.
// `EditorBufferPhase` has no importers — EditorBuffer
// (editor/buffer-state.svelte.ts) declares its own identical copy of the
// union locally instead of importing this one.

/** Lifecycle of the in-app editor buffer relative to disk (#44). Unused here —
 *  see the header note above. */
export type EditorBufferPhase = "clean" | "dirty" | "saving" | "error";

/**
 * One pending crash-recovery snapshot (#44), stored under
 * `<userData>/recovery/`. `savedAt` is epoch ms of the snapshot; `baseMtimeMs`
 * is the disk mtime the snapshot was taken against, so launch-time recovery can
 * skip entries the user has since saved or that an external edit superseded.
 */
export interface RecoveryEntry {
  filePath: string;
  recoveryPath: string;
  savedAt: number;
  baseMtimeMs: number;
}

// ── Project classification (#12, repo-root sessions) ─────────────────────────

/** One book (manifest-containing folder) found inside a classified repo. */
export interface ProjectClassificationBook {
  /** Absolute path to the book folder. */
  path: string;
  /** Display title — the folder's basename (background-scan convention). */
  title: string;
  /** Book's path relative to the repo root, forward-slash form; "" at the repo root. */
  subPath: string;
}

/**
 * Result of classifying an opened folder (#12). `repoRoot`/`books` are
 * present only when `source` is a `local-git-folder` with discoverable
 * sibling books (repo-root sessions): the host BFS-scans the repo root
 * for manifest-containing folders so the desktop can decide which book is
 * "active" (see `project-session-controller.svelte.ts`'s
 * `resolveActiveBookDir`).
 */
export interface ProjectClassification {
  source: ProjectSource;
  capabilities: ProjectCapabilities;
  /** Whether the folder passed to classification contains a recognized manifest. */
  hasManifest: boolean;
  /** Repo root, present when `source.type === "local-git-folder"`. */
  repoRoot?: string;
  /** Sibling books inside `repoRoot`, sorted by `subPath`. */
  books?: ProjectClassificationBook[];
  /** The book last open in `repoRoot`, when the app remembers one. */
  lastActiveBook?: string;
  /** An interrupted revision switch was put right as the book opened; plain-words message. */
  repairNotice?: string;
  /** A switch is still unresolved after opening: saving is paused until it is settled in Drafts. */
  unfinishedSwitch?: boolean;
}

// ── Local version history (#13) ───────────────────────────────────────────────
//
// SnapshotEntry, SnapshotPage, RestoreVersionResult are IPC-shared and live in
// shared-types.ts (re-exported by contract.ts). ListSnapshotsOptions is a
// renderer-only request shape, so it stays here.

/** Paging inputs for {@link HostServices.listSnapshotsPage}. */
export interface ListSnapshotsOptions {
  /** Max entries per page (host default: 100). */
  limit?: number;
  /** Continuation cursor: the id of the previous page's LAST entry. */
  before?: string;
}

/**
 * One CSS print-safety warning (#39). Mirrors the lib's `PrintSafeWarning`
 * (packages/cli/src/lib/printsafe.ts) — defined locally so the SPA never imports
 * the lib (and its postcss/node deps) into the renderer bundle.
 */
export interface PrintSafeWarning {
  rule: string;
  severity: "error" | "warning";
  message: string;
  line: number;
  column: number;
}

/**
 * One row in the Problems panel (#28). Mirrors the lib's `CheckResult`
 * (packages/cli/src/checks/types.ts) plus a resolved absolute path — defined
 * locally so the SPA never value-imports the lib (§8).
 */
export interface ProblemEntry {
  /** Absolute path of the offending file, when the check reported one. */
  filePath?: string;
  /** Project-relative display path (falls back to the basename). */
  file?: string;
  /** 1-based line number, when known. */
  line?: number;
  column?: number;
  severity: "error" | "warning" | "info";
  message: string;
  /** Originating check id (e.g. "source.links.local-refs"). */
  source: string;
  /** The kind of finding within its check (e.g. "raw_html"), when it has one. */
  code?: string;
}

// ── Extension manager (#265) — the one rail ──────────────────────────────────
//
// Mirror the lib's extension-manager / extension-import types — defined
// locally so the SPA never value-imports the lib (§8). A look is
// an extension that carries styles; a feature is one that carries markdown;
// a component library carries both — ONE list, ONE entry shape.

/** How an `extensions:` entry resolves — the form of its specifier decides. */
export type ExtensionSourceKind = "bundled" | "path" | "npm";

/** What an extension declares it ships. */
export interface ExtensionCarries {
  markdown: boolean;
  styles: boolean;
  snippets: boolean;
  components: boolean;
  /** A publishing plugin (experimental, #381). */
  publish?: boolean;
}

/** One configured extension, as listed for the desktop. */
export interface ProjectExtensionEntry {
  /** The specifier exactly as written in the manifest — the stable ref every
   *  mutating call takes (`setEnabled`, `remove`, `reorder`, `readCss`). */
  use: string;
  kind: ExtensionSourceKind;
  /** Package name (bundled, npm) or the path specifier (path). */
  name: string;
  /** Exact pinned version, from the specifier, for an npm entry. */
  version?: string;
  /** Named module export selected as the plugin function. */
  export?: string;
  /** Per-project enable flag (manifest `enabled: false` = off). */
  enabled: boolean;
  /** Display name: the metadata's `name`, else the package name / folder name. */
  label: string;
  description?: string;
  author?: string;
  /** Preview image path relative to the extension folder, when declared. */
  preview?: string | null;
  /** What it declares — the Extensions tab names each kind in its row caption. */
  carries: ExtensionCarries;
  /** Absolute folder its metadata was read from. Absent for a bundled name,
   *  a bare JS file, an uninstalled npm entry, or a missing path. */
  dir?: string;
  /** Non-fatal notices: "Not installed …", "Not pinned …", "Not found: …". */
  warnings?: string[];
}

/** Result of load-testing one configured extension. */
export interface ExtensionValidationResult {
  use: string;
  kind: ExtensionSourceKind;
  /** Mirrors the manifest enable flag. Disabled extensions are not load-tested. */
  enabled: boolean;
  /** `true` when the extension loaded OK (or is disabled and skipped). */
  ok: boolean;
  /** The loader's fail-fast error message when `ok` is `false`. */
  error?: string;
}

/** A bundled extension (compiled into Gutterpress) the author can turn on — "Add" writes `use`. */
export interface BundledExtensionInfo {
  use: string;
  /** Short plain-language name (the row title). */
  label: string;
  description: string;
  /** A look (styles only), as opposed to a markdown feature. */
  look: boolean;
}

/** A non-fatal issue surfaced after a successful `.zip`/`.css`/URL import (#106). */
export interface ExtensionImportWarning {
  code: "print-safety" | "no-theme-json" | "unnamed-theme" | "extra-files";
  message: string;
}

/** Outcome of importing a look from a `.zip` package, a bare `.css` file, or a URL. */
export interface ExtensionImportResult {
  entry: ProjectExtensionEntry;
  warnings: ExtensionImportWarning[];
}

// ── Extension search (#246) — npm ────────────────────────────────────────────
// One npm package the registry returned for the `gutterpress` /
// `markdown-it-plugin` keywords, re-exported (not re-declared) so a
// search-list consumer doesn't need a second import.
export type { NpmExtensionMatch };

/**
 * Result of searching npm. A fetch/parse failure is DATA (`ok: false`), never
 * a thrown error or an HTTP 500 — the search route always resolves, and the
 * Extensions tab shows `message` as one quiet line under the search box.
 */
export type ExtensionSearchResult =
  | { ok: true; matches: NpmExtensionMatch[]; total: number }
  | { ok: false; message: string };

// ── Extension updates — npm ──────────────────────────────────────────────────
// Mirrors the lib's `ExtensionUpdateCheck` (packages/cli/src/lib/
// extension-manager.ts) — defined locally so the SPA never value-imports the
// lib (§8).

/** One pinned npm extension against npm's `latest` tag (or, with pre-releases, its newest version). */
export interface ExtensionUpdateCheck {
  /** The specifier as written in the manifest (`name@current`). */
  use: string;
  name: string;
  current: string;
  latest: string;
  /** `latest` is newer than `current`. */
  outdated: boolean;
}

/**
 * Result of checking npm for updates. A fetch failure is DATA (`ok: false`),
 * never a thrown error or an HTTP 500: the Extensions tab shows one quiet line
 * and the list itself is never blocked by the network.
 */
export type ExtensionUpdatesResult =
  | { ok: true; checks: ExtensionUpdateCheck[] }
  | { ok: false; message: string };

/**
 * Every published version of one npm package, newest first, pre-releases
 * included (the version picker's list). A fetch failure is DATA (`ok: false`),
 * as for search and updates.
 */
export type ExtensionVersionsResult =
  | { ok: true; versions: string[] }
  | { ok: false; message: string };

// ── Style resolver (CSS editor) ───────────────────────────────────────────────
//
// Mirrors the lib's `ProjectStyle` (packages/cli/src/lib/style-resolver.ts) —
// defined locally so the SPA never value-imports the lib (§8).

/** One resolvable project stylesheet surfaced to the CSS-editor picker. */
export interface ProjectStyle {
  /** Absolute path to the `.css` file (the editor's open key). */
  path: string;
  /** Project-relative, "/"-separated display name (e.g. `styles/print.css`). */
  displayName: string;
  /** True when the stylesheet is in the manifest `styles:` list (the active set). */
  active: boolean;
}

// ── The book's stylesheet, for the design settings (#454) ────────────────────
//
// Mirrors the lib's `BookCss` (packages/cli/src/lib/book-css.ts), served by
// `api/style/book-css` — defined locally so the SPA never value-imports the
// lib (§8).

/** Where one chunk of the book's stylesheet comes from. */
export type CssChunkOrigin =
  | { kind: "core" }
  /** One extension's CSS: `file` (project-relative) for one of its stylesheets, none for its `css` export. */
  | { kind: "extension"; name?: string; layer?: string; file?: string }
  /** One of the book's own `styles:` sheets (project-relative). */
  | { kind: "book"; file?: string };

/** One root-level `:root` custom property, as a chunk declares it (`@internal` ones are left out). */
export interface RootToken {
  name: string;
  /** The value as written (comments and trailing space included), so writing it back restores it. */
  value: string;
  /** An `@label` annotation's text. */
  label?: string;
  /** An `@group` annotation. */
  group?: string;
  /** The cascade layer its `:root` rule is in, dotted; absent when unlayered. */
  layer?: string;
}

/** One chunk of the book's stylesheet, with the custom properties it declares. */
export interface BookCssChunk {
  origin: CssChunkOrigin;
  css: string;
  tokens: RootToken[];
}

/** The book's stylesheet in cascade order: joined with blank lines, it cascades as the built book's does. */
export interface BookCss {
  chunks: BookCssChunk[];
}

/** One pending token change: a new value, or null to take the book's declaration out. */
export interface TokenUpdate {
  name: string;
  value: string | null;
}

// Built by `DesignSectionController` from `BookCss`. One editable `:root`
// custom property surfaced to the guided Design panel.
// `font` = a font-family stack (curated dropdown + free text); `number` = a
// unitless number (e.g. `--leading: 1.55`) — same numeric control as `length`,
// just with no unit suffix.
export type StyleTokenKind = "color" | "length" | "text" | "font" | "number";
export interface StyleToken {
  /** The custom-property name, e.g. `--heading-color`. */
  name: string;
  /** Its value as the sample page computes it, e.g. `#cc0000` or `1.5rem`. */
  value: string;
  /** Which guided control to render. */
  kind: StyleTokenKind;
  /** Human label derived from the name, e.g. "Heading color". */
  label: string;
  /** For `length`/`number`: the numeric part. */
  number?: number;
  /** For `length`: the unit (px, rem, em, …). Absent for `number`. */
  unit?: string;
  /**
   * Theme-author-curated display group, from an `@group` annotation comment
   * above the declaration (issue #244) — see the lib's `root-tokens.ts` for
   * the annotation grammar. Absent for every token in
   * a theme that carries no annotations at all, which is what keeps an
   * unannotated theme's panel identical to the pre-#244 heuristic grouping. A
   * token with `group` set is shown under that named heading instead of the
   * heuristic Fonts/Colors/Sizes/Other bucket its `kind` would otherwise put
   * it in.
   */
  group?: string;
}

export interface RecentFolderEntry {
  key: string;
  displayName: string;
  title: string;
  openedAt: string;
  exists: boolean;
}

export interface FavoriteEntry {
  key: string;
  displayName: string;
  title: string;
  exists: boolean;
}

/** A Gutterpress project discovered by the background scan (#27). */
export interface DiscoveredProject {
  path: string;
  title: string;
}

// ── Advanced Setup (#14) ──────────────────────────────────────────────────────
//
// RemoteAccessResult and ProjectRemoteDiagnosis are IPC-shared and live in
// shared-types.ts (re-exported by contract.ts). The refined ForgeKind /
// RemoteGuidanceId named aliases below give consumers more semantic type names.

/** Why a remote-access probe failed, in machine-readable form. */
export type RemoteAccessFailureReason =
  | "auth"
  | "not-found"
  | "unreachable"
  | "ssh-unsupported"
  | "insecure-transport"
  | "tls"
  | "unknown";

/** Recognized forge families, for per-provider guidance copy. */
export type ForgeKind =
  | "github"
  | "gitea"
  | "forgejo"
  | "gitlab"
  | "bitbucket"
  | "azure"
  | "generic";

/** Machine-readable next-step hint the UI maps to author copy. */
export type RemoteGuidanceId =
  | "local-only"
  | "connect-github-to-sync"
  | "https-connect-server"
  | "ready-to-sync"
  | "ssh-use-own-tools";

/** "Report a problem" bundle (`api.report.bundle`). Mirrors `#lib/server/problem-report.ts`. */
export interface ProblemReport {
  /** Full Markdown report (system + book summary + app-log tail) for the clipboard. */
  report: string;
  /** System + book sections, for the issue form's Diagnostics field. */
  diagnostics: string;
  /** The log tail (or why there is none), for the issue form's App log field. */
  log: string;
}

/** One diagnostic log file the host can list (userData/logs, newest first). */
export interface LogFileEntry {
  /** File name (e.g. "my-book.log"). */
  name: string;
  /** Absolute path — feed to `api.log.read`. */
  path: string;
  /** File size in bytes. */
  sizeBytes: number;
  /** Last-modified time, ISO-8601. */
  modifiedAt: string;
}

// ── Media panel (#47) ─────────────────────────────────────────────────────────
//
// Mirrors the lib's ImageInfo (packages/cli/src/lib/image-inspect.ts) — defined
// locally so the SPA never value-imports the lib (§8).

/** One image file found under the open project folder. */
export interface MediaImageEntry {
  /** File basename ("cover.png"). */
  name: string;
  /** Project-relative path, "/"-separated — also the markdown src to insert. */
  relPath: string;
  /** Absolute path on disk (input to thumbnails / inspection). */
  path: string;
  /** File size in bytes. */
  size: number;
  mtimeMs: number;
}

/** Header-parse result for one image (PNG/JPEG/TIFF). */
export interface MediaImageInfo {
  width: number;
  height: number;
  /** Effective DPI from metadata; 72 when the file carries no density info. */
  xDpi: number;
  yDpi: number;
  hasAlpha: boolean;
  colorSpace: "srgb" | "gray" | "cmyk" | "";
}

/** Detail-view payload: size always; `info` null for unparsed formats (SVG…). */
export interface MediaImageDetails {
  fileSize: number;
  info: MediaImageInfo | null;
}

// ── System diagnostics (Help dialog / doctor) ─────────────────────────────────
//
// Mirrors the lib's tool-probe result plus the route's added desktop/electron
// fields — defined locally so the SPA never value-imports the lib.

/** One diagnosed external tool (or the built-in-Chromium synthetic entry). */
export interface DoctorToolStatus {
  id: string;
  name: string;
  bin: string;
  found: boolean;
  path?: string;
  version?: string;
  usedBy: Array<{ feature: string; severity: "required" | "optional" }>;
  installHint: string;
  /** Set for missing optional tools: how the UI can offer to fix it. */
  install?: { kind: "run"; label: string } | { kind: "download"; url: string };
}

/** `POST /api/doctor/install` result. */
export interface DoctorInstallResult {
  ok: boolean;
  exitCode: number | null;
  output: string;
}

/** Full `/api/doctor` response — system + tool diagnostics for the Help dialog. */
export interface DoctorDiagnostics {
  libVersion: string;
  desktopVersion: string;
  electronVersion: string;
  chromeVersion: string;
  platform: { os: string; arch: string; release: string; node: string };
  tools: DoctorToolStatus[];
  configDir: string;
  docsUrl: string;
}

// ── Linux AppImage application-menu integration (#119) ───────────────────────
//
// Mirrors `electron/appimage-integration.ts`'s result shapes — declared here so
// the SPA never imports host code (§8), even type-only.

/** The three fixed per-user destinations the integration manages. */
export interface AppImageIntegrationPaths {
  appImage: string;
  desktopEntry: string;
  icon: string;
}

/** `GET /api/app/appimage-integration` — supported/installed/repair state. */
export interface AppImageIntegrationStatus {
  /** Linux + packaged + running from an AppImage. The Settings action renders only when true. */
  supported: boolean;
  /** Why it is unsupported; `null` when supported. */
  reason: "not-linux" | "not-packaged" | "not-appimage" | null;
  installed: boolean;
  /** Managed files exist but are incomplete or stale — installing again repairs them. */
  needsRepair: boolean;
  /** The running process is already the managed copy. */
  runningManagedCopy: boolean;
  /** Set when the menu entry launches a DIFFERENT build than the running one. */
  staleCopy: AppImageStaleCopy | null;
  paths: AppImageIntegrationPaths;
}

/** Why the menu copy is out of date, with both sides named. */
export interface AppImageStaleCopy {
  /** `"version"`: a different app version. `"build"`: same version, different binary. */
  kind: "version" | "build";
  installedVersion: string | null;
  runningVersion: string;
}

/** Fields both `POST` actions return. */
interface AppImageIntegrationActionBase {
  ok: true;
  /** Plain-language outcome, ready to show verbatim. */
  message: string;
  /** The refreshed status, so the caller never needs a follow-up GET. */
  status: AppImageIntegrationStatus;
}

/** `POST { action: "install" }` — the result of an install or repair. */
export interface AppImageIntegrationInstallResult extends AppImageIntegrationActionBase {
  /** False means "launch it from the menu next time to use the managed copy". */
  runningManagedCopy: boolean;
}

/** `POST { action: "remove" }` — the result of a removal. */
export interface AppImageIntegrationRemoveResult extends AppImageIntegrationActionBase {
  /** The managed files actually deleted; empty when nothing was installed. */
  removed: string[];
}
