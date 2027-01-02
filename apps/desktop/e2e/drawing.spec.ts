import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'

import { editorWindow } from './editor'

import { isolatedAppData } from './appdata'

let app: ElectronApplication
let runId = 0

test.beforeEach(async () => {
  const autosavePath = join(tmpdir(), `vitrum-e2e-draw-${process.pid}-${runId++}.vitrum`)
  app = await electron.launch({
    args: ['.'],
    env: { ...process.env, ...isolatedAppData(), VITRUM_AUTOSAVE_PATH: autosavePath },
  })
  // F-058: the app now opens on the launch screen; step into the editor.
  await editorWindow(app)
})

test.afterEach(async () => {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
})

// Drives the F-011 drawing tools end to end: draw a panel (border + lines + an arc + a
// bézier) with real pointer/keyboard input, confirm the segments land in the document,
// and confirm one undo removes one whole gesture (FR-1). Segment counts are read from the
// debug palette (the same signal F-002's E2E uses); pixel rendering is manual.
test('draws a panel of border, lines, an arc and a bézier', async () => {
  const window = await app.firstWindow()
  const canvas = window.getByRole('main', { name: 'Design canvas' })
  await expect(canvas).toBeVisible()
  const box = (await canvas.boundingBox())!

  const at = (x: number, y: number): [number, number] => [box.x + x, box.y + y]
  const click = (x: number, y: number) => window.mouse.click(...at(x, y))
  const dblclick = (x: number, y: number) => window.mouse.dblclick(...at(x, y))

  // Border (toolbar-only, no shortcut). Two corners auto-commit as four border segments.
  await window.getByRole('button', { name: 'Panel border' }).click()
  await click(100, 100)
  await click(360, 300)

  // Line polyline: L, click, click, double-click to finish → two welded spans.
  await window.keyboard.press('l')
  await click(120, 120)
  await click(180, 150)
  await dblclick(240, 120)

  // Arc (three-point): three clicks auto-commit one arc.
  await window.keyboard.press('a')
  await click(130, 200)
  await click(170, 240)
  await click(210, 200)

  // Bézier: B, click, double-click to finish → one (straight) cubic.
  await window.keyboard.press('b')
  await click(280, 140)
  await dblclick(340, 180)

  await expect(window.getByLabel('Unsaved changes')).toBeVisible()

  // The document now holds 4 (border) + 2 (line) + 1 (arc) + 1 (bézier) = 8 segments.
  await window.keyboard.press('Control+k')
  const palette = window.getByRole('dialog', { name: 'Debug commands' })
  const count = palette.getByTestId('segment-count')
  await expect(count).toHaveText('Segments: 8')

  // One undo removes one whole gesture, not one segment (FR-1): bézier, arc, line, border.
  await palette.getByRole('button', { name: 'Undo' }).click()
  await expect(count).toHaveText('Segments: 7') // − bézier (1)
  await palette.getByRole('button', { name: 'Undo' }).click()
  await expect(count).toHaveText('Segments: 6') // − arc (1)
  await palette.getByRole('button', { name: 'Undo' }).click()
  await expect(count).toHaveText('Segments: 4') // − line (2)
  await palette.getByRole('button', { name: 'Undo' }).click()
  await expect(count).toHaveText('Segments: 0') // − border (4)
})

test('Enter finishes a line after selecting the tool with the mouse', async () => {
  const window = await app.firstWindow()
  const canvas = window.getByRole('main', { name: 'Design canvas' })
  const line = window.getByRole('button', { name: 'Line (L)' })
  await line.click()
  await canvas.click({ position: { x: 120, y: 120 } })
  await canvas.click({ position: { x: 240, y: 180 } })
  await window.keyboard.press('Enter')
  await window.keyboard.press('Control+k')
  await expect(window.getByTestId('segment-count')).toHaveText('Segments: 1')
})

test('dragging a line with X held places its endpoint on release', async () => {
  const window = await app.firstWindow()
  await window.getByRole('button', { name: 'Line (L)' }).click()
  const box = (await window.getByRole('main', { name: 'Design canvas' }).boundingBox())!
  await window.mouse.move(box.x + 120, box.y + 120)
  await window.mouse.down()
  await window.keyboard.down('x')
  await window.mouse.move(box.x + 240, box.y + 180, { steps: 4 })
  await window.mouse.up()
  await window.keyboard.up('x')
  await window.keyboard.press('Enter')
  await window.keyboard.press('Control+k')
  await expect(window.getByTestId('segment-count')).toHaveText('Segments: 1')
})

test('Select and Delete remove just one guide, and Undo restores it', async () => {
  const window = await app.firstWindow()
  const canvas = window.getByRole('main', { name: 'Design canvas' })
  await window.keyboard.press('g')
  await canvas.click({ position: { x: 150, y: 120 } })
  await canvas.click({ position: { x: 150, y: 220 } })
  await window.getByRole('button', { name: 'Select (Esc)' }).click()
  await canvas.click({ position: { x: 220, y: 120 } })
  await expect(window.getByRole('button', { name: 'Delete guide' })).toBeVisible()
  await window.keyboard.press('Delete')
  await window.keyboard.press('Control+k')
  const count = window.getByTestId('segment-count')
  await expect(count).toHaveText('Segments: 1')
  await window.getByLabel('Debug commands').getByRole('button', { name: 'Undo' }).click()
  await expect(count).toHaveText('Segments: 2')
})

test('keeps a divider vertical and centred when a rail endpoint moves', async () => {
  const page = await app.firstWindow()
  const box = (await page.getByRole('main', { name: 'Design canvas' }).boundingBox())!
  const click = (x: number, y: number) => page.mouse.click(box.x + x, box.y + y)
  const dock = page.getByRole('complementary', { name: 'Panel dock' })
  await dock.getByRole('button', { name: 'Grid', exact: true }).click()
  await page.keyboard.press('r')
  await click(120, 130)
  await click(420, 330)
  await page.keyboard.press('l')
  await click(240, 130)
  await click(240, 330)
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Select (Esc)' }).click()
  await click(240, 230)
  const vertical = page.getByRole('button', { name: 'Vertical', exact: true })
  const midpoint = page
    .getByRole('toolbar', { name: 'Sketch relations' })
    .getByRole('button', { name: 'Midpoint' })
  await vertical.click()
  await click(240, 130)
  await midpoint.click()
  await expect(midpoint).toHaveAttribute('aria-pressed', 'true')
  await click(270, 230)
  const x = page.getByLabel('Start x', { exact: true })
  const center = Number(await x.inputValue())
  await expect(page.getByLabel('End x', { exact: true })).toHaveValue(String(center))
  await click(360, 130)
  const end = page.getByLabel('End x', { exact: true })
  const initial = Number(await end.inputValue())
  await end.fill(String(initial + 20))
  await end.blur()
  await expect(x).toHaveValue(String(center + 10))
})

test('selects a circle centre and a line directly and adds a midpoint relation', async () => {
  const page = await app.firstWindow()
  const box = (await page.getByRole('main', { name: 'Design canvas' }).boundingBox())!
  const click = (x: number, y: number) => page.mouse.click(box.x + x, box.y + y)
  const dock = page.getByRole('complementary', { name: 'Panel dock' })
  await dock.getByRole('button', { name: 'Grid', exact: true }).click()
  await page.keyboard.press('l')
  await click(120, 130)
  await click(420, 130)
  await page.keyboard.press('Enter')
  await page.keyboard.press('c')
  await click(180, 300)
  await click(220, 300)
  await page.keyboard.press('Escape')
  await click(180, 300)
  const bar = page.getByRole('toolbar', { name: 'Sketch relations' })
  await expect(bar.getByRole('button', { name: 'Fix' })).toBeVisible()
  await page.keyboard.down('Shift')
  await click(350, 130)
  await page.keyboard.up('Shift')
  await bar.getByRole('button', { name: 'Midpoint' }).click()
  await expect(bar.getByRole('button', { name: 'Midpoint' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.keyboard.press('Escape')
  await click(270, 130)
  await expect(page.getByRole('button', { name: 'Remove Midpoint', exact: true })).toBeVisible()
})

test('places, changes and removes a driving length on the canvas', async () => {
  const page = await app.firstWindow()
  const box = (await page.getByRole('main', { name: 'Design canvas' }).boundingBox())!
  const click = (x: number, y: number) => page.mouse.click(box.x + x, box.y + y)
  await page
    .getByRole('complementary', { name: 'Panel dock' })
    .getByRole('button', { name: 'Grid', exact: true })
    .click()
  await page.keyboard.press('l')
  await click(120, 230)
  await click(420, 230)
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await click(270, 230)
  const bar = page.getByRole('toolbar', { name: 'Sketch relations' })
  await bar.getByRole('button', { name: 'Length', exact: true }).click()
  await click(260, 340)
  const dimensions = page.getByRole('toolbar', { name: 'Driving dimensions' })
  const size = dimensions.getByRole('spinbutton')
  await expect(size).toBeVisible()
  await size.fill('90')
  await size.press('Enter')
  await dimensions.getByRole('button', { name: '90 mm' }).click()
  await size.fill('120')
  await dimensions.getByRole('button', { name: 'Apply' }).click()
  await dimensions.getByRole('button', { name: '120 mm' }).click()
  await dimensions.getByRole('button', { name: 'Remove' }).click()
  await expect(dimensions).toHaveCount(0)
})

test('drives the diameter of a circle on a midpoint and switches to radius', async () => {
  const page = await app.firstWindow()
  const box = (await page.getByRole('main', { name: 'Design canvas' }).boundingBox())!
  const click = (x: number, y: number) => page.mouse.click(box.x + x, box.y + y)
  await page
    .getByRole('complementary', { name: 'Panel dock' })
    .getByRole('button', { name: 'Grid', exact: true })
    .click()
  await page.keyboard.press('l')
  await click(120, 200)
  await click(420, 200)
  await page.keyboard.press('Enter')
  await page.keyboard.press('c')
  await click(180, 340)
  await click(220, 340)
  await page.keyboard.press('Escape')
  await click(180, 340)
  await page.keyboard.down('Shift')
  await click(350, 200)
  await page.keyboard.up('Shift')
  const bar = page.getByRole('toolbar', { name: 'Sketch relations' })
  await bar.getByRole('button', { name: 'Midpoint' }).click()
  await page.keyboard.press('Escape')
  await click(270, 240)
  await bar.getByRole('button', { name: 'Diameter' }).click()
  await click(390, 330)
  const dimensions = page.getByRole('toolbar', { name: 'Driving dimensions' })
  const size = dimensions.getByRole('spinbutton')
  await size.fill('80')
  await size.press('Enter')
  await expect(dimensions.getByRole('button', { name: 'Ø 80 mm' })).toBeVisible()
  await bar.getByRole('button', { name: 'Radius' }).click()
  await expect(size).toHaveValue('40')
  await size.press('Enter')
  await expect(dimensions.getByRole('button', { name: 'R 40 mm' })).toBeVisible()
  await expect(dimensions.getByRole('button')).toHaveCount(1)
  const inspector = page.getByRole('complementary', { name: 'Inspector' })
  await expect(inspector.getByRole('button', { name: 'Remove Midpoint' })).toBeVisible()
  await expect(inspector.locator('[data-constraint-icon="radius"]')).toHaveCount(1)
  await expect(inspector.locator('[data-constraint-icon="midpoint"]')).toHaveCount(1)
  const badge = page.locator('.symbols [data-constraint-icon="midpoint"]')
  await expect(badge).toHaveCount(0)
  const overlays = page.getByRole('button', { name: /^Overlays,/ })
  await overlays.click()
  const toggle = page.getByRole('button', { name: /^Constraint icons/ })
  await toggle.click()
  await expect(badge).toHaveCount(1)
  await toggle.click()
  await expect(badge).toHaveCount(0)
  await overlays.click()
  await inspector.getByRole('button', { name: /Radius 40 mm/i }).click()
  const input = inspector.getByRole('spinbutton', { name: 'Radius (mm)' })
  await input.fill('35')
  await input.press('Enter')
  await expect(dimensions.getByRole('button', { name: 'R 35 mm' })).toBeVisible()
  await page.keyboard.press('Escape')
  const summary = inspector.getByText('Constraints & dimensions (3)', { exact: true })
  await expect(summary).toBeVisible()
  await expect(inspector.getByRole('button', { name: 'Remove Radius' })).toHaveCount(0)
  await summary.click()
  await inspector.getByRole('button', { name: /Midpoint Circle/i }).hover()
  await inspector.getByRole('button', { name: 'Remove Midpoint' }).click()
  await expect(inspector.getByText('Constraints & dimensions (2)', { exact: true })).toBeVisible()
  await inspector.getByRole('button', { name: 'Remove Keep circular' }).click()
  await expect(inspector.getByText('Constraints & dimensions (1)', { exact: true })).toBeVisible()
  await expect(inspector.getByRole('button', { name: 'Remove Radius' })).toBeVisible()
})

test('starts Dimension from Draw and finds Length without switching to Select', async () => {
  const page = await app.firstWindow()
  const box = (await page.getByRole('main', { name: 'Design canvas' }).boundingBox())!
  const click = (x: number, y: number) => page.mouse.click(box.x + x, box.y + y)
  const dock = page.getByRole('complementary', { name: 'Panel dock' })
  await dock.getByRole('button', { name: 'Grid', exact: true }).click()
  await page.keyboard.press('l')
  await click(120, 230)
  await click(420, 230)
  await dock.getByRole('button', { name: 'Dimension (D)', exact: true }).click()
  await click(270, 230)
  await click(260, 340)
  const dimensions = page.getByRole('toolbar', { name: 'Driving dimensions' })
  const size = dimensions.getByRole('spinbutton')
  await expect(size).toBeVisible()
  await size.fill('90')
  await size.press('Enter')
  await expect(dimensions.getByRole('button', { name: '90 mm' })).toBeVisible()
  await dock.getByRole('button', { name: 'Dimension (D)', exact: true }).click()
  await expect(size).toHaveValue('90')
  await size.press('Escape')
  await page.keyboard.press('Escape')
  await page.keyboard.press('d')
  await expect(dock.getByRole('button', { name: 'Dimension (D)', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.keyboard.press('Escape')
  await expect(dock.getByRole('button', { name: 'Dimension (D)', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
})

test('offers curve relations on two edges and distance from a centre to an edge', async () => {
  const page = await app.firstWindow()
  const box = (await page.getByRole('main', { name: 'Design canvas' }).boundingBox())!
  const click = (x: number, y: number) => page.mouse.click(box.x + x, box.y + y)
  await page
    .getByRole('complementary', { name: 'Panel dock' })
    .getByRole('button', { name: 'Grid', exact: true })
    .click()
  for (const [x, r] of [
    [160, 40],
    [370, 60],
  ] as const) {
    await page.keyboard.press('c')
    await click(x, 300)
    await click(x + r, 300)
    await page.keyboard.press('Escape')
  }
  const bar = page.getByRole('toolbar', { name: 'Sketch relations' })
  await click(160, 300)
  await page.keyboard.down('Shift')
  await click(370, 360)
  await page.keyboard.up('Shift')
  await expect(bar.getByRole('button', { name: 'Point on curve' })).toBeVisible()
  await expect(bar.getByRole('button', { name: 'Distance' })).toBeVisible()
  await page.keyboard.press('Escape')
  await click(160, 340)
  await page.keyboard.down('Shift')
  await click(370, 360)
  await page.keyboard.up('Shift')
  await expect(bar.getByRole('button', { name: 'Tangent' })).toBeVisible()
  await expect(bar.getByRole('button', { name: 'Equal radius' })).toBeVisible()
  const concentric = bar.getByRole('button', { name: 'Concentric' })
  await concentric.click()
  await expect(concentric).toHaveAttribute('aria-pressed', 'true')
})

test('drags a rectangle corner through its floating toolbar and undoes the entire drag', async () => {
  const page = await app.firstWindow()
  const box = (await page.getByRole('main', { name: 'Design canvas' }).boundingBox())!
  const click = (x: number, y: number) => page.mouse.click(box.x + x, box.y + y)
  await page
    .getByRole('complementary', { name: 'Panel dock' })
    .getByRole('button', { name: 'Grid', exact: true })
    .click()
  await page.keyboard.press('r')
  await click(150, 160)
  await click(380, 360)
  await page.keyboard.press('Escape')
  await click(380, 360)
  const inspector = page.getByRole('complementary', { name: 'Inspector' })
  const x = inspector.getByRole('spinbutton', { name: 'X (mm)', exact: true })
  const y = inspector.getByRole('spinbutton', { name: 'Y (mm)', exact: true })
  const initial = [await x.inputValue(), await y.inputValue()]
  await page.mouse.move(box.x + 380, box.y + 360)
  await page.mouse.down()
  await page.mouse.move(box.x + 430, box.y + 270, { steps: 12 })
  await page.mouse.up()
  expect(Number(await x.inputValue())).toBeGreaterThan(Number(initial[0]))
  expect(Number(await y.inputValue())).toBeLessThan(Number(initial[1]))
  await page.keyboard.press('Control+z')
  await expect(x).toHaveValue(initial[0]!)
  await expect(y).toHaveValue(initial[1]!)
})
