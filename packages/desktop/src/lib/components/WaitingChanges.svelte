<script lang="ts">
  /**
   * WaitingChanges — the Online tab's "Changes waiting" card: what this
   * computer has that the online copy doesn't, and what the online copy has
   * that this computer doesn't, each side shown only when it holds something.
   *
   * This computer's side lists the files edited since the last version by
   * name (a click shows what changed in one, beside the last version) and
   * the versions not online yet. The online side lists the versions not here
   * yet. A version row, or a run of automatic versions by one author, shows
   * the files it changed and its time, and opens Version history on it. The
   * tab reads the data (one history page, shared) and the status card above
   * carries the actions, so this only presents.
   *
   * PWA-clean (§8): no reads of its own (the compare view reads one file's two texts).
   */
  import Icon from "#lib/components/Icon.svelte";
  import VersionCompareView from "#lib/components/VersionCompareView.svelte";
  import { agoFull } from "#lib/routes/backup-card.ts";
  import { fileName, whenRange, type WaitingRow } from "#lib/routes/version-timeline.ts";

  let {
    projectDir,
    up,
    upCount,
    upAtLeast = false,
    edited = [],
    lastVersionId = null,
    draftOnlyHere = false,
    down,
    downCount,
    reason,
    incomingAt = null,
    now,
    onOpen,
  }: {
    projectDir: string;
    /** Rows not online yet, newest first. */
    up: WaitingRow[];
    /** Versions not online yet (versions, not rows). */
    upCount: number;
    /** The first page of history ends before the first online version: there are more than `upCount`. */
    upAtLeast?: boolean;
    /** Files edited since the last version, repo-relative (they go online as a version). */
    edited?: string[];
    /** The last version, which an edited file is compared with. */
    lastVersionId?: string | null;
    /** The open draft has never been sent online, so all of it goes. */
    draftOnlyHere?: boolean;
    /** Rows online, not here yet; null = not known yet. */
    down: WaitingRow[] | null;
    downCount: number;
    /** Why the online side couldn't be read just now. */
    reason?: string;
    incomingAt?: number | null;
    now: number;
    /** Open Version history on a version. */
    onOpen?: (id: string) => void;
  } = $props();

  /** Rows per column; one more than this is shown rather than "1 more". */
  const ROWS = 4;
  const shown = (rows: WaitingRow[]) => (rows.length <= ROWS + 1 ? rows : rows.slice(0, ROWS));
  const versions = (n: number) => `${n} ${n === 1 ? "version" : "versions"}`;
  const hidden = (rows: WaitingRow[]) => shown(rows).length < rows.length ? rows.slice(ROWS).reduce((n, r) => n + r.count, 0) : 0;

  /** The edited file whose changes are open, if any. */
  let openFile = $state<string | null>(null);

  const hereSide = $derived(up.length > 0 || edited.length > 0 || draftOnlyHere);
  const onlineSide = $derived(!!down?.length || !!reason);
  const hasVersions = $derived(up.length > 0 || !!down?.length);
  const hint = $derived(
    edited.length && hasVersions ? "Click a file or a version to see what changed."
    : edited.length ? "Click a file to see what changed."
    : hasVersions ? "Click a version to see what changed."
    : "",
  );
  /** Files listed before "and N more"; one more than this is shown rather than "1 more". */
  const FILES = 8;
  const shownFiles = $derived(edited.length <= FILES + 1 ? edited : edited.slice(0, FILES));
</script>

{#snippet rows(list: WaitingRow[], label: string, showAuthor: boolean)}
  <ul class="wc-list" aria-label={label}>
    {#each shown(list) as r (r.id)}
      <li>
        <button class="wc-row" onclick={() => onOpen?.(r.id)} disabled={!onOpen}>
          <span class="wc-title">{#if r.named}<span class="wc-star"><Icon name="star" size={12} /></span>{/if}{r.title}</span>
          <span class="wc-when">{#if showAuthor && r.author}{r.author}{" · "}{/if}{whenRange(r.from, r.to, now)}</span>
          {#if r.files.length}<span class="wc-files">{r.files.join(", ")}{#if r.hint}{" · "}{r.hint}{/if}{#if r.more > 0}{" "}and {r.more} more{:else if r.partial}, …{/if}</span>{/if}
          <span class="wc-chev"><Icon name="chevron-right" size={14} /></span>
        </button>
      </li>
    {/each}
  </ul>
  {#if hidden(list) > 0}<p class="wc-note">and {versions(hidden(list))} more in Version history.</p>{/if}
{/snippet}

<section class="wc section-card" aria-labelledby="waiting-title">
  <header class="section-head">
    <div>
      <h3 id="waiting-title">Changes waiting</h3>
      {#if hint}<p class="section-sub">{hint}</p>{/if}
    </div>
  </header>

  <div class="wc-grid" class:one={!(hereSide && onlineSide)}>
    {#if hereSide}
      <div class="wc-side">
        <h4 class="wc-head"><span class="wc-arrow up"><Icon name="cloud-upload" size={15} /></span> On this computer, not online yet</h4>
        {#if draftOnlyHere}<p class="wc-note">This draft isn't online yet, so all of it goes online.</p>{/if}
        {#if edited.length}
          <p class="wc-sub">Edited since your last version</p>
          <ul class="wc-list" aria-label="Edited since your last version">
            {#each shownFiles as path (path)}
              <li>
                <button class="wc-row wc-file" class:open={openFile === path} aria-expanded={openFile === path} title={path}
                  onclick={() => (openFile = openFile === path ? null : path)} disabled={!lastVersionId}>
                  <span class="wc-title">{fileName(path)}</span>
                  <span class="wc-chev"><Icon name={openFile === path ? "chevron-down" : "chevron-right"} size={14} /></span>
                </button>
              </li>
            {/each}
          </ul>
          {#if shownFiles.length < edited.length}<p class="wc-note">and {edited.length - shownFiles.length} more files.</p>{/if}
        {/if}
        {#if up.length}
          {#if edited.length}<p class="wc-sub">Versions</p>{/if}
          {@render rows(up, "Versions not online yet", false)}
          {#if upAtLeast}<p class="wc-note">{versions(upCount)} or more in all.</p>{/if}
        {/if}
      </div>
    {/if}

    {#if onlineSide}
      <div class="wc-side">
        <h4 class="wc-head"><span class="wc-arrow down"><Icon name="cloud-download" size={15} /></span> Online, not on this computer yet{#if downCount}{" "}<span class="wc-count">{downCount}</span>{/if}</h4>
        {#if reason}
          <p class="wc-note">Couldn't check online just now{incomingAt ? `, so this is what was known ${agoFull(incomingAt, now)}` : ""}.</p>
        {/if}
        {#if down?.length}{@render rows(down, "Versions online, not on this computer yet", true)}{/if}
      </div>
    {/if}
  </div>

  {#if openFile && lastVersionId}
    <div class="wc-compare" aria-label="Changes to {fileName(openFile)} since your last version">
      {#key openFile}<VersionCompareView {projectDir} id={lastVersionId} path={openFile} sinceLastVersion />{/key}
    </div>
  {/if}
</section>

<style>
  .section-card.wc .section-head { border-bottom: 0; padding-bottom: 10px; }
  .wc-grid { display: grid; grid-template-columns: 1fr 1fr; border-top: 1px solid var(--app-border-subtle); }
  .wc-grid.one { grid-template-columns: 1fr; }
  .wc-side { min-width: 0; padding-bottom: 6px; }
  .wc-side + .wc-side { border-left: 1px solid var(--app-border-subtle); }
  .wc-head { display: flex; align-items: center; gap: 8px; margin: 0; padding: 10px 16px 8px; font-size: 13px; font-weight: 600; color: var(--app-text); }
  .wc-sub { margin: 0; padding: 6px 16px 4px; font-size: 12px; font-weight: 600; color: var(--app-text-secondary); }
  .wc-arrow { display: inline-flex; }
  .wc-arrow.up { color: var(--app-warning-text); }
  .wc-arrow.down { color: var(--app-info-text); }
  .wc-count {
    padding: 0 8px; border: 1px solid var(--app-border); border-radius: 999px;
    background: var(--app-surface-sunken); color: var(--app-text-secondary);
    font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums;
  }
  .wc-list { list-style: none; margin: 0; padding: 0; }
  .wc-list li { border-top: 1px solid var(--app-border-subtle); }
  .wc-row {
    display: grid; grid-template-columns: minmax(0, 1fr) auto 14px; align-items: baseline; gap: 2px 10px;
    width: 100%; padding: 8px 12px 8px 16px; border: 0; border-radius: 0; background: none; text-align: left;
  }
  .wc-row:hover:not(:disabled), .wc-file.open { background: var(--app-surface-hover); }
  .wc-title { display: inline-flex; align-items: center; gap: 5px; min-width: 0; font-size: 13px; font-weight: 600; color: var(--app-text); overflow-wrap: anywhere; }
  .wc-file .wc-title { font-weight: 500; }
  .wc-star { display: inline-flex; color: var(--app-warning-text); }
  .wc-star :global(svg) { fill: currentColor; }
  .wc-when { font-size: 12px; color: var(--app-text-muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .wc-files { grid-column: 1 / 3; font-size: 12px; color: var(--app-text-secondary); overflow-wrap: anywhere; }
  .wc-chev { grid-column: 3; grid-row: 1 / 3; align-self: center; display: inline-flex; color: var(--app-text-muted); }
  .wc-note { margin: 0; padding: 4px 16px 8px; font-size: 12px; color: var(--app-text-muted); }
  .wc-compare { display: flex; flex-direction: column; height: 360px; border-top: 1px solid var(--app-border-subtle); }
  @media (max-width: 720px) {
    .wc-grid { grid-template-columns: 1fr; }
    .wc-side + .wc-side { border-left: 0; border-top: 1px solid var(--app-border-subtle); }
  }
</style>
