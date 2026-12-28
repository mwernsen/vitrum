import { afterEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  autoUpdater: {
    on: vi.fn(),
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    quitAndInstall: vi.fn(),
  },
  showMessageBox: vi.fn(),
  openExternal: vi.fn(),
}))
vi.mock('electron-updater', () => ({ default: mocks }))
vi.mock('electron', () => ({ dialog: mocks, shell: mocks }))

afterEach(() => {
  vi.restoreAllMocks()
  vi.resetModules()
  vi.clearAllMocks()
})

async function setup(platform: NodeJS.Platform) {
  vi.spyOn(process, 'platform', 'get').mockReturnValue(platform)
  mocks.autoUpdater.checkForUpdates.mockResolvedValue({
    isUpdateAvailable: true,
    updateInfo: { version: '1.0.0' },
  })
  mocks.showMessageBox.mockResolvedValue({ response: 0 })
  return (await import('./updates')).checkUpdates
}

it('opens the public release on Mac', async () => {
  const check = await setup('darwin')
  await check(() => false)
  expect(mocks.openExternal).toHaveBeenCalledWith(
    'https://github.com/mwernsen/vitrum/releases/latest',
  )
  expect(mocks.autoUpdater.downloadUpdate).not.toHaveBeenCalled()
})

it('preserves edits made during download and resumes on manual check', async () => {
  const check = await setup('win32')
  let dirty = false
  mocks.autoUpdater.downloadUpdate.mockImplementationOnce(async () => {
    dirty = true
  })
  await check(() => dirty)
  expect(mocks.autoUpdater.quitAndInstall).not.toHaveBeenCalled()
  dirty = false
  await check(() => dirty, true)
  expect(mocks.autoUpdater.downloadUpdate).toHaveBeenCalledTimes(1)
  expect(mocks.autoUpdater.quitAndInstall).toHaveBeenCalledTimes(1)
})

it('respects Later', async () => {
  const check = await setup('win32')
  mocks.showMessageBox.mockResolvedValueOnce({ response: 1 })
  await check(() => false)
  await check(() => false)
  expect(mocks.showMessageBox).toHaveBeenCalledTimes(1)
  expect(mocks.autoUpdater.downloadUpdate).not.toHaveBeenCalled()
})
