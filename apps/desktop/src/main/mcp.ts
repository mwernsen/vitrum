import { randomUUID } from 'node:crypto'
import { copyFileSync, readFileSync, lstatSync, mkdirSync, writeFileSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import { join } from 'node:path'
import { app, ipcMain, type BrowserWindow } from 'electron'

/** One authenticated request per local connection. A fresh endpoint and credential
 * on enable keep the copied client configuration stable across desktop sessions. */
export function installMcp(window: BrowserWindow) {
  const directory = process.env.VITRUM_MCP_DIR || join(app.getPath('userData'), 'mcp')
  const source = app.isPackaged
    ? join(process.resourcesPath, 'mcp', 'vitrum.mjs')
    : join(import.meta.dirname, '../mcp/vitrum.mjs')
  // AppImage mount paths change on every launch. Keep its entry point stable.
  const script = process.env.APPIMAGE ? join(directory, 'vitrum.mjs') : source
  const config = JSON.stringify(
    {
      mcpServers: {
        vitrum: {
          command: process.env.APPIMAGE || process.execPath,
          args: [script, '--live', directory],
          env: { ELECTRON_RUN_AS_NODE: '1' },
        },
      },
    },
    null,
    2,
  )
  const clients = new Set<Socket>()
  let token = ''
  const server = createServer((socket) => {
    if (!token || clients.size >= 8) return socket.destroy()
    clients.add(socket)
    const id = randomUUID()
    let data = ''
    let sent = false
    const reply = (event: Electron.IpcMainEvent, key: string, result: string) => {
      if (event.sender === window.webContents && key === id && !socket.destroyed)
        socket.end(result + '\n')
    }
    socket.on('close', () => {
      clients.delete(socket)
      ipcMain.off('mcp:reply', reply)
      if (sent && !window.isDestroyed()) window.webContents.send('mcp:cancel', id)
    })
    socket.setTimeout(55000, () => socket.destroy())
    socket.on('error', () => socket.destroy())
    socket.setEncoding('utf8')
    socket.on('data', (chunk) => {
      data += chunk
      if (data.length > 65536 || sent) return socket.destroy()
      if (!data.includes('\n')) return
      if (!token || !data.startsWith(token + ' ')) return socket.destroy()
      sent = true
      ipcMain.on('mcp:reply', reply)
      window.webContents.send('mcp:request', id, data.slice(token.length + 1).trim())
    })
  })
  function stop() {
    token = ''
    for (const socket of clients) socket.destroy()
    if (server.listening) server.close()
  }
  async function start() {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    const info = lstatSync(directory)
    if (
      !info.isDirectory() ||
      (process.platform !== 'win32' &&
        (info.uid !== process.getuid?.() || (info.mode & 0o077) !== 0))
    )
      throw Error('Use a private MCP directory owned by this user (0700).')
    if (process.env.APPIMAGE) {
      copyFileSync(source, script)
      copyFileSync(
        join(process.resourcesPath, 'mcp', 'renderer.wasm'),
        join(directory, 'renderer.wasm'),
      )
    }
    const endpoint =
      process.platform === 'win32'
        ? '\\\\.\\pipe\\vitrum-' + randomUUID()
        : join(directory, randomUUID().slice(0, 8) + '.sock')
    if (process.platform !== 'win32' && Buffer.byteLength(endpoint) > 103)
      throw Error('MCP path too long. Set VITRUM_MCP_DIR to a shorter private directory.')
    await new Promise<void>((resolve, reject) => {
      const fail = (e: Error) => {
        server.off('listening', ready)
        reject(e)
      }
      const ready = () => {
        server.off('error', fail)
        resolve()
      }
      server.once('error', fail)
      server.once('listening', ready)
      server.listen(endpoint)
    })
    try {
      if (window.isDestroyed()) {
        stop()
        return
      }
      token = randomUUID()
      writeFileSync(join(directory, 'connection.json'), JSON.stringify({ endpoint, token }), {
        mode: 0o600,
      })
    } catch (error) {
      stop()
      throw error
    }
  }
  // Persist only the user's choice. Each launch creates new connection credentials.
  const preference = join(directory, 'enabled')
  let failure = ''
  async function restore() {
    let enabled = !!process.env.VITRUM_MCP_DIR
    try {
      enabled = readFileSync(preference, 'utf8') === 'true'
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    if (enabled) await start()
  }
  let ready = restore().catch((error) => {
    failure = String(error)
  })
  ipcMain.handle('mcp:setup', async (_, enabled?: boolean) => {
    if (typeof enabled === 'boolean') {
      ready = ready.then(async () => {
        failure = ''
        try {
          if (enabled && !token) await start()
          if (!enabled) stop()
          writeFileSync(preference, String(enabled), { mode: 0o600 })
        } catch (error) {
          stop()
          failure = 'Could not save the MCP setting. ' + String(error)
        }
      })
    }
    await ready
    return { enabled: !!token, config, error: failure }
  })
  window.once('closed', () => {
    ipcMain.removeHandler('mcp:setup')
    stop()
  })
}
