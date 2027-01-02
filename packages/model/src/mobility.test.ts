import { it, expect } from 'vitest'
import { line, arc, vec2 as p, scaling } from '@vitrum/geometry'
import {
  splitSegmentAtNode,
  DocumentStore,
  weldSegments,
  addSegments,
  analyseConstraints,
  moveNode,
  nodeRef,
  toggleConstraint,
  transformSegments,
  setDimension,
  ConstraintConflict,
} from './index'

function setup() {
  const s = new DocumentStore()
  const { segments } = weldSegments(
    [line(p(0, 0), p(50, 0)), arc(p(80, 40), 10, 0, 2 * Math.PI)].map((geometry) => ({
      geometry,
      role: 'lead',
    })),
  )
  s.execute(addSegments(segments))
  return {
    s,
    a: segments[0]!,
    c: segments[1]!,
    degrees: (id: string) => analyseConstraints(s.document).degrees(s.document, [id]),
  }
}
it('detects local redundancy and isolates blockers without changing history', () => {
  const { s, a, c, degrees } = setup()
  const [i, j] = a.endpoints
  expect(degrees(a.id)).toBe(4)
  s.execute(toggleConstraint({ kind: 'horizontal', segment: a.id }))
  expect(degrees(a.id)).toBe(3)
  s.execute(
    toggleConstraint({
      kind: 'relation',
      relation: 'horizontal',
      point: nodeRef(i),
      target: nodeRef(j),
    }),
  )
  expect(analyseConstraints(s.document).redundant.size).toBe(1)
  for (const node of a.endpoints)
    s.execute(toggleConstraint({ kind: 'fixed', node, at: s.document.nodes[node]!.pos }))
  expect(degrees(a.id)).toBe(0)
  expect(degrees(c.id)).toBe(3)
  const before = s.document
  expect(() => s.execute(moveNode(i, p(10, 0)))).toThrow(ConstraintConflict)
  try {
    s.execute(
      setDimension({
        kind: 'dimension',
        measure: 'distance',
        from: nodeRef(i),
        to: nodeRef(j),
        value: 70,
      }),
    )
    expect.fail()
  } catch (e) {
    expect((e as ConstraintConflict).blockers).toEqual(['fixed:' + i, 'fixed:' + j])
  }
  expect(s.document).toBe(before)
})
it('keeps radius free until dimensioned and retains it across a mirror', () => {
  const { s, c, degrees } = setup()
  s.execute(setDimension({ kind: 'dimension', measure: 'radius', edge: c.id, value: 10 }))
  s.execute(transformSegments([c.id], scaling(-1, 1)))
  expect(degrees(c.id)).toBe(2)
  s.execute(toggleConstraint({ kind: 'pin', point: { kind: 'center', id: c.id }, at: p(-80, 40) }))
  expect(degrees(c.id)).toBe(0)
})
it('reports independent coordinates across 200 disconnected rules without touching unrelated geometry', () => {
  const s = new DocumentStore()
  const { segments } = weldSegments(
    Array.from({ length: 200 }, (_, i) => ({
      geometry: line(p(0, i), p(20, i)),
      role: 'lead' as const,
    })),
  )
  s.execute(addSegments(segments))
  const doc = {
    ...s.document,
    constraints: Object.fromEntries(
      segments.map((e) => ['horizontal:' + e.id, { kind: 'horizontal' as const, segment: e.id }]),
    ),
  }
  const analysis = analyseConstraints(doc)
  expect(
    analysis.degrees(
      doc,
      segments.map((s) => s.id),
    ),
  ).toBe(600)
  const store = new DocumentStore(doc)
  store.execute(moveNode(segments[0]!.endpoints[1], p(30, -3)))
  expect(store.document.segments[segments[199]!.id]).toBe(segments[199])
})
it('preserves both radii and transfers contact to the correct child after a split', () => {
  const { s, a, c } = setup()
  s.execute(setDimension({ kind: 'dimension', measure: 'radius', edge: c.id, value: 10 }))
  s.execute(
    toggleConstraint({
      kind: 'alignment',
      mode: 'onCurve',
      edge: c.id,
      ref: nodeRef(a.endpoints[1]),
    }),
  )
  const before = s.document
  s.execute(splitSegmentAtNode(c.id, 0.5, 'tail', 'mid'))
  expect(Object.values(s.document.constraints)).toContainEqual(
    expect.objectContaining({ mode: 'onCurve', edge: 'tail' }),
  )
  s.execute(setDimension({ kind: 'dimension', measure: 'radius', edge: c.id, value: 15 }))
  expect(s.document.segments.tail!.geometry).toMatchObject({ radius: 15 })
  s.undo()
  s.undo()
  expect(s.document).toEqual(before)
})
it('preserves equal length across a split without shortening the other edge', () => {
  const s = new DocumentStore()
  const { segments } = weldSegments(
    [0, 40].map((y) => ({ geometry: line(p(0, y), p(100, y)), role: 'lead' as const })),
  )
  s.execute(addSegments(segments))
  const [a, b] = segments
  s.execute(toggleConstraint({ kind: 'alignment', mode: 'equal', first: a!.id, second: b!.id }))
  s.execute(splitSegmentAtNode(a!.id, 0.3, 'tail', 'mid'))
  expect(s.document.segments[b!.id]!.geometry).toEqual(b!.geometry)
  expect(analyseConstraints(s.document).degrees(s.document, [a!.id, b!.id, 'tail'])).toBe(8)
})
