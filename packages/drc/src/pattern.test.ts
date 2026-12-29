import { PATTERN_KINDS, perimeterAllowance } from '@vitrum/core'
import { createEmptyProject, createPanelProject, addSegment, createSegment } from '@vitrum/model'
import { line, vec2 } from '@vitrum/geometry'
import { expect, it } from 'vitest'
import { planPattern, patternCommand } from './pattern'

const spec = { kind: 'brick', rows: 4, columns: 5, strength: 0.5 } as const
const panel = createPanelProject({
  name: 'Test',
  widthMm: 400,
  heightMm: 600,
  units: 'mm',
  technique: 'lead',
})
for (const kind of PATTERN_KINDS) {
  for (const technique of ['lead', 'foil'] as const) {
    it(
      'welds a full ' + kind + ' panel with ' + technique + ' perimeter and reversible edits',
      () => {
        const project = { ...panel, technique: { ...panel.technique, kind: technique } }
        const { design, command, summary } = planPattern(project, { ...spec, kind })
        const inset = perimeterAllowance(project.technique).mm
        expect(design.pieces).toHaveLength(20)
        expect(design.diagnostics).toEqual([])
        expect(design.pieces.reduce((a, p) => a + p.area, 0)).toBeCloseTo(
          (400 - 2 * inset) * (600 - 2 * inset),
        )
        expect(summary.parameters.strength).toBe(0.5)
        expect(command.invert(project).apply(design.project)).toEqual(project)
      },
    )
  }
}
it('compares valid strengths without changing piece count or mutating the source', () => {
  const { summary, alternatives, design } = planPattern(panel, { ...spec, strength: 0.8 }, true)
  expect(alternatives).toHaveLength(4)
  expect(design.pieces).toHaveLength(20)
  expect(summary.parameters.strength).toBeLessThan(0.8)
  for (const other of alternatives) {
    expect(summary.counts.error).toBeLessThanOrEqual(other.counts.error)
    if (summary.counts.error === other.counts.error) {
      expect(summary.counts.warning).toBeLessThanOrEqual(other.counts.warning)
      if (summary.counts.warning === other.counts.warning)
        expect(summary.minAreaMm2).toBeGreaterThanOrEqual(other.minAreaMm2 - 0.01)
    }
  }
  expect(panel.segments).toEqual({})
})
it('protects existing work, validates dimensions and parameters, and preserves guides', () => {
  const guide = createSegment(line(vec2(0, 0), vec2(100, 50)), 'construction')
  const guided = addSegment(guide).apply(panel)
  const drawn = patternCommand(guided, spec).apply(guided)
  expect(drawn.segments[guide.id]).toEqual(guide)
  expect(() => patternCommand(drawn, spec)).toThrow(/blank/)
  expect(() => patternCommand(createEmptyProject(), spec)).toThrow(/sized/)
  expect(() => patternCommand(panel, { ...spec, rows: 10000 })).toThrow(/parameters/)
  expect(() => patternCommand(panel, { ...spec, strength: NaN })).toThrow(/parameters/)
})
