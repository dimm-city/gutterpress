<script lang="ts">
  /**
   * WaitingChanges — the files that differ from the online copy, on the Online
   * tab: one row per file, with its name and who changed it, in one sentence.
   * Files changed in both places come first, then what others changed, then
   * the author's own. A text file's row opens under itself: the file online
   * now beside this computer.
   *
   * PWA-clean (§8): no reads of its own (the compare view reads one file's two texts).
   */
  import Icon from "#lib/components/Icon.svelte";
  import VersionCompareView from "#lib/components/VersionCompareView.svelte";
  import type { ComparedFile } from "#lib/api.ts";
  import { whoChanged } from "#lib/routes/version-timeline.ts";

  let {
    projectDir,
    here,
    online,
    fileName,
    now,
  }: {
    projectDir: string;
    /** Changed here, to be sent. */
    here: ComparedFile[];
    /** Changed online, to come in. */
    online: ComparedFile[];
    /** What the author calls a file: a chapter's title, else its file name. */
    fileName: (path: string) => string;
    now: number;
  } = $props();

  /** More files than this and the list shows this many until "Show all". */
  const FEW = 8;
  let showAll = $state(false);
  let open = $state<string | null>(null);

  const rows = $derived.by(() => {
    const paths = [...new Set([...here, ...online].map((f) => f.path))];
    const names = paths.map(fileName);
    return paths
      .map((path, i) => {
        const mine = here.find((f) => f.path === path);
        const theirs = online.find((f) => f.path === path);
        return {
          path,
          // Two files that would read the same show where they are.
          name: names.filter((n) => n === names[i]).length > 1 ? path : names[i]!,
          what: whoChanged(mine, theirs, now),
          text: (mine ?? theirs)?.text,
          order: mine && theirs ? 0 : theirs ? 1 : 2,
        };
      })
      .sort((a, b) => a.order - b.order || a.path.localeCompare(b.path, undefined, { numeric: true }));
  });
  const shown = $derived(showAll ? rows : rows.slice(0, FEW));
</script>

<div class="wc list-box">
  <ul aria-label="Changed files">
    {#each shown as r (r.path)}
      <li>
        {#if r.text}
          <button class="wc-row" class:open={open === r.path} title={r.path} aria-expanded={open === r.path} onclick={() => (open = open === r.path ? null : r.path)}>
            <Icon name={open === r.path ? "chevron-down" : "chevron-right"} size={14} />
            <span class="wc-name">{r.name}</span>
            <span class="wc-what">{r.what}</span>
          </button>
          {#if open === r.path}
            <div class="wc-compare"><VersionCompareView {projectDir} path={r.path} online /></div>
          {/if}
        {:else}
          <div class="wc-row" title={r.path}>
            <span class="wc-name">{r.name}</span>
            <span class="wc-what">{r.what}</span>
          </div>
        {/if}
      </li>
    {/each}
  </ul>
  {#if rows.length > FEW}
    <div class="list-foot"><button class="link" onclick={() => (showAll = !showAll)}>{showAll ? "Show fewer" : `Show all ${rows.length} files`}</button></div>
  {/if}
</div>

<style>
  .wc { overflow: hidden; }
  ul { list-style: none; margin: 0; padding: 0; }
  li + li { border-top: 1px solid var(--app-border-subtle); }
  .wc-row {
    display: grid; grid-template-columns: 14px 211px minmax(0, 1fr); align-items: center; gap: 2px 8px;
    box-sizing: border-box; width: 100%; min-height: 44px; padding: 8px 14px; border: 0; border-radius: 0; background: none;
    font-size: 13px; line-height: 1.45; text-align: left; overflow-wrap: anywhere;
  }
  button.wc-row:hover { background: var(--app-surface-hover); }
  button.wc-row.open { background: var(--app-accent-subtle); }
  button.wc-row:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: -2px; }
  .wc-row :global(svg) { color: var(--app-text-muted); }
  .wc-name { grid-column: 2; padding-right: 8px; font-weight: 500; color: var(--app-text); }
  .wc-what { grid-column: 3; color: var(--app-text-secondary); }
  .wc-compare { display: flex; flex-direction: column; max-height: 420px; border-top: 1px solid var(--app-border-subtle); }

  @media (max-width: 720px) {
    .wc-row { grid-template-columns: 14px minmax(0, 1fr); }
    .wc-what { grid-column: 2; }
  }
</style>
