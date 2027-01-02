<script lang="ts">
  /** FirstLine — what has to happen before a tab can work: the status's own headline and its one button. */
  import Icon from "#lib/components/Icon.svelte";
  import type { StatusActionId, StatusLine } from "#lib/save-status.ts";

  let { line, busy, onAction }: { line: StatusLine; busy: boolean; onAction: (id: StatusActionId) => void } = $props();
</script>

<div class="cs-first">
  <Icon name={line.icon} size={15} />
  <span>{line.headline}</span>
  {#if line.primary}
    {@const { id, label } = line.primary}
    <button class="cs-btn app-btn-primary" disabled={busy} onclick={() => onAction(id)}>{label}</button>
  {/if}
</div>
