import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { _electron as electron, expect, test } from '@playwright/test'
import { connectLive } from '../../../packages/mcp/test/client'
import { baseEnv, isolatedAppData } from './appdata'
import { editorWindow } from './editor'

test('live MCP reviews each batch, checks revisions and participates in undo', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vmcp-'))
  const executablePath = process.env.VITRUM_MCP_TEST_APP
  const app = await electron.launch({
    executablePath,
    args: [...(executablePath ? [] : ['.']), '--user-data-dir=' + dir],
    env: {
      ...baseEnv(),
      ...isolatedAppData(),
      VITRUM_MCP_DIR: '',
      VITRUM_IMPORT_IMAGE_PATH: join(process.cwd(), 'e2e/fixtures/cartoon-scan.png'),
    },
  })
  let close: (() => Promise<void>) | undefined
  try {
    const home = await app.firstWindow()
    await home.getByRole('button', { name: /AI connection/ }).click()
    await home.getByRole('switch', { name: 'Local MCP server' }).click()
    await expect(home.getByRole('switch', { name: 'Local MCP server' })).toBeChecked()
    const json = home.getByLabel('MCP configuration')
    await expect(json).toBeHidden()
    await home.getByRole('button', { name: 'View JSON' }).click()
    await expect(json).toBeVisible()
    const config = await json.inputValue()
    await home.getByRole('button', { name: 'Hide JSON' }).click()
    await expect(json).toBeHidden()
    // Exercise the copy button without touching the user's system clipboard.
    await home.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text: string) => {
            document.body.dataset.copied = text
          },
        },
      })
    })
    await home.getByRole('button', { name: 'Copy configuration' }).click()
    await expect(home.getByRole('button', { name: 'Copied' })).toBeVisible()
    expect(await home.evaluate(() => document.body.dataset.copied)).toBe(config)
    const connection = await connectLive(config)
    close = connection.close
    const { call } = connection
    await home.keyboard.press('Escape')
    const page = await editorWindow(app)
    const read = async (name = 'get_document') => JSON.parse(await call(name))
    expect(await connection.tools()).toHaveLength(29)
    await page.getByRole('button', { name: 'Tracing' }).click()
    await page.getByRole('button', { name: /add image/i }).click()
    await page.getByRole('button', { name: 'Calibrate scale…' }).click()
    const surface = page.getByRole('application', { name: 'Reference image editing surface' })
    await surface.click({ position: { x: 300, y: 300 } })
    await surface.click({ position: { x: 500, y: 300 } })
    await page.getByLabel('Real distance (mm)').fill('200')
    await page.getByRole('button', { name: 'Apply scale' }).click()
    await expect(page.getByRole('button', { name: 'Trace to lead lines…' })).toBeVisible()
    const before = await read()
    expect(
      JSON.parse(
        await call('generate_from_image', { revision: before.revision, previewOnly: true }),
      ).pieces,
    ).toBe(2)
    expect(JSON.parse(await call('optimize_design', { revision: before.revision })).fixes).toBe(0)
    const args = {
      revision: before.revision,
      lines: [
        [20, 20, 80, 20],
        [80, 20, 80, 80],
        [80, 80, 20, 80],
        [20, 80, 20, 20],
      ],
    }
    const trial = JSON.parse(
      await call('preview_changes', { edit: { type: 'draw_lines', ...args } }),
    )
    expect(trial.pieces).toBe(1)
    expect((await read()).pieces).toBe(0)
    const declined = expect(call('draw_lines', args)).rejects.toThrow(/declined/)
    await page.getByRole('button', { name: 'Decline' }).click()
    await declined
    expect((await read()).outputSegments).toBe(before.outputSegments)
    const drawn = call('apply_design', args)
    const apply = page.getByRole('button', { name: 'Apply edit' })
    await apply.click()
    const applied = JSON.parse(await drawn)
    await expect(call('draw_lines', args)).rejects.toThrow(/Panel changed/)
    const after = await read()
    expect(applied.revision).toBe(after.revision)
    expect(after.outputSegments).toBe(before.outputSegments + 4)
    const piece = (await read('get_pieces')).find((p: { areaMm2: number }) => p.areaMm2 === 3600)
    expect(Object.keys((await read('get_network')).nodes)).toHaveLength(4)
    expect((await read('get_selection')).pieceIds).toEqual([])
    await call('highlight_pieces', { revision: after.revision, pieceIds: [piece.id] })
    await call('highlight_pieces', { revision: after.revision, pieceIds: [] })
    const glass = (await read('list_glass'))[0]
    const paint = call('assign_glass', {
      revision: after.revision,
      pieceIds: [piece.id],
      glassId: glass.id,
    })
    await apply.click()
    await paint
    const assigned = async () =>
      (await read('get_pieces')).find((p: { id: string }) => p.id === piece.id).glassId
    expect(await assigned()).toBe(glass.id)
    const unassignRevision = (await read()).revision
    const unassignArgs = { revision: unassignRevision, pieceIds: [piece.id] }
    const declinedUnassign = expect(call('unassign_glass', unassignArgs)).rejects.toThrow(
      /declined/,
    )
    await expect(page.getByText('Unassign glass from 1 piece(s)')).toBeVisible()
    await page.getByRole('button', { name: 'Decline' }).click()
    await declinedUnassign
    expect(await assigned()).toBe(glass.id)
    const cancelledUnassign = expect(call('unassign_glass', unassignArgs)).rejects.toThrow(
      /cancelled/,
    )
    await expect(page.getByRole('dialog', { name: 'Review MCP edit' })).toBeVisible()
    await page.keyboard.press('Escape')
    await cancelledUnassign
    expect(await assigned()).toBe(glass.id)
    await expect(
      call('unassign_glass', { ...unassignArgs, pieceIds: [piece.id, 'unknown'] }),
    ).rejects.toThrow(/Unknown piece/)
    expect(await assigned()).toBe(glass.id)
    const cleared = call('unassign_glass', unassignArgs)
    await expect(
      page.getByLabel('Proposed panel').locator('path[fill-rule="evenodd"]'),
    ).toHaveCount(1)
    await apply.click()
    await cleared
    expect(await assigned()).toBeNull()
    await expect(call('unassign_glass', unassignArgs)).rejects.toThrow(/Panel changed/)
    for (const action of ['undo', 'redo', 'undo']) {
      const change = call(action, { revision: (await read()).revision })
      await apply.click()
      await change
      expect(await assigned()).toBe(action === 'redo' ? null : glass.id)
    }
    for (const action of ['undo', 'redo', 'undo']) {
      const change = call(action, { revision: (await read()).revision })
      await apply.click()
      await change
      expect(await assigned()).toBe(action === 'redo' ? glass.id : null)
    }
    await expect(
      call('unassign_glass', { revision: (await read()).revision, pieceIds: [piece.id] }),
    ).rejects.toThrow(/already unassigned/)
    await expect(page.getByRole('dialog', { name: 'Review MCP edit' })).toBeHidden()
    const redoPaint = call('redo', { revision: (await read()).revision })
    await apply.click()
    await redoPaint
    expect(await assigned()).toBe(glass.id)
    const undoPaint = call('undo', { revision: (await read()).revision })
    await apply.click()
    await undoPaint
    await page.keyboard.press('ControlOrMeta+z')
    expect((await read()).outputSegments).toBe(before.outputSegments)

    const reviewed = async (name: string, fields: object = {}) => {
      const request = call(name, { revision: (await read()).revision, ...fields })
      await apply.click()
      await request
    }
    await reviewed('draw_lines', {
      lines: [
        [20, 20, 80, 20],
        [80, 20, 80, 80],
        [80, 80, 20, 80],
        [20, 80, 20, 20],
        [110, 20, 170, 20],
        [170, 20, 170, 80],
        [170, 80, 110, 80],
        [110, 80, 110, 20],
      ],
    })
    await reviewed('apply_symmetry', { mode: 'radial', center: [0, 0], count: 4 })
    type LivePiece = { id: string; centroidMm: { x: number; y: number }; glassId: string | null }
    const pieces = async (): Promise<LivePiece[]> => read('get_pieces')
    const symmetric = await pieces()
    expect(symmetric).toHaveLength(8)
    const source = symmetric.find(
      (p) => p.centroidMm.x > 0 && p.centroidMm.x < 100 && p.centroidMm.y > 0,
    )!
    const replica = symmetric.find(
      (p) => p.centroidMm.x < 0 && p.centroidMm.x > -100 && p.centroidMm.y > 0,
    )!
    const unrelated = symmetric.find((p) => p.centroidMm.x > 100 && p.centroidMm.y > 0)!
    expect(source).toBeDefined()
    expect(replica).toBeDefined()
    expect(unrelated).toBeDefined()
    const otherGlass = (await read('list_glass'))[1]
    await reviewed('assign_glass', { pieceIds: [source.id], glassId: glass.id })
    await reviewed('assign_glass', { pieceIds: [unrelated.id], glassId: otherGlass.id })
    await reviewed('unassign_glass', { pieceIds: [replica.id] })
    expect((await pieces()).filter((p) => p.glassId === glass.id)).toHaveLength(0)
    expect((await pieces()).filter((p) => p.glassId === otherGlass.id)).toHaveLength(4)
    await reviewed('undo')
    expect((await pieces()).filter((p) => p.glassId === glass.id)).toHaveLength(4)
    await reviewed('draw_lines', { lines: [[50, 20, 50, 80]] })
    const fragments = await pieces()
    expect(fragments.filter((p) => p.glassId === glass.id)).toHaveLength(8)
    const fragment = fragments.find(
      (p) => p.centroidMm.x > 20 && p.centroidMm.x < 80 && p.centroidMm.y > 0,
    )!
    const unchanged = await read()
    await expect(
      call('unassign_glass', {
        revision: unchanged.revision,
        pieceIds: [fragment.id, unrelated.id],
      }),
    ).rejects.toThrow(/inherited/)
    await expect(page.getByRole('dialog', { name: 'Review MCP edit' })).toBeHidden()
    expect((await read()).revision).toBe(unchanged.revision)
    expect(await pieces()).toEqual(fragments)
    for (let i = 0; i < 5; i++) await reviewed('undo')
    expect((await read()).pieces).toBe(0)
    const pattern = { kind: 'brick', rows: 3, columns: 4, strength: 0.6, optimize: true }
    const preview = JSON.parse(await call('generate_pattern', pattern))
    expect(preview.applied).toBe(false)
    expect(preview.alternatives.length).toBeGreaterThan(0)
    expect((await read()).pieces).toBe(0)
    const generate = call('generate_pattern', {
      ...pattern,
      revision: (await read()).revision,
      review: true,
    })
    await apply.click()
    expect(JSON.parse(await generate).applied).toBe(true)
    expect((await read()).pieces).toBe(12)
    await expect(call('generate_pattern', pattern)).rejects.toThrow(/blank/)
    await expect(call('prepare_workshop', { revision: (await read()).revision })).rejects.toThrow(
      /Number the pieces/,
    )
    const numbering = call('number_pieces', { revision: (await read()).revision })
    await apply.click()
    await numbering
    expect((await read('estimate_cost')).unassigned).toBe(12)
    expect((await read('calculate_bom')).pieceCount).toBe(12)
    expect((await read('get_cut_list'))[0].rows[0].label).toBeTruthy()
    await app.evaluate(({ dialog }) => {
      dialog.showSaveDialog = async () => ({ canceled: true, filePath: '' })
    })
    await expect(call('prepare_workshop', { revision: (await read()).revision })).rejects.toThrow(
      /cancelled/,
    )
    const zip = join(dir, 'workshop.zip')
    await app.evaluate(({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file })
    }, zip)
    await call('prepare_workshop', { revision: (await read()).revision })
    const bytes = readFileSync(zip)
    for (const entry of [
      'assembly.pdf',
      'cut.pdf',
      'cartoon.pdf',
      'cut-list.pdf',
      'cut-list.csv',
      'calibration.pdf',
    ])
      expect(bytes.includes(entry)).toBe(true)
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.webContents.send('mcp:open'),
    )
    await page.getByRole('switch', { name: 'Local MCP server' }).click()
    await expect(page.getByRole('switch', { name: 'Local MCP server' })).not.toBeChecked()
    await expect(call('get_document')).rejects.toThrow(/Vitrum/)
    await page.getByRole('switch', { name: 'Local MCP server' }).click()
    await expect(page.getByRole('switch', { name: 'Local MCP server' })).toBeChecked()
    await page.keyboard.press('Escape')
    expect((await read()).pieces).toBe(12)
  } finally {
    await close?.()
    // Chromium can still write profile files after Playwright disconnects.
    const child = app.process()
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
      await exited
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('MCP starts off and remembers both switch positions across restarts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vmcp-'))
  const executablePath = process.env.VITRUM_MCP_TEST_APP
  let config = ''
  try {
    for (const [index, enabled] of [false, true, false].entries()) {
      const app = await electron.launch({
        executablePath,
        args: [...(executablePath ? [] : ['.']), '--user-data-dir=' + dir],
        env: {
          ...baseEnv(),
          ...isolatedAppData(),
          VITRUM_MCP_DIR: '',
          VITRUM_IMPORT_IMAGE_PATH: join(process.cwd(), 'e2e/fixtures/cartoon-scan.png'),
        },
      })
      try {
        const page = await app.firstWindow()
        const sidebar = page.getByRole('button', { name: /AI connection/ })
        await expect(sidebar).toContainText(enabled ? 'On' : 'MCP')
        await sidebar.click()
        const toggle = page.getByRole('switch', { name: 'Local MCP server' })
        await expect(toggle).toBeEnabled()
        await expect(toggle).toBeChecked({ checked: enabled })
        const settings = await page.getByLabel('MCP configuration').inputValue()
        if (index === 0) config = settings
        expect(settings).toBe(config)
        if (index === 1) {
          await page.keyboard.press('Escape')
          await editorWindow(app)
          const client = await connectLive(config)
          try {
            expect(JSON.parse(await client.call('get_document')).pieces).toBe(0)
          } finally {
            await client.close()
          }
          await app.evaluate(({ BrowserWindow }) =>
            BrowserWindow.getAllWindows()[0]!.webContents.send('mcp:open'),
          )
        }
        if (index < 2) {
          await toggle.click()
          await expect(toggle).toBeChecked({ checked: !enabled })
          await expect(toggle).toBeEnabled()
          await expect(page.getByText(enabled ? 'Off' : 'On', { exact: true }).last()).toBeVisible()
        }
      } finally {
        await app.close()
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
})
