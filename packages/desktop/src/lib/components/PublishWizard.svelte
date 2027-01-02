<script lang="ts">
  /**
   * PublishWizard — the app's Publish view (ADR 0012 §6), opened from the
   * toolbar's Publish button. One page, no steps:
   *
   *   - the book's targets (shared with everyone who has the book), each ticked
   *     when this person sends it, with the file it receives. A target's
   *     settings and account open under its row, and so does its result.
   *   - "Add a target" at the end of the list.
   *   - Check only and Publish: the lib's one publish run, the same one
   *     `gutterpress publish` runs: one layout of the book, each file made once
   *     and checked against each target's rules, then sent.
   *
   * It names no target and builds, checks or sends nothing itself: it reads
   * the cards and the run's result, and asks the controller.
   *
   * Accounts are managed on the Accounts page; the view lists a target's saved
   * accounts, lets the person pick one for this book, and adds or replaces one
   * with the Accounts page's own form (PublishKeyForm). Which account they use,
   * a folder outside the book, a Drive folder of their own (#452), and which
   * targets they send are theirs: the host keeps those on this computer.
   *
   * PWA-clean + $effect-free (CLAUDE.md §8): the parent mounts this fresh via
   * {#if}, so loading runs in onMount.
   */
  import Icon from "#lib/components/Icon.svelte";
  import Spinner from "#lib/components/Spinner.svelte";
  import AppView from "#lib/components/AppView.svelte";
  import PublishKeyForm from "#lib/components/PublishKeyForm.svelte";
  import { replaceHint } from "#lib/accounts.ts";
  import { onMount } from "svelte";
  import type { ProblemEntry } from "#lib/platform/dtos.ts";
  import type { PublishBookResult, PublishProviderCard } from "#lib/platform/contract.ts";
  import type { PublishSectionController } from "#lib/routes/publish-section-controller.svelte.ts";
  import { isPathAtOrUnder, joinPath } from "#lib/platform/paths.ts";

  type TargetResult = PublishBookResult["targets"][number];
  type Finding = PublishBookResult["sourceFindings"][number];

  let {
    controller,
    projectDir,
    pickFolder,
    onShowInFolder,
    triggerEl,
    onClose,
    onNavigate,
    onManageAccounts,
    onReviewProblems,
  }: {
    controller: PublishSectionController;
    projectDir: string;
    /** Native folder dialog for a folder setting; null when closed. */
    pickFolder: (defaultPath: string) => Promise<string | null>;
    onShowInFolder: (path: string) => void;
    triggerEl?: HTMLButtonElement | undefined;
    onClose?: () => void;
    /** Reveal a finding in the editor (the "Go to" affordance). */
    onNavigate?: (entry: ProblemEntry) => void;
    /** Open the Accounts page (over this one) to see, replace or remove an account. */
    onManageAccounts?: () => void;
    /** Close this view and open the Problems list (the run's findings). */
    onReviewProblems?: () => void;
  } = $props();

  const FORMAT_NAMES: Record<PublishProviderCard["format"], string> = {
    pdf: "PDF",
    "pdf-screen": "Smaller PDF for screens",
    pdfx: "PDF/X for print",
    html: "Website",
  };
  const FINDINGS_SHOWN = 5;

  let bodyEl = $state<HTMLElement>();
  // The target whose settings are open; one at a time.
  let openId = $state<string | null>(null);
  let adding = $state(false);
  // The run just made here sent everything it could: closing is what is left.
  let finished = $state(false);

  // Per target: which account form is open — adding another account, or
  // replacing the key (or sign-in) of the selected one.
  let accountForm = $state<Record<string, "add" | "edit" | undefined>>({});
  // Per target: is the inline "New folder…" name form open (#221)?
  let addingFolder = $state<Record<string, boolean>>({});
  const ADD = "__add_account__";
  const NONE = "__no_account__";
  const NEW_FOLDER = "__new_folder__";

  const cards = $derived(controller.publishCards);
  const bookCards = $derived(controller.bookTargets);
  const otherCards = $derived(cards.filter((c) => !c.inBook));
  const sending = $derived(controller.sendingTargets);
  const needsAccount = (c: PublishProviderCard) => c.credentialRequired && !c.connected;
  const result = $derived(controller.result);
  const running = $derived(controller.running);
  const busy = $derived(running || controller.publishBusyId !== null);

  onMount(async () => {
    await controller.loadPublish();
    for (const card of sending) loadFolders(card);
  });

  /** A connected target's folder list (#221), and whether its folder can still be reached. */
  function loadFolders(card: PublishProviderCard | undefined) {
    if (card?.connected && card.destinations) void controller.loadDestinations(card.id);
  }

  async function close() {
    // A run is stopped with Stop, not by leaving; what was typed is saved first.
    if (!running && (await controller.saveDrafts())) onClose?.();
  }

  /** The path to show: relative to the book when it is inside it. */
  function displayPath(absPath: string): string {
    if (!projectDir || !isPathAtOrUnder(absPath, projectDir)) return absPath;
    return absPath.slice(projectDir.length).replace(/^[\\/]+/, "").replace(/\\/g, "/") || ".";
  }
  /** A message's paths, relative to the book. */
  const shortPaths = (text: string) => text.replaceAll(`${projectDir}/`, "").replaceAll(`${projectDir}\\`, "");
  const isAbsolute = (p: string) => /^(\/|[A-Za-z]:[\\/]|\\\\)/.test(p);
  const inBookPath = (p: string) => (isAbsolute(p) ? p : joinPath(projectDir, p));

  // ── The list ────────────────────────────────────────────────────────────────
  async function setSending(card: PublishProviderCard) {
    await controller.setSending(card.id, !card.sending);
    loadFolders(sending.find((c) => c.id === card.id));
  }
  async function addTarget(card: PublishProviderCard) {
    if (!(await controller.setInBook(card.id, true))) return;
    adding = false;
    // Its settings are the next thing to fill in, when it has any.
    if (card.fields.length > 0 || card.credentialRequired) toggleSettings(card.id, true);
  }
  function toggleSettings(id: string, open = openId !== id) {
    openId = open ? id : null;
    if (open) loadFolders(bookCards.find((c) => c.id === id));
  }
  /** What a target still needs from this person before it can be sent, "" for nothing. */
  function missing(card: PublishProviderCard): string {
    if (needsAccount(card)) {
      if (card.savedAccounts.length > 0) return "Choose an account";
      return card.connectKind === "oauth" ? "Needs sign-in" : "Needs a key";
    }
    return controller.publishDestinationStatus[card.id]?.state === "unreachable" ? "Choose a folder" : "";
  }
  type State = { text: string; tone: "ok" | "warn" | "error" };
  function stateOf(card: PublishProviderCard, t: TargetResult | undefined): State | null {
    if (!card.sending || running) return null;
    if (t?.status === "sent") return { text: t.outcome?.kind === "published" && t.outcome.path ? "Saved" : "Sent", tone: "ok" };
    if (t?.status === "prepared") return { text: "Ready to upload", tone: "ok" };
    if (t?.status === "checked") return { text: "Checked", tone: "ok" };
    if (t?.status === "held") return { text: "Held back", tone: "warn" };
    const needs = missing(card);
    if (needs) return { text: needs, tone: "warn" };
    return t?.status === "failed" ? { text: "Not sent", tone: "error" } : null;
  }

  // ── A target's settings ─────────────────────────────────────────────────────
  function draftValue(card: PublishProviderCard, key: string): string {
    return controller.publishConfigDrafts[card.id]?.[key] ?? card.config[key] ?? "";
  }
  async function chooseFolder(card: PublishProviderCard, key: string, placeholder = "") {
    const picked = await pickFolder(inBookPath(draftValue(card, key) || placeholder || "."));
    if (picked) controller.setPublishConfigDraft(card.id, key, picked);
  }
  function showAddForm(card: PublishProviderCard): boolean {
    return accountForm[card.id] === "add" || card.savedAccounts.length === 0;
  }
  function onAccountSelect(card: PublishProviderCard, value: string) {
    accountForm = { ...accountForm, [card.id]: value === ADD ? "add" : undefined };
    if (value !== ADD) void controller.selectCredential(card.id, value);
  }
  /** The form saved an account: this book uses it. */
  async function accountSaved(card: PublishProviderCard, account: string) {
    accountForm = { ...accountForm, [card.id]: undefined };
    await controller.selectCredential(card.id, account);
  }
  /** An account form is open: its own button is the view's one filled button. */
  const accountFormOpen = $derived(
    bookCards.some((c) => c.id === openId && c.credentialRequired && (showAddForm(c) || accountForm[c.id] === "edit")),
  );
  function closeAccountForm(card: PublishProviderCard) {
    accountForm = { ...accountForm, [card.id]: undefined };
  }
  function onDestinationSelect(card: PublishProviderCard, value: string) {
    if (value === NEW_FOLDER) {
      addingFolder = { ...addingFolder, [card.id]: true };
      return;
    }
    addingFolder = { ...addingFolder, [card.id]: false };
    const destination = (controller.publishDestinations[card.id] ?? []).find((d) => d.id === value);
    if (destination) void controller.selectDestination(card.id, destination);
  }
  /** A folder picked from the list is the one used: a typed folder name no longer counts, so it isn't asked for. */
  const folderPicked = (card: PublishProviderCard) =>
    !!card.destinations && ["book", "mine", "unreachable"].includes(controller.publishDestinationStatus[card.id]?.state ?? "");
  /** Folders that share a name are told apart by their place in the list
   *  (most recently changed first), so a person can choose among them (#452). */
  function folderLabel(dests: { id: string; title: string }[], i: number): string {
    const same = dests.filter((d) => d.title === dests[i]!.title);
    return same.length > 1 ? `${dests[i]!.title} (${same.indexOf(dests[i]!) + 1})` : dests[i]!.title;
  }
  async function doCreateDestination(card: PublishProviderCard) {
    await controller.createNewDestination(card.id);
    // Collapse the inline form only on success (keep it open, with the error).
    if (!controller.publishError) addingFolder = { ...addingFolder, [card.id]: false };
  }

  // ── The run ─────────────────────────────────────────────────────────────────
  async function run(intent: Parameters<typeof controller.publish>[0] = {}) {
    openId = null;
    adding = false;
    finished = false;
    await controller.publish(intent);
    finished = controller.published && !controller.result?.failure
      && !controller.result?.targets.some((t) => t.status === "held" || t.status === "failed");
    // A target that isn't set up stopped the run: its settings are what to fill in.
    if (controller.result?.failure?.code === "SETUP_INCOMPLETE") {
      toggleSettings(controller.result.targets.find((t) => t.status === "failed")?.id ?? "", true);
    }
    bodyEl?.closest(".app-view")?.scrollTo({ top: 0 });
  }
  const problems = (findings: Finding[]) => findings.filter((f) => f.severity !== "info");
  const bookProblems = $derived(problems(result?.sourceFindings ?? []));
  async function goTo(f: Finding) {
    if (!f.file || !(await controller.saveDrafts())) return;
    onNavigate?.({
      filePath: inBookPath(f.file),
      file: f.file,
      line: f.line,
      column: f.column,
      severity: f.severity,
      message: f.message,
      source: f.checkId,
    });
  }
  async function reviewProblems() {
    if (await controller.saveDrafts()) onReviewProblems?.();
  }
</script>

<AppView class="wizard" title="Publish your book" icon="cloud-upload" measure={860} onClose={close} {triggerEl}>
  <div class="dialog-body" bind:this={bodyEl}>
    {#if controller.publishError}
      <p class="error" role="alert">{controller.publishError}</p>
    {/if}

    {#if !running && result?.failure && result.failure.code !== "CANCELED"}
      {@const f = result.failure}
      <div class="failure" role="alert">
        <p class="error"><Icon name="circle-x" size={14} /> {f.message}</p>
        {#if f.code === "SOURCE_PROBLEMS"}{@render findingList(bookProblems.filter((p) => p.severity === "error"))}{/if}
        {#if f.detail}{@render rawError(f.detail)}{/if}
        {#if f.code === "TOO_WIDE"}
          <button class="app-btn app-btn-ghost" onclick={() => run({ allowShrink: true })}>Build anyway</button>
        {/if}
      </div>
    {:else if !running && bookProblems.length > 0}
      {@render foundProblems(bookProblems, "in the book")}
    {/if}

    {#if cards.length === 0}
      {#if !controller.publishError}<p class="muted">Loading targets…</p>{/if}
    {:else}
      <div class="list-box">
        {#if bookCards.length > 0}
          <div class="dest-row list-head" aria-hidden="true"><span></span><span>Send to</span><span class="dest-file">File</span></div>
          <ul class="dest-list" aria-label="The book's targets">
            {#each bookCards as card (card.id)}
              {@const t = result?.targets.find((x) => x.id === card.id)}
              {@const state = stateOf(card, t)}
              <li class="dest">
                <div class="dest-row" class:open={openId === card.id}>
                  <input id={`pw-send-${card.id}`} type="checkbox" checked={card.sending} disabled={busy} onchange={() => setSending(card)} />
                  <label class="dest-name" for={`pw-send-${card.id}`}>{card.label}{#if card.experimental}{" "}<span class="muted">Experimental</span>{/if}</label>
                  <span class="dest-file">
                    {#if card.formats && card.formats.length > 1}
                      <select
                        aria-label="File for {card.label}"
                        value={controller.effectiveFormat(card)}
                        disabled={busy}
                        onchange={(e) => controller.selectFormat(card.id, e.currentTarget.value as PublishProviderCard["format"])}
                      >
                        {#each card.formats as f (f)}<option value={f}>{FORMAT_NAMES[f]}</option>{/each}
                      </select>
                    {:else}
                      {FORMAT_NAMES[card.format]}
                    {/if}
                  </span>
                  <span class="dest-state {state?.tone}">
                    {#if state}<Icon name={state.tone === "ok" ? "circle-check" : state.tone === "warn" ? "triangle-alert" : "circle-x"} size={14} /> {state.text}{/if}
                  </span>
                  <button
                    class="app-btn app-btn-ghost small"
                    aria-label="Settings for {card.label}"
                    aria-expanded={openId === card.id}
                    onclick={() => toggleSettings(card.id)}
                    disabled={running}
                  >Settings</button>
                </div>
                {#if t && card.sending && !running}{@render targetResult(card, t)}{/if}
                {#if openId === card.id}{@render settings(card)}{/if}
              </li>
            {/each}
          </ul>
        {/if}

        {#if otherCards.length > 0}
          {#if bookCards.length > 0}
            <div class="add-head">
              <button class="link" aria-expanded={adding} onclick={() => (adding = !adding)} disabled={busy}>
                <Icon name={adding ? "chevron-down" : "plus"} size={14} /> Add a target
              </button>
            </div>
          {:else}
            <h2 class="add-head">Add a target</h2>
          {/if}
          {#if adding || bookCards.length === 0}
            <ul class="dest-list add-targets" aria-label="Targets to add">
              {#each otherCards as card (card.id)}
                <li class="add-row">
                  <span class="dest-name">{card.label}</span>
                  <span class="muted">{card.description}</span>
                  <button class="app-btn app-btn-ghost small" aria-label="Add {card.label}" onclick={() => addTarget(card)} disabled={busy}>Add</button>
                </li>
              {/each}
            </ul>
          {/if}
        {/if}
      </div>

      {#if bookCards.length > 0}
        <div class="settings-group">
          <label class="setting">
            <input type="checkbox" checked={!controller.skipChecks} disabled={running} onchange={(e) => (controller.skipChecks = !e.currentTarget.checked)} />
            Check the files before sending
          </label>
          {#if controller.sendsPdfx}
            <label class="setting">
              <input type="checkbox" checked={controller.jpegPrintImages} disabled={busy} onchange={(e) => controller.setJpegPrintImages(e.currentTarget.checked)} />
              Make the PDF/X smaller by saving its pictures as high-quality JPEGs
            </label>
          {/if}
        </div>

        <footer class="view-actions">
          <p class="progress-line" role="status">
            {#if running}<Spinner /> {controller.progress.at(-1)?.message ?? "Starting…"}
            {:else if result?.failure?.code === "CANCELED"}Stopped. Nothing more was sent.{/if}
          </p>
          {#if running}
            <button class="app-btn app-btn-ghost" onclick={controller.cancel}>Stop</button>
          {:else}
            <button class="app-btn app-btn-ghost" onclick={() => run({ checkOnly: true })} disabled={busy || sending.length === 0}>Check only</button>
            <button class="app-btn {finished || accountFormOpen ? 'app-btn-ghost' : 'app-btn-primary'}" onclick={() => run()} disabled={busy || sending.length === 0}>
              {controller.published ? "Publish again" : "Publish"}
            </button>
            {#if finished}<button class="app-btn {accountFormOpen ? 'app-btn-ghost' : 'app-btn-primary'}" onclick={close}>Done</button>{/if}
          {/if}
        </footer>
      {/if}
    {/if}
  </div>
</AppView>

{#snippet settings(card: PublishProviderCard)}
  {@const cardBusy = controller.publishBusyId === card.id}
  <section class="dest-more" aria-label="Settings for {card.label}">
    <p class="muted">{card.description}</p>

    {#if card.fields.length > 0 && !folderPicked(card)}
      <div class="fields">
        {#each card.fields as field (field.key)}
          <div class="field">
            <label for={`pw-${card.id}-${field.key}`}>{field.label}</label>
            <span class="key-row">
              <input
                id={`pw-${card.id}-${field.key}`}
                type="text"
                placeholder={field.placeholder ?? ""}
                value={draftValue(card, field.key)}
                oninput={(e) => controller.setPublishConfigDraft(card.id, field.key, e.currentTarget.value)}
              />
              {#if field.kind === "folder"}
                <button class="app-btn app-btn-ghost" onclick={() => chooseFolder(card, field.key, field.placeholder)} disabled={cardBusy}>Choose…</button>
              {/if}
            </span>
            {#if field.kind === "folder" && !isPathAtOrUnder(inBookPath(draftValue(card, field.key) || field.placeholder || "."), projectDir)}
              <p class="muted">This folder is outside the book, so it is saved for you only, and you confirm it each time you publish.</p>
            {/if}
          </div>
        {/each}
      </div>
    {/if}

    {#if card.credentialRequired}
      {#if card.savedAccounts.length > 0}
        <div class="field">
          <label for={`pw-${card.id}-account`}>Account</label>
          <select
            id={`pw-${card.id}-account`}
            value={showAddForm(card) ? ADD : card.connected ? card.selectedAccount : NONE}
            onchange={(e) => onAccountSelect(card, e.currentTarget.value)}
            disabled={cardBusy}
          >
            {#if !card.connected}<option value={NONE} disabled>Choose an account…</option>{/if}
            {#each card.savedAccounts as acc (acc.account)}
              <option value={acc.account}>{acc.account || card.connectKind === "oauth" ? acc.label.replace(`${card.label} — `, "") : "Default account"}</option>
            {/each}
            <option value={ADD}>Add another account…</option>
          </select>
          <span class="links">
            {#if card.connected && accountForm[card.id] === undefined}
              <button class="link" onclick={() => (accountForm = { ...accountForm, [card.id]: "edit" })} disabled={cardBusy}>
                {card.connectKind === "oauth" ? "Sign in again…" : "Replace key…"}
              </button>
            {/if}
            {#if onManageAccounts}<button class="link" onclick={onManageAccounts}>Manage accounts</button>{/if}
          </span>
        </div>
      {/if}

      {#if showAddForm(card)}
        <!-- Add an account with the Accounts page's own form; this book then uses it. -->
        <PublishKeyForm
          provider={card}
          askAccount={card.savedAccounts.length > 0}
          saved={card.savedAccounts.map((a) => ({ provider: card, account: a.account, label: a.label }))}
          checkValue={card.checkField ? draftValue(card, card.checkField.key) : undefined}
          takeFocus={accountForm[card.id] === "add"}
          onConnected={(account) => accountSaved(card, account)}
          onCancel={card.savedAccounts.length > 0 ? () => closeAccountForm(card) : undefined}
        />
      {:else if accountForm[card.id] === "edit"}
        <PublishKeyForm
          provider={card}
          account={card.selectedAccount}
          hint={replaceHint(card)}
          checkValue={card.checkField ? draftValue(card, card.checkField.key) : undefined}
          submitLabel="Save"
          takeFocus
          onConnected={(account) => accountSaved(card, account)}
          onCancel={() => closeAccountForm(card)}
        />
      {:else if card.connected}
        {#if card.destinations}
          {@const destBusy = controller.destinationsBusyId[card.id] === true}
          {@const dests = controller.publishDestinations[card.id] ?? []}
          {@const prompt = controller.destinationPrompt(card.id)}
          {@const pending = controller.pendingDestination[card.id]}
          {@const destState = controller.publishDestinationStatus[card.id]?.state}
          <div class="field">
            <label for={`pw-${card.id}-destination`}>{card.destinations.label}</label>
            <select
              id={`pw-${card.id}-destination`}
              value={addingFolder[card.id] ? NEW_FOLDER : (pending?.id ?? prompt.selected)}
              onchange={(e) => onDestinationSelect(card, e.currentTarget.value)}
              disabled={destBusy || cardBusy}
            >
              <option value="">{destBusy ? "Loading folders…" : "Choose a folder…"}</option>
              {#each dests as d, i (d.id)}
                <option value={d.id}>{folderLabel(dests, i)}</option>
              {/each}
              {#if card.destinations.canCreate}
                <option value={NEW_FOLDER}>New folder…</option>
              {/if}
            </select>
            {#if addingFolder[card.id]}
              <div class="key-row">
                <input
                  type="text"
                  placeholder="Folder name"
                  aria-label="New folder name"
                  value={controller.newDestinationDrafts[card.id] ?? ""}
                  oninput={(e) => controller.setNewDestinationDraft(card.id, e.currentTarget.value)}
                  onkeydown={(e) => { if (e.key === "Enter") doCreateDestination(card); }}
                />
                <button class="app-btn app-btn-ghost" onclick={() => doCreateDestination(card)} disabled={cardBusy}>Create</button>
              </div>
            {/if}
            {#if pending}
              <!-- Changing the book's folder is the team's destination (#452 case 7): say so before saving. -->
              <p class="warn" role="alert"><Icon name="triangle-alert" size={14} /> This changes the folder for everyone who publishes this book.</p>
              <div class="key-row">
                <button class="app-btn app-btn-ghost" onclick={() => controller.confirmBookDestination(card.id)} disabled={cardBusy}>Change it for everyone</button>
                <button class="app-btn app-btn-ghost" onclick={() => controller.cancelBookDestination(card.id)}>Cancel</button>
              </div>
            {/if}
            {#if prompt.message}<p class="muted">{prompt.message}</p>{/if}
            {#if destState === "unset" || destState === "by-name"}
              <p class="muted">A name typed under Drive folder is made in your Drive the first time you publish.</p>
            {/if}
            {#if prompt.canUseBook || prompt.canChooseOwn}
              <span class="links">
                {#if prompt.canUseBook}<button class="link" onclick={() => controller.useBookDestination(card.id)} disabled={cardBusy}>Use the book's folder</button>{/if}
                {#if prompt.canChooseOwn}<button class="link" onclick={() => controller.chooseOwnDestination(card.id)} disabled={cardBusy}>Use a different folder just for me</button>{/if}
              </span>
            {/if}
            {#if controller.destinationsError[card.id]}<p class="error">{controller.destinationsError[card.id]}</p>{/if}
          </div>
        {/if}
      {/if}
    {:else if card.kind === "plugin"}
      <p class="muted">
        It handles its own sign-in. Its settings are in manifest.yaml, in the
        <code>{card.id.startsWith("@") ? `"${card.id}"` : card.id}</code> entry under <code>publish:</code>.
      </p>
    {/if}

    <button class="link danger" onclick={() => controller.setInBook(card.id, false)} disabled={busy}>Remove from book</button>
  </section>
{/snippet}

{#snippet targetResult(card: PublishProviderCard, t: TargetResult)}
  {@const out = t.outcome}
  {@const found = problems(t.findings)}
  {@const file = out?.kind === "published" ? out.path : out ? undefined : t.file}
  {#if t.status !== "waiting" && !(t.status === "not-connected" && card.connected)}
    <div class="dest-more" role="status">
      {#if t.status === "failed"}
        {#if t.failure?.code === "SETUP_INCOMPLETE"}
          {#each t.issues.filter((i) => i.severity === "error") as issue (issue.id)}<p class="error">{issue.message}</p>{/each}
        {:else}
          <p class="error">{t.failure?.message}</p>
          {#if t.failure?.detail}{@render rawError(t.failure.detail)}{/if}
        {/if}
      {:else if t.status === "held"}
        {@render findingList(found.filter((f) => f.severity === "error"))}
      {:else if out?.kind === "guided"}
        <ol class="checklist">{#each out.checklist as step, i (i)}<li>{step}</li>{/each}</ol>
        <div class="key-row">
          <button class="app-btn app-btn-ghost" onclick={() => controller.openPublishUrl(out.openUrl)}>Open upload page <Icon name="external-link" size={12} /></button>
          <button class="app-btn app-btn-ghost" onclick={() => onShowInFolder(out.packageDir)}>Show package folder</button>
        </div>
      {:else if out}
        {#if out.detail && !out.path}<p>{shortPaths(out.detail)}</p>{/if}
        {#if out.followUp?.length}<ol class="checklist">{#each out.followUp as step, i (i)}<li>{step}</li>{/each}</ol>{/if}
        {#if out.url}<button class="link" onclick={() => controller.openPublishUrl(out.url!)}>View it online <Icon name="external-link" size={12} /></button>{/if}
      {/if}
      {#if t.status === "not-connected"}<p>Not sent. Its file is ready for you to upload.</p>{/if}
      {#if file}
        <p class="file"><code>{displayPath(file)}</code> <button class="link" onclick={() => onShowInFolder(file)}>Show in folder</button></p>
      {/if}
      {#if t.status === "held"}
        <button class="app-btn app-btn-ghost" onclick={() => run({ targets: [t.id], sendAnyway: [t.id] })} disabled={busy}>Send anyway</button>
      {:else if t.status === "failed" && t.failure?.code !== "SETUP_INCOMPLETE"}
        <button class="app-btn app-btn-ghost" onclick={() => run({ targets: [t.id] })} disabled={busy}>Try again</button>
      {/if}
      <!-- What sending noticed (an error is already in its failure). -->
      {#each t.issues.filter((i) => i.severity !== "error") as issue (issue.id)}
        <p class="warn"><Icon name="triangle-alert" size={14} /> {issue.message}</p>
      {/each}
      {#if t.status !== "held" && found.length > 0}{@render foundProblems(found, "in this file")}{/if}
    </div>
  {/if}
{/snippet}

{#snippet foundProblems(found: Finding[], where: string)}
  {@const noun = found.some((f) => f.severity === "error") ? "problem" : "warning"}
  <details class="found">
    <summary><Icon name="triangle-alert" size={14} /> {found.length} {noun}{found.length === 1 ? "" : "s"} {where}</summary>
    {@render findingList(found)}
  </details>
{/snippet}

{#snippet rawError(detail: string)}
  <details class="status-raw">
    <summary>Show details</summary>
    <pre>{detail}</pre>
    <p class="muted">The app log has the full error: Troubleshooting &gt; Logs on the start screen.</p>
  </details>
{/snippet}

{#snippet findingList(found: Finding[])}
  <ul class="issues">
    {#each found.slice(0, FINDINGS_SHOWN) as f, i (f.checkId + i)}
      <li>
        <span>{f.message}{#if f.page}{" "}(page {f.page}){/if}{#if f.detail}<span class="muted">{f.detail}</span>{/if}</span>
        {#if f.file && f.line && onNavigate}<button class="link" onclick={() => goTo(f)}>Go to</button>{/if}
      </li>
    {/each}
    {#if onReviewProblems}
      <li><button class="link" onclick={reviewProblems}>{found.length > FINDINGS_SHOWN ? `Show all ${found.length} in Problems` : "Review in Problems"}</button></li>
    {/if}
  </ul>
{/snippet}

<style>
  .dialog-body { display: flex; flex-direction: column; gap: 16px; font-size: 13px; color: var(--app-text-secondary); }
  .dialog-body p { margin: 0; }
  .muted { font-size: 12px; font-weight: 400; color: var(--app-text-muted); }
  .error, .warn { display: flex; align-items: flex-start; gap: 6px; }
  .error { color: var(--app-error-text); }
  .warn { color: var(--app-warning-text); }
  .dialog-body :is(.error, .warn, summary) :global(svg) { flex-shrink: 0; margin-top: 2px; }
  .failure { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
  code { font-size: 12px; overflow-wrap: anywhere; }
  .app-btn.small { height: 28px; padding: 0 10px; font-size: 12px; }
  .link { display: inline-flex; align-items: center; gap: 4px; padding: 0; border: 0; background: none; font-size: 13px; color: var(--app-link); cursor: pointer; }
  .link.danger { align-self: flex-start; color: var(--app-error-text); }
  .links { display: flex; flex-wrap: wrap; gap: 4px 16px; }

  /* ── The targets: one box, one row each; settings and results under the row ── */
  .list-box { border: 1px solid var(--app-border); border-radius: 6px; background: var(--app-surface); overflow: hidden; }
  .dest-list { list-style: none; margin: 0; padding: 0; }
  .dest, .add-head, .add-row { border-top: 1px solid var(--app-border-subtle); }
  .dest-row {
    position: relative; display: grid; grid-template-columns: 16px minmax(0, 1fr) 200px 150px 68px;
    align-items: center; gap: 4px 12px; min-height: 44px; padding: 4px 14px;
  }
  .dest-row:not(.list-head, .open):hover { background: var(--app-surface-hover); }
  .dest-row.open { background: var(--app-accent-subtle); }
  .dest-row input { margin: 0; }
  .list-head { min-height: 32px; font-size: 12px; font-weight: 500; color: var(--app-text-muted); }
  .dest-name { font-weight: 500; color: var(--app-text); }
  /* The whole row ticks the target; its menu and button stay on top. */
  label.dest-name { cursor: pointer; }
  label.dest-name::after { content: ""; position: absolute; inset: 0; }
  .dest-row :is(input, select, button) { position: relative; z-index: 1; }
  .dest-file select { width: 100%; height: 28px; padding: 0 6px; font-size: 13px; }
  .dest-state { display: flex; align-items: center; gap: 6px; }
  .dest-state.ok :global(svg) { color: var(--app-success-text); }
  .dest-state.warn { color: var(--app-warning-text); }
  .dest-state.error { color: var(--app-error-text); }
  /* Under a row, in line with its name. */
  .dest-more { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; padding: 12px 14px 16px 42px; }
  div.dest-more { gap: 8px; padding-top: 0; }
  .dest-row.open + div.dest-more { padding-top: 12px; }
  div.dest-more:not(:has(> *)) { display: none; }
  div.dest-more + section.dest-more { padding-top: 0; }

  .add-head { margin: 0; padding: 12px 14px; font-size: 13px; font-weight: 500; color: var(--app-text); }
  div.add-head { position: relative; font-weight: 400; }
  div.add-head:hover, .add-row:hover { background: var(--app-surface-hover); }
  .list-box > .add-head:first-child { border-top: 0; }
  .add-row { position: relative; display: grid; grid-template-columns: 180px minmax(0, 1fr) auto; align-items: center; gap: 2px 12px; min-height: 44px; padding: 4px 14px; }
  .add-row button::after, .add-head button::after { content: ""; position: absolute; inset: 0; }

  /* ── A target's settings ── */
  .fields { align-self: stretch; display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px 16px; }
  .field { display: flex; flex-direction: column; gap: 6px; width: 100%; max-width: 420px; }
  .field label { font-weight: 600; color: var(--app-text); }
  .field :is(input, select) { box-sizing: border-box; width: 100%; padding: 7px 9px; font-size: 13px; }
  .key-row { display: flex; flex-wrap: wrap; gap: 8px; }
  .key-row button { white-space: nowrap; }
  .key-row input { flex: 1; min-width: 0; }
  .settings-group { display: flex; flex-direction: column; gap: 8px; }
  .setting { display: flex; align-items: center; gap: 12px; padding-left: 15px; cursor: pointer; }
  .setting input { flex-shrink: 0; margin: 0; }

  /* ── Results ── */
  .checklist { margin: 0; padding-left: 18px; line-height: 1.6; }
  .file { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 12px; }
  summary { display: flex; align-items: flex-start; gap: 6px; width: fit-content; cursor: pointer; }
  .found > summary { color: var(--app-warning-text); }
  .found > summary::after { content: "Show"; margin-left: 6px; color: var(--app-link); }
  .found[open] > summary::after { content: "Hide"; }
  .issues { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
  .issues li { display: flex; align-items: baseline; gap: 12px; }
  .issues .muted { display: block; }
  .issues button { flex-shrink: 0; }
  .found .issues { margin: 8px 0 0 20px; }
  .status-raw > summary { color: var(--app-link); }
  .status-raw pre { margin: 8px 0; padding: 8px; border: 1px solid var(--app-border); border-radius: 6px; font-size: 12px; white-space: pre-wrap; overflow: auto; }

  /* Pinned to the bottom of the view, so Publish stays in reach under a long list. */
  .view-actions { position: sticky; bottom: 0; z-index: 2; display: flex; align-items: center; gap: 8px; padding: 14px 0; border-top: 1px solid var(--app-border-subtle); background: var(--app-bg); }
  .progress-line { flex: 1; display: flex; align-items: center; gap: 8px; min-width: 0; color: var(--app-text); }

  @media (max-width: 720px) {
    .list-head { display: none; }
    .dest-list:first-of-type .dest:first-child { border-top: 0; }
    .dest-row { grid-template-columns: 16px minmax(0, 1fr) auto; padding: 8px 14px; }
    .dest-row > .dest-file, .dest-row > .dest-state { grid-column: 2; }
    .dest-row > .dest-state:empty { display: none; }
    .dest-row > button { grid-column: 3; grid-row: 1; }
    .add-row { grid-template-columns: minmax(0, 1fr) auto; padding: 8px 14px; }
    .add-row .muted { grid-row: 2; grid-column: 1; }
    .add-row button { grid-column: 2; grid-row: 1 / span 2; }
  }
</style>
