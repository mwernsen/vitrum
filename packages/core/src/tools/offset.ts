import {
  EPS,
  add,
  bboxOf,
  bboxOverlap,
  arc,
  closestPoint,
  cross,
  cubic,
  distance,
  dot,
  equals,
  intersect,
  line,
  offsetArc,
  offsetCubic,
  offsetLine,
  pointAt,
  pointInPolygon,
  polygon,
  scale,
  splitAt,
  sub,
  tangentAt,
  type Vec2,
} from '@vitrum/geometry'
import type { Piece, PieceSegment } from '../pieces'
import { curveEndpoints } from '../snap'
import type { DrawGeometry as Curve, SegmentDraft } from './types'

export const OFFSET_MODES = ['Single', 'Tangent', 'Connected', 'Piece'] as const
export type OffsetMode = (typeof OFFSET_MODES)[number]

function reverse(c: Curve): Curve {
  switch (c.kind) {
    case 'line':
      return line(c.b, c.a)
    case 'arc':
      return arc(c.center, c.radius, c.endAngle, c.startAngle, !c.ccw)
    case 'cubic':
      return cubic(c.p3, c.p2, c.p1, c.p0)
  }
}

// Detection may walk only a fraction of a span, or walk it backwards.
function portion(c: Curve, a: number, b: number): Curve {
  if (a > b) return reverse(portion(c, b, a))
  const head = b === 1 ? c : (splitAt(c, b)[0] as Curve)
  return a === 0 ? head : (splitAt(head, a / b)[1] as Curve)
}

export function pickOffsetPath(
  segments: readonly PieceSegment[],
  pieces: readonly Piece[],
  at: Vec2,
  radius: number,
  mode: OffsetMode,
): Curve[] {
  if (mode === 'Piece') {
    const piece = pieces.find((p) => pointInPolygon(polygon(p.ring, p.holeRings), at))
    if (!piece) return []
    const byId = new Map(segments.map((s) => [s.id, s.geometry]))
    const path: Curve[] = []
    for (const span of piece.boundary) {
      const c = byId.get(span.segmentId)
      if (!c) return []
      path.push(portion(c, span.tStart, span.tEnd))
    }
    return path
  }
  let seed: PieceSegment | undefined
  for (const s of segments) {
    if (s.role === 'construction') continue
    const d = closestPoint(s.geometry, at).distance
    if (d <= radius) {
      seed = s
      radius = d
    }
  }
  if (!seed) return []
  if (mode === 'Single' || seed.endpoints[0] === seed.endpoints[1]) return [seed.geometry]
  const adjacent = new Map<string, PieceSegment[]>()
  for (const s of segments) {
    if (s.role === 'construction') continue
    for (const node of s.endpoints) {
      const list = adjacent.get(node) ?? []
      list.push(s)
      adjacent.set(node, list)
    }
  }
  const used = new Set([seed.id])
  // Walk away from each endpoint. At branches never guess which contour the maker meant.
  function walk(node: string, previous: Curve, stop: string) {
    const result: Curve[] = []
    while (node !== stop) {
      const options = (adjacent.get(node) ?? [])
        .filter((s) => !used.has(s.id))
        .map((s) => {
          const forward = s.endpoints[0] === node
          return {
            id: s.id,
            next: s.endpoints[forward ? 1 : 0],
            curve: forward ? s.geometry : reverse(s.geometry),
          }
        })
        .filter(
          (o) =>
            mode !== 'Tangent' || dot(tangentAt(previous, 1), tangentAt(o.curve, 0)) > 1 - 1e-6,
        )
      if (options.length !== 1) break
      const { id, next, curve } = options[0]!
      used.add(id)
      result.push(curve)
      node = next
      previous = curve
    }
    return result
  }
  const [a, b] = seed.endpoints
  const after = walk(b, seed.geometry, a)
  const before = walk(a, reverse(seed.geometry), b)
  return [...before.reverse().map(reverse), seed.geometry, ...after]
}

/** Signed normal distance on the nearest span. Positive is left along the ordered path. */
export function offsetDistance(path: readonly Curve[], at: Vec2): number {
  let best = Infinity,
    d = 0
  for (const c of path) {
    const hit = closestPoint(c, at)
    if (hit.distance >= best) continue
    best = hit.distance
    d = cross(tangentAt(c, hit.t), sub(at, hit.point))
  }
  return d
}

function shifted(c: Curve, d: number): Curve[] {
  switch (c.kind) {
    case 'line':
      return [offsetLine(c, d)]
    case 'arc': {
      const a = offsetArc(c, d)
      return a ? [a] : []
    }
    case 'cubic':
      return offsetCubic(c, d)
  }
}

function join(parts: Curve[], next: Curve[], corner: Vec2, d: number): Curve | null {
  const i = parts.length - 1
  const a = parts[i]!,
    b = next[0]!
  const end = pointAt(a, 1),
    start = pointAt(b, 0)
  if (equals(end, start)) return null
  const u = tangentAt(a, 1),
    v = tangentAt(b, 0)
  const turn = cross(u, v)
  if (a.kind === 'line' && b.kind === 'line' && Math.abs(turn) > EPS) {
    const p = add(end, scale(u, cross(sub(start, end), v) / turn))
    if (distance(p, corner) > 10 * Math.abs(d)) throw new Error('Sharp corner')
    if (dot(sub(p, a.a), u) <= EPS || dot(sub(b.b, p), v) <= EPS) throw new Error('Collapsed edge')
    parts[i] = line(a.a, p)
    next[0] = line(p, b.b)
    return null
  }
  if (turn * d < 0) {
    const angle = (p: Vec2) => Math.atan2(p.y - corner.y, p.x - corner.x)
    return arc(corner, Math.abs(d), angle(end), angle(start), turn > 0)
  }
  const hit = intersect(a, b).sort(
    (x, y) => distance(x.point, corner) - distance(y.point, corner),
  )[0]
  if (!hit || hit.t0 <= EPS || hit.t1 >= 1 - EPS) throw new Error('No safe join')
  parts[i] = portion(a, 0, hit.t0)
  next[0] = portion(b, hit.t1, 1)
  return null
}

// The model welds bit-identical coordinates. Reuse an arc's evaluated endpoint
// on the adjacent line or cubic even if the two differed only by roundoff.
function withEnd(c: Curve, start: boolean, p: Vec2): Curve {
  if (c.kind === 'line') return start ? line(p, c.b) : line(c.a, p)
  if (c.kind === 'cubic') return start ? cubic(p, c.p1, c.p2, c.p3) : cubic(c.p0, c.p1, c.p2, p)
  return c
}

export function offsetDrafts(path: readonly Curve[], d: number): SegmentDraft[] {
  if (!path.length || !Number.isFinite(d) || Math.abs(d) <= EPS) return []
  try {
    const groups = path.map((c) => shifted(c, d))
    if (groups.some((g) => !g.length)) return []
    const closed = equals(pointAt(path[0]!, 0), pointAt(path.at(-1)!, 1))
    for (let i = 0; i < groups.length - 1 + Number(closed && groups.length > 1); i++) {
      const group = groups[i]!
      const bridge = join(group, groups[(i + 1) % groups.length]!, pointAt(path[i]!, 1), d)
      if (bridge) group.push(bridge)
    }
    const curves = groups.flat()
    for (let i = closed ? 0 : 1; i < curves.length; i++) {
      const prev = (i + curves.length - 1) % curves.length
      const a = curves[prev]!,
        b = curves[i]!
      const end = curveEndpoints(a)[1],
        start = curveEndpoints(b)[0]
      if (!equals(end, start)) return []
      if (b.kind === 'arc') curves[prev] = withEnd(a, false, start)
      else curves[i] = withEnd(b, true, end)
    }
    const bounds = curves.map((c) => bboxOf(c))
    for (const [i, c] of curves.entries()) {
      const [a, b] = curveEndpoints(c)
      if (![a.x, a.y, b.x, b.y].every(Number.isFinite)) return []

      for (let j = 0; j < i - 1; j++) {
        if (closed && i === curves.length - 1 && j === 0) continue
        if (bboxOverlap(bounds[i]!, bounds[j]!) && intersect(c, curves[j]!).length) return []
      }
    }

    return curves.map((geometry) => ({ geometry, role: 'lead' }))
  } catch {
    // Bézier reduction and joins can fail on cusps. Never commit a partial contour.
    return []
  }
}
