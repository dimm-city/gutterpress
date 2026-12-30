<script lang="ts">
  /**
   * DraftReview — Bring in, inside the sync sheet (DraftsSheet): what another
   * draft has that the open one has not (ReviewFiles, a tick per chapter), and
   * the one button that brings the ticked chapters in. Where both drafts
   * changed the same sentence or picture, those places come first, in the same
   * sheet (ChoosePlaces, the drafts' names as its sides), and "Bring in" waits
   * until each has an answer. The other draft stays as it is.
   *
   * `switchFirst`: the author asked to bring the open draft into another one
   * (the Main draft). Drafts are brought into the open draft, so the sheet
   * offers the switch first; after it, the same sheet brings the draft they
   * came from in.
   *
   * PWA-clean (§8): api.* routes only.
   */
  import { onMount } from "svelte";
  import SyncSheet from "#lib/components/SyncSheet.svelte";
  import ChoosePlaces from "#lib/components/sheets/ChoosePlaces.svelte";
  import ReviewFiles from "#lib/components/ReviewFiles.svelte";
  import ReviewOne from "#lib/components/ReviewOne.svelte";
  import { api, type OtherSide, type ReviewFile } from "#lib/api.ts";
  import { friendlyHostError, unwrapRouteError } from "#lib/errors.ts";
  import * as onlineCopy from "#lib/routes/online-copy-cache.ts";
  import * as view from "#lib/routes/online-view-cache.ts";
  import { choicesFrom, kept, left, type Picks } from "#lib/routes/review-picks.ts";

  let {
    projectDir,
    side: first,
    switchFirst = null,
    current,
    label,
    fileName,
    beforeChange,
    onChanged,
    readNames,
    onBack,
    onClose,
  }: {
    projectDir: string;
    /** The draft to bring in (ignored with `switchFirst`: the open draft is brought in after the switch). */
    side: OtherSide;
    /** Bring the open draft into this one: switch to it first. */
    switchFirst?: string | null;
    /** The open draft's stored name. */
    current: string;
    /** A draft's name as the author reads it. */
    label: (name: string) => string;
    fileName: (path: string) => string;
    /** Save what is still in the editor first; false: the author said no, or it failed. */
    beforeChange: () => Promise<boolean>;
    /** The book's files changed under the editor. */
    onChanged: (dir: string) => void;
    /** The files about to be named: the host reads their titles. */
    readNames?: (paths: string[]) => void;
    /** Back to the drafts. */
    onBack: () => void;
    onClose: () => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  let side = $state<OtherSide>(switchFirst ? { draft: current } : first);
  // svelte-ignore state_referenced_locally
  let into = $state(switchFirst ?? current);
  /** Before the switch to the draft it goes into. */
  // svelte-ignore state_referenced_locally
  let preview = $state(!!switchFirst);

  const sideName = $derived(label(side.draft ?? "main"));
  const intoName = $derived(label(into));
  let files = $state<ReviewFile[] | null>(null);
  // svelte-ignore state_referenced_locally
  let picks = $state<Picks>(view.picks(projectDir, side.draft));
  const keepPicks = (p: Picks): void => view.keepPicks(projectDir, (picks = p), side.draft);
  let working = $state<string | null>(null);
  let error = $state<string | null>(null);
  let done = $state(false);
  /** The chapter opened from the list. */
  let opened = $state<string | null>(null);
  const one = $derived(files?.find((f) => f.path === opened));

  const clashing = $derived((files ?? []).filter((f) => f.clash !== undefined));
  const toChoose = $derived(left(clashing, picks));
  /** The chapters that come in: a file kept as the open draft has it does not. */
  const coming = $derived((files ?? []).filter((f) => f.theirs && kept(f, picks).some((k) => k !== "mine")).length);
  const offered = $derived((files ?? []).some((f) => f.theirs));

  const message = (e: unknown): string => friendlyHostError(unwrapRouteError(e instanceof Error ? e.message : String(e)));

  async function load(): Promise<void> {
    error = null;
    try {
      files = await api.vcs.reviewDraft(projectDir, side);
      readNames?.(files.map((f) => f.path));
    } catch (e) {
      error = message(e);
    }
  }
  onMount(() => {
    if (!preview) void load();
  });

  async function run(what: string, step: () => Promise<unknown>): Promise<void> {
    if (working) return;
    working = what;
    error = null;
    try {
      await step();
    } catch (e) {
      error = message(e);
    } finally {
      working = null;
    }
  }

  /** Switch to the draft it goes into; the draft the author came from is then the one brought in. */
  const switchNow = () =>
    run(`Switching to ${intoName}…`, async () => {
      const from = current;
      if (!(await beforeChange())) return;
      await api.vcs.switchBranch(projectDir, into);
      await onlineCopy.refresh(projectDir, { network: false });
      onlineCopy.dropVersionsPage(projectDir);
      onChanged(projectDir);
      side = { draft: from };
      picks = view.picks(projectDir, side.draft);
      preview = false;
      files = null;
      await load();
    });

  /** Bring it in with what was picked; throws, with nothing changed, when it can't. */
  async function bringInNow(): Promise<void> {
    if (!(await beforeChange())) return;
    const result = await api.vcs.bringInDraft(projectDir, side, choicesFrom(files ?? [], picks));
    if (result.status === "done") {
      done = true;
      keepPicks({});
      await onlineCopy.refresh(projectDir, { network: false });
      onlineCopy.dropVersionsPage(projectDir);
      onChanged(projectDir);
      return;
    }
    await load();
    throw new Error("Something changed while you were choosing. Look at the chapters again.");
  }
  const bringIn = () => run("Bringing in…", bringInNow);

  const title = $derived(done ? `${sideName} is in ${intoName}` : `Bring into ${intoName}`);
  const note = $derived(
    done ? "You can undo this in Version history."
    : files?.length === 0 ? `${intoName} already has everything in ${sideName}.`
    : undefined,
  );
  const footerNote = $derived(
    error ?? (done || preview ? "" : toChoose > 0 ? `${toChoose} left` : offered ? `Unticked changes stay in ${sideName}.` : ""),
  );
</script>

<SyncSheet {title} {note} {onClose} {onBack} backLabel="All drafts" {footerNote}>
  {#if one}
    {#key `${one.path} ${one.ids.mine} ${one.ids.theirs}`}
      <ReviewOne {projectDir} file={one} other={side} bind:picks={() => picks, keepPicks} disabled={!!working} onBack={() => (opened = null)} {fileName} now={Date.now()} />
    {/key}
  {:else if preview}
    <p class="lead">{intoName} opens, and you tick what comes in from {sideName}. {sideName} stays as it is.</p>
  {:else if !files}
    {#if !error}<p class="muted">Comparing with {sideName}…</p>{/if}
  {:else if !done && files.length}
    <div class="bring">
      {#if clashing.length}
        <!-- Read again (remounted) when a file's two versions change: never a pick on old text. -->
        {#key clashing.map((f) => `${f.path} ${f.ids.mine} ${f.ids.theirs}`).join()}
          <ChoosePlaces {projectDir} files={clashing} bind:picks={() => picks, keepPicks} {fileName} other={side} draftNames={{ mine: intoName, other: sideName }} disabled={!!working} />
        {/key}
      {/if}
      <ReviewFiles {files} other={side} bind:picks={() => picks, keepPicks} disabled={!!working} onOpen={(f) => (opened = f.path)} {fileName} />
    </div>
  {/if}

  {#snippet actions()}
    {#if done}
      <button type="button" class="app-btn app-btn-ghost" onclick={onBack}>All drafts</button>
    {:else if preview}
      <button type="button" class="app-btn app-btn-primary" onclick={() => void switchNow()} disabled={!!working}>{working ?? `Switch to ${intoName}`}</button>
    {:else if files?.length !== 0}
      <button type="button" class="app-btn app-btn-primary" onclick={() => void bringIn()} disabled={!!working || !files || toChoose > 0 || (coming === 0 && !clashing.length)}>
        {working ?? "Bring in"}
      </button>
    {/if}
  {/snippet}
</SyncSheet>

<style>
  p { margin: 0; }
  .muted { padding: 8px 0; color: var(--app-text-muted); }
  .lead { padding: 4px 0; color: var(--app-text-secondary); }
  .bring { display: flex; flex-direction: column; gap: 32px; }
</style>
