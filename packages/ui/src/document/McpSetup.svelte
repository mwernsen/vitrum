<script lang="ts">
  import { onMount } from 'svelte'
  import Check from 'lucide-svelte/icons/check'
  import ChevronRight from 'lucide-svelte/icons/chevron-right'
  import Copy from 'lucide-svelte/icons/copy'
  import Plug from 'lucide-svelte/icons/plug'
  import ShieldCheck from 'lucide-svelte/icons/shield-check'
  import Switch from '../components/Switch.svelte'
  import Button from '../components/Button.svelte'
  import Dialog from '../components/Dialog.svelte'
  import type { AppHost } from './host'

  let {
    host,
    open = $bindable(false),
    enabled = $bindable(false),
  }: { host: AppHost; open: boolean; enabled: boolean } = $props()
  let config = $state('')
  let error = $state('')
  let busy = $state(true)
  let checked = $state(false)
  let copied = $state(false)
  let expanded = $state(false)
  function close() {
    open = false
    copied = false
    expanded = false
  }
  async function refresh(next?: boolean) {
    if (!host.mcpSetup) return
    busy = true
    error = ''
    try {
      const state = await host.mcpSetup(next)
      enabled = state.enabled
      config = state.config
      error = state.error ?? ''
    } catch (e) {
      error = String(e)
    } finally {
      checked = enabled
      busy = false
    }
  }
  onMount(() => {
    void refresh()
    return host.onMcpOpen?.(() => (open = true))
  })
  async function copy() {
    try {
      error = ''
      await navigator.clipboard.writeText(config)
      copied = true
    } catch {
      expanded = true
      error = 'Select the configuration below and copy it manually.'
    }
  }
</script>

<Dialog {open} title="AI connection" width={540} onClose={close}>
  <div class="setup">
    <div class="session">
      <span class="plug"><Plug size={21} /></span>
      <div class="state">
        <strong>Local MCP server</strong>
        <p>Starts with Vitrum when enabled.</p>
      </div>
      <Switch
        ariaLabel="Local MCP server"
        label={enabled ? 'On' : 'Off'}
        bind:checked
        disabled={busy}
        onchange={refresh}
      />
    </div>

    <section>
      <h3>Connect your assistant</h3>
      <p>
        Add Vitrum as a local stdio server in your assistant’s MCP settings, then restart the
        assistant.
      </p>
      <div class="actions">
        <Button size="sm" variant="secondary" disabled={!config} onclick={copy}>
          {#if copied}<Check size={15} />{:else}<Copy size={15} />{/if}
          <span aria-live="polite">{copied ? 'Copied' : 'Copy configuration'}</span>
        </Button>
        <button
          class="toggle"
          aria-expanded={expanded}
          aria-controls="mcp-json"
          onclick={() => (expanded = !expanded)}
        >
          <ChevronRight size={15} />{expanded ? 'Hide JSON' : 'View JSON'}
        </button>
      </div>
      <textarea
        id="mcp-json"
        hidden={!expanded}
        readonly
        aria-label="MCP configuration"
        rows="7"
        wrap="off"
        value={config}></textarea>
      {#if error}<p role="alert">{error}</p>{/if}
    </section>

    <aside>
      <ShieldCheck size={18} />
      <p>
        Local apps running as you can read unsaved work and costs. Your assistant may share them
        with its provider. You approve every edit.
      </p>
    </aside>
  </div>
</Dialog>

<style>
  .setup,
  section {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }
  .setup {
    gap: var(--space-5);
  }
  section {
    gap: var(--space-2);
  }
  .session,
  .actions,
  .toggle,
  aside {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .session,
  .actions {
    flex-wrap: wrap;
    gap: var(--space-3);
  }
  .session {
    border-bottom: 1px solid var(--border-subtle);
    padding-bottom: var(--space-5);
  }
  .plug {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    background: var(--cobalt-50);
    color: var(--cobalt-600);
    border-radius: var(--radius-md);
  }
  .state {
    flex: 1 0 180px;
  }
  strong {
    font: var(--text-small);
    font-weight: 600;
    color: var(--text-strong);
  }

  p,
  h3 {
    margin: 0;
  }
  h3 {
    font: var(--text-h4);
    letter-spacing: var(--tracking-tight);
  }
  p {
    font: var(--text-small);
    color: var(--ink-600);
  }
  .state p,
  aside p {
    font: var(--text-caption);
    font-weight: 400;
    margin-top: var(--space-1);
  }
  .actions {
    margin-top: var(--space-2);
  }
  .toggle {
    border: 0;
    background: transparent;
    color: var(--link);
    cursor: pointer;
    font: var(--text-small);
    font-weight: 600;
    gap: var(--space-1);
    padding: var(--space-1);
  }
  .toggle:hover {
    color: var(--link-hover);
    text-decoration: underline;
  }
  .toggle[aria-expanded='true'] :global(svg) {
    transform: rotate(90deg);
  }
  textarea {
    box-sizing: border-box;
    width: 100%;
    padding: var(--space-3);
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-md);
    background: var(--paper-50);
    font: 400 12px/1.5 var(--font-mono);
    color: var(--ink-800);
    resize: none;
    margin-bottom: var(--space-2);
  }
  aside {
    align-items: flex-start;
    border: 0;
    border-radius: var(--radius-md);
    padding: var(--space-3);
    background: var(--paper-100);
    line-height: 1;
  }
  aside :global(svg) {
    flex: none;
    color: var(--ink-600);
  }
  [role='alert'] {
    color: var(--danger-600);
  }
</style>
