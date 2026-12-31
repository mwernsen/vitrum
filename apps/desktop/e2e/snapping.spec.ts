import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test'

import { editorWindow } from './editor'

import { isolatedAppData } from './appdata'

let app: ElectronApplication
let runId = 0

test.beforeEach(async () => {
  const autosavePath = join(tmpdir(), `vitrum-e2e-snap-${process.pid}-${runId++}.vitrum`)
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

// Drives F-012 endpoint snapping end to end: draw a line, then draw a second line whose start
// is clicked *near but not exactly* the first line's endpoint. With endpoint snap on (default),
// the second start welds to the first endpoint's exact coordinate (FR-1), so the network has
// one shared node — read as the debug palette's distinct-node count, which drops to 3 rather
// than 4. Also confirms the construction-guide tool and the snap chip are present.
test('welds a second line to an existing endpoint via endpoint snap', async () => {
  const window = await app.firstWindow()
  const canvas = window.getByRole('main', { name: 'Design canvas' })
  await expect(canvas).toBeVisible()
  const box = (await canvas.boundingBox())!

  const at = (x: number, y: number): [number, number] => [box.x + x, box.y + y]
  const click = (x: number, y: number) => window.mouse.click(...at(x, y))
  const dblclick = (x: number, y: number) => window.mouse.dblclick(...at(x, y))

  // Cockpit v2: the tools and the snap controls both live in the Draw dock section.
  const draw = window.getByRole('complementary', { name: 'Panel dock' })
  await expect(window.getByRole('button', { name: 'Guide (G)' })).toBeVisible()
  await expect(draw.getByRole('switch', { name: 'Snapping' })).toBeVisible()

  // Isolate endpoint snap from the zoom-adaptive grid: with grid snap on, the first line's
  // endpoints jump to grid nodes (spacing varies with zoom), which makes a fixed-pixel near-miss
  // brittle. Turn grid off so this test proves *endpoint* welding specifically.
  const gridChip = draw.getByRole('button', { name: 'Grid', exact: true })
  await expect(gridChip).toHaveAttribute('aria-pressed', 'true')
  await gridChip.click()
  await expect(gridChip).toHaveAttribute('aria-pressed', 'false')

  // First line: L, click, double-click → one span, endpoints at (200,200) and (300,200).
  await window.keyboard.press('l')
  await window.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await click(200, 200)
  await dblclick(300, 200)

  // Second line: start clicked ~5 px off the first endpoint. Endpoint snap pulls it onto the
  // exact node, so the two lines share a coordinate.
  await window.keyboard.press('l')
  await click(304, 203)
  await dblclick(420, 260)

  await expect(window.getByLabel('Unsaved changes')).toBeVisible()

  await window.keyboard.press('Control+k')
  const palette = window.getByRole('dialog', { name: 'Debug commands' })
  await expect(palette.getByTestId('segment-count')).toHaveText('Segments: 2')
  // Four endpoints, but two coincide exactly after the weld → three distinct nodes.
  await expect(palette.getByTestId('node-count')).toHaveText('Distinct nodes: 3')
})

test('measures without editing and adds an inset in one undo step', async () => {
  const page = await app.firstWindow()
  const canvas = page.getByRole('main', { name: 'Design canvas' })
  const box = (await canvas.boundingBox())!
  const click = (x: number, y: number) => page.mouse.click(box.x + x, box.y + y)
  for (const name of ['Centre', 'Quadrant']) {
    const chip = page.getByRole('button', { name, exact: true })
    await expect(chip).toHaveAttribute('aria-pressed', 'true')
    await chip.click()
    await expect(chip).toHaveAttribute('aria-pressed', 'false')
  }
  await page.keyboard.press('m')
  await click(150, 150)
  await click(350, 300)
  const reading = page.getByLabel('Measurement', { exact: true })
  await expect(reading).toContainText('ΔX')
  await expect(page.getByLabel('Unsaved changes')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(reading).toHaveCount(0)
  await page.getByRole('button', { name: 'Panel border', exact: true }).click()
  await click(150, 150)
  await click(410, 350)
  await page.getByRole('button', { name: 'Offset (O)' }).click()
  await page.getByRole('button', { name: 'Panel inset' }).click()
  const distance = page.getByLabel('Inset distance')
  await distance.fill('99999')
  const add = page.getByRole('button', { name: 'Add inset' })
  await expect(add).toBeDisabled()
  await distance.fill('10')
  await add.click()
  const count = async (n: number) => {
    await page.keyboard.press('Control+k')
    await expect(page.getByTestId('segment-count')).toHaveText('Segments: ' + n)
    await page.keyboard.press('Escape')
  }
  await count(8)
  await page.keyboard.press('ControlOrMeta+z')
  await count(4)
})

test('picks the centre and a quadrant of a circle while measuring', async () => {
  const page = await app.firstWindow()
  const box = (await page.getByRole('main', { name: 'Design canvas' }).boundingBox())!
  const dock = page.getByRole('complementary', { name: 'Panel dock' })
  await dock.getByRole('button', { name: 'Grid', exact: true }).click()
  await page.getByRole('button', { name: 'Circle (C)' }).click()
  const x = box.x + 250,
    y = box.y + 200
  await page.mouse.click(x, y)
  await page.mouse.click(x + 80, y)
  await page.getByRole('button', { name: 'Measure (M)' }).click()
  const hit = page.getByLabel('Active snap')
  await page.mouse.move(x + 2, y + 2)
  await expect(hit).toHaveText('Centre')
  await page.mouse.click(x + 2, y + 2)
  await page.mouse.move(x + 2, y + 81)
  await expect(hit).toHaveText('Quadrant')
  await page.mouse.click(x + 2, y + 81)
  await expect(page.getByLabel('Measurement', { exact: true })).toContainText('90.0°')
})

test('Shift locks a measurement while hovering and holds the result after release', async () => {
  const page = await app.firstWindow()
  const box = (await page.getByRole('main', { name: 'Design canvas' }).boundingBox())!
  const dock = page.getByRole('complementary', { name: 'Panel dock' })
  await dock.getByRole('button', { name: 'Grid', exact: true }).click()
  await page.keyboard.press('m')
  await page.mouse.click(box.x + 150, box.y + 150)
  await page.mouse.move(box.x + 310, box.y + 190)
  const reading = page.getByLabel('Measurement', { exact: true })
  await expect(reading).toContainText('14.0°')
  await page.keyboard.down('Shift')
  await expect(reading).toContainText('ΔY 0.0 mm')
  await page.mouse.click(box.x + 310, box.y + 190)
  await page.keyboard.up('Shift')
  await expect(reading).toContainText('ΔY 0.0 mm')
})

test('offsets an internal rectangle as a connected chain with typed distance', async () => {
  const page = await app.firstWindow()
  const box = (await page.getByRole('main', { name: 'Design canvas' }).boundingBox())!
  const dock = page.getByRole('complementary', { name: 'Panel dock' })
  await dock.getByRole('button', { name: 'Grid', exact: true }).click()
  await page.keyboard.press('r')
  await page.mouse.click(box.x + 150, box.y + 150)
  await page.mouse.click(box.x + 410, box.y + 340)
  await page.keyboard.press('o')
  await expect(dock.getByRole('button', { name: 'Connected', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.mouse.click(box.x + 250, box.y + 150)
  await page.mouse.move(box.x + 250, box.y + 180)
  await expect(page.getByLabel('Offset distance')).toBeVisible()
  await expect(dock.getByRole('button', { name: 'Choose glass' })).toHaveCount(0)
  await page.keyboard.type('10')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Control+k')
  await expect(page.getByTestId('segment-count')).toHaveText('Segments: 8')
  await expect(page.getByTestId('node-count')).toHaveText('Distinct nodes: 8')
})

test('shows tool names on hover and changes variants with buttons or shortcuts', async () => {
  const page = await app.firstWindow()
  const circle = page.getByRole('button', { name: 'Circle (C)' })
  await circle.hover()
  await expect(page.getByRole('tooltip', { name: /Circle \(C\)/ })).toBeVisible()
  await circle.click()
  const ellipse = page.getByRole('button', { name: 'Ellipse', exact: true })
  await ellipse.click()
  await expect(ellipse).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('c')
  await expect(ellipse).toHaveAttribute('aria-pressed', 'false')
})
