import type { BBox } from '@vitrum/geometry'
import {
  buildCalibrationDocument,
  buildPrintDocument,
  computeTiling,
  measureTiling,
  DEFAULT_MARGIN_MM,
  DEFAULT_OVERLAP_MM,
  orientedSize,
  paperSize,
  renderPdf,
  type Orientation,
  type PaperSize,
  type PrintContent,
  type PrintOptions,
  type PrintScene,
  type Tiling,
} from '@vitrum/paper'

/** Writes generated PDF bytes to the host (native dialog on desktop, download in the browser). */
export type SavePdf = (suggestedName: string, bytes: Uint8Array) => Promise<string | null>

/**
 * The reactive owner of the print dialog's settings (F-041). It holds the paper/orientation/margins/
 * overlap/content/include state as runes, derives the tile grid for the live canvas preview, and runs
 * the export through `@vitrum/paper` (build the {@link PdfDoc} → render vector PDF → hand the bytes to
 * the host). All the actual geometry lives in the pure package; this class is just the UI seam.
 */
export class PrintController {
  open = $state(false)

  paperId = $state<string>('a4')
  orientation = $state<Orientation | 'auto'>('auto')
  separateCuts = $state(false)
  marginMm = $state(DEFAULT_MARGIN_MM)
  overlapMm = $state(DEFAULT_OVERLAP_MM)
  content = $state<PrintContent>('assembly')
  /** Custom sheet size (mm), used when `paperId === 'custom'`. */
  customWidthMm = $state(210)
  customHeightMm = $state(297)

  includeNumbers = $state(true)
  includeGlassCodes = $state(true)
  includeAlignmentMarks = $state(true)
  includePageLabels = $state(true)
  includeCalibrationRuler = $state(true)
  includeOverviewMap = $state(true)

  /** Export progress + result, surfaced in the dialog footer. */
  exporting = $state(false)
  errorMessage = $state<string | null>(null)
  lastSavedPath = $state<string | null>(null)

  /** The resolved paper size (a named size, or the user's custom dimensions). */
  get paper(): PaperSize {
    if (this.paperId === 'custom') {
      return {
        id: 'custom',
        label: 'Custom',
        widthMm: Math.max(1, this.customWidthMm),
        heightMm: Math.max(1, this.customHeightMm),
      }
    }
    return paperSize(this.paperId) ?? paperSize('a4')!
  }

  /** The current settings as a {@link PrintOptions} for a given project. */
  optionsFor(projectName: string, bounds?: BBox): PrintOptions {
    const orientation = this.orientationFor(bounds)
    const grid = bounds && this.measure(bounds, orientation)
    const multi = !grid || grid.cols * grid.rows > 1
    return {
      paper: this.paper,
      orientation,
      marginMm: this.marginMm,
      overlapMm: this.overlapMm,
      content: this.content,
      include: {
        numbers: this.includeNumbers,
        glassCodes: this.includeGlassCodes,
        alignmentMarks: multi && this.includeAlignmentMarks,
        pageLabels: multi && this.includePageLabels,
        calibrationRuler: this.includeCalibrationRuler,
        overviewMap: multi && this.includeOverviewMap,
      },
      projectName,
    }
  }

  private measure(bounds: BBox, orientation: Orientation) {
    const { widthMm, heightMm } = orientedSize(this.paper, orientation)
    return measureTiling({
      contentBounds: bounds,
      pageWidthMm: widthMm,
      pageHeightMm: heightMm,
      marginMm: this.marginMm,
      overlapMm: this.overlapMm,
    })
  }

  orientationFor(bounds?: BBox): Orientation {
    if (this.orientation !== 'auto') return this.orientation
    if (!bounds) return 'portrait'
    const p = this.measure(bounds, 'portrait')
    const l = this.measure(bounds, 'landscape')
    return l.cols * l.rows < p.cols * p.rows ? 'landscape' : 'portrait'
  }

  layoutError =
    'Margins leave no printable area or the layout exceeds 500 sheets. Check paper, margins and overlap.'

  tilingFor(bounds: BBox | null): Tiling | null {
    if (!bounds) return null
    try {
      const grid = this.measure(bounds, this.orientationFor(bounds))
      if (grid.rows * grid.cols > 500) return null
      return computeTiling(grid)
    } catch {
      return null
    }
  }

  documentFor(scene: PrintScene, projectName: string) {
    if (!this.tilingFor(scene.contentBounds)) throw new Error(this.layoutError)
    const options = this.optionsFor(projectName, scene.contentBounds)
    const doc = buildPrintDocument(scene, options)
    if (!this.separateCuts || options.content !== 'assembly') return doc
    const cuts = buildPrintDocument(scene, {
      ...options,
      content: 'cut',
      include: { ...options.include, overviewMap: false },
    })
    return {
      ...doc,
      pages: [...doc.pages, ...cuts.pages.map((page) => ({ ...page, label: 'Cut ' + page.label }))],
    }
  }

  /**
   * Build and export the PDF. Resolves to the saved path (null if the user cancelled the save
   * dialog). Errors are captured into `errorMessage` rather than thrown, so the dialog can show them.
   */
  async calibration(savePdf: SavePdf): Promise<void> {
    this.exporting = true
    this.errorMessage = null
    try {
      const bytes = await renderPdf(buildCalibrationDocument(this.optionsFor('Calibration')))
      await savePdf('Vitrum-calibration.pdf', bytes)
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : String(error)
    } finally {
      this.exporting = false
    }
  }

  async export(scene: PrintScene, projectName: string, savePdf: SavePdf): Promise<string | null> {
    this.exporting = true
    this.errorMessage = null
    try {
      const doc = this.documentFor(scene, projectName)
      const bytes = await renderPdf(doc)
      const name = `${sanitize(projectName)}-1to1.pdf`
      const path = await savePdf(name, bytes)
      this.lastSavedPath = path
      return path
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : String(error)
      return null
    } finally {
      this.exporting = false
    }
  }
}

/** A filesystem-friendly base filename from a project name. */
function sanitize(name: string): string {
  const trimmed = name
    .trim()
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return trimmed || 'panel'
}
