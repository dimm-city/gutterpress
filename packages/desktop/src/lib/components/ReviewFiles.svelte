<script lang="ts">
  /**
   * ReviewFiles — the files that differ from the online copy (Online) or from
   * another draft (Drafts → Bring in): their names, and the one thing to do
   * with each. A name opens the file (ReviewOne), which says who changed it,
   * when, and what.
   *
   *   changed on both sides — what is kept of it.
   *   changed here only     — Undo, or Undo all.
   *   changed there only    — Leave out (and Take it).
   *
   * Picks are only noted (routes/review-picks.ts); the caller's button applies
   * them. Undo is the caller's, and happens at once.
   */
  import type { OtherSide, ReviewFile } from "#lib/api.ts";
  import { kept, keptWhole, pick, reviewGroups, type Opened, type Picks } from "#lib/routes/review-picks.ts";

  let {
    files,
    other = {},
    picks = $bindable(),
    disabled = false,
    onOpen,
    onUndo,
    fileName,
  }: {
    files: ReviewFile[];
    /** Another draft; without it, the online copy. */
    other?: OtherSide;
    picks: Picks;
    /** Something is running that the picks would miss. */
    disabled?: boolean;
    /** Show this file in place of the list. */
    onOpen: (at: Opened) => void;
    /** Undo the author's changes to these files. */
    onUndo?: (files: ReviewFile[]) => void;
    /** What the author calls a file: a chapter's title, else its file name. */
    fileName: (path: string) => string;
  } = $props();

  /** More files than this in one group and it shows this many until "Show all". */
  const FEW = 8;
  let showAll = $state<Record<string, boolean>>({});

  const found = $derived(reviewGroups(files));
  const groups = $derived(
    [
      { id: "both" as const, title: other.draft ? "Changed in both drafts" : "Changed in both places", files: found.both },
      { id: "mine" as const, title: "Your changes", files: found.mine },
      { id: "theirs" as const, title: other.draft ? "Coming in" : "New online", files: found.theirs },
    ].filter((g) => g.files.length > 0),
  );

  /** Two files that would read the same show where they are. */
  const shownNames = $derived.by(() => {
    const all = files.map((f) => fileName(f.path));
    return new Map(files.map((f, i) => [f.path, all.filter((n) => n === all[i]).length > 1 ? f.path : all[i]!]));
  });
  const leftOut = (f: ReviewFile): boolean => keptWhole(f, picks) === "mine";
  const KIND: Record<string, string> = { added: "new", removed: "deleted" };

  /** What is kept of a file both sides changed. */
  function keeping(f: ReviewFile): string {
    if (kept(f, picks).includes(null)) return "Choose";
    const whole = keptWhole(f, picks);
    const copy = f.clash === 0 && whole === "both" ? f.path.replace(/^.*\//, "").replace(/(\.[^.]*)?$/, ".online$1") : "";
    return whole === "both" ? `Keeping both${copy ? `, the other as ${copy}` : ""}`
      : whole === "mine" ? (other.draft ? "Keeping this draft’s" : "Keeping yours")
      : whole === "online" ? (other.draft ? "Keeping the other draft’s" : "Keeping the online one")
      : "Keeping some of each";
  }
</script>

{#each groups as g (g.id)}
  <section class="group" aria-labelledby="review-{g.id}">
    <header>
      <h4 id="review-{g.id}">{g.title}</h4>
      {#if g.id === "mine" && onUndo && g.files.length > 1}
        <button class="link" onclick={() => onUndo(g.files)} {disabled}>Undo all</button>
      {/if}
    </header>
    <ul class="list-box">
      {#each showAll[g.id] ? g.files : g.files.slice(0, FEW) as f (f.path)}
        {@const name = shownNames.get(f.path)!}
        {@const kind = KIND[(f.mine ?? f.theirs)!.kind]}
        <li class:out={g.id === "theirs" && leftOut(f)}>
          <button class="file" title={f.path} onclick={() => onOpen({ file: f, passage: 0 })}>
            <span><span class="name">{name}</span>{#if g.id !== "both" && kind}{" "}<span class="what kind">{kind}</span>{/if}</span>
            {#if g.id === "both"}<span class="what" class:waits={kept(f, picks).includes(null)}>{keeping(f)}</span>{/if}
          </button>
          {#if g.id === "theirs"}
            <button class="ghost small" aria-label="{leftOut(f) ? 'Take' : 'Leave out'} {name}" onclick={() => (picks = pick(picks, f, leftOut(f) ? "both" : "mine"))} {disabled}>
              {leftOut(f) ? "Take it" : "Leave out"}
            </button>
          {:else if g.id === "mine" && onUndo}
            <button class="ghost small" aria-label="Undo your changes to {name}" onclick={() => onUndo([f])} {disabled}>Undo</button>
          {/if}
        </li>
      {/each}
      {#if g.files.length > FEW}
        <li class="list-foot"><button class="link" onclick={() => (showAll[g.id] = !showAll[g.id])}>{showAll[g.id] ? "Show fewer" : `Show all ${g.files.length}`}</button></li>
      {/if}
    </ul>
    {#if g.id === "theirs" && !other.draft && g.files.some(leftOut)}
      <p class="hint">What you leave out is undone online too when you send.</p>
    {/if}
  </section>
{/each}

<style>
  .group { display: flex; flex-direction: column; gap: 8px; }
  header { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
  h4 { margin: 0; font-size: 14px; font-weight: 600; color: var(--app-text); }
  ul { list-style: none; margin: 0; padding: 0; overflow: hidden; }
  li { display: flex; align-items: center; gap: 12px; min-height: 52px; padding-right: 12px; }
  li + li { border-top: 1px solid var(--app-border-subtle); }
  li:has(.file:hover) { background: var(--app-surface-sunken); }

  /* The name opens the file: everything on the row left of its button. */
  li .file {
    flex: 1; align-self: stretch; min-width: 0; gap: 12px; justify-content: space-between; padding: 8px 4px 8px 18px;
    border: 0; border-radius: 0; background: none; color: var(--app-text); text-align: left;
  }
  li .file:focus-visible { outline-offset: -2px; }
  .name { font-size: 15px; font-weight: 500; overflow-wrap: anywhere; }
  .file:hover .name { color: var(--app-link); }
  .what { color: var(--app-text-muted); font-size: 13px; }
  .what.kind { margin-left: 4px; }
  .what.waits { color: var(--app-link); font-weight: 600; }
  .out .name { text-decoration: line-through; color: var(--app-text-muted); }
</style>
