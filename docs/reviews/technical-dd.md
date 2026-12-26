# Vitrum technical due diligence

Reviewed commit `3e9457b` · Desktop 0.6.0 · [Customer journey](customer-journey.md)

**Release judgment.** Keep the beta label. Prioritize document integrity and cut geometry before expanding the toolset. The strongest engineering asset is the separation between geometry, project state, rules, sheet layout and print composition. The largest risks occur where those systems exchange results. A correct calculation can still reach the maker at the wrong revision or with the wrong meaning.

## Evidence and scope

The existing suite passed 1,544 tests across 180 files. Workspace type checks and lint passed. Three additional temporary Vitest probes reproduced two document bugs with the fake host and a readiness issue with the rendered component. The probes were removed after the run. The Electron build and all 41 desktop tests passed after retrying the Electron download. Canvas API warnings in jsdom also limit what the green suite says about rendering. No physical print, long-session profiling, independent security audit or customer observation was performed. Paths below are relative to the repository root.

## Release priorities

| Order | Failure mode                                                    | Evidence                                 | Consequence                                             |
| ----- | --------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------- |
| 1     | Save acknowledges newer changes than it wrote                   | Reproduced                               | A maker can close with unsaved edits and no warning     |
| 2     | Recovery loads a clean, pathless project                        | Reproduced                               | Replacing the document can clear the only recovery copy |
| 3     | Invalid cut geometry falls back to the design outline           | Code trace                               | A cutting file can carry the wrong dimensions           |
| 4     | Writes replace files directly and failures lack a consistent UI | Code trace                               | A failed write can damage the last good copy            |
| 5     | Readiness treats normal weight as a problem                     | Component reproduction and rule fixtures | An otherwise complete panel can stay at 3/4             |
| 6     | Nest results can outlive their inputs                           | Code trace                               | Stock totals can describe an older design               |

### 1. Save only the revision that was written

In `packages/ui/src/document/controller.svelte.ts:375–395`, both save methods pack before awaiting storage, then mark the current store clean and clear recovery. In a controller test, save one segment, add a second, start an in-place save, append a third before awaiting completion, then reopen the fake host's bytes. **Disk contained two segments, the editor contained three, and isDirty was false.** No artificially slow disk was necessary. The desktop close handler trusts that flag.

Capture document identity and revision after onBeforeSave. Serialize writes per destination, associate completion with that snapshot, and clear recovery only when it is covered by the successful write. A pending Save As must never rebind another project. Test edits, undo, switching documents, cancellation and overlapping saves with manually resolved promises. Require the third segment to survive a second save and reopen.

### 2. Treat recovery as a distinct document state

The probe called recover with a packed project and asserted isDirty. It returned false. The controller calls store.load, which explicitly clears dirty state (`packages/model/src/store.ts:103–110`). The existing recovery test at `packages/ui/src/document/controller.test.ts:134` checks name and path only. New and Open can then bypass the discard guard and clear recovery. Closing alone may leave the snapshot available.

Add a recovered state that prompts for Save As, keeps recovery until successful save or explicit discard, and survives cancellation. Test recovery → New, Open, library, close and a second crash. Handle a malformed recovery archive in `packages/ui/src/App.svelte:146–155` by preserving the bytes and offering normal startup. Also test intentional discard after autosave. The desktop Discard branch closes without clearing the snapshot (`apps/desktop/src/main/index.ts:143–160`).

### 3. Make every production outline accountable

`packages/ui/src/export/scene.ts:47–54` removes a degenerate inset. `packages/paper/src/dxf.ts:78` and `svg.ts:99,126` substitute the original ring. The print scene instead collects available cut paths by point count (`packages/ui/src/print/scene.ts:43–48`). The export dialog gives a generic error count when checks have run. It does not identify a substituted outline. An outer design boundary and a technique-adjusted cut are different dimensions.

The desktop [export test](../../apps/desktop/e2e/export.spec.ts) looks for the DXF version and CUT layer. The [print test](../../apps/desktop/e2e/print.spec.ts) parses page count and A4 dimensions. Both can pass when a particular piece has the wrong outline.

Give each piece a cut result with its ID, valid geometry or failure reason. Allow design previews. For cutting outputs require a valid contour for each included piece and list failures with a jump to the piece. Test one narrow sliver beside a valid piece, a hole, and the same panel in foil and came. Compare IDs, hole counts and measured bounds across PDF, SVG, DXF and the cut list. Include a physical 1:1 print and measure both axes across a tile seam.

### 4. Preserve the previous file on failure

`apps/desktop/src/main/index.ts:261–262,357–384` writes directly to the destination for Save, Save As and recovery. The autosaver catches failures but the controller supplies no error callback. Keyboard save in `packages/ui/src/App.svelte:98` discards the promise. A failed manual save and failed recovery need distinct, visible states.

Write to a unique sibling, flush, close and replace using platform-tested semantics. Preserve the original on failure. Serialize autosave writes and clears. Offer Retry and Save a copy, and show the last successful save time. Inject disk-full, permission loss and interruption between write and replacement. Reopen the prior file and verify embedded reference bytes. Test macOS, Windows and Linux separately.

### 5. Share one readiness calculation

`packages/drc/src/rules/structural.ts:510–534` normally emits panel weight as information. AppShell passes that count to the meter but excludes it from rail attention (`packages/ui/src/shell/AppShell.svelte:1185–1194`). ReadinessMeter.svelte:38–71 counts information while displaying only errors and warnings. Geometry also passes with a single closed piece even when a spur remains, a case already covered by controller.test.ts.

A rendered component probe with four pieces, checks run, one informational finding and zero other issues showed “Ready to cut 3 / 4” and “0 errors · 0 warnings Fix”. The existing 4/4 test omits the informational finding.

Use one derived summary for rail, meter and export. Distinguish incomplete geometry, actionable errors, warnings, waived findings and information. Keep weight visible. Test a fully assigned, numbered rectangle with only weight information, then add a dangling line and verify the affected step explains why it changed.

### 6. Tie sheet layouts to their inputs

AppShell.svelte:895–909 runs automatically on first entry. In `packages/ui/src/nest/controller.svelte.ts:120–148,193–238`, unassigned pieces are omitted, strategy reruns immediately, and sheet, rotation and spacing changes only patch settings. A run token handles superseded runs but does not establish that the current inputs still match. Manual reruns are reasonable for expensive layouts.

Track a fingerprint of piece geometry, labels, assignments and stock settings. Mark previous totals out of date immediately, reject obsolete worker results and show assigned, placed, unplaced and excluded counts. Test a glass reassignment during a run and a sheet resize after completion. Document whether raw piece rings are intentionally conservative for stock estimates.

## Engineering investment

- **Keep the pure packages.** Golden rule fixtures, a fake storage host and a worker boundary already make targeted regression tests inexpensive. Add one cross-package fixture with a reference image, curved seam, changed technique, missing glass and a waived warning. Carry it through save, reopen, checks and export.
- **Reduce coordination in AppShell.** The 1,474-line shell binds multiple views and output pipelines. Extract a revision-aware production summary first. Keep the existing rendering and geometry implementations until measurements justify change.
- **Measure before optimizing.** Benchmark 50, 250 and 1,000 pieces with curves and a large scan. Record p95 drag-to-paint, time until current checks appear, peak memory, autosave stalls and export duration. Compare cold open and repeated undo. No performance bottleneck was established in this review.
- **Release evidence.** Require the two persistence regressions, file failure injection, current-revision layout tests, a desktop smoke run and a measured print sample before describing a build as workshop-ready. Retain the sample PDF and its source file with the release.
