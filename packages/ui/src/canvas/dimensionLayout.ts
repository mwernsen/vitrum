import { distance, vec2, type Vec2 } from '@vitrum/geometry'
import type { Dimension } from '@vitrum/model'

const xy = (p: Vec2) => p.x + ',' + p.y
const mid = (p: Vec2, q: Vec2) => vec2((p.x + q.x) / 2, (p.y + q.y) / 2)
const along = (p: Vec2, a: number, r: number) => vec2(p.x + r * Math.cos(a), p.y + r * Math.sin(a))
const angle = (p: Vec2, q: Vec2) => Math.atan2(q.y - p.y, q.x - p.x)
function arrow(p: Vec2, a: number) {
  return 'M' + xy(along(p, a - 0.35, 7)) + 'L' + xy(p) + 'L' + xy(along(p, a + 0.35, 7))
}

// Construct annotation strokes in screen space so arrowheads remain legible at any zoom.
export function dimensionLayout(measure: Dimension['measure'], points: Vec2[], label: Vec2) {
  const [a, b, c, d] = points as [Vec2, Vec2, Vec2, Vec2]
  const t = angle(a, b)
  if (measure === 'angle') {
    const t2 = angle(c, d),
      delta = Math.atan2(Math.sin(t2 - t), Math.cos(t2 - t))
    if (distance(a, c) < 0.01) {
      const radius = Math.max(22, distance(label, a))
      const u = along(a, t, radius),
        v = along(a, t2, radius)
      const sweep = delta >= 0 ? 1 : 0
      const turn = delta >= 0 ? Math.PI / 2 : -Math.PI / 2
      return (
        'M' +
        xy(a) +
        'L' +
        xy(u) +
        'A' +
        radius +
        ',' +
        radius +
        ' 0 0 ' +
        sweep +
        ' ' +
        xy(v) +
        'L' +
        xy(a) +
        'M' +
        xy(along(a, t + delta / 2, radius)) +
        'L' +
        xy(label) +
        arrow(u, t + turn) +
        arrow(v, t2 - turn)
      )
    }
    return 'M' + xy(mid(a, b)) + 'L' + xy(label) + 'L' + xy(mid(c, d))
  }
  if (measure === 'distance' || measure === 'normal') {
    const nx = -Math.sin(t),
      ny = Math.cos(t)
    const h = (label.x - a.x) * nx + (label.y - a.y) * ny
    const u = vec2(a.x + h * nx, a.y + h * ny),
      v = vec2(b.x + h * nx, b.y + h * ny)
    const reversed = distance(u, v) < 18 ? Math.PI : 0
    return (
      'M' +
      xy(a) +
      'L' +
      xy(u) +
      'L' +
      xy(v) +
      'L' +
      xy(b) +
      'M' +
      xy(mid(u, v)) +
      'L' +
      xy(label) +
      arrow(u, t + reversed) +
      arrow(v, t + Math.PI + reversed)
    )
  }
  if (measure === 'diameter') {
    const center = mid(a, b),
      r = distance(a, b) / 2,
      dir = angle(center, label)
    const u = along(center, dir, -r),
      v = along(center, dir, r)
    return 'M' + xy(u) + 'L' + xy(v) + 'L' + xy(label) + arrow(u, dir) + arrow(v, dir + Math.PI)
  }
  return 'M' + xy(a) + 'L' + xy(b) + 'L' + xy(label) + arrow(b, t + Math.PI)
}
