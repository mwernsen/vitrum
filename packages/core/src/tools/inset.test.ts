import { line, vec2 } from '@vitrum/geometry'
import { expect, it } from 'vitest'
import { planInset } from './inset'
import { rectangleDrafts } from './shapes'

const frame = rectangleDrafts(vec2(3, 3), vec2(197, 97), 'border').map((s, i) => ({
  ...s,
  id: String(i),
}))
it('uses the adjusted frame when no border exists and rejects invalid distances', () => {
  expect(planInset([], frame, 10).drafts).toEqual(rectangleDrafts(vec2(13, 13), vec2(187, 87)))
  for (const d of [NaN, Infinity, -1, 0, 47, 50]) expect(planInset([], frame, d).drafts).toEqual([])
  expect(planInset([], [], 10).error).toBeTruthy()
})
it('uses split outer rails and rejects gaps or diagonal edges instead of silently falling back', () => {
  const rail = (x: number, y: number, end: number) => ({
    id: String(x),
    role: 'border' as const,
    geometry: line(vec2(x, y), vec2(end, 3)),
  })
  const split = [...frame.slice(1), rail(3, 3, 100), rail(100, 3, 197)]
  expect(planInset(split, [], 10).drafts).toHaveLength(4)
  expect(planInset(split.slice(1), frame, 10).drafts).toHaveLength(0)
  expect(planInset([...frame.slice(1), rail(3, 10, 197)], frame, 10).drafts).toHaveLength(0)
})
