import type { CutContour, Piece } from '@vitrum/core'

/** One indexed decision per piece, shared by production preflight and scene builders. */
export function resolveCuts(pieces: readonly Piece[], contours: readonly CutContour[]) {
  const index = new Map(contours.map((c) => [c.pieceId, c]))
  return pieces.map((piece) => {
    const cut = index.get(piece.id)
    if (!cut) return { piece, reason: 'Missing cut contour' }
    if (cut.degenerate) return { piece, reason: 'Too small for the cutting allowance' }
    if (
      cut.holeRings.length !== piece.holeRings.length ||
      [cut.ring, ...cut.holeRings].some(
        (r) => r.length < 3 || r.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y)),
      )
    )
      return { piece, reason: 'Incomplete cut contour' }
    return { piece, cut }
  })
}
