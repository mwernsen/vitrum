import { distance, EPS, equals, vec2, type Vec2 } from '@vitrum/geometry'
import { lineAngle, nodeRef, rays } from './dimensions'
import { geometryEndpoints, setGeometryEndpoint } from './nodes'
import { pointKey, pointPosition, type SketchPoint, type MovablePoint } from './sketchPoints'
import type { Project } from './types'
import { ConstraintConflict } from './constraintConflict'

const conflict = () =>
  new ConstraintConflict(
    'These dimensions and relations cannot be satisfied together. Change a value or release a relation.',
  )
const dot = (a: Float64Array, b: Float64Array) => {
  let v = 0
  for (let i = 0; i < a.length; i++) v += a[i]! * b[i]!
  return v
}
type Equation = () => number

// Each constraint contributes residuals in world units or radians. Re-linearise at
// each step, solving the hard rows before preferences for the dragged references.
// Unreferenced points never become variables.
export function solveDriving(before: Project, doc: Project, validateOnly = false): Project {
  const coords: number[] = [],
    indices = new Map<string, number>(),
    points: MovablePoint[] = []
  let reads: Set<number> | undefined
  const rows: Equation[] = [],
    rails = new Set<number>(),
    preferred = new Set<number>(),
    dragged = new Set<number>()
  function index(p: MovablePoint) {
    const key = pointKey(p)
    const prev = indices.get(key)
    if (prev !== undefined) return prev
    const i = coords.length,
      at = pointPosition(doc, p)!
    coords.push(at.x, at.y)
    indices.set(key, i)
    points.push(p)
    const old = pointPosition(before, p)
    if (old && !equals(old, at)) dragged.add(i)
    return i
  }
  function ref(p: SketchPoint, prefer = false): () => Vec2 {
    if (p.kind === 'midpoint') {
      const a = ref(nodeRef(p.a), prefer),
        b = ref(nodeRef(p.b), prefer)
      return () => vec2((a().x + b().x) / 2, (a().y + b().y) / 2)
    }
    const i = index(p)
    if (prefer) preferred.add(i)
    return () => {
      reads?.add(i)
      return vec2(coords[i]!, coords[i + 1]!)
    }
  }
  const pair = (a: () => Vec2, b: () => Vec2, mode = 'coincident') => {
    if (mode !== 'horizontal') rows.push(() => a().x - b().x)
    if (mode !== 'vertical') rows.push(() => a().y - b().y)
  }
  const signedDistance = (p: Vec2, a: Vec2, b: Vec2) =>
    ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / Math.max(EPS, distance(a, b))
  const radii = new Map<string, number>()
  for (const r of Object.values(doc.constraints)) {
    if (r.kind === 'fixed' || r.kind === 'pin')
      pair(ref(r.kind === 'pin' ? r.point : nodeRef(r.node)), () => r.at)
    else if (r.kind === 'relation') pair(ref(r.point), ref(r.target, true), r.relation)
    else if (r.kind === 'midpoint') pair(ref(nodeRef(r.node)), ref(r, true))
    else if ('segment' in r) {
      const [a, b] = doc.segments[r.segment]!.endpoints
      pair(ref(nodeRef(a), true), ref(nodeRef(b)), r.kind)
    } else if ('from' in r) {
      const a = ref(r.from, true),
        b = ref(r.to)
      rows.push(() => distance(a(), b()) - r.value)
    } else if ('ref' in r) {
      const [a, b] = doc.segments[r.edge]!.endpoints
      const p = ref(r.ref),
        u = ref(nodeRef(a), true),
        v = ref(nodeRef(b), true)
      rails.add(index(nodeRef(a)))
      rails.add(index(nodeRef(b)))
      rows.push(() => signedDistance(p(), u(), v()))
    } else if ('first' in r) {
      const [i, j, k, l] = rays(doc, r.first, r.second)
      const a = ref(i, true),
        b = ref(j, true),
        c = ref(k),
        d = ref(l)
      const angle = () => lineAngle(a(), b(), c(), d())
      const initial = angle()
      if (r.kind === 'alignment' && r.mode === 'equal') {
        rows.push(() => distance(a(), b()) - distance(c(), d()))
        continue
      }
      const target =
        r.kind === 'dimension'
          ? (r.value * Math.PI) / 180
          : r.mode === 'perpendicular'
            ? Math.PI / 2
            : Math.abs(initial) > Math.PI / 2
              ? Math.PI
              : 0
      const signed = initial < 0 ? -target : target
      rows.push(() => Math.atan2(Math.sin(angle() - signed), Math.cos(angle() - signed)))
      if (r.kind === 'alignment' && r.mode === 'collinear')
        rows.push(() => signedDistance(c(), a(), b()))
    } else {
      radii.set(r.edge, r.measure === 'diameter' ? r.value / 2 : r.value)
      ref({ kind: 'center', id: r.edge }, true)
    }
  }
  // Circular spans expose a centre and endpoint offsets. A size edit changes
  // the offsets, while all welded neighbours share the same node coordinates.
  const arcs = new Map<string, () => Vec2>()
  const incident = new Map<string, string[]>()
  for (const s of Object.values(doc.segments)) {
    if (s.geometry.kind !== 'arc') continue
    for (const id of s.endpoints) incident.set(id, [...(incident.get(id) ?? []), s.id])
  }
  for (const p of points) {
    for (const id of p.kind === 'center' ? [p.id] : (incident.get(p.id) ?? [])) {
      if (arcs.has(id)) continue
      const s = doc.segments[id]!,
        g = s.geometry
      if (g.kind !== 'arc') throw conflict()
      const center = ref({ kind: 'center', id })
      arcs.set(id, center)
      const ends = geometryEndpoints({ ...g, radius: radii.get(id) ?? g.radius })
      for (const i of [0, 1] as const) {
        const dx = ends[i].x - g.center.x,
          dy = ends[i].y - g.center.y
        pair(ref(nodeRef(s.endpoints[i])), () => vec2(center().x + dx, center().y + dy))
      }
    }
  }
  if (validateOnly) {
    for (const [id, radius] of radii) {
      const g = doc.segments[id]!.geometry
      if (g.kind !== 'arc' || radius <= EPS || g.radius !== radius) throw conflict()
    }
    if (!rows.every((f) => Math.abs(f()) <= EPS)) throw conflict()
    return doc
  }
  // Discover dependencies by reading each residual once. Only equations
  // connected to an unsatisfied row need a numerical solve.
  const incidentRows = new Map<number, Equation[]>()
  const dependencies = new Map<Equation, Set<number>>()
  const active = new Set<Equation>()
  for (const f of rows) {
    reads = new Set()
    if (!(Math.abs(f()) <= 1e-8)) active.add(f)
    dependencies.set(f, reads)
    for (const i of reads) {
      const list = incidentRows.get(i) ?? []
      list.push(f)
      incidentRows.set(i, list)
    }
  }
  reads = undefined
  const columns = new Map<number, number>()
  for (const f of active)
    for (const i of dependencies.get(f)!) {
      if (columns.has(i)) continue
      columns.set(i, columns.size)
      columns.set(i + 1, columns.size)
      for (const next of incidentRows.get(i)!) active.add(next)
    }
  if (active.size)
    solveRows(coords, active, columns, dependencies, new Set([...rails, ...dragged, ...preferred]))
  const nodes = { ...doc.nodes },
    segments = { ...doc.segments }
  const moved = new Set<string>()
  for (const p of points) {
    if (p.kind !== 'node') continue
    const pos = ref(p)()
    if (!equals(pos, nodes[p.id]!.pos, 1e-10)) {
      nodes[p.id] = { pos }
      moved.add(p.id)
    }
  }
  for (const s of Object.values(segments)) {
    let g = s.geometry
    if (g.kind === 'arc') {
      const center = arcs.get(s.id)
      if (!center) continue
      const radius = radii.get(s.id) ?? g.radius
      if (radius <= EPS) throw conflict()
      if (radius !== g.radius || !equals(center(), g.center, 1e-10))
        g = { ...g, center: equals(center(), g.center, 1e-10) ? g.center : center(), radius }
    } else {
      for (const i of [0, 1] as const)
        if (moved.has(s.endpoints[i]))
          g = setGeometryEndpoint(g, i, nodes[s.endpoints[i]]!.pos) as typeof g
      if (g !== s.geometry && g.kind === 'line' && equals(g.a, g.b)) throw conflict()
    }
    if (g !== s.geometry) segments[s.id] = { ...s, geometry: g }
  }
  return { ...doc, nodes, segments }
}

function solveRows(
  coords: number[],
  rows: Set<Equation>,
  columns: Map<number, number>,
  dependencies: Map<Equation, Set<number>>,
  priorities: Set<number>,
) {
  const original = coords.slice()
  const error = () => [...rows].reduce((e, f) => Math.max(e, Math.abs(f())), 0)
  for (let step = 0; step < 40 && error() > 1e-8; step++) {
    const basis: Float64Array[] = [],
      change = new Float64Array(columns.size)
    // Orthogonal projections leave previously solved equations undisturbed.
    function apply(v: Float64Array, rhs: number) {
      const residual = rhs - dot(v, change)
      for (const u of basis) {
        const f = dot(u, v)
        if (f !== 0) for (let j = 0; j < v.length; j++) v[j] = v[j]! - u[j]! * f
      }
      const norm = Math.sqrt(dot(v, v))
      if (norm < 1e-9) return
      for (let j = 0; j < v.length; j++) {
        v[j] = v[j]! / norm
        change[j] = change[j]! + (v[j]! * residual) / norm
      }
      basis.push(v)
    }
    for (const f of rows) {
      const v = new Float64Array(columns.size)
      for (const start of dependencies.get(f)!)
        for (const i of [start, start + 1]) {
          const old = coords[i]!,
            h = 1e-5
          coords[i] = old + h
          const plus = f()
          coords[i] = old - h
          const minus = f()
          coords[i] = old
          const diff = plus - minus
          v[columns.get(i)!] =
            (Math.abs(diff) > Math.PI ? Math.atan2(Math.sin(diff), Math.cos(diff)) : diff) / (2 * h)
        }
      apply(v, -f())
    }
    // Apply cursor preferences as 2D points. When only a tangent is
    // free, solving x then y would bias the drag towards the x coordinate.
    for (const i of priorities) {
      const x = columns.get(i)
      if (x === undefined) continue
      const y = x + 1
      let xx = 1,
        xy = 0,
        yy = 1
      for (const u of basis) {
        xx -= u[x]! ** 2
        yy -= u[y]! ** 2
        xy -= u[x]! * u[y]!
      }
      const dx = original[i]! - coords[i]!,
        dy = original[i + 1]! - coords[i + 1]!
      const v = new Float64Array(columns.size)
      if (xx * yy - xy * xy < 1e-8) {
        if (xx + yy < 1e-8) continue
        const a = xx > yy ? xx : xy,
          b = xx > yy ? xy : yy
        v[x] = a
        v[y] = b
        apply(v, a * dx + b * dy)
      } else {
        v[x] = 1
        apply(v, dx)
        const w = new Float64Array(columns.size)
        w[y] = 1
        apply(w, dy)
      }
    }
    for (const [j, col] of columns) coords[j] = coords[j]! + change[col]!
  }
  if (!coords.every(Number.isFinite) || !(error() < EPS / 10)) throw conflict()
}
