<script lang="ts">
  /**
   * ProjectConnectionsSection — Book setup → Online. It answers, at a glance,
   * "Is my work safe online?", "If not, what isn't, and what do I do?" and
   * "Did someone else change the book?", by file (authors think in files):
   *
   *   0. A banner from Drafts (RevisionsList), first, when a switch didn't
   *      finish or a repair kept saved copies.
   *   1. The answer card: one sentence from `backupCard` (routes/backup-card.ts:
   *      "Your book is safe online", "3 files changed on this computer aren't
   *      online yet", "…out of step", or the situation: version history off,
   *      not online yet, sign in, offline…), where the book is kept and when it
   *      was last checked, the "Send changes automatically" switch, Get latest
   *      when there is something to get and ONE primary button. A sign-in step
   *      sits under it when one is needed.
   *   2. The files (WaitingChanges): on this computer · will be sent, and
   *      online · will come in (who, when), a file changed in both places
   *      flagged; below them the selected file, online now beside this
   *      computer. Hidden when nothing is waiting.
   *   3. Three cards, out of the way: Drafts (opens the drafts list here),
   *      Saved versions (opens Version history, `onBrowseVersions`) and
   *      "Something wrong with the online copy?" (Check the connection, Repair,
   *      and under More…, Start over). Drafts opens by itself when a switch
   *      needs putting right; the tools open by themselves after two sends in
   *      a row failed for a reason other than being offline.
   *
   * What it reads: the shared online-copy snapshot (`online-copy-cache`), one
   * comparison with the online copy (`api.vcs.onlineCompare`) and the first
   * page of Version history (for "last saved", and so Version history opens at
   * once). It paints at once from what it last read (`online-view-cache`).
   *
   * PWA-clean (§8): api.* routes only.
   */
  import { onMount, tick } from "svelte";
  import { api, type MainDraftAhead, type OnlineComparison, type VersionEntry } from "#lib/api.ts";
  import { friendlyHostError, unwrapRouteError } from "#lib/errors.ts";
  import { cancelInlineConfirm, dialogBehavior, requestInlineConfirm, type InlineConfirmState } from "#lib/dialog.ts";
  import { useSettings } from "#lib/settings.svelte.ts";
  import { backupState, onlineCopyName } from "#lib/backup-state.ts";
  import { agoFull } from "#lib/format.ts";
  import { draftName } from "#lib/revision-name.ts";
  import { mainDraftLine } from "#lib/routes/version-timeline.ts";
  import { backupCard, checkedAgo, repairSetAsideText, type CardAction } from "#lib/routes/backup-card.ts";
  import * as onlineCopy from "#lib/routes/online-copy-cache.ts";
  import BackupWizard from "#lib/components/BackupWizard.svelte";
  import GitHubConnect from "#lib/components/GitHubConnect.svelte";
  import GitServerForm from "#lib/components/GitServerForm.svelte";
  import Icon from "#lib/components/Icon.svelte";
  import RevisionsList from "#lib/components/RevisionsList.svelte";
  import WaitingChanges from "#lib/components/WaitingChanges.svelte";
  import * as view from "#lib/routes/online-view-cache.ts";
  import type { ToastController } from "#lib/components/Toast.svelte";
  import type { LastBackup } from "#lib/backup-state.ts";
  import type { ProjectRemoteDiagnosis, RemoteAccessResult } from "#lib/platform/contract.ts";

  let {
    projectDir,
    backup = null,
    versionsProblem = null,
    onVersionHistoryEnabled,
    onBackupSetUp,
    onProjectFilesChanged,
    onBackUpNow,
    onGetLatest,
    onBringInMainDraft,
    onRepair,
    onBrowseVersions,
    onCloseBook,
    onOpenAccounts,
    onReviewDecisions,
    decide = 0,
    toast = null,
    showDrafts = false,
  }: {
    projectDir: string | null;
    /** The online copy's last word for this book: the host's status stream or the last Sync. */
    backup?: LastBackup | null;
    /** Automatic versions keep failing, and why (the host said so). */
    versionsProblem?: { message: string | null } | null;
    /** Version history was just turned on: the parent re-reads the project's classification so the status bar catches up. */
    onVersionHistoryEnabled?: (projectDir: string) => void;
    /** The online copy was just set up or signed in to: the parent re-reads the project's state so the status bar catches up. */
    onBackupSetUp?: (projectDir: string) => void;
    /** Another draft was just opened, made or renamed: the files under `projectDir` changed under the open editor. */
    onProjectFilesChanged?: () => void;
    /** Send now / Update / Try again: the page's own pass, which gets the latest then backs up (its toasts and editor refresh). */
    onBackUpNow?: () => Promise<void>;
    /** Get the changes: the page's own pass that gets the latest and sends nothing (its toasts and editor refresh). */
    onGetLatest?: () => Promise<void>;
    /** Bring them in: the page's get-latest pass that also combines the online Main draft into this draft (#524). */
    onBringInMainDraft?: () => Promise<void>;
    /** Repair the online copy: the page's repair (its toasts and editor refresh). */
    onRepair?: () => Promise<string | null | void>;
    /** Open the Version history screen over this one, on a version or the newest. */
    onBrowseVersions?: (id?: string) => void;
    /** Close the open book: Start over from the online copy ends with it. */
    onCloseBook?: () => Promise<boolean>;
    /** Open the Accounts page, over this one. */
    onOpenAccounts?: () => void;
    /** "Choose…" on the two-takes card: opens the Problems list on them (the host reports a count once it can). */
    onReviewDecisions?: () => void;
    /** Passages with two takes waiting for a decision (the same count the status bar shows). */
    decide?: number;
    /** Open with the Drafts list open (Manage drafts…). */
    showDrafts?: boolean;
    /** Start over's outcome: Book setup closes with the book, so it is a toast. */
    toast?: ToastController | null;
  } = $props();

  const settings = useSettings();

  // The shared snapshot: what the book's online copy is, whether it is being checked, and when it was.
  // Reopening the tab paints from the last snapshot at once; the refresh behind it swaps in new data quietly.
  const seen = projectDir ? onlineCopy.peek(projectDir) : undefined;
  const seenView = projectDir ? view.peek(projectDir) : undefined;
  let loading = $state(!seen);
  let diag = $state<ProjectRemoteDiagnosis | null>(seen?.diag ?? null);
  let checking = $state(seen?.checking ?? false);
  let checkedAt = $state<number | null>(seen?.checkedAt ?? null);
  let revisions = $state<import("#lib/platform/contract.ts").RevisionList | null>(seen?.revisions ?? null);
  let now = $state(Date.now());
  const situation = $derived(diag ? backupState(diag) : null);
  /** What the last action changed ("Signed in to git.example.com."). */
  let done = $state<string | null>(null);
  /** The one action of the current situation is running. */
  let busy = $state(false);
  let running = $state<"back-up" | "get-latest" | "bring-in" | "repair" | "start-over" | null>(null);
  let confirm = $state<InlineConfirmState>({});
  let actionError = $state<string | null>(null);
  // Where focus goes after an action: the button that ran it is disabled or
  // gone, and Escape only reaches Book setup from inside it.
  let sectionEl = $state<HTMLElement>();
  let doneEl = $state<HTMLElement>();
  let errorEl = $state<HTMLElement>();

  let bookName = $state<string | undefined>(undefined);
  let wizardOpen = $state(false);
  /** "Sign in again" was asked for on a card that otherwise shows another button (can't find). */
  let signInOpen = $state(false);

  const autoBackup = $derived(settings.current.versionHistory.autoSync);
  const onGitHub = $derived(diag?.provider === "github");
  /** "GitHub · ada/harbor-lights", or the server and path. */
  const copyName = $derived.by(() => {
    if (!diag?.remoteUrl) return "";
    const name = onlineCopyName(diag.remoteUrl);
    return onGitHub ? name.replace(/^[^/]*\//, "") : name;
  });
  /** Where the book is kept, inside a sentence ("This book's online copy is at …"). */
  const where = $derived(copyName && (onGitHub ? `GitHub · ${copyName}` : copyName));
  /** The same, as the status card's own line. */
  const keptAt = $derived(copyName && (onGitHub ? `Kept on GitHub as ${copyName}` : `Kept at ${copyName}`));

  const currentDraft = $derived(revisions?.revisions.find((r) => r.current));

  // The first page of versions (shared with Version history) and this computer beside the online copy, by file.
  let page = $state<{ entries: VersionEntry[]; hasMore: boolean } | null>(seenView?.page ?? null);
  let compared = $state<OnlineComparison | null>(seenView?.compared ?? null);
  /** On another draft: what the online Main draft has that this draft has not (#524). */
  const fromMain = $derived<MainDraftAhead | null>((!compared?.reason && compared?.mainDraft) || null);
  /** Who changed the files coming in, when it is one person. */
  const downFrom = $derived.by(() => {
    const authors = new Set((compared?.online ?? []).map((f) => f.author));
    const [only] = authors;
    return authors.size === 1 && only ? only : undefined;
  });

  const card = $derived(
    situation
      ? backupCard({
          situation,
          backup: decide > 0 ? { ...(backup ?? { state: "idle" as const, lastSyncAt: null }), decide } : backup,
          checking,
          where,
          github: onGitHub,
          autoBackup,
          now,
          bookName,
          ...(compared && !compared.reason ? { waiting: { up: compared.here?.length ?? 0, down: compared.online.length, from: downFrom, draftOnlyHere: compared.here === null } } : {}),
        })
      : null,
  );

  /** A backup finished, or a version was restored: the newest versions may have changed. */
  export function refreshHistory() {
    onlineCopy.dropVersionsPage(projectDir ?? "");
    // A backup (automatic, from the status bar, or from here) may have sent drafts online or brought versions in.
    if (projectDir) {
      void onlineCopy.refresh(projectDir, { network: false });
      void loadVersions(projectDir);
      void loadCompare(projectDir);
    }
  }

  function apply(snap: onlineCopy.OnlineCopySnapshot): void {
    diag = snap.diag;
    checking = snap.checking;
    checkedAt = snap.checkedAt;
    revisions = snap.revisions;
    // A snapshot can change the situation behind what is showing (a sign-in elsewhere made the book ready).
    if (projectDir && situation && situation !== readFor) loadAll(projectDir);
  }

  onMount(() => {
    const dir = projectDir;
    const stop = dir ? onlineCopy.subscribe(dir, apply) : () => {};
    const tickId = setInterval(() => (now = Date.now()), 15_000);
    void load();
    if (dir) void api.manifest.read(dir).then((m) => (bookName = m.title || undefined)).catch(() => {});
    return () => {
      stop();
      clearInterval(tickId);
      if (dir) onlineCopy.dropVersionsPage(dir);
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

  /** The situation the versions (and what is online) were last read for: `apply` reads them again when it changes. */
  let readFor: typeof situation = null;
  /** The first page of Version history (read once, so Version history opens at once) and, with an online copy that answers, the comparison with it. */
  function loadAll(dir: string) {
    readFor = situation;
    if (situation && situation !== "no-versions") void loadVersions(dir);
    if (situation === "ready") void loadCompare(dir);
  }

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

  /** Best-effort: what is showing stays, rather than a guess, when a read fails. */
  async function loadVersions(dir: string) {
    try {
      page = await onlineCopy.versionsPage(dir);
      view.update(dir, { page });
    } catch {
      // Keep what is showing.
    }
  }

  /** This computer beside the online copy, by file. */
  async function loadCompare(dir: string) {
    try {
      const r = await api.vcs.onlineCompare(dir);
      // Couldn't check: keep the files last known, and say so.
      compared = r.reason ? { ...(compared ?? { here: [], online: [] }), reason: r.reason } : r;
      view.update(dir, { compared });
    } catch {
      // Keep what is showing.
    }
  }

  /** Run the situation's one action: `done` on success, `actionError` on failure; focus follows. */
  async function act(run: (dir: string) => Promise<string | null>) {
    if (!projectDir || busy) return;
    busy = true;
    actionError = null;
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
    act(async (dir) => {
      try {
        await api.vcs.enableVersionHistory(dir);
      } catch {
        // The route's own message names an internal operation — say what happened.
        throw new Error("Couldn't turn on version history. Your book is unchanged. Try again, and check the app log if it keeps happening.");
      }
      onVersionHistoryEnabled?.(dir);
      await reload();
      return "Version history is on. The first version is saved.";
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
  const pass = (kind: "back-up" | "get-latest" | "bring-in", run: (() => Promise<void>) | undefined) =>
    act(async (dir) => {
      running = kind;
      try {
        await run?.();
      } finally {
        running = null;
      }
      // A pass can bring in versions, send a new draft online and make a version: read it all again.
      onlineCopy.dropVersionsPage(dir);
      void onlineCopy.refresh(dir, { fresh: true });
      void loadVersions(dir);
      void loadCompare(dir);
      return null;
    });
  const backUpNow = () => pass("back-up", onBackUpNow);
  const getLatest = () => pass("get-latest", onGetLatest);
  const bringInMainDraft = () => pass("bring-in", onBringInMainDraft);

  /** Another draft is open (or renamed): the files and the newest version may have changed. Nothing here goes online again. */
  function draftsChanged() {
    onProjectFilesChanged?.();
    if (projectDir) {
      onlineCopy.dropVersionsPage(projectDir);
      void loadVersions(projectDir);
    }
  }

  // ── The primary button ─────────────────────────────────────────────────────
  // The full pass is Send now, with sending automatically on or off; Get latest sends nothing
  // (docs/ux-design-contract.md, Vocabulary).
  const LABELS: Record<Exclude<CardAction, null>, string> = {
    "turn-on-versions": "Turn on version history",
    "set-up-backup": "Put this book online…",
    "back-up": "Send now",
    "get-changes": "Get latest",
    update: "Send now",
    "try-again": "Try again",
    "sign-in": "Sign in",
    "review-decisions": "Choose…",
    "check-address": "Check the online link",
  };
  const busyLabel = (a: CardAction): string | null =>
    a === "turn-on-versions" && busy ? "Turning on…"
    : a === "back-up" || a === "update" || a === "try-again" ? (running === "back-up" ? "Sending…" : null)
    : a === "get-changes" && running === "get-latest" ? "Getting the latest…"
    : null;
  /** Get latest beside the full pass: only when there is something to get and it isn't already the one button. */
  const offerGetLatest = $derived(situation === "ready" && !!onGetLatest && (!!compared?.online.length || running === "get-latest") && card?.action !== "get-changes");

  function runAction(a: CardAction) {
    switch (a) {
      case "turn-on-versions": void turnOnVersions(); break;
      case "set-up-backup": wizardOpen = true; break;
      case "back-up": case "update": case "try-again": void backUpNow(); break;
      case "get-changes": void getLatest(); break;
      case "review-decisions": onReviewDecisions?.(); break;
      case "check-address":
        troubleOpen = true;
        void testConnection();
        break;
      case "sign-in": signInOpen = true; break;
      default: break;
    }
  }

  /** Back up automatically: the same switch as Settings → Saving. */
  function setAutoBackup(on: boolean) {
    settings.set({ versionHistory: { autoSync: on } });
    void api.sync.setAutoSync(on).catch(() => {});
  }

  // ── Something wrong with the online copy? ──────────────────────────────────
  let troubleOpen = $state<boolean | null>(null);
  let moreOpen = $state(false);
  let testing = $state(false);
  let testResult = $state<string | null>(null);
  let testOk = $state(false);
  let repairAsk = $state(false);
  /** What a repair would set aside (the host's preview, when it has one). */
  let setAside = $state<{ revisions: string[]; versions: number } | null>(null);
  let setAsideLoading = $state(false);
  /** Saved copies from earlier repairs that this one would move into the safety folder too. */
  let savedCopies = $state(0);
  /** Where the last repair put the old history, for "Show in folder". */
  let repairBackup = $state<string | null>(null);

  /**
   * Two sends in a row failed for a reason other than being offline, and the
   * latest word is itself a failure: the drawer opens. The counter takes each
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
    repairAsk = true;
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
    repairAsk = false;
    running = "repair";
    repairBackup = null;
    await act(async () => {
      repairBackup = (await onRepair?.()) || null;
      return repairBackup ? "Repaired. Your old version history is kept in a safety folder outside your book." : null;
    });
    running = null;
    if (projectDir) onlineCopy.dropVersionsPage(projectDir);
    void reload();
  }

  async function startOver() {
    const dir = projectDir;
    // Read now: closing the book unmounts this view before the outcome is shown.
    const notify = toast;
    const { state, confirmed } = requestInlineConfirm(confirm, "start-over");
    confirm = state;
    if (!confirmed || !dir || busy) return;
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

  /** The file lists show only when something is waiting, either way. */
  const showWaiting = $derived(situation === "ready" && !!compared && (compared.here === null || compared.here.length > 0 || compared.online.length > 0));
  /** Drafts, opened or closed by the author; until then open when asked for (Manage drafts…) or when a switch or a repair needs putting right. */
  let draftsShown = $state<boolean | null>(null);
  const draftsOpen = $derived(draftsShown ?? (showDrafts || !!revisions?.unfinishedSwitch || !!revisions?.repairCopies?.length));
  /** The tools, opened or closed by the author; until then open only after sends keep failing. */
  const toolsOpen = $derived(troubleOpen ?? failingAgain);
  const needsSignIn = $derived(
    card?.action === "sign-in" || (signInOpen && !!card),
  );
</script>

<div class="online-copy" bind:this={sectionEl} tabindex="-1">
  {#if loading}
    <p class="hint">Checking this book's online copy…</p>
  {:else if !diag || !card || !situation}
    <p class="hint">Couldn't read this book's online status. <button class="ghost small" onclick={load}>Try again</button></p>
  {:else}
    <!-- 1. Is my work safe? One statement, where it is kept, and its one next step. -->
    <section class="section-card status {card.tone}" aria-labelledby="online-status-title">
      <div class="status-row">
        <span class="status-icon"><Icon name={card.icon} size={20} /></span>
        <div class="status-text">
          <h3 id="online-status-title">{card.title}</h3>
          {#if card.detail}<p>{card.detail}</p>{/if}
          {#if situation === "ready" && card.showChecked && where}
            <div class="status-meta">
              <span>{keptAt}{#if checking}{" · "}<span class="spin" aria-hidden="true"></span> checking now…{:else if checkedAt !== null}{" · "}checked {checkedAgo(checkedAt, now)}{/if}</span>
            </div>
          {/if}
        </div>
        <!-- Right: the action, when there is one, and under it the switch for sending automatically. -->
        <div class="status-side">
        <div class="status-action">
          {#if offerGetLatest}
            <button class="quiet" onclick={() => void getLatest()} disabled={busy}>{running === "get-latest" ? "Getting the latest…" : "Get latest"}</button>
          {/if}
          {#if card.action && card.action !== "sign-in" && (card.action !== "review-decisions" || onReviewDecisions)}
            <button class="app-btn-primary" onclick={() => runAction(card.action)} disabled={busy}>
              {busyLabel(card.action) ?? LABELS[card.action]}
            </button>
          {/if}
          {#if card.secondary}
            <button class="ghost" onclick={() => runAction(card.secondary ?? null)} disabled={busy}>{card.secondary === "sign-in" ? "Sign in again" : LABELS[card.secondary]}</button>
          {/if}
        </div>
        {#if situation === "ready"}
          <label class="auto">
            <input type="checkbox" role="switch" checked={autoBackup} onchange={(e) => setAutoBackup(e.currentTarget.checked)} />
            Send changes automatically
          </label>
        {/if}
        </div>
      </div>

      {#if needsSignIn && situation !== "own-tools"}
        <div class="status-body">
          {#if onGitHub}
            <GitHubConnect primary label="Sign in to GitHub" onConnected={githubConnected} />
          {:else}
            <GitServerForm host={diag.remoteHost ?? ""} tokenUrl={diag.tokenSettingsUrl} repoUrl={diag.remoteUrl} submitLabel="Sign in" showTitle={false} onConnected={serverConnected} />
          {/if}
        </div>
      {:else if situation === "own-tools"}
        <div class="status-body">
          {#if diag.remoteProtocol === "ssh"}
            <p class="hint">Keep sending with your usual tool, or ask whoever set up the online copy for its web address (it starts with https://) and Gutterpress can send it for you.</p>
          {:else}
            <p class="hint">This book's online copy is at {diag.remoteUrl}. Gutterpress sends only to web addresses that start with https://.</p>
          {/if}
        </div>
      {/if}

      {#if done}<p class="status-note done" role="status" bind:this={doneEl} tabindex="-1">{done}{#if repairBackup} <button class="link" onclick={showBackupFolder}>Show in folder</button>{/if}</p>{/if}
      {#if actionError}<p class="status-note error" role="alert" bind:this={errorEl} tabindex="-1">{actionError}</p>{/if}
    </section>

    {#if situation === "ready" && fromMain && onBringInMainDraft}
      {@const line = mainDraftLine(fromMain, now)}
      <!-- On another draft: the Main draft's work this draft has not got yet, brought in only when asked (#524). -->
      <section class="section-card from-main" aria-labelledby="from-main-title">
        <div class="from-main-row">
          <span class="from-main-icon"><Icon name="cloud-download" size={18} /></span>
          <div class="from-main-text">
            <h3 id="from-main-title">{line.title}</h3>
            <p class="section-sub">{line.by}</p>
          </div>
          <button class="ghost" onclick={() => void bringInMainDraft()} disabled={busy}>{running === "bring-in" ? "Bringing them in…" : "Bring them in"}</button>
        </div>
      </section>
    {/if}

    {#if showWaiting && projectDir && compared}
      <!-- 2. What changed, on each side, and the selected file line by line. -->
      <WaitingChanges {projectDir} here={compared.here} online={compared.online} reason={compared.reason} {now} />
    {/if}

    {#if situation !== "no-versions" && projectDir}
      {#if versionsProblem}
        <p class="section-card problem warn">
          Automatic versions aren't working right now. Try Save a version. If that fails, close any other program that
          might be using your book folder.
        </p>
      {/if}
      <!-- 3. Everything else, out of the way. -->
      <div class="more">
        <button class="section-card more-card" aria-expanded={draftsOpen} onclick={() => (draftsShown = !draftsOpen)}>
          <Icon name="files" size={16} /><span><b>Drafts</b>{#if currentDraft}{" · "}{draftName(currentDraft.name)}{/if}</span>
          <span class="chev"><Icon name={draftsOpen ? "chevron-down" : "chevron-right"} size={14} /></span>
        </button>
        <button
          class="section-card more-card"
          onclick={() => onBrowseVersions?.()}
          onpointerenter={() => projectDir && void onlineCopy.versionsPage(projectDir)}
          onfocus={() => projectDir && void onlineCopy.versionsPage(projectDir)}
          disabled={!onBrowseVersions}
        >
          <Icon name="history" size={16} /><span><b>Saved versions</b>{#if page?.entries[0]}{" · "}last saved {agoFull(page.entries[0].timestamp, now)}{/if}</span>
          <span class="chev"><Icon name="chevron-right" size={14} /></span>
        </button>
        {#if situation === "ready"}
          <button class="section-card more-card" aria-expanded={toolsOpen} onclick={() => (troubleOpen = !toolsOpen)}>
            <Icon name="wrench" size={16} /><span><b>Something wrong with the online copy?</b></span>
            <span class="chev"><Icon name={toolsOpen ? "chevron-down" : "chevron-right"} size={14} /></span>
          </button>
        {/if}
      </div>

      {#if draftsOpen}
        <!-- Drafts: other lines of work (its repair banner places itself first). -->
        <RevisionsList {projectDir} hasOnlineCopy={!!diag.remoteUrl} disabled={busy} onChanged={draftsChanged} />
      {/if}

      {#if situation === "ready" && toolsOpen}
        <section class="trouble section-card" aria-label="Something wrong with the online copy?">
          <div class="tools">
            <div class="tool">
              <div>
                <strong>Check the connection</strong>
                {#if testResult}
                  <p class="result" class:failed={!testOk} role="status"><Icon name={testOk ? "circle-check" : "triangle-alert"} size={14} /> {testResult}</p>
                {/if}
                <p class="hint">Checks that Gutterpress can reach the online copy and that your sign-in works. Nothing is changed or uploaded.{#if backup?.state === "offline"}{" "}A network setting (a proxy or a firewall) can look like being offline.{/if}</p>
              </div>
              <button class="ghost small" onclick={() => void testConnection()} disabled={busy || testing}>{testing ? "Checking…" : "Check the connection"}</button>
            </div>
            {#if onOpenAccounts && onGitHub}
              <div class="tool">
                <div><strong>Sign in again</strong><p class="hint">Opens Accounts, where you sign in to GitHub again.</p></div>
                <button class="ghost small" onclick={onOpenAccounts}>Sign in again</button>
              </div>
            {/if}
            <div class="tool">
              <div><strong>Repair</strong><p class="hint">Fixes sending that keeps failing. Gutterpress sets this book's version history aside, downloads a fresh copy from the online copy, then puts your current files back on top. Your current files don't change.</p></div>
              <button class="ghost small" onclick={() => void askRepair()} disabled={busy}>{running === "repair" ? "Repairing…" : "Repair…"}</button>
            </div>
            {#if !moreOpen}
              <div class="tool more-tools"><button class="link" onclick={() => (moreOpen = true)}>More…</button></div>
            {:else}
              <div class="tool">
                <div><strong>Start over from the online copy</strong><p class="hint">The last resort. Keeps a safety folder with everything as it is now, downloads a fresh start from the online copy, then puts your files back on top. The book closes at the end.</p></div>
                <button
                  class="ghost small danger"
                  onclick={() => void startOver()}
                  onblur={() => (confirm = cancelInlineConfirm(confirm, "start-over"))}
                  disabled={busy}
                >{running === "start-over" ? "Working…" : confirm["start-over"] ? "Really start over?" : "Start over…"}</button>
              </div>
            {/if}
          </div>
        </section>
      {/if}
    {/if}
  {/if}
</div>


{#if wizardOpen && projectDir}
  <BackupWizard {projectDir} onClose={() => (wizardOpen = false)} onDone={wizardDone} onFailed={wizardFailed} />
{/if}

{#if repairAsk}
  <div class="dlg-backdrop" role="presentation" onclick={() => (repairAsk = false)}></div>
  <div class="dlg-shell repair-dialog" use:dialogBehavior={{ onClose: () => (repairAsk = false), labelledBy: "repair-title", initialFocus: ".dlg-ghost" }}>
    <header class="dlg-header"><h2 id="repair-title">Repair the online copy?</h2></header>
    <div class="dlg-body">
      <p>Repair sets this book's version history aside, downloads a fresh copy from the online copy, then puts your current files back on top. Your current files don't change, and you stay on the same draft. Then a version is saved and sent online. A draft that was only on this computer keeps its files and is sent online under its own name.</p>
      <p class:checking-aside={setAsideLoading}>{setAsideLoading ? "Checking what is only on this computer…" : setAsideText}</p>
    </div>
    <footer class="dlg-actions">
      <button class="dlg-ghost" onclick={() => (repairAsk = false)}>Cancel</button>
      <button class="dlg-primary app-btn-primary" onclick={() => void repair()} disabled={setAsideLoading}>Repair</button>
    </footer>
  </div>
{/if}

<style>
  @import "../styles/config-section-shared.css";
  @import "../styles/dialog-shell.css";

  .online-copy { display: flex; flex-direction: column; gap: 14px; }
  /* Drafts' repair banner is the first thing on the tab. */
  .online-copy > :global(.drafts-banner) { order: -1; }
  /* Focus lands on these after an action; they are not controls. */
  .online-copy, .done, .error { outline: none; }

  .section-card.status { border-left: 4px solid var(--app-border); }
  .section-card.status.ok { border-left-color: var(--app-success-strong); }
  .section-card.status.warn { border-left-color: var(--app-warning-border); }
  .section-card.status.pending { border-left-color: var(--app-info-text); }
  .status-row { display: flex; align-items: center; gap: 16px; padding: 18px 20px; }
  .status-icon {
    display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
    width: 44px; height: 44px; border-radius: 50%;
    background: var(--app-surface-sunken); color: var(--app-text-muted);
  }
  .status.ok .status-icon { background: var(--app-success-bg); color: var(--app-success-strong); }
  .status.warn .status-icon { background: var(--app-warning-bg); color: var(--app-warning-text); }
  .status.pending .status-icon { background: var(--app-info-bg); color: var(--app-info-text); }
  .status-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
  .status-text h3 { margin: 0; font-size: 16px; font-weight: 600; color: var(--app-text); overflow-wrap: anywhere; }
  .status-text p { margin: 0; font-size: 13px; line-height: 1.45; color: var(--app-text-secondary); overflow-wrap: anywhere; }
  .status-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; font-size: 13px; color: var(--app-text-secondary); }
  .status-meta > span { display: inline-flex; align-items: center; gap: 5px; overflow-wrap: anywhere; }
  .status-side { flex-shrink: 0; display: flex; flex-direction: column; align-items: flex-end; gap: 10px; }
  .status-side .auto { font-size: 13px; color: var(--app-text-secondary); }
  .status-action { display: flex; align-items: center; gap: 6px; }
  .status-action:empty { display: none; }
  /* Get latest: a quiet text button beside the one primary. */
  .status-action .quiet { border-color: transparent; background: none; color: var(--app-link); }
  .status-action .quiet:hover:not(:disabled) { color: var(--app-link-hover); background: var(--app-surface-hover); }
  .status-body {
    display: flex; flex-direction: column; align-items: flex-start; gap: 10px;
    padding: 0 20px 18px 80px;
  }
  .status-note { margin: 0; padding: 0 20px 16px 80px; font-size: 13px; }
  /* Another draft: the Main draft's work, waiting to be brought in (#524). */
  .from-main-row { display: flex; align-items: center; gap: 16px; padding: 14px 20px; }
  .from-main-icon {
    display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
    width: 44px; height: 44px; border-radius: 50%;
    background: var(--app-info-bg); color: var(--app-info-text);
  }
  .from-main-text { flex: 1; min-width: 0; }
  .from-main-text h3 { margin: 0; font-size: 14.5px; font-weight: 600; color: var(--app-text); overflow-wrap: anywhere; }
  .from-main-text .section-sub { margin: 2px 0 0; }
  .done { color: var(--app-success-text); }
  @media (max-width: 720px) {
    .status-row { flex-wrap: wrap; }
    .status-side { width: 100%; }
    .status-body, .status-note { padding-left: 20px; }
    .from-main-row { flex-wrap: wrap; }
  }

  /* The switch is Settings' (SettingsView.svelte), at the size of a line of text here. */
  .auto { display: inline-flex; align-items: center; gap: 6px; }
  .auto input[role="switch"] {
    appearance: none; flex-shrink: 0; position: relative; width: 30px; height: 18px; margin: 0;
    border: 1px solid var(--app-text-muted); border-radius: 9px; background: transparent; cursor: pointer;
  }
  .auto input[role="switch"]::before {
    content: ""; position: absolute; top: 3px; left: 3px; width: 10px; height: 10px;
    border-radius: 50%; background: var(--app-text-muted); transition: transform 0.15s;
  }
  .auto input[role="switch"]:checked { background: var(--app-focus-ring); border-color: var(--app-focus-ring); }
  .auto input[role="switch"]:checked::before { top: 1px; left: 1px; width: 14px; height: 14px; background: var(--app-text-on-accent); transform: translateX(12px); }
  .auto input[role="switch"]:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: 2px; }
  @media (prefers-reduced-motion: reduce) { .auto input[role="switch"]::before { transition: none; } }

  .spin {
    width: 11px; height: 11px; border-radius: 50%; flex-shrink: 0;
    border: 2px solid var(--app-border); border-top-color: var(--app-accent);
    animation: spin 0.9s linear infinite;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .spin { animation-duration: 3s; } }

  .problem { margin: 0; padding: 10px 16px; font-size: 13px; }
  .warn { color: var(--app-warning-text); }

  /* Drafts, Saved versions and the tools: three cards in a row, out of the way. */
  .more { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
  /* A row, though the shared card is a column. */
  .more .more-card {
    flex-direction: row; align-items: center; gap: 10px; margin: 0; padding: 12px 16px;
    font: inherit; font-size: 13px; text-align: left; color: var(--app-text-secondary); cursor: pointer;
  }
  .more-card:hover:not(:disabled) { background: var(--app-surface-hover); }
  .more-card b { font-weight: 600; color: var(--app-text); }
  .more-card > span:not(.chev) { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .more-card :global(svg) { flex-shrink: 0; color: var(--app-text-muted); }
  .chev { display: inline-flex; }
  @media (max-width: 720px) { .more { grid-template-columns: 1fr; } }

  .tools { display: flex; flex-direction: column; }
  .trouble { overflow: hidden; }
  .tool + .tool { border-top: 1px solid var(--app-border-subtle); }
  .tool {
    display: flex; align-items: center; justify-content: space-between; gap: 16px;
    padding: 10px 20px;
  }
  .tool.more-tools { justify-content: flex-start; }
  .tool strong { font-size: 13px; font-weight: 600; color: var(--app-text); }
  .tool .hint { margin-top: 2px; }
  .tool button { flex-shrink: 0; }
  .tool .danger { color: var(--app-error-text); border-color: var(--app-error-text); }
  .result { display: flex; align-items: center; gap: 6px; margin: 0; padding: 4px 0 0; font-size: 12px; color: var(--app-text-secondary); overflow-wrap: anywhere; }
  .result.failed { color: var(--app-error-text); }
  .result :global(svg) { color: var(--app-success-strong); flex-shrink: 0; }
  .result.failed :global(svg) { color: var(--app-error-text); }

  .repair-dialog { width: min(480px, 92vw); }
  .repair-dialog .dlg-actions { padding-top: 12px; }
  .repair-dialog :global(.dlg-ghost:focus-visible) { outline: 2px solid var(--app-focus-ring); outline-offset: 2px; }
  .repair-dialog .dlg-body { display: flex; flex-direction: column; gap: 10px; padding: 16px 18px 6px; font-size: 13px; line-height: 1.5; color: var(--app-text-secondary); }
  .repair-dialog .dlg-body p { margin: 0; }
  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--app-link);
    font-size: 12px;
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .link:hover { color: var(--app-link-hover); }
</style>
