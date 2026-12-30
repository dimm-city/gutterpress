<script lang="ts">
  /**
   * TwoTakes — one passage as two sides have it, side by side, with the words
   * only one side has marked. For choosing between them: the two-takes card
   * over the editor, and Book setup's Online and Drafts.
   */
  import { differOnlyInSpacing, markDifferences } from "#lib/editor/two-versions.ts";

  let {
    yours,
    online,
    labels,
    isCss = false,
  }: {
    yours: string;
    online: string;
    /** What each side is called. */
    labels: { yours: string; online: string };
    /** A stylesheet: texts stacked and unwrapped. */
    isCss?: boolean;
  } = $props();

  /** Display text for one side: the merge's trailing line break is not content. */
  const shown = (s: string): string => s.replace(/\r?\n$/, "");
  const runs = $derived(markDifferences(shown(yours), shown(online)));
  const sides = $derived([
    { label: labels.yours, runs: runs.yours, empty: shown(yours) === "" },
    { label: labels.online, runs: runs.online, empty: shown(online) === "" },
  ]);
</script>

{#if differOnlyInSpacing(yours, online)}
  <p class="note">These differ only in spacing or line breaks. Either one reads the same.</p>
{/if}
<div class="columns" class:stacked={isCss}>
  {#each sides as side}
    <div class="col" role="group" aria-label={side.label}>
      <div class="label">{side.label}</div>
      {#if side.empty}
        <p class="empty">Nothing here. This passage was taken out.</p>
      {:else}
        <!-- One line: inside <pre>, whitespace between runs would be text. -->
        <pre class="text" class:mono={isCss}>{#each side.runs as run}{#if run.changed}<mark>{run.text}</mark>{:else}{run.text}{/if}{/each}</pre>
      {/if}
    </div>
  {/each}
</div>

<style>
  .columns {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .columns.stacked {
    flex-direction: column;
  }
  /* Stacked, each text takes its own height; the basis is for columns only. */
  .columns.stacked .col {
    flex: 0 0 auto;
  }
  .col {
    flex: 1 1 13rem;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .label {
    font-size: 12px;
    font-weight: 600;
    color: var(--app-text-muted);
  }
  .text,
  .empty {
    margin: 0;
    padding: 6px 10px;
    border: 1px solid var(--app-border);
    border-radius: 6px;
    background: var(--app-surface-sunken);
    font: inherit;
    line-height: 1.45;
    /* About ten lines, then the column scrolls. */
    max-height: calc(1.45em * 10 + 12px);
    overflow: auto;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  /* The words only this side has. */
  .text mark {
    background: var(--app-warning-bg);
    color: inherit;
    border-bottom: 2px solid var(--app-warning-border);
    border-radius: 2px;
  }
  /* Stylesheet rules keep their lines; the column scrolls sideways. */
  .text.mono {
    font-family: var(--app-font-mono);
    font-size: 12px;
    white-space: pre;
    overflow-wrap: normal;
  }
  .empty {
    color: var(--app-text-muted);
    font-style: italic;
  }
  .note {
    margin: 0;
    font-size: 12px;
    color: var(--app-text-secondary);
  }
</style>
