// Run from packages/mcp after build.mjs. Discover tools without connecting to a user's editor.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { designs, edits } from '@vitrum/automation'
import { createEmptyProject, packDocument } from '@vitrum/model'

async function discover(args: string[]) {
  const client = new Client({ name: 'vitrum-parity', version: '1' })
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [resolve('../../apps/desktop/out/mcp/vitrum.mjs'), ...args],
      }),
    )
    const tools = []
    let cursor: string | undefined
    do {
      const page = await client.listTools({ cursor })
      tools.push(...page.tools)
      cursor = page.nextCursor
    } while (cursor)
    if (!tools.length) throw Error('Empty MCP inventory')
    return tools
  } finally {
    await client.close()
  }
}

const dir = await mkdtemp(join(tmpdir(), 'vitrum-parity-'))
try {
  const file = join(dir, 'sample.vitrum')
  await writeFile(file, packDocument(createEmptyProject({ name: 'Sample' }), new Map()))
  const live = await discover(['--live', dir])
  const saved = await discover([file])
  const docs = await readFile('README.md', 'utf8')
  const table = docs.match(/^## Tool reference\s*\n((?:\|.*\n)+)/m)?.[1]
  if (!table) throw Error('Missing MCP tool reference table')
  const documented = [...table.matchAll(/\x60([a-z_]+)\x60/g)].map((m) => m[1])
  const names = live.map((t) => t.name)
  const shared = [...edits, ...designs]
  const report = {
    live: live.map((t) => ({
      name: t.name,
      required: t.inputSchema.required ?? [],
      fields: Object.keys(t.inputSchema.properties ?? {}),
    })),
    saved: saved.map((t) => t.name),
    savedWithoutReadOnlyHint: saved.filter((t) => !t.annotations?.readOnlyHint).map((t) => t.name),
    documentedButAbsent: documented.filter((n) => !names.includes(n)),
    absentFromTable: names.filter((n) => !documented.includes(n)),
    sharedActionDrift: shared
      .filter((a) => {
        const schema = live.find((t) => t.name === a.type)?.inputSchema
        return (
          !schema?.required?.includes('revision') ||
          Object.keys(a.inputSchema).sort().join() !==
            Object.keys(schema.properties ?? {})
              .sort()
              .join()
        )
      })
      .map((a) => a.type),
  }
  console.log(JSON.stringify(report))
} finally {
  await rm(dir, { recursive: true, force: true })
}
