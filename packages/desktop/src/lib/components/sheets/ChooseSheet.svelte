<script lang="ts">
  /**
   * ChooseSheet — "3 to choose": you and someone online changed the same
   * sentence or picture, and the author picks what to keep, in the prose
   * (ChoosePlaces), inside the SyncSheet.
   *
   * The picks are the host's (`bind:picks`): they last across closing the
   * sheet and restarts. The one primary applies them once every place has
   * an answer; its words stay the same while the author answers. On failure
   * the reason stays in the footer. Until the files are read the sheet says
   * so (and, when the read failed, offers it again): never an empty sheet.
   *
   * PWA-clean (§8): api.* routes only.
   */
  import SyncSheet from "#lib/components/SyncSheet.svelte";
  import ChoosePlaces from "#lib/components/sheets/ChoosePlaces.svelte";
  import type { ReviewFile } from "#lib/api.ts";
  import { friendlyHostError, unwrapRouteError } from "#lib/errors.ts";
  import { left, whoElse, type Picks } from "#lib/routes/review-picks.ts";

  let {
    projectDir,
    files,
    picks = $bindable(),
    fileName,
    sends,
    reading = false,
    failed = false,
    onRetry,
    onApply,
    onClose,
  }: {
    projectDir: string;
    /** Only the files with something to choose (`clash` set). */
    files: ReviewFile[];
    /** What the author picked; the host keeps it for the book, across closing the sheet and restarts. */
    picks: Picks;
    /** What the author calls a file: a chapter's title, else its file name. */
    fileName: (path: string) => string;
    /** Sending automatically: applying also sends. */
    sends: boolean;
    /** The files are still being compared with the online copy. */
    reading?: boolean;
    /** Comparing them failed. */
    failed?: boolean;
    /** Compare them again. */
    onRetry?: () => void;
    /** Apply the picks. Throws Error(message) on failure (shown in the footer); the host closes the sheet on success. */
    onApply: () => Promise<void>;
    onClose: () => void;
  } = $props();

  const chapters = $derived(files.length);
  const total = $derived(files.reduce((n, f) => n + (f.clash || 1), 0));
  const remaining = $derived(left(files, picks));
  const who = $derived(whoElse(files));

  const what = $derived(chapters === 1 ? fileName(files[0]!.path) : `${total} places`);
  const title = $derived(reading || failed ? "Choose what to keep" : !files.length ? "Nothing left to choose" : `You and ${who ?? "someone online"} both changed ${what}`);
  /** What happens to what is kept: sent at once, or with the next send. */
  const note = $derived.by(() => {
    if (!files.length) return undefined;
    const gets = who && who !== "others" ? `${who} gets` : "Everyone gets";
    return sends ? `${gets} what you keep.` : `${gets} what you keep when you send.`;
  });

  let running = $state(false);
  let error = $state<string | null>(null);
  async function apply(): Promise<void> {
    if (running || remaining > 0) return;
    running = true;
    error = null;
    try {
      await onApply();
    } catch (e) {
      error = friendlyHostError(unwrapRouteError(e instanceof Error ? e.message : String(e)));
    } finally {
      running = false;
    }
  }
</script>

<SyncSheet {title} {note} {onClose} footerNote={files.length ? (remaining > 0 ? `${remaining} left` : "") : undefined}>
  {#if reading || failed}
    <p class="quiet-line" role="status">
      {#if failed}Couldn't compare your book with the online copy. <button type="button" class="text-btn" onclick={onRetry}>Try again</button>
      {:else}Reading what changed…{/if}
    </p>
  {:else}
    <ChoosePlaces {projectDir} {files} bind:picks {fileName} disabled={running} />
  {/if}

  {#snippet actions()}
    {#if error}<span class="error" role="alert">{error}</span>{/if}
    {#if files.length}
      <!-- One label while the author answers ("Apply 3 choices": the places), so it never changes width. -->
      <button type="button" class="app-btn app-btn-primary apply" disabled={remaining > 0 || running} onclick={() => void apply()}>
        {running ? (sends ? "Sending…" : "Applying…") : `Apply ${total} ${total === 1 ? "choice" : "choices"}`}
      </button>
    {/if}
  {/snippet}
</SyncSheet>

<style>
  p { margin: 0; }
  .quiet-line { font-size: 14px; color: var(--app-text-secondary); }
  .apply { min-width: 136px; }
  .text-btn { padding: 0; border: 0; background: none; font: inherit; color: var(--app-link); cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
  .text-btn:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: 1px; }
  .error { align-self: center; max-width: 360px; font-size: 13px; line-height: 1.4; color: var(--app-error-text); }
</style>
