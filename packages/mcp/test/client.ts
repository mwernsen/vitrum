import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

export async function connectLive(config: string) {
  const client = new Client({ name: 'vitrum-e2e', version: '1' })
  await client.connect(new StdioClientTransport(JSON.parse(config).mcpServers.vitrum))
  async function call(name: string, args: Record<string, unknown> = {}) {
    const result = await client.callTool({ name, arguments: args })
    const [item] = result.content as { text: string }[]
    if (!item || result.isError) throw Error(item?.text ?? 'Missing tool response')
    return item.text
  }
  return {
    call,
    tools: async () => (await client.listTools()).tools.map((t) => t.name),
    close: () => client.close(),
  }
}
