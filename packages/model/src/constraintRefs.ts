import { add, type Vec2 } from '@vitrum/geometry'
import { constraintKey, type Constraint } from './constraints'
import type { MovablePoint, SketchPoint } from './sketchPoints'
import type { Project } from './types'

// A single traversal for dependency discovery and copying. Never infer identity
// from coordinates, which may coincide on different objects.
function mapRule(
  r: Constraint,
  edge: (id: string) => string,
  node: (id: string) => string,
  position: (at: Vec2) => Vec2,
): Constraint {
  const move = (p: MovablePoint): MovablePoint => ({
    ...p,
    id: p.kind === 'center' ? edge(p.id) : node(p.id),
  })
  const point = (p: SketchPoint): SketchPoint =>
    p.kind === 'midpoint' ? { ...p, a: node(p.a), b: node(p.b) } : move(p)
  switch (r.kind) {
    case 'fixed':
      return { ...r, node: node(r.node), at: position(r.at) }
    case 'pin':
      return { ...r, point: move(r.point), at: position(r.at) }
    case 'midpoint':
      return { ...r, node: node(r.node), a: node(r.a), b: node(r.b) }
    case 'relation':
      return { ...r, point: move(r.point), target: point(r.target) }
    case 'vertical':
    case 'horizontal':
      return { ...r, segment: edge(r.segment) }
    case 'dimension': {
      const label = r.label ? { label: position(r.label) } : {}
      if ('from' in r) return { ...r, ...label, from: point(r.from), to: point(r.to) }
      if ('first' in r) return { ...r, ...label, first: edge(r.first), second: edge(r.second) }
      if ('ref' in r) return { ...r, ...label, ref: move(r.ref), edge: edge(r.edge) }
      return { ...r, ...label, edge: edge(r.edge) }
    }
    case 'alignment':
      if ('sides' in r) return { ...r, sides: r.sides.map((s) => s.map(edge)) }
      if ('axis' in r) return { ...r, left: move(r.left), right: move(r.right), axis: edge(r.axis) }
      if ('ref' in r) return { ...r, ref: move(r.ref), edge: edge(r.edge) }
      if ('first' in r) return { ...r, first: edge(r.first), second: edge(r.second) }
      return { ...r, edge: edge(r.edge) }
  }
}
export function constraintReferences(r: Constraint) {
  const edges = new Set<string>(),
    nodes = new Set<string>()
  mapRule(
    r,
    (id) => {
      edges.add(id)
      return id
    },
    (id) => {
      nodes.add(id)
      return id
    },
    (p) => p,
  )
  return { edges, nodes }
}
export function copyConstraints(
  doc: Project,
  edges: ReadonlyMap<string, string>,
  nodes: ReadonlyMap<string, string>,
  offset: Vec2,
) {
  const result: Record<string, Constraint> = {}
  for (const r of Object.values(doc.constraints)) {
    let complete = true
    const remap = (map: ReadonlyMap<string, string>) => (id: string) => {
      const to = map.get(id)
      if (!to) complete = false
      return to ?? id
    }
    const copy = mapRule(r, remap(edges), remap(nodes), (p) => add(p, offset))
    if (complete) result[constraintKey(copy)] = copy
  }
  return result
}
