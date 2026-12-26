import { pieceKey } from '@vitrum/core'
import { cubic, line, vec2 } from '@vitrum/geometry'
import {
  addSegments,
  setGlassAssignments,
  STARTER_GLASSES,
  upsertGlass,
  weldSegments,
} from '@vitrum/model'

import type { DocumentController } from '../document/controller.svelte'

/** A fresh local design with one pane left for the maker to paint. */
export async function startSample(doc: DocumentController): Promise<boolean> {
  if (
    !(await doc.newPanel({
      name: 'Tidal light',
      widthMm: 240,
      heightMm: 300,
      units: 'mm',
      technique: 'foil',
    }))
  )
    return false
  const rows = [5, 105, 195, 295].map(
    (y, i) => [vec2(5, y), vec2(i % 2 ? 145 : 95, y), vec2(235, y)] as const,
  )
  const drafts = rows.flatMap(([l, m, r], i) => {
    const next = rows[i + 1]
    const edge = i === 0 || !next ? ('border' as const) : ('lead' as const)
    return [
      { geometry: line(l, m), role: edge },
      { geometry: line(m, r), role: edge },
      ...(next
        ? [
            { geometry: line(l, next[0]), role: 'border' as const },
            { geometry: line(r, next[2]), role: 'border' as const },
            {
              geometry: cubic(m, vec2(m.x, m.y + 42), vec2(next[1].x, next[1].y - 42), next[1]),
              role: 'lead' as const,
            },
          ]
        : []),
    ]
  })
  doc.execute(addSegments(weldSegments(drafts).segments))
  const colors = ['gl-teal-cathedral', 'gl-amber-cathedral', 'gl-fog-ripple']
  for (const id of colors) doc.execute(upsertGlass(STARTER_GLASSES.find((g) => g.id === id)!))
  const pieces = [...doc.detect().pieces].sort(
    (a, b) => a.centroid.y - b.centroid.y || a.centroid.x - b.centroid.x,
  )
  doc.execute(
    setGlassAssignments(
      Object.fromEntries(
        pieces.slice(0, -1).map((p, i) => [pieceKey(p), colors[i % colors.length]!]),
      ),
    ),
  )
  return true
}
