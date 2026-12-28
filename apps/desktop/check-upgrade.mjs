// Exercise the published application's updater against the real public feed.
// Only run on disposable CI runners. The AppImage test replaces the executable.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron } from '@playwright/test'

const [binary, previous, mode] = process.argv.slice(2)
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)))
const profile = mkdtempSync(join(tmpdir(), 'vitrum-upgrade-'))
const installed = await electron.launch({
  executablePath: binary,
  args: ['--user-data-dir=' + profile],
  timeout: 30000,
})
try {
  await installed.firstWindow({ timeout: 20000 })
  const actual = await installed.evaluate(({ app }) => app.getVersion())
  assert.equal(actual, previous)
  const result = await installed.evaluate(
    ({ Menu, dialog, shell }, { version, mode }) => {
      const item = Menu.getApplicationMenu()
        .items.flatMap((i) => i.submenu?.items ?? [])
        .find((i) => i.label === 'Check for Updates…')
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Update prompt timed out')), 150000)
        const done = (value) => {
          clearTimeout(timer)
          resolve(value)
        }
        shell.openExternal = async (url) => done(url)
        let approved = false
        dialog.showMessageBox = async (options) => {
          if (
            !approved &&
            options.message === 'Vitrum ' + version + ' is available.' &&
            options.buttons[0] === (mode === 'manual' ? 'View release' : 'Download')
          ) {
            approved = true
            return { response: 0 }
          }
          if (
            approved &&
            options.message.startsWith('Vitrum ' + version + ' is ready.') &&
            options.buttons[0] === 'Restart and install'
          ) {
            done('ready')
            return { response: mode === 'appimage' ? 0 : 1 }
          }
          done(options.message)
          return { response: 1 }
        }
        item.click()
      })
    },
    { version, mode },
  )
  console.log(previous, '→', version, mode, result)
  assert.equal(
    result,
    mode === 'manual' ? 'https://github.com/mwernsen/vitrum/releases/latest' : 'ready',
  )
  if (mode === 'appimage') await installed.waitForEvent('close', { timeout: 30000 })
} finally {
  await installed.evaluate(({ app }) => app.exit(0)).catch(() => {})
}
