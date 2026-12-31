import { EPS, intersect, vec2, type Line } from '@vitrum/geometry'
import { resolveCame, type TechniqueSettings } from '../technique'
import { rectangleDrafts } from './shapes'
import type { SegmentDraft } from './types'

type Edge = SegmentDraft & { readonly id: string }
interface InsetPlan {
  drafts: SegmentDraft[]
  error?: string
  clearMm?: number
}

// A rail may already have been split into several spans by T-junctions.
function rectangleBounds(lines: Line[]) {
  const points = lines.flatMap((l) => [l.a, l.b])
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y)
  const left = Math.min(...xs),
    right = Math.max(...xs),
    top = Math.min(...ys),
    bottom = Math.max(...ys)
  const sides: [number, number][][] = [[], [], [], []]
  for (const { a, b } of lines) {
    if (a.x === b.x && (a.x === left || a.x === right))
      sides[a.x === left ? 0 : 1]!.push([Math.min(a.y, b.y), Math.max(a.y, b.y)])
    else if (a.y === b.y && (a.y === top || a.y === bottom))
      sides[a.y === top ? 2 : 3]!.push([Math.min(a.x, b.x), Math.max(a.x, b.x)])
    else return null
  }
  for (const [i, side] of sides.entries()) {
    let next = i < 2 ? top : left
    for (const [start, end] of side.sort(([a], [b]) => a - b)) {
      if (Math.abs(start - next) > EPS) return null
      next = end
    }
    if (Math.abs(next - (i < 2 ? bottom : right)) > EPS) return null
  }
  return { left, right, top, bottom }
}

/** Offset a drawn rectangular border, falling back to the allowance-adjusted panel frame. */
export function planInset(
  segments: readonly Edge[],
  frame: readonly Edge[],
  mm: number,
  technique?: TechniqueSettings,
): InsetPlan {
  const fail = (error: string) => ({ drafts: [], error })
  const drawn = segments.filter((s) => s.role === 'border')
  const edges = drawn.length ? drawn : frame
  if (!edges.length) return fail('Set a panel size or draw a rectangular panel border first.')
  const lines = edges.flatMap((s) => (s.geometry.kind === 'line' ? [s.geometry] : []))
  const box = lines.length === edges.length && rectangleBounds(lines)
  if (!box) return fail('The outer border must be a closed, axis-aligned rectangle.')
  if (!Number.isFinite(mm) || mm <= 0) return fail('Enter a positive distance.')
  const { left, right, top, bottom } = box
  if (Math.min(right - left, bottom - top) <= 2 * mm + EPS)
    return fail('The inset must be less than half the shorter side.')
  const drafts = rectangleDrafts(vec2(left + mm, top + mm), vec2(right - mm, bottom - mm))
  for (const s of segments) {
    if (
      s.role === 'lead' &&
      s.geometry.kind === 'line' &&
      drafts.some((d) => intersect(d.geometry, s.geometry).length > 1)
    )
      return fail('This inset overlaps existing lead.')
  }
  if (technique?.kind === 'lead') {
    const inner = resolveCame(technique, '').flangeMm
    const outer = Math.max(...edges.map((e) => resolveCame(technique, e.id).flangeMm))
    const clearMm = mm - (inner + outer) / 2
    if (clearMm <= 0) return fail('Increase the inset to leave visible glass between came faces.')
    return { drafts, clearMm }
  }
  return { drafts }
}
