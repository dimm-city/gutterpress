<script lang="ts">
  /**
   * ProjectConnectionsSection — Book setup → Online: is this book safe online,
   * and what to do with every change that is waiting.
   *
   *   1. One statement (`backupCard`, routes/backup-card.ts) with the one
   *      button that answers it, and a sign-in step when one is needed.
   *      With changes both ways the button gets the latest and sends; Get
   *      latest alone stands beside it.
   *   2. The names of the files that differ (ReviewFiles): undo your own,
   *      leave out what came in. The picks go with Get latest and Send now.
   *   3. Where the online copy is, the "Send changes automatically" switch and
   *      the fixes: Check the connection, Sign in again, Repair, Start over.
   *      The one that answers a problem also stands beside the statement.
   *
   * All of that gives way to ReviewOne while one file is open, or while the
   * same passage changed here and online: then the tab asks one question at a
   * time, and nothing comes in or goes until each has an answer.
   *
   * Drafts and Version history are the Drafts tab (RevisionsList); a switch
   * that didn't finish, or files a repair kept, are pointed to from here.
   *
   * What it reads: the shared online-copy snapshot (`online-copy-cache`) and one
   * review of the open draft beside the online copy (`api.vcs.reviewOnline`). It paints at once
   * from what it last read (`online-view-cache`).
   *
   * PWA-clean (§8): api.* routes only.
   */
  import { onMount, tick } from "svelte";
  import { api, type FileChoice, type MainDraftAhead, type OnlineReview, type ReviewFile } from "#lib/api.ts";
  import { friendlyHostError, unwrapRouteError } from "#lib/errors.ts";
  import { dialogBehavior } from "#lib/dialog.ts";
  import { useSettings } from "#lib/settings.svelte.ts";
  import { backupState, onlineCopyName } from "#lib/backup-state.ts";
  import { mainDraftLine } from "#lib/routes/version-timeline.ts";
  import { backupCard, repairSetAsideText, type CardAction } from "#lib/routes/backup-card.ts";
  import * as onlineCopy from "#lib/routes/online-copy-cache.ts";
  import BackupWizard from "#lib/components/BackupWizard.svelte";
  import GitHubConnect from "#lib/components/GitHubConnect.svelte";
  import GitServerForm from "#lib/components/GitServerForm.svelte";
  import Spinner from "#lib/components/Spinner.svelte";
  import Icon from "#lib/components/Icon.svelte";
  import ReviewFiles from "#lib/components/ReviewFiles.svelte";
  import ReviewOne from "#lib/components/ReviewOne.svelte";
  import { ONLINE_PROMPTS } from "#lib/routes/sync-controller.svelte.ts";
  import * as view from "#lib/routes/online-view-cache.ts";
  import { choicesFrom, showing, undecided, type Opened, type Picks } from "#lib/routes/review-picks.ts";
  import type { ToastController } from "#lib/components/Toast.svelte";
  import type { LastBackup } from "#lib/backup-state.ts";
  import type { ProjectRemoteDiagnosis, RemoteAccessResult } from "#lib/platform/contract.ts";

  let {
    projectDir,
    backup = null,
    versionsProblem = null,
    onTurnOnHistory,
    onBackupSetUp,
    onBackUpNow,
    onGetLatest,
    beforeChange,
    onFilesChanged,
    onRepair,
    onOpenDrafts,
    onReviewMainDraft,
    onCloseBook,
    onReviewDecisions,
    passages = 0,
    toast = null,
    fileName,
  }: {
    projectDir: string | null;
    /** The online copy's last word for this book: the host's status stream or the last Sync. */
    backup?: LastBackup | null;
    /** Automatic versions keep failing, and why (the host said so). */
    versionsProblem?: { message: string | null } | null;
    /** Turn on version history: the page's own (its toast says how it went). */
    onTurnOnHistory?: () => Promise<void>;
    /** The online copy was just set up or signed in to: the parent re-reads the project's state so the status bar catches up. */
    onBackupSetUp?: (projectDir: string) => void;
    /** Send now / Get latest and send / Try again: the page's own pass, which gets the latest then sends (its toasts and editor refresh). */
    onBackUpNow?: (choices?: FileChoice[]) => Promise<void>;
    /** Get latest: the page's own pass that gets the latest and sends nothing (its toasts and editor refresh). */
    onGetLatest?: (choices?: FileChoice[]) => Promise<void>;
    /** Save what is still in the editor before files change under it; false: the author said no, or it failed. */
    beforeChange?: () => Promise<boolean>;
    /** An undo changed the book's files. */
    onFilesChanged?: () => void;
    /** Repair the online copy: the page's repair (its toasts and editor refresh). */
    onRepair?: () => Promise<string | null | void>;
    /** Show the Drafts tab. */
    onOpenDrafts?: () => void;
    /** Show what the online Main draft has that this draft has not, to bring it in (#524). */
    onReviewMainDraft?: () => void;
    /** Close the open book: Start over from the online copy ends with it. */
    onCloseBook?: () => Promise<boolean>;
    /** "Choose…" on the two-takes card: opens the Problems list on them. */
    onReviewDecisions?: () => void;
    /** Passages in the book's text that hold two takes (the same count the status bar shows). */
    passages?: number;
    /** What the author calls a file: a chapter's title, else its file name. */
    fileName: (path: string) => string;
    /** Start over's outcome: Book setup closes with the book, so it is a toast. */
    toast?: ToastController | null;
  } = $props();

  const settings = useSettings();

  // The shared snapshot: what the book's online copy is, whether it is being checked, and when it was.
  // Reopening the tab paints from the last snapshot at once; the refresh behind it swaps in new data quietly.
  const seen = projectDir ? onlineCopy.peek(projectDir) : undefined;
  let loading = $state(!seen);
  let diag = $state<ProjectRemoteDiagnosis | null>(seen?.diag ?? null);
  let checking = $state(seen?.checking ?? false);
  let drafts = $state(seen?.revisions ?? null);
  let now = $state(Date.now());
  const situation = $derived(diag ? backupState(diag) : null);
  /** What the last action changed ("Signed in to git.example.com."). */
  let done = $state<string | null>(null);
  /** The one action of the current situation is running. */
  let busy = $state(false);
  let running = $state<"back-up" | "get-latest" | "repair" | "start-over" | null>(null);
  let actionError = $state<string | null>(null);
  // Where focus goes after an action: the button that ran it is disabled or
  // gone, and Escape only reaches Book setup from inside it.
  let sectionEl = $state<HTMLElement>();
  let doneEl = $state<HTMLElement>();
  let errorEl = $state<HTMLElement>();

  let wizardOpen = $state(false);
  /** "Sign in again" was asked for on a card that otherwise shows another button (can't find). */
  let signInOpen = $state(false);

  const autoBackup = $derived(settings.current.versionHistory.autoSync);
  const onGitHub = $derived(diag?.provider === "github");
  /** Where the book is kept: "ada/harbor-lights" on GitHub, or the server and path. */
  const copyName = $derived.by(() => {
    if (!diag?.remoteUrl) return "";
    const name = onlineCopyName(diag.remoteUrl);
    return onGitHub ? name.replace(/^[^/]*\//, "") : name;
  });

  // This computer beside the online copy, by file, and what the author picked.
  let review = $state<OnlineReview | null>((projectDir && view.peek(projectDir)) || null);
  let picks = $state<Picks>(projectDir ? view.picks(projectDir) : {});
  const files = $derived(review?.files ?? []);
  /** Files that still need the author's choice: until then nothing can come in or go. */
  const toChoose = $derived(undecided(files, picks));
  /** On another draft: what the online Main draft has that this draft has not (#524). */
  const fromMain = $derived<MainDraftAhead | null>((!review?.reason && review?.mainDraft) || null);

  const card = $derived(
    situation
      ? backupCard({
          situation,
          backup,
          passages,
          checking,
          github: onGitHub,
          now,
          ...(review && !review.reason
            ? { waiting: { up: files.filter((f) => f.mine).length, down: files.filter((f) => f.theirs).length, choose: toChoose, draftOnlyHere: review.files === null } }
            : {}),
        })
      : null,
  );

  /** The file opened from the list. */
  let opened = $state<Opened | null>(null);
  /** "All changes" was chosen over a question: it is asked again from the button. */
  let later = $state(false);
  /** What stands in place of everything else: the open file, or the first question. */
  const one = $derived(situation === "ready" ? showing(files, picks, opened, !later && !!card?.answers) : null);
  function open(at: Opened | null) {
    opened = at;
    later = !at;
  }

  /** A backup finished, or a version was restored: what is waiting may have changed. */
  export function refresh() {
    if (projectDir) void loadReview(projectDir);
  }

  function apply(snap: onlineCopy.OnlineCopySnapshot): void {
    diag = snap.diag;
    checking = snap.checking;
    drafts = snap.revisions;
    // A snapshot can change the situation behind what is showing (a sign-in elsewhere made the book ready).
    if (projectDir && situation && situation !== readFor) {
      readFor = situation;
      if (situation === "ready") void loadReview(projectDir);
    }
  }

  onMount(() => {
    const dir = projectDir;
    const stop = dir ? onlineCopy.subscribe(dir, apply) : () => {};
    const tickId = setInterval(() => (now = Date.now()), 15_000);
    void load();
    return () => {
      stop();
      clearInterval(tickId);
    };
  });

  /** The tab shows what the last snapshot knew at once; it is refreshed behind itself when it is over a minute old. */
  async function load() {
    if (!projectDir) {
      loading = false;
      return;
    }
    try {
      apply(await onlineCopy.get(projectDir));
    } catch {
      diag = null;
    } finally {
      loading = false;
    }
  }

  /** The situation what is waiting was last read for: `apply` reads it again when it changes. */
  let readFor: typeof situation = null;

  /** After an action that changed where the book is kept: forget the snapshot and read it all again. */
  async function reload() {
    if (!projectDir) return;
    onlineCopy.invalidate(projectDir);
    loading = !diag;
    // Read everything again once the new snapshot lands (`apply`).
    readFor = null;
    try {
      apply(await onlineCopy.refresh(projectDir, { fresh: true }));
    } catch {
      diag = null;
    } finally {
      loading = false;
    }
  }

  /** This computer beside the online copy, by file. */
  async function loadReview(dir: string) {
    try {
      const r = await api.vcs.reviewOnline(dir);
      // Couldn't check: keep the files last known, and say so.
      review = r.reason ? { ...(review ?? { files: [] }), reason: r.reason } : r;
      view.update(dir, review);
      for (const key of ONLINE_PROMPTS) toast?.dismissKey(key);
    } catch {
      // Keep what is showing.
    }
  }

  /** Run the situation's one action: `done` on success, `actionError` on failure; focus follows. */
  async function act(run: (dir: string) => Promise<string | null>) {
    if (!projectDir || busy) return;
    busy = true;
    actionError = null;
    done = null;
    testResult = null;
    let message: string | null = null;
    try {
      message = await run(projectDir);
      if (message) done = message;
    } catch (e) {
      actionError = friendlyHostError(unwrapRouteError(e instanceof Error ? e.message : String(e)));
    } finally {
      busy = false;
    }
    await tick();
    (actionError ? errorEl : message ? doneEl : sectionEl)?.focus();
  }

  const turnOnVersions = () =>
    act(async () => {
      await onTurnOnHistory?.();
      await reload();
      return null;
    });

  /** The wizard's send failed after its window was closed: say so, and read the book's state again. */
  function wizardFailed(message: string) {
    toast?.error(message);
    void reload();
  }

  /** The wizard finished: the book is set up and sent. */
  function wizardDone() {
    if (projectDir) onBackupSetUp?.(projectDir);
    void reload();
  }

  // The server accepted the sign-in (GitServerForm checked it against this book's online copy
  // and saved it): the book is now set up to back up there.
  const serverConnected = (_result: { host: string }) =>
    act(async (dir) => {
      onBackupSetUp?.(dir);
      signInOpen = false;
      await reload();
      return null;
    });

  const githubConnected = () =>
    act(async (dir) => {
      onBackupSetUp?.(dir);
      signInOpen = false;
      await reload();
      return null;
    });

  // The page's passes, run from here; the sync controller's `backup` is the headline.
  const pass = (kind: "back-up" | "get-latest", run: ((choices?: FileChoice[]) => Promise<void>) | undefined) =>
    act(async (dir) => {
      running = kind;
      undone = null;
      try {
        await run?.(choicesFrom(files, picks));
      } finally {
        running = null;
      }
      later = false;
      // A pass can bring in versions and send a new draft online: read it all again.
      void onlineCopy.refresh(dir, { fresh: true });
      void loadReview(dir);
      return null;
    });
  const backUpNow = () => pass("back-up", onBackUpNow);
  const getLatest = () => pass("get-latest", onGetLatest);

  // ── Undo ───────────────────────────────────────────────────────────────────
  /** The changes last undone, until something else happens: they can come back. */
  let undone = $state<{ paths: string[]; what: string; before: string } | null>(null);

  /** Put `paths` back as they were online, or (`from`) as they were before that. */
  const putBack = (paths: string[], what: string, from?: string) =>
    act(async (dir) => {
      if (beforeChange && !(await beforeChange())) return null;
      const { before } = await api.vcs.putFilesBack(dir, paths, from);
      undone = from ? null : { paths, what, before };
      onFilesChanged?.();
      await loadReview(dir);
      return from ? `Your changes to ${what} are back.` : `Undid your changes to ${what}.`;
    });
  const undo = (chosen: ReviewFile[]) => putBack(chosen.map((f) => f.path), chosen.length === 1 ? fileName(chosen[0]!.path) : `${chosen.length} files`);

  // ── The primary button ─────────────────────────────────────────────────────
  // The full pass gets the latest, then sends: Send now when there is nothing to get. Get latest
  // sends nothing (docs/ux-design-contract.md, Vocabulary).
  const LABELS: Record<Exclude<CardAction, null>, string> = {
    "turn-on-versions": "Turn on version history",
    "set-up-backup": "Put this book online…",
    "back-up": "Send now",
    "get-changes": "Get latest",
    update: "Get latest and send",
    "try-again": "Try again",
    "sign-in": "Sign in",
    "review-decisions": "Choose…",
    choose: "Choose",
    repair: "Repair…",
  };
  const busyLabel = (a: CardAction): string | null =>
    a === "turn-on-versions" && busy ? "Turning on…"
    : a === "back-up" || a === "update" || a === "try-again" ? (running === "back-up" ? "Sending…" : null)
    : a === "get-changes" && running === "get-latest" ? "Getting the latest…"
    : null;
  /** Get latest beside the full pass, while there is something to get and the online copy answers. */
  const offerGetLatest = $derived(card?.action === "update" && !!onGetLatest);

  function runAction(a: CardAction) {
    switch (a) {
      case "turn-on-versions": void turnOnVersions(); break;
      case "set-up-backup": wizardOpen = true; break;
      case "back-up": case "update": case "try-again": void backUpNow(); break;
      case "get-changes": void getLatest(); break;
      case "review-decisions": onReviewDecisions?.(); break;
      case "choose": later = false; break;
      case "repair": void askRepair(); break;
      case "sign-in": signInOpen = true; break;
      default: break;
    }
  }

  /** Back up automatically: the same switch as Settings → Saving. */
  function setAutoBackup(on: boolean) {
    settings.set({ versionHistory: { autoSync: on } });
    void api.sync.setAutoSync(on).catch(() => {});
  }

  // ── The fixes ──────────────────────────────────────────────────────────────
  let testing = $state(false);
  let testResult = $state<string | null>(null);
  let testOk = $state(false);
  /** The fix whose dialog is open: it says what will happen, and asks once. */
  let asking = $state<"repair" | "start-over" | null>(null);
  /** What a repair would set aside (the host's preview, when it has one). */
  let setAside = $state<{ revisions: string[]; versions: number } | null>(null);
  let setAsideLoading = $state(false);
  /** Saved copies from earlier repairs that this one would move into the safety folder too. */
  let savedCopies = $state(0);
  /** Where the last repair put the old history, for "Show in folder". */
  let repairBackup = $state<string | null>(null);

  /**
   * Two sends in a row failed for a reason other than being offline, and the
   * latest word is itself a failure: Repair stands beside Try again. The counter takes each
   * distinct status (its time and message) once, so reading it again on a
   * re-render or a reopened tab adds nothing.
   */
  const failingAgain = $derived.by(() => {
    if (!projectDir || !backup) return false;
    const seen = backup as { lastSyncAt: string | null; message?: string; seenAt?: number };
    const n = onlineCopy.noteBackupResult(projectDir, backup.state, `${seen.lastSyncAt}|${seen.seenAt ?? ""}|${seen.message ?? ""}`);
    return n >= 2 && (backup.state === "error" || backup.state === "auth" || (backup.state as string) === "not-found");
  });

  async function testConnection() {
    if (!diag?.remoteUrl || testing) return;
    testing = true;
    testResult = null;
    try {
      const result = await api.remote.testRemoteAccess(diag.remoteUrl);
      testOk = result.ok;
      testResult = testLabel(result);
    } catch (e) {
      testOk = false;
      testResult = testLabel({ ok: false, reason: "unknown", message: friendlyHostError(unwrapRouteError(e instanceof Error ? e.message : String(e))) });
    } finally {
      testing = false;
    }
  }

  function testLabel(result: RemoteAccessResult): string {
    if (result.ok) return "Gutterpress can reach the online copy and your sign-in works.";
    // Defence in depth: the lib's messages are URL-free by construction, but a
    // raw transport string could slip through the catch path — hide any URL
    // (which may carry credentials) and keep the message a readable length.
    const safe = result.message
      .replace(/https?:\/\/\S+/g, "(address hidden)")
      .slice(0, 200)
      .trim();
    return safe || "The test failed. See Troubleshooting > Logs for details.";
  }

  /** The repair confirm: says what would be set aside before anything happens. */
  async function askRepair() {
    asking = "repair";
    setAside = null;
    if (!projectDir) return;
    // The host's preview (what exists only on this computer), when this version of it has one.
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

  const setAsideText = $derived(repairSetAsideText(setAside, savedCopies));

  const showBackupFolder = () => {
    if (repairBackup) void api.remote.showRepairBackup(repairBackup).catch(() => {});
  };

  async function repair() {
    asking = null;
    running = "repair";
    repairBackup = null;
    await act(async () => {
      repairBackup = (await onRepair?.()) || null;
      return repairBackup ? "Repaired. Your old version history is kept in a safety folder outside your book." : null;
    });
    running = null;
    void reload();
  }

  async function startOver() {
    const dir = projectDir;
    // Read now: closing the book unmounts this view before the outcome is shown.
    const notify = toast;
    asking = null;
    if (!dir || busy) return;
    busy = true;
    running = "start-over";
    let message: string | null = null;
    let failure: string | null = null;
    try {
      const r = await api.remote.scorchedEarth(dir);
      message = `Started over from the online copy, with your files put back on top. A safety folder with everything as it was is kept at ${r.backupDir}. Open the book and send to save the result.`;
    } catch (e) {
      failure = `${unwrapRouteError(e instanceof Error ? e.message : String(e))} See Troubleshooting > Logs for details.`;
    }
    // The final step, whether or not the reset worked: close the book it reset.
    let closed = false;
    try {
      closed = (await onCloseBook?.()) ?? false;
    } catch {
      closed = false;
    }
    busy = false;
    running = null;
    if (!closed) failure = `${failure ? `${failure} ` : ""}The book couldn't be closed. Close it before you keep working.`;
    if (failure) notify?.error(failure);
    else if (message) notify?.success(message);
  }

  /** What stands beside the statement's own button: its second answer, or a repair once sends keep failing. */
  const secondary = $derived<CardAction>(card?.secondary ?? (failingAgain && card?.action === "try-again" ? "repair" : null));
  const needsSignIn = $derived(
    card?.action === "sign-in" || (signInOpen && !!card),
  );
</script>

<div class="online-copy" bind:this={sectionEl} tabindex="-1">
  {#if loading}
    <p class="hint">Checking this book's online copy…</p>
  {:else if !diag || !card || !situation}
    <p class="hint">Couldn't read this book's online status. <button class="ghost small" onclick={load}>Try again</button></p>
  {:else if one && projectDir}
    {#key `${one.file.path} ${one.file.ids.mine} ${one.file.ids.theirs}`}
      <ReviewOne {projectDir} {files} at={one} bind:picks={() => picks, (p) => view.keepPicks(projectDir!, (picks = p))} disabled={busy} onOpen={open} onUndo={(f) => void undo(f)} {fileName} {now} />
    {/key}
  {:else}
    <section class="status" aria-labelledby="online-status-title">
      <div class="status-head">
        <h3 id="online-status-title">
          {#if card.tone === "ok"}<span class="ok"><Icon name="circle-check" size={20} /></span>
          {:else if card.tone === "warn"}<span class="warn"><Icon name="triangle-alert" size={20} /></span>
          {:else if card.tone === "pending"}<Spinner size={16} />{/if}
          {card.title}
        </h3>
        <div class="status-action">
          {#if offerGetLatest}
            <button class="ghost" onclick={() => void getLatest()} disabled={busy}>{running === "get-latest" ? "Getting the latest…" : "Get latest"}</button>
          {/if}
          {#if secondary}
            <button class="ghost" onclick={() => runAction(secondary)} disabled={busy}>{secondary === "sign-in" ? "Sign in again" : LABELS[secondary]}</button>
          {/if}
          {#if card.action && card.action !== "sign-in" && (card.action !== "review-decisions" || onReviewDecisions)}
            <button class="app-btn-primary" onclick={() => runAction(card.action)} disabled={busy || testing}>
              {busyLabel(card.action) ?? LABELS[card.action]}
            </button>
          {/if}
        </div>
        {#if card.detail}<p>{card.detail}</p>{/if}
      </div>

      {#if needsSignIn && situation !== "own-tools"}
        {#if onGitHub}
          <GitHubConnect primary label="Sign in to GitHub" onConnected={githubConnected} />
        {:else}
          <GitServerForm host={diag.remoteHost ?? ""} tokenUrl={diag.tokenSettingsUrl} repoUrl={diag.remoteUrl} submitLabel="Sign in" showTitle={false} onConnected={serverConnected} />
        {/if}
      {:else if situation === "own-tools"}
        <p>
          {#if diag.remoteProtocol === "ssh"}
            Keep sending with your usual tool, or ask whoever set up the online copy for its web address (it starts with https://) and Gutterpress can send it for you.
          {:else}
            Keep sending with your usual tool. Gutterpress sends only to web addresses that start with https://.
          {/if}
        </p>
      {/if}

      {#if done}<p class="ok" role="status" bind:this={doneEl} tabindex="-1">{done}{#if repairBackup}<button class="link" onclick={showBackupFolder}>Show in folder</button>{/if}{#if undone}{@const u = undone}<button class="link" onclick={() => void putBack(u.paths, u.what, u.before)} disabled={busy}>Bring them back</button>{/if}</p>{/if}
      {#if actionError}<p class="error" role="alert" bind:this={errorEl} tabindex="-1">{actionError}</p>{/if}
      {#if situation !== "no-versions" && versionsProblem}
        <p class="warn">Automatic versions aren't working right now. Try Save a version. If that fails, close any other program that might be using your book folder.</p>
      {/if}
      {#if onOpenDrafts && (drafts?.unfinishedSwitch || drafts?.repairCopies?.length)}
        <p class="warn">{drafts.unfinishedSwitch ? "Switching drafts didn't finish." : "Gutterpress kept a copy of your files after a repair."} <button class="link" onclick={onOpenDrafts}>Open Drafts</button></p>
      {/if}
    </section>

    {#if situation === "ready" && fromMain && onReviewMainDraft}
      <!-- On another draft: the Main draft's work this draft has not got yet, brought in only when asked (#524). -->
      <div class="line list-box">
        <span>{mainDraftLine(fromMain)}</span>
        <button class="ghost" onclick={onReviewMainDraft} disabled={busy}>Bring in…</button>
      </div>
    {/if}
    {#if situation === "ready" && projectDir && files.length > 0}
      <ReviewFiles {files} bind:picks={() => picks, (p) => view.keepPicks(projectDir!, (picks = p))} disabled={busy} onOpen={open} onUndo={(f) => void undo(f)} {fileName} />
      {#if review?.reason && card.answers}<p class="hint">Couldn't check online just now, so newer changes may be missing.</p>{/if}
    {/if}

    {#if copyName}
      <section class="copy" aria-label="Online copy">
        <div class="setting">
          <span>Online copy</span>
          <span class="where">{copyName}{onGitHub ? " on GitHub" : ""}</span>
        </div>
        {#if situation === "ready"}
          <label class="setting">
            <span>Send changes automatically</span>
            <input type="checkbox" role="switch" checked={autoBackup} onchange={(e) => setAutoBackup(e.currentTarget.checked)} />
          </label>
          <div class="setting" role="group" aria-labelledby="online-fixes-title">
            <span id="online-fixes-title">Not working?</span>
            <div class="fixes">
              <button class="ghost small" onclick={() => void testConnection()} disabled={busy || testing}>{testing ? "Checking…" : "Check the connection"}</button>
              <button class="ghost small" onclick={() => { signInOpen = true; sectionEl?.focus(); }} disabled={busy}>Sign in again</button>
              <button class="ghost small" onclick={() => void askRepair()} disabled={busy}>{running === "repair" ? "Repairing…" : "Repair…"}</button>
              <button class="ghost small" onclick={() => (asking = "start-over")} disabled={busy}>{running === "start-over" ? "Working…" : "Start over…"}</button>
            </div>
          </div>
          {#if testResult}<p class={testOk ? "ok" : "failed"} role="status">{testResult}{#if !testOk && backup?.state === "offline"}{" "}A network setting (a proxy or a firewall) can look like being offline.{/if}</p>{/if}
        {/if}
      </section>
    {/if}
  {/if}
</div>

{#if wizardOpen && projectDir}
  <BackupWizard {projectDir} onClose={() => (wizardOpen = false)} onDone={wizardDone} onFailed={wizardFailed} />
{/if}

{#if asking}
  {@const close = () => (asking = null)}
  <div class="dlg-backdrop" role="presentation" onclick={close}></div>
  <div class="dlg-shell fix-dialog" use:dialogBehavior={{ onClose: close, labelledBy: "fix-title", initialFocus: ".dlg-ghost" }}>
    <header class="dlg-header"><h2 id="fix-title">{asking === "repair" ? "Repair the online copy?" : "Start over from the online copy?"}</h2></header>
    <div class="dlg-body">
      {#if asking === "repair"}
        <p>Your files don't change. This book's version history is downloaded again from the online copy, then your files are saved as a version and sent.</p>
        <p class:checking-aside={setAsideLoading}>{setAsideLoading ? "Checking what is only on this computer…" : setAsideText}</p>
      {:else}
        <p>The online copy is downloaded again and your files are put back on top. Everything as it is now is kept in a safety folder. The book closes when it is done.</p>
      {/if}
    </div>
    <footer class="dlg-actions">
      <button class="dlg-ghost" onclick={close}>Cancel</button>
      <button class="dlg-primary app-btn-primary" onclick={() => void (asking === "repair" ? repair() : startOver())} disabled={asking === "repair" && setAsideLoading}>{asking === "repair" ? "Repair" : "Start over"}</button>
    </footer>
  </div>
{/if}

<style>
  @import "../styles/config-section-shared.css";
  @import "../styles/dialog-shell.css";

  .online-copy, section { display: flex; flex-direction: column; }
  .online-copy { gap: 28px; outline: none; }
  section { gap: 12px; font-size: 14px; line-height: 1.45; }
  p { margin: 0; outline: none; }
  .ok { color: var(--app-success-text); }
  .warn { color: var(--app-warning-text); }
  .failed { color: var(--app-error-text); }

  /* The tab's one statement and the button that answers it. */
  .status-head { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 4px 16px; min-height: 36px; }
  .ok .link { margin-left: 8px; }
  h3 { display: flex; align-items: center; gap: 10px; margin: 0; font-size: 22px; font-weight: 600; line-height: 1.3; letter-spacing: -0.2px; color: var(--app-text); }
  h3 span { display: inline-flex; }
  .status-action { display: flex; gap: 8px; }
  .status-head p { grid-column: 1 / -1; }

  /* A line of text and the button that acts on it. */
  .line { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 12px 12px 12px 18px; font-size: 14px; }
  .line button { flex-shrink: 0; }

  /* The copy itself: quiet, below what is waiting. */
  .copy { padding-top: 20px; border-top: 1px solid var(--app-border-subtle); font-size: 13px; }
  .setting { display: grid; grid-template-columns: 200px minmax(0, 1fr); align-items: center; gap: 4px 16px; min-height: 28px; color: var(--app-text-secondary); }
  .fixes { display: flex; flex-wrap: wrap; gap: 6px; }
  .setting input { justify-self: start; }
  .where { color: var(--app-text); overflow-wrap: anywhere; }

  @media (max-width: 720px) {
    .setting { grid-template-columns: minmax(0, 1fr) auto; }
    .setting:has(.fixes) { grid-template-columns: minmax(0, 1fr); }
    .status-head { grid-template-columns: minmax(0, 1fr); row-gap: 8px; }
    .status-head p { grid-row: 2; }
    .line { flex-direction: column; align-items: flex-start; gap: 8px; }
  }

  .fix-dialog { width: min(480px, 92vw); }
  .fix-dialog .dlg-actions { padding-top: 12px; }
  .fix-dialog :global(.dlg-ghost:focus-visible) { outline: 2px solid var(--app-focus-ring); outline-offset: 2px; }
  .fix-dialog .dlg-body { display: flex; flex-direction: column; gap: 10px; padding: 16px 18px; font-size: 13px; line-height: 1.5; color: var(--app-text-secondary); }
  .fix-dialog .dlg-body p { margin: 0; }
</style>
