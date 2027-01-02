import {
  add,
  sub,
  scale,
  normalize,
  dot as innerProduct,
  cross,
  leftNormal,
  pointAt,
  tangentAt,
  closestPoint,
  arcSweep,
  distance,
  EPS,
  equals,
  vec2,
  type Vec2,
} from '@vitrum/geometry'
import { Mobility } from './mobility'
import { linkedRadii, projection } from './edgeRules'
import { lineAngle, nodeRef, rays } from './dimensions'
import { geometryEndpoints, setGeometryEndpoint } from './nodes'
import { pointKey, pointPosition, type SketchPoint, type MovablePoint } from './sketchPoints'
import type { Project, Segment } from './types'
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
  // Preserve shape when translation alone works. If it cannot, retry with
  // the same shape parameters used to measure remaining freedom.
  try {
    return runSolver(before, doc, validateOnly)
  } catch (e) {
    if (
      validateOnly ||
      !(e instanceof ConstraintConflict) ||
      !Object.values(doc.segments).some((s) => s.geometry.kind !== 'line')
    )
      throw e
    const solved = runSolver(before, doc, false, undefined, new Mobility())
    runSolver(solved, solved, true)
    return solved
  }
}

export function analyseConstraints(doc: Project) {
  const mobility = new Mobility()
  runSolver(doc, doc, false, mobility)
  return mobility
}

function runSolver(
  before: Project,
  doc: Project,
  validateOnly: boolean,
  analysis?: Mobility,
  parameters = analysis,
): Project {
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
  const radii = linkedRadii(before, doc)
  const checks: (() => boolean)[] = []
  const joints = new Set<string>()
  const centre = (id: string): MovablePoint => ({ kind: 'center', id })
  // The edit solver treats untouched sizes and handles as preferences.
  // Analysis exposes them as variables so a fixed centre alone never locks size.
  const readScalar = (i: number) => {
    reads?.add(i)
    return coords[i]!
  }
  if (parameters) {
    for (const id of Object.keys(doc.nodes)) index(nodeRef(id))
    for (const s of Object.values(doc.segments)) {
      const g = s.geometry
      if (g.kind === 'arc') {
        index(centre(s.id))
        parameters.radii.set(s.id, coords.length)
        coords.push(g.radius, 0)
        if (arcSweep(g) < 2 * Math.PI - EPS) joints.add(s.id)
      } else if (g.kind === 'cubic') {
        parameters.controls.set(s.id, coords.length)
        coords.push(g.p1.x, g.p1.y, g.p2.x, g.p2.y)
      }
    }
    for (const [key, i] of indices) parameters.points.set(key, i)
  }
  const radius = (id: string) => {
    if (parameters) return readScalar(parameters.radii.get(id)!)
    const g = doc.segments[id]!.geometry
    if (g.kind !== 'arc') throw conflict()
    return radii.get(id) ?? g.radius
  }
  // Providers resolve a curve against the current iteration, including
  // welded nodes. Its parameters stay independent of the UI selection.
  function curve(id: string, hold = false): () => Segment['geometry'] {
    const s = doc.segments[id]!,
      g = s.geometry
    function read(p: MovablePoint) {
      if (hold) rails.add(index(p))
      return ref(p)
    }
    if (g.kind === 'arc') {
      const c = read(centre(id))
      return () => {
        const center = c()
        const shape = { ...g, center, radius: radius(id) }
        if (!joints.has(id)) return shape
        const angle = (node: string) => {
          const at = ref(nodeRef(node))()
          return Math.atan2(at.y - center.y, at.x - center.x)
        }
        const [start, end] = s.endpoints
        const startAngle = angle(start)
        return {
          ...shape,
          startAngle,
          endAngle: start === end ? startAngle + Math.PI * 2 : angle(end),
        }
      }
    }
    const a = read(nodeRef(s.endpoints[0])),
      b = read(nodeRef(s.endpoints[1]))
    if (parameters && g.kind === 'cubic') {
      const i = parameters.controls.get(id)!
      const handle = (k: number) => {
        reads?.add(k)
        return vec2(coords[k]!, coords[k + 1]!)
      }
      return () => ({ ...g, p0: a(), p1: handle(i), p2: handle(i + 2), p3: b() })
    }
    return () => setGeometryEndpoint(setGeometryEndpoint(g, 0, a()), 1, b())
  }
  function constrainPoint(p: () => Vec2, id: string, offset: number) {
    const geometry = curve(id, true)
    const g = geometry()
    if (g.kind === 'line') {
      const side = signedDistance(p(), g.a, g.b) < 0 ? -1 : 1
      rows.push(() => {
        const line = geometry()
        if (line.kind !== 'line') throw conflict()
        return signedDistance(p(), line.a, line.b) - side * offset
      })
      return
    }
    // A free curve parameter lets the point slide. Initialise from the
    // closest position on each drag instead of storing a stale sample index.
    const start = closestPoint(g, p()).t
    const slot = coords.length
    coords.push(start, 0)
    const closed = g.kind === 'arc' && arcSweep(g) >= 2 * Math.PI - EPS
    const normal = leftNormal(tangentAt(g, start))
    // An inward offset larger than a circle's radius has no solution.
    const side =
      g.kind === 'arc' && offset > g.radius
        ? g.ccw
          ? -1
          : 1
        : innerProduct(sub(p(), pointAt(g, start)), normal) < 0
          ? -1
          : 1
    const target = () => {
      reads?.add(slot)
      const t = closed ? coords[slot]! : Math.max(0, Math.min(1, coords[slot]!))
      const shape = geometry()
      return add(pointAt(shape, t), scale(leftNormal(tangentAt(shape, t)), side * offset))
    }
    pair(p, target)
    checks.push(() => Math.abs(distance(p(), projection(geometry(), p())) - offset) <= EPS)
  }
  function tangent(first: string, second: string) {
    const a = doc.segments[first]!,
      b = doc.segments[second]!
    const shared = a.endpoints.find((n) => b.endpoints.includes(n))
    if (shared) {
      const joint = ref(nodeRef(shared), true)
      // Common endpoints already supply contact. Free their polar angle
      // and solve only the remaining direction constraint.
      const direction = (s: Segment) => {
        if (s.geometry.kind === 'arc') {
          joints.add(s.id)
          const c = ref(centre(s.id))
          const sign = (s.endpoints[0] === shared) === s.geometry.ccw ? 1 : -1
          return () => scale(leftNormal(normalize(sub(joint(), c()))), sign)
        }
        const other = ref(nodeRef(s.endpoints[0] === shared ? s.endpoints[1] : s.endpoints[0]))
        return () => normalize(sub(other(), joint()))
      }
      const u = direction(a),
        v = direction(b)
      // Both directions point away from the join. Opposing tangents
      // give a smooth continuation, even with reversed segment order.
      const target = Math.PI
      rows.push(() => {
        const angle = Math.atan2(cross(u(), v()), innerProduct(u(), v())) - target
        return Math.atan2(Math.sin(angle), Math.cos(angle))
      })
      return
    }
    if (a.geometry.kind === 'line' || b.geometry.kind === 'line') {
      const [line, arc] = a.geometry.kind === 'line' ? [a, b] : [b, a]
      const c = ref(centre(arc.id)),
        axis = curve(line.id)
      const initial = axis()
      if (initial.kind !== 'line') throw conflict()
      const circle = curve(arc.id)
      let sign = signedDistance(c(), initial.a, initial.b) < 0 ? -1 : 1
      // Only one of the two tangent positions may touch a bounded arc.
      const normal = leftNormal(normalize(sub(initial.b, initial.a)))
      const canTouch = (side: number) =>
        closestPoint(circle(), sub(c(), scale(normal, side * radius(arc.id)))).distance <= EPS
      if (!canTouch(sign) && canTouch(-sign)) sign = -sign
      rows.push(() => {
        const g = axis()
        if (g.kind !== 'line') throw conflict()
        return signedDistance(c(), g.a, g.b) - sign * radius(arc.id)
      })
      checks.push(() => closestPoint(circle(), projection(axis(), c())).distance <= EPS)
    } else {
      const u = ref(centre(a.id)),
        v = ref(centre(b.id))
      const ra = radius(a.id),
        rb = radius(b.id)
      const oldA = before.segments[a.id]?.geometry,
        oldB = before.segments[b.id]?.geometry
      const inner =
        oldA?.kind === 'arc' &&
        oldB?.kind === 'arc' &&
        Math.abs(oldA.radius - oldB.radius) > EPS &&
        distance(oldA.center, oldB.center) < Math.max(oldA.radius, oldB.radius)
      const target = inner ? Math.abs(ra - rb) : ra + rb
      if (target <= EPS) throw conflict()
      // Concentric inputs have no radial derivative. Choose the positive
      // x direction for the first step, then use the radial equation.
      rows.push(() => {
        const target = inner ? Math.abs(radius(a.id) - radius(b.id)) : radius(a.id) + radius(b.id)
        const delta = sub(v(), u())
        const d = Math.hypot(delta.x, delta.y)
        return (d < 1e-4 ? delta.x : d) - target
      })
      const ca = curve(a.id),
        cb = curve(b.id)
      checks.push(() => {
        const at = add(
          u(),
          scale(
            normalize(sub(v(), u())),
            inner && radius(a.id) < radius(b.id) ? -radius(a.id) : radius(a.id),
          ),
        )
        return closestPoint(ca(), at).distance <= EPS && closestPoint(cb(), at).distance <= EPS
      })
    }
    const anchor = a.role === 'construction' ? a : b.role === 'construction' ? b : a
    if (anchor.geometry.kind === 'arc') ref(centre(anchor.id), true)
    else for (const n of anchor.endpoints) ref(nodeRef(n), true)
  }

  // A regular ring has four free coordinates (translation, rotation and
  // scale). Each successive side vector is the previous one turned by 2π/n.
  function constrainRing(sides: readonly (readonly string[])[], regular: boolean) {
    const ids = sides.map((side) => doc.segments[side[0]!]!.endpoints[0])
    const vertices = ids.map((id) => ref(nodeRef(id)))
    const count = vertices.length
    const at = (i: number) => vertices[i % count]!()
    if (!regular) {
      // Compare whole sides even after a junction subdivides a span.
      for (let i = 1; i < count; i++)
        rows.push(() => distance(at(i), at(i + 1)) - distance(at(0), at(1)))
    } else {
      const area = vertices.reduce(
        (sum, v, i) => sum + cross(sub(v(), at(0)), sub(at(i + 1), at(0))),
        0,
      )
      const turn = ((area < 0 ? -1 : 1) * 2 * Math.PI) / count
      const cos = Math.cos(turn),
        sin = Math.sin(turn)
      for (let i = 0; i < count - 2; i++) {
        pair(vertices[i + 2]!, () => {
          const d = sub(at(i + 1), at(i))
          return add(at(i + 1), vec2(cos * d.x - sin * d.y, sin * d.x + cos * d.y))
        })
      }
    }
    const moved = ids.findIndex((id) => dragged.has(index(nodeRef(id))))
    if (moved >= 0) ref(nodeRef(ids[(moved + Math.floor(count / 2)) % count]!), true)
    sides.forEach((side, i) => {
      for (const id of side.slice(1)) {
        const p = ref(nodeRef(doc.segments[id]!.endpoints[0]))
        rows.push(() => signedDistance(p(), at(i), at(i + 1)))
      }
    })
  }
  const starts = new Map<number, string>()
  for (const [key, r] of Object.entries(doc.constraints)) {
    if (parameters) {
      starts.set(rows.length, key)
      if (r.kind === 'dimension' && (r.measure === 'radius' || r.measure === 'diameter'))
        rows.push(() => radius(r.edge) - r.value / (r.measure === 'diameter' ? 2 : 1))
      if (r.kind === 'alignment' && r.mode === 'equalRadius')
        rows.push(() => radius(r.first) - radius(r.second))
    }
    if (r.kind === 'alignment' && r.mode === 'equalSpans') {
      const lengths = r.sides.map((side, i) => {
        const a = ref(nodeRef(doc.segments[side[0]!]!.endpoints[0]), i === 0)
        const b = ref(nodeRef(doc.segments[side.at(-1)!]!.endpoints[1]), i === 0)
        for (const id of side.slice(1)) {
          const joint = ref(nodeRef(doc.segments[id]!.endpoints[0]))
          rows.push(() => signedDistance(joint(), a(), b()))
        }
        return () => distance(a(), b())
      })
      rows.push(() => lengths[0]!() - lengths[1]!())
    } else if ('sides' in r) constrainRing(r.sides, r.mode === 'regular')
    else if (r.kind === 'fixed' || r.kind === 'pin')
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
    } else if ('axis' in r) {
      const axis = curve(r.axis, true),
        p = ref(r.left, true),
        q = ref(r.right)
      pair(q, () => sub(scale(projection(axis(), p()), 2), p()))
    } else if ('ref' in r) {
      constrainPoint(ref(r.ref), r.edge, r.kind === 'dimension' ? r.value : 0)
    } else if ('first' in r) {
      if (r.kind === 'alignment') {
        if (r.mode === 'concentric') {
          pair(ref(centre(r.first), true), ref(centre(r.second)))
          continue
        }
        if (r.mode === 'equalRadius') continue
        if (r.mode === 'tangent') {
          tangent(r.first, r.second)
          continue
        }
      }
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
    }
  }
  const intrinsic = rows.length
  for (const id of radii.keys()) ref(centre(id), true)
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
        if (joints.has(id)) {
          const end = ref(nodeRef(s.endpoints[i]))
          rows.push(() => distance(end(), center()) - radius(id))
          continue
        }
        if (parameters) {
          if (i === 0 || s.endpoints[0] !== s.endpoints[1])
            pair(ref(nodeRef(s.endpoints[i])), () =>
              add(
                center(),
                scale(vec2(Math.cos(g.startAngle), Math.sin(g.startAngle)), radius(id)),
              ),
            )
          continue
        }
        const dx = ends[i].x - g.center.x,
          dy = ends[i].y - g.center.y
        pair(ref(nodeRef(s.endpoints[i])), () => vec2(center().x + dx, center().y + dy))
      }
    }
  }
  if (analysis) {
    function collect(f: Equation, owner?: string) {
      reads = new Set()
      f()
      const gradient = new Map<number, number>()
      for (const start of reads)
        for (const i of [start, start + 1]) gradient.set(i, derivative(coords, i, f))
      analysis!.equation(gradient, owner)
    }
    for (const f of rows.slice(intrinsic)) collect(f)
    let owner: string | undefined
    for (let i = 0; i < intrinsic; i++) {
      owner = starts.get(i) ?? owner
      collect(rows[i]!, owner)
    }
    return doc
  }
  if (validateOnly) {
    for (const [id, radius] of radii) {
      const g = doc.segments[id]!.geometry
      if (g.kind !== 'arc' || radius <= EPS || Math.abs(g.radius - radius) > EPS) throw conflict()
    }
    if (!checks.every((f) => f())) throw conflict()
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
  if (!checks.every((f) => f())) throw conflict()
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
      const radius = parameters
        ? coords[parameters.radii.get(s.id)!]!
        : (radii.get(s.id) ?? g.radius)
      if (radius <= EPS) throw conflict()
      if (radius !== g.radius || !equals(center(), g.center, 1e-10))
        g = { ...g, center: equals(center(), g.center, 1e-10) ? g.center : center(), radius }
      if (joints.has(s.id) && (g !== s.geometry || s.endpoints.some((n) => moved.has(n)))) {
        const shape = curve(s.id)()
        if (shape.kind !== 'arc' || arcSweep(shape) < EPS) throw conflict()
        g = shape
      }
    } else {
      if (parameters && g.kind === 'cubic') {
        const candidate = curve(s.id)()
        if (
          candidate.kind === 'cubic' &&
          (!equals(candidate.p1, g.p1, 1e-10) || !equals(candidate.p2, g.p2, 1e-10))
        )
          g = candidate
      }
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
          v[columns.get(i)!] = derivative(coords, i, f)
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

function derivative(coords: number[], i: number, f: Equation) {
  const old = coords[i]!,
    h = 1e-5
  try {
    coords[i] = old + h
    const plus = f()
    coords[i] = old - h
    const diff = plus - f()
    return (Math.abs(diff) > Math.PI ? Math.atan2(Math.sin(diff), Math.cos(diff)) : diff) / (2 * h)
  } finally {
    coords[i] = old
  }
}
