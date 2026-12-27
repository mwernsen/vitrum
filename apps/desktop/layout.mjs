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
          if (dx > 1 && !intentional && css.textOverflow !== 'ellipsis')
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
          'Render',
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
    await page.getByLabel('Collection', { exact: true }).selectOption('oceanside')
    await audit('catalogue')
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
    for (const section of ['Glass', 'Check', 'Make', 'Cost', 'History', 'Draw']) {
      await click(section)
      if (section === 'Glass') {
        await page.getByLabel('Collection', { exact: true }).selectOption('oceanside')
        await page.locator('.palette .card').last().waitFor()
      }
      await audit(section)
      if (section === 'Glass') {
        await page.locator('.palette .glass').first().click()
        await page.getByRole('tab', { name: 'Project', exact: true }).click()
        await audit('project palette')
      }
      if (section === 'History') {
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
    for (const mode of ['Cartoon', 'Render', 'Light', 'Nest', 'Design']) {
      await page.getByRole('tab', { name: mode, exact: true }).click()
      await audit(mode)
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
