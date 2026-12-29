import { vec2, type BBox } from '@vitrum/geometry'
import { fireEvent, render, screen } from '@testing-library/svelte'
import { describe, expect, it, vi } from 'vitest'

import { BomController } from '../bom/controller.svelte'
import { PrintController } from '../print/controller.svelte'
import { QuoteController } from '../quote/controller.svelte'

import { ExportController } from './controller.svelte'
import ExportDialog from './ExportDialog.svelte'

const BOUNDS: BBox = { min: vec2(0, 0), max: vec2(600, 800) }

function props(overrides: Partial<Parameters<typeof ExportDialog>[1]> = {}) {
  const controller = new ExportController()
  controller.open = true
  return {
    controller,
    print: new PrintController(),
    bom: new BomController(),
    quote: new QuoteController(),
    bounds: BOUNDS,
    pieceCount: 3,
    hasBom: true,
    hasQuote: true,
    drcErrorCount: 0,
    checksRun: true,
    onExport: vi.fn(),
    ...overrides,
  }
}

describe('ExportDialog (F-043, consolidated)', () => {
  it('opens the workshop pattern with print settings collapsed', () => {
    render(ExportDialog, props())
    expect(screen.getByText('Separate cutting pages')).toBeInTheDocument()
    expect(screen.getByText('Print settings').closest('details')).not.toHaveAttribute('open')
    expect(screen.getByRole('button', { name: 'Export PDF' })).toBeEnabled()
  })

  it('switches to design files and reveals SVG flavour + hides numbers for linework', async () => {
    const p = props()
    p.controller.docType = 'design-files'
    render(ExportDialog, p)
    expect(screen.getByText(/1 mm in the file is 1 mm/)).toBeInTheDocument()
    // Linework is pure geometry — no piece-numbers toggle.
    expect(screen.queryByText('Include piece numbers')).not.toBeInTheDocument()
  })

  it('shows the cut note + numbers toggle for the cut flavour', () => {
    const p = props()
    p.controller.docType = 'design-files'
    p.controller.svgFlavor = 'cut'
    render(ExportDialog, p)
    expect(screen.getByText(/one closed path per piece/)).toBeInTheDocument()
    expect(screen.getByText('Include piece numbers')).toBeInTheDocument()
  })

  it('shows the tiled 1:1 template options + tile-count summary', () => {
    const p = props()
    p.controller.docType = 'tiled'
    render(ExportDialog, p)
    expect(screen.getByText(/tiles/)).toBeInTheDocument()
    expect(screen.getByText(/\d+ pages/)).toBeInTheDocument()
    expect(screen.getByText(/100%/)).toBeInTheDocument()
    expect(screen.getByText('Alignment marks')).toBeInTheDocument()
  })

  it('warns and disables export when tiled margins leave no printable area', () => {
    const p = props()
    p.controller.docType = 'tiled'
    p.print.marginMm = 2000
    render(ExportDialog, p)
    expect(screen.getByText(/no printable area/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Export PDF' })).toBeDisabled()
  })

  it('offers PDF/CSV for the cutting list, disabled when no BOM', () => {
    const p = props({ hasBom: false })
    p.controller.docType = 'bom'
    render(ExportDialog, p)
    expect(screen.getByText(/cutting list and bill of materials/)).toBeInTheDocument()
    expect(screen.getByText(/Assign glass to pieces/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Export PDF' })).toBeDisabled()
  })

  it('describes the PNG snapshot type', () => {
    const p = props()
    p.controller.docType = 'png'
    render(ExportDialog, p)
    expect(screen.getByText(/PNG raster snapshot/)).toBeInTheDocument()
  })

  it('warns about DRC errors but keeps export enabled (policy: warn)', () => {
    render(ExportDialog, props({ drcErrorCount: 3 }))
    expect(screen.getByRole('alert')).toHaveTextContent(/3 outstanding design rule errors/)
    expect(screen.getByRole('button', { name: 'Export PDF' })).toBeEnabled()
  })

  it('disables export when there are no pieces', () => {
    render(ExportDialog, props({ pieceCount: 0 }))
    expect(screen.getByRole('button', { name: 'Export PDF' })).toBeDisabled()
  })

  it('fires onExport on click', async () => {
    const p = props()
    render(ExportDialog, p)
    await fireEvent.click(screen.getByRole('button', { name: 'Export PDF' }))
    expect(p.onExport).toHaveBeenCalledOnce()
  })
})

it('identifies an uncuttable piece and lets the maker locate it', async () => {
  const locate = vi.fn()
  const p = props({ cutFailures: [{ label: 'A4', reason: 'Missing cut contour', locate }] })
  p.controller.docType = 'tiled'
  p.print.content = 'cut'
  render(ExportDialog, p)
  expect(screen.getByRole('button', { name: 'Export PDF' })).toBeDisabled()
  await fireEvent.click(screen.getByRole('button', { name: /Locate A4/ }))
  expect(locate).toHaveBeenCalledOnce()
})

it('sets print content from the task and offers calibration independently', async () => {
  const onCalibration = vi.fn()
  const p = props({
    panelSize: '240 mm × 300 mm',
    techniqueName: 'Copper foil',
    onCalibration,
    unassignedCount: 1,
  })
  render(ExportDialog, p)
  await fireEvent.click(screen.getByText('Print settings'))
  expect(p.controller.docType).toBe('tiled')
  expect(p.print.content).toBe('assembly')
  expect(screen.getByText(/1 piece without glass/)).toBeInTheDocument()
  await fireEvent.click(screen.getByText('Save one-page calibration PDF'))
  expect(onCalibration).toHaveBeenCalledOnce()
  expect(p.onExport).not.toHaveBeenCalled()
  await fireEvent.click(screen.getByText('Workshop'))
  expect(p.print.content).toBe('assembly')
  await fireEvent.click(screen.getByText('Presentation'))
  expect(p.controller.pdfScaleMode).toBe('fit')
  await fireEvent.click(screen.getByText('Materials'))
  expect(p.controller.docType).toBe('bom')
})

it('previews the extra cutting page without offering tile controls on a single sheet', async () => {
  const bounds = { min: vec2(0, 0), max: vec2(150, 260) }
  const p = props({ bounds })
  render(ExportDialog, {
    ...p,
    previewDocument: () =>
      p.print.documentFor(
        {
          contentBounds: bounds,
          assemblyFrame: bounds,
          pieces: [],
          network: [],
          cutLines: [],
          legend: [],
        },
        'Test',
      ),
  })
  expect(screen.queryByText('Alignment marks')).toBeNull()
  expect(screen.getByRole('img', { name: 'Print preview A1' })).toBeInTheDocument()
  await fireEvent.click(screen.getByText('Separate cutting pages'))
  await fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
  expect(screen.getByRole('img', { name: 'Print preview Cut A1' })).toBeInTheDocument()
})
