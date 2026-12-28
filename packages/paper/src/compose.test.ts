import type { BBox } from '@vitrum/geometry'
import { vec2, type Vec2 } from '@vitrum/geometry'
import { describe, expect, it } from 'vitest'

import { clipPolyline } from './clip'
import { buildPrintDocument } from './compose'
import { forEachOp, type DrawOp, type PageContent } from './page'
import {
  DEFAULT_INCLUDE,
  DEFAULT_MARGIN_MM,
  DEFAULT_OVERLAP_MM,
  type PrintOptions,
  type PrintScene,
} from './scene'
import { computeTiling } from './tiling'
import { paperSize } from './units'

const A4 = paperSize('a4')!
const BOUNDS: BBox = { min: vec2(0, 0), max: vec2(500, 200) }

function scene(overrides: Partial<PrintScene> = {}): PrintScene {
  return {
    contentBounds: BOUNDS,
    // One long horizontal lead line spanning the whole panel, crossing every vertical seam.
    network: [{ points: [vec2(0, 100), vec2(500, 100)], role: 'lead', widthMm: 1.2 }],
    cutLines: [],
    pieces: [
      {
        ring: [vec2(20, 20), vec2(120, 20), vec2(120, 120), vec2(20, 120)],
        holeRings: [],
        fillColor: '#cc3344',
        label: 'A1',
        labelAt: vec2(70, 70),
        labelRadiusMm: 20,
      },
    ],
    legend: [{ code: 'A', name: 'Ruby', manufacturer: 'Spectrum', color: '#cc3344', count: 1 }],
    ...overrides,
  }
}

function options(overrides: Partial<PrintOptions> = {}): PrintOptions {
  return {
    paper: A4,
    orientation: 'portrait',
    marginMm: DEFAULT_MARGIN_MM,
    overlapMm: DEFAULT_OVERLAP_MM,
    content: 'cartoon',
    include: DEFAULT_INCLUDE,
    projectName: 'Test panel',
    ...overrides,
  }
}

/** All polyline ops inside a page's first top-level content group (excludes margin chrome). */
function contentPolylines(page: PageContent): Vec2[][] {
  const group = page.ops.find((o): o is Extract<DrawOp, { kind: 'group' }> => o.kind === 'group')
  const out: Vec2[][] = []
  if (group) forEachOp(group.ops, (op) => op.kind === 'polyline' && out.push([...op.points]))
  return out
}

function textStrings(page: PageContent): string[] {
  const out: string[] = []
  forEachOp(page.ops, (op) => {
    if (op.kind === 'text') out.push(op.text)
  })
  return out
}

describe('buildPrintDocument', () => {
  it('prints the jig, glass and came separately at actual size', () => {
    const opts = options({
      content: 'assembly',
      include: { ...DEFAULT_INCLUDE, alignmentMarks: false, numbers: false },
    })
    const frame = { min: vec2(2, 2), max: vec2(498, 198) }
    const ring = [vec2(5, 5), vec2(150, 5), vec2(150, 99), vec2(5, 99)]
    const input = scene({ assemblyFrame: frame, cutLines: [ring] })
    const doc = buildPrintDocument(input, opts)
    const group = doc.pages[1]!.ops.find((op) => op.kind === 'group')!
    const lines = group.ops.filter((op) => op.kind === 'polyline')
    expect(lines.map((l) => l.stroke.widthMm)).toEqual([0.3, 0.9, 0.9, 0.2])
    expect(lines.find((l) => l.stroke.widthMm === 0.9)!.points).toContainEqual(vec2(12, 12))
    expect(lines.find((l) => l.stroke.widthMm === 0.3)!.points).toContainEqual(vec2(15, 109))
    expect(lines.find((l) => l.stroke.dashMm)!).toMatchObject({
      stroke: { widthMm: 0.2 },
      points: [vec2(10, 110), vec2(200, 110)],
    })
    expect(() => buildPrintDocument({ ...input, cutLines: [] }, opts)).toThrow(
      'Incomplete cut contours',
    )
  })

  it('emits an overview page plus one page per tile, all at the sheet size', () => {
    const t = computeTiling({
      contentBounds: BOUNDS,
      pageWidthMm: 210,
      pageHeightMm: 297,
      marginMm: DEFAULT_MARGIN_MM,
      overlapMm: DEFAULT_OVERLAP_MM,
    })
    const doc = buildPrintDocument(scene(), options())
    expect(doc.pages).toHaveLength(1 + t.tiles.length)
    expect(doc.pages[0]!.label).toBe('overview')
    for (const page of doc.pages) {
      expect(page.widthMm).toBeCloseTo(210, 9)
      expect(page.heightMm).toBeCloseTo(297, 9)
    }
  })

  it('omits the overview page when not requested', () => {
    const doc = buildPrintDocument(
      scene(),
      options({ include: { ...DEFAULT_INCLUDE, overviewMap: false } }),
    )
    expect(doc.pages[0]!.label).toBe('A1')
  })

  it('FR-3: every part of the panel content appears on a tile (nothing clipped away)', () => {
    // Isolate the network line by disabling marks, then reconstruct its world extent across tiles.
    const opts = options({ include: { ...DEFAULT_INCLUDE, alignmentMarks: false } })
    const t = computeTiling({
      contentBounds: BOUNDS,
      pageWidthMm: 210,
      pageHeightMm: 297,
      marginMm: opts.marginMm,
      overlapMm: opts.overlapMm,
    })
    const doc = buildPrintDocument(scene(), opts)
    let minX = Infinity
    let maxX = -Infinity
    doc.pages.slice(1).forEach((page, i) => {
      const tile = t.tiles[i]!
      for (const run of contentPolylines(page)) {
        for (const p of run) {
          const worldX = p.x - opts.marginMm + tile.worldRect.x
          minX = Math.min(minX, worldX)
          maxX = Math.max(maxX, worldX)
        }
      }
    })
    expect(minX).toBeCloseTo(0, 6)
    expect(maxX).toBeCloseTo(500, 6)
  })

  it('FR-2: the overlap band geometry is identical on both adjacent tiles', () => {
    const opts = options({ include: { ...DEFAULT_INCLUDE, alignmentMarks: false } })
    const t = computeTiling({
      contentBounds: BOUNDS,
      pageWidthMm: 210,
      pageHeightMm: 297,
      marginMm: opts.marginMm,
      overlapMm: opts.overlapMm,
    })
    const doc = buildPrintDocument(scene(), opts)
    const tileA = t.tiles.find((x) => x.col === 0 && x.row === 0)!
    const tileB = t.tiles.find((x) => x.col === 1 && x.row === 0)!
    const pageA = doc.pages[1 + t.tiles.indexOf(tileA)]!
    const pageB = doc.pages[1 + t.tiles.indexOf(tileB)]!

    // Reconstruct each page's content to world space, then re-clip to the shared band. The band
    // geometry must be bit-for-bit identical on both sheets (that is what makes them tape together).
    const band = {
      x: tileB.worldRect.x,
      y: BOUNDS.min.y - 10,
      w: tileA.worldRect.x + tileA.worldRect.w - tileB.worldRect.x,
      h: BOUNDS.max.y - BOUNDS.min.y + 20,
    }
    const bandGeometry = (page: PageContent, tile: typeof tileA): Vec2[][] =>
      contentPolylines(page).flatMap((run) =>
        clipPolyline(
          run.map((p) =>
            vec2(p.x - opts.marginMm + tile.worldRect.x, p.y - opts.marginMm + tile.worldRect.y),
          ),
          band,
        ),
      )

    const inA = bandGeometry(pageA, tileA)
    const inB = bandGeometry(pageB, tileB)
    expect(inA.length).toBeGreaterThan(0)
    expect(inA).toEqual(inB)
  })

  it('FR-4: the overview page labels every tile in the grid', () => {
    const doc = buildPrintDocument(scene(), options())
    const overviewText = textStrings(doc.pages[0]!)
    for (const tile of doc.pages.slice(1)) expect(overviewText).toContain(tile.label)
  })

  it('includes a calibration ruler caption on each tile', () => {
    const doc = buildPrintDocument(scene(), options())
    for (const page of doc.pages.slice(1)) {
      expect(textStrings(page).some((s) => s.includes('100 mm'))).toBe(true)
    }
  })

  it('render content emits glass-coloured polygon fills; cartoon does not', () => {
    const render = buildPrintDocument(scene(), options({ content: 'render' }))
    const cartoon = buildPrintDocument(scene(), options({ content: 'cartoon' }))
    const fills = (page: PageContent): number => {
      let n = 0
      forEachOp(page.ops, (op) => {
        if (op.kind === 'polygon' && op.fill?.color === '#cc3344') n++
      })
      return n
    }
    expect(fills(render.pages[1]!)).toBeGreaterThan(0)
    expect(fills(cartoon.pages[1]!)).toBe(0)
  })
})

it('rejects missing cut paths while keeping cartoon previews available', () => {
  expect(() => buildPrintDocument(scene(), options({ content: 'cut' }))).toThrow(
    'Incomplete cut contours',
  )
  expect(() => buildPrintDocument(scene(), options())).not.toThrow()
})

it('puts a true 100 mm calibration square on one landscape page', async () => {
  const { buildCalibrationDocument } = await import('./compose')
  const doc = buildCalibrationDocument(options({ orientation: 'landscape' }))
  expect(doc.pages).toHaveLength(1)
  expect(doc.pages[0]).toMatchObject({ widthMm: 297, heightMm: 210 })
  expect(doc.pages[0]!.ops).toContainEqual(
    expect.objectContaining({ kind: 'rect', rect: { x: 98.5, y: 55, w: 100, h: 100 } }),
  )
})
