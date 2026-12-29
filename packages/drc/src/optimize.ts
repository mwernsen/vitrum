import { pieceKey } from '@vitrum/core'
import { removeSegment, sequence, type Command, type Project } from '@vitrum/model'
import { inspectProject } from './pattern'
import { quickFixCommand } from './quickfix'
import type { RunResult } from './types'

type View = ReturnType<typeof inspectProject>
function* candidates(view: View, checks: RunResult, allowMerges: boolean) {
  const { project, pieces } = view
  for (const { quickFix } of checks.violations) {
    if (quickFix && project.nodes[quickFix.keepNodeId] && project.nodes[quickFix.dropNodeId])
      yield { command: quickFixCommand(quickFix), merge: false }
  }
  if (!allowMerges || project.symmetry.mode !== 'none') return
  // Only remove a whole internal seam shared by two unpainted pieces.
  const small = new Set(
    checks.violations.filter((v) => v.ruleId === 'min-piece-size').flatMap((v) => v.pieceIds),
  )
  for (const p of pieces) {
    if (!small.has(p.id)) continue
    for (const { segmentId } of p.boundary) {
      if (project.segments[segmentId]?.role !== 'lead') continue
      const sides = pieces.filter((q) =>
        q.boundary.some((b) => b.segmentId === segmentId && Math.abs(b.tEnd - b.tStart) > 0.999999),
      )
      if (sides.length === 2 && sides.every((q) => !view.effective.has(pieceKey(q))))
        yield { command: removeSegment(segmentId), merge: true }
    }
  }
}

/** Recheck after each accepted change. Bound work even on noisy scans. */
export function optimizeDesign(project: Project, allowMerges = false) {
  let view = inspectProject(project)
  let checks = view.check()
  const before = checks.counts
  const commands: Command[] = []
  let attempts = 0,
    merges = 0
  search: while (attempts < 16) {
    for (const { command, merge } of candidates(view, checks, allowMerges)) {
      if (++attempts > 16) break search
      const next = inspectProject(command.apply(view.project))
      if (
        merge
          ? next.pieces.length !== view.pieces.length - 1
          : next.pieces.length < view.pieces.length
      )
        continue
      if ([...view.effective].some(([key, glass]) => next.effective.get(key) !== glass)) continue
      const result = next.check()
      const a = checks.counts,
        b = result.counts
      if (b.error > a.error || b.error + b.warning >= a.error + a.warning) continue
      commands.push(command)
      if (merge) merges++
      view = next
      checks = result
      continue search
    }
    break
  }
  return {
    command: commands.length ? sequence(commands) : undefined,
    fixes: commands.length,
    merges,
    before,
    after: checks.counts,
  }
}
