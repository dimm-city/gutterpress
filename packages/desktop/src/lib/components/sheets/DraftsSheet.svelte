<script lang="ts">
  /**
   * DraftsSheet — the book's drafts, in the sync sheet (the indicator shows
   * the open draft's name), and compact in the Quiet sheet's Drafts section.
   * A draft is a separate line of work in the same book ("Second edition");
   * the book's first one is the "Main draft".
   *
   * Click a row to switch (what is in the editor is saved first). Each row's
   * "…" menu: Bring into <open draft>… (DraftReview, in this sheet), Version
   * history (without switching), Rename… and Delete…; Rename and Delete ask in
   * the row, saying first what happens online and what would be lost for good.
   * In a draft other than the Main draft, the open draft's menu also has Bring
   * into Main draft…. New draft starts one from the open draft. Past five
   * drafts a field finds one by name. Copies kept after a repair come first.
   *
   * Reads come from the shared online-copy snapshot (the host passes it as
   * `drafts`); after an action it is read again on this computer only.
   *
   * PWA-clean (§8): api.* routes only.
   */
  import { onMount, tick } from "svelte";
  import SyncSheet from "#lib/components/SyncSheet.svelte";
  import DraftReview from "#lib/components/DraftReview.svelte";
  import SheetMenu, { type MenuItem } from "#lib/components/sheets/SheetMenu.svelte";
  import Icon from "#lib/components/Icon.svelte";
  import { api, type OtherSide, type RepairCopy, type Revision, type RevisionList } from "#lib/api.ts";
  import * as onlineCopy from "#lib/routes/online-copy-cache.ts";
  import { whenShort } from "#lib/routes/version-timeline.ts";
  import { draftLabels, draftName, revisionNameFrom, revisionsShown } from "#lib/revision-name.ts";
  import { friendlyHostError, unwrapRouteError } from "#lib/errors.ts";

  let {
    projectDir,
    repoRoot = null,
    drafts,
    hasOnlineCopy = false,
    checking = false,
    paused = false,
    bringIn = null,
    compact = false,
    fileName,
    readNames,
    beforeChange,
    onChanged,
    onBrowseVersions,
    onExpand,
    onClose,
  }: {
    projectDir: string;
    /** The repository the book is in (a bring-in's paths are relative to it). */
    repoRoot?: string | null;
    /** The book's drafts (the shared online-copy snapshot; the sheet may `onlineCopy.refresh` it after an action); null while first read. */
    drafts: RevisionList | null;
    /** The book has an online copy ("Not online yet" beside a draft only matters then). */
    hasOnlineCopy?: boolean;
    /** The online copy is being checked: drafts made elsewhere may still appear. */
    checking?: boolean;
    /** A switch didn't finish: no switch, new draft or bring-in (the Problem sheet offers the way out). */
    paused?: boolean;
    /** Open straight into bringing this side in (the Main-draft notice, the Quiet sheet's row menu). */
    bringIn?: OtherSide | null;
    /** Only the list and New draft, for the Quiet sheet's Drafts section (no SyncSheet frame). */
    compact?: boolean;
    fileName: (path: string) => string;
    /** Files a bring-in is about to name: the host reads their titles. */
    readNames?: (paths: string[]) => void;
    /** Save what is still in the editor before files change under it; false: the author said no, or it failed. */
    beforeChange: () => Promise<boolean>;
    /** The book's files changed under the editor (another draft is open, or a draft came in). */
    onChanged: (dir: string) => void;
    /** Version history: the open draft's, or `revision`'s without switching (the host closes the sheet first). */
    onBrowseVersions: (revision?: string) => void;
    /** compact only: something needs the full sheet (Bring in…): the host opens the Drafts sheet with it. */
    onExpand?: (bringIn?: OtherSide) => void;
    onClose: () => void;
  } = $props();

  const list = $derived(drafts?.revisions ?? []);
  const current = $derived(drafts?.current ?? null);
  const labels = $derived(draftLabels(list.map((r) => r.name)));
  const label = (n: string): string => labels.get(n) ?? draftName(n);
  const currentLabel = $derived(current ? label(current) : "this draft");
  const stopped = $derived(paused || !!drafts?.unfinishedSwitch);
  /** The last check reached the online copy (the snapshot keeps it across the reads on this computer after an action). */
  // svelte-ignore state_referenced_locally
  let checkedOnline = $state(onlineCopy.peek(projectDir)?.checkedOnline ?? true);

  /** More drafts than this and a field finds one by name. */
  const FEW = 5;
  let find = $state("");
  const filtering = $derived(list.length > FEW);
  const shown = $derived(revisionsShown(list, filtering ? find : ""));

  /** Bring in, in this sheet: from the host (the Main-draft notice), or from a row's menu. Changing `bringIn` starts again from it. */
  type Bring = { side: OtherSide; switchFirst?: string };
  let picked = $state<{ from: OtherSide | null; bring: Bring | null } | null>(null);
  const bring = $derived(picked && picked.from === bringIn ? picked.bring : bringIn ? { side: bringIn } : null);
  const bringKey = (b: Bring): string => `${b.side.draft ?? ""} ${b.side.online ? 1 : 0} ${b.switchFirst ?? ""}`;
  function startBringIn(b: Bring | null): void {
    if (b && compact) return onExpand?.(b.side);
    picked = { from: bringIn, bring: b };
  }

  /** What is running, said in the row it is about (or the New draft button). */
  let working = $state<{ what: string; row?: string } | null>(null);
  let error = $state<string | null>(null);
  const message = (e: unknown): string => friendlyHostError(unwrapRouteError(e instanceof Error ? e.message : String(e)));

  /** The one question open in the list: a new draft's name, a rename, a delete, or a repair copy's restore or discard. */
  type Asking =
    | { kind: "new" }
    | { kind: "rename"; revision: Revision }
    | { kind: "delete"; revision: Revision; lost: { here: number; everywhere: number } | null }
    | { kind: "restore-copy"; copy: RepairCopy }
    | { kind: "discard-copy"; copy: RepairCopy };
  let asking = $state<Asking | null>(null);
  let typed = $state("");
  const typedKept = $derived(revisionNameFrom(typed));
  let root = $state<HTMLElement>();

  async function ask(next: Asking | null, text = ""): Promise<void> {
    asking = next;
    typed = text;
    error = null;
    await tick();
    root?.querySelector<HTMLElement>(".ask input, .ask button:not(:disabled)")?.focus();
  }

  /** Close the question; focus goes back to its row (or New draft). */
  async function cancel(): Promise<void> {
    const about = asking && "revision" in asking ? asking.revision.name : null;
    asking = null;
    error = null;
    await tick();
    (about ? root?.querySelector<HTMLElement>(`[data-draft="${CSS.escape(about)}"] .more`) : root?.querySelector<HTMLElement>(".new-draft"))?.focus();
  }


  /**
   * Run one action: `error` on failure; on success the question closes and the
   * drafts are read again (on this computer only: every action here updated its
   * own records). `filesChange`: it puts other files under the editor, so what is
   * still in the editor is saved first, and the page is told after. Resolving
   * `false` stops there and leaves the question open.
   */
  async function run(what: string, row: string | undefined, action: () => Promise<unknown>, filesChange = false): Promise<void> {
    if (working) return;
    working = { what, row };
    error = null;
    const dir = projectDir;
    try {
      if (filesChange && !(await beforeChange())) return;
      if ((await action()) === false) return;
      asking = null;
      await onlineCopy.refresh(dir, { network: false });
      // Another draft may be open now: Version history reads its own versions.
      onlineCopy.dropVersionsPage(dir);
      if (filesChange) onChanged(dir);
    } catch (e) {
      error = message(e);
    } finally {
      working = null;
    }
  }

  function change(name: string): void {
    if (working || stopped || name === current) return;
    void run("Switching…", name, () => api.vcs.switchBranch(projectDir, name), true);
  }
  const create = (name: string) => run("Creating…", undefined, () => api.vcs.createRevision(projectDir, name), true);
  const rename = (from: string) => {
    const to = typed;
    return run("Renaming…", from, () => api.vcs.renameRevision(projectDir, from, to));
  };
  const restoreCopy = (id: string) => run("Restoring…", undefined, () => api.vcs.restoreRepairCopy(projectDir, id), true);
  const discardCopy = (c: RepairCopy) => run("Discarding…", undefined, () => api.vcs.discardRepairCopy(projectDir, c.id, !c.saved));

  /** Ask once, and say in that one question what would be lost for good: counted before the buttons work. */
  async function askDelete(revision: Revision): Promise<void> {
    await ask({ kind: "delete", revision, lost: null });
    try {
      const lost = await api.vcs.versionsLost(projectDir, revision.name);
      if (asking?.kind === "delete" && asking.revision === revision) asking = { ...asking, lost };
    } catch (e) {
      error = message(e);
    }
  }

  /** Delete, knowing what it loses. A version made since the question was asked stops it, and the question is asked again. */
  const remove = (p: Extract<Asking, { kind: "delete" }>, everywhere: boolean) =>
    run("Deleting…", p.revision.name, async () => {
      try {
        const known = everywhere ? p.lost!.everywhere : p.lost!.here;
        const result = await api.vcs.deleteRevision(projectDir, p.revision.name, { everywhere, discard: known > 0 });
        if (result.deleted) return true;
        void askDelete(p.revision);
        return false;
      } catch (e) {
        // An online-only draft is refused when it changed online after the list was read: show it as it is now.
        if (p.revision.where === "online-only") void onlineCopy.refresh(projectDir);
        throw e;
      }
    });

  /** Where a draft is kept, said only when it matters: it is not on this computer, or not online yet. */
  function where(r: Revision): string {
    if (r.where === "online-only") return "Not on this computer yet";
    if (hasOnlineCopy && (r.where === "this-computer" || r.notBackedUp)) return "Not online yet";
    return "";
  }
  const copyWhen = (c: RepairCopy): string => new Date(c.savedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

  // ── The row menu ─────────────────────────────────────────────────────────
  let menu = $state<{ revision: Revision; button: HTMLButtonElement } | null>(null);

  function toggleMenu(revision: Revision, button: HTMLButtonElement): void {
    menu = menu?.revision.name === revision.name ? null : { revision, button };
  }

  function closeMenu(refocus = true): void {
    const button = menu?.button;
    menu = null;
    if (refocus) button?.focus();
  }

  /** A draft's menu: bring it in (or this one into the Main draft), its versions, rename, delete. */
  function menuItems(r: Revision): MenuItem[] {
    const items: MenuItem[] = [];
    if (!r.current) items.push({ label: `Bring into ${currentLabel}…`, run: () => startBringIn({ side: { draft: r.name } }), disabled: stopped });
    else if (r.name !== "main" && !compact && list.some((x) => x.name === "main")) items.push({ label: "Bring into Main draft…", run: () => startBringIn({ side: {}, switchFirst: "main" }), disabled: stopped });
    items.push({ label: "Version history", run: () => onBrowseVersions(r.current ? undefined : r.name) });
    items.push({ label: "Rename…", run: () => void ask({ kind: "rename", revision: r }, draftName(r.name)) });
    if (!r.current) items.push({ label: "Delete…", run: () => void askDelete(r), danger: true });
    return items;
  }

  onMount(() => {
    const stop = onlineCopy.subscribe(projectDir, (snapshot) => (checkedOnline = snapshot.checkedOnline));
    // Escape in a question closes the question, not the sheet; so it does when a failed answer left focus nowhere.
    const escape = (e: KeyboardEvent) => {
      const inAsk = root?.querySelector(".ask")?.contains(document.activeElement) || document.activeElement === document.body;
      if (e.key !== "Escape" || !asking || !inAsk) return;
      e.preventDefault();
      e.stopPropagation();
      void cancel();
    };
    window.addEventListener("keydown", escape, true);
    return () => {
      stop();
      window.removeEventListener("keydown", escape, true);
    };
  });
</script>

{#snippet deleteButtons(p: Extract<Asking, { kind: "delete" }>)}
  <button type="button" class="app-btn app-btn-ghost" onclick={() => void cancel()}>Cancel</button>
  {#if p.revision.where === "online"}
    <button type="button" class="app-btn danger-soft" onclick={() => void remove(p, false)} disabled={!!working || !p.lost}>Delete on this computer only</button>
    <button type="button" class="app-btn danger" onclick={() => void remove(p, true)} disabled={!!working || !p.lost}>Delete everywhere</button>
  {:else}
    <button type="button" class="app-btn danger" onclick={() => void remove(p, p.revision.where === "online-only")} disabled={!!working || !p.lost}>{working ? "Deleting…" : "Delete"}</button>
  {/if}
{/snippet}

{#snippet body()}
  <div class="drafts-sheet" bind:this={root}>
    {#if stopped}
      <p class="muted">Switching drafts didn't finish, so drafts can't change until that is put right.</p>
    {/if}
    {#if drafts?.repairCopies?.length}
      <section class="copies" aria-labelledby="repair-copies">
        <h3 id="repair-copies">Copies kept after a repair</h3>
        <ul>
          {#each drafts.repairCopies as c (c.id)}
            {@const open = asking && (asking.kind === "restore-copy" || asking.kind === "discard-copy") && asking.copy.id === c.id ? asking : null}
            <li>
              <div class="copy">
                <span class="name">Copy from {whenShort(c.savedAt, Date.now())}{#if c.revision}, from {label(c.revision)}{/if}</span>
                <span class="meta" class:warn={!c.saved}>{c.saved ? "Also saved in a version" : "Not saved anywhere else"}</span>
                <span class="grow"></span>
                <button type="button" class="app-btn app-btn-ghost" onclick={() => void ask({ kind: "restore-copy", copy: c })} disabled={!!working}>Restore files…</button>
                <button type="button" class="app-btn app-btn-ghost" onclick={() => void ask({ kind: "discard-copy", copy: c })} disabled={!!working}>Discard…</button>
              </div>
              {#if open}
                <div class="ask" role="group" aria-label={open.kind === "restore-copy" ? "Restore files" : "Discard this copy"}>
                  {#if open.kind === "restore-copy"}
                    <p>The files you changed before the interruption are put back from the copy from {copyWhen(c)}, and saved as a version. Anything you have changed since is saved as a version first.</p>
                  {:else if c.saved}
                    <p>The copy from {copyWhen(c)} is deleted for good. The files in it are already saved in a version.</p>
                  {:else}
                    <p class="warn">The files you changed in the copy from {copyWhen(c)} are not saved anywhere else. Discarding it loses them for good.</p>
                  {/if}
                  {#if error}<p class="error" role="alert">{error}</p>{/if}
                  <div class="ask-actions">
                    <button type="button" class="app-btn app-btn-ghost" onclick={() => void cancel()}>{open.kind === "discard-copy" ? "Keep it" : "Cancel"}</button>
                    {#if open.kind === "restore-copy"}
                      <button type="button" class="app-btn app-btn-primary" onclick={() => void restoreCopy(c.id)} disabled={!!working}>{working ? "Restoring…" : "Restore files"}</button>
                    {:else}
                      <button type="button" class="app-btn danger" onclick={() => void discardCopy(c)} disabled={!!working}>{working ? "Discarding…" : c.saved ? "Discard" : "Discard and lose the files"}</button>
                    {/if}
                  </div>
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}
    {#if drafts?.repairNotice}<p class="muted" role="status">{drafts.repairNotice}</p>{/if}

    {#if filtering}
      <input class="find" type="search" bind:value={find} aria-label="Find a draft" placeholder="Find a draft" autocomplete="off" spellcheck="false" />
    {/if}

    {#if !drafts}
      <p class="muted">Reading drafts…</p>
    {:else}
      <ul class="drafts" aria-label="Drafts">
        {#each shown as d (d.name)}
          {@const here = d.name === current}
          {@const place = where(d)}
          {@const renaming = asking?.kind === "rename" && asking.revision.name === d.name}
          {@const deleting = asking?.kind === "delete" && asking.revision.name === d.name ? asking : null}
          <li data-draft={d.name} class:menu-open={menu?.revision.name === d.name}>
            {#if renaming}
              <form class="ask rename" aria-label="Rename {label(d.name)}"
                onsubmit={(e) => { e.preventDefault(); void rename(d.name); }}>
                <input bind:value={typed} aria-label="New name for {label(d.name)}" spellcheck="false" autocomplete="off" disabled={!!working} />
                {#if d.where === "online"}
                  <p class="muted">This also renames it in the online copy. Anyone else working on it keeps the old name until they switch to the new one.</p>
                {:else if d.where === "online-only"}
                  <p class="muted">It is renamed in the online copy.</p>
                {/if}
                {#if error}<p class="error" role="alert">{error}</p>{/if}
                <div class="ask-actions">
                  <button type="button" class="app-btn app-btn-ghost" onclick={() => void cancel()}>Cancel</button>
                  <button type="submit" class="app-btn app-btn-primary"
                    disabled={!!working || !typedKept || typedKept === d.name || typedKept === revisionNameFrom(draftName(d.name))}>{working ? "Renaming…" : "Rename"}</button>
                </div>
              </form>
            {:else}
              <div class="row">
                <button type="button" class="draft" aria-current={here ? "true" : undefined}
                  aria-label={here ? `${label(d.name)}, open` : `Switch to ${label(d.name)}`}
                  disabled={!!working || (!here && stopped)} onclick={() => change(d.name)}>
                  <span class="mark">{#if here}<Icon name="check" size={14} />{/if}</span>
                  <span class="name">{label(d.name)}</span>
                  {#if working?.row === d.name}<span class="meta">{working.what}</span>
                  {:else if place}<span class="meta">{place}</span>{/if}
                  {#if !here && !working}<span class="cue">Switch</span>{/if}
                </button>
                <button type="button" class="more" aria-label="More for {label(d.name)}" aria-haspopup="menu"
                  aria-expanded={menu?.revision.name === d.name} disabled={!!working}
                  onclick={(e) => void toggleMenu(d, e.currentTarget)}><Icon name="more-horizontal" size={16} /></button>
              </div>
              {#if deleting}
                {@const at = d.where}
                {@const lost = deleting.lost && (at === "this-computer" ? deleting.lost.here : deleting.lost.everywhere)}
                <div class="ask" role="group" aria-label="Delete {label(d.name)}" aria-live="polite">
                  <p>
                    {at === "online" ? "It is on this computer and in the online copy." : at === "online-only" ? "It is only in the online copy." : "It is only on this computer."}
                    {#if !deleting.lost}{#if !error}Checking what only this draft has…{/if}
                    {:else if !lost}Every version in it is also in another draft, so none is lost.{/if}
                  </p>
                  {#if deleting.lost && lost}
                    <p class="warn">
                      {lost === 1 ? "1 version isn't" : `${lost} versions aren't`} in any other draft. Deleting it {at === "online" ? "everywhere " : ""}loses {lost === 1 ? "that version" : "them"} for good{at === "online" && deleting.lost.here ? `, and ${deleting.lost.here === lost ? (lost === 1 ? "it isn't" : "they aren't") : deleting.lost.here === 1 ? "1 of them isn't" : `${deleting.lost.here} of them aren't`} online yet` : ""}.
                    </p>
                  {/if}
                  {#if error}<p class="error" role="alert">{error}</p>{/if}
                  <div class="ask-actions">{@render deleteButtons(deleting)}</div>
                </div>
              {/if}
            {/if}
          </li>
        {:else}<li class="empty">No drafts match.</li>{/each}
      </ul>
      {#if hasOnlineCopy && !checking && !checkedOnline}
        <p class="muted">Couldn't check the online copy, so drafts made elsewhere may be missing.</p>
      {/if}

      {#if asking?.kind === "new"}
        <form class="ask" aria-label="New draft" onsubmit={(e) => { e.preventDefault(); if (typedKept) void create(typed); }}>
          <input bind:value={typed} aria-label="New draft's name" placeholder="Second edition" autocomplete="off" spellcheck="false" disabled={!!working} />
          <p class="muted">It starts as a copy of {currentLabel}, and you switch to it.</p>
          {#if error}<p class="error" role="alert">{error}</p>{/if}
          <div class="ask-actions">
            <button type="button" class="app-btn app-btn-ghost" onclick={() => void cancel()}>Cancel</button>
            <button type="submit" class="app-btn app-btn-primary" disabled={!!working || stopped || !typedKept}>{working ? "Creating…" : "Create draft"}</button>
          </div>
        </form>
      {:else}
        <button type="button" class="new-draft" disabled={!!working || stopped} onclick={() => void ask({ kind: "new" })}><Icon name="plus" size={14} />New draft</button>
      {/if}
    {/if}
    {#if error && !asking}<p class="error" role="alert">{error}</p>{/if}
  </div>
{/snippet}

{#if bring && current}
  {#key bringKey(bring)}
    <DraftReview {projectDir} side={bring.side} switchFirst={bring.switchFirst ?? null} {current} {label}
      {fileName} {readNames} {beforeChange} {onChanged} onBack={() => startBringIn(null)} {onClose} />
  {/key}
{:else if compact}
  {@render body()}
{:else}
  <SyncSheet title="Drafts" {onClose}>
    {@render body()}
  </SyncSheet>
{/if}

{#if menu}
  <SheetMenu anchor={menu.button} label={label(menu.revision.name)} items={menuItems(menu.revision)} onClose={closeMenu} />
{/if}

<style>
  .drafts-sheet { display: flex; flex-direction: column; gap: 8px; }
  p, h3, ul { margin: 0; }
  ul { list-style: none; padding: 0; }
  .muted { font-size: 13px; line-height: 1.45; color: var(--app-text-muted); }
  .error { font-size: 13px; color: var(--app-error-text); }
  .warn { color: var(--app-warning-text); }
  input { width: 100%; min-width: 0; box-sizing: border-box; padding: 7px 10px; font: inherit; font-size: 14px; }
  button:focus-visible, input:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: 1px; }

  /* The drafts: one row each, the open one marked with a check, "…" at the end. */
  .drafts li { border-radius: 6px; }
  .row { display: flex; align-items: center; border-radius: 6px; }
  .row:hover, li.menu-open .row { background: var(--app-surface-hover); }
  /* Keyboard focus rings the whole row, "…" included; a click shows none. */
  .row:has(.draft:focus-visible) { outline: 2px solid var(--app-focus-ring); outline-offset: -2px; }
  .draft:focus-visible { outline: none; }
  .draft {
    flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; min-height: 36px; padding: 6px 4px 6px 8px;
    border: 0; border-radius: 6px; background: transparent; color: var(--app-text); font: inherit; font-size: 14px; text-align: left; cursor: pointer;
  }
  .draft[aria-current="true"] { cursor: default; }
  .draft:disabled:not([aria-current="true"]) { color: var(--app-text-muted); cursor: default; }
  .more:focus-visible, .new-draft:focus-visible { outline-offset: -2px; }
  .mark { display: inline-flex; width: 14px; flex-shrink: 0; color: var(--app-accent); }
  .name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .meta { flex-shrink: 0; font-size: 12px; color: var(--app-text-muted); white-space: nowrap; }
  .meta.warn { color: var(--app-warning-text); }
  /* The row's cue before hover: what a click does. */
  .cue { flex-shrink: 0; font-size: 12px; color: var(--app-text-muted); }
  .row:hover .cue, .draft:focus-visible .cue { color: var(--app-text); }
  .empty { padding: 8px; color: var(--app-text-muted); }
  .more {
    flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; margin-right: 3px;
    padding: 0; border: 0; border-radius: 4px; background: transparent; color: var(--app-text-muted); cursor: pointer;
  }
  .more:hover:not(:disabled), .more[aria-expanded="true"] { background: var(--app-surface-sunken); color: var(--app-text); }

  .new-draft {
    align-self: flex-start; display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 6px 8px;
    border: 0; border-radius: 6px; background: transparent; color: var(--app-text-secondary); font: inherit; font-size: 13px; cursor: pointer;
  }
  .new-draft:hover:not(:disabled) { background: var(--app-surface-hover); color: var(--app-text); }
  .new-draft:disabled { opacity: 0.45; cursor: default; }

  /* A question in place: a new draft's name, a rename, a delete. */
  /* Under its row, lined up with the draft's name; no box around it. */
  .ask { display: flex; flex-direction: column; gap: 8px; padding: 4px 8px 14px 30px; font-size: 13px; line-height: 1.45; color: var(--app-text-secondary); }
  .ask.rename { padding-top: 6px; }
  .ask-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
  .ask-actions .app-btn { display: inline-flex; align-items: center; min-height: 32px; }
  .danger { background: var(--app-error-strong); border-color: var(--app-error-strong); color: var(--app-text-on-accent); }
  .danger-soft { background: transparent; border-color: var(--app-error-strong); color: var(--app-error-text); }
  .danger:focus-visible, .danger-soft:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: 2px; }

  .copies { display: flex; flex-direction: column; gap: 6px; margin-bottom: 8px; }
  .copies h3 { font-size: 13px; font-weight: 600; color: var(--app-text-secondary); }
  .copy { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-height: 40px; }
  .copy .name { flex: 0 1 auto; font-size: 14px; color: var(--app-text); }
  .grow { flex: 1; }
  .copy .app-btn { display: inline-flex; align-items: center; min-height: 32px; }

</style>
