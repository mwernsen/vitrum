import {
  edgeDimensions,
  measuredValue,
  type Dimension,
  constraintKey,
  midpointCandidate,
  pointKey,
  pointPosition,
  type Constraint,
  type Project,
  type Segment,
  type SketchPoint,
} from '@vitrum/model'

export function pointLabel(p: SketchPoint) {
  return p.kind === 'center' ? 'Centre' : p.kind === 'midpoint' ? 'Midpoint' : 'Point'
}

export function relationLabel(r: Constraint) {
  if (r.kind === 'dimension') return r.measure
  if (r.kind === 'alignment')
    return {
      parallel: 'Parallel',
      perpendicular: 'Perpendicular',
      collinear: 'Collinear',
      equal: 'Equal length',
      onLine: 'Point on line',
    }[r.mode]
  if (r.kind === 'relation') {
    if (r.target.kind === 'midpoint' && r.relation === 'coincident') return 'Midpoint'
    return r.relation === 'coincident'
      ? 'Coincident'
      : r.relation === 'horizontal'
        ? 'Horizontal'
        : 'Vertical'
  }
  return r.kind === 'fixed' || r.kind === 'pin'
    ? 'Fix'
    : r.kind === 'midpoint'
      ? 'Midpoint'
      : r.kind === 'horizontal'
        ? 'Horizontal'
        : 'Vertical'
}

export function relationOptions(
  doc: Project,
  points: readonly SketchPoint[],
  edges: readonly Segment[],
) {
  const options: Constraint[] = []
  const first = points[0],
    edge = edges[0]
  if (
    !points.length &&
    edges.length === 1 &&
    edge?.geometry.kind === 'line' &&
    edge.role !== 'construction'
  ) {
    options.push({ kind: 'horizontal', segment: edge.id }, { kind: 'vertical', segment: edge.id })
  }
  if (first && points.length === 1 && !edges.length && first.kind !== 'midpoint') {
    const at = pointPosition(doc, first)
    if (at) {
      options.push(
        first.kind === 'node'
          ? { kind: 'fixed', node: first.id, at }
          : { kind: 'pin', point: first, at },
      )
      if (first.kind === 'node') {
        const mid = midpointCandidate(doc, first.id)
        if (mid) options.push(mid)
      }
    }
  }
  if (
    !points.length &&
    edges.length === 2 &&
    edges.every((e) => e.geometry.kind === 'line' && e.role !== 'construction')
  ) {
    for (const mode of ['parallel', 'perpendicular', 'collinear', 'equal'] as const)
      options.push({ kind: 'alignment', mode, first: edges[0]!.id, second: edges[1]!.id })
  }
  const pair = [...points]
  if (
    first &&
    points.length === 1 &&
    edges.length === 1 &&
    edge?.geometry.kind === 'line' &&
    edge.role !== 'construction'
  ) {
    const [a, b] = edge.endpoints
    if (first.kind !== 'node' || !edge.endpoints.includes(first.id))
      pair.push({ kind: 'midpoint', a, b })
    else {
      const mid = midpointCandidate(doc, first.id)
      if (mid?.kind === 'midpoint' && [mid.a, mid.b].some((n) => edge.endpoints.includes(n)))
        options.push(mid)
    }
  }
  if (pair.length === 2 && edges.length + points.length === 2) {
    if (pair[0]!.kind === 'midpoint') pair.reverse()
    const [point, target] = pair
    if (point && target && point.kind !== 'midpoint' && pointKey(point) !== pointKey(target)) {
      options.push({ kind: 'relation', relation: 'coincident', point, target })
      if (target.kind !== 'midpoint') {
        options.push(
          { kind: 'relation', relation: 'horizontal', point, target },
          { kind: 'relation', relation: 'vertical', point, target },
        )
      }
    }
  }
  if (
    points.length === 1 &&
    first &&
    first.kind !== 'midpoint' &&
    edges.length === 1 &&
    edge?.geometry.kind === 'line' &&
    edge.role !== 'construction' &&
    !(first.kind === 'node' && edge.endpoints.includes(first.id))
  )
    options.push({ kind: 'alignment', mode: 'onLine', ref: first, edge: edge.id })
  const selected = (p: SketchPoint) => points.some((q) => pointKey(p) === pointKey(q))
  const related = Object.values(doc.constraints).filter((r) => {
    if (r.kind === 'dimension' || r.kind === 'alignment') return false
    if ('segment' in r) return edges.some((e) => e.id === r.segment)
    if ('point' in r) return selected(r.point) || (r.kind === 'relation' && selected(r.target))
    return selected({ kind: 'node', id: r.node })
  })
  const keys = options.map(constraintKey)
  if (points.length === 1 && !edges.length)
    for (const r of related) if (!keys.includes(constraintKey(r))) options.push(r)
  return options.map((rule) => ({
    rule,
    label: relationLabel(rule),
    enabled: !!doc.constraints[constraintKey(rule)],
  }))
}

export function dimensionOptions(
  doc: Project,
  points: readonly SketchPoint[],
  edges: readonly Segment[],
) {
  const options: Dimension[] = []
  const edge = edges[0]
  if (!points.length && edges.length === 1 && edge) options.push(...edgeDimensions(edge))
  if (!edges.length && points.length === 2)
    options.push({
      kind: 'dimension',
      measure: 'distance',
      from: points[0]!,
      to: points[1]!,
      value: 0,
    })
  if (
    !points.length &&
    edges.length === 2 &&
    edges.every((e) => e.geometry.kind === 'line' && e.role !== 'construction')
  )
    options.push({
      kind: 'dimension',
      measure: 'angle',
      first: edges[0]!.id,
      second: edges[1]!.id,
      value: 0,
    })
  return options.map((r) => {
    const existing = doc.constraints[constraintKey(r)]
    const enabled = existing?.kind === 'dimension'
    const rule =
      enabled && existing.measure === r.measure
        ? existing
        : {
            ...r,
            value: measuredValue(doc, r),
            ...(enabled && existing.label ? { label: existing.label } : {}),
          }
    const label =
      r.measure === 'distance'
        ? edge
          ? 'Length'
          : 'Distance'
        : r.measure === 'angle'
          ? 'Angle'
          : r.measure === 'radius'
            ? 'Radius'
            : 'Diameter'
    return {
      rule,
      label,
      lengthDimension: !!edge && r.measure === 'distance',
      enabled: enabled && existing.measure === r.measure,
    }
  })
}
