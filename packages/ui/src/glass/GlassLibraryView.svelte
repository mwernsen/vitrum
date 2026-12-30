<script lang="ts">
  import StockToggle from './StockToggle.svelte'
  import { collectionOptions, collectionGlasses, chip, isSupplier, stockId } from './catalogs'
  let collection = $state('')
  let supplier = $state(false)
  import { filterGlasses, type Glass, type HueBucket, type TextureTag } from '@vitrum/model'
  import type { TransparencyClass } from '@vitrum/model'

  import Button from '../components/Button.svelte'
  import Dialog from '../components/Dialog.svelte'
  import Select from '../components/Select.svelte'
  import StockFilter from './StockFilter.svelte'

  import { HUE_OPTIONS, TEXTURE_OPTIONS, TRANSPARENCY_OPTIONS, toGlassFilter } from './facets'
  import GlassEditorDialog from './GlassEditorDialog.svelte'
  import type { GlassLibraryController } from './library.svelte'

  /**
   * The full-page glass library home (F-063): the global catalog (F-022), browsable and editable from
   * the launch screen without opening a panel. It is the F-022 palette's Library tab at page scale —
   * richer cards (the commercial metadata visible), the same search + facet semantics (`filterGlasses`
   * reused, not reimplemented), and the same {@link GlassLibraryController} so the editor palette and
   * this screen can never disagree (FR-4). Glass swatches are the canonical home of the vitrail
   * palette and exempt from the token rule; the surrounding chrome is not.
   *
   * The free-text query is owned by the launch screen's header (FR-6) and passed in, so the header's
   * "Search glass" field drives this grid; the facets are local.
   */
  interface Props {
    controller: GlassLibraryController
    /** The header search field's query for this view (FR-6). */
    query: string
    onImport?: () => void
    onExport?: () => void
  }

  let { controller, query, onImport, onExport }: Props = $props()

  const stock = $derived(controller.stock)
  let stockOnly = $state(false)
  let hue = $state<HueBucket | ''>('')
  let transparency = $state<TransparencyClass | ''>('')
  let texture = $state<TextureTag | ''>('')

  const filter = $derived(toGlassFilter({ query, hue, transparency, texture }))
  const source = $derived(collectionGlasses(collection, controller.glasses, stock.ids, stockOnly))
  const shown = $derived(filterGlasses(source, filter))

  // Editor + delete-confirmation state.
  let editorOpen = $state(false)
  let editing = $state<Glass | null>(null)
  let confirmDelete = $state<Glass | null>(null)

  function openNew(): void {
    supplier = false
    editing = null
    editorOpen = true
  }

  function openEdit(glass: Glass): void {
    supplier = isSupplier(glass)
    editing = supplier ? { ...glass, id: controller.newId() } : glass
    editorOpen = true
  }

  function onSave(glass: Glass): void {
    void controller.upsert(glass)
    if (supplier || !editing) {
      collection = ''
      stockOnly = false
    }
    editorOpen = false
  }

  function onDuplicate(id: string): void {
    void controller.duplicate(id)
    editorOpen = false
  }

  /** Delete always confirms (resolved Open question 3), through one shared Dialog. */
  function requestDelete(id: string): void {
    editorOpen = false
    confirmDelete = controller.glasses.find((g) => g.id === id) ?? null
  }

  function doDelete(): void {
    if (confirmDelete) void controller.remove(confirmDelete.id)
    confirmDelete = null
  }

  function cap(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1)
  }

  /** The commercial subtitle: "manufacturer · SKU" where present, the management surface's point. */
  function commercialLine(glass: Glass): string | null {
    const parts = [glass.manufacturer, glass.sku].filter((s): s is string => !!s)
    return parts.length > 0 ? parts.join(' · ') : null
  }
</script>

<section class="glass-home" aria-label="Glass library">
  <div class="head">
    <h2>Glass library</h2>
    <div class="head-actions">
      {#if onImport}
        <Button size="sm" variant="secondary" onclick={onImport}>Import…</Button>
      {/if}
      {#if onExport}
        <Button size="sm" variant="secondary" onclick={onExport}>Export…</Button>
      {/if}
      <Button size="sm" variant="primary" onclick={openNew}>New glass</Button>
    </div>
  </div>

  <div class="facets" aria-label="Filter glass">
    <Select
      size="sm"
      label="Collection"
      options={collectionOptions}
      value={collection}
      onchange={(v) => (collection = v)}
    />
    <StockFilter active={stockOnly} onchange={(v) => (stockOnly = v)} />
    <Select
      size="sm"
      label="Hue"
      options={HUE_OPTIONS}
      value={hue}
      onchange={(v) => (hue = v as HueBucket | '')}
    />
    <Select
      size="sm"
      label="Transparency"
      options={TRANSPARENCY_OPTIONS}
      value={transparency}
      onchange={(v) => (transparency = v as TransparencyClass | '')}
    />
    <Select
      size="sm"
      label="Texture"
      options={TEXTURE_OPTIONS}
      value={texture}
      onchange={(v) => (texture = v as TextureTag | '')}
    />
    <span class="count" data-testid="glass-home-count">{shown.length} of {source.length}</span>
    {#if shown.some(isSupplier)}<small
        >Oceanside Compatible® product images. Check colour and scale against a sample.</small
      >{/if}
  </div>

  {#if stock.unsaved}<p role="alert">
      Stock changes could not be saved. They will last only for this session.
    </p>{/if}
  {#if shown.length === 0}
    {#if stockOnly && !source.length}
      <p class="note">
        No glass in stock for this collection. <Button
          size="sm"
          variant="secondary"
          onclick={() => (stockOnly = false)}>Show all glass</Button
        >
      </p>
    {:else if source.length === 0}
      <p class="note" data-testid="glass-home-empty">Your glass library is empty.</p>
    {:else}
      <p class="note" data-testid="glass-home-no-matches">No glass matches these filters.</p>
    {/if}
  {:else}
    <ul class="grid">
      {#each shown as glass (stockId(glass))}
        {@const commercial = commercialLine(glass)}
        <li class="card">
          <button
            type="button"
            class="details"
            aria-label={isSupplier(glass) ? glass.name + ' ' + glass.sku : glass.name}
            onclick={() => openEdit(glass)}
          >
            <span class="swatch" style={chip(glass)} aria-hidden="true"></span>
            <span class="body">
              <span class="name">{glass.name}</span>
              {#if commercial}<span class="commercial">{commercial}</span>{/if}
              <span class="spec"
                >{cap(glass.transparency)} · {glass.photoSurface
                  ? 'Photo relief'
                  : cap(glass.texture)} · {glass.thicknessMm} mm</span
              >
            </span>
          </button>
          <div class="foot">
            <span class="price"
              >{#if glass.pricePerM2 !== undefined}{glass.pricePerM2.toFixed(2)} / m²{/if}</span
            >
            <StockToggle {stock} id={stockId(glass)} name={glass.name} />
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<GlassEditorDialog
  open={editorOpen}
  glass={editing}
  newId={() => controller.newId()}
  scopeLabel={supplier ? 'Save a library copy' : 'Library glass'}
  {onSave}
  onDelete={editing && !supplier ? requestDelete : undefined}
  onDuplicate={editing && !supplier ? onDuplicate : undefined}
  onClose={() => (editorOpen = false)}
/>

<!-- Always-confirm delete (Open question 3). FR-7: consume-by-value means panels are unharmed. -->
<Dialog
  open={confirmDelete !== null}
  title="Delete glass"
  width={420}
  onClose={() => (confirmDelete = null)}
>
  {#if confirmDelete}
    <p class="confirm">
      Delete <strong>{confirmDelete.name}</strong> from your library? Panels that already use it keep
      their glass — they copy it by value — so nothing you have designed changes.
    </p>
  {/if}
  {#snippet footer()}
    <Button size="sm" variant="secondary" onclick={() => (confirmDelete = null)}>Cancel</Button>
    <Button size="sm" variant="accent" onclick={doDelete}>Delete</Button>
  {/snippet}
</Dialog>

<style>
  .glass-home {
    display: flex;
    flex-direction: column;
    gap: 20px;
    min-width: 0;
  }

  .head {
    flex-wrap: wrap;
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .head h2 {
    flex: 1;
    margin: 0;
    font: var(--text-h2);
    line-height: 1.3;
    letter-spacing: var(--tracking-tight);
    color: var(--text-strong);
  }

  .head-actions {
    flex-wrap: wrap;
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .facets {
    row-gap: var(--space-2);
    display: flex;
    align-items: end;
    gap: var(--space-3);
    flex-wrap: wrap;
  }

  .count {
    margin-bottom: 6px;
    font: 500 11px/1 var(--font-mono);
    color: var(--text-muted);
  }

  .note {
    margin: 0;
    color: var(--ink-500);
    font: var(--text-body);
  }

  .grid {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(240px, 100%), 1fr));
    gap: 16px;
  }

  .card {
    display: flex;
    flex-direction: column;
    min-width: 0;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-lg);
    background: var(--surface-card);
    box-shadow: var(--shadow-card);
    transition:
      border-color 0.15s,
      box-shadow 0.15s;
  }
  .card:hover,
  .card:focus-within {
    border-color: var(--ink-500);
    box-shadow: 0 5px 16px color-mix(in srgb, var(--ink-950) 14%, transparent);
  }
  .details {
    display: flex;
    flex: 1;
    flex-direction: column;
    text-align: left;
    cursor: pointer;
    border: 0;
    border-radius: inherit;
    padding: 6px;
    background: transparent;
  }
  .details:focus-visible {
    box-shadow: var(--focus-ring);
  }
  .swatch {
    width: 100%;
    height: 86px;
    border-radius: calc(var(--radius-lg) - 5px);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink-950) 9%, transparent);
  }
  .body {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 10px 8px 6px;
    width: 100%;
  }
  .foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 0 14px;
    padding: 10px 0;
    border-top: 1px solid var(--border-subtle);
    gap: 4px;
    flex-wrap: wrap;
  }
  .spec {
    font: var(--text-caption);
    color: var(--ink-600);
    margin-top: 3px;
  }
  .facets :global(select:hover) {
    border-color: var(--ink-500);
    background-color: var(--paper-100);
    cursor: pointer;
  }
  .name {
    font: var(--text-h4);
    color: var(--text-strong);
    overflow-wrap: anywhere;
  }

  .commercial {
    font: var(--text-caption);
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }

  .price {
    font: 500 11px/1 var(--font-mono);
    color: var(--text-muted);
  }

  .confirm {
    margin: 0;
    font: var(--text-body);
    color: var(--text-body);
  }
  .facets small {
    flex-basis: 100%;
    font: var(--text-caption);
    color: var(--text-muted);
  }
</style>
