<script lang="ts">
  /**
   * ChoosePlaces — the places two sides changed the same sentence or picture,
   * set in the prose, each with a radio per side: the body of the Choose sheet,
   * and the top of Drafts → Bring in when both drafts changed the same words.
   *
   * Each place is the sentence before (muted), the two takes with a radio
   * each, and the sentence after. The chosen take can be edited into the
   * sentence the author wants: the whole passage then goes as written (the
   * lib's `{ text }` keep). A picture is two thumbnails and "Keep both", its
   * name under them. Past a few places one chapter shows at a time, picked
   * from a row of the chapters (what is left in each, a tick when done), so
   * the sheet keeps its size; that chapter's heading has "All mine" and
   * "All Grace's" beside it, and "Next" at its end goes on to what is left.
   *
   * The takes are read once, when this mounts: the host remounts it (`{#key}`)
   * when a file's two versions change, so a pick is never made on old text.
   *
   * PWA-clean (§8): api.* routes only.
   */
  import { onMount, tick } from "svelte";
  import Icon from "#lib/components/Icon.svelte";
  import { api, type OtherSide, type ReviewFile } from "#lib/api.ts";
  import { differingSpans, differOnlyInSpacing, findTwoVersions, markDifferences, proseAround, sentencesAround, type Span, type TextRun } from "#lib/editor/two-versions.ts";
  import { firstName, keepOptions, kept, left, pick, pickAll, whoElse, type Answer, type Picks, type Side } from "#lib/routes/review-picks.ts";

  let {
    projectDir,
    files,
    picks = $bindable(),
    fileName,
    other,
    draftNames,
    disabled = false,
  }: {
    projectDir: string;
    /** Only the files with something to choose (`clash` set). */
    files: ReviewFile[];
    /** What the author picked; the host keeps it. */
    picks: Picks;
    /** What the author calls a file: a chapter's title, else its file name. */
    fileName: (path: string) => string;
    /** Another draft (Drafts → Bring in); absent: the online copy. */
    other?: OtherSide;
    /** The two drafts' names, with `other.draft`. */
    draftNames?: { mine: string; other: string };
    /** Something is running that the picks would miss. */
    disabled?: boolean;
  } = $props();

  /** Past this many places one chapter shows at a time. */
  const FEW = 8;

  const side = $derived<OtherSide>(other ?? {});
  const drafts = $derived(!!side.draft && !!draftNames);
  const chapters = $derived([...files].sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true })));
  const total = $derived(files.reduce((n, f) => n + (f.clash || 1), 0));
  const listed = $derived(total > FEW && chapters.length > 1);

  /** Each side's name, for one file: "You" and the first name of who changed it online, or the drafts' names. */
  const names = (f: ReviewFile): Record<"mine" | "online", string> =>
    drafts ? { mine: draftNames!.mine, online: draftNames!.other } : { mine: "You", online: f.theirs?.author ? firstName(f.theirs.author) : "Online" };
  const allLabel = $derived.by(() => {
    const who = whoElse(files);
    return {
      mine: drafts ? `All from ${draftNames!.mine}` : "All mine",
      online: drafts ? `All from ${draftNames!.other}` : who && who !== "others" ? `All ${who}'s` : "All online",
    };
  });

  /** Each text file's two takes, by file and the two versions it is about; missing until read. */
  let texts = $state<Record<string, string>>({});
  let failed = $state(false);
  const textKey = (f: ReviewFile): string => `${f.path} ${f.ids.mine} ${f.ids.theirs}`;

  interface TextSide { side: "mine" | "online"; whole: string; span: Span; runs: TextRun[] }
  interface Place { file: ReviewFile; at: number; before: string; after: string; sides: TextSide[]; spacingOnly: boolean }
  const placesOf = (file: ReviewFile): Place[] => {
    if (!file.clash) return [{ file, at: 0, before: "", after: "", sides: [], spacingOnly: false }];
    const text = (texts[textKey(file)] ?? "").replace(/\r\n?/g, "\n");
    const found = findTwoVersions(text);
    return Array.from({ length: file.clash }, (_, at) => {
      const [yours, online] = [found[at]?.yours ?? "", found[at]?.online ?? ""];
      const spans = differingSpans(yours, online);
      const runs = markDifferences(yours.slice(...spans.yours), online.slice(...spans.online));
      // The sentences around it in the passage, else in the prose around the passage.
      const inside = sentencesAround(yours, spans.yours);
      const outside = proseAround(text, found, at);
      return {
        file,
        at,
        before: inside.before || outside.before,
        after: inside.after || outside.after,
        sides: [
          { side: "mine", whole: yours, span: spans.yours, runs: runs.yours },
          { side: "online", whole: online, span: spans.online, runs: runs.online },
        ],
        spacingOnly: !!found[at] && differOnlyInSpacing(yours, online),
      };
    });
  };
  /** A text shows once both its takes are read; a picture at once. */
  const ready = (f: ReviewFile): boolean => !f.clash || texts[textKey(f)] !== undefined;

  /** The chapter shown when one shows at a time: the first with something left, until the author picks another. */
  let picked = $state<string | null>(null);
  const shown = $derived(chapters.find((f) => f.path === picked) ?? chapters.find((f) => left([f], picks) > 0) ?? chapters[0]);
  /** After the chapter shown: the next one with something left. */
  const next = $derived.by(() => {
    if (!listed || !shown) return undefined;
    const at = chapters.indexOf(shown);
    return [...chapters.slice(at + 1), ...chapters.slice(0, at)].find((f) => left([f], picks) > 0);
  });
  const groups = $derived((listed ? chapters.filter((f) => f === shown) : chapters).filter(ready).map((file) => ({ file, places: placesOf(file) })));
  /** The prose between two places is said once: under the first, not again over the second. */
  const said = (places: Place[], i: number): string => (i > 0 && places[i - 1]!.after === places[i]!.before ? "" : places[i]!.before);
  let bodyEl = $state<HTMLElement>();
  async function show(path: string): Promise<void> {
    picked = path;
    const scroller = bodyEl?.closest(".sheet-body");
    if (scroller) scroller.scrollTop = 0;
    await tick();
    bodyEl?.querySelector<HTMLElement>(".place input:not(:disabled)")?.focus({ preventScroll: true });
  }

  const answer = (p: Place): Answer | null => kept(p.file, picks)[p.at] ?? null;
  const sideOf = (a: Answer | null): Side | null => (a && typeof a === "object" ? a.from : a);
  /** An answer; the chapter shown stays shown when its last place is answered (no jump to the next). */
  const choose = (p: Place, keep: Answer): void => {
    picked ??= shown?.path ?? null;
    picks = pick(picks, p.file, keep, p.at);
  };
  /** "All mine" for the chapter shown: fills what is still open (with nothing open, sets them all). */
  const chooseAll = (keep: Side): void => {
    if (!shown) return;
    picked = shown.path;
    picks = pickAll(picks, [shown], keep);
  };

  /** Start writing over one side's sentences: the whole passage goes, with only them rewritten. */
  const edit = (p: Place, s: TextSide, text = s.whole.slice(...s.span)): void =>
    choose(p, { text: s.whole.slice(0, s.span[0]) + text + s.whole.slice(s.span[1]), from: s.side });
  /** What the author has written in place of a side's sentences, or null when they haven't. */
  const written = (s: TextSide, a: Answer | null): string | null =>
    a && typeof a === "object" && a.from === s.side ? a.text.slice(s.span[0], a.text.length - (s.whole.length - s.span[1])) : null;
  /** A changed run's words, marked; the punctuation at its ends is not a difference worth a mark. */
  const trimmed = (text: string): [string, string, string] => {
    const [, lead = "", core = "", tail = ""] = /^([\s.,;:!?"'“”‘’()—–-]*)(.*?)([\s.,;:!?"'“”‘’()—–-]*)$/s.exec(text) ?? [];
    return core ? [lead, core, tail] : ["", text, ""];
  };

  const isPicture = (f: ReviewFile): boolean => /\.(png|jpe?g|gif|webp|svg|avif)$/i.test(f.path);
  const possessive = (n: string): string => (n === "You" ? "Yours" : `${n}'s`);
  /** Keep both: the note under it comes into view. */
  const reveal = (node: HTMLElement) => node.scrollIntoView({ block: "nearest" });

  async function load(): Promise<void> {
    failed = false;
    await Promise.all(
      files.filter((f) => f.clash && texts[textKey(f)] === undefined).map(async (f) => {
        try {
          const r = await api.vcs.reviewFile(projectDir, f.path, side);
          texts[textKey(f)] = (!r.binary && r.combined) || "";
        } catch {
          failed = true;
        }
      }),
    );
    // The sheet took focus before the places were there: give it to the first choice.
    await tick();
    const sheet = bodyEl?.closest<HTMLElement>(".side-sheet");
    if (sheet && document.activeElement === sheet) bodyEl?.querySelector<HTMLElement>("input:not(:disabled)")?.focus({ preventScroll: true });
  }
  onMount(() => void load());
</script>

<div class="choose" class:stacked={drafts} bind:this={bodyEl}>
  {#if listed && shown}
    <div class="chapters" role="group" aria-label="Chapters">
      {#each chapters as f (f.path)}
        {@const n = left([f], picks)}
        <button type="button" class="chapter-btn" aria-pressed={f === shown} onclick={() => void show(f.path)}>
          <span>{fileName(f.path)}</span>
          {#if n > 0}<span class="count">{n}</span>{:else}<span class="done" aria-label="done"><Icon name="check" size={14} /></span>{/if}
        </button>
      {/each}
    </div>
  {/if}

  {#if failed}<p class="error" role="alert">Couldn't read the two versions. <button type="button" class="text-btn" onclick={() => void load()}>Try again</button></p>{/if}

  {#each groups as g (g.file.path)}
    {@const name = fileName(g.file.path)}
    {@const who = names(g.file)}
    {@const picture = !g.file.clash}
    <section class="chapter" aria-label={name}>
      {#if listed}
        <div class="head">
          <h3>{name}</h3>
          <button type="button" class="text-btn" onclick={() => chooseAll("mine")} {disabled}>{allLabel.mine}</button>
          <button type="button" class="text-btn" onclick={() => chooseAll("online")} {disabled}>{allLabel.online}</button>
        </div>
      {:else if (chapters.length > 1 || drafts) && !picture}
        <!-- In Bring in the title names the draft, not the chapter: name it here. -->
        <h3>{name}</h3>
      {/if}
      {#each g.places as place, i (place.at)}
        {@const before = said(g.places, i)}
        {@const a = answer(place)}
        {@const chosen = sideOf(a)}
        {@const group = `keep ${place.file.path} ${place.at}`}
        <fieldset class="place" {disabled}>
          <legend class="sr-only">{name}{g.places.length > 1 ? `, ${place.at + 1} of ${g.places.length}` : ""}</legend>
          {#if picture}
            <!-- Taken whole: a picture (two thumbnails, its name under them), or any other file. -->
            <div class="pics">
              {#each ["mine", "online"] as const as s (s)}
                {@const id = place.file.ids[s === "mine" ? "mine" : "theirs"]}
                <label class="pic" class:passed={!!chosen && chosen !== s && chosen !== "both"}>
                  <span class="who"><input type="radio" name={group} checked={chosen === s} onchange={() => choose(place, s)} />{who[s]}</span>
                  <span class="frame">
                    {#if !id}<span class="gone">Deleted</span>
                    {:else if isPicture(place.file)}<img src={api.vcs.reviewPictureUrl(projectDir, place.file.path, s === "mine" ? "mine" : "theirs", id, side)} alt="{name}, {who[s]}" />
                    {:else}<span class="gone">{possessive(who[s])} version</span>{/if}
                  </span>
                </label>
              {/each}
            </div>
            <p class="caption">{name}</p>
            {#if keepOptions(place.file).includes("both") && place.file.ids.mine && place.file.ids.theirs}
              <label class="both"><input type="radio" name={group} checked={chosen === "both"} onchange={() => choose(place, "both")} />Keep both</label>
              {#if chosen === "both"}<p class="note" use:reveal>{possessive(who.mine)} stays as {name}; {who.online}'s is added beside it.</p>{/if}
            {/if}
          {:else}
            {#if before}<p class="context">{before}</p>{/if}
            {#each place.sides as s (s.side)}
              {@const text = written(s, a)}
              {@const mono = /\.css$/i.test(place.file.path)}
              <div class="row" class:chosen={chosen === s.side} class:passed={!!chosen && chosen !== s.side}>
                <label class="pick">
                  <span class="who"><input type="radio" name={group} checked={chosen === s.side} onchange={() => choose(place, s.side)} />{who[s.side]}</span>
                  {#if text === null}
                    {#if s.span[0] === s.span[1]}<span class="txt gone">Deleted</span>
                    {:else}<!-- One line: whitespace between runs would be text. --><span class="txt" class:mono>{#each s.runs as run, i (i)}{#if run.changed && (!chosen || chosen === s.side)}{@const [lead, core, tail] = trimmed(run.text)}{lead}<mark>{core}</mark>{tail}{:else}{run.text}{/if}{/each}</span>{/if}
                  {/if}
                </label>
                {#if text !== null}
                  <!-- svelte-ignore a11y_autofocus -->
                  <textarea class="txt" class:mono rows="1" aria-label="{name}, as you want it" value={text} autofocus oninput={(e) => edit(place, s, e.currentTarget.value)}></textarea>
                {:else if chosen === s.side}
                  <button type="button" class="edit" aria-label="Edit" title="Edit" onclick={() => edit(place, s)}><Icon name="pen-line" size={16} /></button>
                {/if}
              </div>
            {/each}
            {#if place.after}<p class="context">{place.after}</p>{/if}
            {#if place.spacingOnly}<p class="note">They read the same. Only the spacing differs.</p>{/if}
          {/if}
        </fieldset>
      {/each}
      {#if next && left([g.file], picks) === 0}
        <button type="button" class="text-btn next" onclick={() => void show(next.path)}>Next: {fileName(next.path)} <Icon name="arrow-right" size={14} /></button>
      {/if}
    </section>
  {/each}
</div>

<style>
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
  p { margin: 0; }

  /* The column the side names stand in; the prose lines up after it. */
  .choose { --who: 84px; display: flex; flex-direction: column; gap: 24px; }

  /* One chapter at a time: the chapters in a row, what is left in each. */
  .chapters { display: flex; flex-wrap: wrap; gap: 4px; margin: 0 0 -4px -8px; }
  .chapter-btn {
    display: inline-flex; align-items: center; gap: 8px; min-height: 30px; padding: 0 8px; border: 0; border-radius: 6px;
    background: none; color: var(--app-text-secondary); font: inherit; font-size: 13px; cursor: pointer;
  }
  .chapter-btn:hover { background: var(--app-surface-hover); color: var(--app-text); }
  .chapter-btn[aria-pressed="true"] { background: var(--app-accent-subtle); color: var(--app-text); }
  .chapter-btn:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: -2px; }
  .count { color: var(--app-text-muted); font-variant-numeric: tabular-nums; }
  .done { display: inline-flex; color: var(--app-text-muted); }

  .head { display: flex; align-items: center; gap: 4px; }
  .head h3 { flex: 1 1 auto; min-width: 0; }
  h3 { margin: 0; font-size: 15px; font-weight: 600; line-height: 1.4; color: var(--app-text); overflow-wrap: anywhere; }
  .chapter { display: flex; flex-direction: column; gap: 20px; }
  /* The heading sits close to its first place. */
  .chapter > :is(h3, .head) { margin-bottom: -8px; }
  .chapter + .chapter { padding-top: 12px; }

  /* One place: the sentence before, the two takes, the sentence after. */
  fieldset { display: flex; flex-direction: column; gap: 2px; margin: 0; padding: 0; border: 0; min-inline-size: 0; }
  .row { display: grid; grid-template-columns: var(--who) minmax(0, 1fr) 32px; align-items: start; padding: 6px 0; border-radius: 7px; }
  .row:not(.chosen):hover { background: var(--app-surface-hover); }
  .row.chosen { background: var(--app-accent-subtle); }
  .row:has(input:focus-visible), .pic:has(input:focus-visible) .frame, .both:has(input:focus-visible) { outline: 2px solid var(--app-focus-ring); outline-offset: -2px; }
  fieldset:disabled .row:hover:not(.chosen) { background: none; }
  /* The radio, the name and the sentence are one target. */
  .pick { display: contents; cursor: pointer; }
  fieldset:disabled .pick { cursor: default; }
  .who {
    display: flex; align-items: center; gap: 9px; min-height: 25px; padding-left: 12px;
    font-size: 13px; line-height: 1.4; color: var(--app-text-secondary); cursor: pointer;
  }
  input[type="radio"] { flex: none; width: 16px; height: 16px; margin: 0; accent-color: var(--app-accent); cursor: inherit; }
  input[type="radio"]:focus-visible { outline: none; }

  /* The author's prose, set as prose. */
  .txt, .context { font-family: Charter, "Bitstream Charter", Georgia, serif; font-size: 16px; line-height: 1.55; overflow-wrap: anywhere; }
  .txt { grid-column: 2; color: var(--app-text); white-space: pre-wrap; cursor: pointer; }
  .context { padding: 4px 32px 4px var(--who); color: var(--app-text-muted); }
  .passed .txt { color: var(--app-text-muted); }
  .gone { font-style: italic; color: var(--app-text-muted); }
  .mono { font-family: var(--app-font-mono); font-size: 13px; }
  mark { background: color-mix(in srgb, var(--app-warning-bg) 55%, var(--app-warning-border)); color: inherit; border-radius: 3px; }
  textarea.txt { field-sizing: content; box-sizing: border-box; width: 100%; min-height: calc(1.55em + 14px); margin: -4px 0; padding: 6px 8px; resize: none; cursor: text; }
  textarea.txt.mono { font-family: var(--app-font-mono); }

  .edit {
    grid-column: 3; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; margin-top: -2px;
    padding: 0; border: 0; border-radius: 6px; background: none; color: var(--app-text-muted); cursor: pointer;
  }
  .edit:hover { background: var(--app-surface-hover); color: var(--app-text); }
  .edit:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: -2px; }
  .note { padding: 4px 0 0 var(--who); font-size: 13px; line-height: 1.5; color: var(--app-text-muted); }

  /* A picture: the two side by side, its name under them, then both. */
  .pics { display: flex; gap: 20px; padding-left: var(--who); }
  .pic { display: flex; flex-direction: column; gap: 8px; flex: 0 1 236px; min-width: 0; cursor: pointer; }
  .pic .who { padding-left: 0; }
  .frame {
    display: flex; align-items: center; justify-content: center; height: 150px; overflow: hidden;
    border-radius: 6px; background: var(--app-surface-sunken); box-shadow: 0 0 0 1px var(--app-border);
  }
  .frame img { max-width: 100%; max-height: 100%; object-fit: contain; }
  .passed img { opacity: 0.5; }
  .caption { padding: 6px 0 0 var(--who); font-size: 13px; color: var(--app-text-muted); overflow-wrap: anywhere; }
  .both {
    display: flex; align-items: center; gap: 9px; align-self: flex-start; min-height: 32px; margin: 6px 0 0 var(--who);
    padding-right: 8px; border-radius: 6px; font-size: 14px; color: var(--app-text); cursor: pointer;
  }
  fieldset:disabled :is(.pic, .both, .who, .txt) { cursor: default; }

  .text-btn {
    display: inline-flex; align-items: center; gap: 6px; min-height: 28px; padding: 0 6px; border: 0; border-radius: 6px; background: none;
    font: inherit; font-size: 13px; font-weight: 500; color: var(--app-link); cursor: pointer; white-space: nowrap;
  }
  .text-btn:hover:not(:disabled) { color: var(--app-link-hover); background: var(--app-surface-hover); }
  .text-btn:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: 1px; }
  .text-btn:disabled { opacity: 0.45; cursor: default; }
  .next { align-self: flex-start; margin-left: calc(var(--who) - 6px); }
  .error { font-size: 13px; line-height: 1.4; color: var(--app-error-text); }

  /* Drafts' names (any length) and a phone: the side's name above its sentence, the prose the full width. */
  .stacked { --who: 4px; }
  .stacked .row { grid-template-columns: minmax(0, 1fr) 32px; padding: 8px 4px 8px 0; }
  .stacked .who { grid-column: 1; padding-left: 8px; }
  .stacked .txt { grid-column: 1 / -1; padding: 2px 8px 0 33px; }
  .stacked textarea.txt { grid-column: 1 / -1; width: calc(100% - 41px); margin: 4px 8px 0 33px; }
  .stacked .edit { grid-column: 2; grid-row: 1; }
  .stacked .context { padding: 4px 4px; }
  @media (max-width: 640px) {
    .choose { --who: 4px; }
    .row { grid-template-columns: minmax(0, 1fr) 32px; padding: 8px 4px 8px 0; }
    .who { grid-column: 1; padding-left: 8px; }
    .txt { grid-column: 1 / -1; padding: 2px 8px 0 33px; font-size: 15px; }
    textarea.txt { grid-column: 1 / -1; width: calc(100% - 41px); margin: 4px 8px 0 33px; }
    .edit { grid-column: 2; grid-row: 1; }
    .context { padding: 4px 4px; font-size: 15px; }
    .pics { gap: 12px; padding-left: 4px; }
    .pic { flex-basis: 50%; }
    .frame { height: 106px; }
    .next { margin-left: 0; }
  }
</style>
