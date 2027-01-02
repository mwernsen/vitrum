import { pointKey, type SketchPoint } from './sketchPoints'
import type { Project } from './types'

// Sparse elimination keeps disconnected sketches independent. A DOF is a
// direction of local motion, not a count of the constraints in the inspector.
type Row = Map<number, number>
const tolerance = 1e-7
function accumulate(row: Row, key: number, value: number) {
  const sum = (row.get(key) ?? 0) + value
  if (Math.abs(sum) < 1e-10) row.delete(key)
  else row.set(key, sum)
}
function reduce(row: Row, basis: Map<number, Row>) {
  for (const [col, pivot] of basis) {
    const factor = row.get(col)
    if (factor === undefined) continue
    row.delete(col)
    for (const [key, value] of pivot) accumulate(row, key, -factor * value)
  }
}
function insert(row: Row, basis: Map<number, Row>) {
  reduce(row, basis)
  let best = -1,
    size = tolerance
  for (const [key, value] of row)
    if (Math.abs(value) > size) {
      best = key
      size = Math.abs(value)
    }
  if (best === -1) return false
  const divisor = row.get(best)!
  row.delete(best)
  for (const [key, v] of row) row.set(key, v / divisor)
  basis.set(best, row)
  return true
}

export class Mobility {
  readonly redundant = new Set<string>()
  readonly radii = new Map<string, number>()
  readonly controls = new Map<string, number>()
  readonly points = new Map<string, number>()
  private basis = new Map<number, Row>()
  private independent = new Set<string>()
  equation(row: Row, owner?: string) {
    const norm = Math.hypot(...row.values())
    if (norm < 1e-10) return
    for (const [key, v] of row) row.set(key, v / norm)
    const useful = insert(row, this.basis)
    if (!owner) return
    if (useful) {
      this.independent.add(owner)
      this.redundant.delete(owner)
    } else if (!this.independent.has(owner)) this.redundant.add(owner)
  }
  // Project just the selected coordinates onto the remaining free variables.
  // Repeated nodes and coordinates linked by equations count only once.
  degrees(doc: Project, edges: readonly string[], points: readonly SketchPoint[] = []) {
    const local = new Map<number, Row>()
    const project = (row: Row) => {
      reduce(row, this.basis)
      insert(row, local)
    }
    const scalar = (i: number) => project(new Map([[i, 1]]))
    const point = (p: SketchPoint) => {
      if (p.kind === 'midpoint') {
        const a = this.points.get('node:' + p.a)!,
          b = this.points.get('node:' + p.b)!
        for (const axis of [0, 1])
          project(
            new Map([
              [a + axis, 0.5],
              [b + axis, 0.5],
            ]),
          )
      } else {
        const i = this.points.get(pointKey(p))
        if (i !== undefined) {
          scalar(i)
          scalar(i + 1)
        }
      }
    }
    for (const p of points) point(p)
    for (const id of edges) {
      const s = doc.segments[id]
      if (!s) continue
      if (s.geometry.kind === 'arc') {
        point({ kind: 'center', id })
        scalar(this.radii.get(id)!)
        if (s.endpoints[0] === s.endpoints[1]) continue
      }
      if (s.geometry.kind === 'cubic') {
        const start = this.controls.get(id)!
        for (let k = 0; k < 4; k++) scalar(start + k)
      }
      if (s.role === 'construction' && s.geometry.kind === 'line') {
        // An infinite line has direction and normal displacement only.
        const [a, b] = s.endpoints.map((n) => this.points.get('node:' + n)!)
        const { a: u, b: v } = s.geometry
        const len = Math.hypot(v.x - u.x, v.y - u.y)
        for (const i of [a!, b!])
          project(
            new Map([
              [i, (u.y - v.y) / len],
              [i + 1, (v.x - u.x) / len],
            ]),
          )
      } else for (const n of s.endpoints) point({ kind: 'node', id: n })
    }
    return local.size
  }
}
