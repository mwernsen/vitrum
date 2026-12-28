<script lang="ts">
  import design from '../assets/editor-design.webp'
  import glass from '../assets/editor-glass.webp'
  import sunlight from '../assets/editor-sunlight.webp'
  import pattern from '../assets/editor-pattern.webp'
  const views = [
    {
      title: 'Design',
      src: design,
      alt: 'Curved rays and angular waves drawn on the Vitrum grid',
      body: 'Draw straight seams and curved rays. Move a joint and the pieces around it change shape together.',
    },
    {
      title: 'Glass preview',
      src: glass,
      alt: 'The textured sunset panel beside the glass palette',
      body: 'Try rippled, hammered or streaky glass. Import a photo of your own sheet to match what’s on your bench.',
    },
    {
      title: 'Sunlight',
      src: sunlight,
      alt: 'The same panel lit by the sun with location and time controls',
      body: 'Set the window orientation, location and time of day to explore how the light changes across the panel.',
    },
    {
      title: 'Pattern',
      src: pattern,
      alt: 'The numbered pattern and glass legend for Last light',
      body: 'Number each piece, group the pieces by glass and print the pattern at full size across ordinary sheets of paper.',
    },
  ]
  let current = $state(0)
  const view = $derived(views[current]!)
</script>

<section id="workflow">
  <div class="container">
    <p class="eyebrow">Inside Vitrum</p>
    <h2>One panel, four views</h2>
    <div role="group" aria-label="Editor view">
      {#each views as item, i (item.title)}
        <button aria-pressed={i === current} onclick={() => (current = i)}>{item.title}</button>
      {/each}
    </div>
    <p class="caption" aria-live="polite">{view.body}</p>
    <a
      href={view.src}
      target="_blank"
      rel="noreferrer"
      aria-label={'Open full-size ' + view.title + ' screenshot in a new tab'}
    >
      <img loading="lazy" src={view.src} alt={view.alt} width="2160" height="1362" />
    </a>
    <p class="sample">
      <a href="./last-light.vitrum" download>Download the Last light practice file ↓</a>
      <br />Open it in Vitrum to swap glass, move seams and print your own pattern.
    </p>
  </div>
</section>

<style>
  section {
    background: var(--surface-sunken);
    border-block: 1px solid var(--border-subtle);
    text-align: center;
    padding-block: clamp(48px, 6vw, 88px);
  }
  .eyebrow {
    font: var(--text-eyebrow);
    text-transform: uppercase;
    letter-spacing: var(--tracking-eyebrow);
    color: var(--action-accent);
    margin: 0 0 12px;
  }
  h2 {
    font: var(--text-h1);
    color: var(--text-strong);
    letter-spacing: var(--tracking-tight);
    margin: 0 0 28px;
  }
  [role='group'] {
    display: inline-flex;
    background: var(--paper-200);
    border-radius: 28px;
    padding: 4px;
    gap: 2px;
  }
  button {
    background: transparent;
    border: 0;
    font: 600 15px var(--font-sans);
    border-radius: 24px;
    padding: 11px 20px;
    cursor: pointer;
    color: var(--ink-600);
  }
  button:hover {
    color: var(--ink-950);
  }
  button[aria-pressed='true'] {
    background: white;
    color: var(--ink-950);
    box-shadow: var(--shadow-card);
  }
  .caption {
    max-width: 60ch;
    margin: 20px auto 32px;
    min-height: 3em;
    font: var(--text-body);
  }
  .sample {
    font: var(--text-small);
    margin: 24px auto 0;
  }
  .sample a {
    font-weight: 600;
    display: inline-block;
    margin-bottom: 6px;
  }
  .container > a {
    display: block;
    cursor: zoom-in;
  }
  img {
    display: block;
    width: 100%;
    height: auto;
    border-radius: 12px;
    box-shadow: 0 16px 48px -16px #28241938;
    border: 1px solid var(--border-subtle);
  }
  @media (max-width: 580px) {
    [role='group'] {
      display: grid;
      grid-template-columns: 1fr 1fr;
      border-radius: 20px;
    }
    button {
      padding: 10px 4px;
      font-size: 14px;
    }
    .caption {
      min-height: 5em;
    }
  }
</style>
