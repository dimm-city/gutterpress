<script lang="ts">
  /**
   * DraftsTab — every draft of the book in one column: what it has that the Main
   * draft lacks, and Copy to the Main draft, Open, Rename and Delete. What each
   * one asks and does is DraftDialogs's. A switch that didn't finish, and files a
   * repair kept, come before the list.
   */
  import { onMount } from "svelte";
  import { api } from "#lib/api.ts";
  import FirstLine from "#lib/components/FirstLine.svelte";
  import Icon from "#lib/components/Icon.svelte";
  import type { DraftActions } from "#lib/components/DraftDialogs.svelte";
  import { draftLabels } from "#lib/revision-name.ts";
  import { draftLine, draftsInOrder, firstLine, MAIN } from "#lib/routes/changes-screen.ts";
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
  const waiting = $derived(busy || !!unfinished);

  /** How many files each draft has that the Main draft lacks: counted one draft at a time, behind the list. */
  let counts = $state<Record<string, number | undefined>>({});
  let counting = 0;
  async function count(snapshot: onlineCopy.OnlineCopySnapshot | null | undefined): Promise<void> {
    const run = ++counting;
    for (const { name } of snapshot?.revisions?.revisions ?? []) {
      if (name === MAIN) continue;
      const beside = await api.vcs.compareDraft(projectDir, name).catch(() => null);
      if (run !== counting) return;
      counts[name] = beside?.notInMain.length;
    }
  }
  onMount(() => {
    void count(known);
    const stop = onlineCopy.subscribe(projectDir, (next) => void count(next));
    return () => {
      stop();
      counting++;
    };
  });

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
                  <span class="name">Copy from {whenShort(c.savedAt, Date.now())}{#if c.revision}, from "{labels.get(c.revision) ?? c.revision}"{/if}<small>{c.saved ? "Your changes are saved in a version" : "Not saved anywhere else"}</small></span>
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

    <ul aria-label="Drafts">
      {#each draftsInOrder(list.revisions) as r (r.name)}
        {@const name = labels.get(r.name) ?? r.name}
        <li>
          <span class="name">
            <b>{name}</b>{#if r.current} <span class="here"><Icon name="check" size={13} /> You are here</span>{/if}
            <small>{draftLine(r, !!known?.diag?.remoteUrl, counts[r.name])}</small>
          </span>
          {#if counts[r.name]}
            <button class="cs-btn" aria-label="Copy {name} to the Main draft" onclick={() => drafts.copyToMain(r.name)} disabled={waiting}>Copy to the Main draft</button>
          {/if}
          {#if !r.current}
            <button class="cs-btn" aria-label="Open {name}" onclick={() => drafts.open(r.name)} disabled={waiting}>Open</button>
          {/if}
          {#if r.name !== MAIN}
            <button class="cs-icon" title="Rename" aria-label="Rename {name}" onclick={() => drafts.rename(r)} disabled={waiting}><Icon name="pencil" size={15} /></button>
            <button class="cs-icon" title={r.current ? "Open another draft first" : "Delete"} aria-label="Delete {name}" onclick={() => drafts.remove(r)} disabled={waiting || r.current}><Icon name="trash" size={15} /></button>
          {/if}
        </li>
      {/each}
    </ul>
    <button class="cs-btn new" onclick={() => drafts.create()} disabled={waiting}><Icon name="plus" size={14} /> New draft</button>
  {:else}
    <p class="cs-note" role="status">Listing the drafts…</p>
  {/if}
</div>

<style>
  .drafts { flex: 1; overflow: auto; width: 100%; max-width: 760px; box-sizing: border-box; margin: 0 auto; padding: 20px 16px; font-size: 13px; color: var(--app-text-secondary); }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: flex; align-items: center; gap: 8px; padding: 12px 4px; border-bottom: 1px solid var(--app-border); }
  .name { flex: 1; min-width: 0; color: var(--app-text); overflow-wrap: anywhere; }
  .here { margin-left: 6px; font-size: 11.5px; color: var(--app-text-secondary); white-space: nowrap; }
  .here :global(svg) { vertical-align: -2px; }
  small { display: block; margin-top: 2px; font-size: 12px; color: var(--app-text-muted); }
  .new { margin-top: 16px; }

  .banner { margin-bottom: 16px; border: 1px solid var(--app-border); border-radius: 6px; background: var(--app-surface); }
  .banner > * { padding: 14px; }
  .banner > * + * { border-top: 1px solid var(--app-border-subtle); }
  .banner h2 { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 13px; font-weight: 600; color: var(--app-text); }
  .banner h2 :global(svg) { color: var(--app-warning-text); }
  .banner p { margin: 6px 0 0; line-height: 1.5; }
  .banner li:last-child { border-bottom: 0; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .error { color: var(--app-error-text); }

  /* A phone's width has no room for the buttons beside the name. */
  @media (max-width: 600px) {
    li { flex-wrap: wrap; }
    .name { flex-basis: 100%; }
  }
</style>
