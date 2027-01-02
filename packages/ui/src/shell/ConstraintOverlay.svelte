<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity'
  import { worldToScreen } from '@vitrum/core'
  import { pointAt } from '@vitrum/geometry'
  import type { ViewportController } from '../canvas/viewport.svelte'
  import type { EditController } from '../tools/edit.svelte'
  import { symbolFor } from '../tools/constraintSymbols'
  import ConstraintIcon from './ConstraintIcon.svelte'
  let { edit, viewport }: { edit: EditController; viewport: ViewportController } = $props()

  // Place badges beside their references in screen space. A crowded area
  // gets fewer badges instead of hiding the geometry behind a stack.
  const badges = $derived.by(() => {
    const occupied = new SvelteSet<string>()
    const result: { id: string; x: number; y: number; name: ReturnType<typeof symbolFor> }[] = []
    for (const row of edit.visibleConstraints) {
      if (row.rule.kind === 'dimension') continue
      const anchors = row.locations.length
        ? row.locations
        : row.segments.map((s) => pointAt(s.geometry, 0.5))
      const seen = new SvelteSet<string>()
      for (const [i, anchor] of anchors.entries()) {
        const pos = worldToScreen(viewport.transform, anchor)
        const cell = Math.round(pos.x / 6) + ',' + Math.round(pos.y / 6)
        if (seen.has(cell)) continue
        seen.add(cell)
        for (const [dx, dy] of [
          [15, -16],
          [15, 16],
          [-15, -16],
          [-15, 16],
          [37, -16],
          [37, 16],
        ] as const) {
          const x = Math.round(pos.x + dx),
            y = Math.round(pos.y + dy)
          if (x < 11 || y < 11 || x > viewport.width - 11 || y > viewport.height - 11) continue
          const cells = [x - 10, x + 10].flatMap((a) =>
            [y - 10, y + 10].map((b) => Math.floor(a / 21) + ',' + Math.floor(b / 21)),
          )
          if (cells.some((key) => occupied.has(key))) continue
          for (const key of cells) occupied.add(key)
          result.push({ id: row.id + ':' + i, x, y, name: symbolFor(row.rule) })
          break
        }
      }
    }
    return result
  })
</script>

<div class="symbols" aria-hidden="true">
  {#each badges as badge (badge.id)}
    <span style:left={badge.x + 'px'} style:top={badge.y + 'px'}
      ><ConstraintIcon name={badge.name} size={16} /></span
    >
  {/each}
</div>

<style>
  .symbols {
    position: absolute;
    inset: 0;
    pointer-events: none;
    overflow: hidden;
    z-index: 2;
  }
  span {
    position: absolute;
    display: grid;
    place-items: center;
    transform: translate(-50%, -50%);
    width: 19px;
    height: 19px;
    background: var(--paper-0);
    border-radius: 4px;
    color: var(--cobalt-600);
    box-shadow: 0 0 0 1px var(--border-subtle);
  }
</style>
