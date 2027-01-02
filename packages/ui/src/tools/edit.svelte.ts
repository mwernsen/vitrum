import { SvelteMap } from 'svelte/reactivity'
import {
  buildPickScene,
  marqueeMode,
  marqueeSelect,
  pickSegments,
  screenToWorld,
  worldToScreen,
  type MarqueeMode,
} from '@vitrum/core'
import {
  bboxOf,
  bboxUnion,
  compose,
  distance,
  rotation,
  scaling,
  translation,
  vec2,
  type BBox,
  type CubicBezier,
  type Transform2D,
  type Vec2,
} from '@vitrum/geometry'
import {
  setDimension,
  dimensionPoints,
  type Dimension,
  pointPosition,
  pointKey,
  sketchPoints,
  toggleConstraint,
  type Constraint,
  type SketchPoint,
  type MovablePoint,
  addSegments,
  copyConstraints,
  analyseConstraints,
  moveNode,
  removeSegments,
  splitSegmentAtNode,
  transformSegments,
  updateSegmentsGeometry,
  newNodeId,
  newSegmentId,
  type Command,
  type ExecuteOptions,
  type Project,
  type Segment,
} from '@vitrum/model'

import { constraintRows } from './constraintInspector'
import { editFreedom } from './editFreedom'
import { dimensionOptions, relationOptions } from './relations'
import type { ViewportController } from '../canvas/viewport.svelte'

import type { SelectionController } from './selection.svelte'
import type { SnapController } from './snap.svelte'

/** Screen-pixel tolerances (zoom-independent; converted to world mm via the viewport scale). */
const HIT_PX = 8
const NODE_PX = 10
const HANDLE_PX = 6
const ROTATE_OFFSET_PX = 24
const MOVE_THRESHOLD_PX = 3

/** What the edit layer needs from its surroundings. */
export interface EditHost {
  blockers?(): readonly string[]
  dismissConflict?(): void
  readonly viewport: ViewportController
  readonly selection: SelectionController
  readonly snap: SnapController
  /** The current document (a reactive read, so derived render state recomputes). */
  getDoc(): Project
  execute(command: Command, options?: ExecuteOptions): void
}

/** A transform handle around the selection bounding box. */
export type HandleId = 'nw' | 'ne' | 'se' | 'sw' | 'rotate'

interface Handle {
  readonly id: HandleId
  readonly world: Vec2
}

type Drag =
  | { readonly kind: 'none' }
  | { readonly kind: 'marquee'; from: Vec2; to: Vec2 }
  | {
      readonly kind: 'pending'
      start: Vec2
      /** Candidates under the cursor, nearest first. */
      readonly candidates: readonly string[]
      readonly additive: boolean
      /**
       * True when the press landed on something already selected, so the selection change was
       * held back — the drag moves the whole group, and a click without a drag resolves on up.
       */
      readonly deferred: boolean
    }
  | { readonly kind: 'move'; start: Vec2; ids: string[]; freedom: ReturnType<typeof editFreedom> }
  | {
      readonly kind: 'node'
      point: MovablePoint
      start: Vec2
      last?: Vec2
      moved: boolean
      key: string
      resolve: (world: Vec2) => Vec2
    }
  | {
      readonly kind: 'handle'
      segId: string
      which: 'p1' | 'p2'
      key: string
      resolve: (world: Vec2) => Vec2
    }
  | {
      readonly kind: 'transform'
      freedom: ReturnType<typeof editFreedom>
      handle: HandleId
      center: Vec2
      anchor: Vec2
      origin: Vec2
      ids: string[]
    }

/**
 * The edit controller (F-013): everything the inert `select` tool does — click/cycle and marquee
 * selection, node dragging (welded junctions move together), bézier-handle editing, double-click
 * split, delete, arrow-nudge, duplicate, and whole-selection transforms (move/rotate/scale/mirror)
 * with interactive handles plus numeric variants. Pointer positions arrive in screen px from the
 * `Canvas`; every document mutation goes through one command (a merged command for a drag, FR-4).
 * Selection lives outside the document (F-013) in {@link SelectionController}.
 */
export class EditController {
  readonly #host: EditHost
  #drag: Drag = { kind: 'none' }
  #dragSeq = 0

  /** The live marquee rectangle (world mm) + its mode, or null. Read by the overlay. */
  marquee = $state<{ from: Vec2; to: Vec2; mode: MarqueeMode } | null>(null)
  /** A live transform preview applied to the selected segments (drawn, not committed). */
  preview = $state<{ transform: Transform2D; ids: readonly string[] } | null>(null)

  constructor(host: EditHost) {
    this.#host = host
  }

  private get vp(): ViewportController {
    return this.#host.viewport
  }
  private get sel(): SelectionController {
    return this.#host.selection
  }

  private tolMm(px: number): number {
    return px / this.vp.transform.scale
  }

  /** Bulk selection stays limited to design geometry. */
  private selectableSegments(): Segment[] {
    return Object.values(this.#host.getDoc().segments).filter((s) => s.role !== 'construction')
  }

  private clickHits(world: Vec2) {
    const segments = this.#host.getDoc().segments
    const visible = this.vp.guidesVisible ? Object.values(segments) : this.selectableSegments()
    const hits = pickSegments(buildPickScene(visible), world, this.tolMm(HIT_PX))
    // At crossings, prefer design geometry and let another click cycle to the guide.
    const guide = (id: string) => Number(segments[id]?.role === 'construction')
    return hits.sort((a, b) => a.distance - b.distance || guide(a.id) - guide(b.id))
  }

  // --- Reactive render state -------------------------------------------------

  /** The world-space bounding box of the current selection, or null. */
  selectionBBox = $derived.by<BBox | null>(() => {
    const doc = this.#host.getDoc()
    let box: BBox | null = null
    for (const id of this.sel.selected) {
      const seg = doc.segments[id]
      if (!seg) continue
      // Straight guides extend 100 m in each direction and have no editable bounds.
      if (seg.role === 'construction') return null
      const b = bboxOf(seg.geometry)
      box = box ? bboxUnion(box, b) : b
    }
    return box
  })

  guideAnchor = $state.raw<Vec2 | null>(null)
  draggingPoint = $state(false)
  hover = $state.raw<SketchPoint | null>(null)
  availablePoints = $derived.by(() => {
    const doc = this.#host.getDoc()
    const found: Record<string, { point: SketchPoint; at: Vec2 }> = {}
    for (const s of Object.values(doc.segments))
      if (s.role !== 'construction' || this.vp.guidesVisible)
        for (const point of sketchPoints(s)) {
          const at = pointPosition(doc, point)
          if (at) found[pointKey(point)] = { point, at }
        }
    return Object.values(found)
  })
  selectedPoints = $derived.by(() =>
    this.sel.points.flatMap((point) => {
      const at = pointPosition(this.#host.getDoc(), point)
      return at ? [{ point, at }] : []
    }),
  )
  options = $derived.by(() => {
    const doc = this.#host.getDoc()
    return relationOptions(
      doc,
      this.sel.points,
      [...this.sel.selected].flatMap((id) => doc.segments[id] ?? []),
    )
  })
  dimensionOptions = $derived.by(() => {
    const doc = this.#host.getDoc()
    return dimensionOptions(
      doc,
      this.sel.points,
      [...this.sel.selected].flatMap((id) => doc.segments[id] ?? []),
    )
  })
  blockedHint = $state<string | null>(null)
  blockers = $derived.by(() => this.#host.blockers?.() ?? [])
  blockedRows = $derived.by(() =>
    this.allConstraints.filter((row) => this.blockers.includes(row.id)),
  )
  mobility = $derived.by(() =>
    this.draggingPoint || this.preview ? null : analyseConstraints(this.#host.getDoc()),
  )
  remaining = $derived.by(() =>
    this.mobility?.degrees(this.#host.getDoc(), [...this.sel.selected], this.sel.points),
  )
  lockedGeometry = $derived.by(() => {
    if (!this.vp.mobilityVisible || !this.mobility) return []
    const doc = this.#host.getDoc()
    return Object.values(doc.segments).filter(
      (s) =>
        (s.role !== 'construction' || this.vp.guidesVisible) &&
        this.mobility!.degrees(doc, [s.id]) === 0,
    )
  })
  inspectedId = $state<string | null>(null)
  allConstraints = $derived.by(() => constraintRows(this.#host.getDoc()))
  selectedConstraints = $derived.by(() =>
    this.allConstraints.filter(
      (row) =>
        this.blockers.includes(row.id) ||
        row.segments.some((s) => this.sel.has(s.id)) ||
        this.sel.points.some((p) => row.keys.has(pointKey(p))),
    ),
  )
  inspected = $derived(
    this.inspectedId ? this.allConstraints.find((r) => r.id === this.inspectedId) : undefined,
  )
  visibleConstraints = $derived(
    this.vp.guidesVisible
      ? this.allConstraints
      : this.allConstraints.filter((row) => !row.segments.some((s) => s.role === 'construction')),
  )
  dimensions = $derived.by(() => {
    const doc = this.#host.getDoc()
    return this.visibleConstraints.flatMap(({ rule }) =>
      rule.kind === 'dimension' ? [{ rule, points: dimensionPoints(doc, rule) }] : [],
    )
  })
  dimensionMode = $state<
    'Dimension' | 'Length' | 'Distance' | 'Angle' | 'Radius' | 'Diameter' | null
  >(null)
  dimensionHint = $derived(
    this.draft?.placing
      ? 'Click to place the dimension. Esc cancels.'
      : this.draft
        ? 'Enter a value and press Return.'
        : this.dimensionMode === 'Distance' ||
            (this.dimensionMode === 'Dimension' && this.sel.points.length)
          ? this.sel.points.length
            ? 'Click a second point or an edge.'
            : 'Click a point, then another point or an edge.'
          : this.dimensionMode === 'Angle'
            ? this.sel.size
              ? 'Click the second line.'
              : 'Click two lines to set their angle.'
            : this.dimensionMode === 'Length'
              ? 'Click a straight line to set its length.'
              : this.dimensionMode === 'Radius'
                ? 'Click a circle or arc.'
                : this.dimensionMode === 'Diameter'
                  ? 'Click a circle.'
                  : this.dimensionMode
                    ? 'Click a line, circle, arc or two points. Shift-click two lines for an angle.'
                    : '',
  )
  chooseDimension(mode: NonNullable<typeof this.dimensionMode> = 'Dimension') {
    const previous = this.dimensionMode
    this.cancelDimension()
    if (previous === mode) return
    this.dimensionMode = mode
    if (this.useDimensionSelection()) return
    if (
      (mode === 'Distance' || mode === 'Dimension') &&
      this.sel.points.length === 1 &&
      !this.sel.size
    )
      return
    if (mode === 'Angle' && this.sel.size === 1 && !this.sel.points.length) return
    this.sel.clear()
  }
  private useDimensionSelection() {
    const option = this.dimensionOptions.find(
      (o) => this.dimensionMode === 'Dimension' || this.dimensionMode === o.label,
    )
    if (!option) return false
    this.beginDimension(option.rule, !option.enabled && !option.rule.label)
    return true
  }
  private pickDimension(world: Vec2, shift: boolean) {
    const mode = this.dimensionMode
    if (mode === 'Distance' || (mode === 'Dimension' && !this.sel.size)) {
      const point = this.#hitPoint(world, true, false, mode === 'Distance')
      if (point) {
        this.sel.pickPoint(point, true)
        this.useDimensionSelection()
        return
      }
      if (this.sel.points.length === 1) {
        const doc = this.#host.getDoc()
        const hit = this.clickHits(world).find(
          ({ id }) => dimensionOptions(doc, this.sel.points, [doc.segments[id]!]).length,
        )
        if (hit) {
          this.sel.add([hit.id])
          this.useDimensionSelection()
        }
        return
      }
      if (mode === 'Distance') return
    }
    const doc = this.#host.getDoc()
    const pair = mode === 'Angle' || (mode === 'Dimension' && (shift || this.sel.size === 1))
    const hit = this.clickHits(world).find(({ id }) => {
      const edge = doc.segments[id]!
      if (pair) return edge.geometry.kind === 'line'
      return dimensionOptions(doc, [], [edge]).some((o) => mode === 'Dimension' || o.label === mode)
    })
    if (!hit) return
    if (pair) this.sel.toggle(hit.id)
    else this.sel.replace([hit.id])
    if (!pair || this.sel.size === 2) this.useDimensionSelection()
  }
  private pendingDimension = $state.raw<{ rule: Dimension; placing: boolean; doc: Project } | null>(
    null,
  )
  get draft() {
    return this.pendingDimension?.doc === this.#host.getDoc() ? this.pendingDimension : null
  }
  cancelDimension() {
    this.dimensionMode = null
    this.pendingDimension = null
  }
  beginDimension(rule: Dimension, placing = false) {
    this.dimensionMode = null
    this.pendingDimension = { rule, placing, doc: this.#host.getDoc() }
  }
  saveDimension(rule: Dimension) {
    this.blockedHint = null
    this.#host.execute(setDimension(rule))
    this.cancelDimension()
  }
  dimensionGeometry(rule: Dimension) {
    return dimensionPoints(this.#host.getDoc(), rule)
  }
  constrain(rule: Constraint) {
    this.blockedHint = null
    this.#host.execute(toggleConstraint(rule))
  }
  constraintMarkers = $derived.by(() => {
    const doc = this.#host.getDoc()
    const marks: { at: Vec2; label: string; selected?: boolean; hovered?: boolean }[] = []
    for (const { point, at } of this.availablePoints) {
      const selected = this.sel.points.some((p) => pointKey(p) === pointKey(point))
      const hovered = this.hover && pointKey(this.hover) === pointKey(point)
      if (
        selected ||
        hovered ||
        point.kind === 'center' ||
        (point.kind === 'midpoint' && this.sel.points.length)
      ) {
        marks.push({
          at,
          label:
            point.kind === 'center' ? 'Centre' : point.kind === 'midpoint' ? 'Midpoint' : 'Point',
          selected,
          hovered: !!hovered,
        })
      }
    }
    if (this.vp.constraintIconsVisible) return marks
    for (const id of this.sel.selected) {
      const s = doc.segments[id]
      if (s?.geometry.kind !== 'line') continue
      const { a, b } = s.geometry
      for (const kind of ['horizontal', 'vertical']) {
        if (doc.constraints[kind + ':' + id])
          marks.push({
            at: vec2((a.x + b.x) / 2, (a.y + b.y) / 2),
            label: kind === 'horizontal' ? 'H' : 'V',
          })
      }
    }
    return marks
  })

  /** Endpoint node markers for the selection (world positions). */
  nodeMarkers = $derived.by<Vec2[]>(() => {
    const doc = this.#host.getDoc()
    const seen: Record<string, true> = {}
    const out: Vec2[] = []
    for (const id of this.sel.selected) {
      const seg = doc.segments[id]
      if (!seg || seg.role === 'construction') continue
      for (const nid of seg.endpoints) {
        if (seen[nid]) continue
        seen[nid] = true
        const node = doc.nodes[nid]
        if (node) out.push(node.pos)
      }
    }
    return out
  })

  /** Bézier handle lines for a single selected cubic ([anchor, control] pairs). */
  bezierHandles = $derived.by<{ anchor: Vec2; control: Vec2 }[]>(() => {
    const id = this.sel.single
    if (!id) return []
    const seg = this.#host.getDoc().segments[id]
    if (!seg || seg.geometry.kind !== 'cubic') return []
    const c = seg.geometry
    return [
      { anchor: c.p0, control: c.p1 },
      { anchor: c.p3, control: c.p2 },
    ]
  })

  /** Transform handles around the selection bbox (world positions), or empty. */
  handles = $derived.by<Handle[]>(() => {
    const box = this.selectionBBox
    if (!box || this.sel.points.length) return []
    const { min, max } = box
    const cx = (min.x + max.x) / 2
    const rotateWorld = vec2(cx, min.y - ROTATE_OFFSET_PX / this.vp.transform.scale)
    return [
      { id: 'nw', world: vec2(min.x, min.y) },
      { id: 'ne', world: vec2(max.x, min.y) },
      { id: 'se', world: vec2(max.x, max.y) },
      { id: 'sw', world: vec2(min.x, max.y) },
      { id: 'rotate', world: rotateWorld },
    ]
  })

  // --- Pointer ---------------------------------------------------------------

  pointerDown(screen: Vec2, mods: { shift: boolean; alt: boolean }): void {
    const world = screenToWorld(this.vp.transform, screen)

    this.#host.dismissConflict?.()
    this.blockedHint = null
    if (this.dimensionMode) return
    const point = this.#hitPoint(world, mods.shift, true)
    if (point) {
      this.sel.pickPoint(point, mods.shift)
      this.hover = null
      if (!mods.shift && point.kind !== 'midpoint') this.#beginNodeDrag(point, screen)
      return
    }
    const handle = this.#hitHandle(screen)
    if (handle && this.sel.selected.size && !mods.shift) {
      this.#beginTransform(handle, world)
      return
    }
    const bez = this.#hitBezierHandle(screen)
    if (bez) {
      this.#beginHandleDrag(bez.segId, bez.which)
      return
    }
    // 4. A segment under the cursor.
    const hits = this.clickHits(world)
    if (hits.length > 0) {
      const candidates = hits.map((h) => h.id)
      if (candidates.some((id) => this.#host.getDoc().segments[id]?.role === 'construction'))
        this.guideAnchor = world
      // Pressing on part of the current selection keeps that selection, so the drag moves the
      // whole group (all three sides of a triangle, not just the side under the cursor). The
      // click itself is resolved on pointer up, where a press without a drag still narrows to
      // one segment (and shift still toggles it out).
      const deferred = candidates.some((id) => this.sel.has(id))
      if (!deferred) this.sel.click(candidates, mods.shift)
      this.#drag = {
        kind: 'pending',
        start: world,
        candidates,
        additive: mods.shift,
        deferred,
      }
      return
    }
    // 5. Empty space → start a marquee (or clear).
    if (!mods.shift) this.sel.clear()
    this.#drag = { kind: 'marquee', from: world, to: world }
    this.marquee = { from: world, to: world, mode: 'window' }
  }

  pointerMove(screen: Vec2, _mods: { shift: boolean; alt: boolean }): void {
    const world = screenToWorld(this.vp.transform, screen)
    const drag = this.#drag
    if (drag.kind === 'none') this.hover = this.#hitPoint(world, _mods.shift, false)
    switch (drag.kind) {
      case 'marquee': {
        drag.to = world
        this.marquee = { from: drag.from, to: world, mode: marqueeMode(drag.from, world) }
        break
      }
      case 'pending': {
        const startScreen = worldToScreen(this.vp.transform, drag.start)
        if (distance(startScreen, screen) >= MOVE_THRESHOLD_PX) {
          // The whole selection moves, not just the segment under the cursor.
          const ids = [...this.sel.selected]
          const freedom = editFreedom(this.#host.getDoc(), ids)
          this.#drag = { kind: 'move', start: drag.start, ids, freedom }
          this.preview = {
            transform: freedom.drag(drag.start, world),
            ids,
          }
        }
        break
      }
      case 'move': {
        this.preview = { transform: drag.freedom.drag(drag.start, world), ids: drag.ids }
        break
      }
      case 'node': {
        if (!drag.moved && distance(drag.start, screen) < MOVE_THRESHOLD_PX) return
        this.draggingPoint = true
        drag.last = screen
        drag.moved = true
        this.movePoint(drag.point, drag.resolve(world), drag.key)
        break
      }
      case 'handle': {
        this.#dragHandle(drag, world)
        break
      }
      case 'transform': {
        this.preview = { transform: this.#transformFor(drag, world, _mods.shift), ids: drag.ids }
        break
      }
    }
  }

  get nodePressed() {
    return this.#drag.kind === 'node'
  }
  cancelNodeDrag() {
    if (!this.nodePressed) return
    this.#drag = { kind: 'none' }
    this.draggingPoint = false
    this.#host.snap.clear()
  }
  pointerUp(screen: Vec2, mods: { shift: boolean; alt: boolean }): void {
    const world = screenToWorld(this.vp.transform, screen)
    if (this.dimensionMode) {
      this.pickDimension(world, mods.shift)
      return
    }
    const drag = this.#drag
    if (drag.kind === 'node' && (!drag.last || distance(drag.last, screen) > 0))
      this.pointerMove(screen, mods)
    this.draggingPoint = false
    this.#drag = { kind: 'none' }
    switch (drag.kind) {
      case 'marquee': {
        const mode = marqueeMode(drag.from, world)
        const rect = normalizeRect(drag.from, world)
        if (rect) {
          const ids = marqueeSelect(
            this.selectableSegments().map((s) => ({ id: s.id, geometry: s.geometry })),
            rect,
            mode,
          )
          if (mods.shift) this.sel.add(ids)
          else this.sel.replace(ids)
        }
        this.marquee = null
        break
      }
      case 'pending': {
        // A press on the existing selection that never became a drag: resolve it now.
        if (drag.deferred) this.sel.click(drag.candidates, drag.additive)
        break
      }
      case 'move':
      case 'transform': {
        if (this.preview) {
          const { transform, ids } = this.preview
          if (!isIdentity(transform) && ids.length > 0) {
            this.#host.execute(transformSegments([...ids], transform))
          }
        }
        this.preview = null
        this.#host.snap.clear()
        break
      }
      case 'node':
      case 'handle':
        this.#host.snap.clear()
        break
    }
  }

  /** Double-click a segment to insert a node there (split via F-010). */
  doubleClick(screen: Vec2): void {
    const world = screenToWorld(this.vp.transform, screen)
    if (this.#hitPoint(world, false, false)) return
    const hit = this.clickHits(world)[0]
    if (!hit || this.#host.getDoc().segments[hit.id]?.role === 'construction') return
    const selected = this.sel.single
    if (selected && this.#host.getDoc().segments[selected]?.role === 'construction') return
    this.#host.execute(splitSegmentAtNode(hit.id, hit.t, newSegmentId(), newNodeId()))
  }

  // --- Keyboard --------------------------------------------------------------

  /** Handle a key for the select tool. Returns true when consumed. */
  handleKeyDown(event: KeyboardEvent): boolean {
    if (this.draft || this.dimensionMode) {
      if (event.key === 'Escape') this.cancelDimension()
      return true
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') {
      this.sel.selectAll(this.selectableSegments().map((s) => s.id))
      return true
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'd') {
      this.duplicate()
      return true
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return false

    switch (event.key) {
      case 'Escape':
        if (!this.sel.isEmpty) {
          this.sel.clear()
          return true
        }
        return false
      case 'Delete':
      case 'Backspace':
        return this.deleteSelection()
      case 'ArrowLeft':
        return this.nudge(-this.#step(), 0)
      case 'ArrowRight':
        return this.nudge(this.#step(), 0)
      case 'ArrowUp':
        return this.nudge(0, -this.#step())
      case 'ArrowDown':
        return this.nudge(0, this.#step())
    }
    return false
  }

  // --- Actions (also called from the inspector) ------------------------------

  deleteSelection(): boolean {
    if (!this.sel.selected.size || this.sel.points.length) return false
    this.#host.execute(removeSegments([...this.sel.selected]))
    this.sel.clear()
    return true
  }

  nudge(dx: number, dy: number): boolean {
    if (this.sel.points.length) {
      const item = this.selectedPoints[0]
      if (item && this.sel.points.length === 1 && item.point.kind !== 'midpoint')
        this.movePoint(item.point, vec2(item.at.x + dx, item.at.y + dy))
      return true
    }
    if (this.sel.isEmpty) return false
    const ids = [...this.sel.selected]
    const t = editFreedom(this.#host.getDoc(), ids).move(dx, dy)
    if (!isIdentity(t)) this.#host.execute(transformSegments(ids, t))
    return true
  }

  /** Duplicate the selection with an offset; the copies (with independent nodes) become selected. */
  duplicate(): void {
    if (!this.sel.selected.size || this.sel.points.length) return
    const doc = this.#host.getDoc()
    const off = this.#step()
    const nodeRemap = new SvelteMap<string, string>(),
      edgeRemap = new SvelteMap<string, string>()
    const copies: Segment[] = []
    for (const id of this.sel.selected) {
      const seg = doc.segments[id]
      if (!seg) continue
      const remap = (nid: string): string => {
        const next = nodeRemap.get(nid) ?? newNodeId()
        nodeRemap.set(nid, next)
        return next
      }
      const copyId = newSegmentId()
      edgeRemap.set(id, copyId)
      copies.push({
        id: copyId,
        role: seg.role,
        geometry: shiftGeometry(seg.geometry, off, off),
        endpoints: [remap(seg.endpoints[0]), remap(seg.endpoints[1])],
      })
    }
    if (copies.length === 0) return
    const create = addSegments(copies)
    const rules = copyConstraints(doc, edgeRemap, nodeRemap, vec2(off, off))
    this.#host.execute({
      ...create,
      apply(before) {
        const next = create.apply(before)
        return { ...next, constraints: { ...next.constraints, ...rules } }
      },
    })
    this.sel.replace(copies.map((c) => c.id))
  }

  moveBy(dx: number, dy: number): void {
    this.nudge(dx, dy)
  }

  rotateBy(deg: number): void {
    const box = this.selectionBBox
    if (!box || this.sel.isEmpty) return
    const freedom = editFreedom(this.#host.getDoc(), [...this.sel.selected])
    const center = freedom.anchor(vec2((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2))
    this.#host.execute(
      transformSegments([...this.sel.selected], rotation((deg * Math.PI) / 180, center)),
    )
  }

  scaleBy(factor: number): void {
    const box = this.selectionBBox
    if (!box || this.sel.isEmpty || factor === 0) return
    const freedom = editFreedom(this.#host.getDoc(), [...this.sel.selected])
    if (
      (freedom.x.blocked && freedom.y.blocked) ||
      (freedom.uniform && (freedom.x.blocked || freedom.y.blocked))
    )
      return
    const center = freedom.anchor(vec2((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2))
    this.#host.execute(
      transformSegments(
        [...this.sel.selected],
        compose(
          translation(center.x, center.y),
          scaling(freedom.x.blocked ? 1 : factor, freedom.y.blocked ? 1 : factor),
          translation(-center.x, -center.y),
        ),
      ),
    )
  }

  mirror(axis: 'horizontal' | 'vertical'): void {
    const box = this.selectionBBox
    if (!box || this.sel.isEmpty) return
    const freedom = editFreedom(this.#host.getDoc(), [...this.sel.selected])
    if (axis === 'horizontal' ? freedom.x.blocked : freedom.y.blocked) return
    const center = freedom.anchor(vec2((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2))
    // "Horizontal" mirror flips left↔right (reflect across the vertical axis through the centre).
    const t =
      axis === 'horizontal'
        ? compose(translation(2 * center.x, 0), scaling(-1, 1))
        : compose(translation(0, 2 * center.y), scaling(1, -1))
    this.#host.execute(transformSegments([...this.sel.selected], t))
  }

  /** Set a selected segment's endpoint to exact world coordinates (inspector, FR-5). */
  setEndpoint(segId: string, which: 0 | 1, world: Vec2): void {
    const seg = this.#host.getDoc().segments[segId]
    if (!seg) return
    this.movePoint({ kind: 'node', id: seg.endpoints[which] }, world)
  }

  // --- internals -------------------------------------------------------------

  #step(): number {
    return this.vp.grid.minor
  }

  movePoint(point: MovablePoint, to: Vec2, key?: string) {
    const doc = this.#host.getDoc()
    const at = pointPosition(doc, point)
    if (!at) return
    const arcIds = Object.values(doc.segments)
      .filter(
        (s) =>
          s.geometry.kind === 'arc' &&
          (point.kind === 'center' ? s.id === point.id : s.endpoints.includes(point.id)),
      )
      .map((s) => s.id)
    const freedom = editFreedom(doc, [], point)
    const delta = freedom.move(to.x - at.x, to.y - at.y)
    to = vec2(at.x + delta.e, at.y + delta.f)
    if (isIdentity(delta)) {
      this.blockedHint = 'This point is locked. Review its constraints below.'
      return
    }
    this.blockedHint = null
    if (!arcIds.length) {
      this.#host.execute(moveNode(point.id, to), key ? { coalesceKey: key } : {})
      return
    }
    // Resolve against the supplied snapshot, so the final drag command also
    // replays from the pre-drag position after undo.
    const transformTo = (d: Project) => {
      const from = pointPosition(d, point)!
      const group = editFreedom(d, arcIds)
      // A free point on a span with a stationary pivot can change both
      // angle and distance. Apply the same similarity to welded spans.
      if (group.x.locked && group.y.locked && !group.x.blocked && !group.y.blocked) {
        const pivot = group.anchor(from)
        const angle = (v: Vec2) => Math.atan2(v.y - pivot.y, v.x - pivot.x)
        const scale = group.radialScale(from, to, pivot)
        if (distance(to, pivot) < 1e-8 || distance(from, pivot) < 1e-8)
          return transformSegments(arcIds, scaling(1))
        return transformSegments(arcIds, compose(rotation(angle(to) - angle(from), pivot), scale))
      }
      return transformSegments(arcIds, group.move(to.x - from.x, to.y - from.y))
    }
    const kind = 'translate:' + pointKey(point)
    this.#host.execute(
      {
        kind,
        apply: (d) => transformTo(d).apply(d),
        invert: (d) => transformTo(d).invert(d),
        merge: (next) => (next.kind === kind ? next : undefined),
      },
      key ? { coalesceKey: key } : {},
    )
  }

  #beginNodeDrag(point: MovablePoint, start: Vec2): void {
    const doc = this.#host.getDoc()
    const exclude = Object.values(doc.segments)
      .filter((s) => (point.kind === 'center' ? s.id === point.id : s.endpoints.includes(point.id)))
      .map((seg) => seg.id)
    const resolve = this.#host.snap.buildEditResolver(exclude)
    this.#drag = {
      kind: 'node',
      point,
      start,
      moved: false,
      key: 'edit-point-' + pointKey(point) + '-' + this.#dragSeq++,
      resolve: (w) => resolve(w).world,
    }
  }

  #beginHandleDrag(segId: string, which: 'p1' | 'p2'): void {
    const resolve = this.#host.snap.buildEditResolver([segId])
    this.#drag = {
      kind: 'handle',
      segId,
      which,
      key: `edit-handle-${segId}-${which}-${this.#dragSeq++}`,
      resolve: (w) => resolve(w).world,
    }
  }

  #beginTransform(handle: HandleId, world: Vec2): void {
    const box = this.selectionBBox
    if (!box) return
    const center = vec2((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2)
    const corners: Record<Exclude<HandleId, 'rotate'>, Vec2> = {
      nw: vec2(box.min.x, box.min.y),
      ne: vec2(box.max.x, box.min.y),
      se: vec2(box.max.x, box.max.y),
      sw: vec2(box.min.x, box.max.y),
    }
    const opposite: Record<Exclude<HandleId, 'rotate'>, Exclude<HandleId, 'rotate'>> = {
      nw: 'se',
      ne: 'sw',
      se: 'nw',
      sw: 'ne',
    }
    const origin =
      handle === 'rotate' ? this.handles.find((h) => h.id === 'rotate')!.world : corners[handle]
    const freedom = editFreedom(this.#host.getDoc(), [...this.sel.selected])
    const anchor = freedom.anchor(handle === 'rotate' ? center : corners[opposite[handle]])
    this.#drag = {
      kind: 'transform',
      freedom,
      handle,
      center: freedom.anchor(center),
      anchor,
      origin,
      ids: [...this.sel.selected],
    }
    void world
  }

  #transformFor(
    drag: Extract<Drag, { kind: 'transform' }>,
    world: Vec2,
    shift: boolean,
  ): Transform2D {
    if (drag.handle === 'rotate') {
      const a0 = Math.atan2(drag.origin.y - drag.center.y, drag.origin.x - drag.center.x)
      const a1 = Math.atan2(world.y - drag.center.y, world.x - drag.center.x)
      let da = a1 - a0
      if (shift) da = Math.round(da / (Math.PI / 12)) * (Math.PI / 12) // 15° steps
      return rotation(da, drag.center)
    }
    if (drag.freedom.uniform) return drag.freedom.radialScale(drag.origin, world, drag.anchor)
    const spanX = drag.origin.x - drag.anchor.x
    const spanY = drag.origin.y - drag.anchor.y
    let sx = spanX !== 0 ? (world.x - drag.anchor.x) / spanX : 1
    let sy = spanY !== 0 ? (world.y - drag.anchor.y) / spanY : 1
    if (shift) {
      const s = Math.max(Math.abs(sx), Math.abs(sy))
      sx = Math.sign(sx || 1) * s
      sy = Math.sign(sy || 1) * s
    }
    if (drag.freedom.x.blocked) sx = 1
    if (drag.freedom.y.blocked) sy = 1
    return compose(
      translation(drag.anchor.x, drag.anchor.y),
      scaling(sx, sy),
      translation(-drag.anchor.x, -drag.anchor.y),
    )
  }

  #dragHandle(drag: Extract<Drag, { kind: 'handle' }>, world: Vec2): void {
    const doc = this.#host.getDoc()
    const seg = doc.segments[drag.segId]
    if (!seg || seg.geometry.kind !== 'cubic') return
    const control = drag.resolve(world)
    const c = seg.geometry
    const updated: CubicBezier =
      drag.which === 'p1'
        ? { kind: 'cubic', p0: c.p0, p1: control, p2: c.p2, p3: c.p3 }
        : { kind: 'cubic', p0: c.p0, p1: c.p1, p2: control, p3: c.p3 }
    this.#host.execute(updateSegmentsGeometry([{ id: drag.segId, geometry: updated }]), {
      coalesceKey: drag.key,
    })
  }

  #hitHandle(screen: Vec2): HandleId | null {
    for (const h of this.handles) {
      const s = worldToScreen(this.vp.transform, h.world)
      if (distance(s, screen) <= HANDLE_PX + 2) return h.id
    }
    return null
  }

  #hitPoint(
    world: Vec2,
    additive: boolean,
    cycle: boolean,
    allowMidpoint = false,
  ): SketchPoint | null {
    const hits = this.availablePoints
      .filter(
        ({ point, at }) =>
          (point.kind !== 'midpoint' ||
            allowMidpoint ||
            (additive && this.sel.points.length > 0)) &&
          distance(at, world) <= this.tolMm(NODE_PX),
      )
      .sort((a, b) => distance(a.at, world) - distance(b.at, world))
    if (cycle && hits.length > 1 && this.sel.points.length === 1) {
      const i = hits.findIndex((h) => pointKey(h.point) === pointKey(this.sel.points[0]!))
      if (i >= 0 && distance(hits[i]!.at, hits[0]!.at) < 1e-6) {
        const next = hits[i + 1]
        return next && distance(next.at, hits[0]!.at) < 1e-6 ? next.point : hits[0]!.point
      }
    }
    return hits[0]?.point ?? null
  }

  #hitBezierHandle(screen: Vec2): { segId: string; which: 'p1' | 'p2' } | null {
    const id = this.sel.single
    if (!id) return null
    const seg = this.#host.getDoc().segments[id]
    if (!seg || seg.geometry.kind !== 'cubic') return null
    const c = seg.geometry
    const p1 = worldToScreen(this.vp.transform, c.p1)
    const p2 = worldToScreen(this.vp.transform, c.p2)
    if (distance(p1, screen) <= HANDLE_PX + 2) return { segId: id, which: 'p1' }
    if (distance(p2, screen) <= HANDLE_PX + 2) return { segId: id, which: 'p2' }
    return null
  }
}

function normalizeRect(a: Vec2, b: Vec2): BBox | null {
  if (a.x === b.x || a.y === b.y) return null
  return {
    min: vec2(Math.min(a.x, b.x), Math.min(a.y, b.y)),
    max: vec2(Math.max(a.x, b.x), Math.max(a.y, b.y)),
  }
}

function isIdentity(t: Transform2D): boolean {
  return t.a === 1 && t.b === 0 && t.c === 0 && t.d === 1 && t.e === 0 && t.f === 0
}

/** Translate any segment geometry by (dx, dy) — a similarity, so arcs stay arcs. */
function shiftGeometry(geometry: Segment['geometry'], dx: number, dy: number): Segment['geometry'] {
  switch (geometry.kind) {
    case 'line':
      return {
        kind: 'line',
        a: vec2(geometry.a.x + dx, geometry.a.y + dy),
        b: vec2(geometry.b.x + dx, geometry.b.y + dy),
      }
    case 'cubic':
      return {
        kind: 'cubic',
        p0: vec2(geometry.p0.x + dx, geometry.p0.y + dy),
        p1: vec2(geometry.p1.x + dx, geometry.p1.y + dy),
        p2: vec2(geometry.p2.x + dx, geometry.p2.y + dy),
        p3: vec2(geometry.p3.x + dx, geometry.p3.y + dy),
      }
    case 'arc':
      return { ...geometry, center: vec2(geometry.center.x + dx, geometry.center.y + dy) }
  }
}
