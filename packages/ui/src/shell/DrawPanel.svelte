<script lang="ts">
  import ConstraintIcon from './ConstraintIcon.svelte'
  import {
    GUIDE_MODES,
    OFFSET_MODES,
    POLYGON_SIDES,
    SNAP_KINDS,
    convertLength,
    formatLength,
    toMillimetres,
    type SnapKind,
  } from '@vitrum/core'
  import { vec2 } from '@vitrum/geometry'
  import type { SymmetryMode } from '@vitrum/model'
  import ChevronDown from 'lucide-svelte/icons/chevron-down'
  import ChevronUp from 'lucide-svelte/icons/chevron-up'
  import Eye from 'lucide-svelte/icons/eye'
  import EyeOff from 'lucide-svelte/icons/eye-off'
  import ImagePlus from 'lucide-svelte/icons/image-plus'
  import Lock from 'lucide-svelte/icons/lock'
  import Trash2 from 'lucide-svelte/icons/trash-2'
  import Unlock from 'lucide-svelte/icons/unlock'

  import type { ViewportController } from '../canvas/viewport.svelte'
  import Tooltip from '../components/Tooltip.svelte'
  import Switch from '../components/Switch.svelte'
  import type { ReferenceController } from '../reference/controller.svelte'
  import type { EditController } from '../tools/edit.svelte'
  import type { ToolController } from '../tools/controller.svelte'
  import type { PaintController } from '../tools/paint.svelte'
  import type { ReinforcementController } from '../tools/reinforcement.svelte'
  import type { SnapController } from '../tools/snap.svelte'
  import type { SymmetryController } from '../tools/symmetry.svelte'

  import { TOOL_ITEMS, activeTool, type ToolItem } from './tools'

  interface Props {
    guidance?: import('svelte').Snippet
    viewport: ViewportController
    /** The drawing-tool controller (F-011). Absent ⇒ the grid renders inert. */
    edit?: EditController
    tools?: ToolController
    /** The paint / piece-select controller (F-023). */
    paint?: PaintController
    /** The reinforcement-bar controller (F-032). */
    reinforce?: ReinforcementController
    /** The snapping controller (F-012). Absent ⇒ the snapping section is hidden. */
    snap?: SnapController
    /** Reversible "clear all guides" command (F-012). */
    onClearGuides?: () => void
    /** The live-symmetry controller (F-052). Absent ⇒ the section stays a placeholder. */
    symmetry?: SymmetryController
    /** The reference-image underlay controller (F-051). Absent ⇒ the section stays a placeholder. */
    reference?: ReferenceController
    /** Trigger the host's image picker to add a reference layer (F-051). */
    onAddReference?: () => void
    /**
     * False in the read-only views (cartoon, light, nest). Drawing aids are hidden rather than
     * offered-but-inert, so nobody picks a tool and wonders why the stage will not take a click.
     */
    part?: 'draw' | 'trace' | 'all'
    editable?: boolean
    /** Return to the design view, offered when the active view is read-only. */
    onEnterDesign?: () => void
  }

  let {
    guidance,
    viewport,
    edit,
    tools,
    paint,
    reinforce,
    snap,
    onClearGuides,
    symmetry,
    reference,
    onAddReference,
    part = 'all',
    editable = true,
    onEnterDesign,
  }: Props = $props()

  // --- Tools (F-011/013/023/032) ---------------------------------------------
  const active = $derived(
    activeTool({ toolId: tools?.activeId, paintMode: paint?.mode, barMode: reinforce?.mode }),
  )

  // Paint/bar entries only appear when their controller is wired (isolation renders drop them).
  const visibleTools = $derived(
    TOOL_ITEMS.filter(
      (t) =>
        t.kind === 'draw' ||
        (t.kind === 'dimension' && !!edit && !!tools) ||
        ((t.kind === 'paint' || t.kind === 'pieces') && !!paint) ||
        (t.kind === 'bar' && !!reinforce),
    ),
  )

  const groups = [
    { label: 'Edit', ids: ['select', 'measure', 'dimension', 'offset'] },
    { label: 'Draw', ids: ['line', 'arc', 'bezier', 'guide'] },
    { label: 'Shapes', ids: ['rectangle', 'circle', 'polygon', 'border'] },
    { label: 'Glass', ids: ['pieces', 'paint', 'bar'] },
  ]
  const grouped = $derived(
    groups.map((group) => ({
      ...group,
      items: group.ids.flatMap((id) =>
        visibleTools.filter((t) => (t.kind === 'draw' ? t.id : t.kind) === id),
      ),
    })),
  )
  const variants = ['arc', 'circle', 'polygon', 'guide', 'offset']
  const offsetActive = $derived(tools?.activeId === 'offset' || tools?.activeId === 'inset')

  const measures = [
    ['Length', 'length'],
    ['Distance', 'distance'],
    ['Angle', 'angle'],
    ['Radius', 'radius'],
    ['Diameter', 'diameter'],
  ] as const
  function dimension(mode: 'Dimension' | (typeof measures)[number][0]) {
    paint?.setMode('off')
    reinforce?.setMode('off')
    tools?.prepareDimension()
    edit?.chooseDimension(mode)
  }
  function pick(tool: ToolItem): void {
    if (tool.kind === 'dimension') {
      dimension('Dimension')
      return
    }
    edit?.cancelDimension()
    if (tool.kind === 'draw') {
      paint?.setMode('off')
      reinforce?.setMode('off')
      if (tool.id === 'select') tools?.deactivate()
      else tools?.activate(tool.id)
      return
    }
    if (tool.kind === 'bar') {
      tools?.deactivate()
      paint?.setMode('off')
      reinforce?.setMode(reinforce.mode === 'draw' ? 'off' : 'draw')
      return
    }
    const mode = tool.kind === 'paint' ? 'paint' : 'select'
    tools?.deactivate()
    reinforce?.setMode('off')
    paint?.setMode(paint.mode === mode ? 'off' : mode)
  }

  // --- Snapping (F-012) ------------------------------------------------------
  const KIND_LABELS: Record<SnapKind, string> = {
    endpoint: 'Endpoint',
    intersection: 'Intersection',
    midpoint: 'Midpoint',
    center: 'Centre',
    quadrant: 'Quadrant',
    'on-curve': 'On curve',
    grid: 'Grid',
    angle: 'Angle',
  }

  // The spacing the canvas grid is drawing at right now. It is derived from zoom, so this is a
  // readout rather than a setting — but it is the question the "Grid" chip above raises, so it
  // belongs here rather than nowhere.
  const gridSpacing = $derived(formatLength(viewport.grid.minor, viewport.unit))

  // --- Symmetry (F-052) ------------------------------------------------------
  const SYMMETRY_MODES: { mode: SymmetryMode; glyph: string; title: string }[] = [
    { mode: 'none', glyph: '—', title: 'None' },
    { mode: 'mirror', glyph: '◧', title: 'Mirror (1 axis)' },
    { mode: 'double-mirror', glyph: '⊞', title: 'Double mirror (2 axes)' },
    { mode: 'radial', glyph: '✳', title: 'Radial (N-fold)' },
  ]

  const symMeta = $derived.by(() => {
    if (!symmetry?.active) return 'off'
    if (symmetry.setup.mode === 'radial') return `${symmetry.count}-fold`
    return symmetry.setup.mode === 'double-mirror' ? '2 axes' : '1 axis'
  })

  // The centre the axes pivot about, in the document's unit (the model stores mm). Seeded to the
  // panel centre; editable here until the on-canvas handle lands (run 2026-08-16-a, F-052).
  function showMm(mm: number): string {
    return String(Number(convertLength(mm, viewport.unit).toFixed(4)))
  }
  function setCenterAxis(axis: 'x' | 'y', text: string): void {
    // A number input reports `''` for anything it cannot parse (and while the box is empty), and
    // `Number('')` is 0 — so an empty read must not slide the centre to the origin mid-typing.
    if (!symmetry || text.trim() === '') return
    const n = Number(text)
    if (!Number.isFinite(n)) return
    const mm = toMillimetres(n, viewport.unit)
    const c = symmetry.center
    symmetry.setCenter(axis === 'x' ? vec2(mm, c.y) : vec2(c.x, mm))
  }

  // --- Tracing (F-051) ------------------------------------------------------
  // Top of the stack first (later layers draw on top).
  const referenceLayers = $derived(reference ? [...reference.layers].reverse() : [])
  // The opacity slider acts on the selected layer, falling back to the topmost one so there is
  // always something to drag once an image exists.
  const opacityTarget = $derived(reference?.selected ?? reference?.layers.at(-1) ?? null)
</script>

<div class="draw">
  {#if !editable}
    <section class="block">
      <span class="eyebrow">Tools</span>
      <span class="hint"> This shared panel is read-only. Edit a copy to change the design. </span>
      {#if onEnterDesign}
        <button class="ghost" onclick={onEnterDesign}>Back to the design view</button>
      {/if}
    </section>
  {:else}
    {#if part !== 'trace'}
      <!-- ── Tools ── -->
      <section class="block">
        <div class="palette" role="toolbar" aria-label="Tools">
          {#each grouped as group (group.label)}
            {#if group.items.length}
              <div class="tool-grid" role="group" aria-label={group.label}>
                <span class="group-label">{group.label}</span>
                {#each group.items as tool (tool.kind + tool.label)}
                  {@const Icon = tool.icon}
                  {@const isActive =
                    edit?.dimensionMode || edit?.draft
                      ? tool.kind === 'dimension'
                      : active === tool}
                  {@const name = tool.key ? `${tool.label} (${tool.key})` : tool.label}
                  {@const multi = tool.kind === 'dimension' || variants.includes(tool.id)}
                  <Tooltip
                    label={tool.kind === 'dimension'
                      ? name + ' · ' + tool.hint
                      : multi
                        ? name + ' · More options below'
                        : name}
                  >
                    <button
                      class="tool"
                      class:active={isActive}
                      aria-pressed={isActive}
                      aria-label={name}
                      onclick={() => pick(tool)}
                    >
                      {#if tool.kind === 'dimension'}
                        <ConstraintIcon name="length" size={19} />{:else}<Icon
                          size={17}
                          strokeWidth={1.7}
                        />{/if}
                      {#if multi}<span class="variant-mark" aria-hidden="true"
                          ><ChevronDown size={10} /></span
                        >{/if}
                      {#if tool.key}<span class="key" aria-hidden="true">{tool.key}</span>{/if}
                    </button>
                  </Tooltip>
                {/each}
              </div>
            {/if}
          {/each}
        </div>
        <div class="block-head">
          <strong class="row-label"
            >{active.id === 'polygon'
              ? 'Polygon sides'
              : (edit?.dimensionMode ?? (edit?.draft ? 'Dimension' : active.label))}</strong
          >
          {#if variants.includes(active.id)}<span class="meta">{active.key} · cycle options</span
            >{/if}
        </div>
        {#if edit?.dimensionMode}
          <div class="chips">
            {#each measures as [measure, symbol] (measure)}
              <button
                class="chip"
                class:on={edit.dimensionMode === measure}
                aria-pressed={edit.dimensionMode === measure}
                onclick={() => dimension(measure)}
                ><ConstraintIcon name={symbol} size={14} /> {measure}</button
              >
            {/each}
          </div>
        {/if}
        {#if offsetActive && tools}
          <div class="chips" role="group" aria-label="Offset selection">
            {#each OFFSET_MODES as mode (mode)}
              {@const on = tools.activeId === 'offset' && tools.offsetMode === mode}
              <button
                class="chip"
                class:on
                aria-pressed={on}
                onclick={() => tools?.chooseOffset(mode)}>{mode}</button
              >
            {/each}
            <button
              class="chip"
              class:on={tools.activeId === 'inset'}
              aria-pressed={tools.activeId === 'inset'}
              onclick={() => tools?.activate('inset')}>Panel inset</button
            >
          </div>
        {/if}
        {#if tools?.activeId === 'circle' || tools?.activeId === 'polygon'}
          {@const circle = tools.activeId === 'circle'}
          <div
            class="chips"
            role="group"
            aria-label={circle ? 'Circle construction' : 'Polygon sides'}
          >
            {#each circle ? ['Circle', 'Ellipse'] : POLYGON_SIDES as mode, index (mode)}
              {@const on = tools.variantIndex === index}
              <button
                class="chip"
                class:on
                aria-pressed={on}
                disabled={tools.active}
                onclick={() => tools?.chooseVariant(index)}>{mode}</button
              >
            {/each}
          </div>
        {/if}
        {#if tools?.activeId === 'inset' && tools.insetPlan}
          <label class="readout">
            <span class="row-label">Inset</span>
            <span class="field">
              <input
                aria-label="Inset distance"
                type="number"
                step="any"
                min="0"
                value={tools.insetMm === undefined ? '' : showMm(tools.insetMm)}
                oninput={(e) => {
                  if (tools)
                    tools.insetMm =
                      e.currentTarget.value === ''
                        ? undefined
                        : toMillimetres(e.currentTarget.valueAsNumber, viewport.unit)
                }}
              />
              <span class="unit">{viewport.unit}</span>
            </span>
          </label>
          {#if tools.insetPlan.error}
            <span class="hint" role="status">{tools.insetPlan.error}</span>
          {:else if tools.insetPlan.clearMm !== undefined}
            <span class="hint"
              >Minimum visible glass ≈ {formatLength(tools.insetPlan.clearMm, viewport.unit)}</span
            >
          {/if}
          <button
            class="ghost"
            disabled={!tools.insetPlan.drafts.length}
            onclick={() => tools?.addInset()}>Add inset</button
          >
        {:else if tools?.activeId === 'guide'}
          <div class="chips" role="group" aria-label="Guide construction">
            {#each GUIDE_MODES as mode, index (mode)}
              <button
                class="chip"
                class:on={tools.guideMode === mode}
                aria-pressed={tools.guideMode === mode}
                disabled={tools.active}
                onclick={() => tools?.chooseGuide(index)}
              >
                {mode.charAt(0).toUpperCase() + mode.slice(1)}
              </button>
            {/each}
          </div>
        {:else if tools?.activeId === 'arc'}
          <div class="chips" role="group" aria-label="Arc construction">
            {#each [false, true] as centre (centre)}
              <button
                class="chip"
                class:on={tools.centerArc === centre}
                aria-pressed={tools.centerArc === centre}
                disabled={tools.active}
                onclick={() => {
                  if (tools && tools.centerArc !== centre) tools.cycleConstruction()
                }}
              >
                {centre ? 'Centre first' : 'Three points'}
              </button>
            {/each}
          </div>
        {/if}
        <span class="hint" data-testid="tool-hint"
          >{edit?.dimensionHint ||
            (tools?.activeId === 'offset'
              ? tools.offsetHint
              : tools?.activeId === 'inset'
                ? 'Add a rectangular lead ring measured from the outer border or panel frame, centre to centre.'
                : tools?.activeId === 'circle' && tools.variantIndex === 1
                  ? 'Click the centre, then set both radii. Hold Shift for a circle.'
                  : tools?.activeId === 'guide' && tools.guideHint
                    ? tools.guideHint
                    : tools?.activeId === 'arc' && tools.centerArc
                      ? 'Click centre, start, then end direction. The start sets the radius.'
                      : active.hint)}</span
        >
      </section>

      <!-- ── Snapping ── -->
      {#if snap}
        <section class="block ruled">
          <div class="block-head">
            <span class="eyebrow">Snapping</span>
            <Switch label="Snapping" checked={snap.master} onchange={() => snap.toggleMaster()} />
          </div>
          <div class="chips">
            {#each SNAP_KINDS as kind (kind)}
              <button
                class="chip"
                class:on={snap.master && snap.toggles[kind]}
                disabled={!snap.master}
                aria-pressed={snap.toggles[kind]}
                onclick={() => snap.toggle(kind)}
              >
                {KIND_LABELS[kind]}
              </button>
            {/each}
          </div>
          <div class="readout">
            <span class="row-label">Grid spacing</span>
            <span class="value" data-testid="grid-spacing">{gridSpacing}</span>
          </div>
          <div class="block-head">
            <Switch
              label="Show guides"
              checked={viewport.guidesVisible}
              onchange={() => viewport.toggleGuides()}
            />
            {#if onClearGuides}
              <button class="link" onclick={() => onClearGuides?.()}>Clear all guides</button>
            {/if}
          </div>
        </section>
      {/if}

      <!-- ── Symmetry ── -->
      <section class="block ruled">
        <div class="block-head">
          <span class="eyebrow">Symmetry</span>
          <span class="meta">{symMeta}</span>
        </div>
        {#if symmetry}
          <div class="mode-grid" role="group" aria-label="Symmetry mode">
            {#each SYMMETRY_MODES as m (m.mode)}
              <button
                class="mode"
                class:active={symmetry.setup.mode === m.mode}
                aria-pressed={symmetry.setup.mode === m.mode}
                aria-label={m.title}
                title={m.title}
                onclick={() => symmetry.setMode(m.mode)}
              >
                <span aria-hidden="true">{m.glyph}</span>
              </button>
            {/each}
          </div>

          {#if symmetry.active}
            <div class="sunken">
              <label class="readout">
                <span class="row-label">Centre x</span>
                <span class="field">
                  <input
                    type="number"
                    step="1"
                    value={showMm(symmetry.center.x)}
                    oninput={(e) => setCenterAxis('x', e.currentTarget.value)}
                    aria-label="Symmetry centre x"
                  />
                  <span class="unit">{viewport.unit}</span>
                </span>
              </label>
              <label class="readout">
                <span class="row-label">Centre y</span>
                <span class="field">
                  <input
                    type="number"
                    step="1"
                    value={showMm(symmetry.center.y)}
                    oninput={(e) => setCenterAxis('y', e.currentTarget.value)}
                    aria-label="Symmetry centre y"
                  />
                  <span class="unit">{viewport.unit}</span>
                </span>
              </label>
              <label class="readout">
                <span class="row-label">Axis angle</span>
                <span class="field">
                  <input
                    type="number"
                    step="1"
                    value={Math.round(symmetry.angleDeg)}
                    oninput={(e) => symmetry.setAngleDeg(Number(e.currentTarget.value))}
                    aria-label="Symmetry axis angle in degrees"
                  />
                  <span class="unit">deg</span>
                </span>
              </label>
              {#if symmetry.setup.mode === 'radial'}
                <label class="readout">
                  <span class="row-label">Fold count</span>
                  <span class="field">
                    <input
                      type="number"
                      min="2"
                      step="1"
                      value={symmetry.count}
                      oninput={(e) => symmetry.setCount(Number(e.currentTarget.value))}
                      aria-label="Radial fold count"
                    />
                  </span>
                </label>
                <Switch
                  label="Add mirror"
                  checked={symmetry.setup.mirror}
                  onchange={(on) => symmetry.setMirror(on)}
                />
              {/if}
              <button class="ghost" onclick={() => symmetry.bake()}>Bake symmetry</button>
            </div>
          {/if}
          <span class="hint">
            Draw one sector and mirror it live across the panel. For a design with two symmetries —
            a mirrored border around a rotated centre — draw the first, bake it, then switch mode
            and draw the second.
          </span>
        {:else}
          <span class="hint">Coming with F-052</span>
        {/if}
      </section>
      {#if guidance}<div class="guidance">{@render guidance()}</div>{/if}
    {/if}
    {#if part !== 'draw'}
      <!-- ── Tracing ── -->
      <section class="block ruled">
        <div class="block-head">
          <span class="eyebrow">Tracing</span>
          {#if reference && onAddReference}
            <button class="add" onclick={onAddReference} disabled={reference.busy}>
              <ImagePlus size={13} strokeWidth={1.7} />
              <span>Add image</span>
            </button>
          {/if}
        </div>

        {#if !reference}
          <span class="hint">Reference image</span>
        {:else}
          {#if reference.error}
            <span class="error" role="alert">{reference.error}</span>
          {/if}
          {#if referenceLayers.length === 0}
            <span class="hint"
              >No reference images. Add a photo or scan, then calibrate a known length before
              tracing.</span
            >
          {:else}
            <div class="ref-rows">
              {#each referenceLayers as layer (layer.id)}
                <div class="ref-row" class:selected={reference.selectedId === layer.id}>
                  <button
                    class="ref-name"
                    onclick={() => reference.select(layer.id)}
                    title={layer.name}
                  >
                    <span class="thumb" aria-hidden="true"></span>
                    <span class="ref-text">
                      <span class="name">{layer.name}</span>
                      <span class="meta">
                        {Math.round(layer.opacity * 100)}%{layer.rectified
                          ? ' · rectified'
                          : ''}{layer.calibrated ? ' · calibrated' : ''}
                      </span>
                    </span>
                  </button>
                  <button
                    class="icon-btn"
                    aria-label={layer.visible ? 'Hide layer' : 'Show layer'}
                    aria-pressed={layer.visible}
                    onclick={() => reference.toggleVisible(layer.id)}
                  >
                    {#if layer.visible}<Eye size={14} strokeWidth={1.7} />{:else}<EyeOff
                        size={14}
                        strokeWidth={1.7}
                      />{/if}
                  </button>
                  <button
                    class="icon-btn"
                    aria-label={layer.locked ? 'Unlock layer' : 'Lock layer'}
                    aria-pressed={layer.locked}
                    onclick={() => reference.toggleLock(layer.id)}
                  >
                    {#if layer.locked}<Lock size={14} strokeWidth={1.7} />{:else}<Unlock
                        size={14}
                        strokeWidth={1.7}
                      />{/if}
                  </button>
                  <button
                    class="icon-btn"
                    aria-label="Move layer up"
                    onclick={() => reference.reorder(layer.id, 'up')}
                  >
                    <ChevronUp size={14} strokeWidth={1.7} />
                  </button>
                  <button
                    class="icon-btn"
                    aria-label="Move layer down"
                    onclick={() => reference.reorder(layer.id, 'down')}
                  >
                    <ChevronDown size={14} strokeWidth={1.7} />
                  </button>
                  <button
                    class="icon-btn danger"
                    aria-label="Remove layer"
                    onclick={() => reference.remove(layer.id)}
                  >
                    <Trash2 size={14} strokeWidth={1.7} />
                  </button>
                </div>
              {/each}
            </div>

            {#if opacityTarget}
              {@const target = opacityTarget}
              <input
                type="range"
                min="0"
                max="100"
                value={Math.round(target.opacity * 100)}
                aria-label="Reference opacity"
                oninput={(e) =>
                  reference.setOpacity(target.id, e.currentTarget.valueAsNumber / 100)}
              />
            {/if}
          {/if}
        {/if}
      </section>
    {/if}
  {/if}
</div>

<style>
  .draw {
    display: flex;
    flex-direction: column;
    gap: 18px;
    padding: 14px;
  }

  .block {
    display: flex;
    flex-direction: column;
    gap: 9px;
  }

  .block.ruled {
    padding-top: 16px;
    border-top: 1px solid var(--border-subtle);
  }

  .block-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .eyebrow {
    font: var(--text-eyebrow);
    text-transform: uppercase;
    letter-spacing: var(--tracking-eyebrow);
    color: var(--text-muted);
  }

  .meta {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--ink-500);
  }

  .hint {
    font: var(--text-caption);
    color: var(--ink-500);
  }

  .error {
    font: var(--text-caption);
    color: var(--ruby-600);
  }

  .palette {
    display: grid;
    gap: var(--space-2);
    padding-bottom: var(--space-3);
    border-bottom: 1px solid var(--border-subtle);
  }
  .tool-grid {
    display: grid;
    grid-template-columns: 46px repeat(4, minmax(0, 1fr));
    align-items: center;
    gap: 4px;
  }
  .group-label {
    font: 500 11px/1 var(--font-sans);
    color: var(--text-muted);
  }
  .variant-mark {
    position: absolute;
    left: 1px;
    bottom: 0;
    opacity: 0.75;
  }
  .guidance:not(:empty) {
    display: grid;
    gap: var(--space-2);
    padding-top: var(--space-3);
    border-top: 1px solid var(--border-subtle);
  }
  .guidance:empty {
    display: none;
  }
  .tool {
    width: 100%;
    position: relative;
    height: 38px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: var(--paper-50);
    color: var(--ink-700);
    cursor: pointer;
  }

  .tool:hover:not(.active) {
    background: var(--paper-100);
    color: var(--ink-900);
  }

  .tool.active {
    border-color: var(--ink-950);
    background: var(--ink-950);
    color: var(--paper-0);
  }

  .key {
    position: absolute;
    right: 3px;
    bottom: 2px;
    font: 600 8.5px/1 var(--font-mono);
    opacity: 0.55;
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .chip {
    padding: 4px 10px;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-full);
    background: var(--paper-0);
    color: var(--ink-700);
    font: 600 11.5px/1 var(--font-sans);
    cursor: pointer;
  }

  .chip.on {
    border-color: var(--ink-950);
    background: var(--ink-950);
    color: var(--paper-0);
  }

  .chip:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .readout {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .row-label {
    font: 500 12.5px/1 var(--font-sans);
    color: var(--ink-800);
  }

  .value {
    padding: 5px 10px;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-sm);
    background: var(--paper-50);
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--text-strong);
  }

  .field {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .field input {
    width: 68px;
    padding: 4px 8px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--paper-0);
    color: var(--ink-900);
    font-family: var(--font-mono);
    font-size: 12px;
    text-align: right;
  }

  .field .unit {
    font: var(--text-caption);
    color: var(--ink-500);
  }

  .mode-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 4px;
  }

  .mode {
    height: 34px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-sm);
    background: var(--paper-0);
    color: var(--ink-700);
    font-size: 15px;
    cursor: pointer;
  }

  .mode:hover:not(.active) {
    background: var(--paper-50);
  }

  .mode.active {
    border-color: var(--ink-950);
    background: var(--ink-950);
    color: var(--paper-0);
  }

  .sunken {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    background: var(--paper-50);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-sm);
  }

  .ghost {
    align-self: flex-start;
    padding: 5px 11px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-full);
    background: var(--paper-0);
    color: var(--ink-800);
    font: 600 11.5px/1 var(--font-sans);
    cursor: pointer;
  }

  .ghost:hover {
    background: var(--paper-100);
  }

  .link {
    background: none;
    border: none;
    padding: 0;
    color: var(--link);
    font: var(--text-caption);
    cursor: pointer;
    white-space: nowrap;
  }

  .link:hover {
    color: var(--link-hover);
    text-decoration: underline;
  }

  .add {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 8px;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-xs);
    background: var(--paper-0);
    color: var(--ink-800);
    font: 500 12px/1 var(--font-sans);
    cursor: pointer;
  }

  .add:hover:not(:disabled) {
    background: var(--paper-50);
  }

  .add:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .ref-rows {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .ref-row {
    display: flex;
    align-items: center;
    gap: 1px;
    padding: 5px 6px;
    border: 1px solid var(--cobalt-100);
    background: var(--cobalt-50);
    border-radius: var(--radius-sm);
  }

  .ref-row.selected {
    border-color: var(--cobalt-500);
  }

  .ref-name {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1;
    min-width: 0;
    padding: 0;
    border: none;
    background: transparent;
    text-align: left;
    cursor: pointer;
  }

  .thumb {
    width: 26px;
    height: 26px;
    flex: none;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-xs);
    background: repeating-linear-gradient(45deg, var(--paper-200) 0 6px, var(--paper-100) 6px 12px);
  }

  .ref-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .ref-text .name {
    font: 600 12.5px/1.2 var(--font-sans);
    color: var(--ink-900);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    flex: none;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--ink-600);
    border-radius: var(--radius-xs);
    cursor: pointer;
  }

  .icon-btn:hover {
    background: var(--paper-0);
    color: var(--ink-900);
  }

  .icon-btn.danger:hover {
    color: var(--ruby-600);
  }

  input[type='range'] {
    margin-inline: 0;
    min-width: 0;
    width: 100%;
    accent-color: var(--cobalt-500);
  }
</style>
