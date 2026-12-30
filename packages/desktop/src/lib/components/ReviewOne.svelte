<script lang="ts">
  /**
   * ReviewOne — one file that differs, in place of the list (ReviewFiles).
   *
   * Where both sides changed the same passage, one question: the two passages
   * (or pictures) side by side, and which to keep. Answering goes on to the
   * next question. Any other file: who changed it, and the text with its
   * changes tracked (editor/tracked-changes.ts).
   *
   * PWA-clean (§8): api.* routes only.
   */
  import { onMount } from "svelte";
  import Icon from "#lib/components/Icon.svelte";
  import Segmented from "#lib/components/Segmented.svelte";
  import { api, type Keep, type OtherSide, type ReviewFile } from "#lib/api.ts";
  import { trackedChanges, type TrackedRun } from "#lib/editor/tracked-changes.ts";
  import { differOnlyInSpacing, findTwoVersions, markDifferences } from "#lib/editor/two-versions.ts";
  import { friendlyHostError, unwrapRouteError } from "#lib/errors.ts";
  import { agoFull } from "#lib/format.ts";
  import { keepOptions, kept, keptWhole, nextQuestion, pick, questions, type Opened, type Picks } from "#lib/routes/review-picks.ts";
  import { whoChanged } from "#lib/routes/version-timeline.ts";

  let {
    projectDir,
    files,
    at,
    other = {},
    otherName = "Online",
    picks = $bindable(),
    disabled = false,
    onOpen,
    onUndo,
    fileName,
    now,
  }: {
    projectDir: string;
    files: ReviewFile[];
    at: Opened;
    /** Another draft; without it, the online copy. */
    other?: OtherSide;
    /** What the other side is called. */
    otherName?: string;
    picks: Picks;
    disabled?: boolean;
    /** Show another file or question; null: the list. */
    onOpen: (at: Opened | null) => void;
    /** Undo the author's changes to these files. */
    onUndo?: (files: ReviewFile[]) => void;
    fileName: (path: string) => string;
    now: number;
  } = $props();

  // The caller makes a new one of these for each file (its contents on both sides are the key).
  // svelte-ignore state_referenced_locally
  const file = at.file;
  const name = $derived(fileName(file.path));
  const isCss = /\.css$/i.test(file.path);
  const names = $derived({ mine: other.draft ? "This draft" : "On this computer", theirs: otherName });

  let texts = $state<{ mine: string; theirs: string; combined?: string } | null>(null);
  let failed = $state<string | null>(null);
  let titleEl = $state<HTMLElement>();
  let rest = $state(false);

  // ── The question ───────────────────────────────────────────────────────────
  const asks = $derived(questions(files, picks));
  const nth = $derived(asks.findIndex((q) => q.file.path === file.path && q.passage === at.passage));
  const answer = $derived(kept(file, picks)[at.passage] ?? null);
  const passages = $derived(file.clash && texts?.combined ? findTwoVersions(texts.combined.replace(/\r\n?/g, "\n")) : []);
  /** What each side has at this place: a passage, a picture, or nothing. */
  const sides = $derived.by(() => {
    const p = passages[at.passage];
    const mine = (p ? p.yours : (texts?.mine ?? "")).trim();
    const theirs = (p ? p.online : (texts?.theirs ?? "")).trim();
    const runs = markDifferences(mine, theirs);
    const picture = (side: "mine" | "theirs") => (file.text || !file.ids[side] ? null : api.vcs.reviewPictureUrl(projectDir, file.path, side, file.ids[side], other));
    const by = file.theirs && [file.theirs.author, file.theirs.at && agoFull(file.theirs.at, now)].filter(Boolean).join(", ");
    return [
      { keep: "mine" as Keep, name: names.mine, by: "", runs: runs.yours, picture: picture("mine"), gone: file.text ? !mine : !file.ids.mine },
      { keep: "online" as Keep, name: names.theirs, by, runs: runs.online, picture: picture("theirs"), gone: file.text ? !theirs : !file.ids.theirs },
    ];
  });
  const spacingOnly = $derived(!!passages[at.passage] && differOnlyInSpacing(passages[at.passage]!.yours, passages[at.passage]!.online));

  function choose(keep: Keep): void {
    // Answering moves `at` on by itself when this was the first question open: the next one is counted from here.
    const here = at;
    const next = pick(picks, file, keep, here.passage, rest);
    const following = nextQuestion(files, next, here, rest);
    picks = next;
    onOpen(following);
    titleEl?.focus();
  }

  // ── The changes ────────────────────────────────────────────────────────────
  const whole = $derived(keptWhole(file, picks));
  /** The chapter as it will be, with what changes in it tracked. */
  const tracked = $derived.by((): TrackedRun[] => {
    if (!texts) return [];
    // A chapter that is new or deleted is read as it is.
    if (!file.ids.mine || !file.ids.theirs) return [{ kind: "same", text: (texts.mine || texts.theirs).trim() }];
    if (!file.theirs) return trackedChanges(texts.theirs, texts.mine);
    if (file.mine && whole === "mine") return [{ kind: "same", text: texts.mine.trim() }];
    return trackedChanges(texts.mine, file.mine && whole === "both" ? (texts.combined ?? texts.theirs) : texts.theirs);
  });
  const leftOut = $derived(!file.mine && whole === "mine");

  async function load(): Promise<void> {
    failed = null;
    try {
      const r = await api.vcs.reviewFile(projectDir, file.path, other);
      if (!r.binary) texts = r;
    } catch (e) {
      failed = friendlyHostError(unwrapRouteError(e instanceof Error ? e.message : String(e)));
    }
  }
  onMount(() => {
    if (file.text) void load();
    titleEl?.focus();
  });
</script>

{#snippet marked(runs: Array<{ text: string; changed: boolean }>)}
  <!-- One line: whitespace between runs would be text. -->
  <div class="text" class:mono={isCss}>{#each runs as run}{#if run.changed}<mark>{run.text}</mark>{:else}{run.text}{/if}{/each}</div>
{/snippet}

<section class="one" aria-labelledby="review-one-title">
  <div class="top">
    <button class="link" onclick={() => onOpen(null)}><Icon name="chevron-left" size={14} /> All changes</button>
    {#if file.clash !== undefined && asks.length > 1}<span class="nth">{nth + 1} of {asks.length}</span>{/if}
  </div>

  {#if failed}
    <h3 id="review-one-title">{name}</h3>
    <p class="error" role="alert">Couldn't open this file. {failed} <button class="ghost small" onclick={() => void load()}>Try again</button></p>
  {:else if file.clash !== undefined}
    <div class="ask">
      <p class="in">{name}</p>
      <h3 id="review-one-title" bind:this={titleEl} tabindex="-1">Which one do you want to keep?</h3>
      {#if spacingOnly}<p class="in">They read the same. Only the spacing differs.</p>{/if}
    </div>
    <div class="sides" class:stacked={isCss}>
      {#each sides as s (s.keep)}
        <div class="side" class:chosen={answer === s.keep} role="group" aria-label={s.name}>
          <div class="who"><strong>{s.name}</strong>{#if s.by}<span>{s.by}</span>{/if}</div>
          {#if s.picture}<img src={s.picture} alt="{name}, {s.name}" />
          {:else if file.text && !texts}<div class="text"></div>
          {:else if s.gone}<p class="gone">{file.clash ? "Taken out" : "Deleted"}</p>
          {:else}{@render marked(s.runs)}{/if}
          <button class="keep" aria-label="{s.gone ? 'Leave it out' : 'Keep this one'}: {s.name}" aria-pressed={answer === s.keep} onclick={() => choose(s.keep)} {disabled}>
            {#if answer === s.keep}<Icon name="check" size={15} />{/if}{s.gone ? "Leave it out" : "Keep this one"}
          </button>
        </div>
      {/each}
    </div>
    <div class="under">
      <div>{#if nth > 0}<button class="link" onclick={() => onOpen(asks[nth - 1]!)}><Icon name="chevron-left" size={14} /> Back</button>{/if}</div>
      {#if keepOptions(file).includes("both") && !sides.some((s) => s.gone)}
        <button class="ghost" aria-pressed={answer === "both"} onclick={() => choose("both")} {disabled}>{#if answer === "both"}<Icon name="check" size={15} />{/if}Keep both</button>
      {/if}
      {#if file.clash > at.passage + 1}
        <label><input type="checkbox" bind:checked={rest} /> Same for the rest of this chapter</label>
      {/if}
    </div>
  {:else}
    <div class="head">
      <h3 id="review-one-title" bind:this={titleEl} tabindex="-1">{name}</h3>
      {#if !file.theirs && onUndo}
        <button class="ghost" onclick={() => { onOpen(null); onUndo([file]); }} {disabled}>Undo</button>
      {:else if !file.mine}
        <button class="ghost" onclick={() => (picks = pick(picks, file, leftOut ? "both" : "mine"))} {disabled}>{leftOut ? "Take it" : "Leave out"}</button>
      {:else}
        <Segmented
          label="What to keep of {name}"
          value={whole}
          options={keepOptions(file).map((id) => ({ id, label: id === "both" ? "Both" : id === "mine" ? names.mine : names.theirs }))}
          {disabled}
          onpick={(k) => (picks = pick(picks, file, k))}
        />
      {/if}
      <p class="in">{whoChanged(other.draft ? undefined : file.mine, file.theirs, now)}</p>
    </div>
    {#if !file.text}
      <div class="sides">
        {#each sides.filter((s) => s.picture) as s (s.keep)}
          <div class="side"><div class="who"><strong>{s.name}</strong></div><img src={s.picture} alt="{name}, {s.name}" /></div>
        {/each}
      </div>
    {:else}
      <!-- One line: whitespace between runs would be text. -->
      <div class="page" class:out={leftOut} class:mono={isCss}>{#each tracked as run}{#if run.kind === "gone"}<del>{run.text}</del>{:else if run.kind === "new"}<ins>{run.text}</ins>{:else if run.kind === "gap"}<span class="gap"><Icon name="more-horizontal" size={18} /></span>{:else}{run.text}{/if}{/each}</div>
    {/if}
  {/if}
</section>

<style>
  .one { display: flex; flex-direction: column; gap: 20px; }
  .top { display: flex; align-items: center; justify-content: space-between; min-height: 24px; }
  .nth { color: var(--app-text-muted); font-size: 14px; font-variant-numeric: tabular-nums; }
  p { margin: 0; }
  h3 { margin: 0; font-size: 22px; font-weight: 600; line-height: 1.3; letter-spacing: -0.2px; color: var(--app-text); outline: none; overflow-wrap: anywhere; }
  .in { font-size: 14px; color: var(--app-text-muted); }
  .ask { display: flex; flex-direction: column; gap: 4px; }

  /* The two to choose from, each a page of the author's own words. */
  .sides { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); gap: 16px; }
  .sides.stacked { grid-template-columns: minmax(0, 1fr); }
  .side { display: flex; flex-direction: column; gap: 14px; min-width: 0; padding: 18px 20px 20px; border: 1px solid var(--app-border); border-radius: 10px; background: var(--app-surface-raised); }
  .side.chosen { border-color: var(--app-accent); box-shadow: 0 0 0 1px var(--app-accent); }
  .who { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 2px 12px; font-size: 13px; color: var(--app-text-muted); }
  .who strong { font-weight: 600; color: var(--app-text); }
  .text, .page { font-size: 16px; line-height: 1.65; color: var(--app-text); white-space: pre-wrap; overflow-wrap: anywhere; }
  .text { flex: 1; min-height: 80px; max-height: 45vh; overflow: auto; }
  .mono { font-family: var(--app-font-mono); font-size: 13px; line-height: 1.6; }
  .gone { flex: 1; min-height: 80px; font-size: 16px; font-style: italic; color: var(--app-text-muted); }
  mark { background: var(--app-warning-bg); color: inherit; border-radius: 3px; box-shadow: 3px 0 0 var(--app-warning-bg), -3px 0 0 var(--app-warning-bg); }
  .side img { flex: 1; min-height: 0; width: 100%; max-height: 45vh; object-fit: contain; }
  .side .keep { justify-content: center; padding: 10px 16px; border-color: var(--app-accent); background: transparent; color: var(--app-link); font-size: 14px; font-weight: 600; }
  .side .keep:hover:not(:disabled), .side.chosen .keep { background: var(--app-accent); color: var(--app-accent-text); }

  .under { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 12px 20px; font-size: 14px; color: var(--app-text-secondary); }
  .under .ghost { padding: 9px 20px; background: var(--app-surface-raised); color: var(--app-text); font-size: 14px; }
  .under label { display: inline-flex; align-items: center; justify-self: end; gap: 8px; }

  .head { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 6px 16px; }
  .head .in { grid-column: 1 / -1; }
  .page { padding: 28px max(24px, calc(50% - 32em)); border: 1px solid var(--app-border); border-radius: 10px; background: var(--app-surface-raised); }
  .page.out { opacity: 0.55; }
  ins { background: var(--app-diff-added-word); text-decoration: none; border-radius: 3px; }
  del { background: var(--app-diff-removed-bg); color: var(--app-text-muted); border-radius: 3px; }
  del + ins { margin-left: 3px; }
  .gap { display: block; margin: 12px 0; color: var(--app-text-muted); text-align: center; user-select: none; }

  @media (max-width: 480px) {
    .head, .under { grid-template-columns: minmax(0, 1fr); justify-items: start; }
    .under label { justify-self: start; }
    /* The name and who changed it, then the button. */
    .head h3 { order: -2; }
    .head .in { order: -1; }
  }
</style>
