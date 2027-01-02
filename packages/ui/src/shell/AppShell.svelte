<script lang="ts">
  import { buildWorkshopArchive, buildBomDocument, buildExportPdfDocument } from '@vitrum/paper'
  import {
    computeBom,
    computeQuote,
    formatAreaLarge,
    formatLength,
    leadFlangeMm,
    pieceKey,
    renumber,
    toDrafts,
    type NumberingScheme,
    type Panel,
    type Piece,
    type QuotePieceMetric,
  } from '@vitrum/core'
  import {
    bboxExpand,
    bboxOf,
    bboxUnion,
    pointInPolygon,
    polygon,
    vec2,
    type BBox,
  } from '@vitrum/geometry'
  import {
    addSegments,
    pointPosition,
    createEmptyProject,
    defaultBomSettings,
    defaultQuoteSettings,
    identityTextureTransform,
    setPieceTextureTransforms,
    segmentsFromDrafts,
    setGlassAssignments,
    updateBomSettings,
    updateNumbering,
    updateQuoteSettings,
    type BomSettings,
    type GlassId,
    type OpenedFile,
    type PieceId,
    type PieceTextureTransform,
    type QuoteSettings,
  } from '@vitrum/model'

  import { panelWeight, type DrcInput } from '@vitrum/drc'
  import { onDestroy, untrack } from 'svelte'

  import { BomController } from '../bom/controller.svelte'
  import { QuoteController } from '../quote/controller.svelte'
  import type { PriceBookController } from '../quote/priceBook.svelte'

  import CalibrationDialog from '../canvas/CalibrationDialog.svelte'
  import type { TechniqueRender } from '../canvas/render'
  import {
    defaultSymmetryCenter,
    documentBounds,
    panelInsetMm,
    panelRect,
    panelSnapSegments,
  } from '../canvas/scene'
  import { ViewportController } from '../canvas/viewport.svelte'
  import type { DocumentController } from '../document/controller.svelte'
  import type { OpenedImage } from '../document/host'
  import { DrcController } from '../drc/controller.svelte'
  import { AssignmentController } from '../glass/assignment.svelte'
  import { PaletteState } from '../glass/PaletteState.svelte'
  import GlassDock from '../glass/GlassDock.svelte'
  import type { GlassLibraryController } from '../glass/library.svelte'
  import { LightController } from '../light/controller.svelte'
  import { NestController } from '../nest/controller.svelte'
  import { NumberingController } from '../numbering/controller.svelte'
  import { ExportController, type SavePdf } from '../export/controller.svelte'
  import ExportDialog from '../export/ExportDialog.svelte'
  import { resolveCuts } from '../export/cuts'
  import { buildExportScene } from '../export/scene'
  import { ImportController } from '../import/controller.svelte'
  import ImportDialog from '../import/ImportDialog.svelte'
  import { TraceController } from '../trace/controller.svelte'
  import TraceDialog from '../trace/TraceDialog.svelte'
  import { ReferenceController } from '../reference/controller.svelte'
  import { PrintController } from '../print/controller.svelte'
  import { buildPrintScene } from '../print/scene'
  import { ToolController } from '../tools/controller.svelte'
  import type { VersionController } from '../versions/controller.svelte'
  import { EditController } from '../tools/edit.svelte'
  import { PaintController } from '../tools/paint.svelte'
  import { ReinforcementController } from '../tools/reinforcement.svelte'
  import { SelectionController } from '../tools/selection.svelte'
  import { SnapController } from '../tools/snap.svelte'
  import { SymmetryController } from '../tools/symmetry.svelte'

  import type { PrintTileOverlay } from '../canvas/render'

  import ActivityRail from './ActivityRail.svelte'
  import BenchOutputs from './BenchOutputs.svelte'
  import QuotePanel from './QuotePanel.svelte'
  import Canvas from './Canvas.svelte'
  import type { PieceNote } from './CutListTable.svelte'
  import { type DockSection } from './dock'
  import DockPanel from './DockPanel.svelte'
  import Inspector, { type PanelStat } from './Inspector.svelte'
  import NestPanel from './NestPanel.svelte'
  import NestView from './NestView.svelte'
  import OutputDrawer, { type DrawerTab } from './OutputDrawer.svelte'
  import OverlaysChip from './OverlaysChip.svelte'
  import ReferenceOverlay from './ReferenceOverlay.svelte'
  import NumberingPanel, { type LegendEntry } from './NumberingPanel.svelte'
  import RulesPanel from './RulesPanel.svelte'
  import StatusBar from './StatusBar.svelte'
  import { activeTool } from './tools'
  import VersionsPanel from './VersionsPanel.svelte'
  import TopBar from './TopBar.svelte'
  import LightPanel from './LightPanel.svelte'
  import ViewportChip from './ViewportChip.svelte'
  import { taskView, workspaces, type ViewMode } from './viewmode'

  interface Props {
    panel: Panel
    /** The document controller (F-002). Optional so the shell renders in isolation tests. */
    controller?: DocumentController
    /** The global glass library controller (F-022). Optional so the shell renders in isolation. */
    glassLibrary?: GlassLibraryController
    /** The version-history controller (F-055). Optional so the shell renders in isolation. */
    versions?: VersionController
    /** The global workshop price book controller (F-056). Optional so the shell renders in isolation. */
    priceBook?: PriceBookController
    /** Writes a generated PDF to the host (F-041). Absent ⇒ printing is unavailable. */
    exportPdf?: SavePdf
    /** Writes a generated text document (CSV / SVG / DXF) to the host (F-042/F-043). */
    exportText?: (suggestedName: string, text: string) => Promise<string | null>
    /** Writes raw image bytes (the PNG snapshot) to the host (F-043). */
    exportPng?: (suggestedName: string, bytes: Uint8Array) => Promise<string | null>
    /** Reads an SVG file to import into the active document (F-050). Absent ⇒ import is hidden. */
    importSvg?: () => Promise<OpenedFile | null>
    /** Reads a raster image to add as a reference underlay (F-051). Absent ⇒ the add button hides. */
    importImage?: () => Promise<OpenedImage | null>
    /** Leave the editor for the panel library (F-058 FR-5). Absent ⇒ the back button stays inert. */
    onLibrary?: () => void
    /**
     * Set when the panel was just created "from a photo" (F-058 FR-12): the shell runs F-051's
     * reference-image import once and calls {@link onPhotoImported}. Cancelling the file dialog is a
     * no-op inside the import, so the panel is simply left blank — never half-created.
     */
    photoRequested?: boolean
    onPhotoImported?: () => void
    /** Open the dock on a section — used to land on History from the library's hero (FR-9). */
    initialSection?: DockSection
  }

  let {
    panel,
    controller,
    glassLibrary,
    versions,
    priceBook,
    exportPdf,
    exportText,
    exportPng,
    importSvg,
    importImage,
    onLibrary,
    photoRequested = false,
    onPhotoImported,
    initialSection,
  }: Props = $props()

  // The viewport (F-003) is independent of the document controller, so the shell always
  // owns one — tests render without a controller, the app renders with one.
  const viewport = new ViewportController()

  // The drawing-tool controller (F-011). It needs a command sink; when no document
  // controller is present (isolation tests) commits are simply dropped.
  const tools = new ToolController({
    viewport,
    getFrame: () => panelSnapTargets,
    getPieces: () => pieces,
    getTechnique: () => controller?.doc.technique,
    hasSymmetry: () => symmetry.active,
    execute: (command) => controller?.execute(command),
    getSegments: () => (controller ? Object.values(controller.doc.segments) : []),
    getNodes: () => (controller ? controller.doc.nodes : {}),
  })

  // The snapping controller (F-012) replaces the tool controller's identity resolver with
  // one that snaps to nodes, intersections, the grid and construction guides.
  const snap = new SnapController(viewport)

  // Live symmetry (F-052). Owns the document's symmetry setup and the two seams that make replicas
  // appear: pointer canonicalization (composed in front of the snap resolver below, so drawing is
  // confined to the source sector) and the pure replica expansion consumed by detection/outputs.
  const symmetry = new SymmetryController({
    getDoc: () => controller?.doc ?? createEmptyProject(),
    execute: (command) => controller?.execute(command),
    // The panel's centre, so "draw one half" puts the replicas on the glass. The original
    // 2026-07-22 default was the world origin, which is the panel's top-left *corner* — every
    // axis and spoke anchored off the panel (run 2026-08-16-a, F-052 finding 1). Editable from
    // the Draw panel's centre fields; on-canvas handles are still a follow-up.
    defaultCenter: () => (controller ? defaultSymmetryCenter(controller.doc) : vec2(0, 0)),
  })
  // Snap in the sector the cursor is in, then fold the winner into the source sector (Decision §1 /
  // FR-5): a click anywhere authors geometry in the source, which then replicates live, but the
  // angles and geometry it snaps to are the ones under the cursor. No tool contract changes.
  const sectorSnap = symmetry.sectorResolver(snap.resolver)
  tools.resolver = (world, ctx) =>
    ctx.toolId === 'measure' ? snap.resolver(world, ctx) : sectorSnap(world, ctx)

  // Selection + editing (F-013). Selection lives outside the document; the edit controller
  // drives the inert `select` tool (click/marquee, node & handle drag, transforms).
  const selection = new SelectionController()
  const edit = new EditController({
    blockers: () => (controller?.constraintError ? controller.constraintBlockers : []),
    dismissConflict: () => {
      if (controller) controller.constraintError = null
    },
    viewport,
    selection,
    snap,
    getDoc: () => controller?.doc ?? createEmptyProject(),
    execute: (command, options) => controller?.execute(command, options),
  })

  // Reference-image underlay (F-051). Owns the embedded image blobs and layer edits; its assets are
  // packed into / read from the `.vitrum` zip via the document controller's collect/load hooks.
  const reference = new ReferenceController({
    getDoc: () => controller?.doc ?? createEmptyProject(),
    execute: (command, options) => controller?.execute(command, options),
  })
  $effect(() => {
    const current = controller
    if (current) return untrack(() => current.attachAssets(reference))
  })
  function openAddReference(): void {
    if (importImage) void reference.importImage(importImage, panelFrame)
  }

  const segments = $derived(controller ? Object.values(controller.doc.segments) : [])
  // Hidden guides drop out of both rendering and snapping (F-012 visibility toggle).
  const shownSegments = $derived(
    viewport.guidesVisible ? segments : segments.filter((s) => s.role !== 'construction'),
  )
  // Clearing or hiding guides must also remove them from the Delete target.
  $effect(() => {
    const doc = controller?.doc
    if (!doc) return
    if (selection.points.some((p) => !pointPosition(doc, p))) selection.clear()
    for (const id of selection.selected) {
      const segment = doc.segments[id]
      if (!segment || (!viewport.guidesVisible && segment.role === 'construction')) {
        selection.selected.delete(id)
      }
    }
  })
  // Derived symmetry replicas (F-052): read-only linework the canvas renders and the outputs
  // consume, expanded from the source by the pure core transform. Empty when symmetry is off.
  const replicaSegments = $derived<readonly import('@vitrum/model').Segment[]>(
    controller ? controller.replicaNetwork() : [],
  )

  // The panel rectangle the canvas frames the drawing with (F-058): the size the new-panel dialog
  // asked for, finally visible. `null` on a document with no panel size, and only in the design
  // view — it is a drawing aid, so it stays out of the four derived readings.
  const panelFrame = $derived<BBox | null>(controller ? panelRect(controller.doc) : null)
  // …and how far inside it the drawn border belongs (F-033): the panel size is the *finished* panel,
  // so the came centreline the maker aims at is inset by the technique's perimeter allowance.
  const panelInset = $derived<number>(controller ? panelInsetMm(controller.doc) : 0)

  // Bounds frame the full design (source + replicas), so zoom-to-fit sees the whole rosette.
  const bounds = $derived.by<BBox | null>(() => {
    if (!controller) return null
    let box = documentBounds(controller.doc)
    for (const seg of replicaSegments) {
      const b = bboxOf(seg.geometry)
      box = box ? bboxUnion(box, b) : b
    }
    return box
  })

  // Symmetry axis/spoke guides, sized to the framed content so they span the panel.
  const symmetryAxes = $derived(
    symmetry.active ? symmetry.axisSegments(symmetryRadius(bounds)) : [],
  )

  // The source fundamental domain to shade (where drawing lands) and the live tool preview mirrored
  // into the replica sectors, so drawing shows the full symmetric result live (F-052 UX).
  const symmetryDomain = $derived(symmetry.active ? symmetry.sourceDomain : null)
  const previewReplicaShapes = $derived(
    tools.activeId !== 'measure' && symmetry.active
      ? symmetry.previewReplicas(tools.previewShapes)
      : [],
  )

  /** A guide radius (mm) big enough to span the framed content from the symmetry center. */
  function symmetryRadius(b: BBox | null): number {
    if (!b) return 500
    const diag = Math.hypot(b.max.x - b.min.x, b.max.y - b.min.y)
    return Math.max(diag, 100)
  }

  /** Read a PNG's pixel dimensions from its IHDR chunk (bytes 16–24), for the quote image aspect. */
  function pngSize(bytes: Uint8Array): { w: number; h: number } {
    if (bytes.length < 24) return { w: 1, h: 1 }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    return { w: view.getUint32(16) || 1, h: view.getUint32(20) || 1 }
  }

  // Rebuild the snap spatial index whenever the visible network changes. The derived symmetry
  // replicas are snap targets too — a point picked in a replica sector snaps to the linework the user
  // sees there and folds back to source (F-052) — but they stay out of the editing scene. The panel
  // frame's drawn-to rectangle joins them (run 2026-08-16-b): it is chrome, not geometry, so the
  // border could not be placed on it by eye once the came allowance moved it off the grid.
  const panelSnapTargets = $derived(controller ? panelSnapSegments(controller.doc) : [])
  $effect(() => snap.updateScene(shownSegments, [...replicaSegments, ...panelSnapTargets]))

  // Piece detection (F-020). Feeds both the inspector (always) and the dev overlay (when its
  // toggle is on). Reads `controller.doc` inside `detect()`, so it re-runs on edits. Capped so
  // the debug stress scene (thousands of segments) doesn't stall the render path.
  const DETECT_SEGMENT_CAP = 2000
  const detection = $derived(
    controller && segments.length <= DETECT_SEGMENT_CAP ? controller.detect() : null,
  )
  const pieces = $derived(detection?.pieces ?? [])
  const diagnostics = $derived(detection?.diagnostics ?? [])
  const gaps = $derived(diagnostics.filter((d) => d.kind !== 'duplicate-segment'))
  let gapIndex = $state(0)
  function locateGap() {
    const gap = gaps[gapIndex % gaps.length]
    if (!gap) return
    viewport.piecesVisible = true
    viewport.centerOn(gap.at)
    gapIndex = (gapIndex + 1) % gaps.length
  }
  // Glass assignment (F-023). The document stores only what the user painted; this controller
  // resolves each piece's effective glass (direct, or inherited across splits/merges via the
  // detector lineage). It also owns the "selected glass" the paint tool assigns.
  const paletteSession = new PaletteState()
  const assignments = new AssignmentController()
  $effect(() => {
    if (!controller) return
    assignments.update(detection, pieces, detection?.lineage ?? {}, controller.doc.assignments)
  })

  // Piece numbering (F-040). Resolves each live piece's effective number (from the last renumber or a
  // manual override, inherited across edits via the detector lineage the way glass is). The stored
  // numbers change only on an explicit renumber, never on a geometry edit (FR-3).
  const numbering = new NumberingController()
  $effect(() => {
    if (!controller) return
    numbering.update(detection, pieces, detection?.lineage ?? {}, controller.doc.numbering)
  })

  // The paint / piece-select controller (F-023). Assignments key off project glasses, so painting a
  // library swatch auto-imports a project copy first (handled in the glass dock).
  const paint = new PaintController({
    viewport,
    assignments,
    getPieces: () => pieces,
    execute: (command) => controller?.execute(command),
  })

  // Reinforcement bars (F-032): a first-class document entity placed across the panel. Its own
  // interactive controller (parallel to paint) since a bar is not a lead-line segment.
  const reinforce = new ReinforcementController({
    viewport,
    getBars: () => controller?.doc.reinforcements ?? [],
    execute: (command, options) => controller?.execute(command, options),
  })

  const projectGlasses = $derived(controller?.doc.glasses ?? {})
  const reinforcements = $derived(controller?.doc.reinforcements ?? [])
  const unassignedCount = $derived(pieces.filter((p) => !assignments.glassFor(p)).length)
  const unnumberedCount = $derived(numbering.unnumberedCount(pieces))

  // The glass legend (F-040 FR-4): one row per glass actually in use, with its code and piece count.
  // Recomputed from the live pieces + effective glass, so it always matches current assignments.
  const legend = $derived.by<LegendEntry[]>(() => {
    if (!controller) return []
    const codes = controller.doc.numbering.glassCodes
    const counts: Record<GlassId, number> = {}
    for (const piece of pieces) {
      const g = assignments.glassFor(piece)
      if (g) counts[g] = (counts[g] ?? 0) + 1
    }
    return Object.entries(counts)
      .map(([glassId, count]) => {
        const glass = controller.doc.glasses[glassId]
        return {
          glassId,
          code: codes[glassId] ?? '?',
          name: glass?.name ?? 'Unknown glass',
          manufacturer: glass?.manufacturer,
          count,
        }
      })
      .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
  })

  // --- Numbering actions (F-040) ---------------------------------------------

  /** Renumber every piece under the current scheme, keeping manual overrides (FR-1). One undo step. */
  function numberingCommand(controller: DocumentController) {
    const result = renumber({
      pieces,
      scheme: controller.doc.numbering.scheme,
      glassOf: (piece) => assignments.glassFor(piece),
      glassCodes: controller.doc.numbering.glassCodes,
      overrides: Object.fromEntries(numbering.effectiveOverrides),
    })
    return updateNumbering({ auto: result.auto, glassCodes: result.glassCodes })
  }

  function renumberPieces(): void {
    if (controller) controller.execute(numberingCommand(controller))
  }

  function setScheme(scheme: NumberingScheme): void {
    controller?.execute(updateNumbering({ scheme }))
  }

  /** Edit a glass's code, keeping the rest of the map. Clearing (empty) drops the entry. */
  function setGlassCode(glassId: GlassId, code: string): void {
    if (!controller) return
    const glassCodes = { ...controller.doc.numbering.glassCodes }
    if (code === '') delete glassCodes[glassId]
    else glassCodes[glassId] = code
    controller.execute(updateNumbering({ glassCodes }))
  }

  // --- Output hub: the single Export dialog (F-043, consolidated) ------------

  // The 1:1 tiled template's settings + tiling live on the F-041 print controller; the export dialog
  // composes it (plus the F-042 BOM controller) rather than owning a separate dialog.
  const print = new PrintController()
  try {
    const saved = localStorage.getItem('vitrum.workshop.paper')
    if (saved && ['a4', 'a3', 'letter'].includes(saved)) print.paperId = saved
  } catch {
    /* Storage can be disabled. */
  }
  // The export hub's own state (document type + design PDF / SVG / DXF / PNG options).
  const exporter = new ExportController()
  // The canvas hands back a PNG-snapshot getter once mounted (rasterises the live design).
  let takeSnapshot: (() => Promise<Uint8Array | null>) | undefined

  const exportAvailable = $derived(!!bounds && (!!exportText || !!exportPdf))

  // The tile grid previewed on the canvas while the export dialog's 1:1 tiled type is active
  // (world-space rectangles) — preserved from the F-041 PrintDialog preview.
  const assemblyFrame = $derived(panelFrame ?? (bounds && bboxExpand(bounds, panelInset)))
  // Leave room for both halves of the frame stroke at the printable boundary.
  const printBounds = $derived(
    print.content === 'assembly' && bounds && assemblyFrame
      ? bboxExpand(bboxUnion(bounds, assemblyFrame), 0.5)
      : bounds,
  )
  const printTiles = $derived.by<PrintTileOverlay[]>(() => {
    if (!(exporter.open && exporter.docType === 'tiled')) return []
    const tiling = print.tilingFor(printBounds)
    if (!tiling) return []
    return tiling.tiles.map((tile) => ({
      min: vec2(tile.worldRect.x, tile.worldRect.y),
      max: vec2(tile.worldRect.x + tile.worldRect.w, tile.worldRect.y + tile.worldRect.h),
      label: tile.label,
    }))
  })

  const legendRows = (codes?: Readonly<Record<string, string>>) =>
    legend.map((row) => ({
      code: codes?.[row.glassId] ?? row.code,
      name: row.name,
      manufacturer: row.manufacturer,
      color: controller?.doc.glasses[row.glassId]?.color,
      count: row.count,
    }))

  // Keep the PDF, cutting list and CSV in sync without changing the project's numbering.
  const exportNumbering = $derived.by(() => {
    const ctrl = controller
    if (!ctrl) return { auto: {}, glassCodes: {} }
    return renumber({
      pieces,
      scheme: 'grouped',
      glassOf: (piece) => assignments.glassFor(piece),
      glassCodes: ctrl.doc.numbering.glassCodes,
      overrides: Object.fromEntries(numbering.labels),
    })
  })

  /** Build the F-041 print scene (1:1 tiled document type) from the live derived data. */
  function buildTiledScene(ctrl: DocumentController, b: BBox) {
    const temporary = exportNumbering
    return buildPrintScene({
      contentBounds: b,
      segments: ctrl.outputNetwork(),
      leadWidthMm: (seg) =>
        techniqueRender
          ? techniqueRender.leadWidthMm(seg.id, seg.role)
          : seg.role === 'border'
            ? 2
            : 1,
      pieces,
      cutContours: drcCutContours,
      glassFor: (piece) => assignments.glassFor(piece),
      glasses: projectGlasses,
      labelFor: (piece) => numbering.labelFor(piece) ?? temporary.auto[pieceKey(piece)],
      placementFor: (piece) => numbering.placements.get(pieceKey(piece)),
      legend: legendRows(temporary.glassCodes),
    })
  }

  /** Build the F-043 export scene (design sheet / design files) from the live derived data. */
  function buildDesignScene(ctrl: DocumentController, b: BBox) {
    return buildExportScene({
      contentBounds: b,
      segments: ctrl.outputNetwork(),
      leadWidthMm: (seg) =>
        techniqueRender
          ? techniqueRender.leadWidthMm(seg.id, seg.role)
          : seg.role === 'border'
            ? 2
            : 1,
      pieces,
      pieceKeyOf: (piece) => pieceKey(piece),
      cutContours: drcCutContours,
      glassFor: (piece) => assignments.glassFor(piece),
      glasses: projectGlasses,
      labelFor: (piece) => numbering.labelFor(piece),
      placementFor: (piece) => numbering.placements.get(pieceKey(piece)),
      reinforcements,
      legend: legendRows(),
    })
  }

  // --- SVG import (F-050) ----------------------------------------------------

  const importer = new ImportController()

  /** Open the import dialog, reading the chosen SVG through the host. */
  function openImport(): void {
    if (importSvg) void importer.load(importSvg)
  }

  /**
   * Merge the healed imported network into the active document as one undo step (decision #4). The
   * healed drafts become welded segments (coincident endpoints share a node, F-013) added in a single
   * `addSegments` command, so one undo removes the whole import and redo reproduces it (FR-3).
   */
  function runImport(): void {
    const p = importer.preview
    if (!controller || !p || p.segments.length === 0) return
    const segments = segmentsFromDrafts(toDrafts(p.segments), controller.doc.nodes)
    controller.execute(addSegments(segments))
    importer.close()
  }

  // --- Raster autotrace (F-059) ----------------------------------------------

  // The pipeline runs on a worker so a slider drag never blocks the canvas (FR-7); the controller
  // falls back to running it inline where workers are unavailable.
  const tracer = new TraceController()
  $effect(() => () => tracer.dispose())

  /** Open the autotrace dialog on the selected reference layer (F-059). */
  function openTrace(): void {
    const layer = reference.selected
    if (!layer) return
    void tracer.load(layer, reference.assets.get(layer.assetId))
  }

  /**
   * Merge the traced network into the active document as one undo step (FR-5), by exactly the same
   * route as the SVG import (F-050): the traced drafts carry no ids, `segmentsFromDrafts` welds
   * coincident endpoints onto shared nodes (F-013), and one `addSegments` command lands the lot — so
   * one undo removes the whole trace and redo reproduces it identically.
   */
  function runTrace(): void {
    const p = tracer.preview
    if (!controller || !p || p.segments.length === 0) return
    const traced = segmentsFromDrafts(p.segments, controller.doc.nodes)
    controller.execute(addSegments(traced))
    tracer.close()
  }

  function workshopScene(ctrl: DocumentController, extent: BBox) {
    return { ...buildTiledScene(ctrl, extent), assemblyFrame: assemblyFrame ?? undefined }
  }

  function previewDocument() {
    if (!controller || !bounds) return null
    if (exporter.docType === 'tiled')
      return print.documentFor(workshopScene(controller, printBounds ?? bounds), panel.name)
    if (exporter.docType === 'design-sheet')
      return buildExportPdfDocument(
        buildDesignScene(controller, bounds),
        exporter.pdfOptions(panel.name),
      )
    if (exporter.docType === 'bom' && exporter.bomFormat === 'pdf' && exportReport)
      return buildBomDocument(exportReport, { projectName: panel.name, unit: viewport.unit })
    return null
  }

  /** Open the export dialog, seeding technique-aware defaults (F-043). */
  function openExport(): void {
    exporter.docType = 'tiled'
    if (technique) exporter.applyTechniqueDefaults(technique.kind)
    exporter.open = true
  }

  /**
   * Dispatch the dialog's current document type to its runner and close on success. Every output
   * routes through here (F-043 consolidation): the design PDF / SVG / DXF via `ExportController`, the
   * 1:1 tiled template via `PrintController` (F-041), the cutting list / BOM via `BomController`
   * (F-042), and the PNG snapshot via the canvas getter.
   */
  async function runOutput(): Promise<void> {
    if (!controller || !bounds || blockedCuts) return
    let path: string | null = null
    switch (exporter.docType) {
      case 'tiled':
        if (exportPdf)
          path = await print.export(
            workshopScene(controller, printBounds ?? bounds),
            panel.name,
            exportPdf,
          )
        break
      case 'bom':
        if (exportReport && exporter.bomFormat === 'pdf' && exportPdf)
          path = await bom.exportPdf(exportReport, panel.name, viewport.unit, exportPdf)
        else if (exportReport && exporter.bomFormat === 'csv' && exportText)
          path = await bom.exportCsv(exportReport, panel.name, viewport.unit, exportText)
        break
      case 'quote': {
        if (!quoteReport || !exportPdf) break
        // Optionally embed the rendered panel snapshot (F-053 render view if active, flat otherwise).
        let panelImage:
          { data: Uint8Array; format: 'png'; widthPx: number; heightPx: number } | undefined
        if (quote.includePanelImage) {
          const bytes = (await takeSnapshot?.()) ?? null
          if (bytes) {
            const size = pngSize(bytes)
            panelImage = { data: bytes, format: 'png', widthPx: size.w, heightPx: size.h }
          }
        }
        path = await quote.exportPdf(
          quoteReport,
          {
            projectName: panel.name,
            unit: viewport.unit,
            client: controller.doc.quote.client,
            date: new Date().toISOString().slice(0, 10),
            includeBreakdown: quote.includeBreakdown,
            ...(panelImage ? { panelImage } : {}),
          },
          exportPdf,
        )
        break
      }
      case 'png': {
        const bytes = (await takeSnapshot?.()) ?? null
        if (exportPng) path = await exporter.runPng(bytes, panel.name, exportPng)
        break
      }
      default:
        path = await exporter.run(buildDesignScene(controller, bounds), panel.name, {
          saveText: exportText,
          savePdf: exportPdf,
        })
    }
    if (path !== null) exporter.open = false
  }

  /** Set or clear a manual per-piece number override (FR-1). Keyed by content id. */
  function setPieceNumber(pieceContentId: PieceId, label: string | null): void {
    if (!controller) return
    const overrides = { ...controller.doc.numbering.overrides }
    if (label === null || label === '') delete overrides[pieceContentId]
    else overrides[pieceContentId] = label
    controller.execute(updateNumbering({ overrides }))
  }

  // Design rule checks (F-030). The engine runs off the main thread (debounced live, immediate on
  // "Run checks"); this shell builds its input from the derived data and routes the results into the
  // Rules panel, the canvas markers, the readiness strip and the activity-rail badge.
  const drc = new DrcController({
    execute: (command) => controller?.execute(command),
    zoomTo: (at) => {
      if (viewMode !== 'design') jump('design', 'check')
      viewport.centerOn(at)
    },
  })
  onDestroy(() => drc.dispose())

  // Content ids of pieces with an *effective* glass (direct or inherited), so `unassigned-glass`
  // respects F-023 inheritance rather than only the stored map.
  const assignedKeys = $derived(
    pieces.filter((p) => assignments.glassFor(p)).map((p) => pieceKey(p)),
  )
  // Each piece's effective glass (content id → glass id), so the structural weight rule (F-032) can
  // read glass thickness; inheritance is already resolved by the assignment controller.
  const effectiveGlass = $derived(
    Object.fromEntries(
      pieces
        .map((p) => [pieceKey(p), assignments.glassFor(p)] as const)
        .filter((entry): entry is readonly [string, GlassId] => entry[1] !== undefined),
    ),
  )
  // The technique-inset cut contours the cuttability pack (F-031) checks. Computed unconditionally
  // for DRC (the overlay's copy at `cutContours` is gated on visibility); the cache makes the second
  // call in a cycle free.
  const drcCutContours = $derived(
    controller && pieces.length > 0 ? controller.cutContours(pieces) : [],
  )
  const invalidCuts = $derived.by(() => {
    if (!controller) return []
    return resolveCuts(pieces, drcCutContours).flatMap(({ piece, reason }) =>
      reason
        ? [
            {
              label: numbering.labelFor(piece) || piece.id,
              reason,
              locate: () => {
                exporter.open = false
                setViewMode('design')
                dockSection = 'check'
                viewport.zoomToFit(piece.bbox)
              },
            },
          ]
        : [],
    )
  })
  const blockedCuts = $derived(
    invalidCuts.length > 0 &&
      (exporter.docType === 'bom' ||
        (exporter.docType === 'tiled' &&
          (print.content === 'cut' || print.content === 'assembly')) ||
        (exporter.docType === 'design-files' &&
          (exporter.designFileFormat === 'dxf' || exporter.svgFlavor === 'cut'))),
  )
  const drcInput = $derived<DrcInput | null>(
    controller
      ? {
          project: controller.doc,
          pieces,
          diagnostics,
          cutContours: drcCutContours,
          assignedKeys,
          effectiveGlass,
        }
      : null,
  )
  // Live mode: re-run (debounced) whenever the document or its derived data changes.
  $effect(() => {
    if (drcInput) drc.schedule(drcInput)
  })

  // --- Cutting list & bill of materials (F-042) ------------------------------

  const bom = new BomController()

  // Panel weight reuses F-032's estimator; the pure BOM calc takes it as an input so `core` stays a
  // leaf (no core → drc edge).
  const bomWeight = $derived(
    drcInput ? panelWeight(drcInput) : { grams: 0, glassGrams: 0, leadGrams: 0 },
  )

  // The live cutting list / BOM, derived from the same snapshotted data everything else reads, so it
  // regenerates on any relevant edit and no stale data is reachable (FR-2).
  function buildReport(forExport: boolean) {
    if (!controller) return null
    return computeBom({
      technique: controller.doc.technique,
      pieces,
      cutContours: drcCutContours,
      segments: controller.outputNetwork(),
      glasses: projectGlasses,
      glassCodes: forExport ? exportNumbering.glassCodes : controller.doc.numbering.glassCodes,
      glassByPiece: effectiveGlass,
      labelByPiece: {
        ...(forExport ? exportNumbering.auto : {}),
        ...Object.fromEntries(numbering.labels),
      },
      reinforcements,
      factors: controller.doc.bom,
      weight: bomWeight,
    })
  }
  const bomReport = $derived(buildReport(false))
  const exportReport = $derived(buildReport(true))

  // The same live data and cut validation serve the drawer, export dialog and automation.
  $effect(() => {
    const current = controller
    if (!current) return
    function report() {
      if (!bomReport || !pieces.length) throw Error('No closed pieces to manufacture.')
      if (invalidCuts.length)
        throw Error('Resolve invalid cut contours in Vitrum before preparing workshop output.')
      return bomReport
    }
    current.workshop = {
      selection: () => ({
        segmentIds: [...selection.selected],
        pieceIds: [...paint.selectedPieces],
      }),
      highlight: (ids) => {
        const targets = pieces.filter((p) => ids.includes(pieceKey(p)))
        if (targets.length !== new Set(ids).size) throw Error('Unknown piece.')
        bom.highlight(targets.map((p) => p.id))
      },
      estimate: () => {
        report()
        if (!quoteReport) throw Error('Quote not available.')
        const { currency, materials, labor, subtotal, overhead, margin, total, hasUnpricedGlass } =
          quoteReport
        return {
          currency,
          materials: materials.subtotal,
          labor: labor.cost,
          hours: labor.hours,
          subtotal,
          overhead,
          margin,
          total,
          hasUnpricedGlass,
          unassigned: pieces.length - assignedKeys.length,
        }
      },
      report,
      numbering: () => numberingCommand(current),
      archive: async () => {
        const bom = report()
        if (!bounds || !assemblyFrame) throw Error('Missing panel bounds.')
        if (unnumberedCount) throw Error('Number the pieces before preparing the workshop archive.')
        const extent = bboxExpand(bboxUnion(bounds, assemblyFrame), 0.5)
        const tiling = print.tilingFor(extent)
        if (!tiling || tiling.tiles.length > 200)
          throw Error('Choose a paper size and margins in Export that fit within 200 tiles.')
        return buildWorkshopArchive(
          { ...buildTiledScene(current, extent), assemblyFrame },
          bom,
          print.optionsFor(panel.name, extent),
          viewport.unit,
        )
      },
    }
    return () => {
      current.workshop = undefined
    }
  })

  function setBomFactor(patch: Partial<BomSettings>): void {
    controller?.execute(updateBomSettings(patch))
  }

  /** Write the live cutting list straight out as CSV from the drawer (F-042). */
  function exportCutListCsv(): void {
    if (invalidCuts.length) {
      exporter.docType = 'bom'
      exporter.bomFormat = 'csv'
      exporter.open = true
      return
    }
    if (bomReport && exportText)
      void bom.exportCsv(bomReport, panel.name, viewport.unit, exportText)
  }

  // The cutting list / BOM export is dispatched by `runOutput` (the single Export dialog), not from
  // the BOM panel; the panel keeps the live table, factor editing and row-hover highlight.
  const hasBom = $derived(bomReport !== null && pieces.length > 0)

  // --- Cost estimation & quoting (F-056) -------------------------------------

  const quote = new QuoteController()

  // Per-piece metrics for the labor model + sensitivity view. Complexity comes from each piece's own
  // geometry (perimeter vs bounding box), so it is independent of the cut contour.
  const quotePieces = $derived<QuotePieceMetric[]>(
    pieces.map((p) => ({
      contentId: pieceKey(p),
      pieceId: p.id,
      label: numbering.labelFor(p) ?? '',
      glassId: assignments.glassFor(p) ?? null,
      areaMm2: p.area,
      perimeterMm: p.perimeter,
      bboxWidthMm: p.bbox.max.x - p.bbox.min.x,
      bboxHeightMm: p.bbox.max.y - p.bbox.min.y,
    })),
  )

  // The live quote, derived from the same BOM + the persisted quote intent, so it regenerates on any
  // relevant edit (FR-2). The model's quote sub-objects are structurally the core's quote inputs.
  const quoteReport = $derived.by(() => {
    if (!controller || !bomReport) return null
    const q = controller.doc.quote
    return computeQuote(
      {
        bom: bomReport,
        currency: q.currency,
        priceBook: q.priceBook,
        labor: q.labor,
        overheadPct: q.overheadPct,
        marginPct: q.marginPct,
        manualLines: q.manualLines,
        pieces: quotePieces,
      },
      viewport.unit,
    )
  })
  const hasQuote = $derived(quoteReport !== null && pieces.length > 0)

  function setQuote(patch: Partial<QuoteSettings>): void {
    controller?.execute(updateQuoteSettings(patch))
  }

  /** Save the current project's price book as the global workshop default (F-056 FR-5). */
  function saveWorkshopDefault(): void {
    if (controller && priceBook) void priceBook.saveDefault(controller.doc.quote.priceBook)
  }
  /** Load the workshop default price book into the project (one undo entry). */
  function loadWorkshopDefault(): void {
    if (priceBook) setQuote({ priceBook: priceBook.defaultBook })
  }

  // Materialise inherited/reshaped assignments under each live piece's current content id right
  // before a save, so colours split or reshaped this session persist across reload (FR-5).
  function normalizeAssignments(): void {
    if (!controller) return
    const stored = controller.doc.assignments
    const patch: Record<PieceId, GlassId | null> = {}
    const live: Record<PieceId, true> = {}
    for (const piece of pieces) {
      const key = pieceKey(piece)
      live[key] = true
      const glass = assignments.glassFor(piece)
      if (glass && stored[key] !== glass) patch[key] = glass
    }
    // Drop assignments whose piece no longer exists, so the file mirrors the current panel.
    for (const key of Object.keys(stored)) if (!live[key]) patch[key] = null
    if (Object.keys(patch).length > 0) controller.execute(setGlassAssignments(patch))
  }

  // Materialise inherited/reshaped numbers under each live piece's current content id before a save,
  // so numbers split or reshaped this session persist across reload (mirrors the assignment
  // normaliser). Rebuilds both `auto` and `overrides` under current ids and drops vanished pieces.
  function normalizeNumbering(): void {
    if (!controller) return
    const cur = controller.doc.numbering
    const auto: Record<PieceId, string> = {}
    const overrides: Record<PieceId, string> = {}
    for (const piece of pieces) {
      const key = pieceKey(piece)
      const a = numbering.effectiveAuto.get(key)
      const o = numbering.effectiveOverrides.get(key)
      if (a !== undefined) auto[key] = a
      if (o !== undefined) overrides[key] = o
    }
    const same = (
      x: Readonly<Record<string, string>>,
      y: Readonly<Record<string, string>>,
    ): boolean => {
      const kx = Object.keys(x)
      if (kx.length !== Object.keys(y).length) return false
      return kx.every((k) => x[k] === y[k])
    }
    if (!same(auto, cur.auto) || !same(overrides, cur.overrides)) {
      controller.execute(updateNumbering({ auto, overrides }))
    }
  }

  $effect(() => {
    if (controller)
      controller.traceReference = async (options) => {
        const layer =
          reference.selected ?? (reference.layers.length === 1 ? reference.layers[0] : undefined)
        if (!layer) throw Error('Select a calibrated image in Tracing first.')
        const trace = new TraceController()
        try {
          await trace.load(layer, reference.assets.get(layer.assetId), options)
          if (!trace.preview?.segments.length) throw Error(trace.error ?? 'No lines detected.')
          return addSegments(segmentsFromDrafts(trace.preview.segments, controller.doc.nodes))
        } finally {
          trace.dispose()
        }
      }
    if (controller) controller.liveAssignments = () => effectiveGlass
    if (controller)
      controller.liveDetection = () => {
        if (!detection) throw Error('Piece detection unavailable.')
        return detection
      }
    if (controller)
      controller.resolveAssignments = (detection, stored) =>
        assignments.effectiveAfter(detection, stored)
    if (controller)
      controller.onBeforeSave = () => {
        normalizeAssignments()
        normalizeNumbering()
      }
    const current = controller
    return () => {
      if (current) current.traceReference = undefined
      if (current) current.liveAssignments = undefined
      if (current) current.liveDetection = undefined
      if (current) current.resolveAssignments = undefined
      if (current) current.onBeforeSave = undefined
    }
  })

  /**
   * Hand the document layer this panel's derived figures for the library index (F-058 FR-10). Read on
   * the save path only — everything here is already computed for the editor, so indexing costs nothing
   * extra, which is exactly why the index is written at save rather than at browse time.
   *
   * The three judgements mirror the readiness meter (geometry closes / every piece has glass / checks
   * are clear) so the library and the cockpit never disagree about whether a panel is ready.
   */
  $effect(() => {
    if (!controller) return
    controller.indexFacts = () => ({
      panes: pieces.length,
      paintedPanes: Math.max(0, pieces.length - unassignedCount),
      leadLengthMm: bomReport
        ? technique?.kind === 'foil'
          ? (bomReport.foil?.netSeamLengthMm ?? 0)
          : bomReport.came.reduce((sum, c) => sum + c.netLengthMm, 0)
        : 0,
      checksOutstanding: drc.summary.attention,
      checksRun: drc.summary.current,
    })
  })

  // "Start a panel → from a photo" (FR-12): run F-051's import once for a just-created panel.
  $effect(() => {
    if (!photoRequested) return
    untrack(() => jump('design', 'trace'))
    onPhotoImported?.()
    untrack(openAddReference)
  })

  // Version history (F-055). Point the controller at the open document's history (keyed by path,
  // Decision §1), and feed it every document change so it can take automatic snapshots (FR-1).
  $effect(() => {
    if (versions && controller) void versions.useDocument(controller.currentPath)
  })
  $effect(() => {
    if (!versions || !controller) return
    // Read `doc` so this re-runs on every command (each produces a new document identity), and
    // `isDirty` so a clean load/save resets the snapshot baseline rather than counting as an edit.
    void controller.doc
    versions.onChange(controller.isDirty)
  })

  /** Export a self-contained shared copy (FR-7); the working document is untouched. */
  function shareCopy(note: string): void {
    void controller?.exportForSharing(note || undefined)
  }
  /** Detach a read-only shared document into an editable copy (FR-8). */
  function editSharedCopy(): void {
    void controller?.editCopy()
  }

  const hoveredPieceId = $derived.by(() => {
    const world = viewport.cursorWorld
    // Hover feedback for the piece dev overlay (F-020) and paint/select modes (F-023).
    if (!world || !(viewport.piecesVisible || paint.active)) return null
    let best: string | null = null
    let bestArea = Infinity
    for (const piece of pieces) {
      if (pointInPolygon(polygon(piece.ring, piece.holeRings), world) && piece.area < bestArea) {
        best = piece.id
        bestArea = piece.area
      }
    }
    return best
  })

  // Technique model (F-021): how the network is styled (lead came flange vs thin foil solder
  // line), plus the technique-derived cut contours (computed only when the overlay is on).
  const technique = $derived(controller?.doc.technique)
  const techniqueRender = $derived<TechniqueRender | undefined>(
    technique
      ? {
          kind: technique.kind,
          solderFinish: technique.foil.solderFinish,
          leadWidthMm: (segmentId: string) => leadFlangeMm(technique, segmentId),
        }
      : undefined,
  )
  const cutContours = $derived(
    controller && viewport.cutsVisible && pieces.length > 0 ? controller.cutContours(pieces) : [],
  )

  // Realistic render (F-053): the persisted backlight, and a resolver for per-piece texture
  // placements keyed by content id (identity when the user has not set one). Both feed the WebGL
  // render pass; the render itself is a derived view, so only this intent is persisted.
  const renderSettings = $derived(controller?.doc.render)
  const backlight = $derived({
    intensity: renderSettings?.backlightIntensity ?? 1,
    warmth: renderSettings?.backlightWarmth ?? 0,
  })
  const textureTransforms = $derived(renderSettings?.textureTransforms ?? {})
  function textureTransformFor(piece: Piece): PieceTextureTransform {
    return textureTransforms[pieceKey(piece)] ?? identityTextureTransform()
  }

  // Sunlight simulation (F-054): the light view's resolved sun + transient scrub/animation state.
  // Reads the persisted `light` block; edits are ordinary undoable commands. The resolved sun is a
  // pure core derivation, so nothing extra is persisted.
  const light = new LightController({
    getDoc: () => controller?.doc ?? createEmptyProject(),
    execute: (command) => controller?.execute(command),
  })
  onDestroy(() => light.dispose())

  // Sheet nesting (F-057): lays each glass's assigned pieces onto sheets. The nested layout is a
  // derived output computed off the main thread from the live pieces + assignments + numbering; only
  // the tunable intent (cut allowance, per-glass sheet/rotation, seed) is persisted on `nesting`.
  const nest = new NestController({
    getDoc: () => controller?.doc ?? createEmptyProject(),
    execute: (command) => controller?.execute(command),
    getPieces: () => pieces,
    glassFor: (piece) => assignments.glassFor(piece),
    labelFor: (piece) => numbering.labelFor(piece),
  })
  onDestroy(() => nest.dispose())

  // Auto-nest the first time the nest view is opened with something to nest, so it never shows an
  // empty stage when a layout could be computed. Later geometry/setting changes re-nest via the
  // panel's explicit "Re-nest" / "Reshuffle" actions.
  $effect(() => {
    if (viewMode === 'nest' && !nest.hasRun && !nest.running && nest.canNest) void nest.run()
  })

  /** Capture a PNG photo of the lit stage (F-054 FR-6): reuse the F-043 snapshot + export port. */
  async function capturePhoto(): Promise<void> {
    if (!exportPng) return
    const bytes = (await takeSnapshot?.()) ?? null
    if (bytes) await exporter.runPng(bytes, panel.name, exportPng)
  }

  let calibrationOpen = $state(false)

  // Cockpit v2 shell state. The dock opens on "draw" — a new panel starts as geometry, and the
  // drawing tools are what the first click needs.
  let viewMode = $state<ViewMode>('design')
  // svelte-ignore state_referenced_locally
  let dockSection = $state<DockSection>(initialSection ?? 'draw')
  // A later request from the library (e.g. the hero's "Version history") switches the dock.
  $effect(() => {
    if (initialSection) dockSection = initialSection
  })
  // The bench-outputs drawer under the stage (cutting list / BOM / quote). Closed until asked for,
  // because it costs the canvas 266px.
  let drawerOpen = $state(false)
  let drawerTab = $state<DrawerTab>('cut')

  function openDrawer(tab: DrawerTab): void {
    drawerTab = tab
    drawerOpen = true
  }

  const selectedTextures = $derived(pieces.filter((p) => paint.selectedPieces.has(pieceKey(p))))
  function rotateTextures(degrees: number) {
    if (viewMode !== 'render' || !canPaint || !selectedTextures.length) return
    const patch = Object.fromEntries(
      selectedTextures.map((piece) => {
        const transform = textureTransformFor(piece)
        return [
          pieceKey(piece),
          { ...transform, rotationDeg: (transform.rotationDeg + degrees + 360) % 360 },
        ]
      }),
    )
    controller?.execute(setPieceTextureTransforms(patch))
  }
  const workspace = $derived(workspaces[viewMode])
  // What the active tool's next click does. The Draw palette and the status bar read the same line,
  // so the hint follows the pointer's attention rather than living in one place.
  const toolHint = $derived(
    edit.dimensionHint
      ? edit.dimensionHint
      : !workspace.materials
        ? workspace.hint
        : tools.activeId === 'guide' && tools.guideHint
          ? tools.guideHint
          : tools.activeId === 'arc' && tools.centerArc
            ? 'Click centre, start, then end direction.'
            : paint.mode === 'paint' && !assignments.selectedGlassId
              ? 'Choose glass before painting.'
              : activeTool({
                  toolId: tools.activeId,
                  paintMode: paint.mode,
                  barMode: reinforce.mode,
                }).hint,
  )

  const canDraw = $derived(workspace.geometry && !controller?.readOnly)
  const canPaint = $derived(workspace.materials && !controller?.readOnly)
  let returnView = $state<{ mode: ViewMode; section: DockSection } | null>(null)
  // Only transient UI state belongs here. Always revalidate IDs after edits in another view.
  function snapshot() {
    return {
      section: dockSection,
      zoom: viewport.transform,
      tool: tools.activeId,
      bar: reinforce.mode,
      reference: reference.selectedId,
      segments: [...selection.selected],
      pieces: [...paint.selectedPieces],
      paint: paint.mode,
    }
  }
  const memory: Partial<Record<ViewMode, ReturnType<typeof snapshot>>> = {}
  function switchView(mode: ViewMode) {
    if (mode === viewMode) return
    memory[viewMode] = snapshot()
    if (viewMode === 'light') light.stop()
    const saved = memory[mode]
    viewMode = mode
    dockSection = saved?.section ?? workspaces[mode].tasks[0]
    if (saved) viewport.transform = saved.zoom
    tools.deactivate()
    reinforce.setMode('off')
    reference.select(null)
    selection.clear()
    paint.setMode('off')
    if (canDraw && saved) {
      if (saved.tool !== 'select') tools.activate(saved.tool)
      reinforce.setMode(saved.bar)
      selection.replace(saved.segments.filter((id) => controller?.doc.segments[id]))
      if (saved.reference && reference.layers.some((l) => l.id === saved.reference))
        reference.select(saved.reference)
    }
    if (canPaint) {
      paint.setMode(saved?.paint ?? (mode === 'render' ? 'select' : 'off'))
      if (saved?.paint === 'select') {
        const ids = new Set(pieces.map(pieceKey))
        for (const id of saved.pieces) if (ids.has(id)) paint.selectedPieces.add(id)
      }
    }
  }
  function setViewMode(mode: ViewMode) {
    if (mode === viewMode) {
      if (!workspace.tasks.some((task) => task === dockSection)) openSection(workspace.tasks[0])
      return
    }
    returnView = null
    switchView(mode)
  }
  function openSection(section: DockSection) {
    dockSection = section
    if (section === 'draw' || section === 'trace') {
      if (section === 'draw') reference.select(null)
      else selection.clear()
      if (section === 'trace' || paint.active) tools.deactivate()
      reinforce.setMode('off')
      paint.setMode('off')
    }
    if ((section === 'glass' || section === 'texture') && canPaint) {
      tools.deactivate()
      reinforce.setMode('off')
      reference.select(null)
      selection.clear()
      if (section === 'texture' || !paint.active) paint.setMode('select')
    }
  }
  function jump(mode: ViewMode, section: DockSection) {
    if (mode !== viewMode) {
      returnView = { mode: viewMode, section: dockSection }
      switchView(mode)
    }
    openSection(section)
  }
  function jumpToPaint() {
    jump(taskView(viewMode, 'glass'), 'glass')
    if (canPaint) paint.setMode('paint')
  }
  function goBack() {
    if (!returnView) return
    const { mode, section } = returnView
    setViewMode(mode)
    dockSection = section
  }
  function readyTask(section: DockSection) {
    if (section === 'glass' && unassignedCount > 0) jumpToPaint()
    else if (section === 'glass') {
      jump(taskView(viewMode, section), section)
      if (canPaint) paint.setMode('select')
    } else jump(taskView(viewMode, section), section)
  }
  function drawShortcut() {
    if (!canDraw) return
    paint.setMode('off')
    reinforce.setMode('off')
    reference.select(null)
    dockSection = 'draw'
  }

  /** The full-size cartoon, reached from either Pattern panel. */
  function openTemplate(): void {
    if (!exportAvailable) return
    exporter.docType = 'tiled'
    exporter.open = true
  }

  // The per-piece note the cutting list shows: the most severe DRC violation touching that piece,
  // so a cutter reading the bench list sees what would go wrong before cutting it.
  const pieceNotes = $derived.by<Record<string, PieceNote>>(() => {
    const notes: Record<string, PieceNote> = {}
    for (const v of drc.result.violations) {
      for (const pieceId of v.pieceIds) {
        const blocking = v.severity === 'error'
        // Violations arrive most-severe first, so the first note for a piece is the one to show.
        if (!notes[pieceId] || (blocking && !notes[pieceId]!.blocking)) {
          notes[pieceId] = { text: v.title, blocking }
        }
      }
    }
    return notes
  })

  // Headline panel numbers for the inspector when nothing is selected: what this panel *is*.
  const panelStats = $derived<PanelStat[]>([
    { label: 'Pieces', value: String(pieces.length) },
    {
      label: 'Glass area',
      value: bomReport
        ? formatAreaLarge(
            bomReport.cutting.reduce((sum, g) => sum + g.netAreaMm2, 0),
            viewport.unit,
          )
        : '—',
    },
    {
      label: technique?.kind === 'foil' ? 'Foil seam' : 'Lead came',
      value: bomReport
        ? formatLength(
            technique?.kind === 'foil'
              ? (bomReport.foil?.netSeamLengthMm ?? 0)
              : bomReport.came.reduce((sum, c) => sum + c.netLengthMm, 0),
            viewport.unit,
          )
        : '—',
    },
    {
      label: 'Weight',
      value:
        bomWeight.grams >= 1000
          ? `${(bomWeight.grams / 1000).toFixed(2)} kg`
          : `${Math.round(bomWeight.grams)} g`,
    },
  ])

  /** What the Make section's cutting-list link summarises. */
  const cutSummary = $derived(
    bomReport
      ? `${pieces.length} piece${pieces.length === 1 ? '' : 's'} · ${formatAreaLarge(
          bomReport.cutting.reduce((sum, g) => sum + g.netAreaMm2, 0),
          viewport.unit,
        )} glass`
      : 'nothing to cut yet',
  )

  /** The mono one-liner in the dock header: the count that section is about. */
  const dockMeta = $derived.by(() => {
    switch (dockSection) {
      case 'draw':
        return `${segments.length} line${segments.length === 1 ? '' : 's'}`
      case 'glass':
        return `${Object.keys(projectGlasses).length} in project`
      case 'check': {
        const total = drc.summary.attention
        if (drc.running) return 'checking…'
        if (!drc.summary.current) return 'not run'
        return total === 0 ? 'clear' : `${total} issue${total === 1 ? '' : 's'}`
      }
      case 'make':
        return `${pieces.length} piece${pieces.length === 1 ? '' : 's'}`
      case 'cost':
        return controller?.doc.quote.currency.code ?? ''
      case 'history':
        return versions ? `${versions.snapshots.length} versions` : ''
    }
  })
</script>

{#snippet glassPanel()}
  {#if glassLibrary && canPaint}
    <GlassDock
      usageKnown={!!detection}
      session={paletteSession}
      {glassLibrary}
      {assignments}
      {paint}
      glasses={projectGlasses}
      execute={controller ? (command) => controller.execute(command) : undefined}
    />
  {:else}<p>Open an editable panel to choose glass.</p>{/if}
{/snippet}

{#snippet contextPanel()}
  {#if dockSection === 'print'}
    <p class="task-note">
      Print the full-size cartoon at 1:1. Measure the 100 mm test square before cutting.
    </p>
    {@render printPanel()}
  {:else if dockSection === 'sun' || dockSection === 'lighting'}
    <LightPanel {light} lightViewActive part={dockSection} />
  {:else if dockSection === 'texture'}
    <p class="task-note">
      Select a piece to rotate, scale or shift its grain in the inspector. Shift-click to select
      multiple pieces.
    </p>
    <p class="task-note" role="status">{selectedTextures.length} selected</p>
    <div class="turns">
      <button disabled={!selectedTextures.length} onclick={() => rotateTextures(-90)}
        >↶ Left 90°</button
      >
      <button disabled={!selectedTextures.length} onclick={() => rotateTextures(90)}
        >↷ Right 90°</button
      >
    </div>
    <div class="turns">
      <button disabled={!selectedTextures.length} onclick={() => rotateTextures(-45)}
        >↶ Left 45°</button
      >
      <button disabled={!selectedTextures.length} onclick={() => rotateTextures(45)}
        >↷ Right 45°</button
      >
    </div>
  {/if}
{/snippet}

{#snippet workspaceLinks()}
  {#if returnView || viewMode !== 'design'}
    <div class="workspace-links">
      {#if returnView}<button onclick={goBack}>← Back to {workspaces[returnView.mode].label}</button
        >{/if}
      {#if viewMode !== 'design' && !controller?.readOnly}<button
          onclick={() => jump('design', 'draw')}>Edit seams in Design ↗</button
        >{/if}
      {#if !workspace.materials && !controller?.readOnly}<button onclick={jumpToPaint}
          >Paint in Glass preview ↗</button
        >{/if}
    </div>
  {/if}
{/snippet}

{#snippet checkPanel()}
  <RulesPanel
    outsideDesign={viewMode !== 'design'}
    {drc}
    doc={controller?.doc}
    onRun={() => {
      if (drcInput) void drc.runNow(drcInput)
    }}
  />
{/snippet}

{#snippet historyPanel()}
  {#if versions}
    <VersionsPanel
      {versions}
      readOnly={controller?.readOnly ?? false}
      onShare={controller ? shareCopy : undefined}
      onEditCopy={editSharedCopy}
    />
  {/if}
{/snippet}

{#snippet makePanel()}
  <NumberingPanel
    scheme={numbering.scheme}
    onScheme={setScheme}
    onRenumber={renumberPieces}
    onSetCode={setGlassCode}
    pieceCount={pieces.length}
    unnumbered={unnumberedCount}
    {legend}
  />
{/snippet}
{#snippet printPanel()}
  <BenchOutputs
    {cutSummary}
    onOpenCutList={() => openDrawer('cut')}
    onPrintTemplate={exportAvailable && exportPdf ? openTemplate : undefined}
    templateSummary={print.tilingFor(printBounds)
      ? `${print.tilingFor(printBounds)!.tiles.length} tiles`
      : 'nothing to tile yet'}
  />
{/snippet}

{#snippet nestPanel()}
  <NestPanel
    part={dockSection === 'grain' ? 'grain' : 'sheets'}
    {nest}
    glasses={projectGlasses}
    unit={viewport.unit}
  />
{/snippet}

{#snippet costPanel()}
  <QuotePanel
    report={quoteReport}
    settings={controller?.doc.quote ?? defaultQuoteSettings()}
    onPatch={setQuote}
    smallestN={quote.smallestN}
    onSmallestN={(n) => (quote.smallestN = n)}
    onHighlight={(pieceIds, segmentIds) => bom.highlight(pieceIds, segmentIds)}
    onClearHighlight={() => bom.clearHighlight()}
    onSaveWorkshopDefault={priceBook ? saveWorkshopDefault : undefined}
    onLoadWorkshopDefault={priceBook ? loadWorkshopDefault : undefined}
  />
  {#if hasQuote}
    <button class="breakdown" onclick={() => openDrawer('quote')}>
      Full breakdown &amp; line items
    </button>
  {/if}
{/snippet}

<div class="shell">
  <TopBar
    title={panel.name}
    {controller}
    doc={controller?.doc}
    execute={controller ? (command) => controller.execute(command) : undefined}
    {viewMode}
    onViewMode={setViewMode}
    onExport={exportText || exportPdf ? openExport : undefined}
    exportEnabled={exportAvailable && pieces.length > 0}
    onImport={importSvg && controller ? openImport : undefined}
    {onLibrary}
    onGoTo={readyTask}
    pieceCount={pieces.length}
    {unassignedCount}
    {unnumberedCount}
    checksRun={drc.summary.current}
    errorCount={drc.summary.error}
    warningCount={drc.summary.warning}
    infoCount={drc.summary.info}
    geometryIssues={diagnostics.length}
    checking={drc.running}
  />
  <div class="body" class:outputs={drawerOpen}>
    <ActivityRail
      view={viewMode}
      active={dockSection}
      onSelect={openSection}
      attentionCount={drc.summary.attention}
    />
    {#snippet guidance()}
      {#if viewMode === 'design' && controller && !controller.readOnly && (gaps.length || (!pieces.length && !segments.length))}
        <div class="first-step" aria-live="polite">
          {#if gaps.length}
            <span
              >Snap the open ends together to close the shape. Circles mark free ends and crosses
              mark gaps.</span
            >
            <button onclick={locateGap}>Show open ends · {gaps.length}</button>
          {:else}
            <span
              >Start with a closed outline. Press R and click opposite corners, then draw a line
              across it.</span
            >
          {/if}
        </div>
      {/if}
    {/snippet}
    <DockPanel
      {edit}
      {guidance}
      context={contextPanel}
      links={workspaceLinks}
      section={dockSection}
      meta={dockMeta}
      {viewport}
      {tools}
      {paint}
      {reinforce}
      {snap}
      onClearGuides={controller ? () => controller.clearGuides() : undefined}
      symmetry={controller ? symmetry : undefined}
      {reference}
      onAddReference={importImage && controller ? openAddReference : undefined}
      editable={canDraw}
      glass={glassLibrary ? glassPanel : undefined}
      check={checkPanel}
      make={makePanel}
      cost={costPanel}
      history={versions ? historyPanel : undefined}
      nest={viewMode === 'nest' ? nestPanel : undefined}
    />
    <div class="stage">
      <div class="viewport">
        <Canvas
          {viewport}
          placement={canDraw && dockSection === 'trace' ? reference : undefined}
          referenceLayers={reference.renderLayers}
          resolveReferenceSource={reference.resolveSource}
          referenceVersion={reference.sourcesVersion}
          segments={shownSegments}
          {replicaSegments}
          symmetryAxes={viewMode === 'cartoon' ? [] : symmetryAxes}
          symmetryCenter={symmetry.active ? symmetry.center : null}
          symmetryDomain={viewMode === 'cartoon' ? null : symmetryDomain}
          previewReplicaShapes={viewMode === 'cartoon' ? [] : previewReplicaShapes}
          {bounds}
          panelRect={viewMode === 'design' ? panelFrame : null}
          panelInsetMm={panelInset}
          tools={canDraw ? tools : undefined}
          onDrawShortcut={drawShortcut}
          inactive={viewMode === 'nest'}
          snap={canDraw ? snap : undefined}
          edit={canDraw ? edit : undefined}
          selection={canDraw ? selection : undefined}
          paint={canPaint ? paint : undefined}
          {pieces}
          {diagnostics}
          showGlass={viewport.glassVisible}
          glassAssignments={assignments.effective}
          glasses={projectGlasses}
          selectedPieces={paint.selectedPieces}
          showPieces={viewport.piecesVisible}
          {hoveredPieceId}
          technique={techniqueRender && viewMode === 'design' && !viewport.leadWidthVisible
            ? { ...techniqueRender, centreLines: true }
            : techniqueRender}
          {cutContours}
          showCuts={viewport.cutsVisible}
          violations={drc.markers}
          selectedViolationKey={drc.selectedKey}
          {reinforcements}
          reinforce={canDraw ? reinforce : undefined}
          cartoon={viewMode === 'cartoon'}
          showNumbers={viewport.numbersVisible}
          numberLabels={numbering.labels}
          numberPlacements={numbering.placements}
          {printTiles}
          bomHighlightPieces={bom.highlightPieces}
          bomHighlightSegments={bom.highlightSegments}
          snapshotRegister={(fn) => (takeSnapshot = fn)}
          renderMode={viewMode === 'render'}
          {backlight}
          {textureTransformFor}
          lightMode={viewMode === 'light'}
          sun={light.sun}
          projection={light.projection}
          lightTextures={controller?.doc.light.showTextures ?? true}
          photoGrain={controller?.doc.light.photoGrain ?? false}
          onCapturePhoto={exportPng ? capturePhoto : undefined}
        />
        {#if canDraw}
          <ReferenceOverlay controller={reference} {viewport} />
        {/if}
        {#if viewMode === 'nest'}
          <NestView
            result={nest.result}
            stale={nest.stale}
            glasses={projectGlasses}
            unit={viewport.unit}
            busy={nest.running}
            onCuttingList={() => openDrawer('cut')}
          />
        {/if}
        {#if controller?.readOnly}
          <div class="readonly-banner" role="status">
            <span>Read-only shared file</span>
            <button type="button" onclick={editSharedCopy}>Edit a copy</button>
          </div>
        {/if}

        <!-- Overlay visibility and viewport controls sit on the canvas they act on (Cockpit v2). -->
        {#if viewMode === 'design' || viewMode === 'render'}
          <OverlaysChip
            {viewport}
            lead={technique?.kind === 'lead'}
            design={viewMode === 'design'}
          />
        {/if}
        {#if viewMode !== 'nest'}
          <ViewportChip
            {viewport}
            onFit={() => viewport.zoomToFit(bounds)}
            onCalibrate={() => (calibrationOpen = true)}
          />
        {/if}
      </div>

      <!-- Bench outputs get real width, under the stage rather than squeezed into the dock. -->
      {#if drawerOpen}
        <OutputDrawer
          tab={drawerTab}
          onTab={(t) => (drawerTab = t)}
          onClose={() => (drawerOpen = false)}
          report={bomReport}
          quote={quoteReport}
          unit={viewport.unit}
          sort={bom.sort}
          onSort={(s) => (bom.sort = s)}
          factors={controller?.doc.bom ?? defaultBomSettings()}
          onSetFactor={setBomFactor}
          {bom}
          notes={pieceNotes}
          onExportCsv={bomReport && exportText ? exportCutListCsv : undefined}
        />
      {/if}
    </div>
    {#if viewMode !== 'nest'}
      <Inspector
        readOnly={!canDraw}
        origin={viewport.measurementOrigin}
        unit={viewport.unit}
        {viewMode}
        {edit}
        {selection}
        {paint}
        {reinforce}
        {reference}
        {assignments}
        {numbering}
        onSetNumber={setPieceNumber}
        doc={controller?.doc}
        {pieces}
        execute={controller ? (command) => controller.execute(command) : undefined}
        {panelStats}
        {legend}
        scheme={numbering.scheme}
        violations={drc.result.violations}
        onQuickFix={(v) => drc.applyQuickFix(v)}
        light={controller ? light : undefined}
        onPrintTemplate={exportAvailable && exportPdf ? openTemplate : undefined}
        onAutotrace={openTrace}
      />
    {/if}
  </div>
  <StatusBar
    {viewport}
    {snap}
    widthMm={panel.widthMm}
    heightMm={panel.heightMm}
    hint={controller?.readOnly ? 'Read-only shared file' : toolHint}
    onToggleDrawer={() => (drawerOpen = !drawerOpen)}
    {drawerOpen}
  />
</div>

<CalibrationDialog
  bind:open={calibrationOpen}
  {viewport}
  onClose={() => (calibrationOpen = false)}
/>

<ExportDialog
  controller={exporter}
  {previewDocument}
  onReview={() => {
    exporter.open = false
    setViewMode('design')
    dockSection = 'check'
  }}
  {print}
  {bom}
  {quote}
  bounds={printBounds}
  pieceCount={pieces.length}
  {hasBom}
  {hasQuote}
  drcErrorCount={drc.summary.error}
  drcWarningCount={drc.summary.warning}
  checksRun={drc.summary.current}
  cutFailures={blockedCuts ? invalidCuts : []}
  panelSize={formatLength(panel.widthMm, viewport.unit) +
    ' × ' +
    formatLength(panel.heightMm, viewport.unit)}
  techniqueName={technique?.kind === 'foil' ? 'Copper foil' : 'Lead came'}
  {unassignedCount}
  {unnumberedCount}
  onCalibration={exportPdf ? () => void print.calibration(exportPdf!) : undefined}
  onExport={runOutput}
/>

<ImportDialog controller={importer} onImport={runImport} />

<TraceDialog controller={tracer} onTrace={runTrace} />

<style>
  .first-step {
    display: grid;
    gap: var(--space-2);
    font: var(--text-body);
  }
  .first-step button {
    cursor: pointer;
    padding: var(--space-2);
    color: var(--cobalt-600);
    background: var(--surface-page);
    border: 1px solid currentColor;
    border-radius: var(--radius-sm);
  }

  /* Cockpit v2: the 44px readiness strip is gone — readiness is one meter in the top bar — so the
     shell is three rows and the canvas gets the space back. */
  .shell {
    display: grid;
    grid-template-rows: auto 1fr auto;
    /* `minmax(0, 1fr)`, not the implicit `auto`: an auto column sizes to the widest row's
       max-content, so the top bar's chips would stretch the whole shell past the window. */
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas:
      'menu'
      'body'
      'status';
    height: 100vh;
    width: 100vw;
    overflow: hidden;
  }

  .body {
    grid-area: body;
    display: flex;
    min-width: 0;
    min-height: 0;
  }

  /* The stage stacks the canvas over the bench-outputs drawer. */
  .stage {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  /* The positioned ancestor for the canvas chips, banner and overlays. */
  .viewport {
    container-type: inline-size;
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    overflow: hidden;
  }

  /* Cost → the wide quote breakdown in the drawer. */
  .breakdown {
    margin-top: var(--space-3);
    padding: 10px 11px;
    width: 100%;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-sm);
    background: var(--paper-0);
    color: var(--ink-900);
    font: 600 12.5px/1.2 var(--font-sans);
    text-align: left;
    cursor: pointer;
  }

  .breakdown:hover {
    border-color: var(--border-strong);
  }

  /* Read-only shared file banner (F-055 FR-8), pinned to the top of the canvas stage. */
  .readonly-banner {
    position: absolute;
    top: 12px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: 5px 6px 5px 14px;
    border-radius: var(--radius-full);
    background: var(--ink-950);
    color: var(--paper-0);
    font: 600 12px/1 var(--font-sans);
    box-shadow: var(--shadow-modal);
    z-index: 6;
  }

  .readonly-banner button {
    border: none;
    border-radius: var(--radius-full);
    background: var(--paper-0);
    color: var(--ink-950);
    font: 600 12px/1 var(--font-sans);
    padding: 5px 11px;
    cursor: pointer;
  }
  /* Give both tables and the canvas a useful width when the side panels consume most of the window. */
  @media (max-width: 1500px) {
    .body.outputs {
      display: grid;
      grid-template-columns: auto auto minmax(0, 1fr) auto;
      grid-template-rows: minmax(0, 1fr) min(34vh, 266px);
      grid-template-areas: 'rail dock canvas inspector' 'rail outputs outputs outputs';
    }
    .outputs .stage {
      display: contents;
    }
    .outputs .viewport {
      grid-area: canvas;
      min-width: 0;
    }
  }
  .turns {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .turns button {
    padding: 8px 12px;
    font: var(--text-small);
    background: var(--paper-0);
    border-radius: var(--radius-full);
    border: 1px solid var(--border-strong);
    cursor: pointer;
  }
  .turns button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .workspace-links {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px 14px;
    border-top: 1px solid var(--border-subtle);
  }
  .workspace-links button {
    background: transparent;
    border: 0;
    text-align: left;
    padding: 5px 0;
    font: 600 12px/1.3 var(--font-sans);
    color: var(--cobalt-600);
    cursor: pointer;
  }
  .workspace-links button:hover {
    text-decoration: underline;
  }
  .task-note {
    font: var(--text-small);
    color: var(--text-muted);
    margin: 0 0 var(--space-3);
  }
</style>
