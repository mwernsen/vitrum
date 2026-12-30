<script lang="ts">
  import { chip } from './catalogs'
  import {
    cloneGlass,
    newGlassId,
    removeGlass,
    sequence,
    upsertGlass,
    type Command,
    type Glass,
    type GlassId,
  } from '@vitrum/model'

  import Button from '../components/Button.svelte'

  import type { AssignmentController } from './assignment.svelte'
  import type { PaletteState } from './PaletteState.svelte'
  import GlassPalette from './GlassPalette.svelte'
  import type { GlassLibraryController } from './library.svelte'
  import type { GlassScopeActions } from './types'

  import type { PaintController } from '../tools/paint.svelte'

  interface Props {
    /** The global glass library (F-022). */
    session?: PaletteState
    glassLibrary: GlassLibraryController
    /** The assignment resolver + selected-glass owner (F-023). */
    assignments: AssignmentController
    usageKnown?: boolean
    /** The paint / piece-select controller (F-023). */
    paint: PaintController
    /** The project's glass catalog (consume-by-value). */
    glasses: Readonly<Record<GlassId, Glass>>
    /** Document command sink. Absent ⇒ project edits are unavailable. */
    execute?: (command: Command) => void
  }

  let {
    usageKnown = true,
    session,
    glassLibrary,
    assignments,
    paint,
    glasses,
    execute,
  }: Props = $props()

  const projectGlasses = $derived<Glass[]>(Object.values(glasses))

  // Library edits go through the library controller; project edits go through undoable, serialized
  // document commands (self-contained file, FR-1).
  const libraryActions = $derived<GlassScopeActions>({
    upsert: (g) => void glassLibrary.upsert(g),
    remove: (id) => void glassLibrary.remove(id),
    duplicate: (id) => void glassLibrary.duplicate(id),
    newId: () => glassLibrary.newId(),
  })
  const projectActions = $derived<GlassScopeActions | undefined>(
    execute
      ? {
          upsert: (g) => execute(upsertGlass(g)),
          remove: (id) => execute(removeGlass(id)),
          duplicate: (id) => {
            const src = glasses[id]
            if (src)
              execute(
                upsertGlass({ ...cloneGlass(src), id: newGlassId(), name: `${src.name} copy` }),
              )
          },
          newId: () => newGlassId(),
        }
      : undefined,
  )

  /** True when two glasses are the same material (used to dedupe library → project imports). */
  function sameMaterial(a: Glass, b: Glass): boolean {
    return (
      a.name === b.name &&
      a.manufacturer === b.manufacturer &&
      a.sku === b.sku &&
      a.pattern === b.pattern &&
      a.accentColor === b.accentColor &&
      a.grainMm === b.grainMm &&
      a.finish === b.finish &&
      a.thicknessMm === b.thicknessMm &&
      a.swatch === b.swatch &&
      a.swatchWidthMm === b.swatchWidthMm &&
      a.swatchHeader === b.swatchHeader &&
      JSON.stringify(a.photoSurface) === JSON.stringify(b.photoSurface) &&
      a.color === b.color &&
      a.transparency === b.transparency &&
      a.texture === b.texture
    )
  }

  /** Copy a library glass into the project by value, deduping by material; returns its project id. */
  function ensureInProject(glass: Glass): GlassId {
    const existing = projectGlasses.find((g) => sameMaterial(g, glass))
    if (existing) return existing.id
    const copy: Glass = { ...cloneGlass(glass), id: newGlassId() }
    execute?.(upsertGlass(copy))
    return copy.id
  }

  // Selecting a swatch chooses the paint colour. A library swatch is imported into the project first
  // (consume-by-value), so assignments always reference a project glass.
  function onSelect(glass: Glass, scope: 'library' | 'project'): void {
    const id = scope === 'project' ? glass.id : ensureInProject(glass)
    assignments.setSelectedGlass(id)
    paint.setMode('paint')
  }

  function addToProject(g: Glass): void {
    execute?.(upsertGlass({ ...cloneGlass(g), id: newGlassId() }))
  }

  function removeUnused(ids: string[]) {
    if (!execute || !usageKnown) return
    const unused = ids.filter((id) => glasses[id] && !assignments.usedGlassIds.has(id))
    if (!unused.length) return
    execute(sequence(unused.map(removeGlass)))
    if (assignments.selectedGlassId && unused.includes(assignments.selectedGlassId)) {
      assignments.setSelectedGlass(null)
    }
  }

  const selectedGlass = $derived<Glass | undefined>(
    assignments.selectedGlassId ? glasses[assignments.selectedGlassId] : undefined,
  )
</script>

<!-- A plain container, not a landmark: the enclosing DockPanel is the `complementary "Panel dock"`
     region and its header carries the section name, so a nested aside labelled "Glass" only
     duplicated it. -->
<div class="dock">
  <div class="modes" role="group" aria-label="Glass tool">
    <button aria-pressed={paint.mode === 'select'} onclick={() => paint.setMode('select')}
      >Select piece</button
    >
    <button aria-pressed={paint.mode === 'paint'} onclick={() => paint.setMode('paint')}
      >Paint glass</button
    >
  </div>
  {#if selectedGlass}
    <div class="selected" aria-label="Selected glass">
      <span class="swatch" style={chip(selectedGlass)} aria-hidden="true"></span>
      <span class="label">
        <span class="tag">{paint.mode === 'paint' ? 'Painting with' : 'Selected glass'}</span>
        <span class="name">{selectedGlass.name}</span>
      </span>
    </div>
  {:else}
    <p class="hint">
      {paint.mode === 'paint'
        ? 'Choose a swatch to paint.'
        : 'Click a piece to inspect it or a swatch to paint.'}
    </p>
  {/if}

  {#if paint.mode === 'paint'}
    <Button
      size="sm"
      variant="secondary"
      disabled={!assignments.selectedGlassId}
      onclick={() => paint.paintAllUnassigned()}
    >
      Fill unassigned pieces
    </Button>
  {/if}

  <GlassPalette
    {session}
    library={glassLibrary.glasses}
    stock={glassLibrary.stock}
    {libraryActions}
    project={execute ? projectGlasses : undefined}
    {projectActions}
    usedGlassIds={usageKnown ? assignments.usedGlassIds : undefined}
    onRemoveUnused={removeUnused}
    onAddToProject={execute ? addToProject : undefined}
    onImport={() => void glassLibrary.importLibrary()}
    onExport={() => void glassLibrary.exportLibrary()}
    onSelect={(glass) => onSelect(glass, projectGlasses.includes(glass) ? 'project' : 'library')}
    selectedId={assignments.selectedGlassId}
  />
</div>

<style>
  /* Content-only: the enclosing DockPanel (Portal cockpit "2b") owns the column chrome
     (width, border, scroll). This just lays out the glass controls. */
  /* A column, so the palette below can take the leftover height and scroll to the panel's
     bottom edge; the controls above it keep their natural size. */
  .dock {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    flex: 1;
    min-height: 0;
  }

  .dock > :global(button) {
    justify-content: center;
  }
  .dock > :global(.palette) {
    border-top: 1px solid var(--border-subtle);
    padding-top: var(--space-2);
  }
  .selected {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2);
    background: var(--surface-sunken);
    border-radius: var(--radius-xs);
  }

  .swatch {
    width: 24px;
    height: 24px;
    flex: none;
    border-radius: var(--radius-xs);
    border: 1px solid var(--border-subtle);
  }

  .label {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .tag {
    font: var(--text-eyebrow);
    text-transform: uppercase;
    letter-spacing: var(--tracking-eyebrow);
    color: var(--text-muted);
  }

  .name {
    font: var(--text-small);
    color: var(--text-strong);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .hint {
    margin: 0;
    font: var(--text-small);
    color: var(--text-muted);
  }
  .modes {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 2px;
    background: var(--paper-100);
    padding: 3px;
    border-radius: var(--radius-full);
  }
  .modes button {
    padding: 6px;
    border: 0;
    border-radius: var(--radius-full);
    font: 600 12px/1.3 var(--font-sans);
    cursor: pointer;
    background: transparent;
    color: var(--ink-700);
  }
  .modes button[aria-pressed='true'] {
    background: var(--paper-0);
    box-shadow: var(--shadow-xs);
    color: var(--ink-950);
  }
  @media (max-height: 700px) {
    .dock {
      gap: var(--space-1);
    }
    .dock > :global(button) {
      justify-content: center;
    }
    .dock > :global(.palette) {
      border-top: 1px solid var(--border-subtle);
      padding-top: var(--space-2);
    }
    .selected {
      padding: var(--space-1);
    }
    .tag {
      font-size: 10px;
    }
  }
</style>
