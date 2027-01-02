import { arcSweep, distance, EPS, vec2, type Vec2 } from '@vitrum/geometry'
import { acceptsPoint, pairModes, projection, symmetryAllowed } from './edgeRules'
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
  | { readonly measure: 'normal'; readonly ref: MovablePoint; readonly edge: string }
  | { readonly measure: 'angle'; readonly first: string; readonly second: string }
)
export type Alignment = { readonly kind: 'alignment' } & (
  | { readonly mode: 'equalSpans'; readonly sides: readonly (readonly string[])[] }
  | { readonly mode: 'regular'; readonly sides: readonly (readonly string[])[] }
  | { readonly mode: 'equalSides'; readonly sides: readonly (readonly string[])[] }
  | { readonly mode: 'circular'; readonly edge: string }
  | {
      readonly mode:
        | 'parallel'
        | 'perpendicular'
        | 'collinear'
        | 'equal'
        | 'concentric'
        | 'equalRadius'
        | 'tangent'
      readonly first: string
      readonly second: string
    }
  | {
      readonly mode: 'symmetric'
      readonly axis: string
      readonly left: MovablePoint
      readonly right: MovablePoint
    }
  | { readonly mode: 'onLine' | 'onCurve'; readonly ref: MovablePoint; readonly edge: string }
)
export type DrivingRule = Dimension | Alignment
export const nodeRef = (id: string): MovablePoint => ({ kind: 'node', id })
export function drivingKey(r: DrivingRule) {
  const pair = (a: string, b: string) => JSON.stringify([a, b].sort())
  if ('sides' in r) return r.mode + ':' + JSON.stringify(r.sides.map((side) => side[0]).sort())
  if (r.kind === 'alignment' && r.mode === 'circular') return 'circular:' + r.edge
  if ('from' in r) return 'distance:' + pair(pointKey(r.from), pointKey(r.to))
  if ('first' in r)
    return (r.kind === 'dimension' ? 'angle' : r.mode) + ':' + pair(r.first, r.second)
  if ('axis' in r)
    return 'symmetric:' + JSON.stringify([r.axis, pair(pointKey(r.left), pointKey(r.right))])
  if ('ref' in r)
    return (
      (r.kind === 'dimension' ? r.measure : r.mode) +
      ':' +
      JSON.stringify([pointKey(r.ref), r.edge])
    )
  return 'radius:' + r.edge
}

export function validDrivingRule(doc: Project, r: DrivingRule) {
  const line = (id: string) => doc.segments[id]?.geometry.kind === 'line'
  const point = (p: SketchPoint) =>
    p && ['center', 'node', 'midpoint'].includes(p.kind) && !!pointPosition(doc, p)
  const movable = (p: MovablePoint) => point(p) && ['center', 'node'].includes(p.kind)
  const pointEdge = (id: string, p: MovablePoint) =>
    !!doc.segments[id] && movable(p) && acceptsPoint(doc.segments[id]!, p)
  if (r.kind === 'dimension') {
    if (
      !Number.isFinite(r.value) ||
      r.value <= EPS ||
      (r.label !== undefined && (!Number.isFinite(r.label?.x) || !Number.isFinite(r.label?.y)))
    )
      return false
    switch (r.measure) {
      case 'normal':
        return pointEdge(r.edge, r.ref)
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
  if (r.mode === 'circular') return doc.segments[r.edge]?.geometry.kind === 'arc'
  if (r.mode === 'equalSpans') {
    return (
      Array.isArray(r.sides) &&
      r.sides.length === 2 &&
      r.sides.every(
        (side) =>
          Array.isArray(side) &&
          side.length > 0 &&
          side.every(
            (id, i) =>
              line(id) &&
              (!i || doc.segments[side[i - 1]!]!.endpoints[1] === doc.segments[id]!.endpoints[0]),
          ),
      ) &&
      new Set(r.sides.flat()).size === r.sides.flat().length
    )
  }
  if (r.mode === 'regular' || r.mode === 'equalSides') {
    if (
      !Array.isArray(r.sides) ||
      r.sides.length < 3 ||
      !r.sides.every((side) => Array.isArray(side) && side.length)
    )
      return false
    const ids = r.sides.flat()
    return (
      new Set(ids).size === ids.length &&
      ids.every(
        (id, i) =>
          line(id) &&
          doc.segments[id]!.endpoints[1] === doc.segments[ids[(i + 1) % ids.length]!]?.endpoints[0],
      )
    )
  }
  if (r.mode === 'symmetric')
    return (
      line(r.axis) &&
      movable(r.left) &&
      movable(r.right) &&
      symmetryAllowed(doc.segments[r.axis]!, r.left, r.right)
    )
  if ('ref' in r)
    return pointEdge(r.edge, r.ref) && r.mode === (line(r.edge) ? 'onLine' : 'onCurve')
  return (
    !!doc.segments[r.first] &&
    !!doc.segments[r.second] &&
    pairModes(doc.segments[r.first]!, doc.segments[r.second]!).includes(r.mode)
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
  if ('ref' in r) {
    const p = pointPosition(doc, r.ref)!
    return [p, projection(doc.segments[r.edge]!.geometry, p)]
  }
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
  if (s.role === 'construction' && s.geometry.kind === 'line') return []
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
