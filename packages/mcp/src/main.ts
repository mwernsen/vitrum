import { readFile } from 'node:fs/promises'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { Resvg, initWasm } from '@resvg/resvg-wasm'
import { schematic, pieceKey, PATTERN_KINDS, PATTERN_LIMITS } from '@vitrum/core'
import { inspectProject, planPattern } from '@vitrum/drc'
import { z } from 'zod'
import { designs, edits, revision, highlightInput, editSchema, planEdit } from '@vitrum/automation'
import { request, type Snapshot } from './live'
import { STARTER_GLASSES, unpackDocument } from '@vitrum/model'

const wasm = (import.meta as ImportMeta & { envBundled?: boolean }).envBundled
  ? new URL('./renderer.wasm', import.meta.url)
  : new URL(import.meta.resolve('@resvg/resvg-wasm/index_bg.wasm'))
await initWasm(await readFile(wasm))

const file = process.argv[2]
const directory = file === '--live' ? process.argv[3] : undefined
if (
  !file ||
  (file === '--live' ? !directory || process.argv.length !== 4 : process.argv.length !== 3)
)
  throw Error('Provide a .vitrum file or --live DIRECTORY.')
const saved = directory
  ? undefined
  : analyze({ project: unpackDocument(await readFile(file)).project })
async function current(signal: AbortSignal) {
  if (saved) return saved
  return analyze(await request<Snapshot>(directory!, { type: 'inspect' }, signal))
}
function analyze({ project, revision, readOnly }: Snapshot) {
  return { ...inspectProject(project), revision, readOnly }
}

function preview({ segments, pieces, effective, project }: ReturnType<typeof inspectProject>) {
  const { paths, width, height, fillPath } = schematic(segments)
  const fills = pieces.map((p) => {
    const id = effective.get(pieceKey(p))
    const color = id && project.glasses[id]?.color
    const fill = color && /^#[\da-f]{6}$/i.test(color) ? color : '#eeeeee'
    return `<path fill="${fill}" fill-rule="evenodd" d="${fillPath(p)}"/>`
  })
  const strokes = paths.map(
    (line) => `<path fill="none" stroke="#222" stroke-width="2" d="${line}"/>`,
  )
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${fills.join('')}${strokes.join('')}</svg>`
  const renderer = new Resvg(svg, { background: 'white' })
  try {
    const image = renderer.render()
    try {
      return Buffer.from(image.asPng()).toString('base64')
    } finally {
      image.free()
    }
  } finally {
    renderer.free()
  }
}

const server = new McpServer({ name: 'vitrum', version: '0.1.0' })
const annotations = { readOnlyHint: true, openWorldHint: false }
function inspect(
  name: string,
  description: string,
  read: (state: ReturnType<typeof analyze>) => unknown,
) {
  server.registerTool(name, { description, annotations }, async (extra) => ({
    content: [{ type: 'text', text: JSON.stringify(read(await current(extra.signal))) }],
  }))
}
inspect(
  'get_document',
  'Summarize the panel, dimensions in mm and live revision for edits.',
  ({ project, segments, pieces, revision, readOnly }) => ({
    revision,
    readOnly,
    name: project.settings.name,
    panelSizeMm: project.settings.panelSize,
    technique: project.technique.kind,
    outputSegments: segments.length,
    pieces: pieces.length,
  }),
)
inspect(
  'get_pieces',
  'List closed pieces with their content IDs, dimensions and assigned glass.',
  ({ project, pieces, effective }) =>
    pieces.map((p) => {
      const id = pieceKey(p)
      const glassId = effective.get(id)
      return {
        id,
        areaMm2: p.area,
        perimeterMm: p.perimeter,
        centroidMm: p.centroid,
        glassId: glassId ?? null,
        glassName: glassId ? project.glasses[glassId]?.name : null,
      }
    }),
)
inspect(
  'run_checks',
  'Run Vitrum design rules on the panel, including cut contours and exclusions.',
  ({ check }) => check(),
)
server.registerTool(
  'render_preview',
  {
    description: 'Show a schematic PNG with glass base colours and fixed-width lines.',
    annotations,
  },
  async (extra) => ({
    content: [{ type: 'image', mimeType: 'image/png', data: preview(await current(extra.signal)) }],
  }),
)
if (directory) {
  inspect(
    'list_glass',
    'Available project and starter glass IDs, names and colours.',
    ({ project }) =>
      [
        ...new Map(
          [...STARTER_GLASSES, ...Object.values(project.glasses)].map((g) => [g.id, g]),
        ).values(),
      ].map(({ id, name, color }) => ({ id, name, color })),
  )
  inspect(
    'get_network',
    'Read source segments, vertex IDs, positions in mm and symmetry.',
    ({ project }) => ({
      segments: project.segments,
      nodes: project.nodes,
      symmetry: project.symmetry,
    }),
  )
  server.registerTool(
    'highlight_pieces',
    {
      description: 'Highlight pieces on the canvas. Pass an empty list to clear.',
      inputSchema: highlightInput,
      annotations: { destructiveHint: false, openWorldHint: false },
    },
    async (args, extra) => ({
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            await request(directory!, { type: 'highlight_pieces', ...args }, extra.signal),
          ),
        },
      ],
    }),
  )

  for (const [type, description] of [
    ['get_selection', 'Read selected source segment IDs and piece IDs.'],
    [
      'estimate_cost',
      'Estimate project totals from the panel price book. Check unassigned and unpriced glass.',
    ],
    [
      'get_cut_list',
      'Read the live cutting list by glass with piece labels and cut dimensions in mm.',
    ],
    [
      'calculate_bom',
      'Read the live bill of materials, including waste, glass, came or foil, reinforcement and weight.',
    ],
  ] as const)
    server.registerTool(type, { description, annotations }, async (extra) => ({
      content: [
        { type: 'text', text: JSON.stringify(await request(directory!, { type }, extra.signal)) },
      ],
    }))
  server.registerTool(
    'prepare_workshop',
    {
      description:
        'Create a ZIP with full-size templates, assembly, calibration and cut list PDF/CSV. Requires numbered pieces and a save dialog in Vitrum. Check design rules first.',
      inputSchema: { revision },
      annotations: { openWorldHint: false, readOnlyHint: false },
    },
    async (args, extra) => {
      await request(directory!, { type: 'prepare_workshop', ...args }, extra.signal)
      return { content: [{ type: 'text', text: 'Workshop ZIP saved in Vitrum.' }] }
    },
  )
  const edit = { destructiveHint: false, readOnlyHint: false, openWorldHint: false }
  const { minCount, maxCount, minStrength, maxStrength } = PATTERN_LIMITS
  const count = z.number().int().min(minCount).max(maxCount)
  server.registerTool(
    'generate_pattern',
    {
      description:
        'Preview a pattern on a blank sized panel. Optimize compares strengths by errors, warnings and smallest piece area. Set review=true with the current revision to request approval in Vitrum.',
      annotations: edit,
      inputSchema: {
        kind: z.enum(PATTERN_KINDS),
        rows: count,
        columns: count,
        strength: z
          .number()
          .min(minStrength)
          .max(maxStrength)
          .default(0.5)
          .describe('Brick stagger, fan taper or chevron offset'),
        optimize: z.boolean().default(false),
        review: z.boolean().default(false),
        revision: revision.optional(),
      },
    },
    async ({ review, revision, optimize, ...spec }, extra) => {
      const state = await current(extra.signal)
      if (review && (!revision || revision !== state.revision))
        throw Error('Refresh get_document before requesting review.')
      const { design, summary, alternatives } = planPattern(state.project, spec, optimize)
      const data = preview(design)
      if (review)
        await request(
          directory!,
          { type: 'generate_pattern', revision, spec: summary.parameters },
          extra.signal,
        )
      return {
        content: [
          { type: 'text', text: JSON.stringify({ applied: review, ...summary, alternatives }) },
          { type: 'image', mimeType: 'image/png', data },
        ],
      }
    },
  )
  server.registerTool(
    'preview_changes',
    {
      description:
        'Simulate a geometry or glass edit without changing the panel. Supply its type, revision and arguments inside edit. History and numbering require editor review.',
      inputSchema: { edit: editSchema },
      annotations,
    },
    async ({ edit }, extra) => {
      const state = await current(extra.signal)
      if (edit.revision !== state.revision) throw Error('Refresh get_document first.')
      if (edit.type === 'undo' || edit.type === 'redo' || edit.type === 'number_pieces')
        throw Error('Use editor review for history and numbering.')
      if (edit.type === 'unassign_glass')
        throw Error(
          'Use editor review for unassignment; live inheritance cannot be previewed here.',
        )
      const { command, summary } = planEdit(state.project, edit, () => state.detection)
      const result = inspectProject(command.apply(state.project))
      const text = JSON.stringify({
        summary,
        before: state.check().counts,
        after: result.check().counts,
        pieces: result.pieces.length,
      })
      return {
        content: [
          { type: 'text' as const, text },
          ...(result.segments.length
            ? [{ type: 'image' as const, mimeType: 'image/png', data: preview(result) }]
            : []),
        ],
      }
    },
  )
  for (const { type, inputSchema, description } of [...edits, ...designs]) {
    server.registerTool(
      type,
      {
        description: description + ' Requires approval in Vitrum.',
        inputSchema,
        annotations: edit,
      },
      async (args: Record<string, unknown>, extra: { signal: AbortSignal }) => {
        const result = await request(directory!, { ...args, type }, extra.signal)
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(result) }],
        }
      },
    )
  }
}
await server.connect(new StdioServerTransport())
