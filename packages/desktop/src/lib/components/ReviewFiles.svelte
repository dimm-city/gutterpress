<script lang="ts">
  /**
   * ReviewFiles — the files that differ from the online copy (Online) or from
   * another draft (Drafts → Bring in), and what to do with each:
   *
   *   changed on both sides — keep yours, theirs or both; where both changed
   *     the same passages, for the file or passage by passage.
   *   changed here only     — Undo, or Undo all.
   *   changed there only    — Leave out (and Take it).
   *
   * A row's name opens the file under it (ReviewFileDetail). Picks are only
   * noted (routes/review-picks.ts); the caller's button applies them. Undo is
   * the caller's, and happens at once.
   */
  import Icon from "#lib/components/Icon.svelte";
  import ReviewFileDetail from "#lib/components/ReviewFileDetail.svelte";
  import Segmented from "#lib/components/Segmented.svelte";
  import type { Keep, OtherSide, ReviewFile } from "#lib/api.ts";
  import { keepOptions, kept, keptWhole, pick, reviewGroups, type Picks } from "#lib/routes/review-picks.ts";
  import { whoChanged } from "#lib/routes/version-timeline.ts";

  let {
    projectDir,
    files,
    other = {},
    otherName = "Online",
    picks = $bindable(),
    disabled = false,
    onUndo,
    fileName,
    now,
  }: {
    projectDir: string;
    files: ReviewFile[];
    /** Another draft; without it, the online copy. */
    other?: OtherSide;
    /** What the other side is called. */
    otherName?: string;
    picks: Picks;
    /** Something is running that the picks would miss. */
    disabled?: boolean;
    /** Undo the author's changes to these files. */
    onUndo?: (files: ReviewFile[]) => void;
    /** What the author calls a file: a chapter's title, else its file name. */
    fileName: (path: string) => string;
    now: number;
  } = $props();

  /** More files than this in one group and it shows this many until "Show all". */
  const FEW = 8;
  let showAll = $state<Record<string, boolean>>({});
  let open = $state<string | null>(null);

  const found = $derived(reviewGroups(files));
  const groups = $derived(
    [
      { id: "both" as const, title: other.draft ? "Changed in both drafts" : "Changed here and online", files: found.both },
      { id: "mine" as const, title: "Your changes, not online yet", files: found.mine },
      { id: "theirs" as const, title: other.draft ? `New in ${otherName}` : "New online", files: found.theirs },
    ].filter((g) => g.files.length > 0),
  );
  const keepLabels = $derived<Record<Keep, string>>(
    other.draft ? { mine: "This draft", online: "The other draft", both: "Both" } : { mine: "Mine", online: "Online", both: "Both" },
  );
  const names = $derived(other.draft ? { yours: "This draft", online: otherName } : { yours: "On this computer", online: "Online" });

  /** Two files that would read the same show where they are. */
  const shownNames = $derived.by(() => {
    const all = files.map((f) => fileName(f.path));
    return new Map(files.map((f, i) => [f.path, all.filter((n) => n === all[i]).length > 1 ? f.path : all[i]!]));
  });
  const leftOut = (f: ReviewFile): boolean => keptWhole(f, picks) === "mine";

  /** What the choice on a file's row still says: that it waits, or that its passages differ. */
  function keepState(f: ReviewFile): { text: string; waits: boolean } {
    const all = kept(f, picks);
    const left = all.filter((k) => k === null).length;
    if (left > 0) return { text: left < all.length ? `${left} of ${all.length} left to choose` : "Choose", waits: true };
    return { text: keptWhole(f, picks) ? "Keep" : "Passage by passage", waits: false };
  }
</script>

{#each groups as g (g.id)}
  <section class="group" aria-labelledby="review-{g.id}">
    <header>
      <h4 id="review-{g.id}">{g.title}</h4>
      {#if g.id === "mine" && onUndo && g.files.length > 1}
        <button class="ghost small" onclick={() => onUndo(g.files)} {disabled}>Undo all {g.files.length}</button>
      {/if}
    </header>
    <ul class="list-box">
      {#each showAll[g.id] ? g.files : g.files.slice(0, FEW) as f (f.path)}
        {@const name = shownNames.get(f.path)!}
        {@const openable = f.text || /\.(png|jpe?g|webp|gif|svg|avif)$/i.test(f.path)}
        <li>
          <div class="change" class:stacks={g.id === "both"} class:out={g.id === "theirs" && leftOut(f)}>
            <svelte:element
              this={openable ? "button" : "div"}
              class="file"
              title={f.path}
              aria-expanded={openable ? open === f.path : undefined}
              onclick={openable ? () => (open = open === f.path ? null : f.path) : undefined}
              role={openable ? undefined : "presentation"}
            >
              {#if openable}<Icon name={open === f.path ? "chevron-down" : "chevron-right"} size={14} />{/if}
              <span class="name">{name}</span>
              <span class="what">{whoChanged(other.draft ? undefined : f.mine, f.theirs, now)}</span>
            </svelte:element>
            <div class="act">
              {#if g.id === "both"}
                {@const state = keepState(f)}
                <span class:waits={state.waits}>{state.text}</span>
                <Segmented
                  label="What to keep of {name}"
                  value={keptWhole(f, picks)}
                  options={keepOptions(f).map((id) => ({ id, label: keepLabels[id] }))}
                  {disabled}
                  onpick={(k) => (picks = pick(picks, f, k))}
                />
              {:else if g.id === "theirs"}
                <button class="ghost small" aria-label="{leftOut(f) ? 'Take' : 'Leave out'} {name}" onclick={() => (picks = pick(picks, f, leftOut(f) ? "both" : "mine"))} {disabled}>
                  {leftOut(f) ? "Take it" : "Leave out"}
                </button>
              {:else if onUndo}
                <button class="ghost small" aria-label="Undo your changes to {name}" onclick={() => onUndo([f])} {disabled}>Undo</button>
              {/if}
            </div>
          </div>
          {#if f.clash === 0 && keptWhole(f, picks) === "both"}
            <p class="hint beside">{names.online === "Online" ? "The online one" : `The one from ${names.online}`} is saved beside yours, as {name.replace(/(\.[^.]*)?$/, ".online$1")}.</p>
          {/if}
          {#if open === f.path}
            {#key `${f.ids.mine} ${f.ids.theirs}`}
              <ReviewFileDetail {projectDir} file={f} {other} {names} {keepLabels} keep={kept(f, picks)} {disabled} onpick={(k, i) => (picks = pick(picks, f, k, i))} />
            {/key}
          {/if}
        </li>
      {/each}
      {#if g.files.length > FEW}
        <li class="list-foot"><button class="link" onclick={() => (showAll[g.id] = !showAll[g.id])}>{showAll[g.id] ? "Show fewer" : `Show all ${g.files.length} files`}</button></li>
      {/if}
    </ul>
    {#if g.id === "theirs" && !other.draft && g.files.some(leftOut)}
      <p class="hint">When you send, what you leave out is undone online too.</p>
    {/if}
  </section>
{/each}

<style>
  .group { display: flex; flex-direction: column; gap: 6px; font-size: 13px; line-height: 1.45; }
  header { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 28px; }
  h4 { margin: 0; font-size: 13px; font-weight: 600; color: var(--app-text); }
  ul { list-style: none; margin: 0; padding: 0; overflow: hidden; }
  li + li { border-top: 1px solid var(--app-border-subtle); }

  .change { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 4px 12px; padding-right: 8px; }
  .change:has(button.file:hover) { background: var(--app-surface-hover); }
  .change .file {
    display: grid; grid-template-columns: 14px minmax(0, 190px) minmax(0, 1fr); align-items: center; gap: 2px 8px;
    min-height: 44px; padding: 8px 0 8px 14px; border: 0; border-radius: 0; background: none;
    color: var(--app-text-secondary); font-size: 13px; line-height: 1.45; text-align: left; overflow-wrap: anywhere;
  }
  .change .file:focus-visible { outline-offset: -2px; }
  .file :global(svg) { color: var(--app-text-muted); }
  .name { grid-column: 2; font-weight: 500; color: var(--app-text); }
  .what { grid-column: 3; }
  .out .name, .out .what { text-decoration: line-through; color: var(--app-text-muted); }

  .beside { padding: 0 14px 10px 36px; }

  .act { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
  .act span { color: var(--app-text-muted); }
  .act span.waits { color: var(--app-warning-text); font-weight: 600; }

  /* What happened goes under the name, and a choice between sides under both. */
  @media (max-width: 800px) {
    .change .file { grid-template-columns: 14px minmax(0, 1fr); }
    .what { grid-column: 2; }
    .stacks { grid-template-columns: minmax(0, 1fr); padding-right: 0; }
    .stacks .file { padding-right: 14px; }
    .stacks .act { flex-wrap: wrap; justify-content: flex-start; padding: 0 14px 10px 36px; }
  }
</style>
