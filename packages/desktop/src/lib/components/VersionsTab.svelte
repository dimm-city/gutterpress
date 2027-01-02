<script lang="ts">
  /**
   * VersionsTab — History: the versions of the open draft: pick a version, see one of
   * its files beside the book now (or the version as pages), and put that file,
   * all the files it changed, or the whole book back.
   *
   * The list is grouped by day, and within a day a run of automatic versions
   * folds into an editing session that names the files it touched. What each
   * version changed loads as its row scrolls into view (VersionChangesController),
   * never a whole page up front, so listing stays quick. ↑/↓ move through the
   * versions, ←/→ through the selected one's files.
   * PWA-clean (§8): api.* routes only.
   */
  import { onDestroy, onMount, tick } from "svelte";
  import FirstLine from "#lib/components/FirstLine.svelte";
  import Icon from "#lib/components/Icon.svelte";
  import ListAndFile from "#lib/components/ListAndFile.svelte";
  import PreviewFrame from "#lib/components/PreviewFrame.svelte";
  import Spinner from "#lib/components/Spinner.svelte";
  import VersionCompareView, { type ComparedTexts } from "#lib/components/VersionCompareView.svelte";
  import { api, type RestoreSource, type VersionEntry, type VersionFileChange } from "#lib/api.ts";
  import { friendlyHostError } from "#lib/errors.ts";
  import type { PreviewClient } from "#lib/preview-client.ts";
  import { FEW, firstLine } from "#lib/routes/changes-screen.ts";
  import { VersionChangesController } from "#lib/routes/version-changes-controller.svelte.ts";
  import { editingSessions, fileName, fileNames, folderOf, groupVersionsByDay, pickFile, rowTitle, sessionTitle, timeSpan, type TimelineRow } from "#lib/routes/version-timeline.ts";
  import type { StatusActionId, StatusLine } from "#lib/save-status.ts";

  let { projectDir, line, busy, onAction, onSaveVersion, onRestore }: {
    projectDir: string;
    line: StatusLine;
    busy: boolean;
    onAction: (id: StatusActionId) => void;
    /** Ask for a name and save a version; false when none was saved. */
    onSaveVersion: () => Promise<boolean>;
    onRestore: (file: string | null, from: RestoreSource, to: string, gone: boolean) => Promise<boolean>;
  } = $props();

  const first = $derived(firstLine("versions", line));
  const off = $derived(line.key === "no-history");

  let entries = $state.raw<VersionEntry[]>([]);
  let hasMore = $state(false);
  let loading = $state(true);
  let loadingOlder = $state(false);
  let error = $state<string | null>(null);
  let listOpen = $state(true);
  /** Goes up when files changed, so the comparison is read again. */
  let stamp = $state(0);

  /** What each version changed: a row's as it scrolls into view, the selected one's first. */
  const changesOf = new VersionChangesController((id) => api.vcs.versionChanges(projectDir, id));
  const days = $derived(groupVersionsByDay(entries, Date.now()).map((day) => ({ ...day, rows: editingSessions(day.entries) })));
  /** Open sessions, by key. */
  let expanded = $state<Record<string, boolean>>({});

  let selected = $state.raw<VersionEntry | null>(null);
  const files = $derived(selected ? (changesOf.loaded[selected.id] ?? null) : null);
  let filesError = $state<string | null>(null);
  /** The file the author last chose; kept open on other versions that changed it too. */
  let wanted = $state<string | null>(null);
  const openPath = $derived(files ? pickFile(files, wanted) : null);
  /** The version whose files are all listed: a long list starts with its first rows, and always reaches the open one. */
  let all = $state<string | null>(null);
  const listed = (changed: VersionFileChange[], id: string) =>
    all === id ? changed : changed.slice(0, Math.max(FEW, changed.findIndex((f) => f.path === openPath) + 1));
  /** The open file is the same in the version and the book now. */
  let same = $state(false);

  /** The selected version is shown as pages instead of compared. */
  let pages = $state(false);
  let pagesUrl = $state<string | null>(null);
  let pagesError = $state<string | null>(null);

  const message = (e: unknown): string => friendlyHostError(e instanceof Error ? e.message : String(e));

  /** Read the newest versions, above the older ones already shown. */
  async function load(newest = false): Promise<void> {
    loading = true;
    error = null;
    try {
      const page = await changesOf.listFirst(api.vcs.listSnapshotsPage(projectDir, { limit: Math.max(100, entries.length) }));
      const last = entries.findIndex((e) => e.id === page.entries.at(-1)?.id);
      const older = last < 0 ? [] : entries.slice(last + 1);
      entries = [...page.entries, ...older];
      if (!older.length) hasMore = page.hasMore;
      const kept = newest ? undefined : entries.find((e) => e.id === selected?.id);
      await select(kept ?? entries[0] ?? null);
    } catch (e) {
      error = message(e);
    } finally {
      loading = false;
    }
  }

  async function loadOlder(): Promise<void> {
    const last = entries.at(-1);
    if (!last || loadingOlder) return;
    loadingOlder = true;
    error = null;
    try {
      const page = await changesOf.listFirst(api.vcs.listSnapshotsPage(projectDir, { before: last.id }));
      entries = [...entries, ...page.entries];
      hasMore = page.hasMore;
    } catch (e) {
      error = message(e);
    } finally {
      loadingOlder = false;
    }
  }

  export async function refresh(filesChanged: boolean): Promise<void> {
    if (off) return;
    if (filesChanged) stamp++;
    await load();
  }

  async function select(entry: VersionEntry | null): Promise<void> {
    const another = entry?.id !== selected?.id;
    selected = entry;
    filesError = null;
    if (!entry) return;
    const session = days.flatMap((d) => d.rows).find((r) => r.kind === "session" && r.entries.some((e) => e.id === entry.id));
    if (session) expanded[session.key] = true;
    if (pages && (another || pagesError)) void openPages(entry);
    try {
      await changesOf.load(entry.id);
    } catch (e) {
      if (selected?.id === entry.id) filesError = message(e);
    }
  }

  async function save(): Promise<void> {
    if (await onSaveVersion()) await load(true);
  }

  /** Put files, or the whole book (null), back to the selected version. */
  async function restore(file: VersionFileChange | null): Promise<void> {
    if (await onRestore(file && file.path, { version: selected!.id }, "this version", file?.kind === "removed")) await refresh(true);
  }

  async function texts(id: string, path: string): Promise<ComparedTexts> {
    const t = await api.vcs.compareFile(projectDir, id, path);
    return t.binary ? t : { binary: false, before: t.then, after: t.now };
  }

  // ── As pages ──────────────────────────────────────────────────────────────
  async function openPages(entry: VersionEntry): Promise<void> {
    pagesUrl = null;
    pagesError = null;
    try {
      // null: a later open or close replaced this one before it started.
      const opened = await api.vcs.openVersionPreview(projectDir, entry.id);
      if (opened && pages && selected?.id === entry.id) pagesUrl = opened.url;
    } catch (e) {
      if (selected?.id === entry.id) pagesError = message(e);
    }
  }
  function closePages(): void {
    pagesUrl = null;
    void api.vcs.closeVersionPreview().catch(() => {});
  }
  function showPages(on: boolean): void {
    if (on === pages) return;
    pages = on;
    if (pages) void openPages(selected!);
    else closePages();
  }

  // ── Rows coming into and leaving the list's view ──────────────────────────
  let observer: IntersectionObserver | null = null;
  const rowIds = new WeakMap<Element, string[]>();
  function inView(node: HTMLElement, ids: string[]) {
    observer ??= new IntersectionObserver(
      (seen) => {
        for (const row of seen) for (const id of rowIds.get(row.target) ?? []) row.isIntersecting ? changesOf.show(id) : changesOf.hide(id);
      },
      // A little ahead of the view, so a row scrolled to usually has its files already.
      { root: node.closest("nav"), rootMargin: "120px 0px" },
    );
    rowIds.set(node, ids);
    observer.observe(node);
    return {
      destroy() {
        observer?.unobserve(node);
        for (const id of ids) changesOf.hide(id);
      },
    };
  }

  /** ↑/↓, Home/End: move through the versions; landing on one selects it. */
  async function onListKeydown(e: KeyboardEvent): Promise<void> {
    if (e.altKey || e.ctrlKey || e.metaKey || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const list = e.currentTarget as HTMLElement;
    // An open session's own row is passed over: its versions are listed under it.
    const stops = [...list.querySelectorAll<HTMLElement>('[data-stop]:not([aria-expanded="true"])')];
    if (!stops.length) return;
    e.preventDefault();
    let at = stops.indexOf(document.activeElement as HTMLElement);
    if (at < 0) at = stops.findIndex((s) => s.dataset.stop === selected?.id);
    const down = e.key === "ArrowDown" || e.key === "Home";
    const next = e.key === "Home" ? 0 : e.key === "End" ? stops.length - 1 : Math.min(stops.length - 1, Math.max(0, at + (down ? 1 : -1)));
    const key = stops[next]!.dataset.stop;
    // A closed session opens on the version the move comes to: its newest going down, its oldest going up.
    const session = days.flatMap((d) => d.rows).find((r) => r.kind === "session" && r.key === key);
    const entry = session?.kind === "session" ? session.entries.at(down ? 0 : -1) : entries.find((v) => v.id === key);
    if (!entry) return;
    void select(entry);
    await tick();
    const row = list.querySelector<HTMLElement>(`[data-stop="${entry.id}"]`);
    row?.focus();
    row?.scrollIntoView({ block: "nearest" });
  }

  /** ←/→ anywhere but the tabs or the comparison's text: the selected version's previous or next file. */
  function onWindowKeydown(e: KeyboardEvent): void {
    if (e.altKey || e.ctrlKey || e.metaKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    if (pages || !files || (e.target as HTMLElement | null)?.closest("input, [role=tab], [role=dialog], .cm-editor")) return;
    const next = files[files.findIndex((f) => f.path === openPath) + (e.key === "ArrowRight" ? 1 : -1)];
    if (!next) return;
    e.preventDefault();
    wanted = next.path;
  }

  function choose(entry: VersionEntry): void {
    if ((changesOf.loaded[entry.id]?.length ?? 2) < 2) listOpen = false;
    void select(entry);
  }

  onMount(() => {
    if (!off) void load();
  });
  onDestroy(() => {
    observer?.disconnect();
    closePages();
  });
</script>

<svelte:window onkeydown={onWindowKeydown} />

{#snippet under(rows: VersionEntry[])}
  {[timeSpan(rows), [...new Set(rows.map((e) => e.author).filter(Boolean))].join(", ")].filter(Boolean).join(" · ")}
  {#if rows.some((e) => e.backedUp === false)}· <span class="local"><Icon name="cloud-off" size={11} /> not online yet</span>{/if}
{/snippet}

{#snippet restoreIcon(label: string, disabled: boolean, file: VersionFileChange | null)}
  <button class="cs-icon" title={label} aria-label={label} {disabled} onclick={() => void restore(file)}><Icon name="rotate-ccw" size={14} /></button>
{/snippet}

{#snippet versionRow(entry: VersionEntry)}
  {@const changed = changesOf.loaded[entry.id]}
  {@const open = selected?.id === entry.id}
  <li use:inView={[entry.id]}>
    <div class="row">
      <button class="version" aria-current={open ? "true" : undefined} tabindex={open ? 0 : -1} data-stop={entry.id} onclick={() => choose(entry)}>
        <span class="mark">{#if changed && changed.length > 1}<Icon name={open ? "chevron-down" : "chevron-right"} size={14} />{/if}</span>
        <span>{rowTitle(entry.message, changed)}<small>{@render under([entry])}</small></span>
      </button>
      {#if open}{@render restoreIcon("Restore the whole book to this version…", busy, null)}{/if}
    </div>
    {#if open && changed && changed.length > 1}
      <div class="files">
        <ul aria-label="Files in this version">
          {#each listed(changed, entry.id) as f (f.path)}
            <li class="row">
              <button class="cs-row" aria-current={f.path === openPath ? "true" : undefined} title={f.path} onclick={() => { wanted = f.path; listOpen = false; }}>
                <Icon name="file-text" size={14} /><span class="cs-file"><span class="cs-name">{fileName(f.path)}</span><span class="cs-folder">{folderOf(f.path)}</span></span>
              </button>
              {@render restoreIcon(`Restore ${fileName(f.path)}`, busy || (same && f.path === openPath), f)}
            </li>
          {/each}
        </ul>
        {#if listed(changed, entry.id).length < changed.length}<button class="cs-btn" onclick={() => (all = entry.id)}>Show all {changed.length} files</button>{/if}
      </div>
    {/if}
  </li>
{/snippet}

{#snippet sessionRow(row: Extract<TimelineRow<VersionEntry>, { kind: "session" }>)}
  {@const open = !!expanded[row.key]}
  {@const names = fileNames(row.entries.flatMap((e) => changesOf.loaded[e.id] ?? []))}
  <li>
    <button
      class="version"
      aria-expanded={open}
      tabindex={!open && row.entries.some((e) => e.id === selected?.id) ? 0 : -1}
      data-stop={row.key}
      use:inView={row.entries.map((e) => e.id)}
      onclick={() => (expanded[row.key] = !open)}
    >
      <span class="mark"><Icon name={open ? "chevron-down" : "chevron-right"} size={14} /></span>
      <span>{sessionTitle(row.entries.length)}<small>{names}</small><small>{@render under(row.entries)}</small></span>
    </button>
    {#if open}<ul class="session">{#each row.entries as entry (entry.id)}{@render versionRow(entry)}{/each}</ul>{/if}
  </li>
{/snippet}

<ListAndFile label="Versions" bind:open={listOpen}>
  {#snippet list()}
    {#if first}<FirstLine line={first} {busy} onAction={(id) => (id === "save-version" ? void save() : onAction(id))} />{/if}
    {#if !off}
      {#if first?.primary?.id !== "save-version"}
        <button class="cs-btn save" onclick={() => void save()}><Icon name="plus" size={14} /> Save a version</button>
      {/if}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div onkeydown={(e) => void onListKeydown(e)}>
        {#each days as day (day.key)}
          <h2 class="day">{day.label}</h2>
          <ul>
            {#each day.rows as row (row.key)}
              {#if row.kind === "session"}{@render sessionRow(row)}{:else}{@render versionRow(row.entry)}{/if}
            {/each}
          </ul>
        {/each}
      </div>
      {#if error}
        <p class="cs-note error" role="alert">Couldn't list the versions. {error}</p>
        <button class="cs-btn save" onclick={() => void (entries.length ? loadOlder() : load())}>Try again</button>
      {:else if loading && !entries.length}
        <p class="cs-note" role="status">Listing the versions…</p>
      {:else if !entries.length}
        <p class="cs-note">No versions yet.</p>
      {:else if hasMore}
        <button class="cs-btn save" onclick={() => void loadOlder()} disabled={loadingOlder}>{loadingOlder ? "Listing…" : "Show older versions"}</button>
      {/if}
    {/if}
  {/snippet}

  {#if selected && !off}
    {#if openPath}
      <div class="cs-filehead">
        <h2 title={openPath}><span class="cs-folder">{folderOf(openPath)}</span>{fileName(openPath)}</h2>
        <div>
          <div class="seg" role="group" aria-label="View as">
            <button aria-pressed={!pages} onclick={() => showPages(false)}>Text</button>
            <button aria-pressed={pages} onclick={() => showPages(true)}>Pages</button>
          </div>
          <button class="cs-btn" disabled={same || busy} onclick={() => void restore(files!.find((f) => f.path === openPath)!)}><Icon name="rotate-ccw" size={14} /> Restore this file</button>
        </div>
      </div>
    {/if}
    {#if filesError}
      <p class="cs-note error pad" role="alert">Couldn't list what this version changed. {filesError} <button class="cs-btn" onclick={() => void select(selected)}>Try again</button></p>
    {:else if files && !openPath}
      <p class="cs-note pad">This version changed nothing.</p>
    {:else if openPath && pages}
      <div class="pages">
        {#if pagesUrl}
          {#key pagesUrl}
            <PreviewFrame url={pagesUrl} onClientReady={(c: PreviewClient) => c.setExpectedOrigin(pagesUrl ?? undefined)} />
          {/key}
        {:else if pagesError}
          <p class="cs-note error pad" role="alert">Couldn't show this version's pages. {pagesError} <button class="cs-btn" onclick={() => void openPages(selected!)}>Try again</button></p>
        {:else}
          <p class="waiting" role="status"><Spinner size={16} /> Getting this version's pages ready…</p>
        {/if}
      </div>
    {:else if openPath}
      {@const { id } = selected}
      {#key `${id}:${openPath}:${stamp}`}
        <VersionCompareView path={openPath} labels={["This version", "Your book now"]} load={() => texts(id, openPath)} bind:same />
      {/key}
    {/if}
  {/if}
</ListAndFile>

<style>
  ul { list-style: none; margin: 0; padding: 0; }
  .save { margin: 0 0 6px 6px; }
  .day { margin: 0; padding: 10px 6px 4px; font-size: 12px; font-weight: 600; color: var(--app-text-muted); }
  /* Every row keeps the arrow's place, so the titles line up whether or not a row opens. */
  .version {
    display: grid; grid-template-columns: 14px minmax(0, 1fr); gap: 6px; width: 100%; padding: 8px 6px; border: 0; border-radius: 5px; background: none;
    font: inherit; font-size: 14px; color: var(--app-text); text-align: left; overflow-wrap: anywhere; cursor: pointer;
  }
  .mark { display: inline-flex; margin-top: 3px; }
  /* A version's row and a file's: one button, with its restore icon on it at the end. */
  .row { display: grid; grid-template-columns: minmax(0, 1fr) 32px; align-items: center; }
  .row > :first-child { grid-area: 1 / 1 / 2 / -1; padding-right: 36px; }
  .row > .cs-icon { grid-area: 1 / 2; }
  .version:hover { background: var(--app-surface-hover); }
  .version[aria-current="true"] { background: var(--app-accent-subtle); }
  .version :global(svg) { color: var(--app-text-muted); }
  small { display: block; margin-top: 2px; font-size: 12px; color: var(--app-text-muted); font-variant-numeric: tabular-nums; }
  small :global(svg) { vertical-align: -2px; }
  .local { white-space: nowrap; }
  .session { margin-left: 12px; }
  .files { margin: 2px 0 10px 16px; padding-left: 8px; border-left: 1px solid var(--app-border); }
  .files > .cs-btn { margin: 6px 0 0 6px; }
  .pages { flex: 1; min-height: 0; display: flex; margin-top: 12px; border-top: 1px solid var(--app-border); background: var(--app-surface-sunken); }
  .pages :global(iframe) { flex: 1; width: 100%; height: 100%; border: 0; }
  .pad { padding: 14px 16px; margin: 0; }
  .waiting { flex: 1; display: flex; align-items: center; justify-content: center; gap: 8px; margin: 0; font-size: 14px; color: var(--app-text-secondary); }

</style>
