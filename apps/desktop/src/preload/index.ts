import { contextBridge, ipcRenderer, webUtils } from 'electron'

/** Menu commands the main process forwards to the renderer. Mirror of ui's `MenuAction`. */
type MenuAction = 'new' | 'open' | 'save' | 'saveAs' | 'undo' | 'redo' | 'togglePalette'

interface OpenedFile {
  path: string
  contents: Uint8Array
}

interface OpenedImage {
  path: string
  mime: string
  bytes: Uint8Array
}

// The renderer runs with context isolation; everything it may touch from the host
// process is exposed explicitly here. The `storage`, `onMenuAction`, `reportDirty`,
// `confirmDiscard` and `confirmRecover` members together satisfy `@vitrum/ui`'s
// `AppHost`, so the renderer can pass `window.vitrum` straight in as its host (F-002).
const api = {
  mcpSetup: (enabled?: boolean) => ipcRenderer.invoke('mcp:setup', enabled),
  onMcpOpen: (open: () => void) => {
    const handler = () => open()
    ipcRenderer.on('mcp:open', handler)
    return () => {
      ipcRenderer.off('mcp:open', handler)
    }
  },
  saveWorkshop: (bytes: Uint8Array) => ipcRenderer.invoke('export:workshop', bytes),
  onMcp: (handle: (id: string, data: string | null) => void) => {
    const request = (_: Electron.IpcRendererEvent, id: string, data: string) => handle(id, data)
    const cancel = (_: Electron.IpcRendererEvent, id: string) => handle(id, null)
    ipcRenderer.on('mcp:request', request)
    ipcRenderer.on('mcp:cancel', cancel)
    return () => {
      ipcRenderer.off('mcp:request', request)
      ipcRenderer.off('mcp:cancel', cancel)
    }
  },
  replyMcp: (id: string, data: string) => ipcRenderer.send('mcp:reply', id, data),
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
  },
  storage: {
    openFile: (): Promise<OpenedFile | null> => ipcRenderer.invoke('storage:open'),
    readFile: (path: string): Promise<OpenedFile | null> =>
      ipcRenderer.invoke('storage:read', path),
    saveFile: (path: string, contents: Uint8Array): Promise<void> =>
      ipcRenderer.invoke('storage:save', path, contents),
    saveFileAs: (suggestedName: string, contents: Uint8Array): Promise<string | null> =>
      ipcRenderer.invoke('storage:saveAs', suggestedName, contents),
    writeAutosave: (contents: Uint8Array): Promise<void> =>
      ipcRenderer.invoke('autosave:write', contents),
    readAutosave: (): Promise<Uint8Array | null> => ipcRenderer.invoke('autosave:read'),
    archiveAutosave: (): Promise<string> => ipcRenderer.invoke('autosave:archive'),
    clearAutosave: (): Promise<void> => ipcRenderer.invoke('autosave:clear'),
  },
  glassLibrary: {
    load: (): Promise<string | null> => ipcRenderer.invoke('glassLib:load'),
    save: (contents: string): Promise<void> => ipcRenderer.invoke('glassLib:save', contents),
    exportLibrary: (suggestedName: string, contents: string): Promise<string | null> =>
      ipcRenderer.invoke('glassLib:export', suggestedName, contents),
    importLibrary: (): Promise<string | null> => ipcRenderer.invoke('glassLib:import'),
  },
  priceBook: {
    load: (): Promise<string | null> => ipcRenderer.invoke('priceBook:load'),
    save: (contents: string): Promise<void> => ipcRenderer.invoke('priceBook:save', contents),
  },
  export: {
    savePdf: (suggestedName: string, bytes: Uint8Array): Promise<string | null> =>
      ipcRenderer.invoke('export:savePdf', suggestedName, bytes),
    saveText: (suggestedName: string, text: string): Promise<string | null> =>
      ipcRenderer.invoke('export:saveText', suggestedName, text),
    savePng: (suggestedName: string, bytes: Uint8Array): Promise<string | null> =>
      ipcRenderer.invoke('export:savePng', suggestedName, bytes),
  },
  import: {
    openSvg: (): Promise<OpenedFile | null> => ipcRenderer.invoke('import:openSvg'),
    openImage: (): Promise<OpenedImage | null> => ipcRenderer.invoke('import:openImage'),
  },
  versionStore: {
    loadArchive: (key: string): Promise<Uint8Array | null> =>
      ipcRenderer.invoke('versions:loadArchive', key),
    saveArchive: (key: string, bytes: Uint8Array): Promise<void> =>
      ipcRenderer.invoke('versions:saveArchive', key, bytes),
    loadThumbnail: (key: string, id: string): Promise<Uint8Array | null> =>
      ipcRenderer.invoke('versions:loadThumbnail', key, id),
    saveThumbnail: (key: string, id: string, bytes: Uint8Array): Promise<void> =>
      ipcRenderer.invoke('versions:saveThumbnail', key, id, bytes),
  },
  // The panel library (F-058): recents + the cached-preview store, plus the launch-with-a-file and
  // drag-and-drop integrations. The desktop app is the one host that opens on the launch screen.
  library: {
    load: (): Promise<string | null> => ipcRenderer.invoke('library:load'),
    save: (contents: string): Promise<void> => ipcRenderer.invoke('library:save', contents),
    stat: (paths: readonly string[]): Promise<readonly (number | null)[]> =>
      ipcRenderer.invoke('library:stat', [...paths]),
    loadThumbnail: (key: string): Promise<Uint8Array | null> =>
      ipcRenderer.invoke('library:loadThumbnail', key),
    saveThumbnail: (key: string, bytes: Uint8Array): Promise<void> =>
      ipcRenderer.invoke('library:saveThumbnail', key, bytes),
  },
  launchScreen: true,
  initialFile: (): Promise<string | null> => ipcRenderer.invoke('app:initialFile'),
  onOpenFile: (handler: (path: string) => void): (() => void) => {
    const listener = (_event: unknown, path: string): void => handler(path)
    ipcRenderer.on('app:openFile', listener)
    return () => ipcRenderer.removeListener('app:openFile', listener)
  },
  // `File.path` was removed from Electron's renderer; `webUtils` is the sanctioned replacement.
  filePathFor: (file: File): string | null => {
    try {
      return webUtils.getPathForFile(file) || null
    } catch {
      return null
    }
  },
  onMenuAction: (handler: (action: MenuAction) => void): (() => void) => {
    const listener = (_event: unknown, action: MenuAction): void => handler(action)
    ipcRenderer.on('menu:action', listener)
    return () => ipcRenderer.removeListener('menu:action', listener)
  },
  reportDirty: (dirty: boolean): void => ipcRenderer.send('doc:dirty', dirty),
  confirmDiscard: (): Promise<boolean> => ipcRenderer.invoke('confirm:discard'),
  confirmRecover: (): Promise<boolean> => ipcRenderer.invoke('confirm:recover'),
} as const

contextBridge.exposeInMainWorld('vitrum', api)

export type VitrumApi = typeof api
