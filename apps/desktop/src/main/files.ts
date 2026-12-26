import { randomUUID } from 'node:crypto'
import { open, realpath, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'

/** Never truncate the previous design. Keep the staging file on the same volume. */
export async function replaceFile(path: string, bytes: Uint8Array): Promise<void> {
  const target = await realpath(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
    return path
  })
  const prior = await stat(target).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
    return null
  })
  const temp = join(dirname(target), `.vitrum-${randomUUID()}.tmp`)
  const file = await open(temp, 'wx', prior ? prior.mode & 0o777 : 0o600)
  try {
    try {
      await file.writeFile(bytes)
      await file.sync()
    } finally {
      await file.close()
    }
    await rename(temp, target)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {})
    throw error
  }
}

/** Order recovery writes and discards even when the renderer is closing. */
export function recoveryQueue() {
  let tail = Promise.resolve()
  return (operation: () => Promise<void>) => {
    const next = tail.then(operation)
    tail = next.catch(() => {})
    return next
  }
}
