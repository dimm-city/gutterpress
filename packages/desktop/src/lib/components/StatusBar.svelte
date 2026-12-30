<script lang="ts">
  /**
   * StatusBar — slim bottom bar hosting the start-screen (Books) button, the
   * book switcher, the one sync indicator, and the Settings, Accounts and
   * Help buttons.
   *
   * Layout (left → right):
   *   [folder → start screen Books] | [book switcher]  [indicator] ··· [settings] [accounts] [help]
   *
   * The indicator (SyncIndicator) is quiet, a cloud, until something needs
   * the author; then a short pill whose click opens the sheet that fixes it
   * (the page shows the SyncSheet). The page works its state out with the
   * pure `indicator` (#lib/save-status) from the sync controller. A reader
   * sees none of this: they get the latest on their own. The Problems badge
   * stays on the editor toolbar.
   *
   * PWA-clean: all host work via api.* routes (CLAUDE.md §8).
   * No node: builtins or gutterpress value imports.
   */
  import BookSwitcher from "#lib/components/BookSwitcher.svelte";
  import Icon from "#lib/components/Icon.svelte";
  import SyncIndicator from "#lib/components/SyncIndicator.svelte";
  import type { Indicator } from "#lib/save-status.ts";
  import type { ProjectBookEntry } from "#lib/routes/project-session-controller.svelte.ts";

  let {
    projectDir = null,
    sourceMode = "folder",
    indicator = null,
    sheetOpen = false,
    onIndicator,
    books = [],
    activeBookDir = null,
    onSwitchBook,
    onOpenSettings,
    onOpenHelp,
    onOpenAccounts,
    onOpenBooks,
  }: {
    /** Currently-open project directory. */
    projectDir?: string | null;
    /** Source mode — the book switcher only shows for folder sources. */
    sourceMode?: "folder" | "url";
    /** The indicator's state (the page works it out with `indicator()`); null hides it (a reader, a web page). */
    indicator?: Indicator | null;
    /** The indicator's sheet is open. */
    sheetOpen?: boolean;
    /** A click on the indicator: the page opens its sheet, or acts. */
    onIndicator?: () => void;
    /** Books in the open project's repo; switcher shows only when > 1. */
    books?: ProjectBookEntry[];
    /** The book the session currently targets. */
    activeBookDir?: string | null;
    /** Called with a book's folder path when the author switches books. */
    onSwitchBook?: (path: string) => void;
    onOpenSettings?: () => void;
    onOpenHelp?: () => void;
    onOpenAccounts?: () => void;
    /** Called by the folder button: opens the start screen's Books tab. */
    onOpenBooks?: () => void;
  } = $props();

  let indicatorEl = $state<ReturnType<typeof SyncIndicator>>();
  /** Focus back on the indicator (its sheet closed). */
  export function focusIndicator(): void {
    indicatorEl?.focus();
  }

  // Book switcher: only when the open repo actually has more than one book.
  let showBookSwitcher = $derived(!!projectDir && sourceMode === "folder" && books.length > 1);
</script>

<div class="status-bar" role="group" aria-label="Application status">
  <!-- Left cluster: [folder → start screen Books] | [book switcher] [indicator].
       Settings and help sit at the far right. -->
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
    {#if indicator}
      <SyncIndicator bind:this={indicatorEl} {indicator} expanded={sheetOpen} onclick={() => onIndicator?.()} />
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

  /* ── Left cluster (Books, book switcher, indicator) ─────────────────── */
  /* It gives way before settings and help do: the indicator is the one item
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

  /* ── Bare icon button (Books, Get latest, Sync, settings, help) ──────── */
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
