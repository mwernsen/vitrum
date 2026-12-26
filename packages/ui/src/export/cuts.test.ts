import { pieceKey } from '@vitrum/core'
import { line, vec2 } from '@vitrum/geometry'
import { addSegment, createSegment, createEmptyProject } from '@vitrum/model'
import { buildDxf, buildSvg, buildPrintDocument } from '@vitrum/paper'
import { expect, it } from 'vitest'

import { DocumentController } from '../document/controller.svelte'
import { createFakeHost } from '../document/fakeHost'
import { buildPrintScene } from '../print/scene'
import { PrintController } from '../print/controller.svelte'

import { ExportController } from './controller.svelte'
import { buildExportScene } from './scene'
import { resolveCuts } from './cuts'

it.each(['lead', 'foil'] as const)(
  'uses the same %s inset for print and vector output after reopen',
  async (kind) => {
    const host = createFakeHost()
    const c = new DocumentController(host)
    try {
      const project = createEmptyProject()
      c.openCopyProject({ ...project, technique: { ...project.technique, kind } })
      const corners = [vec2(0, 0), vec2(100, 0), vec2(100, 100), vec2(0, 100)]
      corners.forEach((v, i) =>
        c.execute(addSegment(createSegment(line(v, corners[(i + 1) % 4]!)))),
      )
      await c.save()
      await c.openPath(c.currentPath!)
      const { pieces } = c.detect()
      expect(pieces).toHaveLength(1)
      const cutContours = c.cutContours(pieces)
      const inputs = {
        pieces,
        cutContours,
        segments: c.outputNetwork(),
        leadWidthMm: () => 1,
        contentBounds: pieces[0]!.bbox,
        pieceKeyOf: pieceKey,
        glassFor: () => undefined,
        glasses: {},
        labelFor: () => 'A1',
        placementFor: () => undefined,
        reinforcements: [],
        legend: [],
      }
      const design = buildExportScene(inputs)
      const print = buildPrintScene(inputs)
      const ring = design.pieces[0]!.cutRing!
      expect(print.cutLines).toEqual([ring])
      expect(Math.min(...ring.map((p) => p.x))).toBeGreaterThan(0)
      const exporter = new ExportController()
      exporter.svgFlavor = 'cut'
      expect(buildSvg(design, exporter.svgOptions('test'))).toContain('A1')
      expect(buildDxf(design, exporter.dxfOptions('test'))).toContain('CUT')
      const printer = new PrintController()
      printer.content = 'cut'
      expect(buildPrintDocument(print, printer.optionsFor('test')).pages.length).toBeGreaterThan(0)
      const failed = [{ ...cutContours[0]!, degenerate: true }]
      expect(resolveCuts(pieces, failed)[0]?.reason).toBeTruthy()
      expect(() =>
        buildPrintDocument(
          buildPrintScene({ ...inputs, cutContours: failed }),
          printer.optionsFor('test'),
        ),
      ).toThrow('Incomplete')
    } finally {
      c.dispose()
    }
  },
)
