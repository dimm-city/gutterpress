<script lang="ts">
  /** Quick access to the same drafts and safe actions as Book setup → Drafts. */
  import { onMount, tick } from "svelte";
  import Icon from "#lib/components/Icon.svelte";
  import { api, type RevisionList } from "#lib/api.ts";
  import * as onlineCopy from "#lib/routes/online-copy-cache.ts";
  import { draftLabels, draftName, revisionNameFrom, revisionsShown } from "#lib/revision-name.ts";
  import { friendlyHostError, unwrapRouteError } from "#lib/errors.ts";

  let { projectDir, disabled = false, beforeChange, onChanged, onManage }: {
    projectDir: string;
    disabled?: boolean;
    beforeChange: () => Promise<boolean>;
    onChanged: (dir: string) => void;
    onManage: () => void;
  } = $props();

  let list = $state<RevisionList | null>(null);
  let current = $state<string | null>(null);
  let loading = $state(true);
  /** What is running, said on the closed picker too: "Creating draft…". */
  let working = $state<string | null>(null);
  let error = $state<string | null>(null);
  let open = $state(false);
  let creating = $state(false);
  let find = $state("");
  let name = $state("");
  let root = $state<HTMLDivElement | null>(null);
  let trigger = $state<HTMLButtonElement | null>(null);
  const lifetime = { active: true };
  const labels = $derived(draftLabels((list?.revisions ?? []).map((r) => r.name)));
  const currentLabel = $derived(current ? (labels.get(current) ?? draftName(current)) : "Drafts");
  const shown = $derived(revisionsShown(list?.revisions ?? [], find));
  const kept = $derived(revisionNameFrom(name));
  const paused = $derived(!!list?.unfinishedSwitch);

  function apply(snapshot: onlineCopy.OnlineCopySnapshot): void {
    if (!lifetime.active || !snapshot.revisions) return;
    list = snapshot.revisions;
    current = snapshot.revisions.current;
    loading = false;
  }

  async function load(local = false): Promise<void> {
    error = null;
    try {
      const snapshot = local
        ? await onlineCopy.refresh(projectDir, { network: false })
        : await onlineCopy.get(projectDir);
      if (!lifetime.active) return;
      apply(snapshot);
      if (!snapshot.revisions) error = "Couldn't read this book's drafts. Try again.";
    } catch (e) {
      if (lifetime.active) error = friendlyHostError(unwrapRouteError(e instanceof Error ? e.message : String(e)));
    } finally {
      if (lifetime.active) loading = false;
    }
  }

  function close(refocus = false): void {
    open = false;
    creating = false;
    if (refocus) trigger?.focus();
  }

  async function toggle(): Promise<void> {
    if (open) return close();
    open = true;
    find = "";
    creating = false;
    void load(true);
    await tick();
    root?.querySelector<HTMLInputElement>("input")?.focus();
  }

  async function newDraft(): Promise<void> {
    creating = true;
    name = "";
    error = null;
    await tick();
    root?.querySelector<HTMLInputElement>("form input")?.focus();
  }

  async function cancelNew(): Promise<void> {
    creating = false;
    error = null;
    await tick();
    root?.querySelector<HTMLInputElement>(".find-draft")?.focus();
  }

  async function change(target: string, create = false): Promise<void> {
    if (working || disabled || paused) return;
    if (!create && target === current) return close(true);
    working = create ? "Creating draft…" : "Switching draft…";
    error = null;
    const dir = projectDir;
    try {
      // A failed/cancelled editor save stops the host action entirely.
      if (!(await beforeChange()) || !lifetime.active) return;
      const result = create
        ? await api.vcs.createRevision(dir, target)
        : await api.vcs.switchBranch(dir, target);
      await onlineCopy.refresh(dir, { network: false });
      if (lifetime.active) {
        // The successful action owns this fact even if the subsequent list read failed.
        current = result.current;
        close(open);
      }
      onChanged(dir);
    } catch (e) {
      if (!lifetime.active) return;
      error = friendlyHostError(unwrapRouteError(e instanceof Error ? e.message : String(e)));
      open = true; // closed while it ran: a failure is still said
    } finally {
      if (lifetime.active) working = null;
    }
  }

  function keyboard(e: KeyboardEvent): void {
    if (!open || e.defaultPrevented) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !creating && root?.contains(e.target as Node)) {
      const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>(".draft-option:not(:disabled), .new-draft:not(:disabled)"));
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
    const stop = onlineCopy.subscribe(projectDir, apply);
    void load();
    const outside = (e: PointerEvent) => {
      if (open && !root?.contains(e.target as Node)) close();
    };
    window.addEventListener("pointerdown", outside);
    window.addEventListener("keydown", keyboard, true);
    return () => {
      lifetime.active = false;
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
    disabled={!!working} title={`Draft: ${currentLabel}. Switch drafts or start a new one.`}>
    <Icon name="files" size={13} />
    <span class="draft-name">{working ?? (loading && !current ? "Loading draft…" : currentLabel)}</span>
    <Icon name={working ? "refresh-cw" : open ? "chevron-up" : "chevron-down"} size={12} />
  </button>
  {#if open}
    <div class="draft-panel" role="dialog" aria-label={creating ? "New draft" : "Switch draft"}>
      {#if creating}
        <form onsubmit={(e) => { e.preventDefault(); if (kept) void change(name, true); }}>
          <h3>New draft</h3>
          <p>A separate line of work, starting from this draft. Your current work is saved first.</p>
          <label>Name <input bind:value={name} placeholder="Second edition" autocomplete="off" spellcheck="false" disabled={!!working} /></label>
          <div class="form-actions">
            <button type="button" class="quiet" onclick={() => (working ? close() : void cancelNew())}>{working ? "Close" : "Cancel"}</button>
            <button type="submit" class="app-btn-primary" disabled={!!working || disabled || paused || !kept}>{working ? "Creating…" : "Create draft"}</button>
          </div>
        </form>
      {:else}
        <h3>Drafts</h3>
        <input class="find-draft" type="search" bind:value={find} aria-label="Find a draft" placeholder="Find a draft" autocomplete="off" spellcheck="false" />
        {#if loading}<p>Reading drafts…</p>
        {:else if list}
          <ul aria-label="Drafts">
            {#each shown as draft (draft.name)}
              <li><button type="button" class="draft-option" aria-current={draft.name === current ? "true" : undefined}
                aria-label={draft.name === current ? `${labels.get(draft.name)} — You are here` : `Switch to ${labels.get(draft.name)}`}
                disabled={!!working || disabled || paused} onclick={() => void change(draft.name)}>
                <span>{labels.get(draft.name)}</span>
                {#if draft.name === current}<span class="current"><Icon name="check" size={13} /> You are here</span>
                {:else if draft.where === "online-only"}<span class="hint">Online only</span>{/if}
              </button></li>
            {:else}<li class="empty">No drafts match.</li>{/each}
          </ul>
          <button type="button" class="new-draft quiet" disabled={!!working || disabled || paused} onclick={() => void newDraft()}><Icon name="plus" size={14} /> New draft</button>
        {/if}
      {/if}
      {#if paused}<p>Saving is paused. Open Drafts in Book setup to finish putting this book back.</p>{/if}
      {#if error}
        <p class="error" role="alert">{error}</p>
        {#if !list}<button type="button" class="quiet" onclick={() => void load(true)} disabled={!!working}>Try again</button>{/if}
      {/if}
      <button type="button" class="manage" onclick={() => { close(); onManage(); }}>Manage drafts…</button>
    </div>
  {/if}
</div>

<style>
  .draft-picker { position: relative; min-width: 0; flex: 0 1 auto; }
  .draft-toggle { display: flex; align-items: center; gap: 5px; max-width: 180px; min-width: 0; border: 0; border-radius: 3px; background: transparent; padding: 2px 6px; color: var(--app-text-secondary); font-size: 12px; cursor: pointer; }
  .draft-toggle :global(svg) { flex-shrink: 0; }
  .draft-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  button:hover:not(:disabled) { background: var(--app-surface-hover); color: var(--app-text); }
  button:focus-visible, input:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: 1px; }
  button:disabled { cursor: default; }
  .draft-panel { position: absolute; bottom: calc(100% + 6px); left: 0; width: 300px; max-width: calc(100vw - 28px); max-height: min(450px, 65vh); overflow-y: auto; display: grid; gap: 10px; padding: 12px; background: var(--app-surface-raised); border: 1px solid var(--app-border); border-radius: 6px; box-shadow: 0 -4px 16px var(--app-shadow-md); color: var(--app-text); font-size: 12px; }
  h3, p { margin: 0; }
  h3 { font-size: 13px; }
  p { color: var(--app-text-secondary); line-height: 1.5; }
  input { width: 100%; min-width: 0; box-sizing: border-box; padding: 7px 8px; border: 1px solid var(--app-border); border-radius: 4px; background: var(--app-bg); color: var(--app-text); font: inherit; }
  ul { padding: 0; margin: 0; list-style: none; max-height: 240px; overflow-y: auto; }
  .draft-option { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 10px; text-align: left; border: 0; background: transparent; color: var(--app-text); border-radius: 4px; padding: 8px 6px; font: inherit; cursor: pointer; }
  .draft-option > span:first-child { overflow-wrap: anywhere; min-width: 0; }
  .current { display: flex; align-items: center; gap: 3px; color: var(--app-text-secondary); font-size: 11px; white-space: nowrap; }
  .hint, .empty { color: var(--app-text-secondary); font-size: 11px; }
  .empty { padding: 8px 6px; }
  .quiet { display: inline-flex; align-items: center; gap: 5px; padding: 6px; border: 1px solid var(--app-border); border-radius: 4px; background: transparent; color: var(--app-text); font: inherit; cursor: pointer; }
  .manage { padding: 4px 0 0; text-align: left; border: 0; background: transparent; color: var(--app-link); font: inherit; cursor: pointer; }
  form { display: grid; gap: 10px; }
  label { display: grid; gap: 5px; }
  .form-actions { display: flex; justify-content: flex-end; gap: 8px; }
  .form-actions .app-btn-primary { font: inherit; }
  .error { color: var(--app-error-text); }
  @media (max-width: 600px) {
    .draft-toggle { max-width: 120px; }
    .draft-panel { position: fixed; left: 12px; right: 12px; bottom: 34px; width: auto; max-width: none; max-height: calc(100vh - 70px); }
  }
</style>
