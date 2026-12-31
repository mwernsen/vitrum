import { line, type Vec2 } from '@vitrum/geometry'
import type { ToolDef } from './types'

/** One click anchors, a second holds the reading. No gesture emits document data. */
export const measureTool: ToolDef<readonly Vec2[]> = {
  id: 'measure',
  role: 'construction',
  initial: [],
  reduce(state, input) {
    if (input.type === 'escape') return { state: [] }
    if (input.type === 'down')
      return { state: state.length === 1 ? [...state, input.at] : [input.at] }
    return { state }
  },
  anchors: (state) => state,
  isActive: (state) => state.length > 0,
  preview(state, hover) {
    const a = state[0],
      b = state[1] ?? hover
    if (!a || !b) return []
    return [
      { kind: 'segment', role: 'construction', geometry: line(a, b), ghost: true },
      { kind: 'point', at: a },
      { kind: 'point', at: b },
    ]
  },
}
