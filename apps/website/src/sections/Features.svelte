<script lang="ts">
  const features = [
    {
      title: 'Draw to scale',
      body: 'Start with a photo or a blank panel. Snap lines, arcs and curves into place using millimetres or inches.',
    },
    {
      title: 'Catch difficult cuts',
      body: 'Find tight curves, fragile points and gaps. Select a warning to see exactly where to adjust the pattern.',
    },
    {
      title: 'Choose your glass',
      body: 'Browse the glass catalogue or add your own sheets. See textures and colours side by side before you buy.',
    },
    {
      title: 'Plan each sheet',
      body: 'Arrange pieces on sheets of glass, check how much you need and estimate material costs.',
    },
    {
      title: 'Print at full size',
      body: 'Take a numbered cutting pattern, a full-size assembly drawing and a cutting list to the bench.',
    },
    {
      title: 'Work offline',
      body: 'Save editable files on your own computer. Open them in the workshop without an account or an internet connection.',
    },
  ]
</script>

<section id="features" class="container">
  <p class="eyebrow">Why Vitrum</p>
  <h2>From sketch to workbench</h2>
  <div class="grid">
    {#each features as feature (feature.title)}
      <article>
        <h3>{feature.title}</h3>
        <p>{feature.body}</p>
      </article>
    {/each}
  </div>
</section>

<style>
  section {
    padding-block: var(--space-24);
  }

  .eyebrow {
    margin: 0 0 var(--space-4);
    font: var(--text-eyebrow);
    letter-spacing: var(--tracking-eyebrow);
    text-transform: uppercase;
    color: var(--action-accent);
  }

  h2 {
    margin: 0 0 var(--space-12);
    font: var(--text-h1);
    letter-spacing: var(--tracking-tight);
    color: var(--text-strong);
    max-width: 22em;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-6);
  }

  article {
    border-top: 2px solid var(--border-subtle);
    padding-block: 20px;
  }

  h3 {
    margin: 0 0 var(--space-3);
    font: var(--text-h3);
    color: var(--text-strong);
  }

  article p {
    margin: 0;
    font: var(--text-body);
    color: var(--text-body);
  }

  @media (max-width: 900px) {
    .grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 640px) {
    .grid {
      grid-template-columns: 1fr;
    }
  }
</style>
