import {
  arcTool,
  OFFSET_MODES,
  POLYGON_SIDES,
  offsetDistance,
  offsetDrafts,
  pickOffsetPath,
  toMillimetres,
  type Piece,
  type OffsetMode,
  constrainAngle,
  formatLength,
  type TechniqueSettings,
  bezierTool,
  borderTool,
  circleTool,
  GUIDE_MODES,
  guideTool,
  identityResolver,
  lineDirectionsAt,
  lineTool,
  measureTool,
  planInset,
  parseNumericEntry,
  polygonTool,
  rectangleTool,
  isNumericChar,
  screenToWorld,
  type DrawRole,
  type PointerResolver,
  type PreviewShape,
  type SegmentDraft,
  type ToolDef,
  type ToolId,
  type ToolInput,
} from '@vitrum/core'
import { closestPoint, isLine, sub, type Vec2 } from '@vitrum/geometry'
import {
  addSegmentsWelded,
  replaceSegments,
  withDraftConstraints,
  segmentsFromDrafts,
  type Command,
  type Node,
  type NodeId,
  type Segment,
} from '@vitrum/model'

import type { ViewportController } from '../canvas/viewport.svelte'

/** What the tool layer needs from its surroundings: the viewport and the document. */
export interface ToolHost {
  readonly viewport: ViewportController
  getPieces?(): readonly Piece[]
  getFrame?(): readonly Segment[]
  getTechnique?(): TechniqueSettings | undefined
  hasSymmetry?(): boolean
  /** Apply one command to the document. One gesture ⇒ exactly one call (FR-1). */
  execute(command: Command): void
  /** The current segments, so the border tool can enforce one contour per document. */
  getSegments(): readonly Segment[]
  /** The current nodes, so a committed gesture welds to existing junctions (F-013). */
  getNodes(): Readonly<Record<NodeId, Node>>
}

/**
 * How close (screen px) the span's origin must be to an existing line for that line to join the
 * Shift ladder as a parallel/perpendicular reference.
 */
const REF_DIR_TOL_PX = 1

/**
 * The tools whose Shift constrains the active span to an angular ladder (as opposed to the span
 * tools, where Shift keeps the shape square/uniform). Only these tell the resolver to snap along
 * the constrained ray.
 */
const ANGULAR_CONSTRAINT_TOOLS = new Set<ToolId>(['line', 'arc', 'measure'])

/** The tools available for activation, keyed by their single-key shortcut. */
const SHORTCUTS: Record<string, ToolId> = {
  o: 'offset',
  m: 'measure',
  l: 'line',
  a: 'arc',
  b: 'bezier',
  r: 'rectangle',
  c: 'circle',
  p: 'polygon',
  g: 'guide',
}

/**
 * The registered tools. Each is a plain {@link ToolDef} built on the same framework; the
 * controller is entirely tool-agnostic. `border` has no single-key shortcut (the resolved
 * shortcut set is L/A/B/R/C/P), so it activates from the toolbar only.
 */
const TOOLS: Partial<Record<ToolId, ToolDef<unknown>>> = {
  measure: measureTool as ToolDef<unknown>,
  line: lineTool as ToolDef<unknown>,
  arc: arcTool as ToolDef<unknown>,
  bezier: bezierTool as ToolDef<unknown>,
  rectangle: rectangleTool as ToolDef<unknown>,
  circle: circleTool as ToolDef<unknown>,
  polygon: polygonTool as ToolDef<unknown>,
  border: borderTool as ToolDef<unknown>,
  guide: guideTool as ToolDef<unknown>,
}

/**
 * A type-erased handle to one running tool. The generic factory captures the tool's state
 * type `S` in a closure, so the controller can hold tools of different state types without
 * an existential-type dance or `any`. State lives here (plain, not a rune); the controller
 * bumps a reactive tick after each fold so Svelte re-derives the preview.
 */
interface ToolRunner {
  readonly id: ToolId
  readonly role: DrawRole
  reduce(input: ToolInput): readonly SegmentDraft[] | undefined
  preview(hover: Vec2 | null): readonly PreviewShape[]
  isActive(): boolean
  anchors(): readonly Vec2[]
  /** Cycle the tool's mode/option; returns true if the tool had one to cycle. */
  cycleMode(): boolean
  hint(): string | null
}

function makeRunner<S>(def: ToolDef<S>): ToolRunner {
  let state = def.initial
  return {
    id: def.id,
    role: def.role,
    reduce(input) {
      const step = def.reduce(state, input)
      state = step.state
      return step.commit
    },
    preview: (hover) => def.preview(state, hover),
    isActive: () => def.isActive(state),
    anchors: () => (def.anchors ? def.anchors(state) : []),
    cycleMode() {
      if (!def.cycleMode) return false
      state = def.cycleMode(state)
      return true
    },
    hint: () => (def.hint ? def.hint(state) : null),
  }
}

/**
 * The drawing-tool controller (F-011): the one active tool, single-key activation,
 * Esc-to-cancel, KiCad numeric entry, and the snapping hook (`resolver`). It turns raw
 * pointer/key events into world-space {@link ToolInput}s — every pointer position goes
 * through `viewport.screenToWorld` and then the resolver, so tools never see a raw pixel
 * (F-011 technical guidance) — and turns a tool's committed drafts into exactly one
 * document command. All rendering is done by the canvas from `previewShapes`.
 */
export class ToolController {
  readonly #host: ToolHost

  /** The active tool, or `select` (the inert default: pan/zoom only, no drawing). */
  activeId = $state<ToolId | 'select'>('select')
  /** Current numeric-entry buffer (KiCad-style); empty when not typing a value. */
  numericBuffer = $state('')
  /** A short mode label for the active tool (arc construction, N-gon sides), or null. */
  hint = $state<string | null>(null)
  shift = $state(false)
  alt = $state(false)

  #runner: ToolRunner | null = null
  #cursor = $state<Vec2 | null>(null)
  #axis: 'x' | 'y' | null = null
  #linePress: Vec2 | null = null
  #lastScreen: Vec2 | null = null
  /** Bumped after every fold so `previewShapes`/`active` recompute over opaque tool state. */
  #tick = $state(0)

  /** The snapping hook. Identity in v1; F-012 replaces it to snap to grid/nodes/guides. */
  resolver: PointerResolver = identityResolver

  constructor(host: ToolHost) {
    this.#host = host
  }

  offsetMode = $state<OffsetMode>('Connected')
  offsetPicked = $state(false)
  #offsetAt = $state<Vec2 | null>(null)
  #offsetRadius = $state(0)
  offsetBlocked = $derived.by(() => this.activeId === 'offset' && !!this.#host.hasSymmetry?.())
  offsetPath = $derived.by(() => {
    if (this.activeId !== 'offset' || this.offsetBlocked || !this.#offsetAt) return []
    return pickOffsetPath(
      this.#host.getSegments(),
      this.offsetMode === 'Piece' ? (this.#host.getPieces?.() ?? []) : [],
      this.#offsetAt,
      this.#offsetRadius,
      this.offsetMode,
    )
  })
  offsetMm = $derived.by(() => {
    if (!this.offsetPicked || !this.#cursor) return 0
    const d = offsetDistance(this.offsetPath, this.#cursor)
    if (!this.numericBuffer) return d
    const n = Number(this.numericBuffer.replace(',', '.'))
    return Number.isFinite(n) ? toMillimetres(n, this.#host.viewport.unit) * (d < 0 ? -1 : 1) : 0
  })
  offsetResult = $derived.by(() =>
    this.offsetPicked ? offsetDrafts(this.offsetPath, this.offsetMm) : [],
  )
  offsetHint = $derived.by(() => {
    if (this.offsetBlocked) return 'Turn off live symmetry to offset source geometry.'
    if (!this.offsetPicked)
      return this.offsetMode === 'Piece'
        ? 'Click inside a glass piece to offset its outer outline.'
        : this.offsetMode === 'Connected'
          ? 'Pick a chain. Selection stops at branches. Use Piece to follow a glass outline.'
          : this.offsetMode === 'Tangent'
            ? 'Pick an edge to include smooth continuations.'
            : 'Pick a line, arc, circle or Bézier.'
    if (!this.offsetPath.length) return 'Selection changed. Press Esc to pick again.'
    if (this.offsetMm && !this.offsetResult.length)
      return 'Offset collapses or crosses itself. Try a smaller distance.'
    return 'Move to either side. Click to place or type a distance and press Enter.'
  })
  offsetReadout = $derived.by(() =>
    this.offsetPicked ? formatLength(Math.abs(this.offsetMm), this.#host.viewport.unit) : null,
  )
  chooseOffset(mode: OffsetMode): void {
    if (this.activeId !== 'offset') this.activate('offset')
    this.#resetOffset()
    this.offsetMode = mode
  }
  #resetOffset(): void {
    this.offsetPicked = false
    this.#offsetAt = null
    this.numericBuffer = ''
  }
  #offsetPointer(screen: Vec2, down: boolean): void {
    const at = screenToWorld(this.#host.viewport.transform, screen)
    this.#cursor = at
    if (!this.offsetPicked) {
      this.#offsetAt = at
      this.#offsetRadius = 8 / this.#host.viewport.transform.scale
      if (down && this.offsetPath.length) this.offsetPicked = true
    } else if (down) this.#placeOffset()
  }
  #placeOffset(): void {
    if (!this.offsetResult.length) return
    this.#commit(this.offsetResult)
    this.#resetOffset()
  }

  insetMm = $state<number | undefined>(25)
  insetPlan = $derived.by(() => {
    if (this.activeId !== 'inset') return null
    if (this.#host.hasSymmetry?.())
      return { error: 'Turn off live symmetry before adding an inset.', drafts: [] }
    return planInset(
      this.#host.getSegments(),
      this.#host.getFrame?.() ?? [],
      this.insetMm ?? 0,
      this.#host.getTechnique?.(),
    )
  })

  addInset(): void {
    const plan = this.insetPlan
    if (!plan?.drafts.length) return
    this.#commit(plan.drafts)
    this.deactivate()
  }

  measurement = $derived.by(() => {
    void this.#tick
    if (this.activeId !== 'measure') return null
    const [a, end] = this.#runner?.anchors() ?? []
    const b = end ?? this.#cursor
    if (!a || !b) return null
    const { x, y } = sub(b, a)
    const show = (mm: number) => formatLength(mm, this.#host.viewport.unit)
    const angle = (Math.atan2(y, x) * 180) / Math.PI
    return [
      show(Math.hypot(x, y)),
      'ΔX ' + show(x),
      'ΔY ' + show(y),
      x || y ? angle.toFixed(1) + '°' : '—',
    ].join('  ·  ')
  })

  /** World-space shapes the canvas overlay should paint as live preview. */
  previewShapes = $derived.by<readonly PreviewShape[]>(() => {
    void this.#tick
    if (this.activeId === 'offset')
      return [
        ...this.offsetPath.map((geometry) => ({
          kind: 'segment' as const,
          geometry,
          role: 'lead' as const,
          highlight: true,
        })),
        ...this.offsetResult.map((d) => ({
          ...d,
          kind: 'segment' as const,
          ghost: true,
          highlight: true,
        })),
      ]
    if (this.insetPlan)
      return this.insetPlan.drafts.map((d) => ({ ...d, kind: 'segment' as const, ghost: true }))
    return this.#runner ? this.#runner.preview(this.#cursor) : []
  })

  /** True while a gesture is mid-flight (an anchor placed, a drag started). */
  active = $derived.by<boolean>(() => {
    void this.#tick
    if (this.activeId === 'offset') return this.offsetPicked
    return this.#runner?.isActive() ?? false
  })

  guideIndex = $state(0)
  guideMode = $derived(GUIDE_MODES[this.guideIndex])
  guideHint = $derived(
    this.guideMode === 'parallel'
      ? this.active
        ? 'Click to place, or point to a side and type the offset, then Enter.'
        : 'Click a straight guide to stay parallel to it.'
      : null,
  )

  chooseGuide(index: number): void {
    if (this.activeId !== 'guide' || this.active || !GUIDE_MODES[index]) return
    const steps = (index - this.guideIndex + GUIDE_MODES.length) % GUIDE_MODES.length
    for (let i = 0; i < steps; i++) this.cycleConstruction()
  }

  variantIndex = $state(0)
  chooseVariant(index: number): void {
    if (this.activeId !== 'circle' && this.activeId !== 'polygon') return
    const count = this.activeId === 'polygon' ? POLYGON_SIDES.length : 2
    if (this.active || index < 0 || index >= count) return
    const steps = (index - this.variantIndex + count) % count
    for (let i = 0; i < steps; i++) this.cycleConstruction()
  }

  centerArc = $state(false)

  cycleConstruction(): boolean {
    if (this.activeId === 'inset') {
      this.chooseOffset('Single')
      return true
    }
    if (this.activeId === 'offset' && !this.active) {
      const next = OFFSET_MODES[OFFSET_MODES.indexOf(this.offsetMode) + 1]
      if (next) this.chooseOffset(next)
      else this.activate('inset')
      return true
    }
    if (this.active || !this.#runner?.cycleMode()) return false
    if (this.activeId === 'guide') this.guideIndex = (this.guideIndex + 1) % GUIDE_MODES.length
    if (this.activeId === 'circle' || this.activeId === 'polygon')
      this.variantIndex =
        (this.variantIndex + 1) % (this.activeId === 'circle' ? 2 : POLYGON_SIDES.length)
    if (this.activeId === 'arc') this.centerArc = !this.centerArc
    this.hint = this.#runner.hint()
    this.#bump()
    return true
  }

  /** Activate a tool by id. Cancels any in-progress gesture first (FR-5). */
  activate(id: ToolId): void {
    this.#cancelGesture()
    this.guideIndex = 0
    this.variantIndex = 0
    const def = TOOLS[id]
    this.#runner = def ? makeRunner(def) : null
    if (id === 'arc' && this.centerArc) this.#runner?.cycleMode()
    if (id === 'offset') this.offsetMode = 'Connected'
    this.activeId = id
    this.numericBuffer = ''
    this.hint = this.#runner?.hint() ?? null
    this.#bump()
  }

  /** Keep completed polyline spans when moving straight into dimensioning. */
  prepareDimension(): void {
    if (this.activeId === 'line' && this.active) this.#dispatch({ type: 'enter' })
    this.deactivate()
  }

  /** Return to the inert select tool, cancelling any gesture. */
  deactivate(): void {
    this.#cancelGesture()
    this.#runner = null
    this.activeId = 'select'
    this.numericBuffer = ''
    this.hint = null
    this.#bump()
  }

  // --- Pointer ---------------------------------------------------------------

  pointerDown(screen: Vec2, mods: { shift: boolean; alt: boolean }): void {
    if (this.activeId === 'offset') return this.#offsetPointer(screen, true)
    if (!this.#runner) return
    this.#applyMods(mods)
    this.#linePress = this.activeId === 'line' ? screen : null
    this.#lastScreen = screen
    if (this.activeId === 'guide' && this.guideMode === 'parallel' && !this.active) {
      if (!this.#host.viewport.guidesVisible) return
      const pointer = screenToWorld(this.#host.viewport.transform, screen)
      let radius = 8 / this.#host.viewport.transform.scale
      let reference: { at: Vec2; guideDirection: Vec2; guideId: string } | undefined
      for (const { id, role, geometry } of this.#host.getSegments()) {
        if (role !== 'construction' || !isLine(geometry)) continue
        const hit = closestPoint(geometry, pointer)
        if (hit.distance > radius) continue
        radius = hit.distance
        reference = { guideId: id, at: hit.point, guideDirection: sub(geometry.b, geometry.a) }
      }
      if (reference) this.#dispatch({ type: 'down', ...reference })
      return
    }
    const { world, settled } = this.#resolve(screen)
    this.#cursor = world
    this.#dispatch({ type: 'down', at: world, ...this.#modifiers(), settled })
  }

  pointerMove(screen: Vec2, mods: { shift: boolean; alt: boolean }): void {
    if (this.activeId === 'offset') return this.#offsetPointer(screen, false)
    if (!this.#runner) return
    this.#applyMods(mods)
    this.#lastScreen = screen
    const { world, settled } = this.#resolve(screen)
    this.#cursor = world
    this.#dispatch({ type: 'move', at: world, ...this.#modifiers(), settled })
  }

  pointerUp(screen: Vec2, mods: { shift: boolean; alt: boolean }): void {
    if (!this.#runner) return
    this.#applyMods(mods)
    const { world, settled } = this.#resolve(screen)
    const press = this.#linePress
    this.#linePress = null
    // Ignore click jitter. A drag places the next polyline anchor.
    if (
      press &&
      this.activeId === 'line' &&
      this.active &&
      Math.hypot(screen.x - press.x, screen.y - press.y) >= 5
    ) {
      this.#lastScreen = screen
      this.#cursor = world
      this.#dispatch({ type: 'down', at: world, ...this.#modifiers(), settled })
      return
    }
    this.#dispatch({ type: 'up', at: world, ...this.#modifiers(), settled })
  }

  // --- Keyboard --------------------------------------------------------------

  /**
   * Handle a key press. Returns `true` when the tool layer consumed it, so the canvas
   * knows not to also act (e.g. so a numeric `-` does not zoom out). Single letters
   * activate tools; digits/comma/point feed numeric entry while a gesture is active;
   * Enter finishes (or applies a typed value); Esc cancels the gesture or the tool.
   */
  handleKeyDown(event: KeyboardEvent): boolean {
    if (isTyping(event.target)) return false
    if (event.key === 'Shift') {
      this.shift = true
      if (!event.repeat && this.activeId === 'measure') this.#refreshPreview()
    }
    if (event.key === 'Alt') this.alt = true
    if (event.metaKey || event.ctrlKey || event.altKey) return false

    const axis = event.key.toLowerCase()
    if (
      (axis === 'x' || axis === 'y') &&
      this.#runner &&
      ANGULAR_CONSTRAINT_TOOLS.has(this.#runner.id)
    ) {
      if (!event.repeat) {
        this.#axis = axis
        this.#refreshPreview()
      }
      return true
    }

    switch (event.key) {
      case 'Escape':
        if (this.numericBuffer !== '') {
          this.numericBuffer = ''
          return true
        }
        if (this.activeId === 'offset') {
          if (this.offsetPicked) this.#resetOffset()
          else this.deactivate()
          return true
        }
        if (this.active) {
          this.#dispatch({ type: 'escape' })
          return true
        }
        if (this.#runner || this.activeId === 'inset') {
          this.deactivate()
          return true
        }
        return false
      case 'Enter':
        if (this.activeId === 'offset') {
          this.#placeOffset()
          return true
        }
        if (!this.#runner) return false
        this.#commitNumericOrFinish()
        return true
      case 'Backspace':
        if (this.numericBuffer !== '') {
          this.numericBuffer = this.numericBuffer.slice(0, -1)
          return true
        }
        return false
    }

    const shortcut = SHORTCUTS[event.key.toLowerCase()]
    if (shortcut && event.key.length === 1 && !this.#typingNumber()) {
      // Re-pressing the active tool's key cycles its mode (arc construction, N-gon sides)
      // when no gesture is in progress; otherwise it (re)activates the tool.
      if (
        (shortcut === this.activeId || (shortcut === 'offset' && this.activeId === 'inset')) &&
        this.cycleConstruction()
      )
        return true
      this.activate(shortcut)
      return true
    }

    // Numeric entry only while a gesture is in progress, so digits/`-`/`.` otherwise
    // stay free for viewport shortcuts.
    if (this.activeId !== 'measure' && this.active && isNumericChar(event.key)) {
      this.numericBuffer += event.key
      return true
    }
    return false
  }

  handleKeyUp(event: KeyboardEvent): void {
    if (event.key === 'Shift') this.shift = false
    if (event.key === 'Alt') this.alt = false
    if (event.key.toLowerCase() === this.#axis) this.#axis = null
    this.#refreshPreview()
  }

  clearAxis(): void {
    this.#linePress = null
    if (!this.#axis) return
    this.#axis = null
    this.#refreshPreview()
  }

  #refreshPreview(): void {
    // Re-apply the (un)constrained rubber band without waiting for a pointer move.
    if (this.#runner && this.#lastScreen) {
      const { world, settled } = this.#resolve(this.#lastScreen)
      this.#cursor = world
      this.#dispatch({ type: 'move', at: world, ...this.#modifiers(), settled })
    }
  }

  // --- internals -------------------------------------------------------------

  #commitNumericOrFinish(): void {
    if (this.numericBuffer !== '') {
      const value = parseNumericEntry(this.numericBuffer, this.#host.viewport.unit)
      this.numericBuffer = ''
      if (value) {
        this.#dispatch({ type: 'numeric', value, ...this.#modifiers() })
        return
      }
    }
    this.#dispatch({ type: 'enter' })
  }

  #dispatch(input: ToolInput): void {
    if (!this.#runner) return
    const commit = this.#runner.reduce(input)
    this.#bump()
    if (commit && commit.length > 0) this.#commit(commit)
  }

  #commit(drafts: readonly SegmentDraft[]): void {
    // The border tool replaces the single border contour (v1): removing any existing
    // border segments and adding the new ones in one undo entry. A contour is closed on
    // itself, so it needs no junction welding.
    if (drafts.every((d) => d.role === 'border')) {
      const segments = segmentsFromDrafts(drafts, this.#host.getNodes())
      const existing = this.#host
        .getSegments()
        .filter((s) => s.role === 'border')
        .map((s) => s.id)
      this.#host.execute(
        withDraftConstraints(replaceSegments(existing, segments), drafts, segments),
      )
      return
    }
    // Weld the gesture into the network: coincident endpoints within it share a node, an endpoint
    // snapped onto an existing junction reuses that node id, and an endpoint that landed on
    // another segment's *interior* splits it into a real T-junction (F-013) — so a line drawn
    // onto the frame is genuinely joined to it, not a free end resting on top of it.
    this.#host.execute(
      addSegmentsWelded(
        { segments: this.#host.getSegments(), nodes: this.#host.getNodes() },
        drafts,
      ),
    )
  }

  /**
   * Directions of the document lines through the point the active span is measured from (the
   * gesture's last anchor). Shift then constrains parallel/perpendicular to those as well as to
   * the world axes, so a span drawn off an existing line can follow it. Empty with no gesture
   * in progress, or when the anchor sits on no line.
   */
  #refDirs(): readonly Vec2[] {
    const origin = this.#runner?.anchors().at(this.activeId === 'arc' && this.centerArc ? 0 : -1)
    if (!origin) return []
    const tolMm = REF_DIR_TOL_PX / this.#host.viewport.transform.scale
    return lineDirectionsAt(
      this.#host.getSegments().map((s) => s.geometry),
      origin,
      tolMm,
    )
  }

  /** The modifier/reference fields every pointer input carries. */
  #modifiers(): { shift: boolean; alt: boolean; refDirs: readonly Vec2[] } {
    return { shift: this.shift, alt: this.alt, refDirs: this.#refDirs() }
  }

  #resolve(screen: Vec2): { world: Vec2; settled: boolean } {
    const world = screenToWorld(this.#host.viewport.transform, screen)
    const placed = this.#runner?.anchors() ?? []
    const activeId = this.#runner?.id ?? 'line'
    // A held reading must not attract or constrain the next measurement.
    const anchors = activeId === 'measure' && placed.length === 2 ? [] : placed
    const constrain = this.#constraint(anchors, activeId)
    // Project before snapping so intersections are found along the locked axis.
    const project = (point: Vec2): Vec2 => {
      if (!this.#axis || !constrain) return point
      return this.#axis === 'x'
        ? { x: point.x, y: constrain.origin.y }
        : { x: constrain.origin.x, y: point.y }
    }
    const resolved = this.resolver(project(world), {
      toolId: activeId,
      anchors,
      constrain,
    })
    // Without a snap resolver, keep the preview and readout on the same constrained point.
    if (activeId === 'measure' && constrain && !resolved.settled && !this.#axis) {
      return {
        world: constrainAngle(constrain.origin, resolved.world, constrain.refDirs),
        settled: true,
      }
    }
    return { world: project(resolved.world), settled: !!this.#axis || (resolved.settled ?? false) }
  }

  /**
   * The angular constraint the resolver should snap along, or undefined. Only the tools whose
   * Shift locks the span's *direction* qualify — for a span tool Shift means "keep it square",
   * which is not a ray. Telling the resolver lets it put the endpoint where the locked ray crosses
   * a curve, instead of the tool rotating a freshly-snapped point back off that curve.
   */
  #constraint(
    anchors: readonly Vec2[],
    toolId: ToolId,
  ): { origin: Vec2; refDirs: readonly Vec2[] } | undefined {
    if ((!this.shift && !this.#axis) || !ANGULAR_CONSTRAINT_TOOLS.has(toolId)) return undefined
    const origin = anchors.at(toolId === 'arc' && this.centerArc ? 0 : -1)
    return origin ? { origin, refDirs: this.#refDirs() } : undefined
  }

  #cancelGesture(): void {
    this.#resetOffset()
    this.#axis = null
    this.#linePress = null
    if (this.#runner && this.#runner.isActive()) this.#runner.reduce({ type: 'escape' })
  }

  #applyMods(mods: { shift: boolean; alt: boolean }): void {
    this.shift = mods.shift
    this.alt = mods.alt
  }

  #typingNumber(): boolean {
    return this.numericBuffer !== ''
  }

  #bump(): void {
    this.#tick++
  }
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.isContentEditable ||
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT'
  )
}
