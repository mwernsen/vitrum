import { detectPieces, pieceKey, resolveGeneration } from '@vitrum/core'
import {
  createEmptyProject,
  DocumentStore,
  outputSegments,
  STARTER_GLASSES,
  type Project,
} from '@vitrum/model'
import { expect, it } from 'vitest'
import { inspectProject, optimizeDesign } from '@vitrum/drc'
import { designSchema, planNetwork, editSchema, planEdit } from './index'

const revision = '935f8783-7ac1-4bf8-92aa-499cdc126031'
const blank = createEmptyProject()
const run = (doc: Project, fields: object) => {
  const edit = editSchema.parse({ ...fields, revision })
  if (edit.type === 'undo' || edit.type === 'redo' || edit.type === 'number_pieces')
    throw Error('Requires editor')
  const { command } = planEdit(
    doc,
    edit,
    () => detectPieces(outputSegments(doc)),
    (d, stored) =>
      resolveGeneration(d.pieces, d.lineage, stored, new Map(), d.symLineage).effective,
  )
  const after = command.apply(doc)
  expect(command.invert(doc).apply(after)).toEqual(doc)
  return after
}
const square = run(blank, {
  type: 'draw_lines',
  lines: [
    [0, 0, 100, 0],
    [100, 0, 100, 100],
    [100, 100, 0, 100],
    [0, 100, 0, 0],
  ],
})
const keys = (project: Project) => detectPieces(outputSegments(project)).pieces.map(pieceKey)
it('sets up an empty panel without replacing existing work', () => {
  const setup = {
    type: 'create_panel',
    name: 'Star',
    widthMm: 450,
    heightMm: 700,
    technique: 'foil',
  }
  expect(run(blank, setup).settings.panelSize).toEqual({ width: 450, height: 700 })
  expect(() => run(square, setup)).toThrow(/empty/)
})
it('uses native curves, vertex moves and symmetry commands', () => {
  const curve = run(blank, {
    type: 'draw_curve',
    start: [0, 0],
    control1: [40, 30],
    control2: [60, 30],
    end: [100, 0],
  })
  expect(outputSegments(curve)[0]?.geometry.kind).toBe('cubic')
  const id = Object.keys(curve.nodes)[0]!
  const moved = run(curve, { type: 'move_vertex', nodeId: id, position: [2, 4] })
  expect(moved.nodes[id]?.pos).toEqual({ x: 2, y: 4 })
  expect(
    run(moved, { type: 'apply_symmetry', mode: 'radial', count: 5, center: [0, 0] }).symmetry.count,
  ).toBe(5)
})
it('splits exactly one piece and applies a reversible multi-glass palette', () => {
  const pieceId = keys(square)[0]
  expect(() => run(square, { type: 'split_piece', pieceId, line: [0, 10, 40, 40] })).toThrow(
    /divides/,
  )
  const split = run(square, { type: 'split_piece', pieceId, line: [0, 50, 100, 50] })
  const ids = keys(split)
  expect(ids).toHaveLength(2)
  const groups = ids.map((key, i) => ({ pieceIds: [key], glassId: STARTER_GLASSES[i]!.id }))
  const painted = run(split, { type: 'apply_palette', groups })
  expect(Object.keys(painted.assignments)).toHaveLength(2)
  expect(() =>
    run(split, {
      type: 'apply_palette',
      groups: [groups[0], { ...groups[1], pieceIds: [ids[0]] }],
    }),
  ).toThrow(/Conflicting/)
})
it('rejects invalid coordinates and unbounded replication before planning', () => {
  expect(() => run(blank, { type: 'draw_lines', lines: [[0, 0, NaN, 3]] })).toThrow()
  expect(() =>
    run(blank, { type: 'apply_symmetry', mode: 'radial', center: [0, 0], count: 10000 }),
  ).toThrow()
})

it('repaints a symmetry group even when the file has an older direct replica assignment', () => {
  const split = run(square, {
    type: 'split_piece',
    pieceId: keys(square)[0],
    line: [0, 50, 100, 50],
  })
  const [source, replica] = keys(split) as [string, string]
  const original = { ...split, assignments: { [replica]: STARTER_GLASSES[0]!.id } }
  const glassId = STARTER_GLASSES[1]!.id
  const edit = editSchema.parse({ type: 'assign_glass', revision, pieceIds: [replica], glassId })
  if (edit.type !== 'assign_glass') throw Error('Missing glass edit')
  const plan = planEdit(original, edit, () => ({
    ...detectPieces(outputSegments(split)),
    symLineage: { [replica]: source },
  }))
  const result = plan.command.apply(original)
  expect(result.assignments).toEqual({ [source]: glassId })
  expect(plan.command.invert(original).apply(result)).toEqual(original)
})

it('clears selected glass in one reversible command without affecting other pieces', () => {
  const split = run(square, {
    type: 'split_piece',
    pieceId: keys(square)[0],
    line: [0, 50, 100, 50],
  })

  const [a, b] = keys(split) as [string, string]
  const original = { ...split, assignments: { [a]: 'glass-a', [b]: 'glass-b' } }
  expect(run(original, { type: 'unassign_glass', pieceIds: [a] }).assignments).toEqual({
    [b]: 'glass-b',
  })
  expect(run(original, { type: 'unassign_glass', pieceIds: [a, b] }).assignments).toEqual({})
  expect(
    run(
      { ...split, assignments: { [a]: 'glass-a' } },
      {
        type: 'unassign_glass',
        pieceIds: [a, b],
      },
    ).assignments,
  ).toEqual({})
  for (const pieceIds of [[], [a, 'unknown'], [''], Array(101).fill(a)])
    expect(() => run(original, { type: 'unassign_glass', pieceIds })).toThrow()
  expect(() =>
    editSchema.parse({ type: 'unassign_glass', revision: 'stale', pieceIds: [a] }),
  ).toThrow()
})

it('rejects clearing an unassigned piece without destroying redo', () => {
  const store = new DocumentStore(square)
  const id = keys(square)[0]!
  const paint = editSchema.parse({
    type: 'assign_glass',
    revision,
    pieceIds: [id],
    glassId: STARTER_GLASSES[0]!.id,
  })
  if (paint.type !== 'assign_glass') throw Error('Missing paint edit')
  store.execute(
    planEdit(store.document, paint, () => detectPieces(outputSegments(store.document))).command,
  )
  store.undo()
  const before = store.document
  const clear = editSchema.parse({ type: 'unassign_glass', revision, pieceIds: [id] })
  if (clear.type !== 'unassign_glass') throw Error('Missing unassign edit')
  expect(() => {
    const plan = planEdit(
      store.document,
      clear,
      () => detectPieces(outputSegments(store.document)),
      (d, stored) =>
        resolveGeneration(d.pieces, d.lineage, stored, new Map(), d.symLineage).effective,
    )
    store.execute(plan.command)
  }).toThrow(/already unassigned/i)
  expect(store.document).toBe(before)
  expect(store.canRedo).toBe(true)
  store.redo()
  expect(store.document.assignments[id]).toBe(STARTER_GLASSES[0]!.id)
})

it('routes source and replica selections to the orbit and removes stale replica entries', () => {
  const split = run(square, {
    type: 'split_piece',
    pieceId: keys(square)[0],
    line: [0, 50, 100, 50],
  })
  const [source, replica] = keys(split) as [string, string]
  const original = { ...split, assignments: { [source]: 'a', [replica]: 'b' } }
  const detection = { ...detectPieces(outputSegments(split)), symLineage: { [replica]: source } }
  for (const id of [source, replica]) {
    const edit = editSchema.parse({ type: 'unassign_glass', revision, pieceIds: [id] })
    if (edit.type !== 'unassign_glass') throw Error('Missing unassign edit')
    const plan = planEdit(
      original,
      edit,
      () => detection,
      (d, stored) =>
        resolveGeneration(d.pieces, d.lineage, stored, new Map(), d.symLineage).effective,
    )
    const after = plan.command.apply(original)
    expect(after.assignments).toEqual({})
    expect(plan.affected).toEqual(new Set([source, replica]))
    expect(plan.command.invert(original).apply(after)).toEqual(original)
  }
  const staleOnly = { ...split, assignments: { [replica]: 'b' } }
  const edit = editSchema.parse({ type: 'unassign_glass', revision, pieceIds: [source] })
  if (edit.type !== 'unassign_glass') throw Error('Missing unassign edit')
  const plan = planEdit(
    staleOnly,
    edit,
    () => detection,
    (d, stored) =>
      resolveGeneration(d.pieces, d.lineage, stored, new Map(), d.symLineage).effective,
  )
  expect(plan.command.apply(staleOnly).assignments).toEqual({})
})

it('rejects inherited glass even when a direct assignment hides it', () => {
  const before = detectPieces(outputSegments(square))
  const parent = pieceKey(before.pieces[0]!)
  const split = run(square, { type: 'split_piece', pieceId: parent, line: [0, 50, 100, 50] })
  const detection = detectPieces(outputSegments(split), { previous: before.pieces })
  const child = pieceKey(detection.pieces[0]!)
  const original = { ...split, assignments: { [parent]: 'ancestor', [child]: 'direct' } }
  const origins = resolveGeneration(
    before.pieces,
    before.lineage,
    original.assignments,
    new Map(),
  ).origins
  const edit = editSchema.parse({ type: 'unassign_glass', revision, pieceIds: [child] })
  if (edit.type !== 'unassign_glass') throw Error('Missing unassign edit')
  expect(() =>
    planEdit(
      original,
      edit,
      () => detection,
      (d, stored) =>
        resolveGeneration(d.pieces, d.lineage, stored, origins, d.symLineage).effective,
    ),
  ).toThrow(/inherited/)
  expect(original.assignments).toEqual({ [parent]: 'ancestor', [child]: 'direct' })
  expect(() => planEdit(original, edit, () => detection)).toThrow(/inheritance is unavailable/)
})

it('adds curves and paints by interior points in one undo step', () => {
  const design = designSchema.parse({
    type: 'apply_design',
    revision,
    lines: [
      [0, 0, 100, 0],
      [100, 0, 100, 100],
      [100, 100, 0, 100],
      [0, 100, 0, 0],
    ],
    curves: [
      [
        [50, 0],
        [45, 20],
        [55, 80],
        [50, 100],
      ],
    ],
    paint: [{ at: [15, 30], glassId: STARTER_GLASSES[0]!.id }],
  })
  if (design.type !== 'apply_design') throw Error()
  const { command } = planNetwork(blank, design)
  const next = command.apply(blank)
  expect(inspectProject(next).pieces).toHaveLength(2)
  expect(inspectProject(next).effective.size).toBe(1)
  expect(command.invert(blank).apply(next)).toEqual(blank)
  expect(() =>
    planNetwork(blank, { ...design, paint: [{ ...design.paint[0]!, at: [300, 300] }] }),
  ).toThrow(/No piece/)
})
it('only merges a small piece by request and preserves paint', () => {
  const narrow = run(square, { type: 'draw_lines', lines: [[8, 0, 8, 100]] })
  expect(optimizeDesign(narrow).merges).toBe(0)
  const plan = optimizeDesign(narrow, true)
  expect(plan.merges).toBe(1)
  expect(inspectProject(plan.command!.apply(narrow)).pieces).toHaveLength(1)
  const painted = run(narrow, {
    type: 'assign_glass',
    pieceIds: [pieceKey(inspectProject(narrow).pieces[0]!)],
    glassId: STARTER_GLASSES[0]!.id,
  })
  expect(optimizeDesign(painted, true).merges).toBe(0)
})
