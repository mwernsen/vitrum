<script lang="ts">
  import PackageCheck from 'lucide-svelte/icons/package-check'
  let { active, onchange }: { active: boolean; onchange: (active: boolean) => void } = $props()
</script>

<button type="button" aria-pressed={active} onclick={() => onchange(!active)}>
  <PackageCheck size={15} /> In stock only
</button>

<style>
  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-height: 32px;
    padding: 0 12px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    background: var(--paper-0);
    font: 600 13px var(--font-sans);
    color: var(--text-body);
    cursor: pointer;
  }
  button:hover {
    background: var(--paper-100);
    border-color: var(--ink-500);
  }
  button[aria-pressed='true'] {
    background: var(--success-600);
    color: var(--paper-0);
    border-color: var(--success-600);
  }
  button[aria-pressed='true']:hover {
    filter: brightness(0.85);
  }
  button:focus-visible {
    box-shadow: var(--focus-ring);
  }
</style>
