<script lang="ts">
  /**
   * The numbered steps at the top of a wizard (New book, Publish). It shows
   * where you are; Next and Back move between steps.
   */
  import Icon from "#lib/components/Icon.svelte";

  let { steps, current, label, attention = -1 }: {
    steps: readonly string[];
    current: number;
    label: string;
    /** A step already passed that still needs something. */
    attention?: number;
  } = $props();
</script>

<ol class="steps" aria-label={label}>
  {#each steps as name, i (name)}
    {@const warn = i === attention && current > i}
    <li class:attention={warn} class:current={current === i} aria-current={current === i ? "step" : undefined}>
      <span class="dot">
        {#if warn}<Icon name="triangle-alert" size={12} /><span class="sr-only">Needs setup:</span>
        {:else if current > i}<Icon name="check" size={12} /><span class="sr-only">Completed:</span>
        {:else}{i + 1}{/if}
      </span>
      {name}
    </li>
  {/each}
</ol>

<style>
  .steps { list-style: none; display: flex; flex-wrap: wrap; gap: 6px 16px; margin: 0; padding: 0; }
  li { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--app-text-muted); white-space: nowrap; }
  .current { color: var(--app-text); }
  .dot { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-radius: 50%; border: 1px solid var(--app-border-strong); font-size: 12px; }
  .current .dot { background: var(--app-accent); color: var(--app-accent-text); border-color: var(--app-accent-border); }
  .attention { color: var(--app-warning-text); }
  .attention .dot { border-color: currentColor; }
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
</style>
