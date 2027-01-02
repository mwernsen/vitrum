import type { Constraint } from '@vitrum/model'

// One 24-unit stroke grid for the inspector, selection toolbar and sketch.
export const symbols = {
  regular: 'M12 2l9 5v10l-9 5-9-5V7z M12 12h.01',
  circular: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0 M9 12h6 M12 9v6',
  fixed: 'M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4 M12 15v2',
  horizontal: 'M3 19h18 M8 4v10 M16 4v10 M8 9h8',
  vertical: 'M5 3v18 M10 6l5 12 5-12',
  midpoint: 'M2 9h20 M3 6v6 M21 6v6 M12 9l5 9H7z',
  coincident: 'M3 21l6-6 M15 9l6-6 M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0 M12 12h.01',
  parallel: 'M4 20L11 4 M13 20l7-16',
  perpendicular: 'M3 20h18 M12 20V4 M12 14h6v6',
  collinear: 'M2 19l7-5 M15 10l7-5 M12 12h.01 M6 13l4 4 M14 7l4 4',
  normal: 'M2 20h20 M12 20V7 M12 14h6v6 M9 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  symmetric: 'M12 2v4 M12 10v4 M12 18v4 M3 6l5 6-5 6z M21 6l-5 6 5 6z',
  concentric: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0 M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0',
  equalRadius: 'M3 21V4h5a4 4 0 1 1 0 8H3 M7 12l5 9 M15 10h7 M15 15h7',
  tangent: 'M2 20h20 M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0',
  onCurve: 'M2 18Q3 8 9 7 M15 7Q21 8 22 18 M9 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  equal: 'M4 8h16 M4 16h16',
  onLine: 'M2 17l7-3.5 M15 10.5L22 7 M9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  length: 'M3 5v14 M21 5v14 M3 12h18 M7 9l-4 3 4 3 M17 9l4 3-4 3',
  distance:
    'M4 17a2 2 0 1 0 0 4 2 2 0 1 0 0-4 M20 3a2 2 0 1 0 0 4 2 2 0 1 0 0-4 M6 17L18 7 M6 13v4h4 M14 7h4v4',
  angle: 'M21 19H3L16 4 M14 19a11 11 0 0 0-4-8',
  radius: 'M3 5A16 16 0 0 1 20 21 M5 20L16 10 M11 10h5v5 M3 20h4 M5 18v4',
  diameter: 'M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0 M4 21L20 3',
} as const

export function symbolFor(rule: Constraint, length = false): keyof typeof symbols {
  switch (rule.kind) {
    case 'pin':
      return 'fixed'
    case 'relation':
      return rule.relation === 'coincident' && rule.target.kind === 'midpoint'
        ? 'midpoint'
        : rule.relation
    case 'dimension':
      return length && rule.measure === 'distance' ? 'length' : rule.measure
    case 'alignment':
      return rule.mode === 'equalSpans' || rule.mode === 'equalSides' ? 'equal' : rule.mode
    default:
      return rule.kind
  }
}
