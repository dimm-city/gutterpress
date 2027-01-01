<script lang="ts">
  /**
   * ChangesTab — what is new, what is not sent or copied yet, and what has to
   * be decided, by file. Each list carries the one button that acts on it; the
   * file picked in a list is compared on the right, or, when it holds passages
   * changed in two places, decided there. The rules are changes-screen.ts's.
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
  import TakeColumns from "#lib/components/TakeColumns.svelte";
  import VersionCompareView, { type ComparedTexts } from "#lib/components/VersionCompareView.svelte";
  import { api, type DraftComparison, type FileToDecide, type OnlineComparison, type RestoreSource } from "#lib/api.ts";
  import { keptText, type TwoVersionsChoice } from "#lib/editor/two-versions.ts";
  import { friendlyHostError, unwrapRouteError } from "#lib/errors.ts";
  import { changeGroups, FEW, firstLine, takeWords, type ChangeGroup, type ChangeRow } from "#lib/routes/changes-screen.ts";
  import * as onlineView from "#lib/routes/online-view-cache.ts";
  import { fileName } from "#lib/routes/version-timeline.ts";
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
    onSend: () => Promise<void>;
    onGetFromMain: () => Promise<void>;
    onRestore: (files: string[], from: RestoreSource, to: string, gone: number) => Promise<boolean>;
    /** A passage was decided: the file changed on disk. */
    onFilesChanged: () => void;
    /** Open a file (repo-relative) in the editor. */
    onOpenFile: (path: string) => void;
  } = $props();

  let decide = $state.raw<FileToDecide[]>([]);
  let main = $state.raw<DraftComparison | null>(null);
  // svelte-ignore state_referenced_locally
  let online = $state.raw<OnlineComparison | null>(onlineView.peek(projectDir) ?? null);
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
  const rows = $derived(groups.flatMap((g) => g.rows));
  /** The first row, until the author picks another. */
  const selected = $derived(rows.find((r) => r.id === wanted) ?? rows[0] ?? null);
  /** How many listed files have each name. */
  const named = $derived(Map.groupBy(new Set(rows.map((r) => r.path)), fileName));
  /** A file's name; where it is too, when another listed file has the same one. */
  const shownName = (path: string): string => (named.get(fileName(path))!.length > 1 ? path : fileName(path));
  /** The lists shown in full: a long one starts with its first rows. */
  let all = $state<Partial<Record<ChangeGroup["key"], true>>>({});
  const nothing = $derived(
    first?.key === "no-history" ? null
    : !loaded ? "Looking for changes…"
    : main ? "Same as the Main draft"
    : !checked ? "Checking online…"
    : !online ? null
    : (online.reason && online.reason !== "offline") || first?.key === "sign-in" || first?.key === "not-found" || first?.key === "no-online" ? null
    : "Everything is online",
  );

  type Read = "decide" | "main" | "online" | "check";
  let reads = 0;
  /** The read each list shows. An answer older than it is dropped; one still awaited never holds up what is here. */
  const shown: Record<Read, number> = { decide: 0, main: 0, online: 0, check: 0 };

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

  const press = (g: ChangeGroup) => run(g.key, g.key === "send" ? onSend : g.key === "get" ? onGet : onGetFromMain);

  const keep = (file: FileToDecide, at: number, choice: TwoVersionsChoice) =>
    run("decide", async () => {
      const passage = file.passages[at]!;
      await api.vcs.decidePassage(projectDir, { path: file.path, at, ...passage, keep: keptText({ yours: passage.yours, online: passage.other }, choice) });
      onFilesChanged();
    });

  async function restore(row: ChangeRow): Promise<void> {
    if (!(await onRestore([row.path], row.restore!.from, row.restore!.to, Number(row.kind === "added")))) return;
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
    return t.binary ? t : pair(t.here, t.online);
  }

  function pick(row: ChangeRow): void {
    wanted = row.id;
    listOpen = false;
  }
</script>

<div class="tab" bind:this={root}>
  <ListAndFile label="Changes" bind:open={listOpen}>
    {#snippet list()}
      {#if first}<FirstLine line={first} {busy} {onAction} />{/if}
      {#each groups as g (g.key)}
        <h2 class="group" class:warn={g.warn}>
          <Icon name={g.icon} size={15} /> {g.title}
          {#if g.button}
            <button
              class="cs-btn"
              class:app-btn-primary={g.button.primary}
              disabled={!g.button.enabled || busy || running !== null}
              title={g.button.why}
              onclick={() => void press(g)}
            >{running === g.key ? g.button.running : g.button.label}</button>
          {/if}
        </h2>
        {#if g.note}<p class="cs-note">{g.note}</p>{/if}
        {#if g.rows.length}
          <ul class="cs-files" aria-label={g.title}>
            {#each all[g.key] ? g.rows : g.rows.slice(0, FEW) as r (r.id)}
              <li>
                <button class="cs-row" aria-current={r === selected ? "true" : undefined} title={r.path} onclick={() => pick(r)}>
                  <Icon name="file-text" size={14} />
                  <span class="cs-name">{shownName(r.path)}</span>
                  <span class="cs-meta">
                    {#if r.clash}<span class="cs-clash" role="img" aria-label="Changed in both places" title="Changed in both places"><Icon name="triangle-alert" size={13} /></span>{/if}
                    {[r.kind === "added" ? "New" : r.kind === "removed" ? "Deleted" : "", r.meta].filter(Boolean).join(" · ")}
                  </span>
                </button>
              </li>
            {/each}
          </ul>
          {#if g.rows.length > FEW && !all[g.key]}<button class="cs-btn again" onclick={() => (all[g.key] = true)}>Show all {g.rows.length} files</button>{/if}
        {/if}
      {:else}
        {#if failed}
          <!-- Said below. -->
        {:else if nothing?.endsWith("…")}
          <p class="cs-note" role="status">{nothing}</p>
        {:else if nothing}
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
        <h2 title={file.path}>{fileName(file.path)}</h2>
        <button class="cs-btn" onclick={() => onOpenFile(file.path)}>View in editor</button>
      </div>
      <div class="takes">
        {#each file.passages as passage, i (`${i}:${passage.yours}:${passage.other}`)}
          {@const words = takeWords(passage, file.from)}
          <div class="take" role="group" aria-label="Passage {i + 1} of {file.passages.length}">
            <TakeColumns yours={passage.yours} other={passage.other} labels={words} isCss={file.path.endsWith(".css")} />
            <div class="choices">
              <button class="cs-btn" disabled={running !== null || busy} onclick={() => void keep(file, i, "yours")}>{words.keepYours}</button>
              <button class="cs-btn" disabled={running !== null || busy} onclick={() => void keep(file, i, "online")}>{words.keepOther}</button>
              {#if words.both}<button class="cs-btn" disabled={running !== null || busy} onclick={() => void keep(file, i, "both")}>Keep both</button>{/if}
            </div>
          </div>
        {/each}
      </div>
    {:else if selected}
      {@const row = selected}
      <div class="cs-filehead">
        <h2 title={row.path}>{fileName(row.path)}</h2>
        {#if row.restore}
          <button class="cs-btn" disabled={running !== null || busy} onclick={() => void restore(row)}><Icon name="rotate-ccw" size={14} /> Restore this file</button>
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
  .again { margin-left: 6px; }
  .takes { overflow: auto; padding: 14px 16px; }
  .take + .take { margin-top: 18px; padding-top: 18px; border-top: 1px solid var(--app-border-subtle); }
  .choices { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
</style>
