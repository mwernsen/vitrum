// Run against an installed build with an isolated user profile.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron, expect } from '@playwright/test'

const profile = mkdtempSync(join(tmpdir(), 'vitrum-install-'))
const installed = await electron.launch({
  executablePath: process.argv[2],
  args: ['--user-data-dir=' + profile],
  timeout: 30000,
})
try {
  const page = await installed.firstWindow({ timeout: 20000 })
  const info = await installed.evaluate(({ app, Menu }) => ({
    packaged: app.isPackaged,
    arch: process.arch,
    version: app.getVersion(),
    resources: process.resourcesPath,
    updates: Menu.getApplicationMenu()?.items.some((item) =>
      item.submenu?.items.some((child) => child.label === 'Check for Updates…' && child.enabled),
    ),
  }))
  assert.ok(info.packaged && info.updates)
  if (process.platform === 'darwin') assert.equal(info.arch, process.arch)
  assert.equal(
    info.version,
    JSON.parse(readFileSync(new URL('./package.json', import.meta.url))).version,
  )
  assert.match(readFileSync(join(info.resources, 'app-update.yml'), 'utf8'), /repo: vitrum/)
  await page.getByRole('button', { name: 'New panel', exact: true }).click({ timeout: 30000 })
  await page.getByRole('button', { name: 'Create panel' }).click({ timeout: 30000 })
  await expect(page.getByRole('main', { name: 'Design canvas' })).toBeVisible({ timeout: 15000 })
  console.log('Installed editor and updater verified', info)
} finally {
  await installed.evaluate(({ app }) => app.exit(0)).catch(() => {})
}
