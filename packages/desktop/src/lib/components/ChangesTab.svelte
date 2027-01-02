<script lang="ts">
  /**
   * ChangesTab — what is new, what is not sent or copied yet, and what has to
   * be decided, by file. Each list carries the one button that acts on it; the
   * file picked in a list is compared on the right, or, when it holds passages
   * changed in two places, decided there. What is not online yet is listed by
   * version, each with its files and its own Send. The rules are
   * changes-screen.ts's.
   *
   * It paints the last comparison with the online copy at once, then what this
   * computer knows, each list as soon as it is read, and asks the online copy
   * behind that: a slow server, or one list that can't be read, holds up nothing.
   * PWA-clean (§8): api.* routes only.
   */
  import { onMount, tick } from "svelte";
  import FirstLine from "#lib/components/FirstLine.svelte";
  import Icon from "#lib/components/Icon.svelte";
  import ListAndFile from "#lib/components/ListAndFile.svelte";
  import Spinner from "#lib/components/Spinner.svelte";
  import TakeColumns from "#lib/components/TakeColumns.svelte";
  import VersionCompareView, { type ComparedTexts } from "#lib/components/VersionCompareView.svelte";
  import { api, type DraftComparison, type FileToDecide, type OnlineComparison, type RestoreSource, type VersionEntry } from "#lib/api.ts";
  import { keptText, type TwoVersionsChoice } from "#lib/editor/two-versions.ts";
  import { friendlyHostError, unwrapRouteError } from "#lib/errors.ts";
  import { changeGroups, count, FEW, firstLine, takeWords, unsentRows, type ChangeGroup, type ChangeRow, type UnsentRow } from "#lib/routes/changes-screen.ts";
  import { VersionChangesController } from "#lib/routes/version-changes-controller.svelte.ts";
  import * as onlineView from "#lib/routes/online-view-cache.ts";
  import { fileName, folderOf } from "#lib/routes/version-timeline.ts";
  import type { StatusActionId, StatusLine } from "#lib/save-status.ts";

  let { projectDir, draft, line, busy, attempt, onAction, onChecked, onGet, onSend, onGetFromMain, onRestore, onFilesChanged, onOpenFile }: {
    projectDir: string;
    /** The open draft's name as shown; null on the Main draft. */
    draft: string | null;
    line: StatusLine;
    /** The book is being sent, or changes are coming in. */
    busy: boolean;
    /** Write what is typed, then run `action`; false when it was stopped or failed (and said so). */
    attempt: (action: () => Promise<unknown>) => Promise<boolean>;
    onAction: (id: StatusActionId) => void;
    /** The online copy answered a check. */
    onChecked: (compared: OnlineComparison) => void;
    onGet: () => Promise<void>;
    /** Send; `upTo`: only that version and the ones before it. */
    onSend: (upTo?: string) => Promise<void>;
    onGetFromMain: () => Promise<void>;
    onRestore: (file: string, from: RestoreSource, to: string, gone: boolean) => Promise<boolean>;
    /** A passage was decided: the file changed on disk. */
    onFilesChanged: () => void;
    /** Open a file (repo-relative) in the editor. */
    onOpenFile: (path: string) => void;
  } = $props();

  let decide = $state.raw<FileToDecide[]>([]);
  let main = $state.raw<DraftComparison | null>(null);
  // svelte-ignore state_referenced_locally
  let online = $state.raw<OnlineComparison | null>(onlineView.peek(projectDir) ?? null);
  /** The open draft's versions that are not online yet, newest first; null until read, and when they can't be. */
  let unsent = $state.raw<VersionEntry[] | null>(null);
  /** Older ones are not online either: a book never sent has as many as it has versions, and {@link UNSENT_LISTED} are read. */
  let unsentMore = $state(false);
  /** Files changed since the last version. */
  let loose = $state.raw<string[]>([]);
  const changesOf = new VersionChangesController((id) => api.vcs.versionChanges(projectDir, id));
  /** The rows of that list the author opened or closed, by id. The first row starts open. */
  let listed = $state<Record<string, boolean>>({});
  const isListed = (id: string): boolean => listed[id] ?? id === unsentList?.[0]?.id;
  /** The version a Send stops at, while it runs. */
  let sendingUpTo = $state<string | null>(null);
  /** This computer's own lists have been read. */
  let loaded = $state(false);
  /** The online copy has answered since this opened. */
  let checked = $state(false);
  /** Why a list, or the look online, couldn't be read. */
  let failures = $state<Partial<Record<Read, string>>>({});
  const failed = $derived(failures.decide ?? failures.main ?? failures.online ?? failures.check ?? null);
  /** Goes up when files changed, so the texts on the right are read again. */
  let stamp = $state(0);

  /** The group whose button was pressed, or a passage being decided. */
  let running = $state<ChangeGroup["key"] | null>(null);
  let wanted = $state<string | null>(null);
  let listOpen = $state(true);

  const first = $derived(firstLine("changes", line));
  const groups = $derived(
    first?.key === "no-history"
      ? []
      : changeGroups({ draft, decide, online: online?.reason === "no-remote" ? null : online, main, status: line.key, blocked: !!first, now: Date.now() }),
  );
  /** What Not online yet lists once a version is to send; null while it is a plain list of files. */
  const unsentList = $derived.by(() => {
    const rows = groups.find((g) => g.key === "send")?.rows;
    return rows && unsent?.length ? unsentRows({ rows, versions: unsent, more: unsentMore, loose, changed: changesOf.loaded, now: Date.now() }) : null;
  });
  /** How many versions that is, beside the list's title: what the status bar counts. */
  const unsentCount = $derived(unsent ? (unsentMore ? `More than ${unsent.length} versions` : count(unsent.length, "version")) : "");
  /** Every file row shown, top to bottom. */
  const rows = $derived(
    groups.flatMap((g) => (g.key === "send" && unsentList ? unsentList.flatMap((u) => (isListed(u.id) ? (u.files ?? []) : [])) : g.rows)),
  );
  /** The first row, until the author picks another. */
  const selected = $derived(rows.find((r) => r.id === wanted) ?? rows[0] ?? null);
  /** The lists shown in full, by group or version: a long one starts with its first rows. */
  let all = $state<Record<string, true>>({});
  /** Said in place of the lists while they are read. */
  const looking = $derived(first?.key === "no-history" ? null : !loaded ? "Looking for changes…" : !checked ? "Checking online…" : null);
  /** Said when they are read and empty. */
  const nothing = $derived(
    first?.key === "no-history" || looking ? null
    : main ? "Nothing to send or get"
    : !online ? null
    : (online.reason && online.reason !== "offline") || first?.key === "sign-in" || first?.key === "not-found" || first?.key === "no-online" ? null
    : "Everything is online",
  );

  const UNSENT_LISTED = 100;
  type Read = "decide" | "main" | "online" | "check" | "unsent" | "loose";
  let reads = 0;
  /** The read each list shows. An answer older than it is dropped; one still awaited never holds up what is here. */
  const shown: Record<Read, number> = { decide: 0, main: 0, online: 0, check: 0, unsent: 0, loose: 0 };

  /** Read every list on this computer, and with `look` ask the online copy too, without waiting for it. */
  async function load(look = false): Promise<void> {
    const read = ++reads;
    const show = async <T,>(list: Read, asked: Promise<T>, put: (answer: T) => void): Promise<void> => {
      const [answer] = await Promise.allSettled([asked]);
      if (read < shown[list]) return;
      shown[list] = read;
      if (answer.status === "fulfilled") {
        delete failures[list];
        put(answer.value);
      } else {
        failures[list] = friendlyHostError(unwrapRouteError(answer.reason instanceof Error ? answer.reason.message : String(answer.reason)));
      }
    };
    const putOnline = (compared: OnlineComparison): void => {
      online = compared;
      onlineView.update(projectDir, compared);
    };
    if (look) {
      void show("check", api.vcs.onlineCompare(projectDir, { maxAgeMs: 0 }), (compared) => {
        checked = true;
        shown.online = ++reads; // newer than any look at what this computer last heard
        putOnline(compared);
        onChecked(compared);
      });
    }
    await Promise.all([
      show("decide", api.vcs.filesToDecide(projectDir), (files) => (decide = files)),
      // Nothing, on the Main draft itself.
      show("main", api.vcs.compareDraft(projectDir), (beside) => (main = beside)),
      show("online", api.vcs.onlineCompare(projectDir, { local: true }), putOnline),
      show("unsent", api.vcs.listSnapshotsPage(projectDir, { limit: UNSENT_LISTED }), (page) => {
        unsent = page.entries.filter((v) => v.backedUp === false);
        unsentMore = page.hasMore && page.entries.at(-1)?.backedUp === false;
      }),
      show("loose", api.vcs.unversionedChanges(projectDir), (found) => (loose = found.files ?? [])),
    ]);
    loaded = true;
  }

  /** Read the lists again; `filesChanged`: and the texts on the right. */
  export async function refresh(filesChanged: boolean): Promise<void> {
    if (filesChanged) stamp++;
    await load();
  }

  // Opening it looks online. After that it reads what the syncs heard: they ask the online copy themselves.
  onMount(() => void load(true));

  let root = $state<HTMLDivElement | null>(null);
  /** What was pressed is gone or greyed: focus goes to the list's current row, not nowhere. */
  async function keepFocus(): Promise<void> {
    await tick();
    if (document.activeElement === document.body) root?.querySelector<HTMLElement>('[aria-current="true"]')?.focus();
  }

  /** Run one action, then show what is left, from the top of the lists. */
  async function run(key: ChangeGroup["key"], action: () => Promise<unknown>): Promise<void> {
    if (running) return;
    running = key;
    if (await attempt(action)) wanted = null;
    await refresh(true);
    running = null;
    await keepFocus();
  }

  /** A group's button; `upTo`: the Send on one version's row. */
  async function press(g: ChangeGroup, upTo?: string): Promise<void> {
    sendingUpTo = upTo ?? null;
    await run(g.key, g.key === "send" ? () => onSend(upTo) : g.key === "get" ? onGet : onGetFromMain);
    sendingUpTo = null;
  }

  function list(id: string): void {
    listed[id] = !isListed(id);
  }

  const keep = (file: FileToDecide, at: number, passage: FileToDecide["passages"][number], choice: TwoVersionsChoice) =>
    run("decide", async () => {
      await api.vcs.decidePassage(projectDir, { path: file.path, at, ...passage, keep: keptText({ yours: passage.yours, online: passage.other }, choice) });
      onFilesChanged();
    });

  async function restore(row: ChangeRow, { from, to }: NonNullable<ChangeRow["restore"]>): Promise<void> {
    if (!(await onRestore(row.path, from, to, row.kind === "added"))) return;
    wanted = null;
    await refresh(true);
    await keepFocus();
  }

  async function texts(row: ChangeRow): Promise<ComparedTexts> {
    const pair = (here: string, there: string): ComparedTexts =>
      row.hereFirst ? { binary: false, before: here, after: there } : { binary: false, before: there, after: here };
    if (row.beside === "main") {
      const t = await api.vcs.compareDraftFile(projectDir, row.path);
      return t.binary ? t : pair(t.draft, t.main);
    }
    const t = await api.vcs.onlineCompareFile(projectDir, row.path);
    if (t.binary) return t;
    if (!row.version) return pair(t.here, t.online);
    const then = await api.vcs.compareFile(projectDir, row.version, row.path);
    return then.binary ? then : pair(then.then, t.online);
  }

  function pick(row: ChangeRow): void {
    wanted = row.id;
    listOpen = false;
  }
</script>

{#snippet fileRow(r: ChangeRow)}
  <li>
    <button class="cs-row" aria-current={r === selected ? "true" : undefined} title={r.path} onclick={() => pick(r)}>
      <Icon name="file-text" size={14} />
      <span class="cs-file"><span class="cs-name">{fileName(r.path)}</span><span class="cs-folder">{folderOf(r.path)}</span></span>
      <span class="cs-meta">
        {#if r.clash}<span class="cs-clash" role="img" aria-label="Changed in both places" title="Changed in both places"><Icon name="triangle-alert" size={13} /></span>{/if}
        {[r.kind === "added" ? "New" : r.kind === "removed" ? "Deleted" : "", r.meta].filter(Boolean).join(" · ")}
      </span>
    </button>
  </li>
{/snippet}

<!-- One row that opens to its files: a version not online yet, or the changes in no version yet. -->
{#snippet versionRow(g: ChangeGroup, u: UnsentRow)}
  {@const open = isListed(u.id)}
  <!-- A version's files, until they are read, are asked for while its row is in view, as in History. -->
  <li use:changesOf.inView={u.files ? [] : [u.id]}>
    <div class="vrow">
      <button class="version" aria-expanded={open} onclick={() => list(u.id)}>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={14} />
        <span>{u.title}<small>{u.under}</small></span>
      </button>
      {#if u.send}
        <button class="cs-btn" title={u.send.tip} disabled={!g.button?.enabled || busy || running !== null} onclick={() => void press(g, u.id)}>
          {#if sendingUpTo === u.id}<Spinner size={12} /> Sending…{:else}{u.send.label}{/if}
        </button>
      {/if}
    </div>
    {#if open}
      {#if u.files}
        <ul class="cs-files inner" aria-label="Files of {u.title}">
          {#each all[u.id] ? u.files : u.files.slice(0, FEW) as r (r.id)}{@render fileRow(r)}{/each}
        </ul>
        {#if u.files.length > FEW && !all[u.id]}<button class="cs-btn again" onclick={() => (all[u.id] = true)}>Show all {u.files.length} files</button>{/if}
      {:else}
        <p class="cs-note inner" role="status">Listing its files…</p>
      {/if}
    {/if}
  </li>
{/snippet}

<div class="tab" bind:this={root}>
  <ListAndFile label="Changes" bind:open={listOpen}>
    {#snippet list()}
      {#if first}<FirstLine line={first} {busy} {onAction} />{/if}
      {#each groups as g (g.key)}
        <!-- By version once there is one to send; changes in no version yet are a plain list of files. -->
        {@const versions = g.key === "send" ? unsentList : null}
        <h2 class="group" class:warn={g.warn}>
          <Icon name={g.icon} size={15} /> {g.title}
          {#if versions}<span class="n">{unsentCount}</span>{/if}
          {#if g.button}
            {#if g.button.why}<span class="why">{g.button.why}</span>{/if}
            <button
              class="cs-btn"
              class:app-btn-primary={g.button.primary}
              disabled={!g.button.enabled || busy || running !== null}
              onclick={() => void press(g)}
            >
              {#if running === g.key && !sendingUpTo}<Spinner size={12} /> {g.button.running}
              {:else}{versions && versions.length > 1 ? "Send all" : g.button.label}{/if}
            </button>
          {/if}
        </h2>
        {#if g.note}<p class="cs-note">{g.note}</p>{/if}
        {#if versions}
          <ul class="unsent" aria-label={g.title}>
            {#each versions as u (u.id)}{@render versionRow(g, u)}{/each}
          </ul>
          {#if unsentMore}<p class="cs-note">And the versions before these.</p>{/if}
        {:else if g.rows.length}
          <ul class="cs-files" aria-label={g.title}>
            {#each all[g.key] ? g.rows : g.rows.slice(0, FEW) as r (r.id)}{@render fileRow(r)}{/each}
          </ul>
          {#if g.rows.length > FEW && !all[g.key]}<button class="cs-btn again" onclick={() => (all[g.key] = true)}>Show all {g.rows.length} files</button>{/if}
        {/if}
      {:else}
        <!-- A list that couldn't be read is said below instead. -->
        {#if looking && !failed}
          <p class="cs-note" role="status">{looking}</p>
        {:else if nothing && !failed}
          <p class="cs-note ok" role="status"><Icon name="circle-check" size={15} /> {nothing}</p>
        {/if}
      {/each}
      {#if failed}
        <p class="cs-note error" role="alert">Couldn't list all the changes. {failed}</p>
        <button class="cs-btn again" onclick={() => void load(true)}>Try again</button>
      {/if}
    {/snippet}

    {#if selected?.decide}
      {@const file = selected.decide}
      <div class="cs-filehead">
        <h2 title={file.path}><span class="cs-folder">{folderOf(file.path)}</span>{fileName(file.path)}</h2>
        <button class="cs-btn" onclick={() => onOpenFile(file.path)}>View in editor</button>
      </div>
      <div class="takes">
        {#each file.passages as passage, i (`${i}:${passage.yours}:${passage.other}`)}
          {@const words = takeWords(passage, file.from)}
          <div class="take" role="group" aria-label="Passage {i + 1} of {file.passages.length}">
            <TakeColumns yours={passage.yours} other={passage.other} labels={words} isCss={file.path.endsWith(".css")} />
            <div class="choices">
              <button class="cs-btn" disabled={running !== null || busy} onclick={() => void keep(file, i, passage, "yours")}>{words.keepYours}</button>
              <button class="cs-btn" disabled={running !== null || busy} onclick={() => void keep(file, i, passage, "online")}>{words.keepOther}</button>
              {#if words.both}<button class="cs-btn" disabled={running !== null || busy} onclick={() => void keep(file, i, passage, "both")}>Keep both</button>{/if}
            </div>
          </div>
        {/each}
      </div>
    {:else if selected}
      {@const row = selected}
      <div class="cs-filehead">
        <h2 title={row.path}><span class="cs-folder">{folderOf(row.path)}</span>{fileName(row.path)}</h2>
        {#if row.restore}
          {@const back = row.restore}
          <button class="cs-btn" disabled={running !== null || busy} onclick={() => void restore(row, back)}><Icon name="rotate-ccw" size={14} /> Restore this file</button>
        {/if}
      </div>
      {#key `${row.id}:${stamp}`}
        <VersionCompareView path={row.path} labels={row.labels} load={() => texts(row)} />
      {/key}
    {/if}
  </ListAndFile>
</div>

<style>
  .tab { display: contents; }
  .group { display: flex; align-items: center; gap: 8px; margin: 0 0 6px; min-height: 28px; padding: 0 6px; font-size: 13px; font-weight: 600; color: var(--app-text); }
  .group :global(svg) { flex: none; color: var(--app-text-muted); }
  .warn, .warn :global(svg) { color: var(--app-warning-text); }
  .group .cs-btn { margin-left: auto; padding: 0 14px; }
  .n, .why { font-size: 12px; font-weight: 400; color: var(--app-text-muted); }
  .why { margin-left: auto; }
  .why + .cs-btn { margin-left: 0; }
  .unsent { list-style: none; margin: 0 0 20px; padding: 0; }
  /* A version's row, as on History: the button that opens it, and its Send at the end. */
  .vrow { display: flex; align-items: center; gap: 8px; padding-right: 6px; border-radius: 5px; }
  .vrow:hover { background: var(--app-surface-hover); }
  .version {
    flex: 1; min-width: 0; display: grid; grid-template-columns: 14px minmax(0, 1fr); gap: 8px; align-items: start; padding: 8px 6px;
    border: 0; background: none; font: inherit; font-size: 14px; color: var(--app-text); text-align: left; overflow-wrap: anywhere; cursor: pointer;
  }
  .version :global(svg) { margin-top: 3px; color: var(--app-text-muted); }
  .version small { display: block; margin-top: 2px; font-size: 12px; color: var(--app-text-muted); font-variant-numeric: tabular-nums; }
  .inner { margin: 0 0 6px 20px; padding-left: 8px; border-left: 1px solid var(--app-border); }
  .again { margin-left: 6px; }
  .takes { overflow: auto; padding: 14px 16px; }
  .take + .take { margin-top: 18px; padding-top: 18px; border-top: 1px solid var(--app-border-subtle); }
  .choices { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
</style>
