<script lang="ts">
  import { WorkshopStock } from './stock.svelte'
  import StockFilter from './StockFilter.svelte'
  import StockToggle from './StockToggle.svelte'
  import { collectionOptions, collectionGlasses, chip, isSupplier, stockId } from './catalogs'
  import { PaletteState } from './PaletteState.svelte'

  import {
    filterGlasses,
    type Glass,
    type HueBucket,
    type TextureTag,
    type TransparencyClass,
  } from '@vitrum/model'

  import Trash2 from 'lucide-svelte/icons/trash-2'

  import Button from '../components/Button.svelte'
  import Card from '../components/Card.svelte'
  import IconButton from '../components/IconButton.svelte'
  import Input from '../components/Input.svelte'
  import Select from '../components/Select.svelte'
  import Tabs from '../components/Tabs.svelte'

  import { HUE_OPTIONS, TEXTURE_OPTIONS, TRANSPARENCY_OPTIONS, toGlassFilter } from './facets'
  import GlassEditorDialog from './GlassEditorDialog.svelte'
  import type { GlassScopeActions } from './types'

  interface Props {
    /** The global glass library (F-022). */
    stock?: WorkshopStock
    session?: PaletteState
    library: Glass[]
    libraryActions: GlassScopeActions
    onImport?: () => void
    onExport?: () => void
    /** The current project's glass catalog. Absent ⇒ only the library scope is shown. */
    project?: Glass[]
    projectActions?: GlassScopeActions
    /**
     * Glass ids some live piece currently shows (F-023 effective colour). Project rows outside this
     * set get a remove button; absent ⇒ removal is not offered at all.
     */
    usedGlassIds?: ReadonlySet<string>
    onRemoveUnused?: (ids: string[]) => void
    /** Copy a library glass into the project by value (consume-by-value, FR-1). */
    onAddToProject?: (glass: Glass) => void
    /**
     * Select a glass to paint with (F-023). When provided, clicking a swatch selects it (rather than
     * opening the editor, which moves to a dedicated edit button); {@link selectedId} marks the choice.
     */
    onSelect?: (glass: Glass) => void
    selectedId?: string | null
  }

  let {
    stock = new WorkshopStock(),
    session = new PaletteState(),
    library,
    libraryActions,
    onImport,
    onExport,
    project,
    projectActions,
    usedGlassIds,
    onRemoveUnused,
    onAddToProject,
    onSelect,
    selectedId = null,
  }: Props = $props()

  const hasProject = $derived(project !== undefined && projectActions !== undefined)

  const scope = $derived(session.scope)
  const collection = $derived(session.collection)
  const query = $derived(session.query)
  const hue = $derived(session.hue)
  const transparency = $derived(session.transparency)
  const texture = $derived(session.texture)
  const filter = $derived(toGlassFilter({ query, hue, transparency, texture }))

  let supplier = $state(false)
  const activeGlasses = $derived(
    scope === 'project' && project
      ? project
      : collectionGlasses(collection, library, stock.ids, session.stockOnly),
  )
  const activeActions = $derived(
    scope === 'project' && projectActions ? projectActions : libraryActions,
  )
  const shown = $derived(filterGlasses(activeGlasses, filter))

  /**
   * Whether this row offers "remove from project". Project scope only — the library is the user's
   * own collection and is not scoped to one design — and only when no live piece shows the glass.
   * Absent `usedGlassIds` means the caller cannot tell, so nothing is offered.
   */
  function removable(glass: Glass): boolean {
    return scope === 'project' && usedGlassIds !== undefined && !usedGlassIds.has(glass.id)
  }

  // Cleanup applies to the whole project, even when search hides some materials.
  const unusedIds = $derived((project ?? []).filter(removable).map((g) => g.id))

  function cap(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1)
  }

  // Editor state.
  let editorOpen = $state(false)
  let editing = $state<Glass | null>(null)

  function openNew(): void {
    supplier = false
    editing = null
    editorOpen = true
  }

  function openEdit(glass: Glass): void {
    supplier = scope === 'library' && isSupplier(glass)
    editing = supplier ? { ...glass, id: libraryActions.newId() } : glass
    editorOpen = true
  }

  function closeEditor(): void {
    editorOpen = false
  }

  function onSave(glass: Glass): void {
    activeActions.upsert(glass)
    if (scope === 'library' && (supplier || !editing)) session.chooseCollection('', false)
    editorOpen = false
  }

  function onDelete(id: string): void {
    activeActions.remove(id)
    editorOpen = false
  }

  function onDuplicate(id: string): void {
    activeActions.duplicate(id)
    editorOpen = false
  }
</script>

<section class="palette" aria-label="Glass palette">
  <!-- No visible heading: the enclosing DockPanel header already names the section, and repeating
       "Glass" ~100px below it read as a duplicated label. The region keeps its accessible name, and
       the scope tabs give the new-glass action a row to sit on. -->
  <div class="head">
    {#if hasProject}
      <Tabs
        size="sm"
        items={[
          { value: 'library', label: 'Library' },
          { value: 'project', label: 'Project' },
        ]}
        value={scope}
        onchange={(v) => (session.scope = v as 'library' | 'project')}
      />
    {/if}
    <Button size="sm" variant="secondary" onclick={openNew}>New glass</Button>
  </div>

  {#if scope === 'library'}
    <div class="collection">
      <Select
        size="sm"
        label="Collection"
        options={collectionOptions}
        value={collection}
        onchange={(v) => session.chooseCollection(v)}
      />
    </div>
    <StockFilter
      active={session.stockOnly}
      onchange={(v) => session.chooseCollection(collection, v)}
    />
  {/if}

  <Input
    size="sm"
    placeholder="Search glass…"
    value={query}
    onchange={(v) => (session.query = v)}
  />

  <div class="filters">
    <Select
      size="sm"
      ariaLabel="Hue"
      options={HUE_OPTIONS}
      value={hue}
      onchange={(v) => (session.hue = v as HueBucket | '')}
    />
    <Select
      size="sm"
      ariaLabel="Texture"
      options={TEXTURE_OPTIONS}
      value={texture}
      onchange={(v) => (session.texture = v as TextureTag | '')}
    />
    <div class="transparency">
      <Select
        size="sm"
        ariaLabel="Transparency"
        options={TRANSPARENCY_OPTIONS}
        value={transparency}
        onchange={(v) => (session.transparency = v as TransparencyClass | '')}
      />
    </div>
  </div>

  <div class="results">
    <span class="count" data-testid="glass-count">{shown.length} of {activeGlasses.length}</span>
    {#if shown.some(isSupplier)}
      <small title="Oceanside Compatible® product images. Scale and colour estimated."
        >Oceanside Compatible®</small
      >
    {/if}
  </div>

  {#if stock.unsaved}<p role="alert">
      Stock changes could not be saved. They will last only for this session.
    </p>{/if}
  {#if shown.length === 0}
    <p class="empty">
      {scope === 'library' && session.stockOnly && !activeGlasses.length
        ? 'No stock in this collection. Turn off “In stock only” to add glass.'
        : 'No glass matches these filters.'}
    </p>
  {:else}
    {#key JSON.stringify([scope, collection, query, hue, texture, transparency])}
      <ul class="grid">
        {#each shown as glass (stockId(glass))}
          <li>
            <Card interactive padding="var(--space-2)">
              <button
                class="glass"
                class:selected={onSelect && glass.id === selectedId}
                type="button"
                aria-label={isSupplier(glass) ? glass.name + ' ' + glass.sku : glass.name}
                aria-pressed={onSelect ? glass.id === selectedId : undefined}
                onclick={() => (onSelect ? onSelect(glass) : openEdit(glass))}
              >
                <span class="swatch" style={chip(glass)} aria-hidden="true"></span>
                <span class="meta">
                  <span class="name">{glass.name}</span>
                  {#if glass.sku}<span class="sub">{glass.sku}</span>{/if}
                  <span class="sub"
                    >{cap(glass.transparency)} · {glass.photoSurface
                      ? 'Photo relief'
                      : cap(glass.texture)}</span
                  >
                </span>
              </button>
              {#if onSelect}
                <IconButton
                  size="sm"
                  variant="ghost"
                  label={`Edit ${glass.name}`}
                  onclick={() => openEdit(glass)}
                >
                  ✎
                </IconButton>
              {/if}
              {#if scope === 'library' && onAddToProject}
                <IconButton
                  size="sm"
                  variant="ghost"
                  label={`Add ${glass.name} to project`}
                  onclick={() => onAddToProject(glass)}
                >
                  +
                </IconButton>
              {/if}
              {#if scope === 'library'}
                <div class="stock-row">
                  <StockToggle {stock} id={stockId(glass)} name={glass.name} />
                  {#if collection === 'all'}<small
                      >{isSupplier(glass) ? 'Oceanside' : 'My library'}</small
                    >{/if}
                </div>
              {/if}
              {#if removable(glass)}
                <!-- Only for project glass no piece shows any more: experimenting leaves entries
                   behind and nothing pruned them (run 2026-08-16-b). Glass in use has no remove
                   button at all, rather than a disabled one — `removeGlass` would leave the
                   assignment dangling, so it is not a thing to offer and then refuse. -->
                <IconButton
                  size="sm"
                  variant="ghost"
                  label={`Remove ${glass.name} from project`}
                  onclick={() => activeActions.remove(glass.id)}
                >
                  <Trash2 size={13} strokeWidth={1.7} />
                </IconButton>
              {/if}
            </Card>
          </li>
        {/each}
      </ul>
    {/key}
  {/if}

  {#if scope === 'project' && onRemoveUnused}
    <div class="io cleanup">
      <Button
        size="sm"
        variant="secondary"
        disabled={!unusedIds.length}
        title={usedGlassIds
          ? 'Remove unused glass from the entire project. Undo restores it.'
          : 'Piece detection unavailable'}
        onclick={() => onRemoveUnused?.(unusedIds)}
      >
        <Trash2 size={14} aria-hidden="true" />
        Delete all unused ({unusedIds.length})
      </Button>
    </div>
  {:else if scope === 'library' && (onImport || onExport)}
    <div class="io">
      {#if onImport}<Button size="sm" variant="ghost" onclick={onImport}>Import…</Button>{/if}
      {#if onExport}<Button size="sm" variant="ghost" onclick={onExport}>Export…</Button>{/if}
    </div>
  {/if}
</section>

<GlassEditorDialog
  open={editorOpen}
  glass={editing}
  newId={activeActions.newId}
  scopeLabel={supplier
    ? 'Save a library copy'
    : scope === 'project'
      ? 'Project glass'
      : 'Library glass'}
  {onSave}
  onDelete={editing && !supplier ? onDelete : undefined}
  onDuplicate={editing && !supplier ? onDuplicate : undefined}
  onClose={closeEditor}
/>

<style>
  /* A column that fills the dock: the controls keep their natural height and the list takes
     whatever is left, so it scrolls to the bottom of the panel instead of stopping short. */
  .palette {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    flex: 1;
    min-height: 0;
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .collection :global(.field) {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: var(--space-3);
    align-items: center;
  }
  .results {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-1);
    min-height: 18px;
    color: var(--text-muted);
  }
  .results small {
    font: 400 11px/1.3 var(--font-sans);
    cursor: help;
  }
  .filters {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-2);
  }

  .transparency {
    grid-column: 1 / -1;
  }

  .count {
    margin: 0;
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--text-muted);
  }

  .empty {
    margin: 0;
    font: var(--text-small);
    color: var(--text-muted);
  }

  .grid {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    /* Long names must not set the minimum width of the entire list. */
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-2);
    /* Fills the rest of the panel. The floor keeps a usable list on a short window — and makes
       the dock scroll rather than clip when even that no longer fits. */
    flex: 1;
    min-height: 8rem;
    overflow-y: auto;
    /* Rows keep their content height. A grid's default `align-content` resolves to `stretch`, so
       with `flex: 1` giving this container more height than its rows need — a narrow filter, seven
       results — the auto rows inflated and the cards drifted apart (run 2026-08-16-b). Leftover
       space belongs at the bottom of the list, not between the items. */
    align-content: start;
  }

  .grid :global(.card) {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-rows: auto auto;
    align-items: center;
    column-gap: var(--space-1);
  }

  .grid :global(.card:hover),
  .grid :global(.card:focus-within) {
    border-color: var(--ink-500);
    background: var(--paper-100);
  }
  .stock-row {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .glass {
    grid-row: 1 / -1;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 0;
    border: none;
    background: transparent;
    cursor: pointer;
    text-align: left;
    min-width: 0;
  }

  .glass.selected .swatch {
    outline: 2px solid var(--cobalt-500);
    outline-offset: 1px;
  }

  .swatch {
    width: 28px;
    height: 28px;
    flex: none;
    border-radius: var(--radius-xs);
    border: 1px solid var(--border-subtle);
  }

  .meta {
    display: flex;
    flex-direction: column;
    gap: 1px;
    white-space: normal;
    overflow-wrap: anywhere;
    min-width: 0;
  }

  .name {
    font: var(--text-small);
    color: var(--text-strong);
  }

  .sub {
    font-family: var(--font-mono);
    font-size: 11px;
    line-height: 1.3;
    color: var(--text-muted);
  }

  .cleanup :global(button) {
    width: 100%;
    justify-content: center;
  }
  .io {
    border-top: 1px solid var(--border-subtle);
    padding-top: var(--space-1);
    display: flex;
    gap: var(--space-2);
    margin-top: var(--space-1);
  }
  @media (max-height: 700px) {
    .palette {
      gap: var(--space-1);
    }
    .grid {
      min-height: 5rem;
    }
  }
</style>
