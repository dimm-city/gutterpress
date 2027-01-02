<script lang="ts">
  /** ConfirmDialog — one question, answered by its button or Cancel. */
  import { dialogBehavior } from "#lib/dialog.ts";

  let { title, body, confirmLabel, onDone }: {
    title: string;
    body: string;
    confirmLabel: string;
    onDone: (yes: boolean) => void;
  } = $props();
</script>

<div class="dlg-backdrop" role="presentation" onclick={() => onDone(false)}></div>
<div class="dlg-shell confirm" use:dialogBehavior={{ onClose: () => onDone(false), labelledBy: "confirm-title", initialFocus: ".dlg-primary" }}>
  <header class="dlg-header"><h2 id="confirm-title">{title}</h2></header>
  <p>{body}</p>
  <footer class="dlg-actions">
    <button type="button" class="dlg-ghost" onclick={() => onDone(false)}>Cancel</button>
    <button type="button" class="dlg-primary app-btn-primary" onclick={() => onDone(true)}>{confirmLabel}</button>
  </footer>
</div>

<style>
  @import "../styles/dialog-shell.css";
  .confirm { width: min(440px, 92vw); }
  p { margin: 0; padding: 16px 18px; font-size: 13px; line-height: 1.45; color: var(--app-text-secondary); }
</style>
