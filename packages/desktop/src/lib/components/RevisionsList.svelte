<script lang="ts">
  /**
   * RevisionsList — Book setup → Drafts (#448): separate lines of work in the
   * same book ("Second edition", "Editor's pass") that the author can start,
   * switch, rename and delete. (The git word is "revision"; the author's word
   * is "draft", and the first one is the "Main draft".)
   *
   * One row per draft: its name, where it is kept (only for a book with an
   * online copy), when it was saved, Switch (not on the open one) and Version
   * history, which shows any draft's without switching. The "more" menu has Rename… (every draft) and
   * Delete… (every one but the open one). The list's last row is New draft.
   *
   *   Online                  — on this computer and in the online copy
   *   Changes not online yet  — this computer has versions the online copy hasn't
   *   Only on this computer   — never sent
   *   Online only             — in the online copy, not on this computer yet
   *
   * New draft, Rename and Delete each open a small dialog that says what will
   * happen before it happens: an online draft is renamed or deleted in the
   * online copy too, now, and deleting one that holds versions found nowhere
   * else asks a second time, naming how many. The open draft comes first; past
   * five a field finds one by name, and the list shows five until "Show all".
   * A switch that didn't finish, and files a repair kept, come before the list.
   *
   * Reads come from the shared online-copy snapshot (`online-copy-cache`): the
   * list shows at once, dims where each draft is kept while the online check
   * runs, and never goes online again because of something done on this
   * computer (switch, rename, make, delete). The first page of Version history
   * is read here too, so that screen opens at once.
   * Vocabulary: docs/ux-design-contract.md.
   *
   * PWA-clean (§8): api.* routes only.
   */
  import { onMount, tick } from "svelte";
  import Icon from "#lib/components/Icon.svelte";
  import { api, type RepairCopy, type Revision, type RevisionList } from "#lib/api.ts";
  import * as onlineCopy from "#lib/routes/online-copy-cache.ts";
  import { dialogBehavior } from "#lib/dialog.ts";
  import { friendlyHostError, unwrapRouteError } from "#lib/errors.ts";
  import { whenShort } from "#lib/routes/version-timeline.ts";
  import { agoFull } from "#lib/routes/backup-card.ts";
  import { draftLabels, draftName, revisionNameFrom, revisionsShown } from "#lib/revision-name.ts";

  let {
    projectDir,
    disabled = false,
    onChanged,
    onTurnOnHistory,
    onBrowseVersions,
  }: {
    projectDir: string;
    /** The book is being sent. */
    disabled?: boolean;
    /** Another revision was opened, made or renamed: the files under `projectDir` may have changed under the open editor. */
    onChanged?: () => void;
    /** Turn on version history: the page's own (its toast says how it went). */
    onTurnOnHistory?: () => Promise<void>;
    /** Open the Version history screen over this one: the open draft's, or `revision`'s. */
    onBrowseVersions?: (revision?: string) => void;
  } = $props();

  let list = $state<RevisionList | null>(null);
  /** The first read is done: no list now means a plain folder. */
  let loaded = $state(false);
  let hasOnlineCopy = $state(false);
  /** The refresh from the online copy is still running. */
  let checking = $state(false);
  let working = $state(false);
  let error = $state<string | null>(null);

  /** The one open dialog: a new revision, a rename, or a delete (a second step when versions would be lost). */
  type Pending =
    | { kind: "new" }
    | { kind: "rename"; revision: Revision }
    | { kind: "delete"; revision: Revision; everywhere: boolean; lost: number | null }
    | { kind: "keep-as-is" }
    | { kind: "restore-copy"; copy: RepairCopy }
    | { kind: "discard-copy"; copy: RepairCopy };
  let pending = $state<Pending | null>(null);
  let typed = $state("");
  /** The row whose "more" menu is open. */
  let menuFor = $state<string | null>(null);

  /** More revisions than this and the card offers a filter by name, and shows this many until "Show all". */
  const FEW = 5;
  let find = $state("");
  let showAll = $state(false);
  const filtering = $derived((list?.revisions.length ?? 0) > FEW);
  const matching = $derived(revisionsShown(list?.revisions ?? [], filtering ? find : ""));
  const shown = $derived(showAll || find.trim() ? matching : matching.slice(0, FEW));
  const currentName = $derived(list?.current ?? null);
  /** Each draft's shown name; two that would read the same carry their stored names. */
  const labels = $derived(draftLabels((list?.revisions ?? []).map((r) => r.name)));
  const label = (name: string): string => labels.get(name) ?? draftName(name);

  /** Said once when an interrupted switch was put right on opening this card. */
  let repairNotice = $state<string | null>(null);

  /** The last online check reached the online copy. */
  let checkedOnline = $state(true);
  /** "Last saved 2 days ago" is counted from when the list was last read. */
  let now = $state(Date.now());
  /** The banner above the tab shows the action error while it is there. */
  const banner = $derived(!!(list?.unfinishedSwitch || list?.repairCopies?.length || repairNotice));

  function apply(snap: onlineCopy.OnlineCopySnapshot): void {
    list = snap.revisions ?? list;
    loaded = true;
    hasOnlineCopy = !!snap.diag?.remoteUrl;
    checking = snap.checking;
    checkedOnline = snap.checkedOnline;
    repairNotice = list?.repairNotice ?? repairNotice;
    now = Date.now();
  }

  /** The shared snapshot shows at once; it refreshes behind itself only when it is over a minute old. */
  async function load(): Promise<void> {
    try {
      apply(await onlineCopy.get(projectDir));
    } catch {
      // The list stays as it was.
    }
  }

  /** The first page of Version history, so that screen opens at once. */
  const readVersions = () => void onlineCopy.versionsPage(projectDir).catch(() => {});

  onMount(() => {
    const stop = onlineCopy.subscribe(projectDir, apply);
    void load();
    readVersions();
    return () => {
      stop();
      onlineCopy.dropVersionsPage(projectDir);
    };
  });

  const whereLabel = (r: Revision): string =>
    r.where === "online" ? (r.notBackedUp ? "Changes not online yet" : "Online") : r.where === "online-only" ? "Online only" : "Only on this computer";

  /** Run one revision action (resolving `false` keeps its dialog open): `error` on failure; on success the list reloads and `onChanged` tells the page. */
  async function run(action: () => Promise<unknown>): Promise<void> {
    if (working) return;
    working = true;
    error = null;
    try {
      if ((await action()) === false) return;
      pending = null;
      // Every action here updated this computer's own records (and the online copy's, when it
      // touched it), so reading them again needs no new trip online.
      apply(await onlineCopy.refresh(projectDir, { network: false }));
      // Another draft is open: its files and its versions.
      onlineCopy.dropVersionsPage(projectDir);
      readVersions();
      onChanged?.();
    } catch (e) {
      error = friendlyHostError(unwrapRouteError(e instanceof Error ? e.message : String(e)));
    } finally {
      working = false;
    }
  }

  function open(p: Pending, text = ""): void {
    menuFor = null;
    pending = p;
    typed = text;
    error = null;
  }

  function cancel(): void {
    if (!working) pending = null;
  }

  /** A plain folder: nothing here until version history is on. */
  async function turnOn(): Promise<void> {
    if (working) return;
    working = true;
    await onTurnOnHistory?.();
    onlineCopy.invalidate(projectDir);
    await onlineCopy.refresh(projectDir, { fresh: true }).catch(() => {});
    working = false;
  }

  const switchTo = (name: string) => run(() => api.vcs.switchBranch(projectDir, name));
  const create = () => run(() => api.vcs.createRevision(projectDir, typed));
  const restoreCopy = (id: string) => run(() => api.vcs.restoreRepairCopy(projectDir, id));
  const discardCopy = (c: RepairCopy) => run(() => api.vcs.discardRepairCopy(projectDir, c.id, !c.saved));
  /** "Keep files as they are" for a switch that could not be put right. */
  const keepAsIs = () => run(() => api.vcs.keepUnfinishedSwitch(projectDir));
  /** Said when "Try again" ran and the switch is still unfinished. */
  let retryFailed = $state(false);
  async function tryAgain(): Promise<void> {
    retryFailed = false;
    // The host puts a half-done switch right when it reads the list: read it again, on this computer only.
    apply(await onlineCopy.refresh(projectDir, { network: false }));
    retryFailed = Boolean(list?.unfinishedSwitch);
  }
  const copyWhen = (c: RepairCopy): string =>
    new Date(c.savedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  const rename = (from: string) => run(() => api.vcs.renameRevision(projectDir, from, typed));

  /** Delete; a revision holding versions found nowhere else comes back with how many, and asks again. */
  const remove = (p: Extract<Pending, { kind: "delete" }>, everywhere: boolean, discard: boolean) =>
    run(async () => {
      try {
        const result = await api.vcs.deleteRevision(projectDir, p.revision.name, { everywhere, discard });
        if (result.deleted) return true;
        pending = { ...p, everywhere, lost: result.versionsOnlyHere };
        return false;
      } catch (e) {
        // An online-only revision is refused when it changed online after the list was checked: show it as it is now.
        if (p.revision.where === "online-only") void onlineCopy.refresh(projectDir);
        throw e;
      }
    });

  /** The name as it will be kept, when it differs from what was typed. */
  const kept = $derived(revisionNameFrom(typed));

  async function toggleMenu(name: string, trigger: HTMLButtonElement): Promise<void> {
    menuFor = menuFor === name ? null : name;
    if (!menuFor) return;
    await tick();
    trigger.parentElement?.querySelector<HTMLButtonElement>("[role='menuitem']")?.focus();
  }

  /** Escape or Tab out of a row menu closes it, and Escape hands focus back to its button. */
  function menuKeydown(e: KeyboardEvent): void {
    if (e.key !== "Escape" && e.key !== "Tab") return;
    const wrap = (e.currentTarget as HTMLElement).closest(".menu-wrap");
    menuFor = null;
    if (e.key === "Escape") {
      e.stopPropagation();
      wrap?.querySelector<HTMLButtonElement>(".more")?.focus();
    }
  }

  function closeMenuOutside(e: PointerEvent): void {
    if (menuFor && !(e.target as Element | null)?.closest?.(".menu-wrap")) menuFor = null;
  }
</script>

<svelte:window onpointerdown={closeMenuOutside} />

{#if list && (list.unfinishedSwitch || list.repairCopies?.length || repairNotice)}
  <!-- Something to put right after a switch or a repair: a banner the tab places at its top. -->
  <section class="drafts-banner" aria-label="Drafts to put right">
    {#if list.unfinishedSwitch}
      <div class="banner-part" role="alert">
        <h3><Icon name="triangle-alert" size={15} /> Switching drafts didn't finish</h3>
        <p>{list.unfinishedSwitch.message}</p>
        <p class="hint">
          "Put the book back" returns it to how it was before the switch. "Keep the files as they are" leaves what is on screen now{list.unfinishedSwitch.copy ? " (a copy is kept below)" : ""}; check them before you build or save.
        </p>
        <div class="banner-actions">
          <button class="app-btn-primary small" onclick={() => void tryAgain()} disabled={working || checking}>Put the book back</button>
          <button class="ghost small" onclick={() => open({ kind: "keep-as-is" })} disabled={working || disabled}>Keep the files as they are</button>
        </div>
        {#if retryFailed}<p class="error" role="alert">Still couldn't put the book back. Your files are unchanged.</p>{/if}
      </div>
    {/if}
    {#if list.repairCopies?.length}
      <div class="banner-part" id="repair-copies">
        <h3><Icon name="info" size={15} /> Saved copies after a repair</h3>
        <p class="hint">
          Gutterpress couldn't finish a repair or a switch, so it kept a copy of your files here first. Nothing is lost. You can bring a copy back, or discard it when you don't need it. Copies you no longer need clear themselves once their files are in a saved version.
        </p>
        <ul class="rev-list" aria-label="Saved copies after a repair">
          {#each list.repairCopies as c (c.id)}
            <li class="rev">
              <div class="rev-main">
                <span class="rev-name">Copy from {whenShort(c.savedAt, Date.now())}{#if c.revision}, from "{label(c.revision)}"{/if}</span>
                <span class="rev-meta" class:pending={!c.saved}>{c.saved ? "Your changes are saved in a version" : "Not saved anywhere else"}</span>
              </div>
              <div class="rev-actions">
                <button class="ghost small" onclick={() => open({ kind: "restore-copy", copy: c })} disabled={working || disabled}>Restore files from this copy</button>
                <button class="ghost small" onclick={() => open({ kind: "discard-copy", copy: c })} disabled={working || disabled}>Discard</button>
              </div>
            </li>
          {/each}
        </ul>
      </div>
    {/if}
    {#if repairNotice}<p class="hint" role="status">{repairNotice}</p>{/if}
    {#if error && !pending}<p class="error" role="alert">{error}</p>{/if}
  </section>
{/if}

{#if list}
  <section class="revisions" class:checking class:local={!hasOnlineCopy} aria-label="Drafts">
    {#if list.revisions.length === 1 && !banner}<p>A draft is a separate line of work in this book, like a second edition.</p>{/if}
    {#if filtering}
      <input
        class="input find"
        type="search"
        bind:value={find}
        placeholder="Find a draft"
        aria-label="Find a draft"
        spellcheck="false"
        autocomplete="off"
      />
    {/if}

    <div class="list-box">
      <ul class="rev-list" aria-label="Drafts">
        {#each shown as r (r.name)}
          <li class="rev">
            <div><span class="rev-name">{label(r.name)}</span> {#if r.current}<span class="here">You are here</span>{/if}</div>
            {#if hasOnlineCopy}<span class="rev-where">{whereLabel(r)}</span>{/if}
            <span class="rev-saved">{#if r.savedAt}Saved {agoFull(r.savedAt, now)}{/if}</span>
            <div class="rev-actions">
              {#if !r.current}
                <button class="ghost small" aria-label="Switch to {label(r.name)}" onclick={() => void switchTo(r.name)} disabled={working || disabled}>Switch</button>
              {/if}
              {#if onBrowseVersions}
                <button class="ghost small" aria-label="Version history of {label(r.name)}" onclick={() => onBrowseVersions(r.current ? undefined : r.name)}>Version history</button>
              {/if}
              <div class="menu-wrap">
                <button
                  class="more"
                  aria-label="More for {label(r.name)}"
                  aria-haspopup="menu"
                  aria-expanded={menuFor === r.name}
                  onclick={(e) => void toggleMenu(r.name, e.currentTarget)}
                  disabled={working || disabled}
                ><Icon name="more-horizontal" size={16} /></button>
                {#if menuFor === r.name}
                  <div class="menu" role="menu" aria-label={label(r.name)} tabindex="-1" onkeydown={menuKeydown}>
                    <button role="menuitem" onclick={() => open({ kind: "rename", revision: r }, draftName(r.name))}>Rename…</button>
                    {#if !r.current}
                      <button role="menuitem" class="danger" onclick={() => open({ kind: "delete", revision: r, everywhere: r.where === "online-only", lost: null })}>Delete…</button>
                    {/if}
                  </div>
                {/if}
              </div>
            </div>
          </li>
        {:else}
          <li class="none">No drafts match.</li>
        {/each}
      </ul>
      {#if !find.trim() && matching.length > FEW}
        <div class="list-foot">
          <button class="link" onclick={() => (showAll = !showAll)}>
            {showAll ? "Show fewer" : `Show all ${matching.length} drafts`}
          </button>
        </div>
      {/if}
      <button class="new" onclick={() => open({ kind: "new" })} disabled={working || disabled}><Icon name="plus" size={14} /> New draft</button>
    </div>
    {#if hasOnlineCopy && !checking && !checkedOnline}
      <p class="hint">Couldn't check the online copy just now, so drafts made elsewhere may be missing.</p>
    {/if}
    {#if error && !pending && !banner}<p class="error" role="alert">{error}</p>{/if}
  </section>
{:else if loaded}
  <section class="revisions">
    <p>Turn on version history to go back to earlier versions and to keep drafts, like a second edition.</p>
    <button class="app-btn-primary turn-on" onclick={() => void turnOn()} disabled={working || !onTurnOnHistory}>{working ? "Turning on…" : "Turn on version history"}</button>
  </section>
{:else}
  <p class="hint">Loading your drafts…</p>
{/if}

{#if pending}
  {@const p = pending}
  <div class="dlg-backdrop" role="presentation" onclick={cancel}></div>
  <form
    class="dlg-shell rev-dialog"
    use:dialogBehavior={{ onClose: cancel, labelledBy: "rev-dialog-title", initialFocus: p.kind === "delete" || p.kind === "keep-as-is" || p.kind === "restore-copy" || p.kind === "discard-copy" ? ".dlg-actions .dlg-ghost" : "input" }}
    onsubmit={(e) => {
      e.preventDefault();
      if (p.kind === "new") void create();
      else if (p.kind === "rename") void rename(p.revision.name);
      else if (p.kind === "keep-as-is") void keepAsIs();
      else if (p.kind === "restore-copy") void restoreCopy(p.copy.id);
      else if (p.kind === "discard-copy") void discardCopy(p.copy);
    }}
  >
    {#if p.kind === "new"}
      <header class="dlg-header"><h2 id="rev-dialog-title">New draft</h2></header>
      <div class="dlg-body">
        <label class="field">
          <span class="lbl">Name</span>
          <input class="input" bind:value={typed} placeholder="Second edition" spellcheck="false" autocomplete="off" disabled={working} />
        </label>
        {#if kept && kept !== typed.trim()}<p class="hint quiet">It is stored as "{kept}".</p>{/if}
        <p class="hint">
          It starts from your book as it is now (work not in a version yet is saved as one first), and you switch to it.{hasOnlineCopy ? " It goes online the next time you send." : ""}
        </p>
      </div>
      {#if error}<p class="dlg-error error" role="alert">{error}</p>{/if}
      <footer class="dlg-actions">
        <button type="button" class="dlg-ghost" onclick={cancel} disabled={working}>Cancel</button>
        <button type="submit" class="dlg-primary app-btn-primary" disabled={working || !kept}>{working ? "Creating…" : "Create draft"}</button>
      </footer>
    {:else if p.kind === "rename"}
      <header class="dlg-header"><h2 id="rev-dialog-title">Rename "{draftName(p.revision.name)}"</h2></header>
      <div class="dlg-body">
        <label class="field">
          <span class="lbl">New name</span>
          <input class="input" bind:value={typed} spellcheck="false" autocomplete="off" disabled={working} />
        </label>
        {#if kept && kept !== typed.trim()}<p class="hint quiet">It is stored as "{kept}".</p>{/if}
        {#if p.revision.where === "online"}
          <p class="hint">This also renames it in the online copy. Anyone else working on "{draftName(p.revision.name)}" keeps the old name until they switch to the new one.</p>
        {:else if p.revision.where === "online-only"}
          <p class="hint">It is renamed in the online copy. It isn't on this computer.</p>
        {/if}
      </div>
      {#if error}<p class="dlg-error error" role="alert">{error}</p>{/if}
      <footer class="dlg-actions">
        <button type="button" class="dlg-ghost" onclick={cancel} disabled={working}>Cancel</button>
        <button type="submit" class="dlg-primary app-btn-primary" disabled={working || !kept || kept === p.revision.name || kept === revisionNameFrom(draftName(p.revision.name))}>{working ? "Renaming…" : "Rename"}</button>
      </footer>
    {:else if p.kind === "keep-as-is"}
      <header class="dlg-header"><h2 id="rev-dialog-title">Keep the files as they are?</h2></header>
      <div class="dlg-body">
        <p>Your book will stay exactly as it is now, which may mix files from two drafts. A copy is kept, so you can still restore.</p>
      </div>
      {#if error}<p class="dlg-error error" role="alert">{error}</p>{/if}
      <footer class="dlg-actions">
        <button type="button" class="dlg-ghost" onclick={cancel} disabled={working}>Cancel</button>
        <button type="submit" class="dlg-primary app-btn-primary" disabled={working}>{working ? "Keeping…" : "Keep the files as they are"}</button>
      </footer>
    {:else if p.kind === "restore-copy"}
      <header class="dlg-header"><h2 id="rev-dialog-title">Restore files from this copy?</h2></header>
      <div class="dlg-body">
        <p>The files you changed before the interruption are put back from the copy from {copyWhen(p.copy)}, and saved as a version. Files from the other revision are not brought back. Anything you have changed since is saved as a version first, so nothing is lost.</p>
      </div>
      {#if error}<p class="dlg-error error" role="alert">{error}</p>{/if}
      <footer class="dlg-actions">
        <button type="button" class="dlg-ghost" onclick={cancel} disabled={working}>Cancel</button>
        <button type="submit" class="dlg-primary app-btn-primary" disabled={working}>{working ? "Restoring…" : "Restore files"}</button>
      </footer>
    {:else if p.kind === "discard-copy"}
      <header class="dlg-header"><h2 id="rev-dialog-title">Discard this copy?</h2></header>
      <div class="dlg-body">
        {#if p.copy.saved}
          <p>The copy from {copyWhen(p.copy)} is deleted for good. The files in it are already saved in a version, so your book and its versions are not changed.</p>
        {:else}
          <p class="warn">The files you changed in the copy from {copyWhen(p.copy)} are not saved anywhere else. Discarding it loses them for good. To keep them, choose Restore files from this copy instead.</p>
        {/if}
      </div>
      {#if error}<p class="dlg-error error" role="alert">{error}</p>{/if}
      <footer class="dlg-actions">
        <button type="button" class="dlg-ghost" onclick={cancel} disabled={working}>Keep it</button>
        <button type="submit" class="dlg-danger" disabled={working}>{working ? "Discarding…" : p.copy.saved ? "Discard" : "Discard and lose the files"}</button>
      </footer>
    {:else}
      <header class="dlg-header"><h2 id="rev-dialog-title">Delete "{draftName(p.revision.name)}"?</h2></header>
      <div class="dlg-body">
        {#if p.lost !== null}
          <p class="warn" role="alert">
            "{draftName(p.revision.name)}" holds {p.lost} {p.lost === 1 ? "version" : "versions"} that {p.lost === 1 ? "isn't" : "aren't"} in any other
            draft{p.everywhere ? "" : " or in the online copy"}. Deleting it loses {p.lost === 1 ? "that version" : "them"} for good.
          </p>
        {:else if p.revision.where === "online"}
          <p>"{draftName(p.revision.name)}" is on this computer and in the online copy. Delete it from this computer only, or from the online copy too?</p>
        {:else if p.revision.where === "online-only"}
          <p>It is deleted from the online copy. It isn't on this computer.</p>
        {:else}
          <p>It is deleted from this computer. It isn't in the online copy.</p>
        {/if}
      </div>
      {#if error}<p class="dlg-error error" role="alert">{error}</p>{/if}
      <footer class="dlg-actions">
        <button type="button" class="dlg-ghost" onclick={cancel} disabled={working}>{p.lost !== null ? "Keep it" : "Cancel"}</button>
        {#if p.lost !== null}
          <button type="button" class="dlg-danger" onclick={() => void remove(p, p.everywhere, true)} disabled={working}>Delete anyway</button>
        {:else if p.revision.where === "online"}
          <button type="button" class="dlg-danger-soft" onclick={() => void remove(p, false, false)} disabled={working}>Delete on this computer only</button>
          <button type="button" class="dlg-danger" onclick={() => void remove(p, true, false)} disabled={working}>Delete everywhere</button>
        {:else}
          <button type="button" class="dlg-danger" onclick={() => void remove(p, p.everywhere, false)} disabled={working}>{working ? "Deleting…" : "Delete"}</button>
        {/if}
      </footer>
    {/if}
  </form>
{/if}

<style>
  @import "../styles/config-section-shared.css";
  @import "../styles/dialog-shell.css";

  .revisions { display: flex; flex-direction: column; gap: 12px; }
  .revisions > p { margin: 0; font-size: 13px; }
  .find { max-width: 280px; }
  .turn-on { align-self: flex-start; }
  .rev-list { list-style: none; margin: 0; padding: 0; }
  .rev {
    display: grid; grid-template-columns: minmax(0, 32fr) minmax(0, 24fr) minmax(0, 20fr) auto; align-items: center; gap: 2px 12px;
    min-height: 44px; padding: 4px 8px 4px 14px; font-size: 13px; color: var(--app-text-secondary);
  }
  .local .rev { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto; }
  .rev + .rev { border-top: 1px solid var(--app-border-subtle); }
  .rev-name { font-weight: 500; color: var(--app-text); overflow-wrap: anywhere; }
  .here { margin-left: 4px; color: var(--app-text-muted); white-space: nowrap; }
  .rev-saved, .rev-meta { color: var(--app-text-muted); }
  .rev-actions { display: flex; align-items: center; justify-content: flex-end; gap: 4px; min-width: 206px; }
  /* While the online check runs, where each draft is kept is the last known answer: dimmed. */
  .checking .rev-where { color: var(--app-text-muted); }
  .none { padding: 12px 14px; font-size: 13px; color: var(--app-text-muted); }
  .new {
    width: 100%; min-height: 44px; padding: 8px 14px; border: 0; border-top: 1px solid var(--app-border-subtle); border-radius: 0 0 5px 5px;
    background: none; color: var(--app-link);
  }
  .new:hover:not(:disabled) { background: var(--app-surface-hover); }
  .new:focus-visible { outline-offset: -2px; }

  /* Something to put right: the one box on the page that asks for attention. */
  .drafts-banner { border: 1px solid var(--app-border); border-radius: 6px; background: var(--app-surface); }
  .banner-part { display: flex; flex-direction: column; gap: 6px; padding: 14px; font-size: 13px; color: var(--app-text); }
  .banner-part + .banner-part { border-top: 1px solid var(--app-border-subtle); }
  .banner-part h3 { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 15px; font-weight: 600; }
  .banner-part h3 :global(svg) { color: var(--app-warning-text); }
  .banner-part p { margin: 0; }
  .banner-part .rev-list { margin: 4px -14px -14px; border-top: 1px solid var(--app-border-subtle); }
  .banner-part .rev { grid-template-columns: minmax(0, 1fr) auto; padding: 8px 14px; }
  .banner-part .pending { color: var(--app-warning-text); }
  .rev-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .banner-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .drafts-banner > p { padding: 0 14px 12px; }

  @media (max-width: 720px) {
    .rev, .local .rev { grid-template-columns: minmax(0, 1fr) auto; padding: 8px 8px 8px 14px; }
    .rev-where, .rev-saved { grid-column: 1; }
    .rev-actions { grid-column: 2; grid-row: 1 / span 3; min-width: 0; }
    .banner-part .rev { grid-template-columns: minmax(0, 1fr); }
    .banner-part .rev-actions { grid-column: 1; grid-row: auto; justify-content: flex-start; }
  }
  /* A phone's width has no room for the buttons beside the name. */
  @media (max-width: 480px) {
    .rev, .local .rev { grid-template-columns: minmax(0, 1fr); }
    .rev-actions { grid-column: 1; grid-row: auto; justify-content: flex-start; margin-top: 4px; }
  }

  .menu-wrap { position: relative; }
  .more {
    padding: 4px 6px; border-color: transparent; background: transparent; color: var(--app-text-muted);
  }
  .more:hover:not(:disabled), .more[aria-expanded="true"] { background: var(--app-surface-hover); color: var(--app-text); }
  .menu {
    position: absolute; right: 0; top: calc(100% + 4px); z-index: var(--app-z-popover);
    display: flex; flex-direction: column; min-width: 150px; padding: 4px;
    background: var(--app-surface-raised); border: 1px solid var(--app-border); border-radius: 6px;
    box-shadow: 0 6px 18px var(--app-shadow-md);
  }
  .menu button {
    justify-content: flex-start; padding: 6px 10px; border: 0; border-radius: 4px;
    background: transparent; color: var(--app-text); font-size: 13px; text-align: left;
  }
  .menu button:hover, .menu button:focus-visible { background: var(--app-surface-hover); outline: none; }
  .menu .danger { color: var(--app-error-text); }

  .rev-dialog { width: min(460px, 92vw); }
  .dlg-body { display: flex; flex-direction: column; gap: 10px; padding: 16px 18px 4px; font-size: 13px; color: var(--app-text-secondary); }
  .dlg-body p { margin: 0; line-height: 1.45; }
  .dlg-body { padding-bottom: 12px; }
  .hint.quiet { font-size: 12px; color: var(--app-text-muted); }
  .dlg-body .field { gap: 5px; }
  .dlg-body .lbl { font-size: 13px; }
  .dlg-body .input { padding: 8px 10px; font-size: 13px; }
  .dlg-error { margin: 8px 18px 0; }
  .warn { color: var(--app-warning-text); }
  .dlg-danger, .dlg-danger-soft {
    padding: 7px 14px; border-radius: 5px; font: inherit; font-size: 13px; cursor: pointer; border: 1px solid var(--app-error-strong);
  }
  .dlg-danger { background: var(--app-error-strong); color: var(--app-text-on-accent); }
  .dlg-danger-soft { background: transparent; color: var(--app-error-text); }
  .dlg-danger:disabled, .dlg-danger-soft:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
