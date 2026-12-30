<script lang="ts">
  /**
   * ReviewFiles — the files that differ from the online copy (the By-hand
   * sheet) or from another draft (Drafts → Bring in), in two groups:
   *
   *   Coming in     — the other side's changes, each with a tick (ticked:
   *                   taken; not: left out). A file both sides changed, in
   *                   different sentences, is here: both are kept.
   *   Going online  — the author's own changes. Undo is in the opened file.
   *
   * A row opens the file (ReviewOne). What both sides changed in the same
   * sentence is not here: the Choose sheet asks about it. Picks are only noted
   * (routes/review-picks.ts); the pass that follows applies them.
   */
  import Icon from "#lib/components/Icon.svelte";
  import type { OtherSide, ReviewFile } from "#lib/api.ts";
  import { keepOptions, keptWhole, pick, reviewGroups, type Picks } from "#lib/routes/review-picks.ts";

  let {
    files,
    other = {},
    picks = $bindable(),
    disabled = false,
    onOpen,
    fileName,
  }: {
    files: ReviewFile[];
    /** Another draft; without it, the online copy. */
    other?: OtherSide;
    picks: Picks;
    /** Something is running that the picks would miss. */
    disabled?: boolean;
    /** Show this file in place of the list. */
    onOpen: (file: ReviewFile) => void;
    /** What the author calls a file: a chapter's title, else its file name. */
    fileName: (path: string) => string;
  } = $props();

  const found = $derived(reviewGroups(files));
  /** Files both changed in different sentences come in too: both changes are kept. */
  const coming = $derived([...found.both, ...found.theirs].sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true })));
  const going = $derived(found.mine);

  /** More rows than this in a group and it shows this many until "Show all"; fewer when both groups show, so both are in view. */
  const few = $derived(coming.length && going.length ? 5 : 8);
  let showAll = $state<{ coming?: boolean; going?: boolean }>({});

  /** Who the changes coming in are from, when it is one person. */
  const from = $derived.by(() => {
    if (other.draft) return "";
    const authors = [...new Set(coming.map((f) => f.theirs?.author).filter(Boolean))];
    return authors.length === 1 ? authors[0]! : "";
  });

  /** Two files that would read the same (two stylesheets, both the Look) show where they are. */
  const shownNames = $derived.by(() => {
    const all = files.map((f) => fileName(f.path));
    return new Map(files.map((f, i) => [f.path, all.filter((n) => n === all[i]).length > 1 ? (all[i] === "Look" ? `Look: ${f.path.replace(/^.*\//, "")}` : f.path) : all[i]!]));
  });

  const taken = (f: ReviewFile): boolean => keptWhole(f, picks) !== "mine";
  function toggle(f: ReviewFile): void {
    picks = pick(picks, f, taken(f) ? "mine" : !f.mine || keepOptions(f).includes("both") ? "both" : "online");
  }

  /** How much changed, as the size hint says it: "2 paragraphs changed", "New", "Deleted". */
  function size(c: { kind: string; hint: string }): string {
    if (c.kind === "added") return "New";
    if (c.kind === "removed") return "Deleted";
    if (c.hint === "replaced") return "Replaced";
    // "2 paragraphs changed"; a stylesheet's "1 rule changed" is engineering: just changed.
    return /^\d/.test(c.hint) && !/rule/.test(c.hint) ? c.hint : "Changed";
  }
  /** The one line under a file coming in. */
  function comingLine(f: ReviewFile): string {
    if (!taken(f)) return "Left out";
    if (!f.mine) return size(f.theirs!);
    const whole = keptWhole(f, picks);
    if (whole === "online") return other.draft ? "Keeping the other draft’s" : from ? `Keeping ${from}’s` : "Keeping the online one";
    return "You changed it too. Both are kept.";
  }
</script>

{#snippet rows(list: ReviewFile[], id: "coming" | "going")}
  <ul aria-labelledby="review-{id}">
    {#each showAll[id] ? list : list.slice(0, few) as f (f.path)}
      {@const name = shownNames.get(f.path)!}
      <li class:out={id === "coming" && !taken(f)}>
        {#if id === "coming"}
          <input type="checkbox" class="take" aria-label="Take {name}" checked={taken(f)} {disabled} onchange={() => toggle(f)} />
        {/if}
        <button class="file" title={f.path} data-path={f.path} onclick={() => onOpen(f)}>
          <span class="name">{name}</span>
          <span class="line">{id === "coming" ? comingLine(f) : size(f.mine!)}</span>
        </button>
        <span class="cue" aria-hidden="true"><Icon name="chevron-right" size={16} /></span>
      </li>
    {/each}
  </ul>
  {#if list.length > few}
    <button class="quiet" aria-expanded={!!showAll[id]} onclick={() => (showAll[id] = !showAll[id])}>
      <Icon name={showAll[id] ? "chevron-up" : "chevron-down"} size={14} />{showAll[id] ? "Show fewer" : `Show all ${list.length}`}
    </button>
  {/if}
{/snippet}

<!-- One group alone needs no heading: the sheet's title says it ("7 not sent"). -->
<div class="review-files" class:one={!coming.length || !going.length}>
  {#if coming.length}
    <section aria-labelledby="review-coming">
      <h4 id="review-coming">{from ? `Coming in from ${from}` : "Coming in"}</h4>
      {@render rows(coming, "coming")}
      {#if !other.draft && coming.some((f) => !taken(f))}
        <p class="note">What you leave out is undone online too when you send.</p>
      {/if}
    </section>
  {/if}
  {#if going.length}
    <section aria-labelledby="review-going">
      <h4 id="review-going">{other.draft ? "Only in this draft" : "Going online"}</h4>
      {@render rows(going, "going")}
    </section>
  {/if}
</div>

<style>
  .review-files { display: flex; flex-direction: column; gap: 28px; }
  section { display: flex; flex-direction: column; align-items: stretch; }
  h4 { margin: 0 0 6px; font-size: 14px; font-weight: 600; line-height: 1.35; color: var(--app-text); }
  /* Heading kept for screen readers when it is the only group. */
  .one h4 { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

  ul { list-style: none; margin: 0 -8px; padding: 0; }
  li { position: relative; display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 0 8px; border-radius: 6px; }
  li:has(.file:hover):not(:has(.take:hover)) { background: var(--app-surface-sunken); }
  li:has(.file:focus-visible) { outline: 2px solid var(--app-focus-ring); outline-offset: -2px; }

  /* The whole row opens the file; the checkbox stays on top of it. */
  li .file {
    flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 9px 0;
    border: 0; border-radius: 0; background: none; color: var(--app-text); text-align: left; font: inherit;
  }
  li .file::after { content: ""; position: absolute; inset: 0; }
  li .file:focus-visible { outline: none; }
  .take { position: relative; z-index: 1; flex-shrink: 0; width: 18px; height: 18px; margin: 0 2px 0 0; accent-color: var(--app-accent); cursor: pointer; }
  .take:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: 2px; }
  .name { font-size: 15px; line-height: 1.35; color: var(--app-text); overflow-wrap: anywhere; }
  .line { font-size: 13px; line-height: 1.35; color: var(--app-text-secondary); }
  .out .name, .out .line { color: var(--app-text-muted); }
  .cue { display: flex; flex-shrink: 0; color: var(--app-text-muted); }

  /* Show all: a quiet text button under its list. `.quiet.quiet`: a host may style every button. */
  .review-files .quiet.quiet { display: inline-flex; align-items: center; align-self: flex-start; gap: 6px; margin: 4px 0 0 4px; padding: 8px; border: 0; border-radius: 6px; background: none; color: var(--app-text-secondary); font-size: 13px; }
  .review-files .quiet.quiet:hover:not(:disabled) { background: var(--app-surface-sunken); color: var(--app-text); }
  .note { margin: 8px 0 0 12px; font-size: 13px; color: var(--app-text-secondary); }
</style>
