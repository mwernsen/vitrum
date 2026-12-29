import { expect, it } from 'vitest'
import { optimizeDesign } from './optimize'
import { nearMissScene } from './test/scenes'

it('reuses weld fixes as a single reversible improvement', () => {
  const project = { ...nearMissScene().project, assignments: {} }
  const plan = optimizeDesign(project)
  expect(plan.after.error).toBeLessThan(plan.before.error)
  const command = plan.command!
  expect(command.invert(project).apply(command.apply(project))).toEqual(project)
})
