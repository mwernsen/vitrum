<script lang="ts">
  import Check from 'lucide-svelte/icons/check'
  import PackagePlus from 'lucide-svelte/icons/package-plus'
  import type { WorkshopStock } from './stock.svelte'
  let { stock, id, name }: { stock: WorkshopStock; id: string; name: string } = $props()
  const held = $derived(stock.ids.has(id))
  const action = $derived(held ? 'Remove from stock' : 'Add to stock')
</script>

<button
  type="button"
  aria-label={action + ' — ' + name}
  title={action}
  class:held
  onclick={() => stock.update([id], !held)}
>
  {#if held}<Check size={14} /> In stock{:else}<PackagePlus size={14} /> Add to stock{/if}
</button>

<style>
  button {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 5px 10px;
    white-space: nowrap;
    border: 1px solid var(--border-strong);
    border-radius: 999px;
    background: var(--paper-0);
    font: 600 12px/1.3 var(--font-sans);
    color: var(--text-body);
    cursor: pointer;
    transition:
      background 0.14s,
      color 0.14s,
      border-color 0.14s;
  }
  button:hover {
    background: var(--ink-900);
    border-color: var(--ink-900);
    color: var(--paper-0);
  }
  .held {
    background: var(--success-100);
    color: var(--success-600);
    border-color: transparent;
  }
  .held:hover {
    background: var(--success-600);
    border-color: var(--success-600);
  }
  button:focus-visible {
    box-shadow: var(--focus-ring);
  }
</style>
