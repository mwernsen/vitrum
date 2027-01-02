import {
  scaling,
  arc,
  cubic,
  line,
  vec2 as p,
  closestPoint,
  distance,
  type Arc,
} from '@vitrum/geometry'
import { expect, it } from 'vitest'
import {
  transformSegments,
  DocumentStore,
  addSegments,
  weldSegments,
  toggleConstraint,
  setDimension,
  serialize,
  deserialize,
  nodeRef,
  moveNode,
  removeSegments,
  ConstraintConflict,
  measuredValue,
  type Segment,
  type Dimension,
  sketchPoints,
} from './index'
const circle = (x: number, y: number, r: number) => arc(p(x, y), r, 0, Math.PI * 2)
function setup(
  a: Segment['geometry'],
  b: Segment['geometry'],
  guide = false,
  extra?: Segment['geometry'],
) {
  const store = new DocumentStore()
  const segments = weldSegments(
    [a, b, ...(extra ? [extra] : [])].map((geometry, i) => ({
      geometry,
      role: guide && i === 0 ? ('construction' as const) : ('lead' as const),
    })),
  ).segments
  store.execute(addSegments(segments))
  const [first, second, third] = segments
  const geometry = (s: Segment) => store.document.segments[s.id]!.geometry
  const round = (s: Segment) => geometry(s) as Arc
  const check = () => expect(deserialize(serialize(store.document))).toEqual(store.document)
  return { store, a: first!, b: second!, c: third!, geometry, round, check }
}
it('propagates driven sizes across an equal radius chain and rejects competing sizes', () => {
  const { store, a, b, c, round, check } = setup(
    circle(0, 0, 12),
    circle(50, 0, 5),
    false,
    circle(80, 0, 6),
  )
  for (const [first, second] of [
    [a, b],
    [b, c],
  ] as const)
    store.execute(
      toggleConstraint({
        kind: 'alignment',
        mode: 'equalRadius',
        first: first.id,
        second: second.id,
      }),
    )
  expect(round(c).radius).toBe(12)
  store.execute(setDimension({ kind: 'dimension', measure: 'diameter', edge: c.id, value: 16 }))
  expect(round(a).radius).toBe(8)
  expect(() =>
    store.execute(setDimension({ kind: 'dimension', measure: 'radius', edge: b.id, value: 14 })),
  ).toThrow(ConstraintConflict)
  store.undo()
  expect(round(b).radius).toBe(12)
  store.redo()
  check()
})
it('uses a guide circle centre while leaving both radii free', () => {
  const { store, a, b, round, check } = setup(circle(0, 0, 12), arc(p(50, 0), 5, 0, Math.PI), true)
  expect(sketchPoints(a)).toEqual([{ kind: 'center', id: a.id }])
  store.execute(
    toggleConstraint({ kind: 'alignment', mode: 'concentric', first: a.id, second: b.id }),
  )
  expect(distance(round(a).center, round(b).center)).toBeCloseTo(0)
  expect(round(b).radius).toBe(5)
  check()
})
it.each([5, 45])('keeps tangency when a radius changes, initial separation %i', (x) => {
  const { store, a, b, round, check } = setup(circle(0, 0, 20), circle(x, 0, 8))
  store.execute(toggleConstraint({ kind: 'alignment', mode: 'tangent', first: a.id, second: b.id }))
  store.execute(setDimension({ kind: 'dimension', measure: 'radius', edge: b.id, value: 10 }))
  expect(distance(round(a).center, round(b).center)).toBeCloseTo(x === 5 ? 10 : 30)
  check()
})
it.each([0, 5])('makes a line tangent to an arc with gap %i', (gap) => {
  const { store, a, b, geometry, round, check } = setup(
    line(p(20, -25), p(10 + gap, 0)),
    arc(p(0, 0), 10, 0, Math.PI),
  )
  store.execute(toggleConstraint({ kind: 'alignment', mode: 'tangent', first: a.id, second: b.id }))
  const g = geometry(a)
  if (g.kind !== 'line') throw Error()
  const center = round(b).center
  expect(
    Math.abs((g.b.x - g.a.x) * (center.y - g.a.y) - (g.b.y - g.a.y) * (center.x - g.a.x)) /
      distance(g.a, g.b),
  ).toBeCloseTo(10)
  check()
})
it('mirrors a centre and endpoint across a guide, then drops the relation on deletion', () => {
  const { store, a, b, c, check } = setup(
    line(p(-100000, 0), p(100000, 0)),
    circle(3, 7, 5),
    true,
    line(p(5, 6), p(10, 12)),
  )
  expect(sketchPoints(a)).toEqual([])
  store.execute(
    toggleConstraint({
      kind: 'alignment',
      mode: 'symmetric',
      axis: a.id,
      left: { kind: 'center', id: b.id },
      right: nodeRef(c.endpoints[0]),
    }),
  )
  expect(store.document.nodes[c.endpoints[0]]!.pos.y).toBeCloseTo(-7)
  check()
  store.execute(removeSegments([a.id]))
  expect(store.document.constraints).toEqual({})
})
it.each([
  circle(0, 0, 20),
  arc(p(0, 0), 20, 0, Math.PI / 2),
  cubic(p(0, 0), p(5, 10), p(15, 10), p(20, 0)),
])('slides on $kind', (curve) => {
  const { store, a, b, geometry, check } = setup(curve, line(p(3, 5), p(70, 80)))
  store.execute(
    toggleConstraint({
      kind: 'alignment',
      mode: 'onCurve',
      ref: nodeRef(b.endpoints[0]),
      edge: a.id,
    }),
  )
  store.execute(moveNode(b.endpoints[0], p(-7, 12)))
  expect(closestPoint(curve, store.document.nodes[b.endpoints[0]]!.pos).distance).toBeCloseTo(0)
  expect(geometry(a)).toEqual(curve)
  check()
})
it.each([circle(0, 0, 10), line(p(-100000, 0), p(100000, 0))])(
  'drives normal distance from a centre to a $kind guide',
  (curve) => {
    const { store, a, b, check } = setup(curve, circle(20, 20, 5), true)
    const rule: Dimension = {
      kind: 'dimension',
      measure: 'normal',
      edge: a.id,
      ref: { kind: 'center', id: b.id },
      value: 7,
    }
    store.execute(setDimension(rule))
    expect(measuredValue(store.document, rule)).toBeCloseTo(7)
    check()
  },
)
it('makes two welded arcs tangent at their shared node', () => {
  const { store, a, b, round, check } = setup(
    arc(p(0, 0), 10, 0, Math.PI),
    arc(p(10, 10), 10, -Math.PI / 2, 0),
  )
  expect(a.endpoints[0]).toBe(b.endpoints[0])
  store.execute(toggleConstraint({ kind: 'alignment', mode: 'tangent', first: a.id, second: b.id }))
  expect(distance(round(a).center, round(b).center)).toBeCloseTo(20)
  check()
})
it('can separate circles that start with the same centre', () => {
  const { store, a, b, round, check } = setup(circle(0, 0, 10), circle(0, 0, 5))
  store.execute(toggleConstraint({ kind: 'alignment', mode: 'tangent', first: a.id, second: b.id }))
  expect(distance(round(a).center, round(b).center)).toBeCloseTo(5)
  check()
})
it('follows a direct resize of either equal-radius member', () => {
  const { store, a, b, round, check } = setup(circle(0, 0, 10), circle(50, 0, 7))
  store.execute(
    toggleConstraint({ kind: 'alignment', mode: 'equalRadius', first: a.id, second: b.id }),
  )
  store.execute(transformSegments([b.id], scaling(2)))
  expect(round(a).radius).toBeCloseTo(20)
  expect(round(b).radius).toBeCloseTo(20)
  check()
})
it('uses the available side of a partial arc against a guide', () => {
  const { store, a, b, round, check } = setup(
    line(p(-100000, 0), p(100000, 0)),
    arc(p(0, 30), 10, 0, Math.PI),
    true,
  )
  store.execute(toggleConstraint({ kind: 'alignment', mode: 'tangent', first: a.id, second: b.id }))
  expect(round(b).center.y).toBeCloseTo(-10)
  check()
})

it.each([1, 2])('uses a free radius to meet a third fixed side %i', (side) => {
  const corners = [p(80, 30), p(270, 30), p(270, 260), p(80, 260)]
  const r = 88.62582807628955
  const geometries = [
    ...corners.map((a, i) => line(a, corners[(i + 1) % 4]!)),
    circle(80 + r, 30 + r, r),
  ]
  const { segments } = weldSegments(
    geometries.map((geometry) => ({ role: 'lead' as const, geometry })),
  )
  const store = new DocumentStore()
  store.execute(addSegments(segments))
  for (const i of [1, 2, 3])
    store.execute(
      toggleConstraint({ kind: i === 2 ? 'horizontal' : 'vertical', segment: segments[i]!.id }),
    )
  for (const i of [0, 1, 3])
    store.execute(
      toggleConstraint({ kind: 'fixed', node: segments[i]!.endpoints[0], at: corners[i]! }),
    )
  const id = segments[4]!.id
  store.execute(toggleConstraint({ kind: 'alignment', mode: 'circular', edge: id }))
  const touch = (i: number) =>
    toggleConstraint({ kind: 'alignment', mode: 'tangent', first: id, second: segments[i]!.id })
  store.execute(touch(0))
  store.execute(touch(3))
  const before = store.document
  store.execute(touch(side))
  const g = store.document.segments[id]!.geometry as Arc
  const wanted = side === 1 ? 95 : 115
  expect(g.radius).toBeCloseTo(wanted)
  expect(g.center.x).toBeCloseTo(80 + wanted)
  expect(g.center.y).toBeCloseTo(30 + wanted)
  expect(deserialize(serialize(store.document))).toEqual(store.document)
  store.undo()
  expect(store.document).toEqual(before)
  store.execute(setDimension({ kind: 'dimension', measure: 'radius', edge: id, value: r }))
  expect(() => store.execute(touch(side))).toThrow(ConstraintConflict)
})
it('uses free Bézier handles when fixed endpoints cannot translate', () => {
  const { store, a, b, geometry, check } = setup(
    cubic(p(0, 0), p(10, 10), p(20, 10), p(30, 0)),
    line(p(15, 15), p(15, 30)),
  )
  for (const node of [...a.endpoints, b.endpoints[0]])
    store.execute(toggleConstraint({ kind: 'fixed', node, at: store.document.nodes[node]!.pos }))
  store.execute(
    toggleConstraint({
      kind: 'alignment',
      mode: 'onCurve',
      edge: a.id,
      ref: nodeRef(b.endpoints[0]),
    }),
  )
  expect(closestPoint(geometry(a), p(15, 15)).distance).toBeCloseTo(0)
  check()
})
