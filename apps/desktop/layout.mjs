import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
import { build, preview } from 'vite'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../packages/ui/', import.meta.url))
const outDir = await mkdtemp(join(tmpdir(), 'vitrum-layout-'))
const config = { root, build: { outDir }, logLevel: 'error', preview: { host: '127.0.0.1' } }
let browser, server
try {
  await build(config)
  server = await preview(config)
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  })
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
  const failures = new Map()
  let checks = 0
  async function audit(state) {
    console.log(state)
    for (const [width, height] of [
      [1440, 900],
      [1280, 800],
      [1152, 720],
      [1024, 680],
      [900, 600],
    ]) {
      await page.setViewportSize({ width, height })
      const errors = await page.evaluate(async () => {
        await document.fonts.ready
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        const errors = []
        for (const el of document.querySelectorAll('body *')) {
          if (
            !el.clientWidth ||
            el.clientWidth < 3 ||
            el.matches('svg *,input,textarea,select,canvas,svg')
          )
            continue
          const css = getComputedStyle(el)
          if (
            el.matches('.panel,.topbar,.drawer,.shell,.head,.card,.foot,.rail,.statusbar') &&
            el.scrollHeight > el.clientHeight + 1 &&
            css.overflowY !== 'auto' &&
            // The open menu extends below its trigger. Check its viewport bounds separately.
            !el.matches('.topbar:has(.popover)')
          )
            errors.push(
              'vertical ' + el.classList[0] + ' ' + el.clientHeight + ' / ' + el.scrollHeight,
            )
          const label =
            el.tagName + '.' + [...el.classList].filter((x) => !x.startsWith('svelte-')).join('.')
          if (el.matches('.tip') && css.visibility === 'visible') {
            const rect = el.getBoundingClientRect()
            if (
              rect.left < 0 ||
              rect.right > innerWidth ||
              rect.top < 0 ||
              rect.bottom > innerHeight
            )
              errors.push('tooltip outside')
          }
          const dx = el.scrollWidth - el.clientWidth
          // The table drawer and physical ruler deliberately scroll. Floating tips, badges and the ruler grip extend beyond their anchors.
          const intentional = el.matches(
            '.chip-wrap:has(.popover),.ic:has(.badge),.bar:has(.handle),.stage:has(> .bar),.drawer > .body:not(.pad)',
          )
          // Zoomed reference geometry may extend past the canvas only within its clipped layer.
          const clippedReference = el.matches('.reference-overlay') && css.overflowX === 'clip'
          if (dx > 1 && !intentional && !clippedReference && css.textOverflow !== 'ellipsis')
            errors.push(label + ' +' + dx)
          if (
            el.matches(
              '[role=dialog],.popover,.chip,.topbar button,.drawer .head button,.foot button',
            )
          ) {
            const b = el.getBoundingClientRect()
            if (b.left < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1 || b.top < -1)
              errors.push(label + ' outside')
          }
        }
        const chips = [...document.querySelectorAll('.viewport .chip')].map((e) =>
          e.getBoundingClientRect(),
        )
        if (
          chips.length === 2 &&
          chips[0].right > chips[1].left &&
          chips[1].right > chips[0].left &&
          chips[0].bottom > chips[1].top &&
          chips[1].bottom > chips[0].top
        )
          errors.push('overlapping chips')
        return [...new Set(errors)]
      })
      if (
        process.env.LAYOUT_PREVIEWS &&
        width === 900 &&
        [
          'Glass',
          'catalogue',
          'Cutting list',
          'Quote',
          'trace',
          'export',
          'Glass preview',
          'Sheet layout',
          'Texture',
          'Sunlight',
          'Grain',
          'Pattern',
          'glass editor',
          'Bill of materials',
        ].includes(state)
      ) {
        await page.screenshot({ path: join(process.env.LAYOUT_PREVIEWS, state + '.png') })
      }
      checks++
      for (const msg of errors) if (!failures.has(msg)) failures.set(msg, state + ' ' + width)
    }
    await page.setViewportSize({ width: 1440, height: 900 })
  }
  try {
    await page.goto(server.resolvedUrls.local[0] + '?library')
    await page.getByText('Try a sample').first().waitFor()
    await audit('library')
    await click('Start blank')
    await audit('new')
    await page.keyboard.press('Escape')
    await click(/Glass library/)
    await click('New glass')
    const chooser = page.waitForEvent('filechooser')
    await click('Add photo')
    const sample = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 80
      canvas.height = 120
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, 80, 120)
      ctx.fillStyle = 'black'
      for (let x = 0; x < 80; x += 8) ctx.fillRect(x, 0, 4, 120)
      return canvas.toDataURL().split(',')[1]
    })
    await (
      await chooser
    ).setFiles({ name: 'Ridges.png', mimeType: 'image/png', buffer: Buffer.from(sample, 'base64') })
    await audit('photo choice')
    await click('Create surface relief')
    await page.getByText(/Backlit preview ·/).waitFor()
    await page.getByLabel('Crop zoom').fill('1.5')
    await page.getByLabel('Horizontal crop').fill('75')
    await page.getByLabel('Direction (°)').fill('45')
    await audit('photo relief')
    await click('Remove relief')
    const swatchChooser = page.waitForEvent('filechooser')
    await click('Add photo')
    await (
      await swatchChooser
    ).setFiles({ name: 'Swatch.png', mimeType: 'image/png', buffer: Buffer.from(sample, 'base64') })
    await click('Use as flat swatch')
    await page.getByLabel('Photographed width (mm)').fill('120')
    await audit('flat swatch')
    await click('Remove swatch')
    await page.getByRole('button', { name: 'Add photo' }).waitFor()
    await page.keyboard.press('Escape')
    await page.getByLabel('Collection', { exact: true }).selectOption('oceanside')
    await audit('catalogue')
    const decoded = await page.locator('.glass-home .card').evaluateAll(async (cards) => {
      const photos = cards
        .flatMap((card) => Array.from(card.querySelectorAll('[style]')))
        .map((el) => el.style.backgroundImage)
        .filter((url) => url.startsWith('url("data:image/jpeg'))
      await Promise.all(
        photos.map(async (url) => {
          const img = new Image()
          img.src = url.slice(5, -2)
          await img.decode()
        }),
      )
      return photos.length
    })
    assert.equal(decoded, 294, 'Oceanside product photos must decode')
    await page.locator('.glass-home .card').first().click()
    await audit('glass editor')
    await page.keyboard.press('Escape')
    await page.getByLabel('Collection', { exact: true }).selectOption('')
    await page.locator('.glass-home .card').first().click()
    await click('Delete')
    await audit('glass deletion')
    await page.keyboard.press('Escape')
    await page.goto(server.resolvedUrls.local[0] + '?library')
    await click('Try a sample')
    await page.locator('.shell').waitFor()
    await audit('draw')
    // Verify that workspace changes suspend editing and restore meaningful state.
    const view = (name) => page.getByRole('tab', { name, exact: true }).click()
    const zoom = () => page.getByLabel('Zoom level').innerText()
    // A toolbar click used to retain focus, so Enter clicked Line again and lost the draft.
    const drawing = page.locator('.canvas .stack')
    const ink = () =>
      drawing
        .locator('canvas.layer')
        .nth(1)
        .evaluate((c) => c.toDataURL())
    // audit restores the desktop viewport after its smallest case. Wait for ResizeObserver
    // and the following paint before capturing a reference at the final backing size.
    await page.waitForFunction(() => {
      const c = document.querySelector('.canvas .stack canvas.layer')
      return c.width === Math.round(c.clientWidth * devicePixelRatio)
    })
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    const before = await ink()
    for (const tool of ['Line (L)', 'Arc (A)']) {
      await click(tool)
      if (tool === 'Arc (A)') await click('Centre first')
      await drawing.click({ position: { x: 165, y: 130 } })
      await drawing.click({ position: { x: 248, y: 130 } })
      assert.ok(await drawing.evaluate((el) => document.activeElement === el))
      if (tool === 'Line (L)') await page.keyboard.press('Enter')
      else await drawing.click({ position: { x: 165, y: 213 } })
      await page.mouse.move(2, 2)
      await page.keyboard.press('Escape')
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      )
      assert.ok((await ink()) !== before, tool + ' did not commit to the content layer')
      await click('Undo')
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      )
      assert.ok((await ink()) === before, tool + ' undo did not restore the drawing')
    }
    const corner = page.getByRole('button', { name: 'Ruler origin' })
    const coords = page.getByLabel('Cursor position')
    const pos = await drawing.boundingBox()
    const zeroPoint = await corner.boundingBox()
    assert.ok(pos && zeroPoint)
    const x = pos.x + 190,
      y = pos.y + 160
    const marker = drawing.locator('.origin-marker')
    const zero = async () => assert.match(await coords.innerText(), /X 0\.0 mm\s+Y 0\.0 mm/)
    await page.mouse.move(x, y)
    await page.keyboard.press('Space')
    await zero()
    const initial = await marker.boundingBox()
    assert.ok(initial)
    await page.keyboard.down('Space')
    await page.mouse.down()
    await page.mouse.move(x + 30, y + 20, { steps: 4 })
    await page.mouse.up()
    await page.keyboard.up('Space')
    const moved = await marker.boundingBox()
    assert.ok(
      moved && Math.abs(moved.x - initial.x - 30) < 1 && Math.abs(moved.y - initial.y - 20) < 1,
    )
    await page.keyboard.press('Shift+Space')
    assert.equal(await marker.count(), 0)
    await page.keyboard.down('Space')
    await page.mouse.down()
    await page.mouse.move(x, y, { steps: 4 })
    await page.mouse.up()
    await page.keyboard.up('Space')
    assert.equal(await marker.count(), 0)
    const dragZero = async (tx, ty) => {
      await page.mouse.move(zeroPoint.x + 8, zeroPoint.y + 8)
      await page.mouse.down()
      await page.mouse.move(tx, ty, { steps: 5 })
      await page.mouse.up()
    }
    await dragZero(x, y)
    await zero()
    const placed = await marker.boundingBox()
    assert.ok(placed)
    await dragZero(pos.x - 25, y)
    assert.deepEqual(await marker.boundingBox(), placed)
    await corner.dblclick()
    assert.equal(await marker.count(), 0)
    await click('Line (L)')
    await click('Zoom in')
    const designZoom = await zoom()
    await view('Glass preview')
    await click('Zoom to fit')
    const previewZoom = await zoom()
    await click('Texture')
    const canvas = page.locator('.canvas .stack')
    const box = await canvas.boundingBox()
    assert.ok(box)
    await canvas.click({ position: { x: box.width * 0.46, y: box.height * 0.35 } })
    await click('↷ Right 90°')
    const angle = page.getByLabel('Rotation (deg)')
    assert.equal(await angle.inputValue(), '90')
    await view('Sheet layout')
    await page.keyboard.press('r')
    await click('Edit seams in Design ↗')
    assert.equal(await zoom(), designZoom)
    assert.equal(
      await page.getByRole('button', { name: 'Line (L)' }).getAttribute('aria-pressed'),
      'true',
    )
    await click('← Back to Sheet layout')
    await view('Glass preview')
    assert.equal(await zoom(), previewZoom)
    assert.equal(await angle.inputValue(), '90')
    await click('Undo')
    await click('Glass')
    await view('Design')
    await click('Zoom out')
    await page.keyboard.press('Escape')
    await page.locator('.topbar .tooltip').first().hover()
    await audit('toolbar tooltip')
    for (const selector of [
      '[data-testid=readiness-meter]',
      '[aria-label^="Technique:"]',
      '[aria-label^="Overlays,"]',
    ]) {
      await page.locator(selector).first().click()
      await audit(selector)
      await page.keyboard.press('Escape')
    }
    for (const section of ['Glass', 'Checks', 'Estimate', 'Versions', 'Draw', 'Tracing']) {
      await click(section)
      if (section === 'Glass') {
        const bounds = () =>
          page
            .locator('.palette select')
            .evaluateAll((fields) => fields.map((field) => field.getBoundingClientRect().toJSON()))
        const original = await bounds()
        assert.equal(original.length, 4)
        const collection = page.getByLabel('Collection', { exact: true })
        for (const value of ['oceanside', '', 'oceanside']) {
          await collection.selectOption(value)
          assert.deepEqual(await bounds(), original, 'Collection change moved the glass filters')
        }
        await page.locator('.palette .card').last().waitFor()
      }
      await audit(section)
      if (section === 'Glass') {
        await page.locator('.palette .glass').first().click()
        await page.getByRole('tab', { name: 'Project', exact: true }).click()
        await audit('project palette')
        const cleanup = page.getByRole('button', { name: /Delete all unused/ })
        const count = await cleanup.innerText()
        assert.ok(await cleanup.isEnabled())
        await cleanup.click()
        assert.ok(await cleanup.isDisabled())
        assert.equal((await page.locator('.palette .glass').count()) > 0, true)
        await click('Undo')
        assert.equal(await cleanup.innerText(), count)
      }
      if (section === 'Versions') {
        await click('Save version…')
        await audit('version')
        await page.getByPlaceholder('e.g. client draft 2').fill('LongName'.repeat(12))
        await page.getByPlaceholder('What changed?').fill('Notes'.repeat(30))
        await click('Save version')
        await click('Rename version')
        await audit('rename')
        await page.keyboard.press('Escape')
        await click('Delete version')
        await audit('delete')
        await page.keyboard.press('Escape')
        await click('Export for sharing…')
        await audit('sharing')
        await page.keyboard.press('Escape')
      }
    }
    const fixture = 'Sample'.repeat(20)
    const file = page.waitForEvent('filechooser')
    await click('Import SVG')
    await (
      await file
    ).setFiles({
      name: fixture + '.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><path d="M10 10H90V90H10Z"/></svg>',
      ),
    })
    await page.getByRole('dialog').waitFor()
    await audit('svg import')
    await page.keyboard.press('Escape')
    const photo = page.waitForEvent('filechooser')
    await click('Add image')
    await (
      await photo
    ).setFiles({
      name: fixture + '.png',
      mimeType: 'image/png',
      buffer: await page.screenshot({ clip: { x: 0, y: 0, width: 128, height: 128 } }),
    })
    await page.getByRole('button', { name: 'Flip horizontal' }).waitFor()
    await audit('image placement')
    const centre = await page.locator('.reference-overlay .move').boundingBox()
    assert.ok(centre)
    const imageX = page.getByLabel('X (mm)', { exact: true })
    const startX = await imageX.inputValue()
    await page.mouse.move(centre.x + 36, centre.y + 24)
    await page.mouse.down()
    await page.mouse.move(centre.x + 70, centre.y + 50, { steps: 5 })
    await page.mouse.up()
    assert.notEqual(await imageX.inputValue(), startX)
    await click('Undo')
    assert.equal(await imageX.inputValue(), startX)
    await click('Flip horizontal')
    await click('Flip vertical')
    assert.equal(await imageX.inputValue(), startX)
    await click('Calibrate scale…')
    const surface = page.getByRole('application', { name: 'Reference image editing surface' })
    await surface.click({ position: { x: 300, y: 300 } })
    await surface.click({ position: { x: 500, y: 300 } })
    await page.getByLabel('Real distance (mm)').fill('200')
    await audit('reference scale')
    await click('Apply scale')
    await click('Trace to lead lines…')
    await page.getByLabel('Autotrace preview').waitFor()
    await audit('trace')
    await page.keyboard.press('Escape')
    for (const mode of ['Pattern', 'Glass preview', 'Sunlight', 'Sheet layout', 'Design']) {
      await page.getByRole('tab', { name: mode, exact: true }).click()
      if (mode === 'Glass preview') {
        await page.getByRole('tab', { name: 'Library', exact: true }).click()
        if ((await page.getByLabel('Collection', { exact: true }).inputValue()) !== 'oceanside')
          throw Error('Lost supplier collection')
      }
      await audit(mode)
      const task = {
        Pattern: 'Print',
        'Glass preview': 'Texture',
        Sunlight: 'Lighting',
        'Sheet layout': 'Grain',
      }[mode]
      if (task) {
        await click(task)
        await audit(task)
      }
      if (mode === 'Sunlight') {
        const projections = new Set()
        for (const receiver of ['Wall', 'Floor', 'Panel']) {
          await view(receiver)
          if (receiver !== 'Panel') await audit(receiver)
          await page.evaluate(
            () =>
              new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
          )
          projections.add(await page.locator('canvas.light-render').evaluate((c) => c.toDataURL()))
        }
        assert.equal(projections.size, 3, 'Expected distinct wall, floor and direct views')
      }
      if (mode === 'Sheet layout') {
        await click('Checks')
        await audit('sheet checks')
        await click('Edit seams in Design ↗')
        await click('← Back to Sheet layout')
        await click('Sheets')
      }
    }
    await click('Cutting list')
    for (const name of ['Cutting list', 'Bill of materials', 'Quote']) {
      await page.getByRole('tab', { name, exact: true }).click()
      await audit(name)
    }
    await click('Close bench outputs')
    await click('Calibrate physical size')
    await audit('calibration')
    await page.keyboard.press('Escape')
    await click('Export')
    await audit('export')
    for (const button of await page.locator('.tasks button').all()) {
      await button.click()
      await audit(await button.innerText())
    }
  } finally {
    console.log(checks, 'layouts')
    for (const [msg, state] of failures) console.log(state, msg)
    if (failures.size) process.exitCode = 1
  }
} finally {
  await browser?.close()
  await server?.close()
  await rm(outDir, { recursive: true, force: true })
}
