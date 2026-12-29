import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'

import { editorWindow } from './editor'

import { isolatedAppData } from './appdata'

let app: ElectronApplication
let runId = 0

test.beforeEach(async () => {
  // Point autosave at a fresh, non-existent temp file so the real app-data autosave is
  // never read: otherwise a leftover snapshot raises the native crash-recovery dialog at
  // startup, which has no automatable answer and hangs the run until manually dismissed.
  const autosavePath = join(tmpdir(), `vitrum-e2e-app-${process.pid}-${runId++}.vitrum`)
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, ...isolatedAppData(), VITRUM_AUTOSAVE_PATH: autosavePath },
  })
  // F-058: the app now opens on the launch screen; step into the editor.
  await editorWindow(app)
})

test.afterEach(async () => {
  // Force-exit rather than graceful close: on macOS the app deliberately stays alive
  // after its last window closes (see main's window-all-closed handler), which can make
  // `app.close()` hang under load. `app.exit(0)` terminates deterministically.
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
})

test('opens a window titled Vitrum', async () => {
  const window = await app.firstWindow()
  await expect(window).toHaveTitle('Vitrum')
  if (process.env.VITRUM_E2E_HIDDEN !== '0') {
    const native = await app.browserWindow(window)
    expect(await native.evaluate((win) => win.isVisible() || win.isFocused())).toBe(false)
  }
})

test('renders the cockpit shell regions', async () => {
  const window = await app.firstWindow()
  await expect(window.getByRole('banner')).toBeVisible()
  await expect(window.getByRole('toolbar', { name: 'Tools' })).toBeVisible()
  await expect(window.getByRole('main', { name: 'Design canvas' })).toBeVisible()
  await expect(window.getByRole('complementary', { name: 'Panel dock' })).toBeVisible()
  await expect(window.getByRole('region', { name: 'Status bar' })).toBeVisible()
  await expect(window.getByRole('navigation', { name: 'Workspace sections' })).toBeVisible()
  // Cockpit v2: the inspector no longer collapses — with nothing selected it carries the active
  // view's context, so the right column is never dead space.
  await expect(window.getByRole('complementary', { name: 'Inspector' })).toBeVisible()
})

test('names the new panel on an empty document', async () => {
  const window = await app.firstWindow()
  // The chip reads the document's own name, which the new-panel dialog set (F-058 FR-3) — the
  // hardcoded "Sample panel" placeholder is gone. The readiness meter reflects real F-020 detection,
  // so an empty document has not cleared the geometry step.
  await expect(window.getByTestId('document-chip')).toContainText('Untitled panel')
  await expect(window.getByTestId('readiness-meter')).toContainText('/ 4')
  await window.getByTestId('readiness-meter').click()
  await expect(
    window.getByRole('dialog', { name: 'Ready to cut' }).getByRole('button', {
      name: /Geometry closes/,
    }),
  ).toContainText('no closed pieces yet')
})

test('toggles the measurement unit from the status bar', async () => {
  const window = await app.firstWindow()
  const unitButton = window.getByRole('button', { name: /Measurement unit/ })
  await expect(unitButton).toHaveText('mm')
  await unitButton.click()
  await expect(unitButton).toHaveText('in')
})

test('exposes the preload API with context isolation', async () => {
  const window = await app.firstWindow()
  const api = await window.evaluate(() => (globalThis as { vitrum?: unknown }).vitrum)
  expect(api).toMatchObject({ platform: expect.any(String) })
})

test('makes no external network requests (offline-first, F-004 FR-3)', async () => {
  const window = await app.firstWindow()
  // Fonts (Onest, Geist Mono), Lucide icons and styles are bundled; nothing
  // should be fetched from a CDN. Attach before reloading so we capture the
  // full asset load, then fail on any non-local http(s) request.
  const external: string[] = []
  window.on('request', (request) => {
    const url = request.url()
    if (/^https?:\/\//i.test(url) && !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(url)) {
      external.push(url)
    }
  })
  await window.reload()
  await window.waitForLoadState('networkidle')
  expect(external).toEqual([])
})
