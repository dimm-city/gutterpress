<script lang="ts">
  /**
   * ChangesScreen — Changes, History and Drafts: one screen, opened and closed
   * like Book setup (AppView: over the whole window, Close or Escape to leave).
   * It owns what the tabs share: the open draft, and asking before files are put
   * back.
   */
  import { onMount } from "svelte";
  import AppView from "#lib/components/AppView.svelte";
  import ChangesTab from "#lib/components/ChangesTab.svelte";
  import DraftsTab from "#lib/components/DraftsTab.svelte";
  import type { DraftActions } from "#lib/components/DraftDialogs.svelte";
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
    /** Send; `upTo`: only that version and the ones before it. */
    onSend: (upTo?: string) => Promise<void>;
    onGetFromMain: () => Promise<void>;
    onSaveVersion: () => Promise<boolean>;
    /** This screen changed files of the book on disk. */
    onFilesChanged: () => void;
    onOpenFile: (path: string) => void;
  } = $props();

  const TABS = [
    { id: "changes", label: "Changes" },
    { id: "versions", label: "History" },
    { id: "drafts", label: "Drafts" },
  ] as const;

  // svelte-ignore state_referenced_locally
  let known = $state.raw<onlineCopy.OnlineCopySnapshot | null>(onlineCopy.peek(projectDir) ?? null);
  const list = $derived(known?.revisions ?? null);
  const current = $derived(list?.current ?? null);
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
    !list || !current || current === MAIN ? null : (draftLabels(list.revisions.map((r) => r.name)).get(current) ?? draftName(current)),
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

  onMount(() => {
    const stop = onlineCopy.subscribe(projectDir, know);
    void onlineCopy.get(projectDir).then(know, () => {});
    return stop;
  });
</script>

<AppView title="Changes, history and drafts" icon="history" measure={1600} fill class="changes-screen" initialFocus='[role="tab"][aria-selected="true"]' {onClose}>
  <Tabs tabs={TABS} active={tab} label="Views" idPrefix="changes-screen" onselect={(id) => (tab = id)} />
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
</AppView>

<style>
  @import "../styles/changes-screen.css";

  .panel { flex: 1; min-height: 0; display: flex; }
</style>
