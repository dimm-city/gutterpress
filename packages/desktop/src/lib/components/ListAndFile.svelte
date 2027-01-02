<script lang="ts">
  /**
   * ListAndFile — the layout Changes and History share: a list on the
   * left, the file picked in it on the right. Below 1000 px the list is a
   * drawer over the file, open to begin with.
   */
  import type { Snippet } from "svelte";
  import Icon from "#lib/components/Icon.svelte";

  let { label, open = $bindable(true), onkeydown, list, children }: {
    /** What the list holds: its name, and the drawer button's. */
    label: string;
    open?: boolean;
    /** Keys pressed anywhere in the list or the file. */
    onkeydown?: (e: KeyboardEvent) => void;
    list: Snippet;
    children: Snippet;
  } = $props();
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="panes" class:open {onkeydown}>
  <nav class="list" id="changes-screen-list" aria-label={label}>{@render list()}</nav>
  <button class="scrim" aria-label="Hide {label.toLowerCase()}" tabindex="-1" onclick={() => (open = false)}></button>
  <div class="file">
    <div class="drawer"><button class="cs-btn" aria-expanded={open} aria-controls="changes-screen-list" onclick={() => (open = !open)}><Icon name="panel-left" size={14} /> {label}</button></div>
    {@render children()}
  </div>
</div>

<style>
  .panes { position: relative; flex: 1; display: flex; min-height: 0; }
  .list { width: 400px; flex: none; box-sizing: border-box; overflow: auto; padding: 14px 10px; border-right: 1px solid var(--app-border); background: var(--app-bg); }
  .file { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .drawer, .scrim { display: none; }

  @media (max-width: 999px) {
    .drawer { display: block; padding: 10px 16px 0; }
    .list {
      position: absolute; inset: 0 auto 0 0; z-index: 2; width: min(400px, 88vw);
      box-shadow: 4px 0 20px var(--app-shadow-md); visibility: hidden; transform: translateX(-100%);
    }
    .open .list { visibility: visible; transform: none; }
    .open .scrim { display: block; position: absolute; inset: 0; z-index: 1; border: 0; background: var(--app-backdrop); }
  }
  @media (max-width: 999px) and (prefers-reduced-motion: no-preference) {
    .list { transition: transform 160ms ease-out, visibility 160ms; }
  }
</style>
