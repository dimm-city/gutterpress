<script module lang="ts">
  import type { DiffMode } from "#lib/editor/version-diff.ts";

  /** The layout last chosen, kept for the rest of the session. */
  let lastMode: DiffMode = "split";

  /** A file's two texts, left and right. */
  export type ComparedTexts = { binary: true } | { binary: false; before: string; after: string };
</script>

<script lang="ts">
  /**
   * VersionCompareView — one file's two texts compared, whatever they are:
   * online and here, a draft and the Main draft, a version and the book now.
   * The parent says how to read them (`load`) and what each is (`labels`); the
   * diff itself is @codemirror/merge (#lib/editor/version-diff.ts), Side by side
   * or Inline, opened at the first change, with "Change 2 of 5" to step through
   * them (Alt+Down / Alt+Up). Read-only.
   */
  import { onMount } from "svelte";
  import Icon from "#lib/components/Icon.svelte";
  import { friendlyHostError, unwrapRouteError } from "#lib/errors.ts";
  import { mountVersionDiff } from "#lib/editor/version-diff.ts";

  let { path, labels, load, same = $bindable(false) }: {
    /** The file's name, for its language. */
    path: string;
    /** The names over the two texts. */
    labels: [string, string];
    /** Read the two texts. Called once; mount again for another file. */
    load: () => Promise<ComparedTexts>;
    /** The two texts are the same: nothing to restore. */
    same?: boolean;
  } = $props();

  // A narrow window has no room for two columns: it opens Inline.
  let mode = $state<DiffMode>(window.matchMedia("(max-width: 999px)").matches ? "inline" : lastMode);
  let texts = $state<ComparedTexts | null>(null);
  let failed = $state<string | null>(null);
  let count = $state(0);
  let index = $state(0);
  let goTo: (i: number) => void = () => {};

  async function read(): Promise<void> {
    failed = null;
    try {
      texts = await load();
      same = !texts.binary && texts.before === texts.after;
    } catch (e) {
      failed = friendlyHostError(unwrapRouteError(e instanceof Error ? e.message : String(e)));
    }
  }
  onMount(() => {
    same = false;
    void read();
  });

  function setMode(next: DiffMode): void {
    mode = next;
    lastMode = next;
  }

  function step(by: number): void {
    if (count === 0) return;
    index = Math.min(count - 1, Math.max(0, index + by));
    goTo(index);
  }

  function onKeydown(e: KeyboardEvent): void {
    if (!e.altKey || e.ctrlKey || e.metaKey || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
    e.preventDefault();
    step(e.key === "ArrowDown" ? 1 : -1);
  }

  /** The diff editor(s), rebuilt when the layout changes, opened at the first change. */
  function diffView(node: HTMLElement, params: { before: string; after: string; mode: DiffMode }) {
    let diff = mountVersionDiff(node, { ...params, path });
    const opened = () => {
      count = diff.count;
      index = 0;
      goTo = diff.goTo;
      diff.goTo(0);
    };
    opened();
    return {
      update(next: { before: string; after: string; mode: DiffMode }) {
        diff.destroy();
        diff = mountVersionDiff(node, { ...next, path });
        opened();
      },
      destroy: () => diff.destroy(),
    };
  }
</script>

<svelte:window onkeydown={onKeydown} />

<div class="compare-view">
  {#if failed}
    <p class="note error" role="alert">Couldn't compare this file. {failed} <button class="cs-btn" onclick={() => void read()}>Try again</button></p>
  {:else if texts?.binary}
    <p class="note">This file is a picture or another kind of file that has no text to compare.</p>
  {:else if texts && texts.before === texts.after}
    <p class="note">This file is the same in both.</p>
  {:else if texts}
    <div class="bar" role="toolbar" aria-label="Compare this file">
      <div class="seg" role="group" aria-label="Layout">
        <button aria-pressed={mode === "inline"} onclick={() => setMode("inline")}>Inline</button>
        <button aria-pressed={mode === "split"} onclick={() => setMode("split")}>Side by side</button>
      </div>
      <div class="nav">
        <span aria-live="polite">{count === 0 ? "No changes" : `Change ${index + 1} of ${count}`}</span>
        <button class="cs-icon" onclick={() => step(-1)} disabled={index <= 0} aria-label="Previous change" title="Previous change (Alt+Up)"><Icon name="arrow-up" size={15} /></button>
        <button class="cs-icon" onclick={() => step(1)} disabled={index >= count - 1} aria-label="Next change" title="Next change (Alt+Down)"><Icon name="arrow-down" size={15} /></button>
      </div>
    </div>
    <div class="labels" class:split={mode === "split"}>
      {#if mode === "split"}
        <span>{labels[0]}</span><span>{labels[1]}</span>
      {:else}
        <span><i class="removed"></i>{labels[0]}</span><span><i class="added"></i>{labels[1]}</span>
      {/if}
    </div>
    <div class="diff" use:diffView={{ before: texts.before, after: texts.after, mode }}></div>
  {/if}
</div>

<style>
  .compare-view { flex: 1; min-height: 0; display: flex; flex-direction: column; color: var(--app-text-secondary); }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 10px 16px; }
  .seg { display: flex; border: 1px solid var(--app-control-border); border-radius: 6px; overflow: hidden; }
  .seg button { height: 26px; padding: 0 12px; border: 0; background: transparent; color: var(--app-text-muted); font: inherit; font-size: 12px; cursor: pointer; }
  .seg button:hover { color: var(--app-text); }
  .seg button:focus-visible { outline-offset: -2px; }
  .seg button[aria-pressed="true"] { background: var(--app-control-active-bg); color: var(--app-text); }
  .nav { display: flex; align-items: center; gap: 4px; margin-left: auto; font-size: 12px; color: var(--app-text-muted); font-variant-numeric: tabular-nums; }
  .labels { display: flex; gap: 18px; padding: 0 16px 8px; font-size: 11.5px; color: var(--app-text-muted); }
  /* Over each editor of the side-by-side layout. */
  .labels.split { display: grid; grid-template-columns: 1fr 1fr; gap: 0; }
  i { display: inline-block; width: 10px; height: 10px; margin-right: 6px; border-radius: 2px; vertical-align: -1px; }
  .removed { background: var(--app-diff-removed-word); border: 1px solid var(--app-diff-removed-mark); }
  .added { background: var(--app-diff-added-word); border: 1px solid var(--app-diff-added-mark); }
  .diff { flex: 1; min-height: 0; display: flex; flex-direction: column; border-top: 1px solid var(--app-border); }
  .diff > :global(.cm-editor) { flex: 1; min-height: 0; }
  /* Side by side: the merge view is the one scroller for both editors. */
  .diff > :global(.cm-mergeView) { flex: 1; min-height: 0; overflow-y: auto; }
  .diff :global(.cm-mergeViewEditor + .cm-mergeViewEditor) { border-left: 1px solid var(--app-border); }
  .note { margin: 0; padding: 14px 16px; font-size: 13px; color: var(--app-text-muted); }
  .note.error { color: var(--app-error-text); }
</style>
