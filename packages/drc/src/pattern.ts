import {
  computeCutContours,
  detectPieces,
  expandNetwork,
  patternDrafts,
  pieceOrbits,
  resolveGeneration,
  type PatternSpec,
} from '@vitrum/core'
import { addSegmentsWelded, outputSegments, type Project } from '@vitrum/model'
import { runChecks } from './run'

/** Prepare an immutable project for headless inspection or candidate scoring. */
export function inspectProject(project: Project) {
  const segments = expandNetwork(outputSegments(project), project.symmetry)
  if (segments.length > 2000) throw Error('Too many output segments for inspection (maximum 2000).')
  const detection = detectPieces(segments)
  const { pieces, diagnostics, lineage } = detection
  const symLineage = pieceOrbits(pieces, project.symmetry)
  const { effective } = resolveGeneration(
    pieces,
    lineage,
    project.assignments,
    new Map(),
    symLineage,
  )
  const check = () =>
    runChecks({
      project,
      pieces,
      diagnostics,
      cutContours: computeCutContours(pieces, segments, project.technique),
      assignedKeys: [...effective.keys()],
      effectiveGlass: Object.fromEntries(effective),
    })
  return {
    project,
    segments,
    pieces,
    diagnostics,
    effective,
    check,
    detection: { ...detection, symLineage },
  }
}

export function patternCommand(project: Project, spec: PatternSpec) {
  const size = project.settings.panelSize
  if (!size || outputSegments(project).length || project.symmetry.mode !== 'none')
    throw Error('Use a blank, sized panel with symmetry off. Construction guides may stay.')
  return addSegmentsWelded(
    { segments: [], nodes: project.nodes },
    patternDrafts(size, project.technique, spec),
  )
}

/** Keep panel dimensions and piece count fixed. Prefer fewer errors, then warnings,
 * then a larger smallest piece. Stable ties preserve the requested strength. */
export function planPattern(project: Project, spec: PatternSpec, optimize = false) {
  const strengths = new Set([spec.strength, ...(optimize ? [0.2, 0.35, 0.5, 0.65] : [])])
  const candidates = [...strengths]
    .map((strength) => {
      const parameters = { ...spec, strength }
      const command = patternCommand(project, parameters)
      const design = inspectProject(command.apply(project))
      const { counts, violations } = design.check()
      const minAreaMm2 = Math.min(...design.pieces.map((p) => p.area))
      const summary = {
        parameters,
        counts,
        minAreaMm2,
        rules: [...new Set(violations.map((v) => v.ruleId))],
      }
      return { design, command, summary }
    })
    .filter(
      (c) => c.design.pieces.length === spec.rows * spec.columns && !c.design.diagnostics.length,
    )
  if (!candidates.length)
    throw Error('Unable to form the requested closed pieces. Reduce the pattern density.')
  candidates.sort(
    ({ summary: a }, { summary: b }) =>
      a.counts.error - b.counts.error ||
      a.counts.warning - b.counts.warning ||
      Math.round(b.minAreaMm2 * 100) - Math.round(a.minAreaMm2 * 100),
  )
  const best = candidates[0]!
  return { ...best, alternatives: candidates.slice(1).map((c) => c.summary) }
}
