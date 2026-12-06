/**
 * ProjectSessionController — the single owner of the open project's
 * capability-classification session state.
 *
 * Centralises the `#12` classification wiring: on folder open the component
 * `reset()`s this state and awaits `classify(dir)` (awaited so a picked
 * folder that isn't itself a book can retarget before any content surface
 * opens — see the book-switcher note below), whose chain never rejects and
 * populates `projectCapabilities`, derives `projectSubPath` (a book's path
 * relative to its repo root; "" when the book IS the repo root), and persists
 * the re-detected source hint via DesktopPrefs. The template reads the public
 * rune getters (`projectCapabilities` / `projectSubPath`). The remote
 * diagnosis is deliberately NOT refreshed from here — the lifecycle controller
 * does it after `currentDir` is assigned, so the SyncController's stale-guard
 * can actually accept the result (see the NOTE in classify()).
 *
 * Single-owner discipline mirrors `SyncController`
 * (`sync-controller.svelte.ts`) and `PageNavController`
 * (`page-nav-controller.svelte.ts`): the component reads the runes and calls the
 * intent methods.
 *
 * Host coupling is injected so this stays testable with fakes and PWA-clean
 * (§8): the host classify round-trip and the DesktopPrefs writer.
 * `ProjectCapabilities` is a type-only import — ZERO `node:*` / lib value
 * imports.
 *
 * Repo-root sessions: `repoRoot` / `books` / `activeBookDir` — when
 * the classified source is a `local-git-folder`, the host also returns the
 * list of books (manifest-containing folders) found inside that repo.
 * `activeBookDir` is derived from that list by {@link resolveActiveBookDir}.
 *
 * The book switcher has `+page.svelte` `await` {@link classify} BEFORE
 * starting the preview/editor/watch pipeline, so a picked folder that isn't
 * itself a book (e.g. a bare multi-book repo root) retargets to
 * `activeBookDir` before any content surface opens. Switching books reuses
 * the same open path at the sibling book's folder — a full re-classify, not a
 * second code path — so `repoRoot`/`books`/capabilities end up identical
 * (same repo), matching the "session identity pinned to repoRoot" design.
 */

import type { ProjectCapabilities } from "../platform/contract";
import type { ProjectClassification, ProjectClassificationBook } from "../platform/dtos";

/** A book (manifest-containing folder) found inside a classified project's repo. */
export type ProjectBookEntry = ProjectClassificationBook;

/**
 * Normalize a path for comparison: collapse `.`/`..`, unify separators, drop a
 * trailing separator. Deliberately string-only — this module is in the SPA and
 * must stay free of `node:path` (§8), and the paths it compares always come
 * from the same host, so they share a separator convention.
 */
function normalizeDirPath(dir: string): string {
  const unified = dir.replace(/\\/g, "/");
  const isAbs = unified.startsWith("/");
  const drive = /^[A-Za-z]:/.exec(unified)?.[0] ?? "";
  const out: string[] = [];
  for (const segment of unified.slice(drive.length).split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (out.length > 0) out.pop();
      continue;
    }
    out.push(segment);
  }
  const joined = out.join("/");
  if (drive) return `${drive}/${joined}`.replace(/\/$/, "") || `${drive}/`;
  return isAbs ? `/${joined}` : joined;
}

/** True if `candidate` IS `root` or sits under it — separator-aware, so `/a/b2` is not inside `/a/b`. */
function isSameOrInside(candidate: string, root: string): boolean {
  return candidate === root || candidate.startsWith(root.endsWith("/") ? root : `${root}/`);
}

/**
 * Resolve which book is "active" after opening `pickedDir` inside a repo whose
 * books (already sorted by `subPath`) are `books`:
 *  - No repo, or the repo has no books at all: the picked folder stays active
 *    (single-folder behaviour — no redirect).
 *  - Exactly one book in the repo: that book is always active, regardless of
 *    which folder was picked (a single-book repo, including a book living at
 *    the repo root, behaves identically to opening it directly today).
 *  - Multiple books: the book that CONTAINS the picked folder is active — the
 *    deepest one, so nested books resolve to the innermost; otherwise (the bare
 *    repo root, or a repo-level folder like `shared/` that belongs to no book)
 *    the book last open in this repo (`lastActiveBook`, when it is still one
 *    of `books`), else the first book alphabetically by `subPath`.
 *
 * A containment match, not an exact `===` compare: with `===` the `books[0]`
 * fallback — meant for "the bare repo root was picked" — fires for ANY
 * non-identical string, so opening a folder INSIDE book B, or B's own path
 * spelled with a trailing slash, silently opens book A instead of the book
 * the author pointed at. Matching is separator-aware, so a
 * prefix sibling (`/repo/beta2` against a `/repo/beta` book) is not "inside" it.
 */
export function resolveActiveBookDir(
  pickedDir: string,
  repoRoot: string | undefined,
  books: ProjectBookEntry[],
  lastActiveBook?: string,
): string {
  if (!repoRoot || books.length === 0) return pickedDir;
  if (books.length === 1) return books[0]!.path;
  const picked = normalizeDirPath(pickedDir);
  let best: ProjectBookEntry | undefined;
  let bestLength = -1;
  for (const book of books) {
    const candidate = normalizeDirPath(book.path);
    if (!isSameOrInside(picked, candidate)) continue;
    // Deepest match wins, so a book nested inside another resolves to the inner.
    if (candidate.length > bestLength) {
      best = book;
      bestLength = candidate.length;
    }
  }
  if (best) return best.path;
  const remembered = lastActiveBook ? normalizeDirPath(lastActiveBook) : null;
  return (books.find((book) => normalizeDirPath(book.path) === remembered) ?? books[0]!).path;
}

export interface ProjectSessionDeps {
  /** Host round-trip: classify a project folder (source type + capabilities). */
  classifyProject: (dir: string) => Promise<ProjectClassification>;
  /** Persist the re-detected source hint (fire-and-forget on the component side). */
  setDesktopPrefs: (prefs: Record<string, unknown>) => Promise<unknown>;
  /**
   * Follow the book's drafts as Drafts reads and settles them (the shared
   * online-copy snapshot): `onChange` gets whether a switch is unfinished.
   * Returns the call that stops following.
   */
  followDrafts?: (dir: string, onChange: (unfinishedSwitch: boolean) => void) => () => void;
}

export class ProjectSessionController {
  // ── Public rune state (read by the template; mutated only via methods) ──────
  /** Capabilities of the open project's source (#12), or null before classify. */
  projectCapabilities = $state<ProjectCapabilities | null>(null);
  /** The book's path relative to its shared repo ("" for standalone projects). */
  projectSubPath = $state("");
  /**
   * Whether the open project's git repo has a configured remote (any protocol),
   * regardless of whether Gutterpress can auto-sync to it. Distinguishes a project
   * that HAS an online copy but isn't Gutterpress-synced (SSH remote, or an HTTPS
   * remote with no stored credential) from a purely local one — so the status
   * bar's control never wrongly reads "Saved on this computer" when an
   * online copy is in fact configured (user feedback). False for non-git folders.
   */
  projectHasRemote = $state(false);
  /** Root of the repo the open folder belongs to; null when there is no repo. */
  repoRoot = $state<string | null>(null);
  /** Books (manifest-containing folders) found inside `repoRoot`; [] when there is no repo. */
  books = $state<ProjectBookEntry[]>([]);
  /** The book the session currently targets, per {@link resolveActiveBookDir}. */
  activeBookDir = $state<string | null>(null);
  /** Manifest presence for the active target; drives the loose-folder setup banner. */
  activeBookHasManifest = $state(true);

  private deps: ProjectSessionDeps;

  // Call-generation guard (the EditorBuffer.loadGen pattern): opens can
  // overlap now that the start screen keeps the window interactive, and a
  // superseded open's classify response resolving AFTER the winner's must not
  // overwrite the shared session runes or persist the wrong projectSource.
  private classifyGen = 0;

  constructor(deps: ProjectSessionDeps) {
    this.deps = deps;
  }

  /**
   * Reset capability session state for a fresh open, before {@link classify}
   * repopulates it. Also
   * invalidates any in-flight classify so its late result is dropped.
   */
  reset(): void {
    this.classifyGen++;
    this.stopFollowing?.();
    this.stopFollowing = null;
    this.projectCapabilities = null;
    this.projectSubPath = "";
    this.projectHasRemote = false;
    this.repairNotice = null;
    this.switchUnfinished = false;
    this.repoRoot = null;
    this.books = [];
    this.activeBookDir = null;
    this.activeBookHasManifest = true;
  }

  /** Set when opening the book put an interrupted switch right (message for the author). */
  repairNotice = $state<string | null>(null);

  /**
   * A revision switch is still unresolved, so saving is paused (#516). Set from the classify result and
   * from the shared drafts snapshot (`unfinishedSwitch`); cleared when Drafts settles it or another book opens.
   */
  switchUnfinished = $state(false);

  /** Stops following the open book's drafts (`followDrafts`). */
  private stopFollowing: (() => void) | null = null;

  /** Follow `dir`'s drafts for this classify; a later classify or reset takes over. */
  private follow(dir: string, gen: number): void {
    this.stopFollowing?.();
    this.stopFollowing =
      this.deps.followDrafts?.(dir, (unfinished) => {
        if (gen === this.classifyGen) this.switchUnfinished = unfinished;
      }) ?? null;
  }

  /**
   * Classify the opened folder (#12) so capability-gated actions (#13/#25) can
   * render, and resolve which book is active before any content pipeline
   * targets a folder. Returns the settled promise so a caller that needs the
   * resolved `activeBookDir` before opening the preview/editor/watch pipeline
   * (the folder picked may not itself be a book) can await it; a failure must
   * never block the preview — it only clears the capabilities.
   */
  classify(dir: string): Promise<void> {
    const gen = ++this.classifyGen;
    return this.deps
      .classifyProject(dir)
      .then((result) => {
        if (gen !== this.classifyGen) return; // superseded by a newer open
        this.projectCapabilities = result.capabilities;
        this.repairNotice = result.repairNotice ?? null;
        this.switchUnfinished = result.unfinishedSwitch === true;
        this.projectSubPath =
          result.source.type === "local-git-folder" ? (result.source.subPath ?? "") : "";
        this.projectHasRemote =
          result.source.type === "local-git-folder" ? result.source.hasRemote : false;
        this.repoRoot = result.repoRoot ?? null;
        this.books = result.books ?? [];
        this.activeBookDir = resolveActiveBookDir(dir, result.repoRoot, this.books, result.lastActiveBook);
        this.activeBookHasManifest =
          this.books.some((book) => book.path === this.activeBookDir) ||
          (this.activeBookDir === dir && result.hasManifest);
        this.deps.setDesktopPrefs({ projectSource: result.source }).catch(() => {});
        // The unfinished-switch flag then follows Drafts' own reads and settles
        // of the book that opens: the resolved one, which becomes currentDir.
        this.follow(this.activeBookDir ?? dir, gen);
        // NOTE: the remote diagnosis (SyncController.refreshSyncDiag) is NOT
        // fired from here. Fired here it would be silently discarded on
        // essentially every open: refreshSyncDiag's stale-guard compares
        // against lifecycle.currentDir, which is only assigned AFTER the
        // (seconds-long) preview start — while the diagnosis (millisecond fs
        // reads) resolves first and fails the compare. It would also be keyed
        // to the PICKED dir while currentDir becomes the retargeted
        // activeBookDir. The lifecycle controller refreshes it right after
        // currentDir is assigned, keyed to the same targetDir (see openFolder).
      })
      .catch(() => {
        if (gen !== this.classifyGen) return;
        this.projectCapabilities = null;
        this.follow(dir, gen);
      });
  }
}
