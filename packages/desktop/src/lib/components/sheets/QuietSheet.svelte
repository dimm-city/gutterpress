<script lang="ts">
  /**
   * QuietSheet — what the quiet cloud opens: that everything is sent, where
   * the online copy is and who last changed what, with the "Send changes
   * automatically" switch under it (the same setting as Settings → Saving);
   * the book's drafts (compact, with New draft) and Version history. Nothing
   * to fix here.
   *
   * PWA-clean (§8): api.* routes only.
   */
  import type { Snippet } from "svelte";
  import SyncSheet from "#lib/components/SyncSheet.svelte";
  import Icon from "#lib/components/Icon.svelte";

  let {
    title,
    address = null,
    incoming = null,
    canSync = false,
    autoSync,
    onAutoSync,
    drafts,
    onBrowseVersions,
    onClose,
  }: {
    /** "Everything is sent", or what is true instead ("Sending soon", "Saved on this computer"). */
    title: string;
    /** Where the online copy is ("github.com/ada/the-toll-road"); null: none. */
    address?: string | null;
    /** The newest change that came in ("Grace Ito changed Low Water at 10:42."). */
    incoming?: string | null;
    /** The online copy can be sent to: the switch shows. */
    canSync?: boolean;
    autoSync: boolean;
    onAutoSync: (on: boolean) => void;
    /** The drafts list (DraftsSheet, compact); absent for a book without versions. */
    drafts?: Snippet;
    /** Open Version history (the host closes the sheet first). */
    onBrowseVersions: () => void;
    onClose: () => void;
  } = $props();

  const note = $derived([address ? `Online at ${address}.` : "", incoming ?? ""].filter(Boolean).join(" ") || undefined);
</script>

<SyncSheet {title} {note} {onClose}>
  {#if canSync}
    <!-- Beside the online copy it is about, under the line that says where it is. -->
    <label class="switch-row">
      <input type="checkbox" role="switch" checked={autoSync} onchange={(e) => onAutoSync(e.currentTarget.checked)} />
      Send changes automatically
    </label>
  {/if}
  {#if drafts}
    <section aria-labelledby="quiet-drafts">
      <h3 id="quiet-drafts">Drafts</h3>
      {@render drafts()}
    </section>
  {/if}
  <button type="button" class="row-btn" onclick={onBrowseVersions}><Icon name="history" size={14} />Version history…</button>
</SyncSheet>

<style>
  .switch-row { display: inline-flex; align-items: center; gap: 10px; min-height: 32px; font-size: 13px; color: var(--app-text-secondary); cursor: pointer; }
  section { display: flex; flex-direction: column; gap: 4px; margin-top: 16px; }
  h3 { margin: 0; font-size: 14px; font-weight: 600; color: var(--app-text); }
  /* A plain row, as New draft: an icon and its words. */
  .row-btn {
    display: inline-flex; align-items: center; gap: 6px; min-height: 32px; margin-top: 8px; padding: 6px 8px;
    border: 0; border-radius: 6px; background: transparent; color: var(--app-text-secondary); font: inherit; font-size: 13px; cursor: pointer;
  }
  .row-btn:hover { background: var(--app-surface-hover); color: var(--app-text); }
  .row-btn:focus-visible { outline: 2px solid var(--app-focus-ring); outline-offset: -2px; }
</style>
