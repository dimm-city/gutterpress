<script lang="ts">
  /**
   * DraftReview — Book setup → Drafts → Bring in: what another draft has that
   * the open one has not, by name (ReviewFiles), and the one button that
   * brings it in. Where both drafts changed the same passage it asks first, one
   * question at a time (ReviewOne). The other draft stays as it is.
   *
   * PWA-clean (§8): api.* routes only.
   */
  import { onMount, tick } from "svelte";
  import Icon from "#lib/components/Icon.svelte";
  import ReviewFiles from "#lib/components/ReviewFiles.svelte";
  import ReviewOne from "#lib/components/ReviewOne.svelte";
  import { api, type OtherSide, type ReviewFile } from "#lib/api.ts";
  import { friendlyHostError, unwrapRouteError } from "#lib/errors.ts";
  import * as view from "#lib/routes/online-view-cache.ts";
  import { choicesFrom, kept, showing, undecided, type Opened, type Picks } from "#lib/routes/review-picks.ts";

  let {
    projectDir,
    other,
    name,
    openName,
    fileName,
    beforeChange,
    onChanged,
    onBack,
  }: {
    projectDir: string;
    /** The draft to bring in. */
    other: OtherSide;
    /** What it is called, and what the open draft is called. */
    name: string;
    openName: string;
    /** What the author calls a file: a chapter's title, else its file name. */
    fileName: (path: string) => string;
    /** Save what is still in the editor first; false: the author said no, or it failed. */
    beforeChange?: () => Promise<boolean>;
    /** The book's files changed. */
    onChanged?: () => void;
    /** Back to the list of drafts. */
    onBack: () => void;
  } = $props();

  let files = $state<ReviewFile[] | null>(null);
  // svelte-ignore state_referenced_locally
  let picks = $state<Picks>(view.picks(projectDir, other.draft));
  let working = $state(false);
  let error = $state<string | null>(null);
  let done = $state<string | null>(null);
  let titleEl = $state<HTMLElement>();

  const toChoose = $derived(undecided(files ?? [], picks));
  /** What comes in: a file kept as this draft has it does not. */
  const coming = $derived((files ?? []).filter((f) => kept(f, picks).some((k) => k !== "mine")).length);
  /** A draft's name inside a sentence. */
  const said = (n: string): string => (n === "Main draft" ? n : `“${n}”`);
  const title = $derived(
    !files ? `Comparing with ${said(name)}…`
    : done ? `${said(name)} is in ${said(openName)}`
    : files.length === 0 ? `Nothing new in ${said(name)}`
    : `Bring ${said(name)} into ${said(openName)}`,
  );

  /** The file opened from the list. */
  let opened = $state<Opened | null>(null);
  /** "All changes" was chosen over a question: it is asked again from the button. */
  let later = $state(false);
  const one = $derived(showing(files ?? [], picks, opened, !later && !working));
  function open(at: Opened | null): void {
    opened = at;
    later = !at;
  }

  async function load(): Promise<void> {
    files = await api.vcs.reviewDraft(projectDir, other);
  }

  /** Run one step here, saying plainly what went wrong; focus goes to the title, which says what is true now. */
  async function run(step: () => Promise<unknown>): Promise<void> {
    if (working) return;
    working = true;
    error = null;
    try {
      await step();
    } catch (e) {
      error = friendlyHostError(unwrapRouteError(e instanceof Error ? e.message : String(e)));
    }
    working = false;
    await tick();
    titleEl?.focus();
  }
  onMount(() => void run(load));

  const bringIn = () =>
    run(async () => {
      if (beforeChange && !(await beforeChange())) return;
      const result = await api.vcs.bringInDraft(projectDir, other, choicesFrom(files ?? [], picks));
      if (result.status === "done") {
        done = `Version history has ${said(openName)} as it was before.`;
        onChanged?.();
      } else {
        error = "Something changed while you were choosing. Look at the files again.";
      }
      await load();
    });
</script>

{#if one}
  {#key `${one.file.path} ${one.file.ids.mine} ${one.file.ids.theirs}`}
    <ReviewOne {projectDir} files={files ?? []} at={one} {other} otherName={name} bind:picks={() => picks, (p) => view.keepPicks(projectDir, (picks = p), other.draft)} disabled={working} onOpen={open} {fileName} now={Date.now()} />
  {/key}
{:else}
  <section class="draft-review" aria-labelledby="draft-review-title">
    <button class="link back" onclick={onBack}><Icon name="chevron-left" size={14} /> All drafts</button>
    <div class="head">
      <h3 id="draft-review-title" bind:this={titleEl} tabindex="-1">
        {#if done}<span class="ok"><Icon name="circle-check" size={20} /></span>{/if}
        {title}
      </h3>
      {#if toChoose > 0}
        <button class="app-btn-primary" onclick={() => (later = false)} disabled={working}>Choose</button>
      {:else if files?.length && !done}
        <button class="app-btn-primary" onclick={() => void bringIn()} disabled={working || coming === 0}>{working ? "Bringing it in…" : "Bring in"}</button>
      {/if}
      {#if done}<p role="status">{done}</p>{/if}
    </div>
    {#if error}<p class="error" role="alert">{error} {#if !files}<button class="ghost small" onclick={() => void run(load)}>Try again</button>{/if}</p>{/if}
    {#if files && !done}
      <ReviewFiles {files} {other} bind:picks={() => picks, (p) => view.keepPicks(projectDir, (picks = p), other.draft)} disabled={working} onOpen={open} {fileName} />
    {/if}
  </section>
{/if}

<style>
  @import "../styles/config-section-shared.css";

  .draft-review { display: flex; flex-direction: column; gap: 20px; font-size: 14px; line-height: 1.45; }
  .back { align-self: flex-start; }
  .head { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 6px 16px; min-height: 36px; }
  .head p { grid-column: 1 / -1; }
  h3 { display: flex; align-items: center; gap: 10px; margin: 0; font-size: 22px; font-weight: 600; line-height: 1.3; letter-spacing: -0.2px; color: var(--app-text); outline: none; overflow-wrap: anywhere; }
  h3 span { display: inline-flex; }
  p { margin: 0; }
  .ok { color: var(--app-success-text); }

  @media (max-width: 480px) {
    .head { grid-template-columns: minmax(0, 1fr); justify-items: start; }
  }
</style>
