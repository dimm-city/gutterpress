<script module lang="ts">
  /** The last count of each book's drafts, by its folder. */
  const counted = new Map<string, Record<string, number | null>>();
  /** How many drafts already in the Main draft are listed before "Show all". */
  const FEW_DRAFTS = 5;
</script>

<script lang="ts">
  /**
   * DraftsTab — every draft of the book in one list: the Main draft, the drafts
   * with files it lacks, then the ones already in it. Each row says when it was
   * last saved and where it is kept, and carries Copy to the Main draft, Open,
   * Rename and Delete; what those ask and do is DraftDialogs's. A switch that
   * didn't finish, and files a repair kept, come before the list.
   */
  import { onMount } from "svelte";
  import { api, type Revision } from "#lib/api.ts";
  import FirstLine from "#lib/components/FirstLine.svelte";
  import Icon from "#lib/components/Icon.svelte";
  import type { DraftActions } from "#lib/components/DraftDialogs.svelte";
  import { draftLabels, draftName } from "#lib/revision-name.ts";
  import Spinner from "#lib/components/Spinner.svelte";
  import { count, draftGroups, draftKept, firstLine, lastSaved, MAIN } from "#lib/routes/changes-screen.ts";
  import * as onlineCopy from "#lib/routes/online-copy-cache.ts";
  import { whenShort } from "#lib/routes/version-timeline.ts";
  import type { StatusActionId, StatusLine } from "#lib/save-status.ts";

  let { projectDir, known, line, busy, drafts, onAction }: {
    projectDir: string;
    /** The book's drafts, as last read. */
    known: onlineCopy.OnlineCopySnapshot | null;
    line: StatusLine;
    busy: boolean;
    drafts: DraftActions;
    onAction: (id: StatusActionId) => void;
  } = $props();

  const list = $derived(known?.revisions ?? null);
  const unfinished = $derived(list?.unfinishedSwitch);
  const copies = $derived(list?.repairCopies ?? []);
  const labels = $derived(draftLabels((list?.revisions ?? []).map((r) => r.name)));
  const first = $derived(firstLine("drafts", line));

  const hasOnlineCopy = $derived(!!known?.diag?.remoteUrl);

  /**
   * How many files each draft has that the Main draft lacks (null: it couldn't be compared), counted one
   * draft at a time; a draft is listed once it is counted. The first time, the list waits for every count,
   * so no row changes place after it is painted. After that each count shows as it arrives, and a draft
   * not counted before (a new one, a renamed one) goes first.
   */
  // svelte-ignore state_referenced_locally
  let counts = $state.raw<Record<string, number | null> | null>(counted.get(projectDir) ?? null);
  let counting = 0;
  /** The drafts last counted, or being counted, with where each is kept and when it was last saved: the same again is not counted again. */
  let countedFor = "";
  async function countFiles(snapshot: onlineCopy.OnlineCopySnapshot | null | undefined): Promise<void> {
    const drafts = snapshot?.revisions?.revisions;
    if (!drafts) return;
    const asked = JSON.stringify(drafts.map((r) => [r.name, r.where, r.savedAt]));
    if (asked === countedFor) return;
    countedFor = asked;
    const names = drafts.map((r) => r.name).filter((name) => name !== MAIN);
    const run = ++counting;
    const before = counts ?? {};
    const next: Record<string, number | null> = {};
    for (const name of names.sort((a, b) => Number(a in before) - Number(b in before))) {
      const beside = await api.vcs.compareDraft(projectDir, name).catch(() => null);
      if (run !== counting) return;
      next[name] = beside?.notInMain.length ?? null;
      if (counts) counts = { ...counts, [name]: next[name] };
    }
    counted.set(projectDir, (counts = next));
  }
  onMount(() => {
    void countFiles(known);
    const stop = onlineCopy.subscribe(projectDir, (next) => void countFiles(next));
    return () => {
      stop();
      counting++;
    };
  });
  const groups = $derived(list && counts ? draftGroups(list.revisions, counts) : null);
  /** The drafts already in the Main draft are all listed. */
  let all = $state(false);

  /** The draft being opened, and whether that has taken long. */
  let opening = $state<{ name: string; long: boolean } | null>(null);
  async function open(name: string): Promise<void> {
    opening = { name, long: false };
    const slow = setTimeout(() => {
      if (opening) opening.long = true;
    }, 5000);
    await drafts.open(name);
    clearTimeout(slow);
    opening = null;
  }
  const waiting = $derived(busy || !!unfinished || !!opening);

  /** Said when "Put the book back" ran and the switch is still unfinished. */
  let retryFailed = $state(false);
  let retrying = $state(false);
  async function tryAgain(): Promise<void> {
    retrying = true;
    // The host puts a half-done switch right when it reads the list: read it again, on this computer only.
    const next = await onlineCopy.refresh(projectDir, { network: false });
    retryFailed = !!next.revisions?.unfinishedSwitch;
    retrying = false;
  }
</script>

<!-- One group of the list, its first `shown` rows. -->
{#snippet group(title: string, rows: Revision[], shown: number)}
  {#if rows.length}
    <h2 class="group">{title} <span>{rows.length}</span></h2>
    <ul aria-label={title}>
      {#each rows.slice(0, shown) as r (r.name)}{@render draftRow(r)}{/each}
    </ul>
    {#if rows.length > shown}<button class="more" onclick={() => (all = true)}>Show all {rows.length} drafts</button>{/if}
  {/if}
{/snippet}

{#snippet draftRow(r: Revision)}
  {@const name = labels.get(r.name) ?? draftName(r.name)}
  {@const files = counts?.[r.name]}
  <li class="row" aria-current={r.current ? "true" : undefined} aria-busy={opening?.name === r.name}>
    <span class="name">
      {name}{#if r.current} <span class="here"><Icon name="check" size={13} /> You are here</span>{/if}
      {#if r.name === MAIN}<small>The book everyone shares</small>
      {:else if files !== 0}<small>{files == null ? "Couldn't compare it with the Main draft" : count(files, "file")}</small>{/if}
    </span>
    <span class="fact">{lastSaved(r, Date.now())}</span>
    {#if hasOnlineCopy}<span class="fact" class:only={r.where === "this-computer"}>{#if r.where === "this-computer"}<Icon name="cloud-off" size={14} /> {/if}{draftKept(r)}</span>{/if}
    <span class="acts">
      {#if opening?.name === r.name}
        <span class="opening" role="status"><Spinner size={14} /> {r.where === "online-only" ? "Getting and opening…" : "Opening…"}</span>
      {:else}
        {#if files}
          <button class="cs-btn" aria-label="Copy {name} to the Main draft" onclick={() => drafts.copyToMain(r.name)} disabled={waiting}>Copy to the Main draft</button>
        {/if}
        {#if !r.current}
          <button class="cs-btn" aria-label="Open {name}" onclick={() => void open(r.name)} disabled={waiting}>Open</button>
        {/if}
        {#if r.name !== MAIN}
          <button class="cs-icon" title="Rename" aria-label="Rename {name}" onclick={() => drafts.rename(r)} disabled={waiting}><Icon name="pencil" size={15} /></button>
          <button class="cs-icon" title={r.current ? "Open another draft first" : "Delete"} aria-label="Delete {name}" onclick={() => drafts.remove(r)} disabled={waiting || r.current}><Icon name="trash" size={15} /></button>
        {/if}
      {/if}
    </span>
    {#if opening?.name === r.name && opening.long}<small class="long">Still opening. The book's files are being replaced with this draft's.</small>{/if}
  </li>
{/snippet}

<div class="drafts">
  {#if first}
    <FirstLine line={first} {busy} {onAction} />
  {:else if list}
    {#if unfinished || copies.length || list.repairNotice}
      <!-- Something to put right after a switch or a repair. -->
      <section class="banner" aria-label="Drafts to put right">
        {#if unfinished}
          <div role="alert">
            <h2><Icon name="triangle-alert" size={15} /> Switching drafts didn't finish</h2>
            <p>{unfinished.message}</p>
            <p>
              "Put the book back" returns it to how it was before the switch. "Keep the files as they are" leaves what is on screen now{unfinished.copy ? " (a copy is kept below)" : ""}; check them before you build or save.
            </p>
            <div class="actions">
              <button class="cs-btn app-btn-primary" onclick={() => void tryAgain()} disabled={retrying || busy}>Put the book back</button>
              <button class="cs-btn" onclick={() => drafts.keepFiles()} disabled={retrying || busy}>Keep the files as they are</button>
            </div>
            {#if retryFailed}<p class="error" role="alert">Still couldn't put the book back. Your files are unchanged.</p>{/if}
          </div>
        {/if}
        {#if copies.length}
          <div>
            <h2><Icon name="info" size={15} /> Saved copies after a repair</h2>
            <p>
              Gutterpress couldn't finish a repair or a switch, so it kept a copy of your files here first. Nothing is lost. You can bring a copy back, or discard it when you don't need it. Copies you no longer need clear themselves once their files are in a saved version.
            </p>
            <ul aria-label="Saved copies after a repair">
              {#each copies as c (c.id)}
                <li>
                  <span class="name">Copy from {whenShort(c.savedAt, Date.now())}{#if c.revision}, from "{labels.get(c.revision) ?? draftName(c.revision)}"{/if}<small>{c.saved ? "Your changes are saved in a version" : "Not saved anywhere else"}</small></span>
                  <button class="cs-btn" onclick={() => drafts.restoreCopy(c)} disabled={busy}>Restore files from this copy</button>
                  <button class="cs-btn" onclick={() => drafts.discardCopy(c)} disabled={busy}>Discard</button>
                </li>
              {/each}
            </ul>
          </div>
        {/if}
        {#if list.repairNotice}<p role="status">{list.repairNotice}</p>{/if}
      </section>
    {/if}

    <div class="top">
      <p>Copies of your book to try changes in.</p>
      <button class="cs-btn" onclick={() => drafts.create()} disabled={waiting}><Icon name="plus" size={14} /> New draft</button>
    </div>
    {#if groups}
      <div class="box" class:kept={hasOnlineCopy}>
        <div class="row heads" aria-hidden="true"><span>Draft</span><span>Last saved</span>{#if hasOnlineCopy}<span>Kept</span>{/if}</div>
        <ul aria-label="Drafts">
          {#if groups.main}{@render draftRow(groups.main)}{/if}
        </ul>
        {@render group("Not in the Main draft yet", groups.notInMain, groups.notInMain.length)}
        {@render group("Already in the Main draft", groups.inMain, all ? groups.inMain.length : FEW_DRAFTS)}
      </div>
    {/if}
  {/if}
  {#if !first && !groups}
    {#if known && !list}
      <p class="cs-note error" role="alert">Couldn't read this book's drafts. <button class="cs-btn" onclick={() => void onlineCopy.refresh(projectDir, { network: false })}>Try again</button></p>
    {:else}
      <p class="cs-note" role="status"><Spinner size={13} /> Listing the drafts…</p>
    {/if}
  {/if}
</div>

<style>
  /* The whole tab scrolls; the list is a 960px column in its middle. */
  .drafts { flex: 1; overflow: auto; scrollbar-gutter: stable; box-sizing: border-box; padding: 20px max(16px, calc((100% - 960px) / 2)); font-size: 14px; color: var(--app-text-secondary); }
  ul { list-style: none; margin: 0; padding: 0; }
  .top { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
  .top p { margin: 0; }
  .box { border: 1px solid var(--app-border); border-radius: 6px; background: var(--app-surface); overflow: hidden; }
  .row { display: grid; grid-template-columns: minmax(160px, 1fr) 180px 292px; column-gap: 12px; align-items: center; min-height: 48px; padding: 6px 12px; box-sizing: border-box; border-bottom: 1px solid var(--app-border-subtle); }
  .kept .row { grid-template-columns: minmax(160px, 1fr) 180px 190px 292px; }
  .box > :last-child > .row:last-child, .box > .more:last-child { border-bottom: 0; }
  .row[aria-current="true"], .row[aria-busy="true"] { background: var(--app-accent-subtle); }
  .heads { min-height: 32px; font-size: 12px; font-weight: 600; color: var(--app-text-muted); }
  .group { display: flex; align-items: center; gap: 8px; min-height: 32px; margin: 0; padding: 0 12px; border-bottom: 1px solid var(--app-border-subtle); background: var(--app-surface-sunken); font-size: 12px; font-weight: 600; color: var(--app-text-muted); }
  .group span { font-weight: 400; }
  .name { min-width: 0; font-weight: 500; color: var(--app-text); overflow-wrap: anywhere; }
  .here { margin-left: 6px; font-size: 12px; font-weight: 400; color: var(--app-link); white-space: nowrap; }
  .here :global(svg) { vertical-align: -2px; }
  small { display: block; margin-top: 2px; font-size: 12px; font-weight: 400; color: var(--app-text-muted); }
  .fact { display: inline-flex; align-items: center; gap: 5px; min-width: 0; }
  .only { color: var(--app-text); }
  .acts { display: flex; align-items: center; justify-content: flex-end; gap: 8px; min-height: 28px; }
  .opening { display: inline-flex; align-items: center; gap: 6px; color: var(--app-text); }
  .long { grid-column: 1 / -1; text-align: right; }
  .more { display: block; width: 100%; min-height: 40px; padding: 0 12px; border: 0; border-bottom: 1px solid var(--app-border-subtle); background: none; font: inherit; color: var(--app-link); text-align: left; cursor: pointer; }
  .more:hover { background: var(--app-surface-hover); }
  .cs-note { display: flex; align-items: center; gap: 6px; }

  .banner { margin-bottom: 16px; border: 1px solid var(--app-border); border-radius: 6px; background: var(--app-surface); }
  .banner > * { padding: 14px; }
  .banner > * + * { border-top: 1px solid var(--app-border-subtle); }
  .banner h2 { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 13px; font-weight: 600; color: var(--app-text); }
  .banner h2 :global(svg) { color: var(--app-warning-text); }
  .banner p { margin: 6px 0 0; line-height: 1.5; }
  .banner li { display: flex; align-items: center; gap: 8px; padding: 12px 4px; border-bottom: 1px solid var(--app-border); }
  .banner li:last-child { border-bottom: 0; }
  .banner .name { flex: 1; font-weight: 400; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .error { color: var(--app-error-text); }

  /* No room for columns: the name, then its facts on one line, then its buttons. */
  @media (max-width: 820px) {
    .heads { display: none; }
    .row, .kept .row { grid-template-columns: 1fr; row-gap: 4px; padding: 10px 12px; }
    .fact { font-size: 12px; }
    .acts { justify-content: flex-start; flex-wrap: wrap; }
    .long { text-align: left; }
  }
</style>
