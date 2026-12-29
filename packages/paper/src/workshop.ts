import type { BomReport, LengthUnit } from '@vitrum/core'
import { strToU8, zipSync } from 'fflate'
import { buildBomDocument } from './bom'
import { bomToCsv } from './bomCsv'
import { buildCalibrationDocument, buildPrintDocument } from './compose'
import { renderPdf } from './pdf'
import type { PrintOptions, PrintScene } from './scene'

/** One immutable scene and one bill of materials for all workshop outputs. */
export async function buildWorkshopArchive(
  scene: PrintScene,
  report: BomReport,
  options: PrintOptions,
  unit: LengthUnit,
) {
  const { projectName } = options
  const print = {
    ...options,
    include: { ...options.include, numbers: true, alignmentMarks: true, calibrationRuler: true },
  }
  const files: Record<string, Uint8Array> = {}
  for (const content of ['cartoon', 'assembly', 'cut'] as const) {
    files[content + '.pdf'] = await renderPdf(buildPrintDocument(scene, { ...print, content }))
  }
  files['calibration.pdf'] = await renderPdf(buildCalibrationDocument(print))
  files['cut-list.pdf'] = await renderPdf(buildBomDocument(report, { projectName, unit }))
  files['cut-list.csv'] = strToU8(bomToCsv(report, unit))
  return zipSync(files, { level: 1 })
}
