import { arcSweep, type Vec2 } from '@vitrum/geometry'
import {
  pointKey,
  pointPosition,
  sketchPoints,
  nodeRef,
  type Constraint,
  type Project,
  type Segment,
  type SketchPoint,
} from '@vitrum/model'
import { relationLabel } from './relations'

// All inspector behaviour (filtering, labels and highlighting) uses the same
// semantic references. Never infer ownership from overlapping screen positions.
function references(r: Constraint): { edges: string[]; points: SketchPoint[] } {
  switch (r.kind) {
    case 'fixed':
      return { edges: [], points: [nodeRef(r.node)] }
    case 'pin':
      return { edges: [], points: [r.point] }
    case 'midpoint':
      return { edges: [], points: [nodeRef(r.node), { kind: 'midpoint', a: r.a, b: r.b }] }
    case 'relation':
      return { edges: [], points: [r.point, r.target] }
    case 'horizontal':
    case 'vertical':
      return { edges: [r.segment], points: [] }
    case 'alignment':
      if ('sides' in r) return { edges: r.sides.flat(), points: [] }
      if (r.mode === 'circular') return { edges: [r.edge], points: [] }
      if ('axis' in r) return { edges: [r.axis], points: [r.left, r.right] }
      return 'ref' in r
        ? { edges: [r.edge], points: [r.ref] }
        : { edges: [r.first, r.second], points: [] }
    case 'dimension':
      if ('ref' in r) return { edges: [r.edge], points: [r.ref] }
      if ('from' in r) return { edges: [], points: [r.from, r.to] }
      return { edges: 'edge' in r ? [r.edge] : [r.first, r.second], points: [] }
  }
}

function edgeName(s: Segment) {
  if (s.role === 'construction') return s.geometry.kind === 'line' ? 'Guide' : 'Guide circle'
  switch (s.geometry.kind) {
    case 'line':
      return 'Line'
    case 'arc':
      return arcSweep(s.geometry) >= 2 * Math.PI - 1e-9 ? 'Circle' : 'Arc'
    case 'cubic':
      return 'Bézier'
  }
}
export interface ConstraintRow {
  id: string
  rule: Constraint
  label: string
  detail: string
  segments: Segment[]
  lengthDimension: boolean
  locations: Vec2[]
  keys: Set<string>
}

export function constraintRows(doc: Project): ConstraintRow[] {
  const owners = new Map<string, Segment[]>()
  const names = new Map<string, string>()
  const counts = new Map<string, number>()
  const nodeNumbers = new Map(Object.keys(doc.nodes).map((id, i) => [id, i + 1]))
  for (const s of Object.values(doc.segments)) {
    const type = edgeName(s)
    const number = (counts.get(type) ?? 0) + 1
    counts.set(type, number)
    names.set(s.id, type + ' ' + number)
    for (const p of sketchPoints(s)) {
      const k = pointKey(p)
      const list = owners.get(k) ?? []
      list.push(s)
      owners.set(k, list)
    }
  }
  const describe = (p: SketchPoint) => {
    if (p.kind === 'center') return names.get(p.id) + ' centre'
    if (p.kind !== 'midpoint') return 'Point ' + nodeNumbers.get(p.id)
    const edge = owners.get(pointKey(p))?.[0]
    return edge
      ? names.get(edge.id)!
      : 'Points ' + nodeNumbers.get(p.a) + '–' + nodeNumbers.get(p.b)
  }
  return Object.entries(doc.constraints).map(([id, rule]) => {
    const { edges, points } = references(rule)
    const keys = new Set(points.map(pointKey))
    let label = relationLabel(rule)
    let detail = [...edges.map((e) => names.get(e)), ...points.map(describe)].join(' · ')
    if (rule.kind === 'alignment' && 'sides' in rule)
      detail = rule.sides.length + ' sides · ' + names.get(edges[0]!)
    if (rule.kind === 'dimension') {
      label = {
        normal: 'Perpendicular distance',
        distance: 'Distance',
        angle: 'Angle',
        diameter: 'Diameter',
        radius: 'Radius',
      }[rule.measure]
      if ('from' in rule && rule.from.kind === 'node' && rule.to.kind === 'node') {
        const line = owners.get(pointKey({ kind: 'midpoint', a: rule.from.id, b: rule.to.id }))?.[0]
        if (line) {
          label = 'Length'
          detail = names.get(line.id)!
          edges.push(line.id)
        }
      }
    }
    const segments = new Set(edges.map((e) => doc.segments[e]!))
    for (const edge of segments) for (const p of sketchPoints(edge)) keys.add(pointKey(p))
    const locations: Vec2[] = []
    for (const p of points) {
      const at = pointPosition(doc, p)
      if (at) locations.push(at)
      const attached = owners.get(pointKey(p)) ?? []
      if (!edges.length || rule.kind === 'alignment' || 'ref' in rule)
        for (const s of attached) segments.add(s)
      if (p.kind === 'midpoint') {
        for (const n of [p.a, p.b]) keys.add(pointKey(nodeRef(n)))
        // A split rail still uses the original anchors. Highlight both
        // spans if they meet at the constrained junction.
        if (!attached.length) {
          const junction = points.find((q) => q.kind === 'node')
          if (junction?.kind === 'node')
            for (const s of owners.get(pointKey(junction)) ?? []) {
              if (s.endpoints.includes(p.a) || s.endpoints.includes(p.b)) segments.add(s)
            }
        }
      }
    }
    return {
      id,
      rule,
      label,
      detail,
      lengthDimension: 'from' in rule && edges.length > 0,
      segments: [...segments],
      locations,
      keys,
    }
  })
}
