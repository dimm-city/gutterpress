<script lang="ts">
  /**
   * DraftPicker — the open draft's name in the status bar, and the panel it
   * opens: the drafts to pick from, and for any but the Main draft what it has
   * that the Main draft lacks, with Copy to the Main draft. What is picked or
   * asked for is the page's to do (DraftDialogs).
   */
  import { onMount, tick } from "svelte";
  import { api } from "#lib/api.ts";
  import Icon from "#lib/components/Icon.svelte";
  import type { DraftActions } from "#lib/components/DraftDialogs.svelte";
  import * as onlineCopy from "#lib/routes/online-copy-cache.ts";
  import { draftLabels, draftName } from "#lib/revision-name.ts";
  import { count, draftsInOrder, MAIN } from "#lib/routes/changes-screen.ts";

  let { projectDir, disabled = false, drafts, onManage }: {
    projectDir: string;
    disabled?: boolean;
    drafts: DraftActions | null;
    /** Open the screen on Drafts. */
    onManage: () => void;
  } = $props();

  let known = $state.raw<onlineCopy.OnlineCopySnapshot | null>(null);
  let open = $state(false);
  let root = $state<HTMLDivElement | null>(null);
  let trigger = $state<HTMLButtonElement | null>(null);
  const list = $derived(known?.revisions ?? null);
  const labels = $derived(draftLabels((list?.revisions ?? []).map((r) => r.name)));
  const current = $derived(list?.revisions.find((r) => r.current));
  const currentLabel = $derived(list?.current ? (labels.get(list.current) ?? draftName(list.current)) : "Drafts");
  /** What the open draft had that the Main draft lacks when the panel was last opened, in files. */
  let counted = $state.raw<{ name: string; files: number } | null>(null);
  const notInMain = $derived(counted?.name === current?.name ? counted?.files : undefined);
  const paused = $derived(!!list?.unfinishedSwitch);
  const waiting = $derived(disabled || paused || !drafts);

  function close(refocus = false): void {
    open = false;
    if (refocus) trigger?.focus();
  }

  async function toggle(): Promise<void> {
    if (open) return close();
    open = true;
    void onlineCopy.refresh(projectDir, { network: false }).catch(() => {});
    // What the open draft has changes as the author writes: counted when it is looked at, never before.
    const name = list?.current;
    if (name && name !== MAIN) {
      void api.vcs.compareDraft(projectDir).then((beside) => (counted = beside && { name, files: beside.notInMain.length }), () => {});
    }
    await tick();
    root?.querySelector<HTMLButtonElement>(".draft-panel button:not(:disabled)")?.focus();
  }

  /** Close the panel, focus back on the control, then act. */
  function act(action: () => void): void {
    close(true);
    action();
  }

  function keyboard(e: KeyboardEvent): void {
    if (!open || e.defaultPrevented) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && root?.contains(e.target as Node)) {
      const buttons = [...root.querySelectorAll<HTMLButtonElement>(".draft-panel button:not(:disabled)")];
      if (!buttons.length) return;
      e.preventDefault();
      e.stopPropagation();
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = index < 0 ? (e.key === "ArrowDown" ? 0 : buttons.length - 1)
        : (index + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
      buttons[next]?.focus();
    }
  }

  onMount(() => {
    const stop = onlineCopy.subscribe(projectDir, (next) => (known = next));
    void onlineCopy.get(projectDir).then((next) => (known = next), () => {});
    const outside = (e: PointerEvent) => {
      if (open && !root?.contains(e.target as Node)) close();
    };
    window.addEventListener("pointerdown", outside);
    window.addEventListener("keydown", keyboard, true);
    return () => {
      stop();
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", keyboard, true);
    };
  });
</script>

<div class="draft-picker" bind:this={root} onfocusout={(e) => {
  if (e.relatedTarget && !root?.contains(e.relatedTarget as Node)) close();
}}>
  <button type="button" class="draft-toggle" bind:this={trigger} onclick={() => void toggle()}
    aria-haspopup="dialog" aria-expanded={open} aria-label={`Draft: ${currentLabel}`}
    title={`Draft: ${currentLabel}. Switch drafts or start a new one.`}>
    <Icon name="files" size={13} />
    <span class="draft-name">{known ? currentLabel : "Loading draft…"}</span>
    <Icon name={open ? "chevron-up" : "chevron-down"} size={12} />
  </button>
  {#if open}
    <div class="draft-panel" role="dialog" aria-label="Drafts">
      {#if current && current.name !== MAIN && notInMain !== undefined}
        <div class="mine">
          <b>{currentLabel}</b>
          <small>{notInMain ? `${count(notInMain, "file")} not in the Main draft` : "Already in the Main draft"}</small>
          <button type="button" class="wide app-btn-primary" disabled={waiting || !notInMain} onclick={() => act(() => drafts!.copyToMain(current.name))}>Copy to the Main draft</button>
        </div>
      {/if}
      <h3>Drafts</h3>
      {#if list}
        <ul aria-label="Drafts">
          {#each draftsInOrder(list.revisions) as draft (draft.name)}
            {@const label = labels.get(draft.name)}
            <li><button type="button" class="draft-option" aria-current={draft.current ? "true" : undefined}
              aria-label={draft.current ? `${label} — You are here` : `Open ${label}`}
              disabled={waiting} onclick={() => act(() => { if (!draft.current) drafts!.open(draft.name); })}>
              <span>{label}</span>
              {#if draft.current}<span class="current"><Icon name="check" size={13} /> You are here</span>{/if}
            </button></li>
          {/each}
        </ul>
      {:else}
        <p>{known ? "Couldn't read this book's drafts." : "Reading drafts…"}</p>
      {/if}
      {#if paused}<p>Saving is paused. Open Manage drafts to finish putting this book back.</p>{/if}
      <div class="foot">
        <button type="button" disabled={waiting} onclick={() => act(() => drafts!.create())}><Icon name="plus" size={14} /> New draft</button>
        <button type="button" onclick={() => act(onManage)}>Manage drafts</button>
      </div>
    </div>
  {/if}
</div>

<style>
  .draft-picker { position: relative; min-width: 0; flex: 0 1 auto; }
  .draft-toggle { display: flex; align-items: center; gap: 5px; max-width: 180px; min-width: 0; border: 0; border-radius: 3px; background: transparent; padding: 2px 6px; color: var(--app-text-secondary); font-size: 12px; cursor: pointer; }
  .draft-toggle :global(svg) { flex-shrink: 0; }
  .draft-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .draft-toggle:hover, .draft-option:hover:not(:disabled) { background: var(--app-surface-hover); color: var(--app-text); }
  button:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: 1px; }
  button:disabled { cursor: default; }
  .draft-panel { position: absolute; bottom: calc(100% + 6px); left: 0; width: 340px; max-width: calc(100vw - 28px); max-height: min(450px, 65vh); box-sizing: border-box; overflow-y: auto; padding: 12px; background: var(--app-surface-raised); border: 1px solid var(--app-border); border-radius: 6px; box-shadow: 0 -4px 16px var(--app-shadow-md); color: var(--app-text); font-size: 12px; }
  .mine { margin-bottom: 12px; padding-bottom: 12px; border-bottom: 1px solid var(--app-border); }
  b { display: block; font-size: 13px; }
  small { display: block; margin-top: 2px; font-size: 12px; color: var(--app-text-muted); }
  h3 { margin: 0 0 6px; font-size: 13px; }
  p { margin: 0; color: var(--app-text-secondary); line-height: 1.5; }
  ul { padding: 0; margin: 0; list-style: none; max-height: 240px; overflow-y: auto; }
  .draft-option { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 10px; text-align: left; border: 0; background: transparent; color: var(--app-text); border-radius: 4px; padding: 8px 6px; font: inherit; cursor: pointer; }
  .draft-option > span:first-child { overflow-wrap: anywhere; min-width: 0; }
  .current { display: flex; align-items: center; gap: 3px; color: var(--app-text-secondary); font-size: 11px; white-space: nowrap; }
  .wide, .foot button { display: flex; align-items: center; justify-content: center; gap: 6px; height: 28px; border-width: 1px; border-style: solid; border-radius: 5px; font: inherit; font-size: 12px; cursor: pointer; }
  .wide { width: 100%; margin-top: 10px; }
  .wide:disabled, .foot button:disabled, .draft-option:disabled { opacity: 0.45; }
  .foot { display: flex; gap: 8px; margin-top: 10px; }
  .foot button { padding: 0 11px; white-space: nowrap; border-color: var(--app-control-border); background: var(--app-control-bg); color: var(--app-control-text); }
  .foot button:hover:not(:disabled) { background: var(--app-control-hover-bg); }
  @media (max-width: 600px) {
    .draft-toggle { max-width: 120px; }
    .draft-panel { position: fixed; left: 12px; right: 12px; bottom: 34px; width: auto; max-width: none; max-height: calc(100vh - 70px); }
  }
</style>
