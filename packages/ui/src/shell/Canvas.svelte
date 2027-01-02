<script lang="ts">
  import {
    pieceKey,
    screenToWorld,
    worldToScreen,
    type CutContour,
    type Diagnostic,
    type LabelPlacement,
    type Piece,
    type PreviewShape,
    type ResolvedSun,
  } from '@vitrum/core'
  import type { BBox, Vec2 } from '@vitrum/geometry'
  import { vec2 } from '@vitrum/geometry'
  import type { Glass, GlassId, PieceId, ReinforcementBar, Segment } from '@vitrum/model'
  import DimensionOverlay from './DimensionOverlay.svelte'
  import ConstraintOverlay from './ConstraintOverlay.svelte'
  import ConstraintControls from './ConstraintControls.svelte'
  import Camera from 'lucide-svelte/icons/camera'
  import { onMount } from 'svelte'

  import {
    RULER_SIZE,
    drawContent,
    drawCutContours,
    drawDiagnostics,
    drawBomHighlight,
    drawGlassFills,
    drawGrid,
    drawNumbers,
    drawOverlay,
    drawPanelFrame,
    drawPieceFills,
    drawPieceHighlight,
    drawPieceSelection,
    drawPrintTiles,
    drawReinforcements,
    drawRuler,
    drawSnapMarker,
    drawSymmetryAxes,
    drawSymmetryDomain,
    drawToolPreview,
    drawViolations,
    fillBackground,
    prepareContext,
    readCanvasPalette,
    type CanvasPalette,
    type PrintTileOverlay,
    type TechniqueRender,
    type ViolationMarker,
  } from '../canvas/render'
  import { drawConstraintHighlight, drawEditLayer } from '../canvas/selectionRender'
  import type { ViewportController } from '../canvas/viewport.svelte'
  import type { ToolController } from '../tools/controller.svelte'
  import type { EditController } from '../tools/edit.svelte'
  import type { PaintController } from '../tools/paint.svelte'
  import type { ReinforcementController } from '../tools/reinforcement.svelte'
  import type { SelectionController } from '../tools/selection.svelte'
  import type { SnapController } from '../tools/snap.svelte'
  import type { ReferenceController } from '../reference/controller.svelte'
  import type { RenderLayer, ResolveSource } from '../reference/gl'
  import GlassRenderLayer from '../render/GlassRenderLayer.svelte'
  import type { TextureTransform } from '../render/glass-gl'
  import LightLayer from '../light/LightLayer.svelte'

  import ReferenceUnderlay from './ReferenceUnderlay.svelte'

  interface Props {
    viewport: ViewportController
    /** Reference-image underlay layers to draw beneath the content (F-051). */
    placement?: ReferenceController
    referenceLayers?: readonly RenderLayer[]
    /** Resolve a reference layer's decoded texture source (F-051). */
    resolveReferenceSource?: ResolveSource
    /** Bumped when a reference texture source decodes, to force an underlay redraw (F-051). */
    referenceVersion?: number
    /** The lead-line network to render. Empty until a document is loaded. */
    segments?: readonly Segment[]
    /** Derived, read-only symmetry replicas to render as live linework (F-052). */
    replicaSegments?: readonly Segment[]
    /** Symmetry axis/spoke guides to overlay (F-052). Empty ⇒ none drawn. */
    symmetryAxes?: readonly { a: { x: number; y: number }; b: { x: number; y: number } }[]
    /** Symmetry center for the guide overlay (F-052). */
    symmetryCenter?: { x: number; y: number } | null
    /** Source fundamental domain to shade (F-052): `{ start, span }` radians, or `null` for none. */
    symmetryDomain?: { start: number; span: number } | null
    /** Live tool preview mirrored into the replica sectors (F-052), drawn faintly. */
    previewReplicaShapes?: readonly PreviewShape[]
    /** World bounds for zoom-to-fit; `null` frames the default panel region. */
    bounds?: BBox | null
    /** The panel rectangle to frame the drawing with (F-058). `null` ⇒ no frame is drawn. */
    panelRect?: BBox | null
    /**
     * How far inside the finished panel the drawn border belongs, in mm (F-033): the perimeter came
     * allowance. Drawn as the dotted centreline target inside the frame. `0` ⇒ only the frame.
     */
    panelInsetMm?: number
    /** The drawing-tool controller (F-011). Absent ⇒ canvas is view-only. */
    tools?: ToolController
    /** The snapping controller (F-012). Absent ⇒ no snap markers. */
    snap?: SnapController
    /** The selection/editing controller (F-013). Drives the inert `select` tool. */
    edit?: EditController
    /** The selection model (F-013), for highlighting selected segments. */
    selection?: SelectionController
    /** The paint / piece-select controller (F-023). Absent ⇒ no painting. */
    paint?: PaintController
    /** Whether the coloured-glass panel render is on (F-023, on by default). */
    showGlass?: boolean
    /** Effective glass per piece, keyed by content id (F-023). */
    glassAssignments?: ReadonlyMap<PieceId, GlassId>
    /** The project's glass catalog, for fill colours (F-023). */
    glasses?: Readonly<Record<GlassId, Glass>>
    /** Content ids of pieces selected in piece-select mode (F-023). */
    selectedPieces?: ReadonlySet<PieceId>
    /** Detected pieces to overlay (F-020 dev visualization). Empty ⇒ nothing drawn. */
    pieces?: readonly Piece[]
    /** Network diagnostics to mark (F-020). */
    diagnostics?: readonly Diagnostic[]
    /** Whether the piece overlay is on (F-020 dev toggle). */
    showPieces?: boolean
    /** Id of the piece under the cursor, for hover highlight (F-020). */
    hoveredPieceId?: string | null
    /** Technique styling for the network (F-021). Absent ⇒ plain ink lines. */
    technique?: TechniqueRender
    /** Technique-derived cut contours to overlay (F-021 dev toggle). */
    cutContours?: readonly CutContour[]
    /** Whether the cut-contour overlay is on (F-021 dev toggle). */
    showCuts?: boolean
    /** DRC violation markers to draw on the overlay (F-030). */
    violations?: readonly ViolationMarker[]
    /** The selected violation's key, ringed on the canvas (F-030). */
    selectedViolationKey?: string | null
    /** Reinforcement bars to draw (F-032). */
    reinforcements?: readonly ReinforcementBar[]
    /** The reinforcement-bar controller (F-032). Absent ⇒ bars are view-only. */
    reinforce?: ReinforcementController
    /** Cartoon view mode (F-040): a white sheet with line work + numbers, no colour fills. */
    inactive?: boolean
    onDrawShortcut?: () => void
    cartoon?: boolean
    /** Whether to overlay piece numbers in the coloured view (F-040). Always on in cartoon. */
    showNumbers?: boolean
    /** Effective piece number per content id (F-040). */
    numberLabels?: ReadonlyMap<PieceId, string>
    /** Label placement (pole of inaccessibility + radius) per content id (F-040). */
    numberPlacements?: ReadonlyMap<PieceId, LabelPlacement>
    /** 1:1 print page grid to preview on the canvas (F-041). Empty ⇒ no preview. */
    printTiles?: readonly PrintTileOverlay[]
    /** Piece display ids to highlight for a picked BOM line item (F-042 traceability). */
    bomHighlightPieces?: ReadonlySet<string>
    /** Segment ids to highlight for a picked BOM line item (F-042 traceability). */
    bomHighlightSegments?: ReadonlySet<string>
    /** Register a PNG-snapshot getter with the shell (F-043 snapshot button). */
    snapshotRegister?: (getter: () => Promise<Uint8Array | null>) => void
    /** Whether the realistic WebGL render (F-053) is showing (the `render` view mode). */
    renderMode?: boolean
    /** The realistic-render backlight (F-053): intensity + warmth. */
    backlight?: { intensity: number; warmth: number }
    /** A piece's per-piece texture placement (F-053), else identity. */
    textureTransformFor?: (piece: Piece) => TextureTransform
    /** Whether the sunlight simulation (F-054) is showing (the `light` view mode). */
    lightMode?: boolean
    /** The resolved sun for the light view (F-054). */
    sun?: ResolvedSun
    projection?: 'Panel' | 'Wall' | 'Floor'
    /** Whether glass surface textures show in the light view (F-054). */
    lightTextures?: boolean
    /** Whether the photo-grain overlay is on in the light view (F-054). */
    photoGrain?: boolean
    /** Capture a PNG photo of the lit stage (F-054 FR-6). Absent ⇒ no capture button. */
    onCapturePhoto?: () => void
  }

  let {
    viewport,
    placement,
    referenceLayers = [],
    resolveReferenceSource = () => undefined,
    referenceVersion = 0,
    segments = [],
    replicaSegments = [],
    symmetryAxes = [],
    symmetryCenter = null,
    symmetryDomain = null,
    previewReplicaShapes = [],
    bounds = null,
    panelRect = null,
    panelInsetMm = 0,
    tools,
    snap,
    edit,
    selection,
    paint,
    showGlass = true,
    glassAssignments,
    glasses = {},
    selectedPieces,
    pieces = [],
    diagnostics = [],
    showPieces = false,
    hoveredPieceId = null,
    technique,
    cutContours = [],
    showCuts = false,
    violations = [],
    selectedViolationKey = null,
    reinforcements = [],
    reinforce,
    inactive = false,
    onDrawShortcut,
    cartoon = false,
    showNumbers = false,
    numberLabels,
    numberPlacements,
    printTiles = [],
    bomHighlightPieces,
    bomHighlightSegments,
    snapshotRegister,
    renderMode = false,
    backlight = { intensity: 1, warmth: 0 },
    textureTransformFor = () => IDENTITY_TEXTURE,
    lightMode = false,
    sun,
    projection = 'Panel',
    lightTextures = true,
    photoGrain = false,
    onCapturePhoto,
  }: Props = $props()

  /** The identity per-piece texture placement, shared to avoid per-frame allocation. */
  const IDENTITY_TEXTURE: TextureTransform = {
    rotationDeg: 0,
    offsetXmm: 0,
    offsetYmm: 0,
    scale: 1,
  }

  /** A neutral resolved sun for the light layer when none is supplied (isolation tests). */
  const DEFAULT_SUN: ResolvedSun = {
    azimuthDeg: 0,
    elevationDeg: 45,
    aboveHorizon: true,
    frontFactor: 1,
    inPlaneX: 0,
    inPlaneY: 0.6,
    frontal: true,
    color: { r: 1, g: 0.95, b: 0.85 },
    intensity: 1,
    temperatureK: 5500,
    haloIntensity: 0.6,
    haloConcentration: 0.5,
  }

  // Hand the snapshot getter to the shell once mounted (F-043); the getter reads the live canvas.
  $effect(() => {
    snapshotRegister?.(toPngBytes)
  })

  /** Resolve a piece's effective glass id from the assignment map (F-023). */
  function glassFor(piece: Piece): GlassId | undefined {
    return glassAssignments?.get(pieceKey(piece))
  }

  /** Shared empty set for the BOM highlight (F-042) when one axis is unset — avoids per-frame allocs. */
  const EMPTY_SET: ReadonlySet<string> = new Set()

  /** Resolve a piece's effective number (F-040). */
  function numberFor(piece: Piece): string | undefined {
    return numberLabels?.get(pieceKey(piece))
  }
  /** Resolve a piece's label placement (F-040). */
  function placementFor(piece: Piece): LabelPlacement | undefined {
    return numberPlacements?.get(pieceKey(piece))
  }

  /** Derived, read-only presentation views (cartoon F-040, light F-054): no editing interactions. */
  function readOnlyView(): boolean {
    return inactive || cartoon || lightMode
  }

  /** True when the paint or piece-select layer (F-023) is driving. Inert in read-only views. */
  function painting(): boolean {
    return !readOnlyView() && !!paint && paint.active
  }

  /** True when the reinforcement-bar layer (F-032) is driving. Inert in read-only views. */
  function placingBar(): boolean {
    return !readOnlyView() && !!reinforce && reinforce.active
  }

  /** True when a drawing tool is active. Inert in read-only views. */
  function drawing(): boolean {
    return !readOnlyView() && !!tools && tools.activeId !== 'select'
  }

  /** True when the inert select tool is active, editing is wired in, and paint/bars are off. */
  function editing(): boolean {
    return (
      !readOnlyView() &&
      !!edit &&
      !!selection &&
      !painting() &&
      !placingBar() &&
      (!tools || tools.activeId === 'select')
    )
  }

  let stackEl: HTMLDivElement
  // Keep the photo above the fills and below the network, without exporting it.
  const splitFills = $derived(
    !cartoon && !lightMode && !renderMode && referenceLayers.some((l) => l.visible),
  )
  let fillCanvas = $state<HTMLCanvasElement>()
  let gridCanvas: HTMLCanvasElement
  let contentCanvas: HTMLCanvasElement
  let overlayCanvas: HTMLCanvasElement
  let rulerTopCanvas: HTMLCanvasElement
  let rulerLeftCanvas: HTMLCanvasElement

  let palette: CanvasPalette | null = null

  /**
   * Rasterise the rendered design to PNG bytes for the F-043 snapshot button. Composites the
   * document content layer (glass, lead, numbers — not the selection/cursor overlay or grid) onto a
   * white ground, so the snapshot is the design as drawn. In the realistic render view (F-053) the
   * WebGL glass layer is composited first (it, not the 2D content layer, carries the render — the
   * WebGL context keeps its drawing buffer for exactly this readback). Resolves null when the canvas
   * or `toBlob`/2D context is unavailable (e.g. jsdom).
   */
  export async function toPngBytes(): Promise<Uint8Array | null> {
    if (typeof document === 'undefined' || !contentCanvas) return null
    const out = document.createElement('canvas')
    out.width = contentCanvas.width
    out.height = contentCanvas.height
    const ctx = out.getContext('2d')
    if (!ctx || typeof out.toBlob !== 'function') return null
    // The light view is a dark stage, so the snapshot grounds on the dark stage token; other views
    // on paper. Snapshot chrome, hence token-sourced (CLAUDE.md canvas boundary rule).
    const ground = palette ?? readCanvasPalette(stackEl)
    ctx.fillStyle = lightMode ? ground.snapshotGroundDark : ground.snapshotGround
    ctx.fillRect(0, 0, out.width, out.height)
    if (lightMode) {
      const gl = stackEl?.querySelector('canvas.light-render') as HTMLCanvasElement | null
      if (gl) ctx.drawImage(gl, 0, 0, out.width, out.height)
    } else if (renderMode) {
      const gl = stackEl?.querySelector('canvas.glass-render') as HTMLCanvasElement | null
      if (gl) ctx.drawImage(gl, 0, 0, out.width, out.height)
    }
    if (splitFills && fillCanvas) ctx.drawImage(fillCanvas, 0, 0)
    ctx.drawImage(contentCanvas, 0, 0)
    const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png'))
    if (!blob) return null
    return new Uint8Array(await blob.arrayBuffer())
  }

  // Per-layer dirty flags coalesced into a single rAF so a burst of pointer/wheel events
  // paints at most once per frame (FR-4). Overlays live on their own layer, so moving the
  // cursor never redraws the grid or content.
  const dirty = { grid: false, content: false, overlay: false, rulers: false }
  let frame = 0

  function schedule(...layers: (keyof typeof dirty)[]): void {
    for (const layer of layers) dirty[layer] = true
    if (frame || typeof requestAnimationFrame === 'undefined') return
    frame = requestAnimationFrame(flush)
  }

  function flush(): void {
    frame = 0
    if (!palette) return
    const size = viewport.size
    const dpr = viewport.devicePixelRatio

    if (dirty.grid) {
      const ctx = prepareContext(gridCanvas, size, dpr)
      if (viewport.gridVisible) drawGrid(ctx, viewport.transform, size, palette)
      dirty.grid = false
    }
    // The WebGL presentation views (F-053 render, F-054 light) draw their content on the GL layer
    // below; the 2D content layer stays clear.
    const glPresentation = renderMode || lightMode
    if (dirty.content) {
      const ctx = prepareContext(contentCanvas, size, dpr)
      if (glPresentation) {
        // The realistic render (F-053) / light stage (F-054) draws glass + came on the WebGL layer
        // below; the 2D content layer stays clear (prepareContext cleared it).
      } else if (cartoon) {
        // A monochrome workshop sheet: white ground, black line work, numbers — no colour fills.
        fillBackground(ctx, size, palette.rulerBg)
        drawContent(ctx, viewport.transform, size, segments, palette)
      } else {
        const fills = splitFills && fillCanvas ? prepareContext(fillCanvas, size, dpr) : ctx
        if (showGlass) {
          drawGlassFills(fills, viewport.transform, size, pieces, glassFor, glasses, palette)
        }
        if (showPieces) drawPieceFills(fills, viewport.transform, size, pieces, palette)
        drawContent(ctx, viewport.transform, size, segments, palette, technique)
        if (showCuts) drawCutContours(ctx, viewport.transform, cutContours, palette)
      }
      // Derived symmetry replicas (F-052): read-only linework, styled like the source. The WebGL
      // presentation views draw replica glass + came on the GL layer instead, so skip the 2D content.
      if (!glPresentation && replicaSegments.length > 0) {
        drawContent(
          ctx,
          viewport.transform,
          size,
          replicaSegments,
          palette,
          cartoon ? undefined : technique,
        )
      }
      if (!glPresentation && (reinforcements.length > 0 || placingBar())) {
        drawReinforcements(
          ctx,
          viewport.transform,
          reinforcements,
          reinforce?.selectedId ?? null,
          reinforce?.placement ?? null,
          palette,
        )
      }
      // Numbers overlay: always in the cartoon, on demand in the coloured view (F-040); off in the
      // WebGL presentation views.
      if (!glPresentation && (cartoon || showNumbers)) {
        drawNumbers(ctx, viewport.transform, size, pieces, numberFor, placementFor, palette)
      }
      dirty.content = false
    }
    if (dirty.overlay) {
      const ctx = prepareContext(overlayCanvas, size, dpr)
      // The light view (F-054) is a clean presentation stage: no cursor / selection / marker overlays
      // (the context is cleared by prepareContext above, so nothing draws).
      if (!lightMode) {
        // The panel rectangle (F-058) first, so every other marker sits on top of the frame. It
        // lives on the overlay — chrome, like the symmetry axes and snap markers — which also keeps
        // it out of the F-043 PNG snapshot, since it is an affordance and not drawn glass.
        drawPanelFrame(ctx, viewport.transform, panelRect, palette, panelInsetMm)
        drawOverlay(ctx, size, viewport.cursorScreen, palette)
        if (painting() && selectedPieces) {
          drawPieceSelection(ctx, viewport.transform, pieces, selectedPieces, palette)
        }
        if (showPieces || painting()) {
          drawPieceHighlight(ctx, viewport.transform, pieces, hoveredPieceId, palette)
        }
        if (showPieces) drawDiagnostics(ctx, viewport.transform, diagnostics, palette)
        if (bomHighlightPieces || bomHighlightSegments) {
          drawBomHighlight(
            ctx,
            viewport.transform,
            pieces,
            bomHighlightPieces ?? EMPTY_SET,
            segments,
            bomHighlightSegments ?? EMPTY_SET,
            palette,
          )
        }
        drawViolations(ctx, viewport.transform, violations, selectedViolationKey, palette)
        if (symmetryCenter && symmetryDomain) {
          drawSymmetryDomain(
            ctx,
            viewport.transform,
            size,
            symmetryCenter,
            symmetryDomain.start,
            symmetryDomain.span,
            palette,
          )
        }
        if (symmetryAxes.length > 0 && symmetryCenter) {
          drawSymmetryAxes(ctx, viewport.transform, symmetryAxes, symmetryCenter, palette)
        }
        if (printTiles.length > 0) drawPrintTiles(ctx, viewport.transform, printTiles, palette)
        if (tools) drawToolPreview(ctx, viewport.transform, tools.previewShapes, palette)
        if (previewReplicaShapes.length > 0) {
          drawToolPreview(ctx, viewport.transform, previewReplicaShapes, palette, 0.5)
        }
        if (snap) drawSnapMarker(ctx, viewport.transform, snap.hit, palette)
        if (edit && selection && editing()) {
          const selected = segments.filter((s) => selection!.has(s.id))
          const preview = edit.preview
          const locked = edit.lockedGeometry.filter((s) => !selection!.has(s.id))
          if (locked.length)
            drawConstraintHighlight(
              ctx,
              viewport.transform,
              { segments: locked, locations: [] },
              palette,
              'constrained',
            )
          drawEditLayer(
            ctx,
            viewport.transform,
            {
              selected,
              nodeMarkers: edit.nodeMarkers,
              constraintMarkers: edit.constraintMarkers,
              bezierHandles: edit.bezierHandles,
              handles: edit.handles,
              bbox: edit.selectionBBox,
              marquee: edit.marquee,
              preview: preview
                ? {
                    transform: preview.transform,
                    segments: segments.filter((s) => preview.ids.includes(s.id)),
                  }
                : null,
            },
            palette,
          )
        }
      }
      if (edit && editing()) {
        for (const row of edit.blockedRows)
          drawConstraintHighlight(ctx, viewport.transform, row, palette)
      }
      if (edit?.inspected) drawConstraintHighlight(ctx, viewport.transform, edit.inspected, palette)
      dirty.overlay = false
    }
    if (dirty.rulers) {
      const top = prepareContext(rulerTopCanvas, { width: size.width, height: RULER_SIZE }, dpr)
      drawRuler(
        top,
        'x',
        viewport.rulerTransform,
        size.width,
        viewport.unit,
        viewport.cursorScreen,
        palette,
      )
      const left = prepareContext(rulerLeftCanvas, { width: RULER_SIZE, height: size.height }, dpr)
      drawRuler(
        left,
        'y',
        viewport.rulerTransform,
        size.height,
        viewport.unit,
        viewport.cursorScreen,
        palette,
      )
      dirty.rulers = false
    }
  }

  // Reactive redraw triggers: each effect reads the state it depends on (so Svelte tracks
  // it) then marks the affected layers dirty. The actual paint is deferred to `flush`.
  $effect(() => {
    // grid + content follow the transform, size and grid toggle
    void viewport.transform
    void viewport.width
    void viewport.height
    void fillCanvas
    void viewport.gridVisible
    void segments
    void replicaSegments
    void pieces
    void showPieces
    void showGlass
    void glassAssignments
    void glasses
    void technique
    void cutContours
    void showCuts
    void reinforcements
    void reinforce?.selectedId
    void reinforce?.placement
    void cartoon
    void showNumbers
    void numberLabels
    void numberPlacements
    void renderMode
    void lightMode
    schedule('grid', 'content', 'rulers')
  })
  $effect(() => {
    void viewport.cursorScreen
    void viewport.rulerTransform
    void viewport.unit
    void viewport.transform
    void tools?.previewShapes
    void tools?.activeId
    void snap?.hit
    void selection?.selected
    void edit?.marquee
    void edit?.preview
    void edit?.selectionBBox
    void edit?.handles
    void edit?.lockedGeometry
    void edit?.blockedRows
    void edit?.inspected
    void edit?.constraintMarkers
    void edit?.nodeMarkers
    void edit?.bezierHandles
    void segments
    void pieces
    void diagnostics
    void showPieces
    void hoveredPieceId
    void paint?.mode
    void selectedPieces?.size
    void violations
    void selectedViolationKey
    void symmetryAxes
    void symmetryCenter
    void symmetryDomain
    void previewReplicaShapes
    void panelRect
    void panelInsetMm
    void printTiles
    void bomHighlightPieces?.size
    void bomHighlightSegments?.size
    schedule('overlay', 'rulers')
  })

  onMount(() => {
    palette = readCanvasPalette(stackEl)

    const measure = () => {
      const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1
      viewport.resize(stackEl.clientWidth, stackEl.clientHeight, dpr)
      schedule('grid', 'content', 'overlay', 'rulers')
    }
    measure()

    let observer: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure)
      observer.observe(stackEl)
    }
    window.addEventListener('resize', measure)

    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
      if (frame) cancelAnimationFrame(frame)
    }
  })

  // --- Interaction -----------------------------------------------------------

  let imageDrag = $state<{ pointer: number; controller: ReferenceController } | null>(null)
  const overImage = $derived(!!viewport.cursorWorld && placement?.canMoveAt(viewport.cursorWorld))
  function cancelImageDrag() {
    imageDrag?.controller.cancelMove()
    imageDrag = null
  }

  let panning = $state(false)
  let spaceDown = $state(false)
  let tapPending = false
  let pointerButton: Element | null = null
  let originPointer: number | null = null
  let candidate = $state<Vec2 | null>(null)
  const marker = $derived.by(() => {
    const at = candidate ?? viewport.measurementOrigin
    return at ? worldToScreen(viewport.transform, at) : null
  })

  function measurementPoint(point: Vec2) {
    const world = screenToWorld(viewport.transform, point)
    return snap?.resolver(world, { toolId: 'guide', anchors: [] }).world ?? world
  }

  function beginOrigin(event: PointerEvent) {
    if (event.button !== 0 || originPointer !== null) return
    originPointer = event.pointerId
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    event.preventDefault()
  }

  function moveOrigin(event: PointerEvent) {
    if (event.pointerId !== originPointer) return
    const p = localPoint(event)
    if (p.x < 0 || p.y < 0 || p.x >= viewport.width || p.y >= viewport.height) {
      candidate = null
      handlePointerLeave()
      return
    }
    viewport.setCursor(p)
    updateSnap(event)
    candidate = measurementPoint(p)
  }

  function cancelOrigin() {
    if (originPointer === null) return
    originPointer = null
    candidate = null
    handlePointerLeave()
  }

  function finishOrigin(event: PointerEvent) {
    if (event.pointerId !== originPointer) return
    moveOrigin(event)
    if (!candidate) return cancelOrigin()
    viewport.measurementOrigin = candidate
    originPointer = null
    candidate = null
    stackEl.focus({ preventScroll: true })
  }

  function resetOrigin() {
    cancelOrigin()
    viewport.measurementOrigin = null
  }

  function loseFocus() {
    spaceDown = tapPending = panning = false
    lastPointer = null
    cancelOrigin()
    cancelImageDrag()
    tools?.clearAxis()
  }
  let lastPointer: { x: number; y: number } | null = null

  function localPoint(event: PointerEvent | MouseEvent) {
    const rect = stackEl.getBoundingClientRect()
    return vec2(event.clientX - rect.left, event.clientY - rect.top)
  }

  function mods(event: PointerEvent | MouseEvent) {
    return { shift: event.shiftKey, alt: event.altKey }
  }

  // Feed the snap engine the pointer device (8 px mouse / 12 px pen-touch radius) and the
  // master temporary-disable modifier (FR-3): holding Ctrl/Cmd suspends snapping while drawn.
  function updateSnap(event: PointerEvent) {
    snap?.setPointer(event.pointerType, event.ctrlKey || event.metaKey)
  }

  function handlePointerDown(event: PointerEvent) {
    if (event.target instanceof Element && event.target.closest('[role="toolbar"]')) return
    // preventDefault below suppresses native focus transfer. Otherwise Enter
    // clicks the last toolbar button and restarts the in-progress gesture.
    if (event.button === 0) stackEl.focus({ preventScroll: true })
    if (event.button === 1 || spaceDown) {
      tapPending = false
      snap?.clear()
      panning = true
      lastPointer = { x: event.clientX, y: event.clientY }
      stackEl.setPointerCapture(event.pointerId)
      event.preventDefault()
      return
    }
    // Left button with the reinforcement layer active (F-032) places/selects bars.
    if (event.button === 0 && placingBar()) {
      reinforce!.pointerDown(localPoint(event))
      event.preventDefault()
      return
    }
    // Left button with the paint / piece-select layer active (F-023) assigns glass.
    if (event.button === 0 && painting()) {
      paint!.pointerDown(localPoint(event), mods(event))
      event.preventDefault()
      return
    }
    // Left button with a drawing tool active starts/continues a drawing gesture.
    if (event.button === 0 && drawing()) {
      updateSnap(event)
      if (tools!.activeId === 'line') stackEl.setPointerCapture(event.pointerId)
      tools!.pointerDown(localPoint(event), mods(event))
      event.preventDefault()
      return
    }
    if (event.button === 0 && placement) {
      const world = screenToWorld(viewport.transform, localPoint(event))
      if (placement.canMoveAt(world)) {
        placement.beginMove(world)
        imageDrag = { pointer: event.pointerId, controller: placement }
        stackEl.setPointerCapture(event.pointerId)
        event.preventDefault()
        return
      }
    }
    // Left button in select mode drives selection / editing (F-013).
    if (event.button === 0 && editing()) {
      updateSnap(event)
      edit!.pointerDown(localPoint(event), {
        ...mods(event),
        shift: event.shiftKey || event.ctrlKey || event.metaKey,
      })
      if (edit!.nodePressed) stackEl.setPointerCapture(event.pointerId)
      event.preventDefault()
    }
  }

  function handlePointerMove(event: PointerEvent) {
    if (event.target instanceof Element && event.target.closest('[role="toolbar"]')) return
    const point = localPoint(event)
    viewport.setCursor(point)
    // Remember mouse focus before keydown changes :focus-visible. A tabbed-to
    // button still owns Space, even when the pointer rests over the canvas.
    pointerButton = document.activeElement?.matches('button:not(:focus-visible)')
      ? document.activeElement
      : null
    if (panning && lastPointer) {
      viewport.pan(event.clientX - lastPointer.x, event.clientY - lastPointer.y)
      lastPointer = { x: event.clientX, y: event.clientY }
      return
    }
    if (imageDrag?.pointer === event.pointerId) {
      imageDrag.controller.previewMove(screenToWorld(viewport.transform, point))
      return
    }
    if (!drawing() || tools?.activeId === 'offset' || tools?.activeId === 'inset') snap?.clear()
    if (placingBar()) {
      reinforce!.pointerMove(point)
    } else if (painting()) {
      paint!.pointerMove(point)
    } else if (drawing()) {
      updateSnap(event)
      tools!.pointerMove(point, mods(event))
    } else if (editing()) {
      updateSnap(event)
      edit!.pointerMove(point, mods(event))
    }
  }

  function handlePointerUp(event: PointerEvent) {
    if (event.target instanceof Element && event.target.closest('[role="toolbar"]')) return
    if (imageDrag?.pointer === event.pointerId) {
      imageDrag.controller.previewMove(screenToWorld(viewport.transform, localPoint(event)))
      imageDrag.controller.finishMove()
      imageDrag = null
      return
    }
    if (!panning && event.button === 0) {
      if (placingBar()) {
        reinforce!.pointerUp()
      } else if (painting()) {
        paint!.pointerUp()
      } else if (drawing()) {
        updateSnap(event)
        tools!.pointerUp(localPoint(event), mods(event))
      } else if (editing()) {
        updateSnap(event)
        edit!.pointerUp(localPoint(event), mods(event))
      }
    }
    endPan(event)
  }

  function endPan(event: PointerEvent) {
    if (!panning) return
    panning = false
    lastPointer = null
    if (stackEl.hasPointerCapture(event.pointerId)) stackEl.releasePointerCapture(event.pointerId)
  }

  function handlePointerLeave() {
    if (edit) edit.hover = null
    pointerButton = null
    viewport.setCursor(null)
    snap?.clear()
  }

  function handleWheel(event: WheelEvent) {
    tapPending = false
    snap?.clear()
    event.preventDefault()
    const rect = stackEl.getBoundingClientRect()
    const anchor = vec2(event.clientX - rect.left, event.clientY - rect.top)
    viewport.setCursor(anchor)
    if (event.ctrlKey || event.metaKey) {
      // Ctrl/Cmd-scroll and trackpad pinch (which browsers report as ctrl+wheel) zoom,
      // anchored under the cursor (FR-2). The exponential keeps zoom speed uniform.
      viewport.zoomAt(Math.exp(-event.deltaY * 0.0015), anchor)
    } else {
      // Two-finger trackpad scroll pans.
      viewport.pan(-event.deltaX, -event.deltaY)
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

  function handleDblClick(event: MouseEvent) {
    if (event.target instanceof Element && event.target.closest('[role="toolbar"]')) return
    if (placement?.canMoveAt(screenToWorld(viewport.transform, localPoint(event)))) return
    // Double-click finishes a polyline chain (the second click already placed the point).
    if (drawing()) {
      tools!.handleKeyDown(new KeyboardEvent('keydown', { key: 'Enter' }))
      event.preventDefault()
      return
    }
    // In select mode, double-click a segment to insert a node (split, F-013).
    if (editing()) {
      edit!.doubleClick(localPoint(event))
      event.preventDefault()
    }
  }

  function handleWindowKeyDown(event: KeyboardEvent) {
    if (
      inactive ||
      event.defaultPrevented ||
      isTyping(event.target) ||
      document.querySelector('[role="dialog"]')
    )
      return
    if (
      event.target instanceof HTMLElement &&
      event.target.closest('button,a,[role=tab]') &&
      !(event.code === 'Space' && event.target === pointerButton && viewport.cursorScreen) &&
      [' ', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)
    )
      return
    if (imageDrag && event.key === 'Escape') {
      cancelImageDrag()
      event.preventDefault()
      return
    }
    if (originPointer !== null && event.key === 'Escape') {
      cancelOrigin()
      event.preventDefault()
      return
    }
    if (event.code === 'Space' && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault()
      if (event.repeat || spaceDown || originPointer !== null) return
      stackEl.focus({ preventScroll: true })
      if (event.shiftKey) resetOrigin()
      else {
        spaceDown = true
        tapPending = !panning && !!viewport.cursorScreen
      }
      return
    }
    // Read-only views (cartoon F-040, light F-054): only pan/zoom keys below apply, no tool/edit keys.
    if (!readOnlyView()) {
      // The reinforcement layer (F-032) gets first refusal while active (Delete/Esc on a bar).
      if (placingBar() && reinforce!.handleKeyDown(event)) {
        event.preventDefault()
        return
      }
      if (
        edit &&
        tools &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        event.key.toLowerCase() === 'd'
      ) {
        tools.prepareDimension()
        onDrawShortcut?.()
        edit.chooseDimension()
        event.preventDefault()
        return
      }
      // The tool layer gets first refusal (single-key activation, numeric entry, Esc/Enter).
      if (tools && tools.handleKeyDown(event)) {
        if (
          tools.activeId !== 'select' &&
          event.key.length === 1 &&
          /^[lacbrpgmo]$/i.test(event.key)
        ) {
          onDrawShortcut?.()
          stackEl.focus({ preventScroll: true })
        }
        event.preventDefault()
        return
      }
      // In select mode, the edit layer handles delete / nudge / duplicate / select-all / Esc.
      if (editing() && edit!.handleKeyDown(event)) {
        event.preventDefault()
        return
      }
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return
    switch (event.key) {
      case 'f':
      case 'F':
        viewport.zoomToFit(bounds)
        event.preventDefault()
        break
      case '+':
      case '=':
        viewport.zoomIn(viewport.cursorScreen ?? undefined)
        event.preventDefault()
        break
      case '-':
      case '_':
        viewport.zoomOut(viewport.cursorScreen ?? undefined)
        event.preventDefault()
        break
      case '1':
        viewport.zoomToActualSize()
        event.preventDefault()
        break
    }
  }

  function handleWindowKeyUp(event: KeyboardEvent) {
    if (event.code === 'Space') {
      if (
        tapPending &&
        viewport.cursorScreen &&
        !inactive &&
        !document.querySelector('[role="dialog"]')
      ) {
        viewport.measurementOrigin = snap?.hit?.world ?? measurementPoint(viewport.cursorScreen)
      }
      spaceDown = tapPending = false
    }
    tools?.handleKeyUp(event)
  }
</script>

<svelte:window onkeydown={handleWindowKeyDown} onkeyup={handleWindowKeyUp} onblur={loseFocus} />

<main class="canvas" aria-label="Design canvas">
  <div class="frame" style="--ruler:{RULER_SIZE}px">
    <button
      type="button"
      class="corner"
      class:relative={!!viewport.measurementOrigin}
      aria-label="Ruler origin"
      title="Drag to set zero · Double-click to reset · Space sets zero, Shift+Space resets"
      disabled={inactive}
      onpointerdown={beginOrigin}
      onpointermove={moveOrigin}
      onpointerup={finishOrigin}
      onlostpointercapture={cancelOrigin}
      onpointercancel={cancelOrigin}
      ondblclick={resetOrigin}
      onclick={(e) => {
        if (e.detail === 0) resetOrigin()
      }}>{viewport.unit}</button
    >
    <canvas class="ruler ruler-top" bind:this={rulerTopCanvas}></canvas>
    <canvas class="ruler ruler-left" bind:this={rulerLeftCanvas}></canvas>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="stack"
      tabindex="-1"
      class:overImage
      class:nodeHover={editing() && edit?.hover && edit.hover.kind !== 'midpoint'}
      class:moving={!!imageDrag || edit?.draggingPoint}
      class:panning
      class:space={spaceDown}
      bind:this={stackEl}
      onpointerdown={handlePointerDown}
      onpointermove={handlePointerMove}
      onpointerup={handlePointerUp}
      onlostpointercapture={(e) => {
        if (imageDrag?.pointer === e.pointerId) cancelImageDrag()
        edit?.cancelNodeDrag()
      }}
      onpointercancel={(e) => {
        cancelImageDrag()
        endPan(e)
      }}
      onpointerleave={handlePointerLeave}
      ondblclick={handleDblClick}
      onwheel={handleWheel}
    >
      <canvas class="layer" bind:this={gridCanvas}></canvas>
      {#if splitFills}<canvas class="fill-layer" bind:this={fillCanvas}></canvas>{/if}
      <ReferenceUnderlay
        {viewport}
        layers={referenceLayers}
        resolveSource={resolveReferenceSource}
        version={referenceVersion}
      />
      <GlassRenderLayer
        {viewport}
        active={renderMode}
        {pieces}
        {glassFor}
        {glasses}
        {textureTransformFor}
        segments={[...segments, ...replicaSegments]}
        {technique}
        {backlight}
      />
      <LightLayer
        {viewport}
        active={lightMode}
        {pieces}
        {glassFor}
        {glasses}
        {textureTransformFor}
        segments={[...segments, ...replicaSegments]}
        {technique}
        sun={sun ?? DEFAULT_SUN}
        {bounds}
        {projection}
        showTextures={lightTextures}
        {photoGrain}
      />
      <canvas class="layer" bind:this={contentCanvas}></canvas>
      <canvas class="layer" bind:this={overlayCanvas}></canvas>
      {#if marker && (candidate || (!lightMode && !renderMode))}
        <span
          class="origin-marker"
          aria-hidden="true"
          style:left={marker.x + 'px'}
          style:top={marker.y + 'px'}
        ></span>
      {/if}
      {#if lightMode && onCapturePhoto}
        <button class="capture" onclick={onCapturePhoto} aria-label="Capture photo">
          <Camera size={16} strokeWidth={1.8} />
          <span>Capture</span>
        </button>
      {/if}
      {#if edit && viewport.constraintIconsVisible && !edit.preview && !edit.draggingPoint}
        <ConstraintOverlay {edit} {viewport} />
      {/if}
      {#if editing() && edit}
        <DimensionOverlay {edit} {viewport} />
      {/if}
      {#if editing() && edit && !edit.draft && !edit.dimensionMode && (edit.options.length || edit.dimensionOptions.length) && !edit.preview && !edit.draggingPoint}
        {@const at = edit.selectedPoints[0]?.at ?? edit.selectionBBox?.min ?? edit.guideAnchor}
        {#if at}
          {@const pos = worldToScreen(viewport.transform, at)}
          <ConstraintControls
            {edit}
            x={pos.x}
            y={pos.y}
            width={viewport.width}
            height={viewport.height}
          />
        {/if}
      {/if}
      {#if tools?.offsetReadout && !tools.numericBuffer && !readOnlyView()}
        <output class="numeric" aria-label="Offset distance">{tools.offsetReadout}</output>
      {/if}
      {#if tools?.measurement && !readOnlyView()}
        <output class="numeric" aria-label="Measurement">{tools.measurement}</output>
      {/if}
      {#if tools && (tools.numericBuffer !== '' || tools.hint)}
        <div class="numeric" aria-label="Tool entry">
          {#if tools.hint}<span class="hint">{tools.hint}</span>{/if}
          {tools.numericBuffer}
        </div>
      {/if}
    </div>
  </div>
</main>

<style>
  .canvas {
    flex: 1;
    min-width: 0;
    min-height: 0;
    position: relative;
    overflow: hidden;
  }

  .frame {
    display: grid;
    grid-template-columns: var(--ruler) 1fr;
    grid-template-rows: var(--ruler) 1fr;
    grid-template-areas:
      'corner rtop'
      'rleft stack';
    width: 100%;
    height: 100%;
  }

  .origin-marker {
    position: absolute;
    pointer-events: none;
    width: 10px;
    height: 10px;
    transform: translate(-50%, -50%);
    border: 2px solid var(--ink-950);
    box-shadow:
      0 0 0 1px var(--paper-0),
      inset 0 0 0 1px var(--paper-0);
    border-radius: 50%;
  }
  .corner.relative,
  .corner:hover {
    background: var(--ink-950);
    color: var(--text-inverse);
  }
  .corner {
    cursor: crosshair;
    min-width: 0;
    border: 0;
    padding: 0;
    touch-action: none;
    grid-area: corner;
    display: grid;
    place-items: center;
    background: var(--paper-0);
    border-right: 1px solid var(--border-subtle);
    border-bottom: 1px solid var(--border-subtle);
    font-family: var(--font-mono);
    font-size: 10px;
    color: var(--text-muted);
    text-transform: lowercase;
  }

  .ruler {
    display: block;
    width: 100%;
    height: 100%;
  }
  .ruler-top {
    grid-area: rtop;
  }
  .ruler-left {
    grid-area: rleft;
  }

  .stack {
    grid-area: stack;
    position: relative;
    overflow: hidden;
    background: var(--surface-page);
    touch-action: none;
    cursor: crosshair;
  }
  .stack.nodeHover,
  .stack.overImage {
    cursor: grab;
  }
  .stack.space {
    cursor: grab;
  }
  .stack.moving,
  .stack.panning {
    cursor: grabbing;
  }

  .fill-layer,
  .layer {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
  }

  .numeric {
    position: absolute;
    bottom: var(--space-3);
    left: 50%;
    transform: translateX(-50%);
    padding: 2px 10px;
    background: var(--ink-950);
    color: var(--text-inverse);
    border-radius: var(--radius-xs);
    font-family: var(--font-mono);
    font-size: 12px;
    pointer-events: none;
  }

  .numeric .hint {
    color: var(--text-muted);
    margin-right: var(--space-2);
    text-transform: lowercase;
  }

  /* Photo-capture control on the light stage (Diafane parity), bottom-centre of the canvas. */
  .capture {
    position: absolute;
    bottom: var(--space-4);
    left: 50%;
    transform: translateX(-50%);
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 14px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-full);
    background: var(--paper-0);
    color: var(--ink-800);
    font: 600 12px/1 var(--font-sans);
    cursor: pointer;
    z-index: 6;
  }
  .capture:hover {
    background: var(--paper-50);
  }
</style>
