<script lang="ts">
  import ConstraintIcon from './ConstraintIcon.svelte'
  import { symbolFor } from '../tools/constraintSymbols'
  import { convertLength, toMillimetres, type LengthUnit } from '@vitrum/core'
  import { constraintKey, type Dimension } from '@vitrum/model'
  import X from 'lucide-svelte/icons/x'
  import type { EditController } from '../tools/edit.svelte'
  let {
    edit,
    unit,
    global = false,
    readonly = false,
  }: { edit: EditController; unit: LengthUnit; global?: boolean; readonly?: boolean } = $props()
  let expanded = $state(false)
  let hovered = $state<string | null>(null)
  let focused = $state<string | null>(null)
  let pinned = $state<string | null>(null)
  let editing = $state.raw<Dimension | null>(null)
  let adding = $state(false)
  const rows = $derived(global ? edit.allConstraints : edit.selectedConstraints)
  const groups = $derived([
    { title: 'Dimensions', items: rows.filter((r) => r.rule.kind === 'dimension') },
    { title: 'Constraints', items: rows.filter((r) => r.rule.kind !== 'dimension') },
  ])
  const available = $derived(edit.options.filter((o) => !o.enabled))
  const active = $derived(
    global && !expanded
      ? null
      : (rows.find((r) => r.id === (hovered ?? focused ?? pinned))?.id ?? null),
  )
  $effect(() => {
    edit.inspectedId = active
    return () => {
      edit.inspectedId = null
    }
  })
  function value(r: Dimension) {
    return r.measure === 'angle' ? r.value : convertLength(r.value, unit)
  }
  function suffix(r: Dimension) {
    return r.measure === 'angle' ? '°' : unit
  }
  function focus(input: HTMLInputElement) {
    input.focus()
    input.select()
  }
  function save(r: Dimension, n: number) {
    edit.saveDimension({ ...r, value: r.measure === 'angle' ? n : toMillimetres(n, unit) })
    editing = null
  }
</script>

{#snippet list()}
  {#each groups as group (group.title)}
    {#if group.items.length}
      <section aria-label={group.title}>
        <h3>{group.title}</h3>
        {#each group.items as row (row.id)}
          {@const r = row.rule}
          <div
            role="group"
            aria-label={row.label + ' · ' + row.detail}
            class="row"
            class:highlight={row.id === active}
            class:blocking={edit.blockers.includes(row.id)}
            onpointerenter={() => (hovered = row.id)}
            onpointerleave={() => (hovered = null)}
            onfocusin={() => (focused = row.id)}
            onfocusout={() => (focused = null)}
          >
            {#if r.kind === 'dimension' && r === editing && !readonly}
              <form
                onsubmit={(e) => {
                  e.preventDefault()
                  save(r, Number(new FormData(e.currentTarget).get('value')))
                }}
              >
                <label
                  >{row.label} ({suffix(r)})
                  <input
                    use:focus
                    name="value"
                    type="number"
                    step="any"
                    min="0.00001"
                    max={r.measure === 'angle' ? 179.99999 : undefined}
                    value={Number(value(r).toFixed(8))}
                    required
                    onkeydown={(e) => {
                      if (e.key === 'Escape') {
                        e.preventDefault()
                        e.stopPropagation()
                        editing = null
                      }
                    }}
                  />
                </label>
                <button type="submit">Apply</button>
                <button type="button" aria-label="Cancel edit" onclick={() => (editing = null)}
                  ><X size={14} /></button
                >
              </form>
            {:else}
              <button
                class="main"
                title={r.kind === 'dimension' && !readonly
                  ? 'Edit ' + row.label
                  : 'Highlight ' + row.detail}
                onclick={() => {
                  pinned = pinned === row.id ? null : row.id
                  if (r.kind === 'dimension' && !readonly) editing = r
                }}
              >
                <span class="rule-name"
                  ><ConstraintIcon name={symbolFor(r, row.lengthDimension)} />{row.label}</span
                >
                {#if r.kind === 'dimension'}<strong
                    >{Number(value(r).toFixed(unit === 'in' ? 4 : 2))} {suffix(r)}</strong
                  >{/if}
                <small>{row.detail}</small>
                {#if edit.blockers.includes(row.id)}<small class="reason">Blocks this edit</small>
                {:else if edit.mobility?.redundant.has(row.id)}<small
                    title="This rule adds no independent restriction at the current position. It may matter after moving other geometry."
                    >Locally redundant</small
                  >{/if}
              </button>
              {#if !readonly}
                <button
                  class="remove"
                  aria-label={'Remove ' + row.label}
                  title={'Remove ' + row.label + ' · ' + row.detail}
                  onclick={() => {
                    edit.constrain(r)
                    hovered = focused = pinned = null
                  }}><X size={15} /></button
                >
              {/if}
            {/if}
          </div>
        {/each}
      </section>
    {/if}
  {/each}
  {#if !global && !readonly && available.length}
    <button class="add" aria-expanded={adding} onclick={() => (adding = !adding)}
      >+ Add constraint</button
    >
    {#if adding}
      <div class="choices">
        {#each available as option (constraintKey(option.rule))}
          <button
            onclick={() => {
              edit.constrain(option.rule)
              adding = false
            }}><ConstraintIcon name={symbolFor(option.rule)} />{option.label}</button
          >
        {/each}
      </div>
    {/if}
  {/if}
{/snippet}

{#if !global && edit.remaining !== undefined}
  <p
    class="mobility"
    title="Independent ways the selected geometry can move at its current position"
  >
    {edit.remaining === 0
      ? 'Fully constrained'
      : edit.remaining === 1
        ? '1 degree of freedom'
        : edit.remaining + ' degrees of freedom'}
  </p>
  {#if edit.blockedHint}<p class="reason" role="status">{edit.blockedHint}</p>{/if}
{/if}
{#if global}
  {#if rows.length}
    <details bind:open={expanded}>
      <summary>Constraints &amp; dimensions ({rows.length})</summary>
      {#if expanded}{@render list()}{/if}
    </details>
  {/if}
{:else}
  {@render list()}
{/if}

<style>
  .mobility,
  .reason {
    font: var(--text-caption);
    margin: 4px 0;
    color: var(--text-muted);
  }
  .row.blocking {
    border-color: var(--ruby-600);
  }
  .reason,
  small.reason {
    color: var(--ruby-600);
  }
  details {
    border-top: 1px solid var(--border-subtle);
    padding-top: 12px;
  }
  summary,
  button {
    cursor: pointer;
    font: var(--text-caption);
    color: var(--ink-950);
  }
  summary {
    font-weight: 600;
  }
  section {
    display: grid;
    gap: 4px;
    min-width: 0;
  }
  h3 {
    margin: 10px 0 4px;
    font: var(--text-eyebrow);
    text-transform: uppercase;
    letter-spacing: var(--tracking-eyebrow);
    color: var(--text-muted);
  }
  .row,
  form {
    display: flex;
    align-items: center;
    min-width: 0;
  }
  .row {
    background: var(--paper-50);
    border-radius: var(--radius-md);
    border: 1px solid transparent;
  }
  .highlight {
    border-color: var(--cobalt-600);
  }
  button {
    border: 0;
    background: transparent;
    padding: 7px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .rule-name,
  .choices button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .main {
    flex: 1;
    display: grid;
    grid-template-columns: 1fr auto;
    text-align: left;
    gap: 3px;
    min-width: 0;
    font-weight: 600;
  }
  small {
    grid-column: 1/-1;
    color: var(--text-muted);
    font: var(--text-caption);
    overflow-wrap: anywhere;
  }
  strong {
    color: var(--cobalt-600);
    font: 500 12px var(--font-mono);
  }
  .remove {
    color: var(--text-muted);
    align-self: stretch;
  }
  .remove:hover {
    color: var(--ruby-600);
  }
  .add,
  .choices button {
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-md);
  }
  .add:hover,
  .choices button:hover {
    background: var(--paper-100);
  }
  .choices {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
  }
  form {
    padding: 6px;
    gap: 2px;
  }
  label {
    min-width: 0;
    font: var(--text-caption);
  }
  input {
    box-sizing: border-box;
    width: 100%;
    margin-top: 4px;
    border: 1px solid var(--border-subtle);
    padding: 4px;
    font: inherit;
  }
  form button[type='submit'] {
    color: var(--cobalt-600);
  }
</style>
