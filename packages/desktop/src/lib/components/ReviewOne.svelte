<script lang="ts">
  /**
   * ReviewOne — one file that differs, in place of the list (ReviewFiles): who
   * changed it, what can be done with it, and the chapter as it will read, as
   * prose, with the words that change marked the way the Choose sheet marks them
   * (new words tinted, words that go struck through), or each side's picture.
   *
   * With `onBack` it draws its own back control and title (Drafts → Bring in);
   * without, whatever frames it does (the By-hand sheet's header).
   *
   * PWA-clean (§8): api.* routes only.
   */
  import { onMount, tick } from "svelte";
  import Icon from "#lib/components/Icon.svelte";
  import Segmented from "#lib/components/Segmented.svelte";
  import { api, type OtherSide, type ReviewFile } from "#lib/api.ts";
  import { trackedChanges, type TrackedRun } from "#lib/editor/tracked-changes.ts";
  import { proseBlocks } from "#lib/editor/two-versions.ts";
  import { friendlyHostError, unwrapRouteError } from "#lib/errors.ts";
  import { keepOptions, keptWhole, pick, type Picks } from "#lib/routes/review-picks.ts";
  import { whoChanged } from "#lib/routes/version-timeline.ts";

  let {
    projectDir,
    file,
    other = {},
    picks = $bindable(),
    disabled = false,
    onBack,
    onUndo,
    fileName,
    now,
  }: {
    projectDir: string;
    file: ReviewFile;
    /** Another draft; without it, the online copy. */
    other?: OtherSide;
    picks: Picks;
    disabled?: boolean;
    /** Back to the list: draws a back control and the title. Without it, the frame around has both. */
    onBack?: () => void;
    /** Undo the author's changes to these files. */
    onUndo?: (files: ReviewFile[]) => void;
    fileName: (path: string) => string;
    now: number;
  } = $props();

  const name = $derived(fileName(file.path));
  const isCss = $derived(/\.css$/i.test(file.path));
  /** Each side as the author says it. */
  const names = $derived({
    mine: other.draft ? "This draft’s" : "Yours",
    online: other.draft ? "The other draft’s" : file.theirs?.author ? `${file.theirs.author}’s` : "Online",
    both: "Combined",
  });

  let texts = $state<{ mine: string; theirs: string; combined?: string } | null>(null);
  let failed = $state<string | null>(null);
  let titleEl = $state<HTMLElement>();
  /** Undo asked once: the author's changes go, and nothing brings them back. */
  let asking = $state(false);

  const pictures = $derived(file.text ? [] : (["mine", "theirs"] as const).filter((side) => file.ids[side]).map((side) => ({ name: names[side === "mine" ? "mine" : "online"], src: api.vcs.reviewPictureUrl(projectDir, file.path, side, file.ids[side]!, other) })));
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
  /** What can be kept of a file both sides changed, the combined one first. */
  const wholeOptions = $derived(
    keepOptions(file)
      .filter((k): k is keyof typeof names => typeof k === "string")
      .sort((a, b) => Number(b === "both") - Number(a === "both"))
      .map((id) => ({ id, label: names[id] })),
  );
  /** The chapter as a reader sees it; its first heading is the title above, so it is not said twice. */
  const blocks = $derived.by(() => {
    const all = proseBlocks(tracked);
    const first = all[0];
    return first?.heading && first.runs.every((r) => r.kind === "same") && first.runs.map((r) => r.text).join("").trim() === name ? all.slice(1) : all;
  });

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

  let headEl = $state<HTMLElement>();
  /** Ask, or stop asking; focus stays on the row (Cancel first, so Enter loses nothing). */
  async function ask(on: boolean): Promise<void> {
    asking = on;
    await tick();
    headEl?.querySelector<HTMLElement>(on ? ".keep" : ".act button")?.focus();
  }
  function undo(): void {
    asking = false;
    onUndo?.([file]);
    onBack?.();
  }
</script>

<section class="one" aria-labelledby={onBack ? "review-one-title" : undefined} aria-label={onBack ? undefined : name}>
  {#if onBack}
    <button class="back" onclick={onBack}><Icon name="chevron-left" size={16} />All changes</button>
    <h3 id="review-one-title" bind:this={titleEl} tabindex="-1">{name}</h3>
  {/if}
  <!-- Undo asks in place of the line it sits on, so nothing below moves. -->
  {#if asking}
    <div class="head ask" bind:this={headEl} role="group" aria-label="Undo your changes to {name}">
      <p>Your changes will be lost.</p>
      <div class="act">
        <!-- Cancel where Undo was: a second click there loses nothing. -->
        <button class="app-btn app-btn-ghost lose" onclick={undo} {disabled}>Undo changes</button>
        <button class="app-btn app-btn-ghost keep" onclick={() => void ask(false)} {disabled}>Cancel</button>
      </div>
    </div>
  {:else}
    <div class="head" bind:this={headEl}>
      <!-- Who changed it, plainly: no time, and not the note saved with it. -->
      <p class="in">{whoChanged(other.draft ? undefined : file.mine, file.theirs && { ...file.theirs, at: undefined, message: undefined }, now)}</p>
      {#if !failed}
        <div class="act">
          {#if !file.theirs && onUndo}
            <button class="app-btn app-btn-ghost" onclick={() => void ask(true)} {disabled}>Undo</button>
          {:else if !file.mine}
            <label class="take"><input type="checkbox" checked={!leftOut} {disabled} onchange={() => (picks = pick(picks, file, leftOut ? "both" : "mine"))} />Take it</label>
          {:else if file.theirs}
            <Segmented
              label="What to keep of {name}"
              value={typeof whole === "string" ? whole : null}
              options={wholeOptions}
              {disabled}
              onpick={(k) => (picks = pick(picks, file, k))}
            />
          {/if}
        </div>
      {/if}
    </div>
  {/if}
  {#if failed}
    <p class="error" role="alert">Couldn't open this file. {failed} <button class="app-btn app-btn-ghost" onclick={() => void load()}>Try again</button></p>
  {:else if !file.text}
    <div class="sides">
      {#each pictures as p (p.name)}
        <figure><figcaption>{p.name}</figcaption><img src={p.src} alt="{name}, {p.name}" /></figure>
      {/each}
    </div>
  {:else if isCss}
    <!-- One line: whitespace between runs would be text. -->
    <div class="page mono" class:out={leftOut}>{#each tracked as run}{#if run.kind === "gone"}<del>{run.text}</del>{:else if run.kind === "new"}<ins>{run.text}</ins>{:else if run.kind === "gap"}<span class="gap"><Icon name="more-horizontal" size={18} /></span>{:else}{run.text}{/if}{/each}</div>
  {:else}
    <div class="page" class:out={leftOut}>
      {#each blocks as b, i (i)}
        {#if b.gap}
          <div class="gap" aria-label="Unchanged text left out"><Icon name="more-horizontal" size={18} /></div>
        {:else}
          <svelte:element this={b.heading ? "h4" : "p"}>{#each b.runs as run}{#if run.kind === "gone"}<del>{run.text}</del>{:else if run.kind === "new"}<ins>{run.text}</ins>{:else}{run.text}{/if}{/each}</svelte:element>
        {/if}
      {/each}
    </div>
  {/if}
</section>

<style>
  .one { display: flex; flex-direction: column; gap: 24px; }
  p { margin: 0; }

  /* Back: quiet, the size of the text around it. `.one .back` twice: Book setup styles every button. */
  .one .back.back { align-self: flex-start; gap: 4px; margin-left: -6px; padding: 4px 8px 4px 4px; border: 0; border-radius: 6px; background: none; color: var(--app-text-secondary); font-size: 13px; }
  .one .back.back:hover { background: var(--app-control-hover-bg); color: var(--app-text); }

  .head { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 16px; min-height: 32px; }
  h3 { margin: 0; font-size: 22px; font-weight: 600; line-height: 1.3; letter-spacing: -0.2px; color: var(--app-text); outline: none; overflow-wrap: anywhere; }
  h3 + .head { margin-top: -16px; }
  .act { display: flex; gap: 8px; margin-left: auto; }
  .act .app-btn, .ask .app-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 32px; }
  .in { flex: 1 1 auto; min-width: 0; font-size: 14px; color: var(--app-text-secondary); }
  .take { display: inline-flex; align-items: center; gap: 8px; min-height: 32px; font-size: 14px; color: var(--app-text); cursor: pointer; }
  .take input { width: 18px; height: 18px; margin: 0; accent-color: var(--app-accent); cursor: pointer; }
  .take input:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: 2px; }
  /* Asked once, beside what it undoes; the button that loses work says so in the error colour. */
  .ask p { flex: 1 1 auto; font-size: 14px; color: var(--app-text); }
  .ask .lose { color: var(--app-error-text); border-color: var(--app-error-border); }
  .ask .lose:not(:disabled):hover { background: var(--app-error-bg); color: var(--app-error-text); }

  /* The chapter, set as prose: the reading size and measure, on the page itself. */
  .page { max-width: 70ch; font-family: Charter, "Bitstream Charter", Georgia, serif; font-size: 16px; line-height: 1.6; color: var(--app-text); overflow-wrap: anywhere; }
  .page p, .page h4 { margin: 0 0 1em; }
  .page h4 { font-size: 20px; font-weight: 600; line-height: 1.3; }
  .page h4:not(:first-child) { margin-top: 1.4em; }
  .page.mono { max-width: none; font-family: var(--app-font-mono); font-size: 13px; white-space: pre-wrap; }
  .page.out { opacity: 0.55; }
  /* The one difference style (the Choose sheet, the two versions panel): a tan tint on what is new, strong enough to see on
     the page's grey; what goes is struck through, so it still reads without colour. */
  ins { background: color-mix(in srgb, var(--app-warning-border) 55%, var(--app-warning-bg)); color: inherit; text-decoration: none; border-radius: 3px; }
  del { color: var(--app-text-muted); text-decoration: line-through; }
  del + ins { margin-left: 0.25em; }
  .page.out ins { background: none; }
  .gap { display: flex; justify-content: center; margin: 0 0 1em; color: var(--app-text-muted); user-select: none; }
  .page.mono .gap { display: block; margin: 12px 0; text-align: center; }

  .sides { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); gap: 24px; }
  figure { display: flex; flex-direction: column; gap: 8px; min-width: 0; margin: 0; }
  figcaption { font-size: 13px; color: var(--app-text-secondary); }
  figure img { width: 100%; max-height: 50vh; object-fit: contain; object-position: left top; }

</style>
