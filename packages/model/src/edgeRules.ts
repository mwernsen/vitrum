import { add, closestPoint, dot, EPS, normalize, scale, sub, type Vec2 } from '@vitrum/geometry'
import type { Alignment } from './dimensions'
import { pointKey, type MovablePoint } from './sketchPoints'
import type { Segment, Project } from './types'
import { ConstraintConflict } from './constraintConflict'

// The editor and the persistence validator use the same capability checks.
// A construction line is an axis, never a pair of dimensionable end points.
export function pairModes(a: Segment, b: Segment): Extract<Alignment, { first: string }>['mode'][] {
  if (a.id === b.id) return []
  const x = a.geometry.kind,
    y = b.geometry.kind
  if (x === 'line' && y === 'line') {
    const modes: Extract<Alignment, { first: string }>['mode'][] = [
      'parallel',
      'perpendicular',
      'collinear',
    ]
    if (a.role !== 'construction' && b.role !== 'construction') modes.push('equal')
    return modes
  }
  if (x === 'arc' && y === 'arc') return ['concentric', 'equalRadius', 'tangent']
  if ((x === 'line' && y === 'arc') || (x === 'arc' && y === 'line')) return ['tangent']
  return []
}

export function acceptsPoint(s: Segment, p: MovablePoint) {
  return p.kind === 'center' ? s.id !== p.id : !s.endpoints.includes(p.id)
}

export function symmetryAllowed(s: Segment, p: MovablePoint, q: MovablePoint) {
  return (
    s.geometry.kind === 'line' &&
    acceptsPoint(s, p) &&
    acceptsPoint(s, q) &&
    pointKey(p) !== pointKey(q)
  )
}

// Lines act as axes. Bounded curves use the geometry kernel's nearest point
// so a point cannot wander onto the missing part of an arc.
export function projection(g: Segment['geometry'], p: Vec2): Vec2 {
  if (g.kind !== 'line') return closestPoint(g, p).point
  const dir = normalize(sub(g.b, g.a))
  return add(g.a, scale(dir, dot(sub(p, g.a), dir)))
}

// Resolve equal-size components before the positional solve. A driving size
// wins, followed by a directly resized member, then the first reference.
export function linkedRadii(before: Project, doc: Project) {
  const values = new Map<string, number>(),
    links = new Map<string, Set<string>>()
  for (const r of Object.values(doc.constraints)) {
    if (r.kind === 'dimension' && (r.measure === 'diameter' || r.measure === 'radius'))
      values.set(r.edge, r.measure === 'diameter' ? r.value / 2 : r.value)
    if (r.kind !== 'alignment' || r.mode !== 'equalRadius') continue
    for (const [a, b] of [
      [r.first, r.second],
      [r.second, r.first],
    ] as const) {
      const peers = links.get(a) ?? new Set<string>()
      peers.add(b)
      links.set(a, peers)
    }
  }
  const seen = new Set<string>()
  for (const root of links.keys()) {
    if (seen.has(root)) continue
    const group = new Set([root])
    let driven: number | undefined, changed: number | undefined
    for (const id of group) {
      seen.add(id)
      for (const other of links.get(id)!) group.add(other)
      const v = values.get(id),
        g = doc.segments[id]!.geometry,
        old = before.segments[id]?.geometry
      if (v !== undefined) {
        if (driven !== undefined && Math.abs(driven - v) > EPS)
          throw new ConstraintConflict('Equal radii require the same driving size.')
        driven = v
      }
      if (g.kind === 'arc' && old?.kind === 'arc' && Math.abs(g.radius - old.radius) > EPS)
        changed ??= g.radius
    }
    const first = doc.segments[root]!.geometry
    if (first.kind === 'arc')
      for (const id of group) values.set(id, driven ?? changed ?? first.radius)
  }
  return values
}
