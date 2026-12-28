<script lang="ts">
  import { onMount } from 'svelte'
  import type { Glass } from '@vitrum/model'
  import { DEFAULT_BACKLIGHT } from '@vitrum/core'
  import { createGlassRenderer, type GlassRenderer } from '../render/glass-gl'
  import Button from '../components/Button.svelte'
  import Input from '../components/Input.svelte'
  import { downscaleImage } from './downscale'
  import { defaults, extract, type Surface } from './photoSurface'

  let { draft = $bindable(), busy = $bindable() }: { draft: Glass; busy: boolean } = $props()
  let picker: HTMLInputElement
  let source = $state<HTMLImageElement>()
  let previewUrl = $state('')
  let error = $state('')
  let zoom = $state(1),
    x = $state(50),
    y = $state(50)
  let canvas = $state<HTMLCanvasElement>()
  let renderer = $state.raw<GlassRenderer | null>(null)
  let height = $state<HTMLImageElement>()
  let active = true
  onMount(() => () => {
    active = false
    busy = false
    URL.revokeObjectURL(previewUrl)
  })
  const controls: [keyof Surface, string, number, number, number][] = [
    ['depth', 'Relief (mm)', 0, 3, 0.05],
    ['angle', 'Direction (°)', -180, 180, 1],
    ['distortion', 'Distortion', 0, 3, 0.05],
    ['gloss', 'Gloss', 0, 1, 0.01],
    ['transmission', 'Transmission', 0, 1, 0.01],
    ['bubbles', 'Bubble density', 0, 1, 0.01],
    ['size', 'Bubble radius (mm)', 0.1, 5, 0.1],
  ]
  function crop() {
    if (!source) return
    draft = {
      ...draft,
      swatch: extract(source, zoom, x, y),
      swatchWidthMm: Math.max(1, draft.swatchWidthMm ?? 150),
      swatchHeader: undefined,
      photoSurface: draft.photoSurface ?? { ...defaults },
    }
  }
  let pending = $state.raw<File>()
  function choose() {
    pending = picker.files?.[0]
    picker.value = ''
    busy = !!pending
    error = ''
  }
  async function load(relief: boolean) {
    const file = pending
    if (!file) return
    pending = undefined
    busy = true
    error = ''
    const url = URL.createObjectURL(file)
    try {
      if (!relief) {
        const swatch = await downscaleImage(file)
        if (active)
          draft = { ...draft, swatch, name: draft.name || file.name.replace(/\.[^.]+$/, '') }
        return
      }
      const img = new Image()
      img.src = url
      await img.decode()
      if (!active) return
      if (Math.min(img.width, img.height) < 16) throw Error()
      source = img
      previewUrl = url
      zoom = 1
      x = 50
      y = 50
      crop()
      draft = {
        ...draft,
        name: draft.name || file.name.replace(/\.[^.]+$/, ''),
        texture: 'smooth',
        color: draft.color === '#3a7bd5' ? '#eff5f3' : draft.color,
      }
    } catch {
      error = 'Could not read the photograph. Try a larger JPEG or PNG.'
    } finally {
      if (previewUrl !== url) URL.revokeObjectURL(url)
      if (active) busy = false
    }
  }
  $effect(() => {
    const url = draft.photoSurface && draft.swatch
    if (!url) return
    const img = new Image()
    img.onload = () => (height = img)
    img.src = url
    return () => {
      img.onload = null
    }
  })
  $effect(() => {
    if (!canvas) return
    const r = createGlassRenderer(canvas)
    renderer = r
    return () => r?.dispose()
  })
  $effect(() => {
    if (!renderer || !height || !draft.photoSurface) return
    const min = { x: 0, y: 0 },
      max = { x: 100, y: 100 }
    renderer.render(
      { scale: 2, offset: min },
      { width: 200, height: 200 },
      1.5,
      {
        pieces: [
          {
            ...draft,
            appearance: draft,
            swatchKey: 'draft',
            ring: [min, { x: 100, y: 0 }, max, { x: 0, y: 100 }],
            holeRings: [],
            bbox: { min, max },
            textureTransform: { rotationDeg: 0, offsetXmm: 0, offsetYmm: 0, scale: 1 },
          },
        ],
        cames: [],
        joints: [],
        backlight: DEFAULT_BACKLIGHT,
        solderFinish: 'silver',
      },
      () => height,
    )
  })
</script>

<input
  hidden
  type="file"
  accept="image/*"
  bind:this={picker}
  onchange={choose}
  aria-label="Glass photo"
/>
{#if !draft.swatch}
  {#if pending}
    <div class="choice">
      <strong>How should Vitrum use this photo?</strong>
      <span class="filename">{pending.name}</span>
      <Button size="sm" variant="secondary" onclick={() => load(true)}>Create surface relief</Button
      >
      <p>Estimate ridges and dips that catch the light. Choose the glass colour separately.</p>
      <Button size="sm" variant="secondary" onclick={() => load(false)}>Use as flat swatch</Button>
      <p>
        Use the photo’s light and dark detail or its backlit colours without adding raised texture.
      </p>
      <Button
        size="sm"
        variant="ghost"
        onclick={() => {
          pending = undefined
          busy = false
        }}>Discard photo</Button
      >
    </div>
  {:else}
    <Button size="sm" variant="secondary" disabled={busy} onclick={() => picker.click()}
      >{busy ? 'Reading photograph…' : 'Add photo'}</Button
    >
  {/if}
{:else if draft.photoSurface}
  <div class="surface">
    <div class="pair">
      <div>
        {#if source}
          <div
            class="crop"
            style:aspect-ratio={source.width + ' / ' + source.height}
            style:width={Math.min(200, (200 * source.width) / source.height) + 'px'}
            role="img"
            aria-label="Selected crop"
            style:background-image={'url(' + previewUrl + ')'}
            style:background-size={zoom * 100 + '% ' + zoom * 100 + '%'}
            style:background-position={x + '% ' + y + '%'}
          ></div>
        {:else}<img src={draft.swatch} alt="Saved height map" />{/if}
      </div>
      <canvas bind:this={canvas} aria-label="Backlit 100 mm sample"></canvas>
    </div>
    <p>
      {renderer ? 'Backlit preview · 100 mm wide' : 'WebGL preview unavailable'} · Relief is estimated
      from contrast. Only the height map is saved.
    </p>
    {#if source}
      <label
        >Crop zoom <input
          type="range"
          min="1"
          max="4"
          step=".1"
          value={zoom}
          oninput={(e) => {
            zoom = e.currentTarget.valueAsNumber
            crop()
          }}
        /></label
      >
      {#if zoom > 1}
        <label
          >Horizontal crop <input
            type="range"
            value={x}
            oninput={(e) => {
              x = e.currentTarget.valueAsNumber
              crop()
            }}
          /></label
        >
        <label
          >Vertical crop <input
            type="range"
            value={y}
            oninput={(e) => {
              y = e.currentTarget.valueAsNumber
              crop()
            }}
          /></label
        >
      {/if}
    {/if}
    <Input
      label="Cropped width (mm)"
      value={String(draft.swatchWidthMm ?? 150)}
      onchange={(v) => {
        if (Number.isFinite(+v) && +v >= 1) draft = { ...draft, swatchWidthMm: +v }
      }}
    />
    <p>Enter the real width of the selected area. The starting 150 mm is an estimate.</p>
    {#each controls as [key, title, min, max, step] (key)}
      <label
        >{title}<input
          type="range"
          {min}
          {max}
          {step}
          value={draft.photoSurface[key]}
          oninput={(e) =>
            (draft = {
              ...draft,
              photoSurface: { ...draft.photoSurface!, [key]: e.currentTarget.valueAsNumber },
            })}
        /><span>{draft.photoSurface[key]}</span></label
      >
    {/each}
    <Button
      size="sm"
      variant="secondary"
      onclick={() => {
        URL.revokeObjectURL(previewUrl)
        source = undefined
        draft = { ...draft, photoSurface: undefined, swatch: undefined, swatchWidthMm: undefined }
      }}>Remove relief</Button
    >
  </div>
{/if}
{#if error}<p role="alert">{error}</p>{/if}

<style>
  .choice {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
  }
  .filename {
    overflow-wrap: anywhere;
    text-align: left;
    color: var(--text-muted);
    font: var(--text-small);
  }
  .surface {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
  }
  .pair {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-2);
    align-items: center;
  }
  .crop {
    max-width: 100%;
    margin: auto;
    border-radius: 8px;
  }
  img,
  canvas {
    display: block;
    width: 100%;
    border-radius: 8px;
  }

  img {
    max-height: 200px;
    object-fit: contain;
  }
  label {
    display: grid;
    grid-template-columns: 9em minmax(0, 1fr) 3em;
    align-items: center;
    gap: var(--space-2);
    font: var(--text-small);
  }
  input {
    min-width: 0;
    width: 100%;
  }
  span {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  p {
    margin: 0;
    color: var(--text-muted);
    font: var(--text-small);
  }
</style>
