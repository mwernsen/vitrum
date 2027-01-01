import { arc, line, vec2 as p, distance } from '@vitrum/geometry'
import { it, expect } from 'vitest'
import {
  DocumentStore,
  addSegments,
  weldSegments,
  setDimension,
  toggleConstraint,
  nodeRef,
  measuredValue,
  serialize,
  deserialize,
  moveNode,
  ConstraintConflict,
  removeSegments,
  type Dimension,
} from './index'
function setup() {
  const store = new DocumentStore()
  const segments = weldSegments(
    [line(p(0, 0), p(100, 0)), line(p(100, 0), p(100, 60)), arc(p(50, 0), 15, 0, Math.PI * 2)].map(
      (geometry) => ({ geometry, role: 'lead' as const }),
    ),
  ).segments
  store.execute(addSegments(segments))
  const [a, b, c] = [segments[0]!, segments[1]!, segments[2]!]
  const length: Dimension = {
    kind: 'dimension',
    measure: 'distance',
    from: nodeRef(a.endpoints[0]),
    to: nodeRef(a.endpoints[1]),
    value: 120,
  }
  return { store, a, b, c, length }
}
it('edits a length, preserves a midpoint centre and diameter, and round trips', () => {
  const { store, a, c, length } = setup()
  store.execute(
    toggleConstraint({
      kind: 'relation',
      relation: 'coincident',
      point: { kind: 'center', id: c.id },
      target: { kind: 'midpoint', a: a.endpoints[0], b: a.endpoints[1] },
    }),
  )
  store.execute(setDimension({ kind: 'dimension', measure: 'diameter', edge: c.id, value: 56 }))
  store.execute(setDimension(length))
  const doc = store.document
  expect(doc.segments[c.id]!.geometry).toMatchObject({ radius: 28 })
  const g = doc.segments[c.id]!.geometry
  expect(g.kind === 'arc' && g.center.x).toBeCloseTo(60)
  expect(measuredValue(doc, length)).toBeCloseTo(120)
  expect(deserialize(serialize(doc))).toEqual(doc)
  store.undo()
  expect(measuredValue(store.document, length)).toBeCloseTo(100)
  store.redo()
  expect(store.document).toEqual(doc)
  store.execute(removeSegments([c.id]))
  expect(Object.values(store.document.constraints)).toEqual([length])
})
it('permits rotation about a fixed length and rejects conflicting sizes atomically', () => {
  const { store, a, length } = setup()
  store.execute(toggleConstraint({ kind: 'fixed', node: a.endpoints[0], at: p(0, 0) }))
  store.execute(setDimension(length))
  store.execute(moveNode(a.endpoints[1], p(240, 240)))
  expect(measuredValue(store.document, length)).toBeCloseTo(120)
  const at = store.document.nodes[a.endpoints[1]]!.pos
  expect(at.x).toBeCloseTo(at.y)
  store.execute(toggleConstraint({ kind: 'fixed', node: a.endpoints[1], at }))
  const before = store.document
  expect(() => store.execute(setDimension({ ...length, value: 80 }))).toThrow(ConstraintConflict)
  expect(store.document).toBe(before)
})
it('changes an included angle and respects lengths', () => {
  const { store, a, b, length } = setup()
  store.execute(setDimension({ ...length, value: 100 }))
  store.execute(
    setDimension({
      ...length,
      from: nodeRef(b.endpoints[0]),
      to: nodeRef(b.endpoints[1]),
      value: 60,
    }),
  )
  const angle: Dimension = {
    kind: 'dimension',
    measure: 'angle',
    first: a.id,
    second: b.id,
    value: 45,
  }
  store.execute(setDimension(angle))
  expect(measuredValue(store.document, angle)).toBeCloseTo(45)
  expect(measuredValue(store.document, length)).toBeCloseTo(100)
  expect(deserialize(serialize(store.document))).toEqual(store.document)
})
it.each(['parallel', 'perpendicular', 'equal', 'collinear'] as const)(
  'solves %s on independent lines',
  (mode) => {
    const { store, a } = setup()
    const other = weldSegments([{ geometry: line(p(10, 30), p(50, 65)), role: 'lead' }])
      .segments[0]!
    store.execute(addSegments([other]))
    store.execute(toggleConstraint({ kind: 'alignment', mode, first: a.id, second: other.id }))
    const [u, v] = other.endpoints.map((id) => store.document.nodes[id]!.pos)
    if (mode === 'equal') expect(distance(u!, v!)).toBeCloseTo(100)
    else if (mode === 'perpendicular') expect(u!.x).toBeCloseTo(v!.x)
    else expect(u!.y).toBeCloseTo(v!.y)
    if (mode === 'collinear') expect(u!.y).toBeCloseTo(0)
  },
)

it('slides a point on a line without dragging the reference edge', () => {
  const { store, a, b } = setup()
  const ref = nodeRef(b.endpoints[1])
  store.execute(moveNode(ref.id, p(30, 60)))
  store.execute(toggleConstraint({ kind: 'alignment', mode: 'onLine', ref, edge: a.id }))
  store.execute(moveNode(ref.id, p(48, 24)))
  expect(store.document.nodes[ref.id]!.pos.x).toBeCloseTo(48)
  expect(store.document.nodes[ref.id]!.pos.y).toBeCloseTo(0)
  expect(store.document.segments[a.id]!.geometry).toEqual(a.geometry)
})

it('uses one size per curve and preserves the centre when switching between radius and diameter', () => {
  const { store, c } = setup()
  const edge = c.id
  store.execute(setDimension({ kind: 'dimension', measure: 'radius', value: 25.4, edge }))
  store.execute(
    setDimension({ kind: 'dimension', measure: 'diameter', value: 76.2, edge, label: p(120, 80) }),
  )
  expect(Object.keys(store.document.constraints)).toHaveLength(1)
  expect(store.document.segments[edge]!.geometry).toMatchObject({ radius: 38.1, center: p(50, 0) })
  expect(deserialize(serialize(store.document))).toEqual(store.document)
})

it('can drive a distance between an arc centre and a line midpoint', () => {
  const { store, a, c } = setup()
  const from = { kind: 'midpoint' as const, a: a.endpoints[0], b: a.endpoints[1] }
  const to = { kind: 'center' as const, id: c.id }
  const rule: Dimension = { kind: 'dimension', measure: 'distance', from, to, value: 45 }
  store.execute(moveNode(a.endpoints[1], p(140, 0)))
  store.execute(setDimension(rule))
  expect(measuredValue(store.document, rule)).toBeCloseTo(45)
  expect(store.document.nodes[a.endpoints[1]]!.pos).toEqual(p(140, 0))
  expect(store.document.segments[c.id]!.geometry).toMatchObject({ radius: 15 })
})

it('rejects invalid stored dimensions and loads version 18 without adding dimensions', () => {
  const { store, length } = setup()
  const old = JSON.stringify({ schemaVersion: 18, project: store.document })
  expect(deserialize(old)).toEqual(store.document)
  store.execute(setDimension(length))
  for (const value of [-1, 0, 500]) {
    const file = JSON.parse(serialize(store.document))
    file.project.constraints[Object.keys(file.project.constraints)[0]!].value = value
    expect(() => deserialize(JSON.stringify(file))).toThrow()
  }
})
