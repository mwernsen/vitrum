<script lang="ts">
  import { onDestroy } from 'svelte'
  import { dimensionLayout } from '../canvas/dimensionLayout'
  import { convertLength, toMillimetres, screenToWorld, worldToScreen } from '@vitrum/core'
  import { vec2, type Vec2 } from '@vitrum/geometry'
  import { constraintKey, type Dimension } from '@vitrum/model'
  import type { EditController } from '../tools/edit.svelte'
  import type { ViewportController } from '../canvas/viewport.svelte'
  let { edit, viewport }: { edit: EditController; viewport: ViewportController } = $props()
  onDestroy(() => edit.cancelDimension())
  let cursor = $state<Vec2 | null>(null)
  const screen = (p: Vec2) => worldToScreen(viewport.transform, p)
  const unit = (r: Dimension) => (r.measure === 'angle' ? '°' : viewport.unit)
  const value = (r: Dimension) =>
    r.measure === 'angle' ? r.value : convertLength(r.value, viewport.unit)
  const text = (r: Dimension) =>
    (r.measure === 'diameter' ? 'Ø ' : r.measure === 'radius' ? 'R ' : '') +
    Number(value(r).toFixed(viewport.unit === 'in' ? 4 : 2)) +
    ' ' +
    unit(r)
  const draft = $derived(edit.draft)
  const existing = $derived(
    draft && edit.dimensions.find((d) => constraintKey(d.rule) === constraintKey(draft.rule)),
  )
  const items = $derived.by(() => {
    const items = edit.dimensions.filter((d) => d !== existing)
    if (draft) items.push({ rule: draft.rule, points: edit.dimensionGeometry(draft.rule) })
    return items.map(({ rule, points }) => {
      const projected = points.map(screen)
      const [a, b] = projected as [Vec2, Vec2]
      const active = rule === draft?.rule
      const label =
        (active && draft?.placing && cursor) ||
        (rule.label ? screen(rule.label) : vec2((a.x + b.x) / 2, (a.y + b.y) / 2 - 36))
      return { rule, label, active, path: dimensionLayout(rule.measure, projected, label) }
    })
  })
  function local(e: MouseEvent) {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
    return vec2(e.clientX - box.left, e.clientY - box.top)
  }
  function focus(input: HTMLInputElement) {
    input.focus()
    input.select()
  }
  function cancel() {
    edit.cancelDimension()
    cursor = null
  }
  function escape(e: KeyboardEvent) {
    if (e.key === 'Escape' && edit.draft) {
      e.preventDefault()
      e.stopPropagation()
      cancel()
    }
  }
</script>

<svelte:window onkeydowncapture={escape} />
{#if items.length}
  <div class="dimensions" role="toolbar" aria-label="Driving dimensions">
    {#each items as item (constraintKey(item.rule))}
      {@const r = item.rule}
      <svg aria-hidden="true">
        <path d={item.path} />
      </svg>
      {#if item.active && draft && !draft.placing}
        <form
          aria-label="Edit dimension"
          style:left={Math.max(4, Math.min(viewport.width - 236, item.label.x - 110)) + 'px'}
          style:top={Math.max(4, Math.min(viewport.height - 94, item.label.y - 24)) + 'px'}
          onsubmit={(e) => {
            e.preventDefault()
            const n = Number(new FormData(e.currentTarget).get('size'))
            const result = r.measure === 'angle' ? n : toMillimetres(n, viewport.unit)
            edit.saveDimension({ ...r, value: result })
          }}
        >
          <label
            >{r.measure === 'normal' ? 'Perpendicular distance' : r.measure} ({unit(r)})
            <input
              use:focus
              name="size"
              type="number"
              step="any"
              min="0.00001"
              max={r.measure === 'angle' ? 179.99999 : undefined}
              required
              value={Number(value(r).toFixed(8))}
            /></label
          >
          <div class="actions">
            <button type="submit" class="apply">Apply</button>
            <button type="button" onclick={() => edit.beginDimension(r, true)}>Place</button>
            {#if existing}<button
                type="button"
                onclick={() => {
                  if (existing) edit.constrain(existing.rule)
                  cancel()
                }}>Remove</button
              >{/if}
            <button type="button" onclick={cancel}>Cancel</button>
          </div>
        </form>
      {:else}
        <button
          class="label"
          style:left={item.label.x + 'px'}
          style:top={item.label.y + 'px'}
          title="Edit dimension"
          onclick={() => edit.beginDimension(r)}>{text(r)}</button
        >
      {/if}
    {/each}
    {#if draft?.placing}
      <button
        class="place"
        aria-label="Place dimension"
        onpointermove={(e) => (cursor = local(e))}
        onclick={(e) => {
          if (!draft) return
          const label = screenToWorld(viewport.transform, local(e))
          edit.beginDimension({ ...draft.rule, label })
          cursor = null
        }}><span>Click to place dimension · Esc cancels</span></button
      >
    {/if}
  </div>
{/if}

<style>
  .dimensions,
  svg,
  .place {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  .dimensions {
    z-index: 3;
    color: var(--cobalt-600);
    font: var(--text-caption);
  }
  svg {
    fill: currentColor;
    stroke: currentColor;
    stroke-width: 1.2;
  }
  path {
    fill: none;
  }
  button,
  input,
  form {
    pointer-events: auto;
    font: inherit;
    color: inherit;
  }
  button {
    background: var(--paper-0);
    border: 0;
    cursor: pointer;
    border-radius: var(--radius-sm);
    padding: 4px 6px;
  }
  button:hover {
    background: var(--paper-100);
  }
  .label {
    position: absolute;
    transform: translate(-50%, -50%);
    white-space: nowrap;
    box-shadow: 0 0 0 1px var(--border-subtle);
    font-variant-numeric: tabular-nums;
  }
  form,
  .place span {
    position: absolute;
    color: var(--ink-950);
    background: var(--paper-0);
    padding: var(--space-2);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-pop);
  }
  form {
    z-index: 1;
    min-width: 212px;
  }
  label,
  .actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
  }
  label {
    text-transform: capitalize;
    margin-bottom: 6px;
  }
  input {
    width: 98px;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-sm);
    padding: 4px;
  }
  .apply {
    background: var(--ink-950);
    color: var(--paper-0);
  }
  .apply:hover {
    background: var(--cobalt-600);
  }
  button.place,
  button.place:hover {
    pointer-events: auto;
    background: transparent;
    cursor: crosshair;
  }
  .place span {
    bottom: 60px;
    left: 50%;
    transform: translateX(-50%);
  }
</style>
