<script lang="ts">
  /**
   * ReviewFileDetail — one changed file opened under its row (ReviewFiles).
   * Where both sides changed the same passages: those passages, one after the
   * other, each as both sides have it, with what to keep. A picture: as both
   * sides have it. Any other text: what will change in it, as a comparison.
   *
   * PWA-clean (§8): api.* routes only.
   */
  import { onMount } from "svelte";
  import Segmented from "#lib/components/Segmented.svelte";
  import TwoTakes from "#lib/components/TwoTakes.svelte";
  import VersionCompareView from "#lib/components/VersionCompareView.svelte";
  import { api, type Keep, type OtherSide, type ReviewFile } from "#lib/api.ts";
  import { findTwoVersions } from "#lib/editor/two-versions.ts";
  import { friendlyHostError, unwrapRouteError } from "#lib/errors.ts";
  import { keepOptions } from "#lib/routes/review-picks.ts";

  let {
    projectDir,
    file,
    other,
    names,
    keepLabels,
    keep,
    disabled = false,
    onpick,
  }: {
    projectDir: string;
    file: ReviewFile;
    other: OtherSide;
    /** What each side is called over its text or picture. */
    names: { yours: string; online: string };
    /** What each side is called on the choice. */
    keepLabels: Record<Keep, string>;
    /** What is kept of the file, or of each passage both changed. */
    keep: (Keep | null)[];
    disabled?: boolean;
    onpick: (keep: Keep, passage: number) => void;
  } = $props();

  const isCss = $derived(/\.css$/i.test(file.path));
  let texts = $state<{ mine: string; theirs: string; combined?: string } | null>(null);
  let failed = $state<string | null>(null);
  const passages = $derived(file.clash && texts?.combined ? findTwoVersions(texts.combined.replace(/\r\n?/g, "\n")) : []);
  /** The comparison goes from what is there to what will be. */
  const given = $derived.by(() => {
    if (!texts) return undefined;
    if (!file.theirs) return { before: texts.theirs, after: texts.mine, labels: { before: names.online, after: names.yours } };
    return texts.combined !== undefined && !file.clash
      ? { before: texts.mine, after: texts.combined, labels: { before: names.yours, after: "With both changes" } }
      : { before: texts.mine, after: texts.theirs, labels: { before: names.yours, after: names.online } };
  });
  const pictures = $derived(
    (["mine", "theirs"] as const).map((side) => ({
      name: side === "mine" ? names.yours : names.online,
      src: file.ids[side] && api.vcs.reviewPictureUrl(projectDir, file.path, side, file.ids[side], other),
    })),
  );

  async function load(): Promise<void> {
    failed = null;
    try {
      const r = await api.vcs.reviewFile(projectDir, file.path, other);
      if (!r.binary) texts = r;
    } catch (e) {
      failed = friendlyHostError(unwrapRouteError(e instanceof Error ? e.message : String(e)));
    }
  }
  onMount(() => {
    if (file.text) void load();
  });
</script>

<div class="detail">
  {#if failed}
    <p class="error" role="alert">Couldn't open this file. {failed} <button class="ghost small" onclick={() => void load()}>Try again</button></p>
  {:else if !file.text}
    <div class="pictures">
      {#each pictures as p}
        <figure>
          <figcaption>{p.name}</figcaption>
          {#if p.src}<img src={p.src} alt="{file.path}, {p.name}" />{:else}<p>Not there.</p>{/if}
        </figure>
      {/each}
    </div>
  {:else if file.clash && passages.length === file.clash}
    {#each passages as p, i (i)}
      <div class="passage">
        <!-- The one passage of a file is chosen on the file's own row. -->
        {#if passages.length > 1}<div class="passage-head">
          <span>{isCss ? "Rule" : "Passage"} {i + 1} of {passages.length}</span>
          <Segmented
            label="What to keep of passage {i + 1}"
            value={keep[i] ?? null}
            options={keepOptions(file)
              .filter((k) => k !== "both" || (p.yours.trim() && p.online.trim()))
              .map((id) => ({ id, label: keepLabels[id] }))}
            {disabled}
            onpick={(k) => onpick(k, i)}
          />
        </div>{/if}
        <TwoTakes yours={p.yours} online={p.online} labels={names} {isCss} />
        {#if keep[i] === "both"}<p>Both stay in the file, {other.draft ? "this draft's" : "yours"} first.</p>{/if}
      </div>
    {/each}
  {:else if given}
    <div class="compare"><VersionCompareView {projectDir} path={file.path} {given} /></div>
  {/if}
</div>

<style>
  .detail { border-top: 1px solid var(--app-border-subtle); }
  .detail > p { padding: 10px 14px; }
  .compare { display: flex; flex-direction: column; max-height: 420px; }
  .passage { display: flex; flex-direction: column; gap: 8px; padding: 10px 8px 14px 14px; }
  .passage p { margin: 0; color: var(--app-text-secondary); }
  .passage + .passage { border-top: 1px solid var(--app-border-subtle); }
  .passage-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 12px; color: var(--app-text-secondary); }
  .pictures { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; padding: 12px 14px 14px; }
  figure { display: flex; flex-direction: column; gap: 6px; margin: 0; }
  figcaption { font-size: 12px; font-weight: 600; color: var(--app-text-muted); }
  figure p { margin: 0; color: var(--app-text-muted); }
  img { max-width: 100%; max-height: 320px; object-fit: contain; align-self: flex-start; border: 1px solid var(--app-border); border-radius: 6px; background: var(--app-surface-sunken); }

  @media (max-width: 480px) {
    .pictures { grid-template-columns: minmax(0, 1fr); }
  }
</style>
