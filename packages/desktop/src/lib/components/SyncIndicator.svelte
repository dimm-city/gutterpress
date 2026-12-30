<script lang="ts">
  /**
   * SyncIndicator — the status bar's one sign of the book's sending, drafts
   * and problems (bottom left). Quiet, it is only a cloud: its tooltip says
   * "Everything is sent." and who last changed what. When something needs the
   * author it becomes a short pill ("3 to choose", "Not sent for 4 days",
   * "Only on this computer", "3 not sent", the open draft's name), and a click
   * opens the sheet that fixes that one thing (the page's SyncSheet).
   *
   * Presentational: the state comes from the pure `indicator`
   * (#lib/save-status), worked out by the page.
   */
  import Icon from "#lib/components/Icon.svelte";
  import type { Indicator } from "#lib/save-status.ts";

  let {
    indicator: ind,
    expanded = false,
    onclick,
  }: {
    indicator: Indicator;
    /** Its sheet is open. */
    expanded?: boolean;
    onclick: () => void;
  } = $props();

  let button = $state<HTMLButtonElement>();
  /** Focus back here when its sheet closes. */
  export function focus(): void {
    button?.focus();
  }
</script>

<button
  type="button"
  class="online-indicator {ind.tone}"
  class:pill={!!ind.text}
  data-state={ind.key}
  bind:this={button}
  {onclick}
  title={ind.title}
  aria-label={!ind.text || ind.title.startsWith(ind.text) ? ind.title : `${ind.text}. ${ind.title}`}
  aria-haspopup={ind.sheet ? "dialog" : undefined}
  aria-expanded={ind.sheet ? expanded : undefined}
><Icon name={ind.icon} size={14} />{#if ind.text}<span class="text">{ind.text}</span>{/if}</button>
<!-- Announced when the state changes, never on every tooltip change. -->
<span class="sr-only" aria-live="polite" aria-atomic="true">{ind.text}</span>

<style>
  .online-indicator {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    max-width: 320px;
    height: 24px;
    padding: 0 5px;
    margin: -2px 0;
    border: 1px solid transparent;
    border-radius: 12px;
    background: transparent;
    color: var(--app-text-secondary);
    font-size: 13px;
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    flex-shrink: 1;
  }
  .online-indicator :global(svg) { flex-shrink: 0; }
  .online-indicator:hover { background: var(--app-surface-hover); color: var(--app-text); }
  .online-indicator:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: 1px; }
  .online-indicator[aria-expanded="true"] { background: var(--app-surface-hover); }
  .pill { padding: 0 10px 0 8px; }
  .text { overflow: hidden; text-overflow: ellipsis; }

  .warn, .quiet-warn { background: var(--app-warning-bg); border-color: var(--app-warning-border); color: var(--app-warning-text); }
  .error { background: var(--app-error-bg); border-color: var(--app-error-border); color: var(--app-error-text); }
  .neutral { background: var(--app-surface-sunken); color: var(--app-text); }
  .warn:hover, .quiet-warn:hover, .warn[aria-expanded="true"], .quiet-warn[aria-expanded="true"] { background: color-mix(in srgb, var(--app-warning-bg) 80%, var(--app-warning-border)); color: var(--app-warning-text); }
  .error:hover, .error[aria-expanded="true"] { background: color-mix(in srgb, var(--app-error-bg) 80%, var(--app-error-border)); color: var(--app-error-text); }
  .neutral:hover, .neutral[aria-expanded="true"] { background: var(--app-surface-hover); }
  /* Quiet: a round icon button, as the bar's other icons. */
  .quiet { width: 24px; justify-content: center; padding: 0; }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
</style>
