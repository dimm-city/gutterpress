<script module lang="ts">
  import type { RepairCopy, Revision } from "#lib/api.ts";

  /** What the drafts panel in the status bar and the Drafts tab ask for. */
  export interface DraftActions {
    /** Open a draft, by its stored name; settles when it is open, or couldn't be (which is said). */
    open: (name: string) => Promise<void>;
    create: () => void;
    rename: (draft: Revision) => void;
    remove: (draft: Revision) => void;
    copyToMain: (name: string) => void;
    /** "Keep the files as they are", after a switch that didn't finish. */
    keepFiles: () => void;
    restoreCopy: (copy: RepairCopy) => void;
    discardCopy: (copy: RepairCopy) => void;
  }
</script>

<script lang="ts">
  /**
   * DraftDialogs — everything done to a draft, and the one small dialog each of
   * them asks in. A draft online too is renamed or deleted there as well, now,
   * and deleting one that holds versions found nowhere else asks a second time,
   * naming how many. Opening asks nothing.
   *
   * Copy to the Main draft opens the Main draft, combines the picked files into
   * it and leaves the author on its Changes.
   * PWA-clean (§8): api.* routes only. Vocabulary: docs/ux-design-contract.md.
   */
  import { api } from "#lib/api.ts";
  import { dialogBehavior } from "#lib/dialog.ts";
  import { friendlyHostError, unwrapRouteError } from "#lib/errors.ts";
  import { draftLabels, draftName, revisionNameFrom } from "#lib/revision-name.ts";
  import { copiedText, count, MAIN } from "#lib/routes/changes-screen.ts";
  import * as onlineCopy from "#lib/routes/online-copy-cache.ts";
  import { keptBothMessage } from "#lib/routes/sync-controller.svelte.ts";
  import { fileName } from "#lib/routes/version-timeline.ts";

  let { projectDir, toast, beforeChange, onChanged, onOpened, onCopied }: {
    projectDir: string;
    toast: { success: (message: string) => void; error: (message: string) => void; info: (message: string) => void } | null;
    /** Write what is typed; false stops the action. */
    beforeChange: () => Promise<boolean>;
    /** The open draft, or its files, changed. */
    onChanged: (dir: string) => void;
    /** Another draft was opened or made. */
    onOpened: () => void;
    /** Files were copied into the Main draft, which is open now. */
    onCopied: () => void;
  } = $props();

  type Pending =
    | { kind: "new" }
    | { kind: "rename"; draft: Revision }
    | { kind: "delete"; draft: Revision; notInMain: number | undefined; everywhere: boolean; lost: number | null }
    | { kind: "copy"; name: string; files: string[] }
    | { kind: "keep-files" }
    | { kind: "restore-copy"; copy: RepairCopy }
    | { kind: "discard-copy"; copy: RepairCopy };
  let pending = $state.raw<Pending | null>(null);
  let typed = $state("");
  /** The files Copy leaves out. */
  let skipped = $state<Record<string, boolean>>({});
  let working = $state(false);
  let error = $state<string | null>(null);

  /** The name as it will be kept. */
  const kept = $derived(revisionNameFrom(typed));
  const hasOnlineCopy = $derived(pending ? !!onlineCopy.peek(projectDir)?.diag?.remoteUrl : false);
  const label = (name: string): string =>
    draftLabels((onlineCopy.peek(projectDir)?.revisions?.revisions ?? []).map((r) => r.name)).get(name) ?? draftName(name);

  const say = (e: unknown): string => friendlyHostError(unwrapRouteError(e instanceof Error ? e.message : String(e)));

  /** Run one action (resolving `false` keeps its dialog open). A failure shows in the dialog, or as a toast without one. */
  async function run(action: (dir: string) => Promise<unknown>, done?: () => void): Promise<void> {
    if (working) return;
    const dir = projectDir;
    working = true;
    error = null;
    try {
      if ((await action(dir)) === false) return;
      pending = null;
      onChanged(dir);
      // Every action here updated this computer's own records (and the online copy's, when it
      // touched it), so reading them again needs no new trip online.
      await onlineCopy.refresh(dir, { network: false });
      done?.();
    } catch (e) {
      if (pending) error = say(e);
      else toast?.error(say(e));
    } finally {
      working = false;
    }
  }

  function ask(next: Pending, text = ""): void {
    if (working) return;
    pending = next;
    typed = text;
    skipped = {};
    error = null;
  }
  function cancel(): void {
    if (!working) pending = null;
  }

  export const open: DraftActions["open"] = (name) => run(async (dir) => (await beforeChange()) && api.vcs.switchBranch(dir, name), onOpened);
  export const create: DraftActions["create"] = () => ask({ kind: "new" });
  export const rename: DraftActions["rename"] = (draft) => ask({ kind: "rename", draft }, draftName(draft.name));
  export const remove: DraftActions["remove"] = async (draft) => {
    // What would be lost is said before it is asked; a draft that can't be compared asks without it.
    const beside = await api.vcs.compareDraft(projectDir, draft.name).catch(() => null);
    ask({ kind: "delete", draft, notInMain: beside?.notInMain.length, everywhere: draft.where === "online-only", lost: null });
  };
  export const keepFiles: DraftActions["keepFiles"] = () => ask({ kind: "keep-files" });
  export const restoreCopy: DraftActions["restoreCopy"] = (copy) => ask({ kind: "restore-copy", copy });
  export const discardCopy: DraftActions["discardCopy"] = (copy) => ask({ kind: "discard-copy", copy });
  export const copyToMain: DraftActions["copyToMain"] = async (name) => {
    try {
      // What is typed but not on disk yet is part of the draft.
      if (!(await beforeChange())) return;
      const beside = await api.vcs.compareDraft(projectDir, name);
      ask({ kind: "copy", name, files: (beside?.notInMain ?? []).map((f) => f.path) });
    } catch (e) {
      toast?.error(say(e));
    }
  };

  function createDraft(): void {
    void run(async (dir) => (await beforeChange()) && api.vcs.createRevision(dir, typed), onOpened);
  }

  function copy(p: Extract<Pending, { kind: "copy" }>): void {
    const files = p.files.filter((f) => !skipped[f]);
    void run(
      async (dir) => {
        if (onlineCopy.peek(dir)?.revisions?.current !== MAIN) await api.vcs.switchBranch(dir, MAIN);
        try {
          const r = await api.vcs.combineDraft(dir, p.name, files);
          toast?.success(copiedText(files.length, label(p.name)));
          if (r.keptBothFiles.length) toast?.info(keptBothMessage(r.keptBothFiles, label(p.name)));
        } catch (e) {
          // The Main draft is open by now: say that the copy is what failed.
          toast?.error(`Nothing was copied. The Main draft is open and unchanged. ${say(e)}`);
        }
      },
      onCopied,
    );
  }

  /** Delete; a draft holding versions found nowhere else comes back with how many, and asks again. */
  const deleteDraft = (p: Extract<Pending, { kind: "delete" }>, everywhere: boolean, discard: boolean) =>
    run(
      async (dir) => {
        try {
          const result = await api.vcs.deleteRevision(dir, p.draft.name, { everywhere, discard });
          if (result.deleted) return true;
          pending = { ...p, everywhere, lost: result.versionsOnlyHere };
          return false;
        } catch (e) {
          // An online-only draft is refused when it changed online after the list was checked: show it as it is now.
          if (p.draft.where === "online-only") void onlineCopy.refresh(dir);
          throw e;
        }
      },
      () => toast?.success("Draft deleted"),
    );

  function submit(p: Pending): void {
    if (p.kind === "new") createDraft();
    else if (p.kind === "rename") void run((dir) => api.vcs.renameRevision(dir, p.draft.name, typed));
    else if (p.kind === "copy") copy(p);
    else if (p.kind === "keep-files") void run((dir) => api.vcs.keepUnfinishedSwitch(dir));
    else if (p.kind === "restore-copy") void run((dir) => api.vcs.restoreRepairCopy(dir, p.copy.id));
    else if (p.kind === "discard-copy") void run((dir) => api.vcs.discardRepairCopy(dir, p.copy.id, !p.copy.saved));
  }

  const copyWhen = (c: RepairCopy): string => new Date(c.savedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
</script>

{#snippet foot(confirm: string, doing: string, ready = true, danger = false, no = "Cancel")}
  {#if error}<p class="problem" role="alert">{error}</p>{/if}
  <footer class="dlg-actions">
    <button type="button" class="dlg-ghost" onclick={cancel} disabled={working}>{no}</button>
    <button type="submit" class={danger ? "danger" : "dlg-primary app-btn-primary"} disabled={working || !ready}>{working ? doing : confirm}</button>
  </footer>
{/snippet}

{#if pending}
  {@const p = pending}
  <div class="dlg-backdrop" role="presentation" onclick={cancel}></div>
  <form
    class="dlg-shell draft-dialog"
    use:dialogBehavior={{ onClose: cancel, labelledBy: "draft-dialog-title", initialFocus: p.kind === "new" || p.kind === "rename" ? "input" : p.kind === "copy" ? ".dlg-primary" : ".dlg-ghost" }}
    onsubmit={(e) => { e.preventDefault(); submit(p); }}
  >
    {#if p.kind === "new"}
      <header class="dlg-header"><h2 id="draft-dialog-title">New draft</h2></header>
      <div class="body">
        <p>A copy of the book to try changes in. The Main draft stays as it is until you copy them over.</p>
        <input type="text" aria-label="Name" bind:value={typed} placeholder="Second edition" spellcheck="false" autocomplete="off" disabled={working} />
        {#if kept && draftName(kept) !== typed.trim()}<p class="quiet">It is stored as "{kept}".</p>{/if}
      </div>
      {@render foot("Create draft", "Creating…", !!kept)}
    {:else if p.kind === "rename"}
      <header class="dlg-header"><h2 id="draft-dialog-title">Rename draft</h2></header>
      <div class="body">
        <input type="text" aria-label="New name" bind:value={typed} spellcheck="false" autocomplete="off" disabled={working} />
        {#if kept && draftName(kept) !== typed.trim()}<p class="quiet">It is stored as "{kept}".</p>{/if}
        {#if p.draft.where === "online"}
          <p class="quiet">This also renames it in the online copy. Anyone else working on "{label(p.draft.name)}" keeps the old name until they open the new one.</p>
        {:else if p.draft.where === "online-only"}
          <p class="quiet">It is renamed in the online copy. It isn't on this computer.</p>
        {/if}
      </div>
      {@render foot("Rename", "Renaming…", !!kept && kept !== p.draft.name && kept !== revisionNameFrom(draftName(p.draft.name)))}
    {:else if p.kind === "copy"}
      <header class="dlg-header"><h2 id="draft-dialog-title">Copy {label(p.name)} to the Main draft?</h2></header>
      <div class="body files">
        {#each p.files as f (f)}
          {#if p.files.length > 1}
            <label title={f}><input type="checkbox" checked={!skipped[f]} onchange={(e) => (skipped[f] = !e.currentTarget.checked)} disabled={working} /> {fileName(f)}</label>
          {:else}
            <span title={f}>{fileName(f)}</span>
          {/if}
        {/each}
      </div>
      {@render foot("Copy", "Copying…", p.files.some((f) => !skipped[f]))}
    {:else if p.kind === "keep-files"}
      <header class="dlg-header"><h2 id="draft-dialog-title">Keep the files as they are?</h2></header>
      <div class="body">
        <p>Your book will stay exactly as it is now, which may mix files from two drafts. A copy is kept, so you can still restore.</p>
      </div>
      {@render foot("Keep the files as they are", "Keeping…")}
    {:else if p.kind === "restore-copy"}
      <header class="dlg-header"><h2 id="draft-dialog-title">Restore files from this copy?</h2></header>
      <div class="body">
        <p>The files you changed before the interruption are put back from the copy from {copyWhen(p.copy)}, and saved as a version. Files from the other draft are not brought back. Anything you have changed since is saved as a version first, so nothing is lost.</p>
      </div>
      {@render foot("Restore files", "Restoring…")}
    {:else if p.kind === "discard-copy"}
      <header class="dlg-header"><h2 id="draft-dialog-title">Discard this copy?</h2></header>
      <div class="body">
        {#if p.copy.saved}
          <p>The copy from {copyWhen(p.copy)} is deleted for good. The files in it are already saved in a version, so your book and its versions are not changed.</p>
        {:else}
          <p class="warn">The files you changed in the copy from {copyWhen(p.copy)} are not saved anywhere else. Discarding it loses them for good. To keep them, choose Restore files from this copy instead.</p>
        {/if}
      </div>
      {@render foot(p.copy.saved ? "Discard" : "Discard and lose the files", "Discarding…", true, true, "Keep it")}
    {:else}
      {@const name = label(p.draft.name)}
      <header class="dlg-header"><h2 id="draft-dialog-title">Delete {name}?</h2></header>
      <div class="body">
        {#if p.lost !== null}
          <p class="warn" role="alert">
            "{name}" holds {count(p.lost, "version")} that {p.lost === 1 ? "isn't" : "aren't"} in any other
            draft{p.everywhere ? "" : " or in the online copy"}. Deleting it loses {p.lost === 1 ? "that version" : "them"} for good.
          </p>
        {:else}
          {#if p.notInMain}
            <p>{count(p.notInMain, "file")} in this draft {p.notInMain === 1 ? "is" : "are"} not in the Main draft and will be lost.</p>
          {:else if p.notInMain === 0}
            <p>Everything in this draft is already in the Main draft.</p>
          {/if}
          {#if p.draft.where === "online"}
            <p>It is on this computer and in the online copy. Delete it from this computer only, or from the online copy too?</p>
          {:else if p.draft.where === "online-only"}
            <p>It is deleted from the online copy. It isn't on this computer.</p>
          {:else if hasOnlineCopy}
            <p>It is deleted from this computer. It isn't in the online copy.</p>
          {/if}
        {/if}
      </div>
      {#if error}<p class="problem" role="alert">{error}</p>{/if}
      <footer class="dlg-actions">
        <button type="button" class="dlg-ghost" onclick={cancel} disabled={working}>{p.lost !== null ? "Keep it" : "Cancel"}</button>
        {#if p.lost !== null}
          <button type="button" class="danger" onclick={() => void deleteDraft(p, p.everywhere, true)} disabled={working}>Delete anyway</button>
        {:else if p.draft.where === "online"}
          <button type="button" class="danger soft" onclick={() => void deleteDraft(p, false, false)} disabled={working}>Delete on this computer only</button>
          <button type="button" class="danger" onclick={() => void deleteDraft(p, true, false)} disabled={working}>Delete everywhere</button>
        {:else}
          <button type="button" class="danger" onclick={() => void deleteDraft(p, p.everywhere, false)} disabled={working}>{working ? "Deleting…" : "Delete draft"}</button>
        {/if}
      </footer>
    {/if}
  </form>
{/if}

<style>
  @import "../styles/dialog-shell.css";

  .draft-dialog { width: min(460px, 92vw); }
  .body { display: flex; flex-direction: column; gap: 10px; padding: 16px 18px; overflow: auto; font-size: 13px; color: var(--app-text-secondary); }
  .body p { margin: 0; line-height: 1.45; }
  .body .quiet { font-size: 12px; color: var(--app-text-muted); }
  .body .warn { color: var(--app-warning-text); }
  .body input[type="text"] { width: 100%; box-sizing: border-box; padding: 8px 10px; font: inherit; }
  .files { font: 12.5px var(--app-font-mono); color: var(--app-text); }
  .files label { display: flex; align-items: center; gap: 8px; }
  .files input { flex: none; width: 15px; height: 15px; margin: 0; accent-color: var(--app-accent); }
  .problem { margin: 0; padding: 0 18px 12px; font-size: 13px; color: var(--app-error-text); }
  .danger { border-color: var(--app-error-strong); background: var(--app-error-strong); color: var(--app-text-on-accent); }
  .danger.soft { background: transparent; color: var(--app-error-text); }
</style>
