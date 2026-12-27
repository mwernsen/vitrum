<script lang="ts">
  import type { Snippet } from 'svelte'

  export type TooltipSide = 'top' | 'bottom' | 'left' | 'right'

  interface Props {
    label: string
    side?: TooltipSide
    children?: Snippet
  }

  let { label, side = 'top', children }: Props = $props()
  // Position in viewport coordinates so tips near a window edge stay readable.
  function anchor(node: HTMLElement) {
    const tip = node.querySelector<HTMLElement>('.tip')!
    function place() {
      const box = node.getBoundingClientRect()
      const { width, height } = tip.getBoundingClientRect()
      const horizontal = side === 'left' || side === 'right'
      const x = horizontal
        ? side === 'right'
          ? box.right + 7
          : box.left - width - 7
        : box.left + (box.width - width) / 2
      const y = horizontal
        ? box.top + (box.height - height) / 2
        : side === 'bottom'
          ? box.bottom + 7
          : box.top - height - 7
      tip.style.left = Math.max(6, Math.min(x, innerWidth - width - 6)) + 'px'
      tip.style.top = Math.max(6, Math.min(y, innerHeight - height - 6)) + 'px'
    }
    function show() {
      place()
      window.addEventListener('resize', place)
      window.addEventListener('scroll', place, true)
    }
    function hide() {
      if (node.matches(':hover, :has(:focus-visible)')) return
      stop()
    }
    function stop() {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
    node.addEventListener('pointerenter', show)
    node.addEventListener('focusin', show)
    node.addEventListener('pointerleave', hide)
    node.addEventListener('focusout', hide)
    return { destroy: stop }
  }
</script>

<span class="tooltip" data-side={side} use:anchor>
  {@render children?.()}
  <span class="tip" role="tooltip">{label}</span>
</span>

<style>
  .tooltip {
    position: relative;
    display: inline-flex;
  }

  .tip {
    position: fixed;
    left: 0;
    top: 0;
    width: max-content;
    max-width: min(320px, calc(100vw - 32px));
    overflow-wrap: anywhere;
    background: var(--ink-950);
    color: var(--text-inverse);
    font: var(--text-caption);
    padding: 5px 9px;
    border-radius: var(--radius-sm);

    z-index: 50;
    pointer-events: none;
    opacity: 0;
    visibility: hidden;
    transition: opacity var(--dur-fast) var(--ease-out);
  }

  /* Keyboard focus reveals the tip, but a *click* must not pin it: `:focus-within` kept the tip up
     after clicking an activity-rail button, since the button stays focused. `:focus-visible` is set
     for keyboard focus only, so tabbing still shows the tip and clicking leaves it to `:hover`. */
  .tooltip:hover .tip,
  .tooltip:has(:focus-visible) .tip {
    opacity: 1;
    visibility: visible;
  }
</style>
