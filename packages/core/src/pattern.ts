import { line, vec2 } from '@vitrum/geometry'
import { MAX_PANEL_MM } from './newPanel'
import { perimeterAllowance, type TechniqueSettings } from './technique'
import type { SegmentDraft } from './tools'

export const PATTERN_KINDS = ['brick', 'fan', 'chevron'] as const
export const PATTERN_LIMITS = {
  minCount: 2,
  maxCount: 10,
  minStrength: 0.1,
  maxStrength: 0.8,
} as const
export interface PatternSpec {
  kind: (typeof PATTERN_KINDS)[number]
  rows: number
  columns: number
  strength: number
}

/** Full-panel centreline network. Split every rail at both neighbouring rows' joints
 * so T-junctions are welded by the normal drawing command, even in a single batch. */
export function patternDrafts(
  size: { width: number; height: number },
  technique: TechniqueSettings,
  spec: PatternSpec,
): SegmentDraft[] {
  const { kind, rows, columns, strength } = spec
  const { minCount, maxCount, minStrength, maxStrength } = PATTERN_LIMITS
  if (
    !PATTERN_KINDS.includes(kind) ||
    ![rows, columns].every((n) => Number.isInteger(n) && n >= minCount && n <= maxCount) ||
    !Number.isFinite(strength) ||
    strength < minStrength ||
    strength > maxStrength
  )
    throw Error('Invalid pattern parameters.')
  const inset = perimeterAllowance(technique).mm
  if (
    ![size.width, size.height].every(
      (n) => Number.isFinite(n) && n <= MAX_PANEL_MM && n > 2 * inset,
    )
  )
    throw Error('Invalid panel size for this perimeter.')
  const width = size.width - 2 * inset
  const height = size.height - 2 * inset
  const drafts: SegmentDraft[] = []
  const joints = Array.from({ length: rows + 1 }, () => new Set<number>())
  const y = (row: number) => inset + (height * row) / rows
  function x(column: number, row: number, level: number) {
    if (column === 0) return inset
    if (column === columns) return inset + width
    const t = column / columns
    // Fan seams converge towards a finite base, avoiding a single crowded joint.
    if (kind === 'fan') return inset + width * (t + ((0.5 - t) * strength * level) / rows)
    const phase = kind === 'brick' ? row : level
    return inset + (width * (column + ((phase % 2 ? 1 : -1) * strength) / 2)) / columns
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c <= columns; c++) {
      const a = x(c, r, r),
        b = x(c, r, r + 1)
      joints[r]!.add(a)
      joints[r + 1]!.add(b)
      drafts.push({
        role: c === 0 || c === columns ? 'border' : 'lead',
        geometry: line(vec2(a, y(r)), vec2(b, y(r + 1))),
      })
    }
  }
  joints.forEach((xs, r) => {
    const sorted = [...xs].sort((a, b) => a - b)
    for (let i = 1; i < sorted.length; i++) {
      drafts.push({
        role: r === 0 || r === rows ? 'border' : 'lead',
        geometry: line(vec2(sorted[i - 1]!, y(r)), vec2(sorted[i]!, y(r))),
      })
    }
  })
  return drafts
}
