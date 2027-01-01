<script lang="ts">
  import ConstraintIcon from './ConstraintIcon.svelte'
  import { symbolFor } from '../tools/constraintSymbols'
  import { constraintKey } from '@vitrum/model'
  import type { EditController } from '../tools/edit.svelte'
  let {
    edit,
    x,
    y,
    width,
    height,
  }: { edit: EditController; x: number; y: number; width: number; height: number } = $props()
  let w = $state(0),
    h = $state(0)
</script>

<div
  class="relations"
  role="toolbar"
  aria-label="Sketch relations"
  bind:clientWidth={w}
  bind:clientHeight={h}
  style:left={Math.max(4, Math.min(x - w / 2, width - w - 4)) + 'px'}
  style:top={Math.max(4, Math.min(y > h + 24 ? y - h - 20 : y + 24, height - h - 4)) + 'px'}
>
  {#each edit.dimensionOptions as { rule, label, enabled, lengthDimension } (rule.measure)}
    <button
      class="dimension"
      aria-label={label}
      aria-pressed={enabled}
      title={enabled ? 'Edit ' + label : 'Set driving ' + label.toLowerCase()}
      onclick={() => edit.beginDimension(rule, !enabled && !rule.label)}
      ><ConstraintIcon name={symbolFor(rule, lengthDimension)} />{label}</button
    >
  {/each}
  {#each edit.options as { rule, label, enabled } (constraintKey(rule))}
    <button
      aria-label={label}
      aria-pressed={enabled}
      title={enabled ? 'Remove ' + label : label}
      onclick={() => edit.constrain(rule)}><ConstraintIcon name={symbolFor(rule)} />{label}</button
    >
  {/each}
</div>

<style>
  .relations {
    position: absolute;
    z-index: 4;
    display: flex;
    flex-wrap: wrap;
    width: max-content;
    max-width: 95%;
    padding: var(--space-1);
    gap: var(--space-1);
    background: var(--paper-0);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-pop);
  }
  button {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    cursor: pointer;
    background: var(--paper-50);
    color: var(--ink-950);
    font: var(--text-caption);
    border: 0;
    border-radius: var(--radius-sm);
    padding: 6px 9px;
  }
  .dimension {
    color: var(--cobalt-600);
    font-weight: 600;
  }
  button:hover {
    background: var(--paper-100);
  }
  button[aria-pressed='true'] {
    background: var(--ink-950);
    color: var(--paper-0);
  }
</style>
