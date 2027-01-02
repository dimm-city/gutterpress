<script lang="ts">
  /**
   * TwoVersionsPanel — one decision at a time (#407).
   *
   * After getting changes kept two takes of a passage (yours and the online
   * copy's, or the other draft's), the file holds both inside marker lines.
   * Changes decides them with the same two columns and buttons; this card, above
   * the editor, is for deciding in the text. A count with arrows moves to the
   * other passages, and the editor (and, through it, the preview's two rendered
   * boxes) scrolls to the passage in question as the card changes.
   *
   * Nothing here touches a file: a choice is handed to the page, which
   * applies it as ONE undoable edit and confirms it with a toast that offers
   * Undo. The page owns the block list (derived from the live buffer, so a
   * settled passage leaves at once and the card moves on to the next).
   */
  import { onMount, tick } from "svelte";
  import Icon from "#lib/components/Icon.svelte";
  import TakeColumns from "#lib/components/TakeColumns.svelte";
  import type { TwoVersionsBlock, TwoVersionsChoice } from "#lib/editor/two-versions.ts";
  import { takeWords } from "#lib/routes/changes-screen.ts";
  import type { FileToDecide } from "#lib/api.ts";

  let {
    blocks,
    from,
    isCss = false,
    onChoose,
    onReveal,
    onSettled,
  }: {
    blocks: TwoVersionsBlock[];
    /** The drafts the two takes come from; the online copy when absent. */
    from?: FileToDecide["from"];
    /** A stylesheet: "rule" instead of "passage", texts stacked and unwrapped. */
    isCss?: boolean;
    onChoose: (block: TwoVersionsBlock, choice: TwoVersionsChoice) => void;
    /** Scroll the editor to the passage's first marker line (1-based), without taking focus. */
    onReveal?: (line: number) => void;
    /** The last passage was settled: the page puts focus back in the editor. */
    onSettled?: () => void;
  } = $props();

  let current = $state(0);
  let firstButton = $state<HTMLButtonElement | null>(null);

  // The list shrinks as passages are settled; the card stays on the same
  // position, which is now the next passage.
  const index = $derived(Math.min(current, Math.max(0, blocks.length - 1)));
  const block = $derived(blocks[index]);
  const noun = $derived(isCss ? "rule" : "passage");

  const words = $derived(block && takeWords({ yours: block.yours, other: block.online }, from));

  function reveal(): void {
    const b = blocks[index];
    if (b) onReveal?.(b.line);
  }

  function go(delta: number): void {
    if (blocks.length < 2) return;
    current = (index + delta + blocks.length) % blocks.length;
    reveal();
  }

  async function choose(choice: TwoVersionsChoice): Promise<void> {
    const b = block;
    if (!b) return;
    onChoose(b, choice);
    await tick();
    if (blocks.length === 0) {
      onSettled?.();
      return;
    }
    current = index;
    reveal();
    firstButton?.focus();
  }

  onMount(reveal);
</script>

<section class="tv-panel" aria-label="Two takes of this {noun}">
  {#if block && words}
    <TakeColumns yours={block.yours} other={block.online} labels={words} {isCss} />
    <div class="tv-actions">
      <button class="tv-btn" bind:this={firstButton} onclick={() => void choose("yours")}>{words.keepYours}</button>
      <button class="tv-btn" onclick={() => void choose("online")}>{words.keepOther}</button>
      {#if words.both}
        <button class="tv-btn" onclick={() => void choose("both")}>Keep both</button>
      {/if}
      {#if blocks.length > 1}
        <span class="tv-nav">
          <span class="tv-count" role="status">{index + 1} of {blocks.length}</span>
          <button class="tv-arrow" aria-label="Previous {noun}" title="Previous {noun}" onclick={() => go(-1)}>
            <Icon name="chevron-left" size={14} />
          </button>
          <button class="tv-arrow" aria-label="Next {noun}" title="Next {noun}" onclick={() => go(1)}>
            <Icon name="chevron-right" size={14} />
          </button>
        </span>
      {/if}
    </div>
  {/if}
</section>

<style>
  .tv-panel {
    flex: none; max-height: 60%; margin: 10px; padding: 10px 12px; overflow: auto;
    border: 1px solid var(--app-border); border-radius: 6px; background: var(--app-surface-raised);
    font-size: 12.5px; color: var(--app-text);
  }
  .tv-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 10px; }
  .tv-btn, .tv-arrow {
    height: 26px; border: 1px solid var(--app-control-border); border-radius: 5px;
    background: var(--app-control-bg); color: var(--app-control-text); font: inherit; font-size: 12px; cursor: pointer;
  }
  .tv-btn { padding: 0 11px; }
  .tv-btn:hover, .tv-arrow:hover { background: var(--app-control-hover-bg); }
  .tv-btn:focus-visible, .tv-arrow:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: 1px; }
  .tv-nav { display: flex; align-items: center; gap: 4px; margin-left: auto; white-space: nowrap; }
  .tv-count { margin-right: 4px; font-size: 12px; color: var(--app-text-muted); }
  .tv-arrow { display: grid; place-items: center; width: 26px; padding: 0; }
</style>
