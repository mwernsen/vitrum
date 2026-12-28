<script lang="ts">
  import { Badge } from '@vitrum/ui/components'

  import sunset from '../assets/sunset.webp'
  import moonrise from '../assets/moonrise.webp'
  import Cta from '../lib/Cta.svelte'
  const palettes = [
    {
      name: 'Sunset',
      src: sunset,
      colors: ['#e24b50', '#ffbd49', '#269f9e'],
      description: 'Amber sunset over waves of turquoise and deep blue glass',
    },
    {
      name: 'Moonrise',
      src: moonrise,
      colors: ['#403d8f', '#8ccfdb', '#cb9fdf'],
      description: 'A pale moon above violet waves under a blue glass sky',
    },
  ]
  let selected = $state(0)
  const palette = $derived(palettes[selected]!)
  import { initRelease, releaseState } from '../release.svelte'
  import { downloadHref, PLATFORM_LABELS } from '../releases'

  initRelease()

  const platform = $derived(releaseState.platform)
  const href = $derived(downloadHref(releaseState.release, platform))
  // Until the lookup settles, or on a platform we ship nothing for, the button
  // stays honest and sends people to the picker below rather than a guess.
  const isDirect = $derived(
    releaseState.settled && releaseState.release !== null && platform !== null,
  )
  // Only name the platform when the button really is that file; otherwise it just
  // scrolls to the picker and a specific promise would be a lie.
  const label = $derived(
    isDirect && platform ? `Download for ${PLATFORM_LABELS[platform]}` : 'Download for free',
  )
</script>

<section class="hero container">
  <div class="copy">
    <div class="eyebrow-row">
      <p class="eyebrow">Stained glass design software</p>
      <Badge tone="neutral">Beta</Badge>
    </div>
    <h1>See your glass<br />in a new light.</h1>
    <p class="sub">
      Draw a panel, try different glass and see how sunlight passes through it. Vitrum turns your
      design into numbered pieces and a full-size pattern you can print at home.
    </p>
    <div class="actions">
      <Cta href={isDirect ? href : '#download'} variant="accent" size="lg">{label}</Cta>
      <Cta href="#workflow" variant="secondary" size="lg">See the editor ↓</Cta>
    </div>
    <p class="fine">
      {#if isDirect}
        Version {releaseState.release?.version} · free ·
        <a href="#download">Other platforms and install notes</a>
        <br />
        {#if platform?.startsWith('mac')}This beta is ad-hoc signed. macOS may ask you to approve
          Vitrum in Privacy &amp; Security.
        {:else if platform === 'windows'}This beta installer is unsigned. Windows may show a
          SmartScreen warning.
        {:else}Choose the package for your Linux distribution.{/if}
      {:else}
        Free for macOS, Windows and Linux. No account needed.
      {/if}
    </p>
  </div>
  <figure>
    <img
      src={palette.src}
      width="1544"
      height="1612"
      fetchpriority="high"
      alt={palette.description}
    />
    <figcaption>
      <span>Last light · 66 pieces</span>
      <div role="group" aria-label="Glass palette">
        {#each palettes as option, i (option.name)}
          <button aria-pressed={i === selected} onclick={() => (selected = i)}>
            <span class="swatches" aria-hidden="true"
              >{#each option.colors as color (color)}<i style:background={color}></i>{/each}</span
            >
            {option.name}
          </button>
        {/each}
      </div>
    </figcaption>
  </figure>
</section>

<style>
  .hero {
    display: grid;
    grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
    align-items: center;
    gap: var(--space-16);
    padding-block: var(--space-16);
  }

  .eyebrow-row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin-bottom: var(--space-4);
  }

  .eyebrow {
    margin: 0;
    font: var(--text-eyebrow);
    letter-spacing: var(--tracking-eyebrow);
    text-transform: uppercase;
    color: var(--action-accent);
  }

  h1 {
    margin: 0 0 var(--space-6);
    font: 800 clamp(44px, 5.3vw, 72px)/1.01 var(--font-sans);
    letter-spacing: -0.058em;
    color: var(--text-strong);
  }

  .sub {
    margin: 0 0 var(--space-8);
    font: var(--text-body-lg);
    color: var(--text-body);
    max-width: 34em;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }

  .actions :global(.cta[data-size='lg']) {
    padding-inline: 18px;
    font-size: 15px;
  }
  .fine {
    margin: var(--space-5) 0 0;
    font: var(--text-small);
    color: var(--text-muted);
  }

  figure {
    margin: 0;
    background: var(--ink-800);
    border-radius: 20px;
    overflow: hidden;
    box-shadow: var(--shadow-pop);
  }
  img {
    display: block;
    width: 100%;
    height: auto;
    aspect-ratio: 1.13;
    object-fit: cover;
  }
  figcaption {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 12px 20px 18px;
    font: var(--text-small);
    color: var(--paper-200);
    background: var(--ink-800);
  }
  [role='group'] {
    display: flex;
    gap: 3px;
    padding: 3px;
    background: var(--ink-900);
    border-radius: 30px;
  }
  button {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 10px 13px;
    border-radius: 24px;
    border: 0;
    background: transparent;
    color: var(--paper-300);
    cursor: pointer;
    font: 600 13px var(--font-sans);
  }
  button:hover {
    color: var(--paper-0);
  }
  button[aria-pressed='true'] {
    background: var(--paper-0);
    color: var(--ink-950);
  }
  .swatches {
    display: flex;
    padding-left: 4px;
  }
  i {
    width: 11px;
    height: 11px;
    border-radius: 50%;
    margin-left: -4px;
  }
  @media (max-width: 1000px) {
    .hero {
      gap: 32px;
    }
    figcaption {
      justify-content: center;
    }
    figcaption > span {
      display: none;
    }
  }
  @media (max-width: 800px) {
    .hero {
      grid-template-columns: 1fr;
      padding-block: 40px;
      max-width: 640px;
    }
    h1 {
      font-size: clamp(39px, 9vw, 62px);
    }
  }
  @media (max-width: 480px) {
    .actions :global(.cta) {
      width: 100%;
      justify-content: center;
    }
    figcaption {
      padding: 10px 4px 14px;
    }
    button {
      padding: 9px;
    }
  }
</style>
