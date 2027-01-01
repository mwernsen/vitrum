import { arc, line, translation, vec2 } from '@vitrum/geometry'
import { expect, it } from 'vitest'
import {
  addSegments,
  transformSegments,
  moveNode,
  removeSegments,
  splitSegmentAtNode,
} from './commands'
import { ConstraintConflict, midpointCandidate, toggleConstraint } from './constraints'
import { weldSegments } from './factory'
import { deserialize, serialize } from './serialize'
import { DocumentStore } from './store'

function panel() {
  const store = new DocumentStore()
  const p = vec2
  const { segments } = weldSegments(
    [line(p(0, 0), p(260, 0)), line(p(260, 0), p(600, 0)), line(p(260, 0), p(260, 120))].map(
      (geometry) => ({ geometry, role: 'lead' }),
    ),
  )
  store.execute(addSegments(segments))
  const left = segments[0]!,
    right = segments[1]!,
    divider = segments[2]!
  const [a, m] = left.endpoints,
    b = right.endpoints[1],
    foot = divider.endpoints[1]
  const mid = midpointCandidate(store.document, m)!
  return { store, a, m, b, foot, mid, left, right, divider }
}

it('centres the split rail, keeps a divider vertical and coalesces a drag with exact undo and redo', () => {
  const { store, m, b, foot, mid, divider } = panel()
  store.execute(toggleConstraint({ kind: 'vertical', segment: divider.id }))
  store.execute(toggleConstraint(mid))
  const before = store.document
  expect(before.nodes[m]!.pos.x).toBe(300)
  for (const x of [690, 740, 800]) store.execute(moveNode(b, vec2(x, 0)), { coalesceKey: 'drag' })
  const after = store.document
  expect(after.nodes[m]!.pos).toEqual(vec2(400, 0))
  expect(after.nodes[foot]!.pos).toEqual(vec2(400, 120))
  expect(after.segments[divider.id]!.geometry).toEqual(line(vec2(400, 0), vec2(400, 120)))
  store.undo()
  expect(store.document).toEqual(before)
  store.redo()
  expect(store.document).toEqual(after)
  const loaded = new DocumentStore(deserialize(serialize(after)))
  loaded.execute(moveNode(b, vec2(700, 20)))
  expect(loaded.document.nodes[m]!.pos).toEqual(vec2(350, 10))
})
it('refuses direct midpoint movement and incompatible locks without consuming undo', () => {
  const { store, m, b, mid } = panel()
  const before = store.document
  store.execute(toggleConstraint(mid))
  const centered = store.document
  expect(() => store.execute(moveNode(m, vec2(350, 0)))).toThrow(ConstraintConflict)
  expect(store.document).toBe(centered)
  store.undo()
  expect(store.document).toEqual(before)
  store.redo()
  store.execute(toggleConstraint({ kind: 'fixed', node: m, at: store.document.nodes[m]!.pos }))
  expect(() => store.execute(moveNode(b, vec2(800, 0)))).toThrow(ConstraintConflict)
})
it('keeps a horizontal through-rail aligned after another split, then removes invalid references on delete', () => {
  const { store, a, m, b, mid, left, right } = panel()
  store.execute(toggleConstraint(mid))
  store.execute(toggleConstraint({ kind: 'horizontal', segment: left.id }))
  store.execute(moveNode(b, vec2(800, 20)))
  expect(store.document.nodes[a]!.pos.y).toBe(20)
  expect(store.document.nodes[m]!.pos).toEqual(vec2(400, 20))
  store.execute(splitSegmentAtNode(left.id, 0.5, 'tail', 'extra'))
  expect(store.document.constraints['horizontal:tail']).toBeTruthy()
  const before = store.document
  store.execute(removeSegments([right.id]))
  expect(store.document.constraints['midpoint:' + m]).toBeUndefined()
  store.undo()
  expect(store.document).toEqual(before)
})
it('locks a fixed endpoint, rejects a collapsed rail and releases on toggle', () => {
  const { store, a, left } = panel()
  const pin = toggleConstraint({ kind: 'fixed', node: a, at: vec2(0, 0) })
  store.execute(pin)
  expect(() => store.execute(moveNode(a, vec2(42, 0)))).toThrow(ConstraintConflict)
  expect(() => store.execute(toggleConstraint({ kind: 'vertical', segment: left.id }))).toThrow(
    ConstraintConflict,
  )
  store.execute(pin)
  store.execute(moveNode(a, vec2(42, 0)))
  expect(store.document.nodes[a]!.pos.x).toBe(42)
})
it('loads legacy drawings with no rules and rejects invalid stored references', () => {
  const { store } = panel()
  const { constraints, ...legacy } = store.document
  expect(deserialize(JSON.stringify({ schemaVersion: 17, project: legacy })).constraints).toEqual(
    constraints,
  )
  expect(() =>
    deserialize(
      serialize({
        ...store.document,
        constraints: { bad: { kind: 'horizontal', segment: 'unknown' } },
      }),
    ),
  ).toThrow(/Invalid constraint/)
})

it('rejects a transform of a fixed point atomically and leaves history and dirty state alone', () => {
  const { store, left, a } = panel()
  store.execute(toggleConstraint({ kind: 'fixed', node: a, at: vec2(0, 0) }))
  store.markSaved()
  const before = store.document
  expect(() => store.execute(transformSegments([left.id], translation(5, 16)))).toThrow(/fixed/)
  expect(store.document).toBe(before)
  expect(store.isDirty).toBe(false)
  store.undo()
  expect(store.document.constraints).toEqual({})
})

it('removing a horizontal rule keeps the existing geometry and releases the next move', () => {
  const { store, a, m, left } = panel()
  const axis = toggleConstraint({ kind: 'horizontal', segment: left.id })
  store.execute(moveNode(m, vec2(260, 30)))
  store.execute(axis)
  expect(store.document.nodes[m]!.pos.y).toBe(0)
  store.execute(moveNode(a, vec2(0, 80)))
  expect(store.document.nodes[m]!.pos.y).toBe(80)
  store.execute(axis)
  store.execute(moveNode(a, vec2(0, 50)))
  expect(store.document.nodes[m]!.pos.y).toBe(80)
})

it('keeps a circle centre on a line midpoint after resize, reload and undo', () => {
  const store = new DocumentStore()
  const { segments } = weldSegments([
    { role: 'lead', geometry: line(vec2(0, 0), vec2(100, 0)) },
    { role: 'lead', geometry: arc(vec2(10, 70), 12, 0, Math.PI * 2) },
  ])
  const [rail, circle] = [segments[0]!, segments[1]!]
  const [a, b] = rail.endpoints
  store.execute(addSegments(segments))
  store.execute(
    toggleConstraint({
      kind: 'relation',
      relation: 'coincident',
      point: { kind: 'center', id: circle.id },
      target: { kind: 'midpoint', a, b },
    }),
  )
  const saved = deserialize(serialize(store.document))
  expect(saved.segments[circle.id]!.geometry).toMatchObject({
    kind: 'arc',
    center: vec2(50, 0),
    radius: 12,
  })
  store.load(saved)
  store.execute(moveNode(b, vec2(120, 50)))
  expect(store.document.segments[circle.id]!.geometry).toMatchObject({
    kind: 'arc',
    center: vec2(60, 25),
    radius: 12,
  })
  expect(store.document.nodes[circle.endpoints[0]]!.pos).toEqual(vec2(72, 25))
  store.undo()
  expect(store.document).toEqual(saved)
})

it.each(['line', 'arc'] as const)(
  'follows a %s endpoint with a circle centre in both directions',
  (kind) => {
    const store = new DocumentStore()
    const { segments } = weldSegments([
      {
        role: 'lead',
        geometry:
          kind === 'line' ? line(vec2(20, 0), vec2(60, 0)) : arc(vec2(0, 0), 20, 0, Math.PI / 2),
      },
      { role: 'lead', geometry: arc(vec2(10, 70), 12, 0, Math.PI * 2) },
    ])
    const [source, circle] = [segments[0]!, segments[1]!]
    store.execute(addSegments(segments))
    store.execute(
      toggleConstraint({
        kind: 'relation',
        relation: 'coincident',
        point: { kind: 'center', id: circle.id },
        target: { kind: 'node', id: source.endpoints[0] },
      }),
    )
    expect(store.document.segments[circle.id]!.geometry).toMatchObject({
      kind: 'arc',
      center: vec2(20, 0),
    })
    store.execute(transformSegments([source.id], translation(5, 15)))
    expect(store.document.segments[circle.id]!.geometry).toMatchObject({
      kind: 'arc',
      center: vec2(25, 15),
    })
    store.execute(transformSegments([circle.id], translation(5, -5)))
    expect(store.document.segments[source.id]!.geometry.kind).toBe(kind)
    expect(store.document.nodes[source.endpoints[0]]!.pos).toEqual(vec2(30, 10))
    expect(deserialize(serialize(store.document))).toEqual(store.document)
  },
)
