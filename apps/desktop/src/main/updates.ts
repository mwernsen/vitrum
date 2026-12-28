import { dialog, shell } from 'electron'
import updater from 'electron-updater'

const { autoUpdater } = updater
autoUpdater.autoDownload = false
autoUpdater.autoInstallOnAppQuit = false
autoUpdater.allowPrerelease = false
autoUpdater.on('error', (error) => console.warn('Update failed', error))

let busy = false
let ready: string | undefined
let dismissed: string | undefined

async function confirm(message: string, action: string) {
  const result = await dialog.showMessageBox({
    message,
    buttons: [action, 'Later'],
    cancelId: 1,
    defaultId: 1,
  })
  return result.response === 0
}

export async function checkUpdates(isDirty: () => boolean, manual = false) {
  if (busy) {
    if (manual)
      await dialog.showMessageBox({ message: 'An update check or download is already running.' })
    return
  }
  busy = true
  let interactive = manual
  try {
    if (!ready) {
      const result = await autoUpdater.checkForUpdates()
      if (!result) throw new Error('Updater unavailable')
      if (!result.isUpdateAvailable) {
        if (manual) await dialog.showMessageBox({ message: 'Vitrum is up to date.' })
        return
      }
      const version = result.updateInfo.version
      if (!manual && (dismissed === version || isDirty())) return
      interactive = true
      dismissed = version
      // Ad-hoc macOS signatures cannot authenticate a replacement bundle.
      const external =
        process.platform === 'darwin' || (process.platform === 'linux' && !process.env.APPIMAGE)
      if (
        !(await confirm(`Vitrum ${version} is available.`, external ? 'View release' : 'Download'))
      )
        return
      if (external) {
        await shell.openExternal('https://github.com/mwernsen/vitrum/releases/latest')
        return
      }
      await autoUpdater.downloadUpdate()
      ready = version
    } else if (!manual) return

    if (
      !isDirty() &&
      !(await confirm(
        `Vitrum ${ready} is ready. Choose Help → Check for Updates to install later.`,
        'Restart and install',
      ))
    )
      return
    if (isDirty()) {
      await dialog.showMessageBox({
        message: 'Save your work, then choose Help → Check for Updates to install.',
      })
      return
    }
    autoUpdater.quitAndInstall()
  } catch (error) {
    console.warn('Could not update Vitrum', error)
    if (interactive)
      await dialog.showMessageBox({ message: 'Could not update Vitrum. Please try again later.' })
  } finally {
    busy = false
  }
}
