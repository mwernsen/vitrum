<script lang="ts">
  import { onMount } from 'svelte'
  import { expandNetwork, pieceKey, schematic } from '@vitrum/core'
  import { optimizeDesign, patternCommand, inspectProject } from '@vitrum/drc'
  import {
    designSchema,
    planNetwork,
    editSchema,
    highlightSchema,
    planEdit,
  } from '@vitrum/automation'
  import {
    createEmptyProject,
    previewCommand,
    outputSegments,
    type Command,
    type Project,
  } from '@vitrum/model'
  import Button from '../components/Button.svelte'
  import type { DocumentController } from './controller.svelte'
  import type { AppHost } from './host'

  let {
    host,
    controller,
    active,
  }: { host: AppHost; controller: DocumentController; active: boolean } = $props()
  let dialog: HTMLDialogElement
  let tracing: string | undefined
  let exporting: string | undefined
  async function exportWorkshop(id: string, doc: Project) {
    if (exporting || !controller.workshop || !host.saveWorkshop)
      throw Error('Workshop export unavailable or busy.')
    exporting = id
    try {
      const bytes = await controller.workshop.archive()
      if (exporting !== id || !active || controller.doc !== doc)
        throw Error('Panel changed or export cancelled.')
      if (!(await host.saveWorkshop(bytes))) throw Error('Workshop export cancelled.')
      reply(id, { saved: true })
    } finally {
      if (exporting === id) exporting = undefined
    }
  }
  let snapshot: Project | undefined
  let revision = ''
  let pending = $state.raw<{
    id: string
    command: Command
    history?: 'undo' | 'redo'
    before: Project
    result?: object
    summary: string
    changed: boolean[]
    paths: string[]
    fills: { d: string; color: string }[]
    box: string
  } | null>(null)
  const reply = (id: string, data: unknown) => host.replyMcp?.(id, JSON.stringify(data))
  function finish(apply = false) {
    const proposal = pending
    if (!proposal) return
    pending = null
    dialog.close()
    if (!apply) return reply(proposal.id, { error: 'Edit declined or cancelled.' })
    if (!active || controller.readOnly || proposal.before !== controller.doc)
      return reply(proposal.id, { error: 'Panel changed. Inspect again.' })
    if (proposal.history) controller[proposal.history]()
    else {
      controller.execute(proposal.command)
      if (controller.constraintError)
        return reply(proposal.id, { error: controller.constraintError })
    }
    snapshot = controller.doc
    revision = crypto.randomUUID()
    reply(proposal.id, { applied: true, revision, ...proposal.result })
  }
  $effect(() => {
    if (pending && (!active || controller.doc !== pending.before || controller.readOnly)) finish()
  })

  onMount(() =>
    host.onMcp?.(async (id, data) => {
      if (data === null) {
        if (tracing === id) tracing = undefined
        if (exporting === id) exporting = undefined
        if (pending?.id === id) finish()
        return
      }
      try {
        if (!active) throw Error('Open a panel in Vitrum first.')
        const request = JSON.parse(data)
        const doc = controller.doc
        if (request.type === 'inspect') {
          if (snapshot !== doc) {
            snapshot = doc
            revision = crypto.randomUUID()
          }
          // Only send design data needed by the inspection tools. Omit photos, quotes and client details.
          const { settings, technique, segments, nodes, drc, reinforcements, symmetry } = doc
          const glasses = Object.fromEntries(
            Object.values(doc.glasses).map(
              ({ id, name, color, transparency, texture, thicknessMm }) => [
                id,
                { id, name, color, transparency, texture, thicknessMm },
              ],
            ),
          )
          return reply(id, {
            revision,
            readOnly: controller.readOnly,
            project: {
              ...createEmptyProject(),
              settings,
              technique,
              segments,
              nodes,
              drc,
              reinforcements,
              symmetry,
              glasses,
              assignments: controller.liveAssignments?.() ?? doc.assignments,
            },
          })
        }
        if (request.type === 'get_selection') return reply(id, controller.workshop?.selection())
        if (request.type === 'estimate_cost') return reply(id, controller.workshop?.estimate())
        if (request.type === 'highlight_pieces') {
          const { revision: expected, pieceIds } = highlightSchema.parse(request)
          if (expected !== revision || snapshot !== doc || !controller.workshop)
            throw Error('Refresh get_document first.')
          controller.workshop.highlight(pieceIds)
          return reply(id, { highlighted: pieceIds.length })
        }
        if (request.type === 'get_cut_list' || request.type === 'calculate_bom') {
          if (!controller.workshop) throw Error('Workshop report unavailable.')
          const { cutting, ...materials } = controller.workshop.report()
          return reply(id, request.type === 'get_cut_list' ? cutting : materials)
        }
        if (controller.readOnly || pending || tracing)
          throw Error('Panel is read-only or another review is pending.')
        if (snapshot !== doc || revision !== request.revision)
          throw Error('Panel changed. Call get_document again.')
        if (request.type === 'prepare_workshop') {
          void exportWorkshop(id, doc).catch((error) => reply(id, { error: String(error) }))
          return
        }
        let command: Command
        let summary: string
        let history: 'undo' | 'redo' | undefined
        let colors: Map<string, string> | undefined
        let affected: Set<string> | undefined
        let result: object | undefined
        let previewOnly = false
        if (['generate_from_image', 'apply_design', 'optimize_design'].includes(request.type)) {
          const design = designSchema.parse(request)
          previewOnly = design.previewOnly
          if (design.type === 'generate_from_image') {
            if (!controller.traceReference) throw Error('Tracing unavailable.')
            const { thresholdLuma, simplifyMm } = design
            tracing = id
            try {
              command = await controller.traceReference({
                ...(thresholdLuma !== undefined && { thresholdLuma }),
                ...(simplifyMm !== undefined && { simplifyMm }),
              })
              if (tracing !== id) return
              if (!active || controller.doc !== doc || controller.readOnly)
                throw Error('Panel changed during tracing.')
            } finally {
              if (tracing === id) tracing = undefined
            }
            summary = 'Trace reference image'
          } else if (design.type === 'apply_design') {
            const plan = planNetwork(doc, design)
            command = plan.command
            colors = plan.colors
            summary = plan.summary
          } else {
            const { command: fix, ...stats } = optimizeDesign(
              { ...doc, assignments: controller.liveAssignments?.() ?? doc.assignments },
              design.allowMerges,
            )
            if (!fix) return reply(id, { applied: false, ...stats })
            command = fix
            summary =
              'Weld ' +
              (stats.fixes - stats.merges) +
              ' junctions · merge ' +
              stats.merges +
              ' small pieces · ' +
              stats.after.error +
              ' errors, ' +
              stats.after.warning +
              ' warnings remaining'
            result = stats
          }
        } else if (request.type === 'generate_pattern') {
          command = patternCommand(doc, request.spec)
          const { kind, rows, columns, strength } = request.spec
          summary = `Add a ${rows} × ${columns} ${kind} pattern (strength ${strength}) to ${doc.settings.name}`
        } else {
          const edit = editSchema.parse(request)
          if (edit.type === 'undo' || edit.type === 'redo') {
            history = edit.type
            const step = controller.historyCommand(history)
            if (!step) throw Error('Nothing to ' + history)
            command = step
            summary =
              (history === 'undo' ? 'Undo' : 'Redo') + ' the last editor action · ' + step.kind
          } else if (edit.type === 'number_pieces') {
            if (!controller.workshop) throw Error('No active workshop.')
            command = controller.workshop.numbering()
            summary =
              'Renumber ' +
              controller.workshop.report().pieceCount +
              ' pieces using the ' +
              doc.numbering.scheme +
              ' scheme. Manual labels are kept.'
          } else {
            const detect =
              edit.type === 'unassign_glass' ? controller.liveDetection : controller.detect
            if (!detect) throw Error('Piece detection unavailable.')
            const plan = planEdit(doc, edit, detect, controller.resolveAssignments)
            command = plan.command
            summary = plan.summary
            colors = plan.colors
            affected = plan.affected
          }
        }
        const after = history ? command.apply(doc) : previewCommand(doc, command)
        const view =
          previewOnly ||
          request.type === 'generate_pattern' ||
          request.type === 'apply_design' ||
          request.type === 'generate_from_image'
            ? inspectProject(after)
            : undefined
        if (view) {
          const { counts } = view.check()
          result = { ...result, pieces: view.pieces.length, segments: view.segments.length, counts }
          if (previewOnly) return reply(id, { applied: false, ...result })
          summary += ' · ' + view.pieces.length + ' pieces'
          summary += ' · ' + counts.error + ' errors, ' + counts.warning + ' warnings'
        }
        const network = expandNetwork(outputSegments(after), after.symmetry)
        if (network.length > 2000) throw Error('Too many segments.')
        const scene = network.length ? schematic(network) : undefined
        const box = scene ? '0 0 ' + scene.width + ' ' + scene.height : '0 0 1 1'
        const original = new Map(controller.outputNetwork().map((s) => [s.id, s.geometry]))
        const changed = network.map(
          (s) => JSON.stringify(original.get(s.id)) !== JSON.stringify(s.geometry),
        )
        const fills =
          scene && (colors || affected)
            ? (view?.pieces ?? controller.detect().pieces).flatMap((piece) => {
                const color =
                  colors?.get(pieceKey(piece)) ??
                  (affected?.has(pieceKey(piece)) ? 'var(--cobalt-100)' : undefined)
                return color ? [{ d: scene.fillPath(piece), color }] : []
              })
            : []
        pending = {
          id,
          before: doc,
          command,
          history,
          result,
          summary,
          paths: scene?.paths ?? [],
          changed,
          fills,
          box,
        }
        dialog.showModal()
      } catch (error) {
        reply(id, { error: error instanceof Error ? error.message : 'Invalid request.' })
      }
    }),
  )
</script>

<dialog bind:this={dialog} aria-label="Review MCP edit" oncancel={() => finish()}>
  {#if pending}
    <strong>Review MCP edit</strong>
    <p>{pending.summary}</p>
    {#if pending.paths.length}
      <svg viewBox={pending.box} width="400" height="280" aria-label="Proposed panel">
        {#each pending.fills as fill, i (i)}<path
            d={fill.d}
            fill={fill.color}
            fill-rule="evenodd"
          />{/each}
        {#each pending.paths as d, i (i)}<path
            {d}
            fill="none"
            stroke={pending.changed[i] ? 'var(--text-link, #008f83)' : 'currentColor'}
            stroke-width={pending.changed[i] ? 3 : 1}
            vector-effect="non-scaling-stroke"
          />{/each}
      </svg>
    {/if}
    <div>
      <Button variant="secondary" onclick={() => finish()}>Decline</Button>
      <Button onclick={() => finish(true)}>Apply edit</Button>
    </div>
  {/if}
</dialog>

<style>
  dialog {
    background: var(--surface-page);
    color: var(--text-body);
    border: 0;
    border-radius: var(--radius-lg);
    padding: var(--space-6);
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 40%);
  }
  div {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
  }
</style>
