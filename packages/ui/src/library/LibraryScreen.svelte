<script lang="ts">
  import X from 'lucide-svelte/icons/x'
  import Plug from 'lucide-svelte/icons/plug'
  import Check from 'lucide-svelte/icons/check'
  import FileQuestion from 'lucide-svelte/icons/file-question'
  import FolderOpen from 'lucide-svelte/icons/folder-open'
  import Plus from 'lucide-svelte/icons/plus'
  import Search from 'lucide-svelte/icons/search'

  import Badge from '../components/Badge.svelte'
  import Tooltip from '../components/Tooltip.svelte'
  import Logo from '../design/assets/Logo.svelte'
  import type { GlassLibraryController } from '../glass/library.svelte'
  import GlassLibraryView from '../glass/GlassLibraryView.svelte'

  import type { LibraryController, LibraryRow } from './controller.svelte'
  import { panelDimensions, panelFigures, readinessPills } from './format'
  import { RAIL_ITEMS, type RailId } from './rail'

  interface Props {
    onMcp?: () => void
    mcpEnabled?: boolean
    controller: LibraryController
    /** Start a new panel — opens the new-panel dialog (FR-3). */
    onNew: () => void
    onSample?: () => void
    onPhoto?: () => void
    /** Open a `.vitrum` file from disk through the native dialog (FR-2). */
    onOpenFile: () => void
    /** Open a library entry (FR-2). */
    onOpenEntry: (path: string) => void
    /** Open a panel with its version history showing — the hero's secondary action (FR-9). */
    onOpenHistory?: (path: string) => void
    /** A `.vitrum` file dropped onto the screen (FR-4). */
    onDropFile?: (file: File) => void
    /** The global glass catalog (F-022) — drives the rail count and the "Glass library" view (F-063). */
    glassLibrary: GlassLibraryController
  }

  let {
    controller,
    onMcp,
    mcpEnabled,
    onNew,
    onSample,
    onPhoto,
    onOpenFile,
    onOpenEntry,
    onOpenHistory,
    onDropFile,
    glassLibrary,
  }: Props = $props()

  let dragging = $state(false)

  /**
   * Which portal destination is showing (F-063). The launch screen owns this state — the rail and
   * header live here — and it sits *below* App.svelte's `library | editor` state, so it never grows a
   * third arm of the FR-1 startup precedence.
   */
  let view = $state<RailId>('panels')

  /**
   * The header search field targets the active view, each remembering its own query (FR-6). Panels
   * search filters recents by name (the F-058 behaviour, via `controller.query`); glass search filters
   * the catalog. Bound one way to the active view's own query.
   */
  let glassQuery = $state('')
  const searchLabel = $derived(view === 'glass' ? 'Search glass' : 'Search panels')
  const searchValue = $derived(view === 'glass' ? glassQuery : controller.query)

  function onSearchInput(value: string): void {
    if (view === 'glass') glassQuery = value
    else controller.query = value
  }

  function selectView(id: RailId): void {
    view = id
  }

  const hero = $derived(controller.hero)
  const gridRows = $derived(controller.gridRows)

  // Thumbnails are rendered lazily on browse (FR-6): the effect asks for every visible preview once,
  // and the template only reads the cache. Mutating the cache from the template would throw
  // `state_unsafe_mutation` (the F-055 lesson).
  $effect(() => {
    for (const row of controller.rows) if (!row.missing) controller.requestThumbnail(row.entry.path)
  })

  /**
   * The card's foot line. The design puts a lifecycle badge here; that taxonomy is deferred to F-061,
   * so the slot carries what we do know about the panel — its technique and size.
   */
  function techniqueLine(technique: 'lead' | 'foil', size: string | null): string {
    const label = technique === 'foil' ? 'Copper foil' : 'Lead came'
    return size ? `${label} · ${size}` : label
  }

  /** The count shown against a rail destination, where it has one. */
  function railCount(id: RailId): number | undefined {
    if (id === 'panels') return controller.rows.length
    if (id === 'glass') return glassLibrary.glasses.length
    return undefined
  }

  function handleDrop(event: DragEvent): void {
    event.preventDefault()
    dragging = false
    const file = event.dataTransfer?.files?.[0]
    if (file) onDropFile?.(file)
  }

  const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
</script>

{#snippet fileDetails(row: LibraryRow)}
  <span class="file-detail">
    {row.modifiedAt === null
      ? 'Modified date unavailable'
      : `Modified ${dateFormat.format(row.modifiedAt)}`}
  </span>
{/snippet}

{#snippet removeButton(path: string)}
  <button
    class="remove"
    type="button"
    aria-label="Remove from library"
    title={`Remove from library. The file stays on disk at ${path}`}
    onclick={() => void controller.forget(path)}
  >
    <X size={16} />
  </button>
{/snippet}

<!-- The launch screen is a top-level app state above the cockpit, not a dock section or view mode.
     Structure and metrics follow panel `#2a` of docs/design/portal-redesign.dc.html. -->
<div
  class="portal"
  class:dragging
  ondragover={(event) => {
    if (!onDropFile) return
    event.preventDefault()
    dragging = true
  }}
  ondragleave={() => (dragging = false)}
  ondrop={handleDrop}
  role="presentation"
>
  <header class="topbar">
    <span class="brand">
      <Logo height={24} />
      <span class="wordmark">Vitrum</span>
    </span>
    <span class="studio">Studio</span>
    <span class="spacer"></span>

    <!-- The search field targets the active view, each remembering its own query (FR-6). -->
    <label class="search">
      <Search size={15} aria-hidden="true" />
      <input
        type="search"
        placeholder={searchLabel}
        aria-label={searchLabel}
        value={searchValue}
        oninput={(event) => onSearchInput(event.currentTarget.value)}
      />
    </label>
  </header>

  <div class="body">
    <nav class="rail" aria-label="Library sections">
      {#each RAIL_ITEMS as item (item.id)}
        {@const Icon = item.icon}
        {@const count = railCount(item.id)}
        {#if item.live}
          <button
            class="rail-item"
            class:active={view === item.id}
            type="button"
            aria-current={view === item.id ? 'page' : undefined}
            onclick={() => selectView(item.id)}
          >
            <Icon size={16} />
            {item.label}
            {#if count !== undefined}<span class="rail-count">{count}</span>{/if}
          </button>
        {:else}
          <Tooltip label={item.note ?? 'Not built yet'} side="right">
            <button class="rail-item" type="button" disabled>
              <Icon size={16} />
              {item.label}
              {#if count !== undefined}<span class="rail-count">{count}</span>{/if}
            </button>
          </Tooltip>
        {/if}
      {/each}
      {#if onMcp}
        <button class="rail-item" type="button" onclick={onMcp}
          ><Plug size={16} />AI connection
          <span class="connection-badge"
            ><Badge tone={mcpEnabled ? 'success' : 'info'}>{mcpEnabled ? 'On' : 'MCP'}</Badge></span
          ></button
        >
      {/if}
    </nav>

    <main class="content">
      {#if view === 'glass'}
        <GlassLibraryView
          controller={glassLibrary}
          query={glassQuery}
          onImport={() => void glassLibrary.importLibrary()}
          onExport={() => void glassLibrary.exportLibrary()}
        />
      {:else}
        {#if controller.error}
          <!-- Non-blocking: the screen stays usable and the message can be dismissed (FR-4). -->
          <div class="error" role="status">
            <span>{controller.error}</span>
            <button type="button" onclick={() => controller.clearError()}>Dismiss</button>
          </div>
        {/if}

        <div class="library-head">
          <h2>All panels</h2>
          {#if controller.rows.length && onSample}
            <button type="button" class="secondary" onclick={onSample}>Try a sample</button>
          {/if}

          <button class="open" type="button" onclick={onOpenFile}>
            <FolderOpen size={16} />
            Open panel…
          </button>
          <button class="new" type="button" onclick={onNew}>
            <Plus size={16} />
            New panel
          </button>
        </div>

        {#if controller.noMatches}
          <p class="note" data-testid="library-no-matches">
            No panels match “{controller.query.trim()}”.
          </p>
        {:else if controller.rows.length === 0}
          <p class="note" data-testid="library-empty">
            {controller.loaded
              ? 'No panels yet. Start with your own idea or finish a six-piece sample.'
              : 'Reading your panels…'}
          </p>
          {#if controller.loaded}
            <div class="starts">
              {#if onSample}<button class="new" onclick={onSample}>Try a sample</button>{/if}
              {#if onPhoto}<button class="secondary" onclick={onPhoto}>Trace a photo</button>{/if}
              <button class="secondary" onclick={onNew}>Start blank</button>
            </div>
          {/if}
        {/if}

        <div class="grid">
          {#if hero}
            <section class="card hero" aria-label="Continue">
              <button
                type="button"
                class="hero-thumb"
                title={hero.entry.path}
                aria-label={`Open ${hero.entry.name}`}
                onclick={() => onOpenEntry(hero.entry.path)}
              >
                {#if controller.thumbnailUrl(hero.entry.path)}
                  <!-- Rendered document content: data-driven, so exempt from the token rule. -->
                  <img src={controller.thumbnailUrl(hero.entry.path)} alt="" />
                {:else}
                  <span class="placeholder" aria-hidden="true"></span>
                {/if}
              </button>
              <div class="hero-meta">
                <div class="design-title">
                  <span class="eyebrow">Continue</span>
                  {@render removeButton(hero.entry.path)}
                </div>
                <strong class="hero-name" title={hero.entry.path}>{hero.entry.name}</strong>
                {@render fileDetails(hero)}
                {#if panelFigures(hero.entry)}
                  <span class="figures">{panelFigures(hero.entry)}</span>
                {/if}
                {#if hero.entry.facts}
                  <div class="pills">
                    {#each readinessPills(hero.entry.facts) as pill (pill.id)}
                      <span class="pill" data-tone={pill.tone}>
                        {#if pill.tone === 'done'}
                          <Check size={12} />
                        {:else if pill.percent !== undefined}
                          <span class="dial" style:--dial-pct="{pill.percent}%" aria-hidden="true"
                          ></span>
                        {:else}
                          <span class="dot" aria-hidden="true"></span>
                        {/if}
                        {pill.label}
                      </span>
                    {/each}
                  </div>
                {:else}
                  <span class="unindexed">Save this panel to see its figures here.</span>
                {/if}
                <div class="hero-actions">
                  <button
                    class="primary"
                    type="button"
                    onclick={() => onOpenEntry(hero.entry.path)}
                  >
                    Resume editing
                  </button>
                  {#if onOpenHistory}
                    <button
                      class="secondary"
                      type="button"
                      onclick={() => onOpenHistory(hero.entry.path)}
                    >
                      Version history
                    </button>
                  {/if}
                </div>
              </div>
            </section>
          {/if}

          {#each gridRows as row (row.entry.path)}
            {@const url = controller.thumbnailUrl(row.entry.path)}
            {@const size = panelDimensions(row.entry)}
            {@const figures = panelFigures(row.entry)}
            <div class="card" data-missing={row.missing ? 'true' : undefined}>
              {#if row.missing}
                <div class="thumb missing"><FileQuestion size={26} /></div>
              {:else}
                <button
                  class="thumb"
                  type="button"
                  onclick={() => onOpenEntry(row.entry.path)}
                  title={row.entry.path}
                  aria-label={`Open ${row.entry.name}`}
                >
                  {#if url}
                    <img src={url} alt="" />
                  {:else}
                    <span class="placeholder" aria-hidden="true"></span>
                  {/if}
                </button>
              {/if}

              <div class="card-meta">
                <div class="design-title">
                  <strong class="card-name" title={row.entry.path}>{row.entry.name}</strong
                  >{@render removeButton(row.entry.path)}
                </div>
                {@render fileDetails(row)}
                <!-- Omitted, not zeroed, for an entry with no indexed facts (FR-10 back-compat). -->
                {#if figures}
                  <span class="figures">{figures}</span>
                {/if}
                <div class="card-foot">
                  {#if row.missing}
                    <Badge tone="warning">File not found</Badge>
                  {:else}
                    <span class="technique">{techniqueLine(row.entry.technique, size)}</span>
                  {/if}
                </div>
                {#if row.missing}
                  <button
                    class="locate"
                    type="button"
                    onclick={() => void controller.locate(row.entry.path)}
                  >
                    Locate…
                  </button>
                {/if}
              </div>
            </div>
          {/each}

          <!-- Templates are deferred to F-060, so this reads "blank or photo" (spec §Scope). -->
          <button class="start" type="button" onclick={onNew}>
            <span class="start-icon"><Plus size={20} /></span>
            <span class="start-label">
              Start a panel
              <span class="start-sub">blank or photo</span>
            </span>
          </button>
        </div>

        {#if onDropFile}
          <p class="drop-hint">Drop a .vitrum file here to open it.</p>
        {/if}
      {/if}
    </main>
  </div>
</div>

<style>
  .starts {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    margin-block: var(--space-4);
  }

  .portal {
    display: flex;
    flex-direction: column;
    height: 100vh;
    width: 100vw;
    overflow: hidden;
    background: var(--paper-0);
  }

  .portal.dragging {
    outline: 2px dashed var(--cobalt-500);
    outline-offset: -6px;
  }

  /* --- 56px header (#2a) ------------------------------------------------- */

  .topbar {
    display: flex;
    align-items: center;
    gap: 14px;
    height: 56px;
    flex: none;
    padding: 0 16px;
    background: var(--paper-0);
    border-bottom: 1px solid var(--border-subtle);
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 9px;
  }

  .wordmark {
    font: 800 17px/1 var(--font-sans);
    letter-spacing: var(--tracking-tight);
    color: var(--ink-950);
  }

  .studio {
    font: var(--text-small);
    color: var(--text-muted);
  }

  .spacer {
    flex: 1;
  }

  .search {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 34px;
    width: 220px;
    padding: 0 12px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-full);
    color: var(--ink-500);
  }

  .search:focus-within {
    border-color: var(--cobalt-500);
  }

  .search input {
    flex: 1;
    min-width: 0;
    border: none;
    background: none;
    outline: none;
    font: var(--text-small);
    color: var(--ink-950);
  }

  .search input::placeholder {
    color: var(--ink-500);
  }

  .body {
    flex: 1;
    display: flex;
    min-height: 0;
  }

  /* --- 210px nav rail (#2a) --------------------------------------------- */

  .rail {
    width: 210px;
    flex: none;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    background: var(--paper-50);
    border-right: 1px solid var(--border-subtle);
  }

  .rail-item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 8px 10px;
    border: none;
    border-radius: var(--radius-md);
    background: none;
    color: var(--ink-600);
    font: 500 13.5px/1.2 var(--font-sans);
    text-align: left;
    cursor: pointer;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }

  .rail-item.active {
    background: var(--paper-200);
    color: var(--ink-950);
    font-weight: 600;
  }

  .rail-item:enabled:is(:hover, :focus-visible) {
    background: var(--cobalt-100);
    color: var(--cobalt-700);
  }

  .rail-item.active:is(:hover, :focus-visible) {
    box-shadow: inset 3px 0 var(--cobalt-600);
  }

  .rail-item:enabled:is(:hover, :focus-visible) .rail-count {
    color: inherit;
  }

  .rail-item:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .connection-badge {
    margin-left: auto;
    display: flex;
  }

  .rail-count {
    margin-left: auto;
    font: 500 11px/1 var(--font-mono);
    color: var(--ink-500);
  }

  /* --- content ---------------------------------------------------------- */

  .content {
    flex: 1;
    min-width: 0;
    overflow-y: auto;
    padding: 28px 32px;
    display: flex;
    flex-direction: column;
    gap: 24px;
  }

  .error {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: 10px 14px;
    border: 1px solid var(--amber-600);
    border-radius: var(--radius-md);
    background: var(--amber-100);
    color: var(--ink-900);
    font: var(--text-small);
  }

  .error button {
    margin-left: auto;
    border: none;
    background: none;
    color: var(--ink-700);
    font: var(--text-small);
    font-weight: 600;
    cursor: pointer;
  }

  /* --- "Continue" hero (#2a) -------------------------------------------- */

  .eyebrow {
    font: var(--text-eyebrow);
    text-transform: uppercase;
    letter-spacing: var(--tracking-eyebrow);
    color: var(--text-muted);
  }

  .card.hero {
    grid-column: span 2;
    flex-direction: row;
    gap: 16px;
  }

  .hero-thumb {
    position: relative;
    flex: 0 0 32%;
    min-height: 120px;
    padding: 0;
    border: none;
    border-radius: var(--radius-sm);
    background: var(--paper-100);
    cursor: pointer;
  }

  .hero-thumb img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .hero-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  /* Two 220px tracks plus the grid gap. */
  @container (width < 456px) {
    .card.hero {
      grid-column: span 1;
      flex-direction: column;
    }

    .hero-thumb {
      flex: none;
    }
  }

  .hero-name {
    font: var(--text-h3);
    letter-spacing: var(--tracking-tight);
    color: var(--text-strong);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* The mono figure line the design prints under the title. */
  .figures {
    font: 500 12px/1.4 var(--font-mono);
    color: var(--text-muted);
  }

  .unindexed {
    font: var(--text-caption);
    color: var(--ink-500);
  }

  .pills {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
    margin-top: 2px;
  }

  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: var(--radius-full);
    font: 600 11.5px/1 var(--font-sans);
  }

  .pill[data-tone='done'] {
    background: var(--emerald-100);
    color: var(--emerald-600);
  }

  .pill[data-tone='progress'] {
    background: var(--paper-100);
    color: var(--ink-700);
  }

  .pill[data-tone='attention'] {
    background: var(--ruby-100);
    color: var(--ruby-600);
  }

  /* The design's part-filled dial for the glass fraction. */
  .dial {
    width: 9px;
    height: 9px;
    border-radius: var(--radius-xs);
    background: conic-gradient(var(--cobalt-600) var(--dial-pct), var(--paper-300) 0);
  }

  .dot {
    width: 8px;
    height: 8px;
    border-radius: var(--radius-full);
    background: currentcolor;
  }

  .hero-actions {
    display: flex;
    flex-wrap: wrap;
    margin-top: auto;
    padding-top: 6px;
    gap: 8px;
  }

  .hero-actions button {
    padding-inline: 12px;
  }

  .primary,
  .secondary,
  .open,
  .new {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    border-radius: var(--radius-full);
    font: 600 13px/1 var(--font-sans);
    cursor: pointer;
  }

  .primary {
    padding: 10px 20px;
    border: none;
    background: var(--ink-950);
    color: var(--paper-0);
  }

  .primary:hover {
    background: var(--ink-700);
  }

  .secondary,
  .open {
    padding: 9px 20px;
    border: 1px solid var(--border-strong);
    background: var(--paper-0);
    color: var(--ink-800);
  }

  .secondary:hover,
  .open:hover {
    border-color: var(--ink-500);
  }

  /* --- library header (#2a) --------------------------------------------- */

  .library-head {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .library-head h2 {
    flex: 1;
    margin: 0;
    font: var(--text-h2);
    letter-spacing: var(--tracking-tight);
    color: var(--text-strong);
  }

  .open {
    padding: 8px 14px;
  }

  .new {
    padding: 9px 16px;
    border: none;
    background: var(--cobalt-600);
    color: var(--paper-0);
  }

  .new:hover {
    background: var(--cobalt-700);
  }

  .note {
    margin: 0;
    color: var(--ink-500);
    font: var(--text-body);
  }

  /* --- Responsive grid (#2a) ---------------------------------------------- */

  .grid {
    container-type: inline-size;
    display: grid;
    grid-auto-rows: 1fr;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr));
    gap: 16px;
  }

  .card {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 12px;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-lg);
    background: var(--paper-0);
    box-shadow: var(--shadow-card);
    transition:
      border-color 150ms ease,
      box-shadow 150ms ease;
  }

  .card:hover,
  .card:focus-within {
    border-color: var(--cobalt-600);
    box-shadow: 0 4px 14px rgb(0 0 0 / 12%);
  }

  .thumb {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 120px;
    width: 100%;
    padding: 0;
    overflow: hidden;
    border: none;
    border-radius: var(--radius-sm);
    background: var(--paper-100);
    cursor: pointer;
  }

  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .thumb.missing {
    color: var(--ink-500);
    cursor: default;
  }

  .placeholder {
    width: 100%;
    height: 100%;
    background: var(--paper-200);
  }

  .card-meta {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 0 2px 2px;
    min-width: 0;
  }

  .card-name {
    font: var(--text-h4);
    color: var(--text-strong);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .card-foot {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-2);
  }

  .file-detail {
    overflow-wrap: anywhere;
    font: var(--text-caption);
    color: var(--text-muted);
  }

  .technique {
    font: var(--text-caption);
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .design-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-width: 0;
  }

  .remove,
  .locate {
    border: 0;
    background: transparent;
    cursor: pointer;
    color: var(--text-muted);
  }

  .remove {
    display: grid;
    place-items: center;
    flex: 0 0 28px;
    height: 28px;
    border-radius: 50%;
  }

  .remove:hover,
  .remove:focus-visible {
    color: var(--text-strong);
    background: var(--paper-100);
  }

  .locate {
    align-self: flex-start;
    color: var(--cobalt-700);
    padding: 0;
  }

  /* --- "Start a panel" cell (#2a) --------------------------------------- */

  .start {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    min-height: 206px;
    border: 1.5px dashed var(--border-strong);
    border-radius: var(--radius-lg);
    background: var(--paper-50);
    color: var(--ink-500);
    cursor: pointer;
  }

  .start:hover {
    border-color: var(--cobalt-600);
    color: var(--ink-700);
  }

  .start-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border-radius: var(--radius-full);
    border: 1px solid var(--border-subtle);
    background: var(--paper-0);
    color: var(--cobalt-600);
  }

  .start-label {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font: 600 13px/1.3 var(--font-sans);
    text-align: center;
  }

  .start-sub {
    font: 500 12px/1.4 var(--font-sans);
    color: var(--ink-500);
  }

  .drop-hint {
    margin: auto 0 0;
    padding-top: var(--space-4);
    color: var(--ink-500);
    font: var(--text-caption);
  }
</style>
