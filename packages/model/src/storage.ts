/**
 * The storage port (F-002). File dialogs and disk access are host concerns: on the
 * desktop they run in the Electron main process; in a plain browser (`pnpm dev:ui`) they
 * are stubbed. Keeping them behind this interface is what lets `packages/model` and
 * `packages/ui` stay free of Electron and still be exercised in a browser.
 */

/**
 * A file the user opened: its path (for silent save-in-place) and raw bytes. The `.vitrum`
 * container is a zip (F-051), so file payloads are binary `Uint8Array`, not text.
 */
export interface OpenedFile {
  readonly path: string
  readonly contents: Uint8Array
}

export interface StoragePort {
  /** Show the open dialog and read the chosen file. Resolves to null if cancelled. */
  openFile(): Promise<OpenedFile | null>

  /**
   * Read an already-known path with no dialog — how the panel library opens an entry, how a file the
   * app was launched with is loaded, and how a dropped file is read (F-058 FR-1/FR-2/FR-4). Resolves
   * to null when the file is missing or unreadable, so a stale library entry degrades to its missing
   * state instead of throwing. Optional so an older host without it still saves and opens by dialog.
   */
  readFile?(path: string): Promise<OpenedFile | null>

  /** Write to an already-known path — the silent Cmd-S save-in-place path. */
  saveFile(path: string, contents: Uint8Array): Promise<void>

  /**
   * Show the save dialog (for a new document or Save-As) and write. Resolves to the
   * chosen path, or null if cancelled. `suggestedName` seeds the dialog's filename.
   */
  saveFileAs(suggestedName: string, contents: Uint8Array): Promise<string | null>

  /** Write the crash-recovery snapshot to the app-data directory. */
  writeAutosave(contents: Uint8Array): Promise<void>

  /** Read the crash-recovery snapshot, or null if none exists. */
  readAutosave(): Promise<Uint8Array | null>

  /** Preserve an unreadable snapshot separately before resuming normal work. */
  archiveAutosave?(): Promise<string>
  /** Remove the crash-recovery snapshot after save or explicit discard. */
  clearAutosave(): Promise<void>
}
