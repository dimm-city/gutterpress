<script lang="ts">
  /**
   * WaitingChanges — the Online tab's file lists: the files changed on this
   * computer that will be sent (versions not sent yet and edits not in a
   * version, together) and the files changed online that will come in, each
   * with what changed ("4 paragraphs changed", "replaced") and, online, who
   * changed it and when. A file changed in both places says so. Below the
   * lists, the selected file: online now beside this computer, line by line.
   * Shown only when something is waiting.
   *
   * PWA-clean (§8): no reads of its own (the compare view reads one file's two texts).
   */
  import Icon from "#lib/components/Icon.svelte";
  import VersionCompareView from "#lib/components/VersionCompareView.svelte";
  import type { ComparedFile } from "#lib/api.ts";
  import { versionDescription, whenShort } from "#lib/routes/version-timeline.ts";

  let {
    projectDir,
    here,
    online,
    reason,
    now,
  }: {
    projectDir: string;
    /** Changed here, to be sent; null = this draft was never sent, so all of it goes. */
    here: ComparedFile[] | null;
    /** Changed online, to come in. */
    online: ComparedFile[];
    /** Why the online copy couldn't be compared just now. */
    reason?: string;
    now: number;
  } = $props();

  const files = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;
  const iconFor = (path: string) =>
    /\.(md|markdown|txt)$/i.test(path) ? "file-text"
    : /\.(png|jpe?g|gif|webp|svg|avif|tiff?)$/i.test(path) ? "image"
    : /\.css$/i.test(path) ? "palette"
    : "files";

  const onlineByPath = $derived(new Map(online.map((f) => [f.path, f])));
  /** The file whose changes show below: picked, else one changed in both places, else the first. */
  let picked = $state<string | null>(null);
  const selected = $derived.by(() => {
    const all = [...(here ?? []), ...online].map((f) => f.path);
    if (picked && all.includes(picked)) return picked;
    return (here ?? []).find((f) => onlineByPath.has(f.path))?.path ?? all[0] ?? null;
  });
  const inBoth = (path: string) => !!here?.some((f) => f.path === path) && onlineByPath.has(path);
  const sub = $derived(
    !selected ? ""
    : inBoth(selected) ? "Online now beside this computer"
    : onlineByPath.has(selected) ? "What changed online"
    : "Your changes since it was last online",
  );
  const by = (f: ComparedFile | undefined) => (f?.author ? ` by ${f.author}` : "");
</script>

{#snippet row(f: ComparedFile, side: "here" | "online")}
  <li>
    <button class="wc-row" class:open={selected === f.path} aria-pressed={selected === f.path} title={f.path} onclick={() => (picked = f.path)}>
      <span class="wc-kind"><Icon name={iconFor(f.path)} size={14} /></span>
      <span class="wc-name">{f.path}{#if f.kind === "added"}<span class="wc-tag new">NEW</span>{:else if f.kind === "removed"}<span class="wc-tag gone">DELETED</span>{/if}</span>
      <span class="wc-what">{f.kind === "changed" ? f.hint : ""}</span>
      <span class="wc-chev"><Icon name="chevron-right" size={14} /></span>
      {#if side === "online" && f.at}
        {@const note = f.message ? versionDescription(f.message) : null}
        <span class="wc-who">{f.author ? `${f.author} · ` : ""}{whenShort(f.at, now).replace(/^Today, /, "")}{#if note}{" · "}“{note}”{/if}</span>
      {:else if side === "here" && onlineByPath.has(f.path)}
        <span class="wc-both"><Icon name="triangle-alert" size={12} /> Also changed online{by(onlineByPath.get(f.path))}: if you both changed the same passage, you'll choose which to keep</span>
      {/if}
    </button>
  </li>
{/snippet}

<section class="wc section-card" aria-label="What changed">
  <div class="wc-grid">
    <div class="wc-side">
      <h3 class="wc-head"><span class="wc-arrow up"><Icon name="cloud-upload" size={15} /></span> On this computer · will be sent{#if here?.length}<span class="wc-count">{files(here.length)}</span>{/if}</h3>
      {#if here === null}
        <p class="wc-note">This draft isn't online yet, so all of it will be sent.</p>
      {:else if here.length}
        <ul class="wc-list" aria-label="On this computer, will be sent">{#each here as f (f.path)}{@render row(f, "here")}{/each}</ul>
      {:else}
        <p class="wc-note">Nothing. Everything here is online.</p>
      {/if}
    </div>
    <div class="wc-side">
      <h3 class="wc-head"><span class="wc-arrow down"><Icon name="cloud-download" size={15} /></span> Online · will come in{#if online.length}<span class="wc-count">{files(online.length)}</span>{/if}</h3>
      {#if reason}
        <p class="wc-note">Couldn't check online just now.</p>
      {:else if online.length}
        <ul class="wc-list" aria-label="Online, will come in">{#each online as f (f.path)}{@render row(f, "online")}{/each}</ul>
      {:else}
        <p class="wc-note">Nothing new online.</p>
      {/if}
    </div>
  </div>
</section>

{#if selected}
  <section class="wc-compare section-card" aria-label="Changes to {selected}">
    <header class="wc-compare-head"><b>{selected}</b><span>{sub}</span></header>
    {#key selected}<VersionCompareView {projectDir} path={selected} online />{/key}
  </section>
{/if}

<style>
  .wc-grid { display: grid; grid-template-columns: 1fr 1fr; }
  .wc-side { min-width: 0; padding-bottom: 6px; }
  .wc-side + .wc-side { border-left: 1px solid var(--app-border-subtle); }
  .wc-head { display: flex; align-items: center; gap: 8px; margin: 0; padding: 14px 18px 10px; font-size: 13.5px; font-weight: 600; color: var(--app-text); }
  .wc-arrow { display: inline-flex; }
  .wc-arrow.up { color: var(--app-warning-text); }
  .wc-arrow.down { color: var(--app-info-text); }
  .wc-count { margin-left: auto; font-size: 12px; font-weight: 500; color: var(--app-text-muted); }
  .wc-list { list-style: none; margin: 0; padding: 0; max-height: 340px; overflow-y: auto; }
  .wc-list li { border-top: 1px solid var(--app-border-subtle); }
  .wc-row {
    display: grid; grid-template-columns: 18px minmax(0, 1fr) auto 14px; align-items: center; gap: 2px 10px;
    width: 100%; padding: 8px 18px; border: 0; border-radius: 0; background: none; text-align: left; color: var(--app-text);
  }
  .wc-row:hover { background: var(--app-surface-hover); }
  .wc-row.open { background: var(--app-accent-subtle); box-shadow: inset 3px 0 0 var(--app-accent); }
  .wc-kind, .wc-chev { display: inline-flex; color: var(--app-text-muted); }
  .wc-name { min-width: 0; font-size: 13px; font-weight: 500; overflow-wrap: anywhere; }
  .wc-what { font-size: 12px; color: var(--app-text-secondary); white-space: nowrap; }
  .wc-who, .wc-both { grid-column: 2 / 4; font-size: 12px; }
  .wc-who { color: var(--app-text-muted); }
  .wc-both { display: inline-flex; align-items: center; gap: 5px; color: var(--app-warning-text); font-weight: 500; }
  .wc-tag { display: inline-block; margin-left: 6px; padding: 0 6px; border-radius: 4px; font-size: 11px; font-weight: 600; vertical-align: 1px; }
  .wc-tag.new { background: var(--app-success-bg); color: var(--app-success-strong); }
  .wc-tag.gone { background: var(--app-error-bg); color: var(--app-error-text); }
  .wc-note { margin: 0; padding: 4px 18px 10px; font-size: 12.5px; color: var(--app-text-muted); }
  .wc-compare { display: flex; flex-direction: column; height: 420px; overflow: hidden; }
  .wc-compare-head { display: flex; align-items: baseline; gap: 12px; padding: 10px 20px; border-bottom: 1px solid var(--app-border); }
  .wc-compare-head b { font-size: 13.5px; color: var(--app-text); overflow-wrap: anywhere; }
  .wc-compare-head span { font-size: 12px; color: var(--app-text-muted); }
  @media (max-width: 720px) {
    .wc-grid { grid-template-columns: 1fr; }
    .wc-side + .wc-side { border-left: 0; border-top: 1px solid var(--app-border-subtle); }
  }
</style>
