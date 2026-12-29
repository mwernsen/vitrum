import { readFile } from 'node:fs/promises'
import { createConnection } from 'node:net'
import { join } from 'node:path'
import type { Project } from '@vitrum/model'

export interface Snapshot {
  project: Project
  revision?: string
  readOnly?: boolean
}
export async function request<T>(
  directory: string,
  body: unknown,
  signal: AbortSignal,
): Promise<T> {
  const { endpoint, token } = JSON.parse(
    await readFile(join(directory, 'connection.json'), 'utf8').catch(() => {
      throw Error('Enable AI connection (MCP) in Vitrum first.')
    }),
  )
  return new Promise<T>((resolve, reject) => {
    const socket = createConnection({ path: endpoint, signal })
    let data = ''
    socket.setEncoding('utf8')
    socket.setTimeout(57000, () => socket.destroy(new Error('Editor timed out.')))
    socket.on('connect', () => socket.write(token + ' ' + JSON.stringify(body) + '\n'))
    socket.on('error', () =>
      reject(Error('Could not reach Vitrum. Enable AI connection (MCP) and open a panel.')),
    )
    socket.on('data', (chunk) => {
      data += chunk
    })
    socket.on('end', () => {
      try {
        const result = JSON.parse(data)
        if (result.error) reject(new Error(result.error))
        else resolve(result)
      } catch {
        reject(new Error('Editor disconnected.'))
      }
    })
  })
}
