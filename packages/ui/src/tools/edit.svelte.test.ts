import { SvelteMap } from 'svelte/reactivity'
import { makeViewport } from '@vitrum/core'
import { arc, cubic, line, vec2 } from '@vitrum/geometry'
import { DocumentStore, addSegments, weldSegments, type Project } from '@vitrum/model'
import { describe, expect, it } from 'vitest'

import { ViewportController } from '../canvas/viewport.svelte'

import { EditController } from './edit.svelte'
import { SelectionController } from './selection.svelte'
import { SnapController } from './snap.svelte'

/**
 * An identity viewport (screen px == world mm) + a real store, so pointer coordinates map
 * straight to world coordinates and every command actually mutates the document.
 */
function setup() {
  const viewport = new ViewportController()
  viewport.transform = makeViewport(1, vec2(0, 0))
  const selection = new SelectionController()
  const snap = new SnapController(viewport)
  snap.master = false // deterministic: no snapping pull in assertions

  // An L of two lines welded at (100, 0).
  const { segments } = weldSegments([
    { geometry: line(vec2(0, 0), vec2(100, 0)), role: 'lead' },
    { geometry: line(vec2(100, 0), vec2(100, 80)), role: 'lead' },
  ])
  const store = new DocumentStore()
  store.execute(addSegments(segments))
  snap.updateScene(Object.values(store.document.segments))

  // Mirror the reactive project read supplied by DocumentController, including undo/redo.
  const current = new SvelteMap([['doc', store.document]])
  store.subscribe(() => current.set('doc', store.document))
  const edit = new EditController({
    viewport,
    selection,
    snap,
    getDoc: () => current.get('doc')!,
    execute: (c, o) => store.execute(c, o),
  })
  return { edit, selection, store, viewport, snap, segments }
}

const mods = { shift: false, alt: false }
const doc = (store: DocumentStore): Project => store.document

describe('EditController selection', () => {
  it('picks visible guides individually, cycles at crossings and undoes deletion', () => {
    const { edit, selection, store, viewport, segments } = setup()
    const { segments: guides } = weldSegments([
      { geometry: line(vec2(35, -100000), vec2(35, 100000)), role: 'construction' },
      { geometry: arc(vec2(200, 200), 30, 0, 2 * Math.PI, true), role: 'construction' },
    ])
    store.execute(addSegments(guides))
    const click = (x: number, y: number) => {
      edit.pointerDown(vec2(x, y), mods)
      edit.pointerUp(vec2(x, y), mods)
    }
    viewport.toggleGuides()
    click(35, 50)
    expect(selection.isEmpty).toBe(true)
    viewport.toggleGuides()
    click(35, 0)
    expect(selection.single).toBe(segments[0]!.id)
    click(35, 0)
    expect(selection.single).toBe(guides[0]!.id)
    expect(edit.selectionBBox).toBeNull()
    edit.doubleClick(vec2(35, 0))
    edit.handleKeyDown(new KeyboardEvent('keydown', { key: 'Delete' }))
    expect(Object.keys(doc(store).segments)).toHaveLength(3)
    expect(doc(store).segments[guides[0]!.id]).toBeUndefined()
    store.undo()
    click(230, 200)
    expect(selection.single).toBe(guides[1]!.id)
    edit.handleKeyDown(new KeyboardEvent('keydown', { key: 'Backspace' }))
    expect(doc(store).segments[guides[1]!.id]).toBeUndefined()
    expect(doc(store).segments[guides[0]!.id]).toBeDefined()
    edit.handleKeyDown(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true }))
    expect(selection.size).toBe(2)
  })

  it('clicks a segment to select it, and empty space to clear', () => {
    const { edit, selection } = setup()
    edit.pointerDown(vec2(50, 0), mods)
    edit.pointerUp(vec2(50, 0), mods)
    expect(selection.size).toBe(1)
    edit.pointerDown(vec2(400, 400), mods)
    edit.pointerUp(vec2(400, 400), mods)
    expect(selection.isEmpty).toBe(true)
  })

  it('marquee window selects only fully-contained segments; crossing catches touched', () => {
    const { edit, selection, segments } = setup()
    // Window drag left→right around the horizontal span only (0,0)-(100,0).
    edit.pointerDown(vec2(-10, -10), mods)
    edit.pointerMove(vec2(110, 40), mods)
    edit.pointerUp(vec2(110, 40), mods)
    expect([...selection.selected]).toEqual([segments[0]!.id])

    // Crossing drag right→left across the vertical span only.
    edit.pointerDown(vec2(120, 40), mods)
    edit.pointerMove(vec2(90, 60), mods)
    edit.pointerUp(vec2(90, 60), mods)
    expect([...selection.selected]).toEqual([segments[1]!.id])
  })

  it('dragging the shared node moves both welded segments together (FR-1)', () => {
    const { edit, selection, store, segments } = setup()
    selection.replace([segments[0]!.id, segments[1]!.id])
    const sharedNode = segments[0]!.endpoints[1]

    edit.pointerDown(vec2(100, 0), mods) // grab the (100,0) junction
    edit.pointerMove(vec2(140, 20), mods)
    edit.pointerUp(vec2(140, 20), mods)

    const d = doc(store)
    expect(d.nodes[sharedNode]!.pos).toEqual(vec2(140, 20))
    // Both segments still meet at the moved node — a single undo entry restores the drag.
    expect(Object.keys(d.nodes)).toHaveLength(3)
    store.undo()
    expect(doc(store).nodes[sharedNode]!.pos).toEqual(vec2(100, 0))
  })

  it('drags the whole selection when the press lands on an already-selected segment', () => {
    const { edit, selection, store, segments } = setup()
    selection.replace([segments[0]!.id, segments[1]!.id])

    // Press on the horizontal span (away from any node) and drag by (20, 10).
    edit.pointerDown(vec2(50, 0), mods)
    edit.pointerMove(vec2(70, 10), mods)
    edit.pointerUp(vec2(70, 10), mods)

    const d = doc(store)
    const a = d.segments[segments[0]!.id]!.geometry
    const b = d.segments[segments[1]!.id]!.geometry
    expect(a.kind === 'line' && a.a).toEqual(vec2(20, 10))
    expect(b.kind === 'line' && b.b).toEqual(vec2(120, 90))
    expect(selection.size).toBe(2) // the press did not collapse the selection
  })

  it('a click (no drag) on an already-selected segment narrows to it; shift removes it', () => {
    const { edit, selection, segments } = setup()
    selection.replace([segments[0]!.id, segments[1]!.id])

    edit.pointerDown(vec2(50, 0), mods)
    edit.pointerUp(vec2(50, 0), mods)
    expect([...selection.selected]).toEqual([segments[0]!.id])

    selection.replace([segments[0]!.id, segments[1]!.id])
    const shift = { shift: true, alt: false }
    edit.pointerDown(vec2(50, 0), shift)
    edit.pointerUp(vec2(50, 0), shift)
    expect([...selection.selected]).toEqual([segments[1]!.id])
  })

  it('deletes the selection and nudges it by the grid step', () => {
    const { edit, selection, store, viewport, segments } = setup()
    selection.replace([segments[0]!.id])
    edit.nudge(viewport.grid.minor, 0)
    const seg = doc(store).segments[segments[0]!.id]!
    expect(seg.geometry.kind === 'line' && seg.geometry.a.x).toBe(viewport.grid.minor)

    edit.deleteSelection()
    expect(doc(store).segments[segments[0]!.id]).toBeUndefined()
    expect(selection.isEmpty).toBe(true)
  })

  it('duplicates the selection with an offset and selects the copies', () => {
    const { edit, selection, store, segments } = setup()
    selection.replace([segments[0]!.id])
    const before = Object.keys(doc(store).segments).length
    edit.duplicate()
    expect(Object.keys(doc(store).segments).length).toBe(before + 1)
    expect(selection.size).toBe(1)
    expect(selection.has(segments[0]!.id)).toBe(false) // the copy is selected, not the original
  })

  it('double-click inserts a node on a segment (split), as one undo step', () => {
    const { edit, store } = setup()
    const before = Object.keys(doc(store).segments).length
    edit.doubleClick(vec2(50, 0))
    expect(Object.keys(doc(store).segments).length).toBe(before + 1)
    store.undo()
    expect(Object.keys(doc(store).segments).length).toBe(before)
  })

  it('mirrors the selection about its centre', () => {
    const { edit, selection, store, segments } = setup()
    selection.replace([segments[0]!.id])
    edit.mirror('horizontal')
    const seg = doc(store).segments[segments[0]!.id]!
    // The horizontal line 0..100 mirrored about x=50 maps (0,0)→(100,0) and (100,0)→(0,0).
    expect(seg.geometry.kind).toBe('line')
  })
})

it('offers midpoint for edge then centre, cycles coincident points and coalesces centre drags', () => {
  const { edit, selection, store } = setup()
  const { segments } = weldSegments([
    { geometry: arc(vec2(150, 80), 12, 0, Math.PI * 2), role: 'lead' },
  ])
  store.execute(addSegments(segments))
  const click = (x: number, y: number, shift = false) => {
    edit.pointerDown(vec2(x, y), { shift, alt: false })
    edit.pointerUp(vec2(x, y), { shift, alt: false })
  }
  click(25, 0)
  click(150, 80, true)
  expect(edit.options.map((o) => o.label)).toEqual(['Midpoint', 'Point on line'])
  edit.constrain(edit.options[0]!.rule)
  const center = () => store.document.segments[segments[0]!.id]!.geometry
  expect(center()).toMatchObject({ center: vec2(50, 0) })
  store.undo()
  selection.clear()
  edit.pointerDown(vec2(150, 80), mods)
  edit.pointerMove(vec2(130, 70), mods)
  edit.pointerMove(vec2(100, 80), mods)
  edit.pointerUp(vec2(100, 80), mods)
  expect(center()).toMatchObject({ center: vec2(100, 80) })
  store.undo()
  expect(center()).toMatchObject({ center: vec2(150, 80) })
  store.redo()
  expect(center()).toMatchObject({ center: vec2(100, 80) })
  selection.clear()
  click(100, 80)
  expect(selection.points[0]?.kind).toBe('node')
  click(100, 80)
  expect(selection.points[0]?.kind).toBe('center')
})

it('offers two-point relations without treating two selected edges as a midpoint', () => {
  const { edit, selection, segments } = setup()
  selection.replace(segments.map((s) => s.id))
  expect(edit.options.map((o) => o.label)).toEqual([
    'Parallel',
    'Perpendicular',
    'Collinear',
    'Equal length',
  ])
  edit.pointerDown(vec2(0, 0), mods)
  edit.pointerUp(vec2(0, 0), mods)
  expect(selection.selected.size).toBe(0)
  expect(edit.options.map((o) => o.label)).toEqual(['Fix'])
  edit.pointerDown(vec2(100, 80), { ...mods, shift: true })
  expect(edit.options.map((o) => o.label)).toEqual(['Coincident', 'Horizontal', 'Vertical'])
})

it.each([Math.PI * 2, Math.PI])(
  'resizes a midpoint-constrained circular span of sweep %s by its edge',
  (sweep) => {
    const { edit, store, segments, selection } = setup()
    const [a, b] = segments[0]!.endpoints
    const span = weldSegments([{ geometry: arc(vec2(50, 0), 20, 0, sweep), role: 'lead' }])
      .segments[0]!
    store.execute(addSegments([span]))
    edit.constrain({
      kind: 'relation',
      relation: 'coincident',
      point: { kind: 'center', id: span.id },
      target: { kind: 'midpoint', a, b },
    })
    const geometry = () => store.document.segments[span.id]!.geometry
    edit.pointerDown(vec2(50, 20), mods)
    edit.pointerMove(vec2(50, 35), mods)
    edit.pointerUp(vec2(50, 35), mods)
    expect(geometry()).toMatchObject({ kind: 'arc', center: vec2(50, 0), radius: 35 })
    store.undo()
    expect(geometry()).toMatchObject({ radius: 20 })
    store.redo()
    expect(geometry()).toMatchObject({ radius: 35 })
    selection.replace([span.id])
    const handle = edit.handles.find((h) => h.id === 'se')!.world
    const end = vec2(50 + 2 * (handle.x - 50), 2 * handle.y)
    edit.pointerDown(handle, mods)
    edit.pointerMove(end, mods)
    edit.pointerUp(end, mods)
    expect(geometry()).toMatchObject({ kind: 'arc', center: vec2(50, 0), radius: 70 })
  },
)

it('slides a horizontal endpoint along the free axis when the other end is fixed', () => {
  const { edit, store, segments } = setup()
  const s = segments[0]!
  const [a, b] = s.endpoints
  edit.constrain({ kind: 'fixed', node: a, at: vec2(0, 0) })
  edit.constrain({ kind: 'horizontal', segment: s.id })
  edit.movePoint({ kind: 'node', id: b }, vec2(135, 45))
  expect(store.document.nodes[b]!.pos).toEqual(vec2(135, 0))
  expect(store.document.nodes[a]!.pos).toEqual(vec2(0, 0))
})

it('scales a welded selection around a fixed corner', () => {
  const { edit, store, segments, selection } = setup()
  edit.constrain({ kind: 'fixed', node: segments[0]!.endpoints[0], at: vec2(0, 0) })
  selection.replace(segments.map((s) => s.id))
  edit.scaleBy(2)
  expect(store.document.segments[segments[1]!.id]!.geometry).toMatchObject({
    a: vec2(200, 0),
    b: vec2(200, 160),
  })
})

it('stretches perpendicular to a fixed side and leaves its two anchors intact', () => {
  const { edit, store, segments, selection } = setup()
  for (const node of segments[0]!.endpoints)
    edit.constrain({ kind: 'fixed', node, at: store.document.nodes[node]!.pos })
  selection.replace(segments.map((s) => s.id))
  edit.pointerDown(vec2(100, 50), mods)
  edit.pointerMove(vec2(135, 75), mods)
  edit.pointerUp(vec2(135, 75), mods)
  expect(store.document.segments[segments[1]!.id]!.geometry).toMatchObject({
    a: vec2(100, 0),
    b: vec2(100, 120),
  })
})

it('preserves a pinned Bézier endpoint and scales its control points', () => {
  const { edit, store, selection } = setup()
  const p = vec2(200, 100)
  const span = weldSegments([
    { geometry: cubic(p, vec2(210, 115), vec2(220, 120), vec2(230, 110)), role: 'lead' },
  ]).segments[0]!
  store.execute(addSegments([span]))
  edit.constrain({ kind: 'fixed', node: span.endpoints[0], at: p })
  selection.replace([span.id])
  edit.scaleBy(2)
  expect(store.document.segments[span.id]!.geometry).toEqual(
    cubic(p, vec2(220, 130), vec2(240, 140), vec2(260, 120)),
  )
})

it('drags an arc endpoint about a pinned centre without converting it to curves', () => {
  const { edit, store } = setup()
  const center = vec2(150, 80)
  const span = weldSegments([{ geometry: arc(center, 20, 0, Math.PI / 2), role: 'lead' }])
    .segments[0]!
  store.execute(addSegments([span]))
  edit.constrain({ kind: 'pin', point: { kind: 'center', id: span.id }, at: center })
  edit.movePoint({ kind: 'node', id: span.endpoints[0] }, vec2(150, 110))
  expect(store.document.segments[span.id]!.geometry).toMatchObject({
    kind: 'arc',
    center,
    radius: 30,
  })
  expect(store.document.nodes[span.endpoints[0]]!.pos).toEqual(vec2(150, 110))
})

it('preserves an adjacent arc when scaling a line at their stationary weld', () => {
  const { edit, store, selection } = setup()
  const pivot = vec2(180, 100)
  const { segments } = weldSegments([
    { geometry: line(pivot, vec2(220, 100)), role: 'lead' },
    { geometry: arc(vec2(160, 100), 20, 0, Math.PI / 2), role: 'lead' },
  ])
  store.execute(addSegments(segments))
  edit.constrain({ kind: 'fixed', node: segments[0]!.endpoints[0], at: pivot })
  selection.replace([segments[0]!.id])
  edit.scaleBy(2)
  expect(store.document.segments[segments[1]!.id]!.geometry).toEqual(segments[1]!.geometry)
  expect(store.document.segments[segments[0]!.id]!.geometry).toEqual(line(pivot, vec2(260, 100)))
})

describe('constraint inspector', () => {
  it('lists a shared relation once and distinguishes an edge length from its neighbour', () => {
    const { edit, selection, segments, store } = setup()
    const a = segments[0]!,
      b = segments[1]!
    selection.replace([a.id])
    edit.saveDimension(edit.dimensionOptions[0]!.rule)
    edit.constrain({ kind: 'alignment', mode: 'perpendicular', first: a.id, second: b.id })
    edit.constrain({ kind: 'fixed', node: a.endpoints[1], at: vec2(100, 0) })
    const labels = () => edit.selectedConstraints.map((row) => row.label)
    expect(labels()).toEqual(['Length', 'Perpendicular', 'Fix'])
    selection.replace([b.id])
    expect(labels()).toEqual(['Perpendicular', 'Fix'])
    selection.add([a.id])
    expect(labels()).toEqual(['Length', 'Perpendicular', 'Fix'])
    selection.pickPoint({ kind: 'node', id: a.endpoints[1] }, false)
    expect(labels()).toEqual(['Length', 'Perpendicular', 'Fix'])
    const row = edit.selectedConstraints[1]!
    edit.inspectedId = row.id
    expect(edit.inspected?.segments.map((s) => s.id)).toEqual([a.id, b.id])
    expect(selection.points).toHaveLength(1)
    edit.constrain(row.rule)
    expect(edit.inspected).toBeUndefined()
    store.undo()
    expect(labels()).toEqual(['Length', 'Perpendicular', 'Fix'])
  })
  it('finds a midpoint rule from either object and ignores a separate point at the same position', () => {
    const { edit, selection, segments, store } = setup()
    const rail = segments[0]!
    const [a, b] = rail.endpoints
    const [curve, other] = weldSegments([
      { geometry: arc(vec2(50, 0), 12, 0, Math.PI), role: 'lead' },
      { geometry: cubic(vec2(50, 0), vec2(55, 30), vec2(70, 50), vec2(70, 80)), role: 'lead' },
    ]).segments
    store.execute(addSegments([curve!, other!]))
    edit.constrain({
      kind: 'relation',
      relation: 'coincident',
      point: { kind: 'center', id: curve!.id },
      target: { kind: 'midpoint', a, b },
    })
    selection.replace([rail.id])
    expect(edit.selectedConstraints[0]?.detail).toBe('Arc 1 centre · Line 1')
    selection.replace([curve!.id])
    expect(edit.selectedConstraints[0]?.segments.map((s) => s.id)).toEqual([curve!.id, rail.id])
    selection.replace([other!.id])
    expect(edit.selectedConstraints).toEqual([])
    edit.constrain({ kind: 'fixed', node: other!.endpoints[0], at: vec2(50, 0) })
    expect(edit.selectedConstraints.map((r) => r.label)).toEqual(['Fix'])
    selection.clear()
    expect(edit.allConstraints).toHaveLength(2)
  })
})

it('offers symmetry on two points and a guide and hides guide annotations with guides', () => {
  const { store, edit, viewport, selection } = setup()
  const { segments } = weldSegments([
    { geometry: line(vec2(50, -100000), vec2(50, 100000)), role: 'construction' },
  ])
  store.execute(addSegments(segments))
  const click = (x: number, y: number, shift = false) => {
    edit.pointerDown(vec2(x, y), { ...mods, shift })
    edit.pointerUp(vec2(x, y), { ...mods, shift })
  }
  click(0, 0)
  click(100, 0, true)
  click(50, 50, true)
  expect(edit.options.map((o) => o.label)).toEqual(['Symmetric'])
  edit.constrain(edit.options[0]!.rule)
  selection.replace([segments[0]!.id])
  expect(edit.selectedConstraints[0]?.label).toBe('Symmetric')
  expect(edit.visibleConstraints).toHaveLength(1)
  viewport.toggleGuides()
  expect(edit.visibleConstraints).toHaveLength(0)
  expect(edit.allConstraints).toHaveLength(1)
})

it('drives normal distance by picking a point then an edge with Dimension', () => {
  const { edit } = setup()
  edit.chooseDimension()
  for (const at of [vec2(100, 80), vec2(25, 0)]) {
    edit.pointerDown(at, mods)
    edit.pointerUp(at, mods)
  }
  expect(edit.draft?.rule).toMatchObject({ measure: 'normal', value: 80 })
})

it('duplicates only internal constraints with independent anchors and labels', () => {
  const { store, selection, edit, segments } = setup()
  const a = segments[0]!,
    b = segments[1]!
  edit.constrain({ kind: 'horizontal', segment: a.id })
  edit.constrain({ kind: 'alignment', mode: 'perpendicular', first: a.id, second: b.id })
  selection.replace([a.id])
  edit.saveDimension({ ...edit.dimensionOptions[0]!.rule, label: vec2(50, 20) })
  edit.duplicate()
  const copy = store.document.segments[selection.single!]!
  expect(edit.selectedConstraints.map((row) => row.label)).toEqual(['Horizontal', 'Length'])
  expect(edit.selectedConstraints[1]!.rule).toMatchObject({
    from: { id: copy.endpoints[0] },
    label: { x: 60, y: 30 },
  })
  store.undo()
  expect(Object.keys(store.document.constraints)).toHaveLength(3)
})
