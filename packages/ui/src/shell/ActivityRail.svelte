<script lang="ts">
  import { sections, projectSections, type DockSection } from './dock'
  import { workspaces, type ViewMode } from './viewmode'
  interface Props {
    /** Which dock section is open. */
    view: ViewMode
    active: DockSection
    /** Select a dock section. */
    onSelect: (section: DockSection) => void
    /** Open design-rule violations (F-030) — the count badged on "Check". */
    attentionCount?: number
  }

  let { view, active, onSelect, attentionCount = 0 }: Props = $props()

  // Two digits is the honest ceiling for a rail badge; past that the count stops being scannable.
  const badge = $derived(attentionCount > 99 ? '99+' : String(attentionCount))
</script>

<nav class="rail" aria-label="Workspace sections">
  {#each [workspaces[view].tasks, projectSections] as group, index (group)}
    <div class="group" role="group" aria-label={index ? 'Project' : workspaces[view].label}>
      {#each group as id (id)}
        {@const item = sections[id]}
        {@const Icon = item.icon}
        <button
          class="rail-btn"
          class:active={id === active}
          aria-pressed={id === active}
          title={item.heading}
          aria-label={item.label}
          aria-describedby={id === 'check' && attentionCount ? 'check-badge' : undefined}
          onclick={() => onSelect(id)}
        >
          <span class="ic"
            ><Icon size={18} strokeWidth={1.6} />
            {#if id === 'check' && attentionCount > 0}<span
                class="badge"
                id="check-badge"
                data-testid="check-badge">{badge}</span
              >{/if}
          </span>
          <span class="label">{item.label}</span></button
        >
      {/each}
    </div>
  {/each}
</nav>

<style>
  .rail {
    grid-area: rail;
    overflow-y: auto;
    /* 66px is the whole rail, gutters and border included — the shell has no global border-box. */
    box-sizing: border-box;
    width: 66px;
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 2px;
    padding: 6px 6px 8px;
    background: var(--paper-100);
    border-right: 1px solid var(--border-subtle);
  }

  .rail-btn {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    width: 100%;
    padding: 8px 0 7px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--ink-600);
    cursor: pointer;
  }

  .rail-btn:hover:not(:disabled):not(.active) {
    background: var(--paper-200);
    color: var(--ink-900);
  }

  .rail-btn.active {
    background: var(--ink-950);
    color: var(--paper-0);
  }

  .rail-btn:disabled {
    color: var(--ink-500);
    cursor: not-allowed;
  }

  .ic {
    position: relative;
    display: inline-flex;
  }

  .label {
    font: 600 10px/1 var(--font-sans);
    letter-spacing: 0.01em;
  }

  .badge {
    position: absolute;
    top: -5px;
    right: -9px;
    min-width: 15px;
    height: 15px;
    padding: 0 4px;
    border-radius: var(--radius-full);
    background: var(--ruby-600);
    color: var(--paper-0);
    font: 700 9.5px/15px var(--font-mono);
    text-align: center;
  }

  .group {
    display: grid;
    gap: 2px;
  }
  .group + .group {
    border-top: 1px solid var(--border-strong);
    padding-top: var(--space-2);
    margin-top: var(--space-2);
  }
  @media (min-height: 490px) {
    .group:first-child {
      min-height: 162px;
      align-content: start;
    }
  }
</style>
