import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'

import { recoveryQueue, replaceFile } from './files'

const fail = vi.hoisted(() => vi.fn())
vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...fs,
    rename: async (from: string, to: string) => {
      fail()
      return fs.rename(from, to)
    },
  }
})
const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})
it('preserves the prior file and cleans up if replacement fails after flush', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vitrum-files-'))
  dirs.push(dir)
  const file = join(dir, 'a.vitrum')
  await writeFile(file, 'old')
  fail.mockImplementationOnce(() => {
    throw new Error('replacement interrupted')
  })
  const bytes = new TextEncoder().encode('new')
  await expect(replaceFile(file, bytes)).rejects.toThrow('interrupted')
  expect(await readFile(file, 'utf8')).toBe('old')
  expect(await readdir(dir)).toEqual(['a.vitrum'])
  await replaceFile(file, bytes)
  expect(await readFile(file, 'utf8')).toBe('new')
})
it('orders recovery operations and keeps processing after failure', async () => {
  const queue = recoveryQueue()
  const events: string[] = []
  const first = queue(async () => {
    await Promise.resolve()
    events.push('write')
    throw new Error('disk full')
  })
  const last = queue(async () => {
    events.push('clear')
  })
  await expect(first).rejects.toThrow('disk full')
  await last
  expect(events).toEqual(['write', 'clear'])
})
