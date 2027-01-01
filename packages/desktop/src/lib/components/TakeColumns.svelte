<script lang="ts">
  /**
   * TakeColumns — a passage's two takes side by side, each under its name, the
   * words that differ marked. Shown on Changes, where the passage is decided,
   * and by the editor's own card (TwoVersionsPanel).
   */
  import { differOnlyInSpacing, markDifferences } from "#lib/editor/two-versions.ts";

  let { yours, other, labels, isCss = false }: {
    yours: string;
    other: string;
    /** The names over the two takes. */
    labels: { yours: string; other: string };
    /** A stylesheet: the takes stacked and unwrapped. */
    isCss?: boolean;
  } = $props();

  const id = $props.id();
  /** The passage's trailing line break is not content. */
  const text = (s: string): string => s.replace(/\r?\n$/, "");
  const runs = $derived(markDifferences(text(yours), text(other)));
  const sides = $derived([
    { key: "yours", label: labels.yours, text: text(yours), runs: runs.yours },
    { key: "other", label: labels.other, text: text(other), runs: runs.online },
  ]);
</script>

{#if differOnlyInSpacing(yours, other)}
  <p class="spacing">The two takes differ only in spacing or line breaks — either one reads the same.</p>
{/if}
<div class="columns" class:stacked={isCss}>
  {#each sides as side (side.key)}
    <div class="column">
      <div class="label" id="{id}-{side.key}">{side.label}</div>
      {#if side.text}
        <!-- One line: inside <pre>, whitespace between runs would be text. -->
        <pre class="text" class:unwrapped={isCss} aria-labelledby="{id}-{side.key}">{#each side.runs as run}{#if run.changed}<mark>{run.text}</mark>{:else}{run.text}{/if}{/each}</pre>
      {:else}
        <p class="text empty" aria-labelledby="{id}-{side.key}">This take has no text here.</p>
      {/if}
    </div>
  {/each}
</div>

<style>
  .spacing { margin: 0 0 8px; font-size: 12px; color: var(--app-text-secondary); }
  .columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(13rem, 100%), 1fr)); gap: 10px; }
  .columns.stacked { grid-template-columns: minmax(0, 1fr); }
  .column { min-width: 0; }
  .label { margin-bottom: 4px; font-size: 11px; font-weight: 600; color: var(--app-text-muted); }
  .text {
    margin: 0; padding: 8px; border: 1px solid var(--app-border); border-radius: 4px; background: var(--app-bg);
    font: 12.5px/1.6 var(--app-font-mono); color: var(--app-text-secondary); white-space: pre-wrap; overflow-wrap: anywhere;
  }
  /* Stylesheet rules keep their lines; the box scrolls sideways. */
  .text.unwrapped { white-space: pre; overflow-x: auto; }
  .empty { font-style: italic; color: var(--app-text-muted); }
  /* The words only this side has. */
  mark { padding: 0 1px; border-radius: 2px; background: var(--app-warning-border); color: inherit; }
</style>
