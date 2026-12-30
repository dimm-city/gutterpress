<script lang="ts" module>
  export interface MenuItem {
    label: string;
    run: () => void;
    disabled?: boolean;
    /** Destructive: last, in the error colour. */
    danger?: boolean;
  }
</script>

<script lang="ts">
  /**
   * SheetMenu — a small menu of plain items under (or over) the button that
   * opened it: a draft's "…" menu, the Problem sheet's "Other fixes…". It sits
   * in the page's top layer (the sheet's body scrolls and would clip it).
   * Arrow keys move, Escape closes and gives focus back to the button, Tab and
   * a click outside close it. A destructive item comes last, set apart.
   */
  import { onMount, tick } from "svelte";

  let {
    anchor,
    label,
    items,
    onClose,
  }: {
    /** The button that opened it. */
    anchor: HTMLButtonElement;
    label: string;
    items: MenuItem[];
    /** Close it; `refocus`: give focus back to the button. */
    onClose: (refocus: boolean) => void;
  } = $props();

  let menuEl = $state<HTMLDivElement>();

  function place(node: HTMLDivElement) {
    document.body.appendChild(node);
    const r = anchor.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = node;
    const below = r.bottom + 4;
    node.style.top = `${below + h > innerHeight - 8 ? Math.max(8, r.top - 4 - h) : below}px`;
    node.style.left = `${Math.max(8, Math.min(innerWidth - 8 - w, r.right - w))}px`;
    return { destroy: () => node.remove() };
  }

  const enabled = (): HTMLButtonElement[] => Array.from(menuEl?.querySelectorAll<HTMLButtonElement>("[role='menuitem']:not(:disabled)") ?? []);

  function keys(e: KeyboardEvent): void {
    const list = enabled();
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose(true);
    } else if (e.key === "Tab") {
      onClose(false);
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && list.length) {
      e.preventDefault();
      const i = list.indexOf(document.activeElement as HTMLButtonElement);
      list[(i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length]?.focus();
    }
  }

  /** An item: the menu closes, then it acts. */
  function choose(item: MenuItem): void {
    onClose(false);
    item.run();
  }

  onMount(() => {
    void tick().then(() => enabled()[0]?.focus());
    const outside = (e: PointerEvent) => {
      if (!menuEl?.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose(false);
    };
    window.addEventListener("pointerdown", outside);
    return () => window.removeEventListener("pointerdown", outside);
  });
</script>

<div class="sheet-menu" role="menu" aria-label={label} tabindex="-1" bind:this={menuEl} use:place onkeydown={keys}>
  {#each items as item (item.label)}
    <button role="menuitem" class:danger={item.danger} disabled={item.disabled} onclick={() => choose(item)}>{item.label}</button>
  {/each}
</div>

<style>
  .sheet-menu {
    position: fixed; z-index: var(--app-z-popover); display: flex; flex-direction: column; min-width: 180px; padding: 4px;
    background: var(--app-surface-raised); border: 1px solid var(--app-border); border-radius: 6px;
    box-shadow: 0 6px 18px var(--app-shadow-md);
  }
  button {
    padding: 7px 10px; border: 0; border-radius: 4px; background: transparent;
    color: var(--app-text); font-size: 13px; text-align: left; cursor: pointer;
  }
  button:disabled { color: var(--app-text-muted); cursor: default; }
  button:hover:not(:disabled), button:focus-visible { background: var(--app-surface-hover); outline: none; }
  .danger { margin-top: 4px; border-top: 1px solid var(--app-border-subtle); border-radius: 0 0 4px 4px; color: var(--app-error-text); }
</style>
