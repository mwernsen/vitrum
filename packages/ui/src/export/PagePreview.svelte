<script lang="ts">
  import { MM_PER_PT, type DrawOp, type PdfDoc } from '@vitrum/paper'

  let { document }: { document: PdfDoc } = $props()
  const id = $props.id()
  let index = $state(0)
  const page = $derived(document.pages[index]!)
  function path(points: readonly { x: number; y: number }[]) {
    return 'M' + points.map((p) => p.x + ',' + p.y).join('L')
  }
</script>

{#snippet draw(ops: readonly DrawOp[], prefix: string)}
  {#each ops as op, i (i)}
    {@const key = prefix + '-' + i}
    {#if op.kind === 'group'}
      {#if op.clip}
        <clipPath id={key}
          ><rect x={op.clip.x} y={op.clip.y} width={op.clip.w} height={op.clip.h} /></clipPath
        >
      {/if}
      <g clip-path={op.clip ? 'url(#' + key + ')' : undefined}>{@render draw(op.ops, key)}</g>
    {:else if op.kind === 'text'}
      <text
        x={op.at.x}
        y={op.at.y}
        font-size={op.sizePt * MM_PER_PT}
        font-family={op.font === 'mono' ? 'Courier, monospace' : 'Helvetica, Arial, sans-serif'}
        font-weight={op.bold ? 700 : 400}
        fill={op.color}
        text-anchor={op.align === 'center' ? 'middle' : op.align === 'right' ? 'end' : 'start'}
        dominant-baseline={op.baseline === 'top'
          ? 'hanging'
          : op.baseline === 'middle'
            ? 'central'
            : 'alphabetic'}>{op.text}</text
      >
    {:else if op.kind !== 'image'}
      <g
        stroke={op.stroke?.color ?? 'none'}
        stroke-width={op.stroke?.widthMm}
        stroke-dasharray={op.stroke?.dashMm?.join(' ')}
        fill={op.kind === 'polyline' ? 'none' : (op.fill?.color ?? 'none')}
      >
        {#if op.kind === 'rect'}
          <rect x={op.rect.x} y={op.rect.y} width={op.rect.w} height={op.rect.h} />
        {:else if op.kind === 'circle'}
          <circle cx={op.center.x} cy={op.center.y} r={op.radiusMm} />
        {:else if op.kind === 'polyline'}
          <path d={path(op.points) + (op.close ? 'Z' : '')} />
        {:else}
          <path
            d={[op.ring, ...(op.holes ?? [])].map((r) => path(r) + 'Z').join('')}
            fill-rule={op.fill?.evenOdd ? 'evenodd' : 'nonzero'}
          />
        {/if}
      </g>
    {/if}
  {/each}
{/snippet}

<div class="preview">
  <div class="sheet">
    <svg
      role="img"
      aria-label={'Print preview ' + page.label}
      viewBox={'0 0 ' + page.widthMm + ' ' + page.heightMm}
      style:aspect-ratio={page.widthMm / page.heightMm}
    >
      {@render draw(page.ops, id)}
    </svg>
  </div>
  <div class="pager">
    <button aria-label="Previous page" disabled={index === 0} onclick={() => index--}>‹</button>
    <span aria-live="polite">{page.label} · {index + 1} of {document.pages.length}</span>
    <button
      aria-label="Next page"
      disabled={index === document.pages.length - 1}
      onclick={() => index++}>›</button
    >
  </div>
</div>

<style>
  .preview {
    background: var(--surface-sunken);
    border-radius: var(--radius-md);
    padding: var(--space-4);
    min-width: 0;
  }
  .sheet {
    height: clamp(230px, 48vh, 480px);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  svg {
    width: auto;
    height: auto;
    max-height: 100%;
    max-width: 100%;
    background: white;
    box-shadow: 0 2px 9px rgb(0 0 0 / 14%);
  }
  .pager {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    margin-top: var(--space-3);
    font: var(--text-small);
  }
  button {
    border: 0;
    background: var(--paper-0);
    border-radius: 50%;
    width: 28px;
    height: 28px;
    cursor: pointer;
    font-size: 18px;
    color: inherit;
  }
  button:disabled {
    opacity: 0.35;
    cursor: default;
  }
</style>
