import { arc, cubic, line, vec2, pointAt, equals } from '@vitrum/geometry'
import { expect, it } from 'vitest'
import { detectPieces, type PieceSegment } from '../pieces'
import { pickOffsetPath, offsetDistance, offsetDrafts } from './offset'
import { ellipseDrafts, rectangleDrafts, regularPolygonDrafts } from './shapes'
import type { DrawGeometry } from './types'

const p = vec2
const edge = (a: string, b: string, geometry: DrawGeometry): PieceSegment => ({
  id: a + b,
  geometry,
  endpoints: [a, b],
  role: 'lead',
})
const ring = rectangleDrafts(p(0, 0), p(100, 60)).map((s, i) =>
  edge(String(i), String((i + 1) % 4), s.geometry),
)
it('walks an internal rectangle in either direction and mitres all corners', () => {
  const path = pickOffsetPath(ring, [], p(50, 1), 2, 'Connected')
  expect(path).toHaveLength(4)
  expect(offsetDistance(path, p(40, 10))).toBeCloseTo(10)
  expect(offsetDrafts(path, 10)).toEqual(rectangleDrafts(p(10, 10), p(90, 50)))
  expect(offsetDrafts(path, -10)).toEqual(rectangleDrafts(p(-10, -10), p(110, 70)))
  expect(offsetDrafts(path, 31)).toEqual([])
  expect(pickOffsetPath(ring, [], p(50, 1), 2, 'Single')).toHaveLength(1)
  expect(pickOffsetPath(ring, [], p(50, 1), 2, 'Tangent')).toHaveLength(1)
})
it('orients reversed spans and stops at branches unless a tangent continuation is unique', () => {
  const segments = [
    edge('a', 'b', line(p(0, 0), p(20, 0))),
    edge('c', 'b', line(p(40, 0), p(20, 0))),
    edge('b', 'd', line(p(20, 0), p(20, 20))),
  ]
  expect(pickOffsetPath(segments, [], p(5, 0), 1, 'Connected')).toHaveLength(1)
  const path = pickOffsetPath(segments, [], p(5, 0), 1, 'Tangent')
  expect(path).toHaveLength(2)
  expect(offsetDrafts(path, -3)[1]?.geometry).toEqual(line(p(20, -3), p(40, -3)))
})
it('selects only the boundary of the clicked piece across a divider', () => {
  const segments = [...ring, edge('p', 'q', line(p(40, 0), p(40, 60)))]
  const { pieces } = detectPieces(segments)
  const path = pickOffsetPath(segments, pieces, p(20, 25), 1, 'Piece')
  expect(path).toHaveLength(4)
  const drafts = offsetDrafts(path, offsetDistance(path, p(10, 25)))
  expect(drafts).toHaveLength(4)
  for (const { geometry } of drafts) expect([10, 30]).toContain(pointAt(geometry, 0).x)
})
it('retains exact radii and rejects collapsed arcs', () => {
  const circle = arc(p(0, 0), 25, 0, Math.PI * 2, true)
  expect(offsetDrafts([circle], 5)[0]?.geometry).toEqual({ ...circle, radius: 20 })
  expect(offsetDrafts([circle], 25)).toEqual([])
  expect(offsetDrafts([{ ...circle, ccw: false }], 5)[0]?.geometry).toMatchObject({ radius: 30 })
})
it('offsets an arched head and its tangent rails', () => {
  const path = [
    line(p(0, 50), p(0, 0)),
    arc(p(20, 0), 20, Math.PI, 2 * Math.PI, true),
    line(p(40, 0), p(40, 50)),
  ]
  const result = offsetDrafts(path, 5)
  expect(result).toHaveLength(3)
  expect(result[1]?.geometry).toMatchObject({ kind: 'arc', radius: 15 })
})
it('handles a Bézier, an ellipse and a regular polygon', () => {
  expect(offsetDrafts([cubic(p(0, 0), p(10, 20), p(30, 20), p(40, 0))], 2).length).toBeGreaterThan(
    0,
  )
  for (const shape of [
    ellipseDrafts(p(0, 0), 50, 30),
    regularPolygonDrafts(p(0, 0), p(20, 0), 6),
  ]) {
    const drafts = offsetDrafts(
      shape.map((s) => s.geometry),
      2,
    )
    expect(drafts.length).toBeGreaterThanOrEqual(shape.length)
    for (const [i, d] of drafts.entries())
      expect(
        equals(pointAt(d.geometry, 1), pointAt(drafts[(i + 1) % drafts.length]!.geometry, 0)),
      ).toBe(true)
  }
})
