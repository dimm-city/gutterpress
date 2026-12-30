<script lang="ts" generics="T extends string">
  /** Segmented — a few answers side by side, one picked at a time (or none yet). */
  let {
    label,
    options,
    value,
    disabled = false,
    onpick,
  }: {
    /** What is being picked, for screen readers. */
    label: string;
    options: Array<{ id: T; label: string }>;
    /** null: nothing picked yet. */
    value: T | null;
    disabled?: boolean;
    onpick: (id: T) => void;
  } = $props();
</script>

<div class="seg" role="group" aria-label={label}>
  {#each options as o (o.id)}
    <button type="button" class:active={value === o.id} aria-pressed={value === o.id} {disabled} onclick={() => onpick(o.id)}>{o.label}</button>
  {/each}
</div>

<style>
  .seg { display: inline-flex; min-width: 0; padding: 2px; border: 1px solid var(--app-control-border); border-radius: 6px; background: var(--app-control-bg); }
  /* `.seg button` twice: Book setup styles every button it holds. */
  .seg.seg button { padding: 3px 9px; border: 0; border-radius: 4px; background: transparent; color: var(--app-text-muted); font: inherit; font-size: 13px; cursor: pointer; }
  .seg.seg button:not(.active):hover:not(:disabled) { background: var(--app-control-hover-bg); color: var(--app-text); }
  .seg.seg button.active { background: var(--app-accent-subtle); color: var(--app-link); }
  .seg.seg button:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: 1px; }
  .seg.seg button:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
