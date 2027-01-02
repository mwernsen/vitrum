import { arcSweep, vec2, type Vec2 } from '@vitrum/geometry'
import type { Project, Segment } from './types'

// Persist semantic references, never the temporary screen position or a hit-test index.
// A midpoint keeps its original anchors if the rail is later split.
export type MovablePoint = { readonly kind: 'node' | 'center'; readonly id: string }
export type SketchPoint =
  MovablePoint | { readonly kind: 'midpoint'; readonly a: string; readonly b: string }

export function pointKey(p: SketchPoint): string {
  return p.kind === 'midpoint'
    ? 'midpoint:' + JSON.stringify([p.a, p.b].sort())
    : p.kind + ':' + p.id
}
export function pointPosition(doc: Project, p: SketchPoint): Vec2 | undefined {
  switch (p.kind) {
    case 'node':
      return doc.nodes[p.id]?.pos
    case 'center': {
      const g = doc.segments[p.id]?.geometry
      return g?.kind === 'arc' ? g.center : undefined
    }
    case 'midpoint': {
      const a = doc.nodes[p.a]?.pos,
        b = doc.nodes[p.b]?.pos
      return a && b && p.a !== p.b ? vec2((a.x + b.x) / 2, (a.y + b.y) / 2) : undefined
    }
  }
}

export function sketchPoints(s: Segment): SketchPoint[] {
  if (s.role === 'construction' && s.geometry.kind === 'line') return []
  const [a, b] = s.endpoints
  const ends: SketchPoint[] = [
    { kind: 'node', id: a },
    { kind: 'node', id: b },
  ]
  switch (s.geometry.kind) {
    case 'line':
      return [...ends, { kind: 'midpoint', a, b }]
    case 'arc':
      return [
        { kind: 'center', id: s.id },
        ...(arcSweep(s.geometry) >= Math.PI * 2 - 1e-9 ? [] : ends),
      ]
    case 'cubic':
      return ends
  }
}
