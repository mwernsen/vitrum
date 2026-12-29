import {
  createPanelProject,
  emptyLibrary,
  emptyPanelLibrary,
  panelEntryFor,
  recordPanelOpened,
  serializeLibrary,
  serializePanelLibrary,
  upsertGlassInLibrary,
  type Glass,
  type GlassLibrary,
  type GlassLibraryPort,
  type LibraryPort,
  type PanelFacts,
  type Project,
} from '@vitrum/model'
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { describe, expect, it, vi } from 'vitest'

import { GlassLibraryController } from '../glass/library.svelte'

import { LibraryController } from './controller.svelte'
import LibraryScreen from './LibraryScreen.svelte'

const project = (name: string, technique: 'lead' | 'foil' = 'lead'): Project =>
  createPanelProject({ name, units: 'mm', widthMm: 300, heightMm: 400, technique })

const facts = (over: Partial<PanelFacts> = {}): PanelFacts => ({
  panes: 36,
  paintedPanes: 36,
  leadLengthMm: 8200,
  checksOutstanding: 0,
  checksRun: true,
  ...over,
})

/**
 * A controller over an in-memory port. `present` lists the paths that exist on disk — anything in the
 * library but not here reads as missing (FR-2). Thumbnails render as null, so the grid shows its
 * neutral placeholder, which is also what jsdom would produce anyway (FR-6).
 */
function controllerWith(
  entries: { path: string; project: Project; at: number; facts?: PanelFacts }[],
  present: string[] = entries.map((e) => e.path),
  modified: Record<string, number> = {},
) {
  let library = emptyPanelLibrary()
  for (const e of entries) {
    library = recordPanelOpened(library, panelEntryFor(e.path, e.project, e.at, e.facts))
  }
  let stored = serializePanelLibrary(library)
  const openFile = vi.fn(async () => null)
  const port: LibraryPort = {
    load: async () => stored,
    save: async (contents) => {
      stored = contents
    },
    stat: async (paths) => paths.map((p) => (present.includes(p) ? (modified[p] ?? 1000) : null)),
    loadThumbnail: async () => null,
    saveThumbnail: async () => {},
  }
  return {
    controller: new LibraryController({
      port,
      storage: { openFile, readFile: async () => null },
      renderThumbnail: async () => null,
    }),
    openFile,
  }
}

const noop = () => {}

/** A glass with just enough shape for the rail count and the F-063 view. */
const glass = (id: string, over: Partial<Glass> = {}): Glass => ({
  id,
  name: id,
  color: '#3a7bd5',
  transparency: 'transparent',
  texture: 'smooth',
  thicknessMm: 3,
  ...over,
})

/**
 * A {@link GlassLibraryController} over an in-memory port seeded with `glasses` — used both for the
 * rail count and the F-063 glass view. `init()` must be awaited before rendering so the seeded library
 * has loaded.
 */
function glassControllerWith(glasses: Glass[]): GlassLibraryController {
  let library: GlassLibrary = emptyLibrary()
  for (const g of glasses) library = upsertGlassInLibrary(library, g)
  let stored = serializeLibrary(library)
  const port: GlassLibraryPort = {
    load: async () => stored,
    save: async (raw) => {
      stored = raw
    },
    importLibrary: async () => null,
    exportLibrary: async () => null,
  }
  return new GlassLibraryController(port)
}

async function loadedGlass(glasses: Glass[]): Promise<GlassLibraryController> {
  const c = glassControllerWith(glasses)
  await c.init()
  return c
}

/** The launch screen's required props, with an empty glass library by default. */
function baseProps() {
  return {
    onNew: noop,
    onOpenFile: noop,
    onOpenEntry: noop,
    glassLibrary: glassControllerWith([]),
  }
}

describe('LibraryScreen — #2a chrome (FR-8)', () => {
  it('renders the header and the nav rail with both destinations live', async () => {
    const { controller } = controllerWith([])
    await controller.init()
    // 42 glasses so the rail count is the real library size, not the design's sample number.
    const glassLibrary = await loadedGlass(Array.from({ length: 42 }, (_, i) => glass(`g${i}`)))
    render(LibraryScreen, { controller, ...baseProps(), glassLibrary })

    expect(screen.getByLabelText('Search panels')).toBeInTheDocument()

    const rail = screen.getByRole('navigation', { name: 'Library sections' })
    expect(rail).toHaveTextContent('Panels')
    // "Glass library" (F-063) is the second destination, now live — the design's Cut lists /
    // Versions / Settings rows were removed 2026-08-14: nothing on the roadmap owns them.
    expect(rail).toHaveTextContent('Glass library')
    expect(rail).not.toHaveTextContent('Cut lists')
    expect(rail).not.toHaveTextContent('Versions')
    expect(rail).not.toHaveTextContent('Settings')
    // Nothing is disabled: both rows are real destinations (FR-1).
    expect(rail.querySelectorAll('button:disabled')).toHaveLength(0)
    // Panels is the active view on entry.
    expect(rail.querySelector('[aria-current="page"]')).toHaveTextContent('Panels')
    // Real count, not the design's sample number.
    expect(rail).toHaveTextContent('42')
  })
})

describe('LibraryScreen — rail navigation (FR-1)', () => {
  it('swaps to the glass view and back, moving aria-current, with the panels state surviving', async () => {
    const { controller } = controllerWith([
      { path: '/a.vitrum', project: project('Kitchen transom'), at: 100, facts: facts() },
    ])
    await controller.init()
    const glassLibrary = await loadedGlass([glass('g1', { name: 'Studio blue' })])
    render(LibraryScreen, { controller, ...baseProps(), glassLibrary })

    const rail = screen.getByRole('navigation', { name: 'Library sections' })
    // Panels is active first; the panels grid is showing.
    expect(rail.querySelector('[aria-current="page"]')).toHaveTextContent('Panels')
    expect(screen.getByRole('region', { name: 'Continue' })).toBeInTheDocument()

    // Click "Glass library": the content swaps and aria-current moves.
    await fireEvent.click(screen.getByRole('button', { name: /Glass library/ }))
    expect(rail.querySelector('[aria-current="page"]')).toHaveTextContent('Glass library')
    expect(screen.getByRole('region', { name: 'Glass library' })).toBeInTheDocument()
    expect(screen.getByText('Studio blue')).toBeInTheDocument()
    // The panels view is gone while glass is showing.
    expect(screen.queryByRole('region', { name: 'Continue' })).not.toBeInTheDocument()
    // The search field now targets glass (FR-6).
    expect(screen.getByLabelText('Search glass')).toBeInTheDocument()

    // Click "Panels": the panels view returns with its hero intact (a round trip loses nothing).
    await fireEvent.click(screen.getByRole('button', { name: /Panels/ }))
    expect(rail.querySelector('[aria-current="page"]')).toHaveTextContent('Panels')
    expect(screen.getByRole('region', { name: 'Continue' })).toBeInTheDocument()
    expect(screen.getByLabelText('Search panels')).toBeInTheDocument()
  })

  it('keeps a per-view search query when switching between views (FR-6)', async () => {
    const { controller } = controllerWith([])
    await controller.init()
    const glassLibrary = await loadedGlass([
      glass('g1', { name: 'Ruby cathedral' }),
      glass('g2', { name: 'Emerald cathedral' }),
    ])
    render(LibraryScreen, { controller, ...baseProps(), glassLibrary })

    // Type a panels query, then move to glass and type a glass query.
    await fireEvent.input(screen.getByLabelText('Search panels'), { target: { value: 'transom' } })
    await fireEvent.click(screen.getByRole('button', { name: /Glass library/ }))
    await fireEvent.input(screen.getByLabelText('Search glass'), { target: { value: 'emerald' } })
    expect(screen.getByText('Emerald cathedral')).toBeInTheDocument()
    expect(screen.queryByText('Ruby cathedral')).not.toBeInTheDocument()

    // Back to panels: its own query is still there, untouched by the glass query.
    await fireEvent.click(screen.getByRole('button', { name: /Panels/ }))
    expect(screen.getByLabelText('Search panels')).toHaveValue('transom')
    // …and forward to glass again: its query survived too.
    await fireEvent.click(screen.getByRole('button', { name: /Glass library/ }))
    expect(screen.getByLabelText('Search glass')).toHaveValue('emerald')
  })
})

describe('LibraryScreen — the grid (FR-2)', () => {
  it('prompts when the library is empty', async () => {
    const { controller } = controllerWith([])
    await controller.init()
    render(LibraryScreen, { controller, ...baseProps() })
    expect(screen.getByTestId('library-empty')).toHaveTextContent('No panels yet')
    // …and still offers the way in.
    expect(screen.getByRole('button', { name: /Start a panel/ })).toBeInTheDocument()
  })

  it('lists panels other than the hero, newest first, and opens one on click', async () => {
    const onOpenEntry = vi.fn()
    const { controller } = controllerWith([
      { path: '/a.vitrum', project: project('Kitchen transom'), at: 100, facts: facts() },
      { path: '/b.vitrum', project: project('Art deco door pair'), at: 200, facts: facts() },
      { path: '/c.vitrum', project: project('Chapel lancet'), at: 300, facts: facts() },
    ])
    await controller.init()
    render(LibraryScreen, { controller, ...baseProps(), onOpenEntry })

    // The newest appears once, as the first card with a clickable preview.
    expect(screen.getByRole('button', { name: 'Open Kitchen transom' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open Art deco door pair' })).toBeInTheDocument()
    const preview = screen.getByRole('button', { name: 'Open Chapel lancet' })
    expect(screen.getByRole('region', { name: 'Continue' })).toContainElement(preview)
    expect(screen.getAllByText('Chapel lancet')).toHaveLength(1)

    await fireEvent.click(screen.getByRole('button', { name: 'Open Kitchen transom' }))
    expect(onOpenEntry).toHaveBeenCalledWith('/a.vitrum')
  })

  it('shows real indexed figures on a card, and the technique (FR-10)', async () => {
    const { controller } = controllerWith([
      { path: '/hero.vitrum', project: project('Hero'), at: 900, facts: facts() },
      {
        path: '/a.vitrum',
        project: project('Foil panel', 'foil'),
        at: 100,
        facts: facts({ panes: 84, leadLengthMm: 16_900 }),
      },
    ])
    await controller.init()
    render(LibraryScreen, { controller, ...baseProps() })
    expect(screen.getByText('84 panes · 16.9 m seam')).toBeInTheDocument()
    expect(screen.getByText(/Copper foil/)).toBeInTheDocument()
  })

  it('renders a card with no indexed figures rather than erroring (FR-10 back-compat)', async () => {
    const { controller } = controllerWith([
      { path: '/hero.vitrum', project: project('Hero'), at: 900, facts: facts() },
      { path: '/old.vitrum', project: project('Never saved'), at: 100 },
    ])
    await controller.init()
    render(LibraryScreen, { controller, ...baseProps() })
    expect(screen.getByRole('button', { name: 'Open Never saved' })).toBeInTheDocument()
    // The figures line is omitted rather than zeroed; the card still carries its real facts.
    expect(screen.queryByText(/0 panes/)).not.toBeInTheDocument()
    const card = screen.getByRole('button', { name: 'Open Never saved' }).closest('.card')!
    expect(card).toHaveTextContent('Lead came · 300.0 × 400.0 mm')
  })

  it('removes same-named panels individually from the grid and Continue', async () => {
    const { controller } = controllerWith(
      [
        { path: '/current/1B.vitrum', project: project('1B'), at: 900 },
        { path: '/archive/1B.vitrum', project: project('1B'), at: 100 },
      ],
      ['/current/1B.vitrum', '/archive/1B.vitrum'],
    )
    await controller.init()
    render(LibraryScreen, { controller, ...baseProps() })

    expect(screen.getAllByTitle('/current/1B.vitrum')).toHaveLength(2)
    expect(screen.getAllByTitle('/archive/1B.vitrum')).toHaveLength(2)
    const modified = new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(1000)
    expect(screen.getAllByText(`Modified ${modified}`)).toHaveLength(2)

    await fireEvent.click(
      screen.getByRole('button', { name: 'Remove from library', description: /archive/ }),
    )
    await waitFor(() => expect(controller.rows).toHaveLength(1))
    expect(controller.hero?.entry.path).toBe('/current/1B.vitrum')
    await fireEvent.click(screen.getByRole('button', { name: 'Remove from library' }))
    await waitFor(() => expect(controller.rows).toHaveLength(0))
    await controller.init()
    expect(controller.rows).toHaveLength(0)
  })

  it('marks a vanished file missing, with locate and remove actions (FR-2)', async () => {
    const { controller, openFile } = controllerWith(
      [
        { path: '/hero.vitrum', project: project('Hero'), at: 900, facts: facts() },
        { path: '/gone.vitrum', project: project('Moved away'), at: 100 },
      ],
      ['/hero.vitrum'],
    )
    await controller.init()
    render(LibraryScreen, { controller, ...baseProps() })

    expect(screen.getByText('File not found')).toBeInTheDocument()
    // A missing file is not clickable — its thumbnail is not an open button.
    expect(screen.queryByRole('button', { name: 'Open Moved away' })).not.toBeInTheDocument()

    await fireEvent.click(screen.getByRole('button', { name: 'Locate…' }))
    expect(openFile).toHaveBeenCalled()

    await fireEvent.click(
      screen.getByRole('button', { name: 'Remove from library', description: /gone.vitrum/ }),
    )
    await waitFor(() => expect(screen.queryByText('Moved away')).not.toBeInTheDocument())
  })
})

describe('LibraryScreen — the Continue hero (FR-9)', () => {
  it('orders Continue and the grid by disk modification time even after reopening an older file', async () => {
    const modified = { '/a': 3000, '/b': 2000, '/c': 1000 }
    const { controller } = controllerWith(
      [
        { path: '/a', project: project('A'), at: 100 },
        { path: '/b', project: project('B'), at: 200 },
        { path: '/c', project: project('C'), at: 300 },
      ],
      undefined,
      modified,
    )
    await controller.init()
    expect(controller.hero?.entry.path).toBe('/a')
    expect(controller.gridRows.map((row) => row.entry.path)).toEqual(['/b', '/c'])
    modified['/c'] = 4000
    await controller.refresh()
    expect(controller.hero?.entry.path).toBe('/c')
    expect(controller.gridRows.map((row) => row.entry.path)).toEqual(['/a', '/b'])
  })

  it('leads with the most recently edited panel, its figures and its readiness pills', async () => {
    const { controller } = controllerWith([
      { path: '/old.vitrum', project: project('Older panel'), at: 100, facts: facts() },
      {
        path: '/live.vitrum',
        project: project('Rose window, south nave'),
        at: 500,
        facts: facts({ panes: 128, paintedPanes: 110, leadLengthMm: 24_600, checksOutstanding: 2 }),
      },
    ])
    await controller.init()
    render(LibraryScreen, { controller, ...baseProps() })

    const hero = screen.getByRole('region', { name: 'Continue' })
    expect(hero).toHaveTextContent('Rose window, south nave')
    expect(hero).toHaveTextContent('128 panes · 24.6 m came')
    expect(hero).toHaveTextContent('Geometry complete')
    expect(hero).toHaveTextContent('Glass 86%')
    expect(hero).toHaveTextContent('2 checks to review')
  })

  it('resumes and opens history through their own actions', async () => {
    const onOpenEntry = vi.fn()
    const onOpenHistory = vi.fn()
    const { controller } = controllerWith([
      { path: '/live.vitrum', project: project('Rose'), at: 500, facts: facts() },
    ])
    await controller.init()
    render(LibraryScreen, { controller, ...baseProps(), onOpenEntry, onOpenHistory })

    await fireEvent.click(screen.getByRole('button', { name: 'Resume editing' }))
    expect(onOpenEntry).toHaveBeenCalledWith('/live.vitrum')
    await fireEvent.click(screen.getByRole('button', { name: 'Version history' }))
    expect(onOpenHistory).toHaveBeenCalledWith('/live.vitrum')
  })

  it('has no hero at all when there is no panel to resume — the empty state stands in', async () => {
    const { controller } = controllerWith([])
    await controller.init()
    render(LibraryScreen, { controller, ...baseProps() })
    expect(screen.queryByRole('region', { name: 'Continue' })).not.toBeInTheDocument()
    expect(screen.getByTestId('library-empty')).toBeInTheDocument()
  })

  it('skips a missing file when choosing what to resume', async () => {
    const { controller } = controllerWith(
      [
        { path: '/here.vitrum', project: project('Still here'), at: 100, facts: facts() },
        { path: '/gone.vitrum', project: project('Vanished'), at: 900, facts: facts() },
      ],
      ['/here.vitrum'],
    )
    await controller.init()
    render(LibraryScreen, { controller, ...baseProps() })
    expect(screen.getByRole('region', { name: 'Continue' })).toHaveTextContent('Still here')
  })
})

describe('LibraryScreen — search (FR-11)', () => {
  const three = () =>
    controllerWith([
      { path: '/hero.vitrum', project: project('Rose window'), at: 900, facts: facts() },
      { path: '/a.vitrum', project: project('Kitchen transom'), at: 200, facts: facts() },
      { path: '/b.vitrum', project: project('Art deco door pair'), at: 100, facts: facts() },
    ])

  it('filters the grid by name, case-insensitively', async () => {
    const { controller } = three()
    await controller.init()
    render(LibraryScreen, { controller, ...baseProps() })

    await fireEvent.input(screen.getByLabelText('Search panels'), { target: { value: 'KITCHEN' } })
    expect(screen.getByRole('button', { name: 'Open Kitchen transom' })).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Open Art deco door pair' }),
    ).not.toBeInTheDocument()
  })

  it('leaves the Continue hero in place while searching', async () => {
    const { controller } = three()
    await controller.init()
    render(LibraryScreen, { controller, ...baseProps() })
    await fireEvent.input(screen.getByLabelText('Search panels'), { target: { value: 'kitchen' } })
    expect(screen.getByRole('region', { name: 'Continue' })).toHaveTextContent('Rose window')
  })

  it('distinguishes "no matches" from an empty library', async () => {
    const { controller } = three()
    await controller.init()
    render(LibraryScreen, { controller, ...baseProps() })
    await fireEvent.input(screen.getByLabelText('Search panels'), { target: { value: 'zzz' } })
    expect(screen.getByTestId('library-no-matches')).toHaveTextContent('No panels match')
    expect(screen.queryByTestId('library-empty')).not.toBeInTheDocument()
  })
})
