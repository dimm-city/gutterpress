<script lang="ts">
  /**
   * SyncSheet — the one panel the status bar's indicator opens: docked to the
   * left of the workspace, from under the toolbar to the status bar, over the
   * file tree and the editor, with the preview still in view. One size for
   * every state; below 900px it covers the full width, and on a phone it is a
   * sheet over the screen.
   *
   * A frame only: each state's content (ChooseSheet, ProblemSheet, …) renders
   * itself inside it with its own title, body and footer. Not modal: the book
   * stays usable beside it. Escape and the close button close it; focus moves
   * into it when it opens, and the page puts focus back on the indicator.
   *
   * PWA-clean (§8): no host code.
   */
  import { onMount, type Snippet } from "svelte";
  import Icon from "#lib/components/Icon.svelte";

  let {
    title,
    note,
    onClose,
    onBack,
    backLabel = "Back",
    headerActions,
    footerNote,
    footerStart,
    actions,
    children,
  }: {
    /** 17px semibold, the one heading. */
    title: string;
    /** One muted line under the title ("Grace gets what you keep."). */
    note?: string;
    onClose: () => void;
    /** A back control before the title (a chapter opened from a list). */
    onBack?: () => void;
    backLabel?: string;
    /** Controls in the header, before the close button. */
    headerActions?: Snippet;
    /** The footer's muted text on the left ("2 left"); "" keeps its space. With `actions`, the footer shows. */
    footerNote?: string;
    /** A quiet control at the footer's left, in place of the note ("Use another service"). */
    footerStart?: Snippet;
    /** The footer's buttons, on the right: one filled primary at most. */
    actions?: Snippet;
    children: Snippet;
  } = $props();

  const titleId = `side-sheet-title-${nextId++}`;
  let root = $state<HTMLElement>();

  /**
   * The sheet covers the tree and the editor: up to the preview's left edge, 520–760px.
   * Measured after layout (ResizeObserver), so a window resize or a moved divider
   * never leaves the width measured before the columns settled.
   */
  function dock(node: HTMLElement) {
    const region = node.parentElement;
    const place = () => {
      const box = region?.getBoundingClientRect();
      const edge = region?.querySelector<HTMLElement>(".preview-pane")?.getBoundingClientRect().left;
      const width = box && edge ? edge - box.left : 0;
      node.style.setProperty("--sheet-width", `${Math.min(760, Math.max(520, width || 0))}px`);
    };
    place();
    const watch = new ResizeObserver(place);
    if (region) watch.observe(region);
    const preview = region?.querySelector<HTMLElement>(".preview-pane");
    if (preview) watch.observe(preview);
    return { destroy: () => watch.disconnect() };
  }

  onMount(() => {
    // Into the sheet: its first control, or the sheet itself.
    const first = root?.querySelector<HTMLElement>(".sheet-body :is(input, button, select, textarea, [tabindex='0']):not(:disabled)");
    (first ?? root)?.focus({ preventScroll: true });
    // A clicked button that disabled itself (Send and get, Try again) drops focus to <body>,
    // where the sheet never hears Escape (#448, #451): the sheet takes the key back, and focus.
    const lost = (e: KeyboardEvent) => {
      const active = document.activeElement;
      if (e.key !== "Escape" || (active && active !== document.body && active !== document.documentElement)) return;
      if (document.querySelector("[aria-modal='true']")) return;
      root?.focus({ preventScroll: true });
      keys(e);
    };
    document.addEventListener("keydown", lost);
    return () => document.removeEventListener("keydown", lost);
  });

  function keys(e: KeyboardEvent): void {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.preventDefault();
    e.stopPropagation();
    onClose();
  }
</script>

<script lang="ts" module>
  let nextId = 0;
</script>

<div class="side-sheet" role="dialog" aria-modal="false" aria-labelledby={titleId} tabindex="-1" bind:this={root} use:dock onkeydown={keys}>
  <span class="handle" aria-hidden="true"></span>
  <header class="sheet-head">
    {#if onBack}
      <button type="button" class="icon-btn" onclick={onBack} aria-label={backLabel} title={backLabel}><Icon name="chevron-left" size={18} /></button>
    {/if}
    <div class="titles">
      <h2 id={titleId}>{title}</h2>
      {#if note}<p class="note">{note}</p>{/if}
    </div>
    {#if headerActions}<div class="head-actions">{@render headerActions()}</div>{/if}
    <button type="button" class="icon-btn" onclick={onClose} aria-label="Close" title="Close (Esc)"><Icon name="x" size={16} /></button>
  </header>
  <div class="sheet-body">
    {@render children()}
  </div>
  {#if actions || footerStart || footerNote !== undefined}
    <footer class="sheet-foot">
      {#if footerStart}<div class="foot-start">{@render footerStart()}</div>{:else}<span class="foot-note">{footerNote ?? ""}</span>{/if}
      {#if actions}<div class="foot-actions">{@render actions()}</div>{/if}
    </footer>
  {/if}
</div>

<style>
  .side-sheet {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: var(--sheet-width, 600px);
    z-index: calc(var(--app-z-panel) + 2);
    display: flex;
    flex-direction: column;
    background: var(--app-surface-raised);
    color: var(--app-text);
    border-right: 1px solid var(--app-border);
    border-radius: 0 10px 0 0;
    box-shadow: 0 8px 28px var(--app-shadow-md);
    outline: none;
  }
  .handle { display: none; }

  .sheet-head {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 18px 16px 12px 20px;
  }
  .titles { flex: 1 1 auto; min-width: 0; }
  h2 { margin: 0; font-size: 17px; font-weight: 600; line-height: 1.35; color: var(--app-text); }
  .note { margin: 4px 0 0; font-size: 13px; line-height: 1.45; color: var(--app-text-muted); }
  .head-actions { display: flex; gap: 8px; align-items: center; }

  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    flex-shrink: 0;
    padding: 0;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--app-text-secondary);
    cursor: pointer;
  }
  .icon-btn:hover { background: var(--app-surface-hover); color: var(--app-text); }
  .icon-btn:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: 1px; }

  .sheet-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    padding: 4px 20px 20px;
    font-size: 14px;
    line-height: 1.5;
  }

  .sheet-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 56px;
    padding: 10px 16px 10px 20px;
    border-top: 1px solid var(--app-border-subtle);
  }
  .foot-note { min-width: 0; font-size: 13px; color: var(--app-text-muted); }
  .foot-start { display: flex; align-items: center; min-width: 0; }
  .foot-actions { display: flex; gap: 8px; flex-shrink: 0; }
  /* Sibling buttons, one height; an icon sits beside its words. */
  .side-sheet :global(:is(.foot-actions, .head-actions) .app-btn) { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 32px; }

  /* Below 900px the editor and preview don't sit side by side: the sheet takes the width. */
  @media (max-width: 899px) {
    .side-sheet { width: auto; right: 0; border-right: 0; border-radius: 0; }
  }
  /* A phone: a sheet over the screen, with a handle. */
  @media (max-width: 640px) {
    .side-sheet { top: 6px; border-radius: 12px 12px 0 0; border-top: 1px solid var(--app-border); }
    .handle { display: block; align-self: center; width: 36px; height: 4px; margin-top: 8px; border-radius: 2px; background: var(--app-border); }
    .sheet-head { padding: 10px 12px 10px 16px; }
    .sheet-body { padding: 4px 16px 16px; }
    .sheet-foot { padding: 10px 12px 10px 16px; }
    .sheet-foot:has(.foot-start) { flex-wrap: wrap; }
    .foot-start { flex-basis: 100%; }
    .foot-actions { flex: 1 1 auto; justify-content: flex-end; }
  }
</style>
