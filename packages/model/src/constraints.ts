import { EPS, distance, equals, vec2, type Vec2 } from '@vitrum/geometry'
import { pointKey, pointPosition, type MovablePoint, type SketchPoint } from './sketchPoints'
import type { Command } from './commands'
import { setGeometryEndpoint } from './nodes'
import type { Project, Segment, NodeId } from './types'

import { drivingKey, validDrivingRule, type DrivingRule } from './dimensions'
import { constraintReferences } from './constraintRefs'
import { solveDriving } from './solveDriving'
import { ConstraintConflict } from './constraintConflict'
export { ConstraintConflict }
export type Constraint =
  | DrivingRule
  | {
      readonly kind: 'relation'
      readonly relation: 'coincident' | 'horizontal' | 'vertical'
      readonly point: MovablePoint
      readonly target: SketchPoint
    }
  | { readonly kind: 'pin'; readonly point: MovablePoint; readonly at: Vec2 }
  | { readonly kind: 'fixed'; readonly node: NodeId; readonly at: Vec2 }
  | { readonly kind: 'horizontal' | 'vertical'; readonly segment: string }
  | { readonly kind: 'midpoint'; readonly node: NodeId; readonly a: NodeId; readonly b: NodeId }

export function constraintKey(rule: Constraint): string {
  if (rule.kind === 'dimension' || rule.kind === 'alignment') return drivingKey(rule)
  if (rule.kind === 'pin') return 'pin:' + pointKey(rule.point)
  if (rule.kind === 'relation')
    return (
      rule.relation + ':' + JSON.stringify([pointKey(rule.point), pointKey(rule.target)].sort())
    )
  return rule.kind + ':' + ('segment' in rule ? rule.segment : rule.node)
}

export function toggleConstraint(rule: Constraint): Command {
  return {
    kind: 'toggleConstraint',
    apply(doc) {
      const key = constraintKey(rule)
      const constraints = { ...doc.constraints }
      if (constraints[key]) delete constraints[key]
      else {
        if (!referencesExist(doc, rule))
          throw new ConstraintConflict('The selected references are no longer available.')
        constraints[key] = rule
      }
      return solveConstraints(doc, { ...doc, constraints })
    },
    invert: (before) => ({
      kind: 'restoreConstraints',
      apply: () => before,
      invert: () => toggleConstraint(rule),
    }),
  }
}

function isRail(s: Segment | undefined): s is Segment {
  return !!s && s.role !== 'construction' && s.geometry.kind === 'line'
}

// When the user picks a welded junction, infer a through-span only when unambiguous.
export function midpointCandidate(doc: Project, node: string): Constraint | null {
  const rails = Object.values(doc.segments)
  const others = rails
    .filter((s) => isRail(s) && s.endpoints.includes(node))
    .map((s) => (s.endpoints[0] === node ? s.endpoints[1] : s.endpoints[0]))
  const m = doc.nodes[node]!.pos
  let candidate: Constraint | null = null
  for (const [i, a] of others.entries()) {
    for (const b of others.slice(i + 1)) {
      const u = doc.nodes[a]!.pos,
        v = doc.nodes[b]!.pos
      if (distance(u, v) <= EPS || Math.abs(distance(u, m) + distance(m, v) - distance(u, v)) > EPS)
        continue
      if (candidate) return null
      candidate = { kind: 'midpoint', node, a, b }
    }
  }
  return candidate
}

function referencesExist(doc: Project, rule: Constraint): boolean {
  switch (rule.kind) {
    case 'dimension':
    case 'alignment':
      return validDrivingRule(doc, rule)
    case 'pin':
      return (
        !!pointPosition(doc, rule.point) &&
        Number.isFinite(rule.at?.x) &&
        Number.isFinite(rule.at?.y)
      )
    case 'relation':
      return (
        ['coincident', 'horizontal', 'vertical'].includes(rule.relation) &&
        !!pointPosition(doc, rule.point) &&
        !!pointPosition(doc, rule.target) &&
        pointKey(rule.point) !== pointKey(rule.target)
      )
    case 'fixed':
      return !!doc.nodes[rule.node] && Number.isFinite(rule.at?.x) && Number.isFinite(rule.at?.y)
    case 'midpoint':
      return (
        new Set([rule.a, rule.b, rule.node]).size === 3 &&
        !!doc.nodes[rule.a] &&
        !!doc.nodes[rule.b] &&
        !!doc.nodes[rule.node]
      )
    case 'horizontal':
    case 'vertical':
      return doc.segments[rule.segment]?.geometry.kind === 'line'
    default:
      return false
  }
}

export function validateConstraints(doc: Project): void {
  if (!doc.constraints || typeof doc.constraints !== 'object' || Array.isArray(doc.constraints))
    throw new Error('Invalid constraints')
  for (const [id, r] of Object.entries(doc.constraints)) {
    if (!r || !referencesExist(doc, r) || constraintKey(r) !== id)
      throw new Error('Invalid constraint reference')
    if (r.kind === 'relation' || r.kind === 'pin') {
      const a = pointPosition(doc, r.point)!,
        b = r.kind === 'pin' ? r.at : pointPosition(doc, r.target)!
      const relation = r.kind === 'pin' ? 'coincident' : r.relation
      if (
        (relation !== 'horizontal' && Math.abs(a.x - b.x) > EPS) ||
        (relation !== 'vertical' && Math.abs(a.y - b.y) > EPS)
      )
        throw new Error('Invalid point relation')
    }
    if (r.kind === 'fixed' && !equals(doc.nodes[r.node]!.pos, r.at))
      throw new Error('Invalid fixed point')
    if (r.kind === 'midpoint') {
      const a = doc.nodes[r.a]!.pos,
        b = doc.nodes[r.b]!.pos
      if (!equals(doc.nodes[r.node]!.pos, vec2((a.x + b.x) / 2, (a.y + b.y) / 2)))
        throw new Error('Invalid midpoint')
    }
    if ('segment' in r) {
      const [a, b] = doc.segments[r.segment]!.endpoints
      const axis = r.kind === 'horizontal' ? 'y' : 'x'
      if (Math.abs(doc.nodes[a]!.pos[axis] - doc.nodes[b]!.pos[axis]) > EPS)
        throw new Error('Invalid axis constraint')
    }
  }
  if (
    Object.values(doc.constraints).some((r) => r.kind === 'dimension' || r.kind === 'alignment')
  ) {
    solveDriving(doc, doc, true)
  }
}

// Solve displacements from the proposed drawing. Each point provider contributes
// a linear combination of displacements. Circular spans translate as a unit.
type Row = { terms: Map<string, number>; rhs: number }
function addTerm(row: Row, key: string, n: number) {
  const value = (row.terms.get(key) ?? 0) + n
  if (Math.abs(value) < 1e-12) row.terms.delete(key)
  else row.terms.set(key, value)
}

function solveAxis(before: Project, doc: Project, rules: Constraint[], axis: 'x' | 'y') {
  const rows: Row[] = []
  const variables = new Map<string, MovablePoint>()
  const priority = new Map<string, number>()
  function term(row: Row, p: SketchPoint, k: number, rank: number) {
    if (p.kind === 'midpoint') {
      term(row, { kind: 'node', id: p.a }, k / 2, 3)
      term(row, { kind: 'node', id: p.b }, k / 2, 3)
      return
    }
    const key = pointKey(p)
    variables.set(key, p)
    priority.set(key, Math.min(rank, priority.get(key) ?? Infinity))
    addTerm(row, key, k)
  }
  function relate(p: MovablePoint, q: SketchPoint | Vec2, rank = 0) {
    const target = 'kind' in q ? pointPosition(doc, q)! : q
    const row: Row = { terms: new Map(), rhs: target[axis] - pointPosition(doc, p)![axis] }
    term(row, p, 1, rank)
    if ('kind' in q) term(row, q, -1, 2)
    rows.push(row)
  }
  const node = (id: string): MovablePoint => ({ kind: 'node', id })
  const direction = axis === 'x' ? 'vertical' : 'horizontal'
  for (const rule of rules) {
    switch (rule.kind) {
      case 'fixed':
        relate(node(rule.node), rule.at)
        break
      case 'pin':
        relate(rule.point, rule.at)
        break
      case 'midpoint':
        relate(node(rule.node), { kind: 'midpoint', a: rule.a, b: rule.b })
        break
      case 'relation':
        if (rule.relation === 'coincident' || rule.relation === direction)
          relate(rule.point, rule.target)
        break
      default: {
        if (rule.kind !== direction) break
        const [a, b] = doc.segments[rule.segment]!.endpoints
        relate(node(b), node(a), 1)
      }
    }
  }
  if (!rows.length) return new Map<string, number>()
  // Propagate translations through every incident arc, including welded chains.
  const incident = new Map<string, Segment[]>()
  for (const s of Object.values(doc.segments)) {
    if (s.geometry.kind !== 'arc') continue
    for (const key of [
      pointKey({ kind: 'center', id: s.id }),
      ...s.endpoints.map((id) => pointKey(node(id))),
    ]) {
      const list = incident.get(key) ?? []
      list.push(s)
      incident.set(key, list)
    }
  }
  const seen = new Set<string>()
  for (const key of variables.keys()) {
    for (const s of incident.get(key) ?? []) {
      if (seen.has(s.id)) continue
      seen.add(s.id)
      for (const id of s.endpoints) {
        const row: Row = { terms: new Map(), rhs: 0 }
        term(row, node(id), 1, 1)
        term(row, { kind: 'center', id: s.id }, -1, 1)
        rows.push(row)
      }
    }
  }
  // Explicit edit targets stay where the user put them. Keep midpoint references
  // stationary unless the edit or a linked relation itself moves them.
  for (const [key, p] of variables) {
    const old = pointPosition(before, p),
      now = pointPosition(doc, p)!
    if (priority.get(key) === 3 || (old && Math.abs(old[axis] - now[axis]) > EPS))
      rows.push({ terms: new Map([[key, 1]]), rhs: 0 })
  }
  const pivots = new Map<string, Row>()
  for (const row of rows) {
    for (const [key, pivot] of pivots) {
      const factor = row.terms.get(key)
      if (!factor) continue
      for (const [k, v] of pivot.terms) addTerm(row, k, -factor * v)
      row.rhs -= factor * pivot.rhs
    }
    let key: string | undefined
    for (const k of row.terms.keys()) if (!key || priority.get(k)! < priority.get(key)!) key = k
    if (!key) {
      if (Math.abs(row.rhs) > EPS)
        throw new ConstraintConflict(
          'These constraints conflict. Release a constraint or choose another point.',
        )
      continue
    }
    const divisor = row.terms.get(key)!
    for (const [k, v] of row.terms) row.terms.set(k, v / divisor)
    row.rhs /= divisor
    pivots.set(key, row)
  }
  const result = new Map<string, number>()
  for (const [key, row] of [...pivots].reverse()) {
    let value = row.rhs
    for (const [k, v] of row.terms) if (k !== key) value -= v * (result.get(k) ?? 0)
    if (!Number.isFinite(value)) throw new ConstraintConflict('Invalid point position.')
    if (Math.abs(value) > 1e-10) result.set(key, value)
  }
  return result
}

export function solveConstraints(before: Project, doc: Project): Project {
  try {
    return solve(before, doc)
  } catch (error) {
    if (!(error instanceof ConstraintConflict)) throw error
    // Diagnose only rejected edits, never mutate history to test a release.
    // Keep the requested change in every trial and shrink its connected group.
    const nodes = new Set(
      Object.keys(before.nodes).filter((id) => before.nodes[id] !== doc.nodes[id]),
    )
    const edges = new Set(
      Object.keys(before.segments).filter((id) => before.segments[id] !== doc.segments[id]),
    )
    const entries = Object.entries(doc.constraints).map(([id, r]) => ({
      id,
      r,
      ...constraintReferences(r),
    }))
    const pending = new Set(entries)
    const group: Record<string, Constraint> = {}
    for (let changed = true; changed;) {
      changed = false
      for (const entry of pending) {
        const { id, r } = entry
        if (
          before.constraints[id] === r &&
          ![...entry.edges].some((e) => edges.has(e)) &&
          ![...entry.nodes].some((n) => nodes.has(n))
        )
          continue
        pending.delete(entry)
        changed = true
        group[id] = r
        for (const n of entry.nodes) nodes.add(n)
        for (const e of entry.edges) {
          edges.add(e)
          for (const n of doc.segments[e]?.endpoints ?? []) nodes.add(n)
        }
      }
      for (const s of Object.values(doc.segments)) {
        if (!s.endpoints.some((n) => nodes.has(n)) || edges.has(s.id)) continue
        edges.add(s.id)
        changed = true
        if (s.geometry.kind === 'arc') for (const n of s.endpoints) nodes.add(n)
      }
    }
    const fails = (constraints: Record<string, Constraint>) => {
      try {
        solve(before, { ...doc, constraints })
        return false
      } catch (e) {
        return e instanceof ConstraintConflict
      }
    }
    // Bound the diagnostic work on dense sketches. Only report verified
    // blockers, never unrelated rules or a guess from screen proximity.
    const keys = Object.keys(group).filter((id) => before.constraints[id] === group[id])
    if (!keys.length || keys.length > 32 || !fails(group)) throw error
    for (const key of keys) {
      const rule = group[key]!
      delete group[key]
      if (!fails(group)) group[key] = rule
    }
    throw new ConstraintConflict(
      error.message,
      keys.filter((id) => group[id]),
    )
  }
}

function solve(before: Project, doc: Project): Project {
  if (
    before.nodes === doc.nodes &&
    before.segments === doc.segments &&
    before.constraints === doc.constraints
  )
    return doc
  const entries = Object.entries(doc.constraints)
  if (!entries.length) return doc
  // Editing a neighbouring segment can otherwise silently demote an arc to cubics.
  for (const [, r] of entries) {
    if (
      ((r.kind === 'dimension' && r.measure !== 'normal') ||
        (r.kind === 'alignment' && r.mode === 'circular')) &&
      'edge' in r &&
      doc.segments[r.edge] &&
      doc.segments[r.edge]!.geometry.kind !== 'arc'
    )
      throw new ConstraintConflict(
        r.kind === 'alignment'
          ? 'Release Keep circular before stretching this curve.'
          : 'Release the size dimension before converting this curve.',
      )
    for (const id of 'ref' in r
      ? [r.edge]
      : r.kind === 'alignment' && 'first' in r
        ? [r.first, r.second]
        : []) {
      if (
        before.segments[id]?.geometry.kind === 'arc' &&
        doc.segments[id] &&
        doc.segments[id]!.geometry.kind !== 'arc'
      )
        throw new ConstraintConflict('Release the curve relation before converting this arc.')
    }
    const refs =
      'axis' in r
        ? [r.left, r.right]
        : 'from' in r
          ? [r.from, r.to]
          : 'ref' in r
            ? [r.ref]
            : r.kind === 'relation'
              ? [r.point, r.target]
              : r.kind === 'pin'
                ? [r.point]
                : []
    for (const ref of refs) {
      if (
        ref.kind === 'center' &&
        doc.segments[ref.id] &&
        doc.segments[ref.id]!.geometry.kind !== 'arc'
      )
        throw new ConstraintConflict(
          'Release the centre relation before converting this arc to curves.',
        )
    }
  }
  const kept = entries.filter(([, rule]) => referencesExist(doc, rule))
  const constraints = kept.length === entries.length ? doc.constraints : Object.fromEntries(kept)
  const rules = Object.values(constraints)
  for (const rule of rules) {
    if (rule.kind === 'fixed' && !equals(doc.nodes[rule.node]!.pos, rule.at))
      throw new ConstraintConflict('This point is fixed. Release its constraint before moving it.')
    if (rule.kind === 'midpoint' || (rule.kind === 'relation' && rule.target.kind === 'midpoint')) {
      const target = rule.kind === 'midpoint' ? rule : rule.target
      if (target.kind !== 'midpoint') continue
      const p: MovablePoint =
        rule.kind === 'midpoint' ? { kind: 'node', id: rule.node } : rule.point
      const old = pointPosition(before, p),
        now = pointPosition(doc, p)!
      if (
        old &&
        !equals(old, now) &&
        equals(before.nodes[target.a]?.pos ?? now, doc.nodes[target.a]!.pos) &&
        equals(before.nodes[target.b]?.pos ?? now, doc.nodes[target.b]!.pos)
      )
        throw new ConstraintConflict(
          'This point follows a midpoint. Move the reference or release the relation.',
        )
    }
  }
  if (
    rules.some((r) => r.kind === 'dimension' || (r.kind === 'alignment' && r.mode !== 'circular'))
  )
    return solveDriving(before, { ...doc, constraints })
  const xs = solveAxis(before, doc, rules, 'x'),
    ys = solveAxis(before, doc, rules, 'y')
  if (!xs.size && !ys.size) return constraints === doc.constraints ? doc : { ...doc, constraints }
  const nodes = { ...doc.nodes },
    segments = { ...doc.segments }
  const shift = (key: string, p: Vec2) => vec2(p.x + (xs.get(key) ?? 0), p.y + (ys.get(key) ?? 0))
  const moved = new Set<string>()
  for (const id in nodes) {
    const key = pointKey({ kind: 'node', id })
    if (!xs.has(key) && !ys.has(key)) continue
    moved.add(id)
    nodes[id] = { pos: shift(key, nodes[id]!.pos) }
  }
  for (const s of Object.values(segments)) {
    if (!s.endpoints.some((id) => moved.has(id))) continue
    if (s.geometry.kind === 'arc') {
      const center = shift(pointKey({ kind: 'center', id: s.id }), s.geometry.center)
      segments[s.id] = { ...s, geometry: { ...s.geometry, center } }
      continue
    }
    let geometry = s.geometry
    for (const i of [0, 1] as const)
      if (moved.has(s.endpoints[i]))
        geometry = setGeometryEndpoint(geometry, i, nodes[s.endpoints[i]]!.pos) as typeof geometry
    if (geometry.kind === 'line' && equals(geometry.a, geometry.b))
      throw new ConstraintConflict('This constraint would collapse a line.')
    segments[s.id] = { ...s, geometry }
  }
  return { ...doc, nodes, segments, constraints }
}
