<script lang="ts">
  /**
   * StatusBar — slim bottom bar hosting the start-screen (Books) button, the
   * book switcher, the one status control, and the Settings, Accounts and
   * Help buttons.
   *
   * Layout (left → right):
   *   [folder → start screen Books] | [book switcher] | [draft] | [status ▾] ··· [settings] [accounts] [help]
   *
   * One status message shows the most useful next thing. A click opens what it
   * is about: a small panel while it is about saving to this computer, the
   * Changes screen otherwise. A reader sees none of this: they get the latest
   * on their own.
   * The line comes from the page (`statusLine`, #lib/save-status), which hands
   * the same one to the Changes screen. The Problems badge stays on the editor
   * toolbar.
   *
   * PWA-clean: all host work via api.* routes (CLAUDE.md §8).
   * No node: builtins or gutterpress value imports.
   */
  import type { DraftActions } from "#lib/components/DraftDialogs.svelte";
  import DraftPicker from "#lib/components/DraftPicker.svelte";
  import BookSwitcher from "#lib/components/BookSwitcher.svelte";
  import Icon from "#lib/components/Icon.svelte";
  import StatusPopover from "#lib/components/StatusPopover.svelte";
  import { tabForStatus, type ScreenTab } from "#lib/routes/changes-screen.ts";
  import type { StatusActionId, StatusLine } from "#lib/save-status.ts";
  import type { ProjectBookEntry } from "#lib/routes/project-session-controller.svelte.ts";

  let {
    /** Currently-open project directory. Bar is shown when non-null. */
    projectDir = null as string | null,
    /** Source mode — the status control only shows for folder sources. */
    sourceMode = "folder" as "folder" | "url",
    /** What the status control says. */
    line,
    /** Saving, sending or getting changes is running: the buttons wait. */
    busy = false,
    /** A reader sees no status control. */
    readerMode = false,
    canSwitchDrafts = false,
    /** What the drafts panel asks for. */
    drafts = null as DraftActions | null,
    onManageDrafts = undefined as (() => void) | undefined,
    /** Books in the open project's repo; switcher shows only when > 1. */
    books = [] as ProjectBookEntry[],
    /** The book the session currently targets. */
    activeBookDir = null as string | null,
    /** Called with a book's folder path when the author switches books. */
    onSwitchBook = undefined as ((path: string) => void) | undefined,
    /** The status was clicked and is not about saving: open the Changes screen, or close it. */
    onStatus = undefined as ((tab: ScreenTab) => void) | undefined,
    /** The button of the status's own panel. */
    onStatusAction = undefined as ((id: StatusActionId) => void) | undefined,
    onOpenSettings = undefined as (() => void) | undefined,
    onOpenHelp = undefined as (() => void) | undefined,
    onOpenAccounts = undefined as (() => void) | undefined,
    /** Called by the folder button: opens the start screen's Books tab. */
    onOpenBooks = undefined as (() => void) | undefined,
  }: {
    projectDir?: string | null;
    sourceMode?: "folder" | "url";
    line: StatusLine;
    busy?: boolean;
    readerMode?: boolean;
    canSwitchDrafts?: boolean;
    drafts?: DraftActions | null;
    onManageDrafts?: () => void;
    books?: ProjectBookEntry[];
    activeBookDir?: string | null;
    onSwitchBook?: (path: string) => void;
    onStatus?: (tab: ScreenTab) => void;
    onStatusAction?: (id: StatusActionId) => void;
    onOpenSettings?: () => void;
    onOpenHelp?: () => void;
    onOpenAccounts?: () => void;
    onOpenBooks?: () => void;
  } = $props();

  // The status control: only for an open folder book, and never for a reader.
  let showStatus = $derived(!!projectDir && sourceMode === "folder" && !readerMode);

  // Screen readers hear a state change, never the minute ticking over: the
  // live region holds `line.announce`, the line without its time, so its text
  // only changes when the state does.

  let popoverOpen = $state(false);
  /** The tab of the screen the status opens; null when it is about saving to this computer: its own small panel. */
  const statusTab = $derived(tabForStatus(line.key));
  const hasPopover = $derived(statusTab === null);
  let statusBtn = $state<HTMLButtonElement | null>(null);
  /** Close the popover; `refocus` puts focus back on the status control (Escape, or an action taken). */
  function closePopover(refocus = false): void {
    popoverOpen = false;
    if (refocus) statusBtn?.focus();
  }

  function clickStatus(): void {
    if (statusTab) onStatus?.(statusTab);
    else popoverOpen = !popoverOpen;
  }

  // Book switcher: only when the open repo actually has more than one book.
  let showBookSwitcher = $derived(!!projectDir && sourceMode === "folder" && books.length > 1);
</script>

<div class="status-bar" role="group" aria-label="Application status">
  <!-- Left cluster: [folder → start screen Books] | [book switcher] | [status].
       A divider precedes each group after the first, so a hidden switcher or
       status control leaves no stray line. Settings and help sit at the far right. -->
  <div class="status-left">
    <button
      class="status-icon-btn"
      onclick={() => onOpenBooks?.()}
      title="Books — open the start screen"
      aria-label="Books — open the start screen"
    >
      <Icon name="folder" size={14} />
    </button>
    {#if showBookSwitcher}
      <span class="divider" aria-hidden="true"></span>
      <BookSwitcher {books} {activeBookDir} onSelect={(path) => onSwitchBook?.(path)} />
    {/if}
    {#if showStatus && canSwitchDrafts && projectDir}
      <span class="divider" aria-hidden="true"></span>
      {#key projectDir}
        <DraftPicker {projectDir} disabled={busy} {drafts} onManage={() => onManageDrafts?.()} />
      {/key}
    {/if}
    {#if showStatus}
      <span class="divider" aria-hidden="true"></span>
      <div class="status-wrap">
        <button
          type="button"
          class="status-control {line.tone}"
          bind:this={statusBtn}
          data-state={line.key}
          onclick={clickStatus}
          title={line.title}
          aria-label={line.text}
          aria-haspopup={hasPopover ? "dialog" : undefined}
          aria-expanded={hasPopover ? popoverOpen : undefined}
        ><Icon name={line.icon} size={13} /><span class="status-text">{line.text}</span></button>
        {#if popoverOpen}
          <StatusPopover {line} {busy} onAction={(id) => { closePopover(true); onStatusAction?.(id); }} onClose={closePopover} />
        {/if}
      </div>
      <!-- Changes only when the state does, never on the minute tick. -->
      <span class="sr-only" aria-live="polite" aria-atomic="true">{line.announce}</span>
    {/if}
  </div>

  <div class="shell-actions" aria-label="Application actions">
    <button class="status-icon-btn" onclick={() => onOpenSettings?.()} title="Settings (Ctrl+,)" aria-label="Settings">
      <Icon name="settings" size={14} />
    </button>
    <button class="status-icon-btn" onclick={onOpenAccounts} title="Accounts" aria-label="Accounts">
      <Icon name="circle-user" size={14} />
    </button>
    <button class="status-icon-btn" onclick={onOpenHelp} title="Help" aria-label="Help">
      <Icon name="circle-help" size={14} />
    </button>
  </div>
</div>

<style>
  .status-bar {
    display: flex;
    align-items: stretch;
    flex-shrink: 0;
    background: var(--app-surface-raised);
    border-top: 1px solid var(--app-border);
    /* The bar is one flex row in normal document flow. The Problems list is not
       part of it — ProblemsPanel renders that as its own row directly above. */
    position: relative;
    z-index: var(--app-z-popover);
    /* The book switcher opens upward out of the bar. */
    overflow: visible;
  }

  /* ── Left cluster (Books, book switcher, status control, Sync) ───────── */
  /* It gives way before settings and help do: the status line is the one item
     inside that shrinks (and ellipsizes). */
  .status-left {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 10px;
    min-height: 28px;
    flex: 0 1 auto;
    min-width: 0;
  }

  /* ── Bare icon button (Books, settings, help) ──────── */
  .status-icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    /* 14px glyph + 5px padding = 24x24 hit area (WCAG 2.5.8); the -3px margin
       keeps the layout footprint at 18x18 so the bar height is unchanged. */
    padding: 5px;
    margin: -3px;
    border: none;
    background: transparent;
    color: var(--app-text-secondary);
    cursor: pointer;
    border-radius: 3px;
    flex-shrink: 0;
    transition: color 0.12s, background 0.12s;
  }
  .status-icon-btn:hover:not(:disabled) {
    color: var(--app-text);
    background: var(--app-surface-hover);
  }
  .status-icon-btn:focus-visible {
    outline: 2px solid var(--app-focus-ring);
    outline-offset: 1px;
  }
  .status-icon-btn:disabled {
    cursor: default;
  }

  /* The one status control: a button that does the one thing that fixes or explains its state.
     Resting is calm but readable; in flight is italic; what needs the author
     takes the warning token and a failed save the error token (the icon's
     shape says the same). */
  .status-wrap { position: relative; display: inline-flex; min-width: 0; }
  .status-control {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    max-width: 460px;
    font-size: 12px;
    background: transparent;
    border: none;
    padding: 2px 6px;
    border-radius: 3px;
    cursor: pointer;
    color: var(--app-text-secondary);
  }
  .status-control :global(svg) { flex-shrink: 0; }
  .status-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .status-control:hover { color: var(--app-text); background: var(--app-surface-hover); }
  .status-control:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: 1px; }
  .status-control.pending { font-style: italic; }
  .status-control.warn { color: var(--app-warning-text); }
  .status-control.error { color: var(--app-error-text); font-weight: 600; }
  /* Narrow (the app's single-pane layout): the line gives way to the buttons beside it. */
  @media screen and (max-width: 820px) {
    .status-control { max-width: 200px; }
    /* Its popover then hangs from the bar's own left edge, so it stays on the screen. */
    .status-wrap { position: static; }
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }

  /* A `|` before each group after the Books button. Rendered only with the
     group it leads, so a hidden switcher or status control leaves no stray line. */
  .divider {
    align-self: stretch;
    width: 1px;
    flex-shrink: 0;
    background: var(--app-border);
  }

  .shell-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 10px 0 8px;
    flex: 0 0 auto;
    margin-left: auto;
  }
</style>
