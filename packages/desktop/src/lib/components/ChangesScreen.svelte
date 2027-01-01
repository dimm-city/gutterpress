<script lang="ts">
  /**
   * ChangesScreen — Changes, Earlier versions and Drafts: one screen over the
   * workspace, between the toolbar and the status bar. The status bar stays
   * reachable, so a second click on the status closes it again and the draft can
   * be changed from there; that is why it is a region and not a modal dialog.
   *
   * Opening moves focus to the tab, Escape or the X closes it, and closing hands
   * focus back to what opened it. It owns what the tabs share: the open draft,
   * and asking before files are put back.
   */
  import { onMount } from "svelte";
  import ChangesTab from "#lib/components/ChangesTab.svelte";
  import DraftsTab from "#lib/components/DraftsTab.svelte";
  import type { DraftActions } from "#lib/components/DraftDialogs.svelte";
  import Icon from "#lib/components/Icon.svelte";
  import Tabs from "#lib/components/Tabs.svelte";
  import VersionsTab from "#lib/components/VersionsTab.svelte";
  import { api, type OnlineComparison, type RestoreSource } from "#lib/api.ts";
  import { friendlyHostError, unwrapRouteError } from "#lib/errors.ts";
  import { draftLabels, draftName } from "#lib/revision-name.ts";
  import { MAIN, restoreAsk, type ScreenTab } from "#lib/routes/changes-screen.ts";
  import * as onlineCopy from "#lib/routes/online-copy-cache.ts";
  import type { StatusActionId, StatusLine } from "#lib/save-status.ts";

  let { tab = $bindable(), projectDir, line, busy, drafts, toast, confirm, beforeChange, onClose, onAction, onChecked, onGet, onSend, onGetFromMain, onSaveVersion, onFilesChanged, onOpenFile }: {
    tab: ScreenTab;
    projectDir: string;
    line: StatusLine;
    /** The book is being sent, or changes are coming in. */
    busy: boolean;
    drafts: DraftActions;
    toast: { success: (message: string) => void; error: (message: string) => void } | null;
    confirm: (ask: { title: string; body: string; confirmLabel: string }) => Promise<boolean>;
    /** Write what is typed; false stops the action. */
    beforeChange: () => Promise<boolean>;
    onClose: () => void;
    /** The button of the line at the top. */
    onAction: (id: StatusActionId) => void;
    onChecked: (compared: OnlineComparison) => void;
    onGet: () => Promise<void>;
    onSend: () => Promise<void>;
    onGetFromMain: () => Promise<void>;
    onSaveVersion: () => Promise<boolean>;
    /** This screen changed files of the book on disk. */
    onFilesChanged: () => void;
    onOpenFile: (path: string) => void;
  } = $props();

  const TABS = [
    { id: "changes", label: "Changes" },
    { id: "versions", label: "Earlier versions" },
    { id: "drafts", label: "Drafts" },
  ] as const;

  // svelte-ignore state_referenced_locally
  let known = $state.raw<onlineCopy.OnlineCopySnapshot | null>(onlineCopy.peek(projectDir) ?? null);
  const current = $derived(known?.revisions?.current ?? null);
  /** Goes up when another draft opens; not when the open one's name is first read, which changes nothing below. */
  let opened = $state(0);
  // svelte-ignore state_referenced_locally
  let name = known?.revisions?.current;
  function know(next: onlineCopy.OnlineCopySnapshot): void {
    known = next;
    const now = next.revisions?.current;
    if (!now) return;
    if (name && name !== now) opened++;
    name = now;
  }
  const draft = $derived(
    !current || current === MAIN ? null : (draftLabels(known!.revisions!.revisions.map((r) => r.name)).get(current) ?? draftName(current)),
  );

  let open = $state<{ refresh: (filesChanged: boolean) => Promise<void> } | null>(null);
  /** Something else changed the book, or what is online: show it. */
  export function refresh(filesChanged: boolean): void {
    void open?.refresh(filesChanged);
  }

  async function attempt(action: () => Promise<unknown>): Promise<boolean> {
    if (!(await beforeChange())) return false;
    try {
      await action();
      return true;
    } catch (e) {
      toast?.error(friendlyHostError(unwrapRouteError(e instanceof Error ? e.message : String(e))));
      return false;
    }
  }

  async function restore(file: string | null, from: RestoreSource, to: string, gone: boolean): Promise<boolean> {
    const ask = restoreAsk(file, to, gone);
    if (!(await confirm({ title: ask.title, body: ask.body, confirmLabel: "Restore" }))) return false;
    if (!(await attempt(() => api.vcs.restoreFiles(projectDir, file === null ? null : [file], from)))) return false;
    toast?.success(ask.done);
    onFilesChanged();
    return true;
  }

  let root = $state<HTMLElement | null>(null);
  onMount(() => {
    const opener = document.activeElement as HTMLElement | null;
    root?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
    const stop = onlineCopy.subscribe(projectDir, know);
    void onlineCopy.get(projectDir).then(know, () => {});
    return () => {
      stop();
      // Only when closing left focus on nothing: View in editor, or a click elsewhere, has its own place for it.
      const active = document.activeElement;
      if (!active || active === document.body || root?.contains(active)) opener?.focus?.();
    };
  });
</script>

<!-- An open dialog or panel takes its own Escape first and stops it there. -->
<svelte:window onkeydown={(e) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); onClose(); } }} />

<section class="changes-screen" aria-label="Changes, earlier versions and drafts" bind:this={root}>
  <div class="nav">
    <Tabs tabs={TABS} active={tab} label="Changes, earlier versions and drafts" idPrefix="changes-screen" onselect={(id) => (tab = id)} />
    <button class="cs-icon" onclick={onClose} title="Close (Esc)" aria-label="Close"><Icon name="x" size={16} /></button>
  </div>
  <div class="panel" role="tabpanel" id="changes-screen-panel" aria-labelledby="changes-screen-tab-{tab}">
    {#if tab === "drafts"}
      <DraftsTab {projectDir} {known} {line} {busy} {drafts} {onAction} />
    {:else}
      <!-- Another draft is another book to these two: start over. -->
      {#key opened}
        {#if tab === "changes"}
          <ChangesTab bind:this={open} {projectDir} {draft} {line} {busy} {attempt} {onAction} {onChecked} {onGet} {onSend} {onGetFromMain} onRestore={restore} {onFilesChanged} {onOpenFile} />
        {:else}
          <VersionsTab bind:this={open} {projectDir} {line} {busy} {onAction} {onSaveVersion} onRestore={restore} />
        {/if}
      {/key}
    {/if}
  </div>
</section>

<style>
  @import "../styles/changes-screen.css";

  /* Over the left panel, which is a drawer on a narrow window; under the status bar's own panels. */
  .changes-screen { position: absolute; inset: 0; z-index: calc(var(--app-z-panel) + 1); display: flex; flex-direction: column; background: var(--app-bg); color: var(--app-text); }
  .nav { display: flex; align-items: center; justify-content: space-between; gap: 4px; flex: none; height: 44px; padding: 0 10px 0 14px; border-bottom: 1px solid var(--app-border); }
  .nav :global(.tab-bar) { align-self: stretch; margin-bottom: -1px; border-bottom: 0; }
  .nav :global(.tab) { padding: 0 12px; }
  /* Bold without the width: choosing a tab doesn't move the others. */
  .nav :global(.tab.active) { -webkit-text-stroke: 0.3px; border-bottom-color: var(--app-accent-bright); }
  .panel { flex: 1; min-height: 0; display: flex; }
</style>
