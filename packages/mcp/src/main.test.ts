import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { line, vec2 } from '@vitrum/geometry'
import { createEmptyProject, packDocument, type Segment } from '@vitrum/model'
import { expect, it } from 'vitest'

it('inspects one saved square over stdio without changing it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vitrum-mcp-'))
  const file = join(dir, 'test panel.vitrum')
  const client = new Client({ name: 'test', version: '1' })
  try {
    const points = [vec2(0, 0), vec2(100, 0), vec2(100, 100), vec2(0, 100)]
    const segments: Record<string, Segment> = {}
    points.forEach((p, i) => {
      const next = (i + 1) % 4
      segments[i] = {
        id: String(i),
        role: 'border',
        geometry: line(p, points[next]!),
        endpoints: [String(i), String(next)],
      }
    })
    const bytes = packDocument(
      {
        ...createEmptyProject({ name: 'Square' }),
        segments,
        nodes: Object.fromEntries(points.map((pos, i) => [i, { pos }])),
      },
      new Map(),
    )
    await writeFile(file, bytes)
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        cwd: fileURLToPath(new URL('../', import.meta.url)),
        args: ['--import', 'tsx', 'src/main.ts', file],
      }),
    )
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name).sort()).toEqual([
      'get_document',
      'get_pieces',
      'render_preview',
      'run_checks',
    ])
    for (const tool of tools) expect(tool.annotations?.readOnlyHint).toBe(true)
    async function result(name: string) {
      const response = await client.callTool({ name, arguments: {} })
      expect(response.isError).toBeFalsy()
      return response.content
    }
    expect(await result('get_document')).toMatchObject([
      { text: expect.stringContaining('"pieces":1') },
    ])
    expect(await result('get_pieces')).toMatchObject([
      { text: expect.stringContaining('"areaMm2":10000') },
    ])
    expect(await result('run_checks')).toMatchObject([
      { text: expect.stringContaining('"violations"') },
    ])
    expect(await result('render_preview')).toMatchObject([
      { mimeType: 'image/png', data: expect.stringMatching(/^iVBOR/) },
    ])
    expect(await readFile(file)).toEqual(Buffer.from(bytes))
  } finally {
    await client.close()
    await rm(dir, { recursive: true, force: true })
  }
}, 15000)

it('advertises live tools without tuple-style items that Codex skips', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vitrum-mcp-'))
  const client = new Client({ name: 'test', version: '1' })
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        cwd: fileURLToPath(new URL('../', import.meta.url)),
        args: ['--import', 'tsx', 'src/main.ts', '--live', dir],
      }),
    )
    const { tools } = await client.listTools()
    expect(tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining([
        'draw_lines',
        'draw_curve',
        'preview_changes',
        'apply_design',
        'unassign_glass',
      ]),
    )
    const unassign = tools.find((tool) => tool.name === 'unassign_glass')!
    expect(unassign.annotations?.readOnlyHint).toBe(false)
    expect(unassign.inputSchema.required).toEqual(expect.arrayContaining(['revision', 'pieceIds']))
    for (const tool of tools) {
      expect(JSON.stringify(tool.inputSchema), tool.name).not.toContain('"items":[')
    }
  } finally {
    await client.close()
    await rm(dir, { recursive: true, force: true })
  }
}, 15000)
