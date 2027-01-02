import {
  MAX_PANEL_MM,
  pieceKey,
  symmetryAssignmentRouter,
  type DetectionResult,
} from '@vitrum/core'
import { inspectProject } from '@vitrum/drc'
import { cubic, line, vec2, polygon, pointInPolygon } from '@vitrum/geometry'
import {
  addSegmentsWelded,
  moveNode,
  outputSegments,
  sequence,
  setGlassAssignments,
  setSymmetry,
  setTechniqueKind,
  STARTER_GLASSES,
  updateSettings,
  upsertGlass,
  type Command,
  type Project,
} from '@vitrum/model'
import { z } from 'zod'

export const revision = z.string().uuid().describe('Current revision from get_document')
const id = z.string().min(1).max(256)
const coordinate = z.number().min(-100000).max(100000)
const size = z.number().positive().max(MAX_PANEL_MM)
// Homogeneous arrays keep MCP JSON Schema items object-valued for Codex.
const point = z
  .array(coordinate)
  .length(2)
  .transform((values) => values as [number, number])
function four<T extends z.ZodType>(item: T) {
  type Value = z.output<T>
  return z
    .array(item)
    .length(4)
    .transform((values) => values as [Value, Value, Value, Value])
}
const span = four(coordinate)
const pieceIds = z.array(id).min(1).max(100)
const paint = { glassId: id, pieceIds }

// One definition for discovery and the editor's trust boundary.
function action<K extends string, S extends z.ZodRawShape>(
  type: K,
  description: string,
  fields: S,
) {
  return {
    type,
    description,
    inputSchema: { revision, ...fields },
    schema: z.object({ type: z.literal(type), revision, ...fields }),
  }
}
export const edits = [
  action('create_panel', 'Set name, size in mm and technique on an empty editor panel.', {
    name: z.string().trim().min(1).max(120),
    widthMm: size,
    heightMm: size,
    technique: z.enum(['lead', 'foil']),
  }),
  action('draw_lines', 'Draw welded lead lines [x1,y1,x2,y2] in mm.', {
    lines: z.array(span).min(1).max(100),
  }),
  action('draw_curve', 'Draw a cubic lead curve with four [x,y] points in mm.', {
    start: point,
    control1: point,
    control2: point,
    end: point,
  }),
  action(
    'split_piece',
    'Divide a closed piece with a straight lead line [x1,y1,x2,y2] between its edges in mm.',
    { pieceId: id, line: span },
  ),
  action('move_vertex', 'Move a source node and its connected segments to [x,y] in mm.', {
    nodeId: id,
    position: point,
  }),
  action('apply_symmetry', 'Set live symmetry about a centre in mm. Angles are in degrees.', {
    mode: z.enum(['none', 'mirror', 'double-mirror', 'radial']),
    center: point,
    angleDegrees: z.number().min(-360).max(360).default(90),
    count: z.number().int().min(2).max(24).default(6),
    mirror: z.boolean().default(false),
  }),
  action('assign_glass', 'Assign one glass to pieces and their symmetry replicas.', paint),
  action('unassign_glass', 'Clear glass from pieces and their symmetry replicas.', { pieceIds }),
  action('apply_palette', 'Apply several glass assignments in one edit.', {
    groups: z.array(z.object(paint)).min(1).max(32),
  }),
  action('number_pieces', 'Number pieces using the active scheme, preserving manual labels.', {}),
  action('undo', 'Undo the last editor action, including manual edits.', {}),
  action('redo', 'Redo the last undone editor action.', {}),
] as const
export const editSchema = z.discriminatedUnion('type', [
  edits[0].schema,
  ...edits.slice(1).map((e) => e.schema),
])
export type Edit = z.infer<typeof editSchema>
export const highlightInput = { revision, pieceIds: z.array(id).max(100) }
export const highlightSchema = z.object(highlightInput)
export interface Proposal {
  command: Command
  summary: string
  colors?: Map<string, string>
  affected?: Set<string>
}
export function planEdit(
  doc: Project,
  edit: Exclude<Edit, { type: 'number_pieces' | 'undo' | 'redo' }>,
  detect: () => DetectionResult,
  resolveAssignments?: (
    detection: DetectionResult,
    stored: Project['assignments'],
  ) => ReadonlyMap<string, string>,
): Proposal {
  const network = { segments: outputSegments(doc), nodes: doc.nodes }
  switch (edit.type) {
    case 'create_panel': {
      if (Object.keys(doc.segments).length || doc.layers.length || doc.reinforcements.length)
        throw Error('Open an empty panel first.')
      const { name, widthMm: width, heightMm: height, technique } = edit
      return {
        command: sequence([
          updateSettings({ name, panelSize: { width, height } }),
          setTechniqueKind(technique),
        ]),
        summary: `Set up ${name} · ${width} × ${height} mm · ${technique}`,
      }
    }
    case 'draw_lines':
    case 'split_piece': {
      const lines = edit.type === 'split_piece' ? [edit.line] : edit.lines
      const command = addSegmentsWelded(network, lines.map(lineDraft))
      if (edit.type === 'split_piece') {
        const before = detect().pieces.map(pieceKey)
        const after = inspectProject(command.apply(doc)).pieces.map(pieceKey)
        if (
          !before.includes(edit.pieceId) ||
          after.includes(edit.pieceId) ||
          after.length !== before.length + 1 ||
          before.some((k) => k !== edit.pieceId && !after.includes(k))
        )
          throw Error('Choose a line that divides exactly the requested piece.')
      }
      return {
        command,
        summary:
          edit.type === 'split_piece'
            ? 'Split one piece'
            : `Add ${lines.length} lead line(s) to ${doc.settings.name}`,
      }
    }
    case 'draw_curve': {
      const draft = curveDraft([edit.start, edit.control1, edit.control2, edit.end])
      return {
        command: addSegmentsWelded(network, [draft]),
        summary: 'Add a cubic lead curve',
      }
    }
    case 'move_vertex': {
      if (!Object.hasOwn(doc.nodes, edit.nodeId)) throw Error('Unknown node.')
      return {
        command: moveNode(edit.nodeId, vec2(...edit.position)),
        summary: 'Move vertex to ' + edit.position.join(', ') + ' mm',
      }
    }
    case 'apply_symmetry': {
      const { mode, center, count, mirror, angleDegrees } = edit
      return {
        command: setSymmetry({
          mode,
          center: vec2(...center),
          count,
          mirror,
          angle: (angleDegrees * Math.PI) / 180,
        }),
        summary: 'Set symmetry to ' + mode,
      }
    }
    case 'unassign_glass': {
      const detection = detect()
      const { pieces, symLineage = {} } = detection
      const keys = new Set(pieces.map(pieceKey))
      const sources = new Set<string>()
      const patch: Record<string, string | null> = {}
      const router = symmetryAssignmentRouter(symLineage, doc.assignments)
      for (const id of edit.pieceIds) {
        if (!keys.has(id)) throw Error('Unknown piece.')
        sources.add(router.route(patch, id, null))
      }
      const affected = new Set(sources)
      for (const [replica, source] of Object.entries(symLineage)) {
        if (!sources.has(source)) continue
        affected.add(replica)
      }
      const command = setGlassAssignments(patch)
      if (!resolveAssignments)
        throw Error('Live glass inheritance is unavailable. Use editor review.')
      const remaining = resolveAssignments(detection, command.apply(doc).assignments)
      if ([...affected].some((id) => remaining.has(id)))
        throw Error('Cannot unassign glass inherited from a split or reshaped ancestor.')
      if (!Object.keys(patch).some((id) => Object.hasOwn(doc.assignments, id)))
        throw Error('Selected pieces are already unassigned.')
      return { command, affected, summary: `Unassign glass from ${affected.size} piece(s)` }
    }
    case 'assign_glass':
    case 'apply_palette': {
      const { pieces, symLineage = {} } = detect()
      const router = symmetryAssignmentRouter(symLineage, doc.assignments)
      const keys = new Set(pieces.map(pieceKey))
      const assignments = new Map<string, string>()
      const colors = new Map<string, string>()
      const additions = new Map<string, Command>()
      const groups = edit.type === 'assign_glass' ? [edit] : edit.groups
      for (const { glassId, pieceIds } of groups) {
        const glass =
          Object.values(doc.glasses).find((g) => g.id === glassId) ??
          STARTER_GLASSES.find((g) => g.id === glassId)
        if (!glass || !/^#[0-9a-f]{6}$/i.test(glass.color)) throw Error('Unknown glass.')
        if (!Object.hasOwn(doc.glasses, glass.id)) additions.set(glass.id, upsertGlass(glass))
        for (const id of pieceIds) {
          if (!keys.has(id)) throw Error('Unknown piece.')
          const target = router.sourceOf(id)
          if (assignments.has(target) && assignments.get(target) !== glassId)
            throw Error('Conflicting glass for a piece or its replica.')
          assignments.set(target, glassId)
          colors.set(target, glass.color)
        }
      }
      // A stored replica takes precedence over its source. Clear stale overrides just
      // like the paint tool, including assignments materialised by an earlier save.
      const patch: Record<string, string | null> = {}
      for (const [source, glass] of assignments) router.route(patch, source, glass)
      for (const [key, source] of Object.entries(symLineage)) {
        if (!colors.has(source)) continue
        colors.set(key, colors.get(source)!)
      }
      const command = sequence([...additions.values(), setGlassAssignments(patch)])
      return {
        command,
        colors,
        summary: `Apply ${groups.length} glass group(s) to ${colors.size} piece(s)`,
      }
    }
  }
}

const previewOnly = z.boolean().default(false).describe('Check without opening review')
export const designs = [
  action(
    'apply_design',
    'Add a complete network in mm. Lines [x1,y1,x2,y2], cubic curves [start,c1,c2,end]. Paint by interior points.',
    {
      lines: z.array(span).max(1000).default([]),
      curves: z.array(four(point)).max(500).default([]),
      paint: z
        .array(z.object({ glassId: id, at: point }))
        .max(500)
        .default([]),
      previewOnly,
    },
  ),
  action(
    'generate_from_image',
    'Trace the selected calibrated Vitrum reference (dark line art) locally.',
    {
      thresholdLuma: z.number().int().min(0).max(255).optional(),
      simplifyMm: z.number().min(0.01).max(10).optional(),
      previewOnly,
    },
  ),
  action(
    'optimize_design',
    'Repair near misses. Optionally merge small unpainted pieces. Only propose improvements.',
    {
      allowMerges: z.boolean().default(false),
      previewOnly,
    },
  ),
] as const
export const designSchema = z.discriminatedUnion('type', [
  designs[0].schema,
  designs[1].schema,
  designs[2].schema,
])
type Design = z.infer<typeof designSchema>
type NetworkDesign = Extract<Design, { type: 'apply_design' }>
function lineDraft([x, y, u, v]: NetworkDesign['lines'][number]) {
  if (Math.hypot(u - x, v - y) < 0.01) throw Error('Line is too short.')
  return { geometry: line(vec2(x, y), vec2(u, v)), role: 'lead' as const }
}
function curveDraft([a, b, c, d]: NetworkDesign['curves'][number]) {
  if (Math.hypot(a[0] - d[0], a[1] - d[1]) < 0.01) throw Error('Choose distinct curve endpoints.')
  return { geometry: cubic(vec2(...a), vec2(...b), vec2(...c), vec2(...d)), role: 'lead' as const }
}
export function planNetwork(doc: Project, design: NetworkDesign): Proposal {
  const { lines, curves, paint, revision } = design
  if (!lines.length && !curves.length) throw Error('Provide lines or curves.')
  const drafts = [...lines.map(lineDraft), ...curves.map(curveDraft)]
  const draw = addSegmentsWelded({ segments: outputSegments(doc), nodes: doc.nodes }, drafts)
  const summary = 'Add ' + drafts.length + ' lead segments'
  if (!paint.length) return { command: draw, summary }
  const next = draw.apply(doc)
  const { detection } = inspectProject(next)
  const regions = detection.pieces.map((p) => ({
    key: pieceKey(p),
    shape: polygon(p.ring, p.holeRings),
  }))
  const groups = paint.map(({ glassId, at }) => {
    const region = regions.find((r) => pointInPolygon(r.shape, vec2(...at)))
    if (!region) throw Error('No piece at ' + at.join(', '))
    return { glassId, pieceIds: [region.key] }
  })
  const palette = planEdit(next, { type: 'apply_palette', groups, revision }, () => detection)
  return {
    ...palette,
    command: sequence([draw, palette.command]),
    summary: summary + ' · ' + palette.summary,
  }
}
