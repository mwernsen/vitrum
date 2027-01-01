import { arcSweep, distance, EPS, vec2, type Vec2 } from '@vitrum/geometry'
import { pointKey, pointPosition, type SketchPoint, type MovablePoint } from './sketchPoints'
import type { Project, Segment } from './types'
import { ConstraintConflict } from './constraintConflict'
import type { Command } from './commands'

export type Dimension = {
  readonly kind: 'dimension'
  readonly value: number
  /** World position of the annotation, independent of the measured geometry. */
  readonly label?: Vec2
} & (
  | { readonly measure: 'distance'; readonly from: SketchPoint; readonly to: SketchPoint }
  | { readonly measure: 'radius' | 'diameter'; readonly edge: string }
  | { readonly measure: 'angle'; readonly first: string; readonly second: string }
)
export type Alignment = { readonly kind: 'alignment' } & (
  | {
      readonly mode: 'parallel' | 'perpendicular' | 'collinear' | 'equal'
      readonly first: string
      readonly second: string
    }
  | { readonly mode: 'onLine'; readonly ref: MovablePoint; readonly edge: string }
)
export type DrivingRule = Dimension | Alignment
export const nodeRef = (id: string): MovablePoint => ({ kind: 'node', id })
export function drivingKey(r: DrivingRule) {
  const pair = (a: string, b: string) => JSON.stringify([a, b].sort())
  if ('from' in r) return 'distance:' + pair(pointKey(r.from), pointKey(r.to))
  if ('first' in r)
    return (r.kind === 'dimension' ? 'angle' : r.mode) + ':' + pair(r.first, r.second)
  if ('ref' in r) return 'onLine:' + JSON.stringify([pointKey(r.ref), r.edge])
  return 'radius:' + r.edge
}

export function validDrivingRule(doc: Project, r: DrivingRule) {
  const line = (id: string) =>
    doc.segments[id]?.geometry.kind === 'line' && doc.segments[id]?.role !== 'construction'
  const point = (p: SketchPoint) =>
    p && ['center', 'node', 'midpoint'].includes(p.kind) && !!pointPosition(doc, p)
  if (r.kind === 'dimension') {
    if (
      !Number.isFinite(r.value) ||
      r.value <= EPS ||
      (r.label !== undefined && (!Number.isFinite(r.label?.x) || !Number.isFinite(r.label?.y)))
    )
      return false
    switch (r.measure) {
      case 'distance':
        return point(r.from) && point(r.to) && pointKey(r.from) !== pointKey(r.to)
      case 'diameter':
      case 'radius':
        return doc.segments[r.edge]?.geometry.kind === 'arc'
      case 'angle':
        return r.value < 180 && r.first !== r.second && line(r.first) && line(r.second)
      default:
        return false
    }
  }
  if (r.mode === 'onLine')
    return line(r.edge) && point(r.ref) && ['node', 'center'].includes(r.ref.kind)
  return (
    ['parallel', 'perpendicular', 'collinear', 'equal'].includes(r.mode) &&
    r.first !== r.second &&
    line(r.first) &&
    line(r.second)
  )
}

// Orient rays away from a shared corner, otherwise use the drawing direction.
export function rays(doc: Project, first: string, second: string) {
  const a = doc.segments[first]!.endpoints,
    b = doc.segments[second]!.endpoints
  const ray = (ids: readonly string[], other: readonly string[]) => {
    const [i, j] = other.includes(ids[1]!) ? [1, 0] : [0, 1]
    return [nodeRef(ids[i]!), nodeRef(ids[j]!)] as const
  }
  return [...ray(a, b), ...ray(b, a)] as const
}
export function lineAngle(a: Vec2, b: Vec2, c: Vec2, d: Vec2) {
  const u = Math.atan2(b.y - a.y, b.x - a.x),
    v = Math.atan2(d.y - c.y, d.x - c.x)
  return Math.atan2(Math.sin(v - u), Math.cos(v - u))
}

export function dimensionPoints(doc: Project, r: Dimension): Vec2[] {
  if ('from' in r) return [pointPosition(doc, r.from)!, pointPosition(doc, r.to)!]
  if ('first' in r) return rays(doc, r.first, r.second).map((p) => pointPosition(doc, p)!)
  const g = doc.segments[r.edge]!.geometry
  if (g.kind !== 'arc') return []
  const a = g.startAngle
  const offset = (k: number) =>
    vec2(g.center.x + k * g.radius * Math.cos(a), g.center.y + k * g.radius * Math.sin(a))
  return [r.measure === 'diameter' ? offset(-1) : g.center, offset(1)]
}
export function measuredValue(doc: Project, r: Dimension) {
  const [a, b, c, d] = dimensionPoints(doc, r)
  return r.measure === 'angle'
    ? (Math.abs(lineAngle(a!, b!, c!, d!)) * 180) / Math.PI
    : distance(a!, b!)
}

export function setDimension(rule: Dimension): Command {
  return {
    kind: 'setDimension',
    apply(doc) {
      if (!validDrivingRule(doc, rule))
        throw new ConstraintConflict('Enter a positive size or an angle between 0° and 180°.')
      return { ...doc, constraints: { ...doc.constraints, [drivingKey(rule)]: rule } }
    },
    invert: (before) => ({
      kind: 'restoreDimension',
      apply: () => before,
      invert: () => setDimension(rule),
    }),
  }
}

// Geometry providers advertise the measurements that are intrinsic to an
// edge. A length is a point pair, so it remains valid after a line split.
export function edgeDimensions(s: Segment): Dimension[] {
  if (s.role === 'construction') return []
  const g = s.geometry
  switch (g.kind) {
    case 'line':
      return [
        {
          kind: 'dimension',
          measure: 'distance',
          from: nodeRef(s.endpoints[0]),
          to: nodeRef(s.endpoints[1]),
          value: distance(g.a, g.b),
        },
      ]
    case 'arc': {
      const radius: Dimension = {
        kind: 'dimension',
        measure: 'radius',
        edge: s.id,
        value: g.radius,
      }
      return arcSweep(g) >= 2 * Math.PI - 1e-9
        ? [{ kind: 'dimension', measure: 'diameter', edge: s.id, value: g.radius * 2 }, radius]
        : [radius]
    }
    case 'cubic':
      return []
  }
}
