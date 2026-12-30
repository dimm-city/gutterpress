<script lang="ts">
  /**
   * ProtectSheet — "Only on this computer": keep a copy of the book online,
   * inside the SyncSheet, one step at a time and never in a window over it:
   *
   *   1. Keep a copy of {book} online: the risk in one line, Continue with
   *      GitHub, Not now, and Use another service (how to send elsewhere).
   *   2. Sign in to GitHub (GitHubConnect runs the device flow). Skipped
   *      when GitHub is already signed in.
   *   3. Name your online copy: prefilled from the book's title, private, or
   *      "Use one I already made" (the cached list of empty ones). Then
   *      sending, and the host says "Copied online." and closes the sheet.
   *
   * A book that keeps versions also lists its drafts and opens Version history
   * from here, under the one line, as the Quiet sheet does: an online copy is
   * not needed for them, and this sheet is the only way to them while the
   * book has none.
   *
   * It does what the old wizard did (`api.remote.setUpBackup`). A failed send
   * keeps the empty online copy that was made, so Try again reuses it. Closing
   * the sheet while the book is sent lets it carry on; a failure then is the
   * host's to say (`onFailed`).
   *
   * PWA-clean (§8): api.* routes only.
   */
  import { onMount, type Snippet } from "svelte";
  import { api } from "#lib/api.ts";
  import { friendlyHostError, unwrapRouteError } from "#lib/errors.ts";
  import { suggestRepositoryName } from "#lib/backup-repo-name.ts";
  import { peekRepositories, refreshRepositories } from "#lib/routes/repo-list-cache.ts";
  import SyncSheet from "#lib/components/SyncSheet.svelte";
  import GitHubConnect from "#lib/components/GitHubConnect.svelte";
  import Icon from "#lib/components/Icon.svelte";
  import { OTHER_SERVER_GUIDE } from "#lib/components/GitServerForm.svelte";
  import type { RemoteConnection, RemoteRepository } from "#lib/platform/contract.ts";

  let {
    projectDir,
    bookTitle,
    noHistory = false,
    onTurnOnHistory,
    drafts,
    onBrowseVersions,
    onDone,
    onFailed,
    onClose,
  }: {
    projectDir: string;
    /** The book's title ("Keep a copy of The Toll Road online"). */
    bookTitle: string;
    /** A plain folder: version history is off and is turned on first. */
    noHistory?: boolean;
    /** Turn on version history (the page's own; it says how it went). */
    onTurnOnHistory: () => Promise<void>;
    /** The drafts list (the host's compact DraftsSheet), when the book keeps versions. */
    drafts?: Snippet;
    /** Version history (the host closes the sheet first), when the book keeps versions. */
    onBrowseVersions?: () => void;
    /** The book is online: the host reads its state again, says "Copied online. New writing is sent as you go." and closes the sheet. */
    onDone: () => void;
    /** Sending failed after the sheet was closed: the host says so. */
    onFailed: (message: string) => void;
    /** "Not now" and the close button: the pill stays. */
    onClose: () => void;
  } = $props();

  type Step = "start" | "other" | "signin" | "name" | "sending";
  let step = $state<Step>("start");
  let github = $state<RemoteConnection | null>(null);
  let repoName = $state("");
  let makePrivate = $state(true);
  let useExisting = $state(false);
  let emptyRepos = $state<RemoteRepository[]>([]);
  let reposLoading = $state(false);
  let reposError = $state<string | null>(null);
  let chosenRepo = $state("");
  let error = $state<string | null>(null);
  let starting = $state(false);
  /** What the host says it is doing while the book is sent ("Sending your book… (12 of 40 files)"), when it says. */
  let progress = $state<string | null>(null);
  let slow = $state(false);
  /** The sheet was closed while the book was still being sent: it carries on, and the host says how it went. */
  let closed = false;

  onMount(() => {
    void (async () => {
      github = await api.remote.getRemoteConnection().catch(() => null);
      try {
        repoName = suggestRepositoryName((await api.manifest.read(projectDir)).title);
      } catch {
        repoName = suggestRepositoryName(null);
      }
    })();
  });

  const TITLES: Record<Step, string> = {
    start: "",
    other: "Use another service",
    signin: "Sign in to GitHub",
    name: "Name your online copy",
    sending: "Sending your book…",
  };
  const title = $derived(step === "start" ? `Keep a copy of ${bookTitle} online` : TITLES[step]);

  async function continueWithGitHub(): Promise<void> {
    if (starting) return;
    error = null;
    if (noHistory) {
      starting = true;
      try {
        await onTurnOnHistory();
      } finally {
        starting = false;
      }
    }
    step = github?.connected ? "name" : "signin";
  }

  async function signedIn(): Promise<void> {
    github = await api.remote.getRemoteConnection().catch(() => github);
    step = "name";
  }

  /** The empty online copies this account has: the list from this session at once, a fresh one behind it. */
  async function chooseExisting(on: boolean): Promise<void> {
    useExisting = on;
    error = null;
    if (!on) return;
    const account = github?.username ?? "";
    const cached = peekRepositories(account);
    if (cached) emptyRepos = cached.filter((r) => r.maybeEmpty);
    else reposLoading = true;
    reposError = null;
    try {
      emptyRepos = (await refreshRepositories(account)).filter((r) => r.maybeEmpty);
      // Never preselect one: "maybe empty" is only a hint, and the real check runs when the book is sent.
      if (!emptyRepos.some((r) => r.fullName === chosenRepo)) chosenRepo = "";
    } catch (e) {
      if (!cached) reposError = friendlyHostError(e instanceof Error ? e.message : String(e));
    } finally {
      reposLoading = false;
    }
  }

  let sendStartedAt = 0;
  async function send(): Promise<void> {
    const picked = emptyRepos.find((r) => r.fullName === chosenRepo);
    if (useExisting && !picked) return;
    error = null;
    step = "sending";
    progress = null;
    slow = false;
    sendStartedAt = Date.now();
    const slowTimer = setTimeout(() => (slow = true), 20_000);
    const poll = setInterval(() => void readProgress(), 700);
    try {
      const result = await api.remote.setUpBackup(
        projectDir,
        useExisting ? { kind: "existing", owner: picked!.owner, name: picked!.name } : { kind: "create", name: repoName.trim(), private: makePrivate },
      );
      if (result.status !== "connected") {
        // The online copy was made but sending the book failed: it is empty, so keep it
        // selected and let "Try again" reuse it instead of creating a second one.
        if (result.repository) {
          emptyRepos = [result.repository, ...emptyRepos.filter((r) => r.fullName !== result.repository!.fullName)];
          chosenRepo = result.repository.fullName;
          useExisting = true;
        }
        error = result.message;
        // Not signed in (or signed out meanwhile): signing in again is the way forward, not a retry.
        const signIn = result.reason === "not-connected" || result.reason === "auth";
        if (signIn) github = { connected: false };
        step = signIn ? "signin" : "name";
        if (closed) onFailed(result.message);
        return;
      }
      onDone();
    } catch (e) {
      error = friendlyHostError(unwrapRouteError(e instanceof Error ? e.message : String(e)));
      step = "name";
      if (closed) onFailed(error ?? "Sending online didn't finish. Your work is safe on this computer.");
    } finally {
      clearTimeout(slowTimer);
      clearInterval(poll);
    }
  }

  async function readProgress(): Promise<void> {
    try {
      const { progress: p } = await api.remote.setUpBackupProgress(projectDir);
      // Only a step from this attempt: an older one left behind by an earlier try is ignored.
      if (p?.label && Date.parse(p.at) >= sendStartedAt - 1000) progress = p.label;
    } catch {
      // No progress to show: the plain "Sending your book…" stays.
    }
  }

  function close(): void {
    if (step === "sending") closed = true;
    onClose();
  }

  const open = (url: string) => void api.shell.openExternal(url).catch(() => {});
</script>

<!-- Signing in and sending have no footer: their controls are in the body. -->
<SyncSheet {title} onClose={close} onBack={step === "other" || step === "signin" || step === "name" ? () => ((error = null), (step = "start")) : undefined}
  footerStart={step === "start" ? otherService : undefined}
  actions={step === "start" || step === "other" || step === "name" ? actions : undefined}>
  {#if step === "start"}
    <p>If this computer is lost or broken, the book goes with it.</p>
    {#if drafts}
      <section aria-labelledby="protect-drafts">
        <h3 id="protect-drafts">Drafts</h3>
        {@render drafts()}
      </section>
    {/if}
    {#if onBrowseVersions}
      <button type="button" class="row-btn" onclick={onBrowseVersions}><Icon name="history" size={14} />Version history…</button>
    {/if}
  {:else if step === "other"}
    <p>Gutterpress can send to other services too, but the online copy has to be set up there first and then connected to this book with the tool that service gives you.</p>
    <button type="button" class="link" onclick={() => open(OTHER_SERVER_GUIDE)}>How to send there <Icon name="external-link" size={12} /></button>
  {:else if step === "signin"}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <GitHubConnect primary autoStart label="Sign in to GitHub" onConnected={() => void signedIn()} onCancel={() => (step = "start")} />
  {:else if step === "name"}
    <div class="name-step">
      <p class="ok"><Icon name="circle-check" size={14} /> Signed in to GitHub{github?.username ? ` as @${github.username}` : ""}.</p>
      {#if !useExisting}
        <label class="field">
          <span class="lbl">Name</span>
          <input class="input" bind:value={repoName} spellcheck="false" autocomplete="off" />
        </label>
        <label class="check">
          <input type="checkbox" bind:checked={makePrivate} />
          Private: only you can see it
        </label>
        <button type="button" class="link" onclick={() => void chooseExisting(true)}>Use one I already made</button>
      {:else}
        {#if reposLoading}
          <p class="muted" role="status">Searching your online copies…</p>
        {:else if reposError}
          <p class="error" role="alert">{reposError}</p>
        {:else if emptyRepos.length === 0}
          <p class="muted">No empty online copies found on your GitHub account. Make a new one on github.com and don't add any starting files, then come back.</p>
          <button type="button" class="app-btn app-btn-ghost" onclick={() => open("https://github.com/new")}>Open github.com to make one…</button>
        {:else}
          <label class="field">
            <span class="lbl">Choose an empty copy you made earlier</span>
            <select class="input" bind:value={chosenRepo}>
              <option value="" disabled>Choose one…</option>
              {#each emptyRepos as r (r.fullName)}
                <option value={r.fullName}>{r.fullName}{r.private ? " (private)" : ""}</option>
              {/each}
            </select>
          </label>
        {/if}
        <button type="button" class="link" onclick={() => void chooseExisting(false)}>Make a new one instead</button>
      {/if}
      {#if error}<p class="error" role="alert">{error}</p>{/if}
    </div>
  {:else}
    <p role="status">{progress ?? "Sending your book…"}</p>
    <div class="progress-track" aria-hidden="true"><div class="progress-fill"></div></div>
    {#if slow}<p class="muted" role="status">Taking longer than usual. You can close this and keep working.</p>{/if}
  {/if}
</SyncSheet>

{#snippet otherService()}
  <button type="button" class="link other-service" onclick={() => (step = "other")}>Use another service</button>
{/snippet}

{#snippet actions()}
  {#if step === "start"}
    <button type="button" class="app-btn app-btn-ghost" onclick={onClose}>Not now</button>
    <button type="button" class="app-btn app-btn-primary" disabled={starting} onclick={() => void continueWithGitHub()}><Icon name="github" size={14} /> Continue with GitHub</button>
  {:else if step === "other"}
    <button type="button" class="app-btn app-btn-primary" onclick={() => void continueWithGitHub()}><Icon name="github" size={14} /> Use GitHub instead</button>
  {:else if step === "name"}
    <button type="button" class="app-btn app-btn-primary" onclick={() => void send()} disabled={useExisting ? !chosenRepo : !repoName.trim()}>
      {error ? "Try again" : "Put my book online"}
    </button>
  {/if}
{/snippet}

<style>
  p { margin: 0; color: var(--app-text-secondary); }
  section { display: flex; flex-direction: column; gap: 4px; margin-top: 20px; }
  h3 { margin: 0; font-size: 14px; font-weight: 600; color: var(--app-text); }
  /* A plain row, as New draft: an icon and its words. */
  .row-btn {
    display: inline-flex; align-items: center; gap: 6px; min-height: 32px; margin-top: 8px; padding: 6px 8px;
    border: 0; border-radius: 6px; background: transparent; color: var(--app-text-secondary); font: inherit; font-size: 13px; cursor: pointer;
  }
  .row-btn:hover { background: var(--app-surface-hover); color: var(--app-text); }
  .row-btn:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: -2px; }
  .name-step { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; }
  .ok { display: flex; align-items: center; gap: 6px; color: var(--app-success-text); }
  .muted { font-size: 13px; color: var(--app-text-muted); }
  .error { color: var(--app-error-text); font-size: 13px; }
  .field { display: flex; flex-direction: column; gap: 5px; align-self: stretch; }
  .lbl { font-size: 13px; font-weight: 600; color: var(--app-text); }
  .input { box-sizing: border-box; width: 100%; padding: 7px 10px; font: inherit; font-size: 14px; }
  .check { display: flex; gap: 8px; align-items: center; font-size: 14px; color: var(--app-text); }
  .link {
    display: inline-flex; align-items: center; gap: 4px; align-self: flex-start; margin-top: 10px; padding: 0; border: 0; background: none;
    color: var(--app-link); font-size: 14px; cursor: pointer;
  }
  .name-step .link { margin-top: 0; }
  .link:hover { color: var(--app-link-hover); text-decoration: underline; text-underline-offset: 2px; }
  .link:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: 2px; border-radius: 2px; }
  .other-service { margin-top: 0; white-space: nowrap; }
  .progress-track { height: 6px; margin: 12px 0; border-radius: 3px; background: var(--app-surface-sunken); overflow: hidden; }
  .progress-fill { width: 35%; height: 100%; border-radius: 3px; background: var(--app-focus-ring); animation: slide 1.2s ease-in-out infinite alternate; }
  @keyframes slide { from { margin-left: 0; } to { margin-left: 65%; } }
</style>
