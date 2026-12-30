<script lang="ts">
  /**
   * ByHandSheet — sending by hand with something waiting ("3 not sent", "2 to
   * get"): what goes and what comes in (ReviewFiles), with Send and get and
   * Get only. A chapter opens in the sheet (ReviewOne), the sheet's back
   * control returning to the list; its own changes are undone there.
   *
   * PWA-clean (§8): api.* routes only.
   */
  import { tick } from "svelte";
  import SyncSheet from "#lib/components/SyncSheet.svelte";
  import ReviewFiles from "#lib/components/ReviewFiles.svelte";
  import ReviewOne from "#lib/components/ReviewOne.svelte";
  import type { OnlineReview, ReviewFile } from "#lib/api.ts";
  import { changedTheSame, left, reviewGroups, type Picks } from "#lib/routes/review-picks.ts";

  let {
    projectDir,
    review,
    picks = $bindable(),
    fileName,
    now,
    busy = null,
    onSend,
    onGetOnly,
    onUndo,
    onChoose,
    onClose,
  }: {
    projectDir: string;
    /** This draft beside its online copy, by file (with `reason` when it couldn't be checked just now); null while first read. */
    review: OnlineReview | null;
    /** What the author ticked (Coming in) and picked; the host keeps it for the book. */
    picks: Picks;
    fileName: (path: string) => string;
    /** The clock (ms), for who changed a file. */
    now: number;
    /** Which pass is running. */
    busy?: "get" | "send" | null;
    /** Send and get: the full pass, with the picks. Throws Error(message) when it fails (said in the sheet). */
    onSend: () => Promise<void>;
    /** Get only: take what comes in (with the picks), send nothing. Throws as onSend does. */
    onGetOnly: () => Promise<void>;
    /** Undo the author's changes to these files (saves the editor first). Resolves with what to say, or null when the author said no. */
    onUndo: (files: ReviewFile[]) => Promise<string | null>;
    /** Something to choose came up: open the Choose sheet. */
    onChoose: () => void;
    onClose: () => void;
  } = $props();

  const files = $derived(review?.files ?? []);
  const groups = $derived(reviewGroups(files));
  const going = $derived(groups.mine.length);
  const coming = $derived(groups.both.length + groups.theirs.length);
  /** A sentence both changed: nothing goes or comes until the author chooses. */
  const toChoose = $derived(left(groups.clash, picks));
  /** This draft was never sent: all of it goes. */
  const unsent = $derived(review?.files === null);
  const nothing = $derived(!!review && !unsent && !files.length);

  /** The chapter open in place of the list; a file no longer waiting closes it. */
  let opened = $state<string | null>(null);
  const one = $derived(opened ? files.find((f) => f.path === opened) : undefined);

  /** What runs from here, at once (the host's busy follows): one pass at a time, never twice. */
  let running = $state<"get" | "send" | "undo" | null>(null);
  const working = $derived(running ?? busy);
  /** What the last action did, or why it couldn't. */
  let said = $state<string | null>(null);
  let failed = $state<string | null>(null);

  const title = $derived(
    one ? fileName(one.path)
    : unsent ? "Not sent"
    : nothing ? "Everything is sent"
    : going && !coming ? `${going} not sent`
    : coming && !going ? `${coming} to get`
    : "Changes to send and get",
  );

  let body = $state<HTMLElement>();
  /** Focus where the author is: the back control in a chapter, its row back on the list. */
  async function show(path: string | null): Promise<void> {
    const was = opened;
    if (path) said = failed = null;
    opened = path;
    await tick();
    const sheet = body?.closest(".side-sheet");
    const to = path ? sheet?.querySelector<HTMLElement>(".sheet-head button") : was ? body?.querySelector<HTMLElement>(`button.file[data-path="${CSS.escape(was)}"]`) : null;
    to?.focus();
  }

  async function run(kind: "get" | "send" | "undo", work: () => Promise<string | null | void>): Promise<void> {
    if (working) return;
    running = kind;
    said = failed = null;
    try {
      said = (await work()) || null;
    } catch (e) {
      failed = e instanceof Error ? e.message : String(e);
    } finally {
      running = null;
    }
  }

  const undo = (list: ReviewFile[]) =>
    run("undo", async () => {
      const done = await onUndo(list);
      if (done) await show(null);
      return done;
    });
</script>

<SyncSheet {title} {onClose} onBack={one ? () => void show(null) : undefined} backLabel="All changes"
  footerNote={nothing ? undefined : toChoose ? "Choose what to keep first." : ""} actions={nothing ? undefined : buttons}>
  <div class="by-hand" bind:this={body}>
    {#if failed}<p class="error" role="alert">{failed}</p>{:else if said}<p class="said" role="status">{said}</p>{/if}
    {#if one}
      {#key `${one.path} ${one.ids.mine} ${one.ids.theirs}`}
        <ReviewOne {projectDir} file={one} bind:picks disabled={!!working} onUndo={(list) => void undo(list)} {fileName} {now} />
      {/key}
    {:else if !review}
      <p class="quiet-line">Reading what changed…</p>
    {:else}
      {#if review.reason}<p class="quiet-line">Couldn't check the online copy just now.</p>{/if}
      {#if unsent}
        <p class="quiet-line">None of this draft is online yet. Sending puts all of it online.</p>
      {/if}
      {#if toChoose}<p class="clash">{changedTheSame(groups.clash)}.</p>{/if}
      <ReviewFiles {files} bind:picks disabled={!!working} onOpen={(f) => void show(f.path)} {fileName} />
    {/if}
  </div>
</SyncSheet>

{#snippet buttons()}
  {#if toChoose}
    <button type="button" class="app-btn app-btn-primary" onclick={onChoose}>Choose…</button>
  {:else}
    <button type="button" class="app-btn app-btn-ghost" disabled={!!working} onclick={() => void run("get", onGetOnly)}>{working === "get" ? "Getting…" : "Get only"}</button>
    <button type="button" class="app-btn app-btn-primary" disabled={!!working} onclick={() => void run("send", onSend)}>{working === "send" ? "Sending…" : "Send and get"}</button>
  {/if}
{/snippet}

<style>
  .by-hand { display: flex; flex-direction: column; gap: 16px; }
  p { margin: 0; }
  .quiet-line { font-size: 14px; color: var(--app-text-secondary); }
  .clash { font-size: 14px; color: var(--app-text); }
  .said { font-size: 14px; color: var(--app-text); }
  .error { font-size: 14px; color: var(--app-error-text); }
</style>
