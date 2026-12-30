<script lang="ts">
  /**
   * ProblemSheet — the indicator's error pill ("Not sent for 4 days", "Sign
   * in again", "Can't send", "Saving is paused", "Couldn't save", …), inside
   * the SyncSheet: a title by cause, one sentence with the cause and what is at
   * risk (`problemCopy`), and the one fix as the primary. When the book can't
   * send, "Waiting to go" names the chapters that are only here, in one line;
   * a name opens that chapter in the sheet, where its Undo asks first (the
   * only way to cancel changes). "Other fixes…" is a menu of the rest: Check
   * the connection, Sign in again, Repair…, and Start over… last. Each tool
   * is in one place only.
   *
   * Repair, Start over and Keep the files as they are ask first, in the sheet
   * itself (never a window over it).
   *
   * PWA-clean (§8): api.* routes only.
   */
  import { api, type ProjectRemoteDiagnosis, type ReviewFile, type UnfinishedSwitch } from "#lib/api.ts";
  import { friendlyHostError, unwrapRouteError } from "#lib/errors.ts";
  import { problemCopy, repairSetAsideText } from "#lib/routes/backup-card.ts";
  import SyncSheet from "#lib/components/SyncSheet.svelte";
  import GitHubConnect from "#lib/components/GitHubConnect.svelte";
  import GitServerForm from "#lib/components/GitServerForm.svelte";
  import Icon from "#lib/components/Icon.svelte";
  import ReviewOne from "#lib/components/ReviewOne.svelte";
  import SheetMenu, { type MenuItem } from "#lib/components/sheets/SheetMenu.svelte";
  import type { Picks } from "#lib/routes/review-picks.ts";
  import type { ProblemCause } from "#lib/save-status.ts";
  import type { SendResult } from "#lib/routes/sync-controller.svelte.ts";

  let {
    projectDir,
    cause,
    message = null,
    diag = null,
    github = false,
    lastSentAt = null,
    now,
    others = [],
    waiting = [],
    fileName,
    failingAgain = false,
    busy = false,
    unfinishedSwitch = null,
    onTryAgain,
    onSignedIn,
    onUndo,
    onCheckConnection,
    onRepair,
    onStartOver,
    onSave,
    onSaveVersion,
    onPutBack,
    onKeepAsIs,
    onClose,
  }: {
    projectDir: string;
    /** What is wrong (the indicator's cause). */
    cause: ProblemCause;
    /** The host's own words for it, when it gave any (a failed send's message, a failed save's reason). */
    message?: string | null;
    /** What the book's online copy is (for the sign-in forms: remoteHost, remoteUrl, tokenSettingsUrl); null before it is read. */
    diag?: ProjectRemoteDiagnosis | null;
    /** The online copy is on GitHub. */
    github?: boolean;
    /** When the book was last sent (ms), when known. */
    lastSentAt?: number | null;
    /** The clock (ms), ticking each minute. */
    now: number;
    /** The other people who write in this book, first names ("Grace"), for "Grace can't see them". */
    others?: string[];
    /** The chapters changed here and not sent ("Waiting to go"), once read. */
    waiting?: ReviewFile[];
    fileName: (path: string) => string;
    /** Two sends in a row failed: Repair… stands beside Try again. */
    failingAgain?: boolean;
    /** A send or get is running. */
    busy?: boolean;
    /** cause "switch-paused": what the host said about the switch. */
    unfinishedSwitch?: UnfinishedSwitch | null;
    /** Send now; resolves with how it went (the sheet says a failure; nothing toasts). */
    onTryAgain: () => Promise<SendResult>;
    /** A sign-in form succeeded: the host reads the online copy again and sends; resolves with how the send went. */
    onSignedIn: () => Promise<SendResult>;
    /** Undo the author's changes to these files (saves the editor first). Resolves with what to say, or null when the author said no. */
    onUndo: (files: ReviewFile[]) => Promise<string | null>;
    /** "Check the connection": whether the online copy answers, in plain words. */
    onCheckConnection: () => Promise<{ ok: boolean; message: string }>;
    /** Repair the online copy (ask first: repairSetAsideText + api.remote.previewRepair). Resolves with the safety folder, or null. */
    onRepair: () => Promise<string | null>;
    /** Start over from the online copy (ask first). The book closes when it is done. */
    onStartOver: () => Promise<void>;
    /** cause "save-failed": save again. */
    onSave: () => Promise<void>;
    /** cause "versions": save a version now. */
    onSaveVersion: () => Promise<void>;
    /** cause "switch-paused": put the book back; resolves true when it worked. */
    onPutBack: () => Promise<boolean>;
    /** cause "switch-paused": keep the files as they are (ask first). */
    onKeepAsIs: () => Promise<void>;
    onClose: () => void;
  } = $props();

  /** Chapters undone here, as they were (path and content): the list is not read again while the online copy can't be reached. */
  let undone = $state<string[]>([]);
  const left = $derived(waiting.filter((f) => !undone.includes(`${f.path} ${f.ids.mine}`)));
  /** The book can't send: the causes that put work at risk and that the online copy's fixes answer. */
  const sending = $derived(cause === "sign-in" || cause === "not-found" || cause === "failing" || cause === "offline");
  /** Why the last Try again here failed, in the host's words: the sentence says it, once. */
  let failure = $state<string | null>(null);
  const copy = $derived(
    problemCopy({
      cause,
      github,
      host: diag?.remoteHost,
      // A sign-in is saved for the online copy, so this one is "again".
      again: diag?.guidance === "ready-to-sync",
      message: cause === "switch-paused" ? (unfinishedSwitch?.message ?? message) : (failure ?? message),
      lastSentAt,
      now,
      waiting: left.length,
      others,
    }),
  );

  /** What is running: its button says so and the others wait. */
  let running = $state<"fix" | "repair" | "start-over" | "keep" | "check" | "undo" | null>(null);
  /** What the last action did, or why it failed, for the cause it was about (a new cause starts clean). */
  let said = $state<{ ok: boolean; text: string; cause: ProblemCause } | null>(null);
  const shownSaid = $derived(said?.cause === cause ? said : null);
  /** Where the last repair put the old history, for "Show in folder". */
  let repairFolder = $state<string | null>(null);
  /** The sign-in form is showing (the fix for a sign-in, or "Sign in again" from Other fixes). */
  let signingIn = $state(false);
  /** The step that asks first is showing in place of the sheet's content. */
  let asking = $state<"repair" | "start-over" | "keep-as-is" | null>(null);
  /** "Other fixes…" is open, under its button. */
  let fixesButton = $state<HTMLButtonElement | null>(null);
  let fixesOpen = $state(false);
  let checked = $state<{ ok: boolean; message: string } | null>(null);
  /** The waiting chapter open in the sheet (its Undo is there). */
  let opened = $state<string | null>(null);
  const one = $derived(opened ? left.find((f) => f.path === opened) : undefined);
  /** A chapter opened here has nothing to pick: only Undo. */
  let noPicks = $state<Picks>({});
  let showAll = $state(false);
  /** What a repair would set aside (the host's preview, when it has one). */
  let setAside = $state<{ revisions: string[]; versions: number } | null>(null);
  let setAsideLoading = $state(false);
  let savedCopies = $state(0);
  /** The server form, when its button is the footer's primary. */
  let formBusy = $state(false);
  let formReady = $state(false);
  const formId = `problem-sign-in-${Math.random().toString(36).slice(2)}`;

  const stopped = $derived(!!running || busy);
  /** A server other than GitHub signs in with its own form, in the body: its button is the footer's primary. */
  const serverForm = $derived(!github && !!diag?.remoteHost && (cause === "sign-in" || signingIn));
  const FEW = 6;
  const shown = $derived(showAll ? left : left.slice(0, FEW));

  /** Run one action: what it says, or its failure in plain words. */
  async function act(what: NonNullable<typeof running>, run: () => Promise<{ ok: boolean; text: string } | null>): Promise<void> {
    if (running) return;
    running = what;
    said = null;
    repairFolder = null;
    const about = cause;
    try {
      const r = await run();
      said = r && { ...r, cause: about };
    } catch (e) {
      said = { ok: false, text: friendlyHostError(unwrapRouteError(e instanceof Error ? e.message : String(e))), cause: about };
    } finally {
      running = null;
    }
  }

  /** A send's result: the failure's own words go into the sentence above; the line under it only says it happened again. */
  function sent(r: SendResult, again: string): { ok: boolean; text: string } | null {
    if (r.done || r.choose) return null;
    failure = r.message ?? null;
    return { ok: false, text: again };
  }

  const tryAgain = () => act("fix", async () => sent(await onTryAgain(), "Still couldn't send."));

  function fix(): void {
    if (cause === "sign-in" && github) signingIn = true;
    else if (cause === "save-failed") void act("fix", async () => (await onSave(), null));
    else if (cause === "versions") void act("fix", async () => (await onSaveVersion(), null));
    else if (cause === "switch-paused") void act("fix", async () => ((await onPutBack()) ? null : { ok: false, text: "Still couldn't put the book back. Your files are unchanged." }));
    else void tryAgain();
  }

  const FIX_LABEL: Record<ProblemCause, string> = {
    "sign-in": "Sign in to GitHub",
    "not-found": "Try again",
    failing: "Try again",
    offline: "Try again",
    "save-failed": "Save again",
    versions: "Save a version",
    "switch-paused": "Put the book back",
  };
  const RUNNING_LABEL: Partial<Record<ProblemCause, string>> = { "save-failed": "Saving…", versions: "Saving…", "switch-paused": "Putting it back…" };
  // A sign-in without its form (the online copy not read yet) can still be tried again.
  const fixLabel = $derived(running === "fix" ? (RUNNING_LABEL[cause] ?? "Sending…") : busy && sending ? "Sending…" : cause === "sign-in" && !github ? "Try again" : FIX_LABEL[cause]);

  /** Signed in: the book sends at once, and the sheet says how that went. */
  function signedIn(): void {
    signingIn = false;
    void act("fix", async () => sent(await onSignedIn(), "Signed in, but sending still didn't work.") ?? { ok: true, text: "Signed in. Your work is sent." });
  }

  /** "Other fixes…": the tools that are not the fix above, Start over last. */
  const fixItems = $derived.by((): MenuItem[] => [
    { label: "Check the connection", run: () => void check(), disabled: stopped },
    ...(cause !== "sign-in" && !(cause === "not-found" && github) && diag?.remoteUrl ? [{ label: "Sign in again", run: () => (signingIn = true), disabled: stopped || signingIn }] : []),
    ...(!(cause === "failing" && failingAgain) ? [{ label: "Repair…", run: () => void askRepair(), disabled: stopped }] : []),
    { label: "Start over…", run: () => (asking = "start-over"), disabled: stopped, danger: true },
  ]);

  /** The repair step: says what would be set aside before anything happens. */
  async function askRepair(): Promise<void> {
    asking = "repair";
    setAside = null;
    savedCopies = 0;
    setAsideLoading = true;
    try {
      const r = await api.remote.previewRepair(projectDir);
      // `unreadable`: this computer's history couldn't be read, so no honest list: keep the generic wording.
      setAside = r?.unreadable ? null : (r?.setAside ?? null);
      savedCopies = r?.unreadable ? 0 : (r?.repairCopies ?? 0);
    } catch {
      setAside = null;
    } finally {
      setAsideLoading = false;
    }
  }

  function confirmAsked(): void {
    const what = asking;
    asking = null;
    if (what === "repair") {
      void act("repair", async () => {
        const folder = await onRepair();
        if (!folder) return null;
        repairFolder = folder;
        return { ok: true, text: "Repaired. Your old version history is kept in a safety folder outside your book." };
      });
    } else if (what === "start-over") void act("start-over", async () => (await onStartOver(), null));
    else if (what === "keep-as-is") void act("keep", async () => (await onKeepAsIs(), null));
  }

  const check = () =>
    act("check", async () => {
      checked = await onCheckConnection();
      return null;
    });

  /** Undo, from the chapter opened here (it asked first): back to the sheet, which says it was done. */
  const undo = (f: ReviewFile) =>
    act("undo", async () => {
      const text = await onUndo([f]);
      if (text) undone = [...undone, `${f.path} ${f.ids.mine}`];
      if (text) opened = null;
      return text ? { ok: true, text } : null;
    });

  /** A result appears in view, even under a long list. */
  const reveal = (node: HTMLElement) => node.scrollIntoView({ block: "nearest" });

  const ASK: Record<NonNullable<typeof asking>, { title: string; confirm: string }> = {
    repair: { title: "Repair the online copy?", confirm: "Repair" },
    "start-over": { title: "Start over from the online copy?", confirm: "Start over" },
    "keep-as-is": { title: "Keep the files as they are?", confirm: "Keep the files as they are" },
  };

  /** The safety folder a repair kept, in the file manager. */
  const showFolder = (folder: string): void => void api.remote.showRepairBackup(folder).catch(() => {});
</script>

{#if asking}
  {@const a = ASK[asking]}
  <SyncSheet title={a.title} {onClose}>
    {#if asking === "repair"}
      <p>Nothing you wrote is deleted. The online copy's history is downloaded again, then your files are saved as a new version and sent.</p>
      <p class:muted={setAsideLoading}>{setAsideLoading ? "Checking what is only on this computer…" : repairSetAsideText(setAside, savedCopies)}</p>
    {:else if asking === "start-over"}
      <p>Nothing you wrote is deleted: everything as it is now is copied to a safety folder first. Then the book is downloaded again from the online copy, with your files on top, and it closes.</p>
    {:else}
      <p>Your book stays exactly as it is now, which may mix files from two drafts. A copy is kept, so you can still restore.</p>
    {/if}
    {#snippet actions()}
      <button type="button" class="app-btn app-btn-ghost" onclick={() => (asking = null)}>Cancel</button>
      <button type="button" class="app-btn {asking === 'start-over' ? 'app-btn-ghost danger' : 'app-btn-primary'}" disabled={asking === "repair" && setAsideLoading} onclick={confirmAsked}>{a.confirm}</button>
    {/snippet}
  </SyncSheet>
{:else}
  <SyncSheet title={one ? fileName(one.path) : copy.title} {onClose} onBack={one ? () => (opened = null) : undefined} backLabel="Back" actions={one ? undefined : fixes}>
    {#if one}
      {#key `${one.path} ${one.ids.mine}`}
        <ReviewOne {projectDir} file={one} bind:picks={noPicks} disabled={stopped} onUndo={(list) => void undo(list[0]!)} {fileName} {now} />
      {/key}
    {:else}
      <p class="lead">{copy.text}</p>
      {#if sending && left.length}
        <p class="waiting">
          Waiting to go:
          {#each shown as f, i (f.path)}{i > 0 ? (i === shown.length - 1 && left.length <= shown.length ? " and " : ", ") : " "}<button type="button" class="name" title="See what changed in {fileName(f.path)}" onclick={() => (opened = f.path)}>{fileName(f.path)}</button>{/each}{#if left.length > shown.length}{" and "}<button type="button" class="name" onclick={() => (showAll = true)}>{left.length - shown.length} more</button>{/if}
        </p>
      {/if}
      {#if shownSaid}
        <p class="said" class:ok={shownSaid.ok} class:error={!shownSaid.ok} role={shownSaid.ok ? "status" : "alert"} use:reveal>
          {shownSaid.text}
          {#if repairFolder}{@const folder = repairFolder}<button type="button" class="link" onclick={() => showFolder(folder)}>Show in folder</button>{/if}
        </p>
      {/if}

      {#if serverForm && diag?.remoteHost}
        <div class="sign-in">
          <GitServerForm id={formId} external host={diag.remoteHost} tokenUrl={diag.tokenSettingsUrl} repoUrl={diag.remoteUrl} showTitle={false} takeFocus
            bind:busy={formBusy} bind:ready={formReady} onConnected={signedIn} />
        </div>
      {:else if signingIn && github}
        <div class="sign-in">
          <GitHubConnect primary={cause === "sign-in"} autoStart label="Sign in to GitHub" onConnected={signedIn} onCancel={() => (signingIn = false)} />
        </div>
      {/if}

      {#if sending}
        <button type="button" class="quiet" bind:this={fixesButton} aria-haspopup="menu" aria-expanded={fixesOpen} onclick={() => (fixesOpen = !fixesOpen)}>
          Other fixes… <Icon name="chevron-down" size={14} />
        </button>
        {#if checked}
          <p class="said" class:ok={checked.ok} class:error={!checked.ok} role="status" use:reveal>
            {checked.message}{#if !checked.ok && cause === "offline"}{" "}A network setting (a proxy or a firewall) can look like being offline.{/if}
          </p>
        {/if}
      {/if}
    {/if}
  </SyncSheet>
  {#if fixesOpen && fixesButton}
    <SheetMenu anchor={fixesButton} label="Other fixes" items={fixItems} onClose={(refocus) => { fixesOpen = false; if (refocus) fixesButton?.focus(); }} />
  {/if}
{/if}

{#snippet fixes()}
  {#if cause === "switch-paused"}
    <button type="button" class="app-btn app-btn-ghost" disabled={stopped} onclick={() => (asking = "keep-as-is")}>{running === "keep" ? "Keeping…" : "Keep the files as they are…"}</button>
  {:else if cause === "not-found" && github}
    <button type="button" class="app-btn app-btn-ghost" disabled={stopped || signingIn} onclick={() => (signingIn = true)}>Sign in again</button>
  {:else if cause === "failing" && failingAgain}
    <button type="button" class="app-btn app-btn-ghost" disabled={stopped} onclick={() => void askRepair()}>{running === "repair" ? "Repairing…" : "Repair…"}</button>
  {/if}
  {#if serverForm}
    {#if signingIn && cause !== "sign-in"}<button type="button" class="app-btn app-btn-ghost" onclick={() => (signingIn = false)}>Cancel</button>{/if}
    <button type="submit" form={formId} class="app-btn app-btn-primary" disabled={stopped || formBusy || !formReady}>{formBusy ? "Checking…" : running === "fix" ? "Sending…" : "Sign in"}</button>
  {:else if !(cause === "sign-in" && signingIn)}
    <button type="button" class="app-btn app-btn-primary" disabled={stopped} onclick={fix}>
      {#if cause === "sign-in" && github}<Icon name="github" size={14} />{/if}{fixLabel}
    </button>
  {/if}
{/snippet}

<style>
  p { margin: 0; color: var(--app-text-secondary); }
  p + p { margin-top: 10px; }
  .lead { font-size: 15px; line-height: 1.55; }
  .muted { color: var(--app-text-muted); }
  .said { margin-top: 12px; font-size: 13px; }
  .said.ok { color: var(--app-success-text); }
  .said.error { color: var(--app-error-text); }
  .said .link { margin-left: 8px; padding: 0; border: 0; background: none; color: var(--app-link); font-size: 13px; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
  .sign-in { margin-top: 16px; }

  /* What waits, in one muted line: each name opens its chapter. */
  .waiting { margin-top: 8px; font-size: 13px; line-height: 1.6; color: var(--app-text-muted); }
  .waiting .name { padding: 0; border: 0; background: none; font: inherit; color: var(--app-link); cursor: pointer; }
  .waiting .name:hover { color: var(--app-link-hover); text-decoration: underline; text-underline-offset: 2px; }
  .waiting .name:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: 1px; border-radius: 2px; }

  .quiet {
    display: inline-flex; align-items: center; gap: 6px; margin: 20px 0 0 -8px; padding: 6px 8px; border: 0; border-radius: 6px;
    background: none; color: var(--app-text-secondary); font: inherit; font-size: 13px; cursor: pointer;
  }
  .quiet:hover { background: var(--app-surface-hover); color: var(--app-text); }
  .quiet:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: 1px; }
</style>
