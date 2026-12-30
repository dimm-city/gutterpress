<script lang="ts">
  /**
   * TwoVersionsPanel — one decision at a time (#407).
   *
   * Gutterpress up to 0.11.31 wrote a passage changed both here and online into
   * the file twice, inside marker lines, and a book can still hold some (now
   * Book setup → Online asks before anything is combined). This card
   * sits above the editor and asks ONE question about ONE passage: which take
   * to keep. Three buttons answer it; a
   * count with arrows moves to the other passages; the editor (and, through
   * it, the preview's two rendered boxes) scrolls to the passage in question
   * as the card changes, so the comparison happens where the text already
   * is. The two texts are available behind "Compare the text" for an author
   * who wants them in the card, and nothing else is shown.
   *
   * Nothing here touches a file: a choice is handed to the page, which
   * applies it as ONE undoable edit and confirms it with a toast that offers
   * Undo. The page owns the block list (derived from the live buffer, so a
   * settled passage leaves at once and the card moves on to the next).
   */
  import { onMount, tick } from "svelte";
  import Icon from "#lib/components/Icon.svelte";
  import TwoTakes from "#lib/components/TwoTakes.svelte";
  import type { TwoVersionsBlock, TwoVersionsChoice } from "#lib/editor/two-versions.ts";

  let {
    blocks,
    isCss = false,
    onChoose,
    onReveal,
    onSettled,
  }: {
    blocks: TwoVersionsBlock[];
    /** A stylesheet: "rule" instead of "passage", texts stacked and unwrapped. */
    isCss?: boolean;
    onChoose: (block: TwoVersionsBlock, choice: TwoVersionsChoice) => void;
    /** Scroll the editor to the passage's first marker line (1-based), without taking focus. */
    onReveal?: (line: number) => void;
    /** The last passage was settled: the page puts focus back in the editor. */
    onSettled?: () => void;
  } = $props();

  let current = $state(0);
  let compareOpen = $state(false);
  let firstButton = $state<HTMLButtonElement | null>(null);

  // The list shrinks as passages are settled; the card stays on the same
  // position, which is now the next passage.
  const index = $derived(Math.min(current, Math.max(0, blocks.length - 1)));
  const block = $derived(blocks[index]);
  const noun = $derived(isCss ? "rule" : "passage");

  /** One side's text: the merge's trailing line break is not content. */
  function sideText(s: string): string {
    return s.replace(/\r?\n$/, "");
  }

  /**
   * Button labels that say what will happen. When one side is empty (the
   * passage was removed there), "Keep yours" would delete it — say so — and
   * "Keep both" would be the same as keeping the other side.
   */
  function labelsFor(b: TwoVersionsBlock): { yours: string; online: string; both: boolean } {
    const yoursEmpty = sideText(b.yours) === "";
    const onlineEmpty = sideText(b.online) === "";
    if (yoursEmpty && !onlineEmpty) return { yours: "Delete it", online: "Keep the online text", both: false };
    if (onlineEmpty && !yoursEmpty) return { yours: "Keep your text", online: "Delete it", both: false };
    return { yours: "Keep yours", online: "Keep online", both: true };
  }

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
  {#if block}
    {@const labels = labelsFor(block)}
    <p class="tv-question" role="status" aria-live="polite">
      <span class="tv-icon"><Icon name="columns-2" size={15} /></span>
      <span class="tv-question-text">
        This {noun} was changed both here and in the online copy. Which take do you want to keep?
      </span>
      {#if blocks.length > 1}
        <span class="tv-nav">
          <span class="tv-count">{index + 1} of {blocks.length}</span>
          <button class="tv-arrow" aria-label="Previous {noun}" title="Previous {noun}" onclick={() => go(-1)}>
            <Icon name="chevron-left" size={14} />
          </button>
          <button class="tv-arrow" aria-label="Next {noun}" title="Next {noun}" onclick={() => go(1)}>
            <Icon name="chevron-right" size={14} />
          </button>
        </span>
      {/if}
    </p>
    <div class="tv-actions">
      <button class="tv-btn" bind:this={firstButton} onclick={() => void choose("yours")}>{labels.yours}</button>
      <button class="tv-btn" onclick={() => void choose("online")}>{labels.online}</button>
      {#if labels.both}
        <button class="tv-btn" onclick={() => void choose("both")} title="Keep both texts, yours first">Keep both</button>
      {/if}
      <button class="tv-link" aria-expanded={compareOpen} onclick={() => (compareOpen = !compareOpen)}>
        {compareOpen ? "Hide the text" : "Compare the text"}
        <Icon name={compareOpen ? "chevron-up" : "chevron-down"} size={13} />
      </button>
    </div>
    {#if compareOpen}
      <TwoTakes yours={block.yours} online={block.online} labels={{ yours: "Your take", online: "Online take" }} {isCss} />
    {/if}
  {/if}
</section>

<style>
  .tv-panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    flex: 0 0 auto;
    max-height: 60%;
    overflow: auto;
    padding: 10px 12px 12px;
    background: var(--app-surface-raised);
    border-bottom: 1px solid var(--app-border);
    font-size: 13px;
    color: var(--app-text);
  }
  /* The count and arrows drop under the question when the pane is narrow,
     rather than squeezing it into a four-line column. */
  .tv-question {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 6px 8px;
    margin: 0;
    line-height: 1.4;
  }
  .tv-icon {
    display: inline-flex;
    flex: 0 0 auto;
    margin-top: 1px;
    color: var(--app-accent);
  }
  .tv-question-text {
    flex: 1 1 14rem;
    min-width: 0;
  }
  .tv-nav {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    margin-left: auto;
    white-space: nowrap;
  }
  .tv-count {
    margin-right: 4px;
    font-size: 12px;
    color: var(--app-text-muted);
  }
  .tv-arrow {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 1px solid var(--app-border);
    border-radius: 6px;
    background: var(--app-control-bg);
    color: var(--app-text-secondary);
    cursor: pointer;
  }
  .tv-arrow:hover {
    background: var(--app-control-hover-bg);
  }
  .tv-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  /* 32px pointer targets (UX contract) and a visible focus ring. */
  .tv-btn {
    min-height: 32px;
    padding: 5px 14px;
    border: 1px solid var(--app-border-strong);
    border-radius: 6px;
    background: var(--app-control-bg);
    color: var(--app-text);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }
  .tv-btn:hover {
    background: var(--app-control-hover-bg);
  }
  .tv-btn:focus-visible,
  .tv-link:focus-visible,
  .tv-arrow:focus-visible {
    outline: 2px solid var(--app-focus-ring);
    outline-offset: 2px;
  }
  .tv-link {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    min-height: 32px;
    margin-left: auto;
    padding: 0;
    border: 0;
    background: none;
    color: var(--app-link);
    font-size: 12px;
    cursor: pointer;
  }
  .tv-link:hover {
    color: var(--app-link-hover);
    text-decoration: underline;
  }
</style>
