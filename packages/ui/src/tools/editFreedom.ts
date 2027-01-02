import { distance, vec2, translation, scaling, compose, EPS, type Vec2 } from '@vitrum/geometry'
import { pointKey, pointPosition, type Project, type MovablePoint } from '@vitrum/model'

// A single stationary coordinate supplies a scale pivot. Two distinct stationary
// coordinates on the same axis prevent scaling on that axis altogether.
export function editFreedom(doc: Project, ids: readonly string[], point?: MovablePoint) {
  const members = new Map<string, MovablePoint>()
  const node = (id: string): MovablePoint => ({ kind: 'node', id })
  const add = (p: MovablePoint) => members.set(pointKey(p), p)
  if (point) add(point)
  let circular = false
  for (const id of ids) {
    const s = doc.segments[id]!
    for (const n of s.endpoints) add(node(n))
    if (s.geometry.kind === 'arc') {
      circular = true
      add({ kind: 'center', id })
    }
  }
  const rules = Object.values(doc.constraints)
  function limits(axis: 'x' | 'y') {
    const locked = new Set<string>()
    const links = new Map<string, string[]>()
    const references = new Set<string>()
    function link(a: MovablePoint, b: MovablePoint) {
      const ka = pointKey(a),
        kb = pointKey(b)
      for (const [from, to] of [
        [ka, kb],
        [kb, ka],
      ] as const) {
        const list = links.get(from) ?? []
        list.push(to)
        links.set(from, list)
        if (members.has(from) && !members.has(to)) references.add(from)
      }
    }
    const direction = axis === 'x' ? 'vertical' : 'horizontal'
    for (const r of rules) {
      if (r.kind === 'alignment' && r.mode === 'concentric')
        link({ kind: 'center', id: r.first }, { kind: 'center', id: r.second })
      if (r.kind === 'dimension' || r.kind === 'alignment') continue
      if (r.kind === 'fixed') locked.add(pointKey(node(r.node)))
      else if (r.kind === 'pin') locked.add(pointKey(r.point))
      else if ('segment' in r) {
        if (r.kind === direction) {
          const [a, b] = doc.segments[r.segment]!.endpoints
          link(node(a), node(b))
        }
      } else {
        if (r.kind === 'relation' && r.relation !== 'coincident' && r.relation !== direction)
          continue
        const p = r.kind === 'midpoint' ? node(r.node) : r.point
        const target = r.kind === 'midpoint' ? r : r.target
        if (target.kind === 'midpoint') {
          if (!members.has(pointKey(node(target.a))) && !members.has(pointKey(node(target.b))))
            locked.add(pointKey(p))
        } else link(p, target)
      }
    }
    // Equality chains transmit a lock, but a free reference can still follow a move.
    for (const key of locked) for (const neighbour of links.get(key) ?? []) locked.add(neighbour)
    const coords = (keys: Set<string>) =>
      Array.from(members)
        .filter(([k]) => keys.has(k))
        .map(([, p]) => pointPosition(doc, p)![axis])
    const hard = coords(locked)
    const pivot = hard[0] ?? coords(references)[0]
    return {
      pivot,
      locked: hard.length > 0,
      blocked: hard.some((v) => Math.abs(v - hard[0]!) > EPS),
    }
  }
  const x = limits('x'),
    y = limits('y')
  const anchor = (fallback: Vec2) => vec2(x.pivot ?? fallback.x, y.pivot ?? fallback.y)
  const move = (dx: number, dy: number) => translation(x.locked ? 0 : dx, y.locked ? 0 : dy)
  const sized = rules.some(
    (r) => r.kind === 'dimension' && r.measure !== 'normal' && 'edge' in r && ids.includes(r.edge),
  )
  const linked = rules.some(
    (r) =>
      (r.kind === 'alignment' &&
        'first' in r &&
        (ids.includes(r.first) || ids.includes(r.second))) ||
      ('ref' in r && ids.includes(r.edge)),
  )
  const preserveShape = rules.some(
    (r) =>
      r.kind === 'alignment' &&
      (('sides' in r &&
        r.mode !== 'equalSpans' &&
        r.sides.flat().every((id) => ids.includes(id))) ||
        (r.mode === 'circular' && ids.includes(r.edge))),
  )
  const uniform =
    preserveShape ||
    (circular && (linked || sized || x.pivot !== undefined || y.pivot !== undefined))
  function radialScale(origin: Vec2, to: Vec2, about: Vec2) {
    const span = distance(origin, about)
    const factor = span > EPS ? distance(to, about) / span : 1
    if (sized || x.blocked || y.blocked || factor <= EPS) return scaling(1)
    return compose(translation(about.x, about.y), scaling(factor), translation(-about.x, -about.y))
  }
  function drag(from: Vec2, to: Vec2) {
    if (x.locked && y.locked) {
      const pivot = anchor(from)
      if (uniform || (!x.blocked && !y.blocked)) return radialScale(from, to, pivot)
      // A fixed side can still allow a stretch perpendicular to that side.
      const stretch = (a: number, b: number, c: number, blocked: boolean) =>
        blocked || Math.abs(a - c) < EPS ? 1 : (b - c) / (a - c)
      const sx = stretch(from.x, to.x, pivot.x, x.blocked)
      const sy = stretch(from.y, to.y, pivot.y, y.blocked)
      if (Math.abs(sx) < EPS || Math.abs(sy) < EPS) return scaling(1)
      return compose(
        translation(pivot.x, pivot.y),
        scaling(sx, sy),
        translation(-pivot.x, -pivot.y),
      )
    }
    return move(to.x - from.x, to.y - from.y)
  }
  return { x, y, anchor, move, drag, radialScale, uniform }
}
