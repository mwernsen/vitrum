import { bboxOfPoints, flattenCurve, type Vec2 } from '@vitrum/geometry'
import type { Piece, PieceSegment } from '../pieces/types'

/** Shared coordinates for the review dialog and headless PNG. Keep fills and holes aligned. */
export function schematic(segments: readonly PieceSegment[]) {
  if (!segments.length) throw Error('No output geometry to preview.')
  const lines = segments.map((s) => flattenCurve(s.geometry, 0.1))
  const { min, max } = bboxOfPoints(lines.flat())
  const scale = Math.max(max.x - min.x, max.y - min.y, 1) / 960
  const path = (points: readonly Vec2[]) =>
    'M' +
    points.map((p) => [32 + (p.x - min.x) / scale, 32 + (p.y - min.y) / scale].join(',')).join(' ')
  return {
    width: Math.ceil(64 + (max.x - min.x) / scale),
    height: Math.ceil(64 + (max.y - min.y) / scale),
    paths: lines.map(path),
    fillPath: (piece: Piece) =>
      [piece.ring, ...piece.holeRings].map((r) => path(r) + 'Z').join(' '),
  }
}
