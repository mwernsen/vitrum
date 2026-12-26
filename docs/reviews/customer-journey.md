# Vitrum customer journey review

Reviewed commit `3e9457b` · [Technical due diligence](technical-dd.md)

**The most valuable first experience is a maker changing one seam and seeing two pieces, their numbers and the printed pattern agree.** Vitrum already has the tools to show that. A new customer has to assemble the demonstration themselves.

This is a walkthrough of the website and application source, including interface copy and existing tests. The friction described below is a hypothesis unless a specific behavior is identified. No maker interviews, conversion data, live desktop walkthrough or physical print measurements were available.

## Who is trying to do what?

| Maker                       | What they bring                                         | What convinces them                                               |
| --------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------- |
| First-time digital designer | A sketch or phone photo and a target size               | They can trace a shape, close it and fill it with glass           |
| Experienced hobbyist        | A preferred technique, actual sheets and a home printer | A numbered cutout matches a measured paper pattern                |
| Commission studio           | A client revision, material prices and an earlier quote | They can tell which pattern, quote and stock plan belong together |

Lead with the hobbyist journey. It exercises the distinctive drawing-to-print workflow. A studio needs stronger revision handling, and a beginner needs a smaller first task. These are proposed segments to validate.

## From discovery to the bench

### 1. Decide whether to install

The website's “Draw the lead lines. Everything else follows.” is a concrete promise. Free, local files and three desktop platforms answer important adoption questions. The direct download in Hero.svelte can bypass the first-launch cautions in Download.svelte. The workflow page also says the app validates structural integrity, which overstates what threshold-based rules establish.

Put the relevant first-launch note by the direct button. Prioritize signed distribution as adoption grows. Show a downloadable sample cartoon and its numbered cutting list beside a close-up of the same panel. Describe checks as flagging potential cutting and reinforcement problems. A prospective user should be able to inspect the output before installing.

### 2. Open the library for the first time

Returning makers get a thumbnail, readiness and Resume editing. A new maker gets “No panels yet. Start one from a blank cartoon.” Photo tracing appears after choosing New panel when supported. The first screen gives the least help to the person who knows the least about Vitrum.

Offer **Try a sample**, **Trace a photo** and **Start blank** in the empty library. Reuse an editable local six-piece design with a curved seam, two glass colors and one unassigned piece. Open it as a copy. Let experienced makers skip guidance. This tests demand for templates before building a catalog.

### 3. Get the first piece to behave like glass

The Draw dock and pointer hints explain individual tools. The conceptual hurdle is understanding why a visually enclosed region might not accept glass. “Geometry closes” currently passes when any piece exists. A good region beside an open seam can make that message misleading.

On the first successful closure, briefly highlight the new region and offer “Choose glass.” When a fill misses near an open boundary, offer “Show open ends” and zoom to a likely gap with its distance. Keep repairs reversible and explicit. In photo tracing, ask the maker to verify a known measurement before investing time tracing. Remove internal feature IDs such as “Reference underlay · F-051” from maker-facing copy.

### 4. Decide whether it can be cut

The four readiness steps are a useful way to jump into work. Today a routine weight estimate can leave the maker at **3/4 with 0 errors and 0 warnings**. The meter offers “Fix” for information the maker cannot meaningfully fix. The Check rail uses a different count.

Separate information from action. Show “No blocking issues · estimated weight 1.8 kg” for an illustrative clean case. For a real issue, name the piece, highlight its location, explain the consequence and suggest the next edit. After an edit, show what cleared. Keep warnings and waived findings inspectable. Avoid implying that completing four steps certifies a finished installation.

### 5. Buy stock and price the job

Nesting offers stock choices, rotation, spacing and unplaced-piece feedback. The quote panel already warns about unpriced glass. These are useful patterns to extend. A piece without glass is omitted from nesting input, and previous totals can remain visible after changes. A maker comparing sheet sizes may rely on a number from the previous choice.

Show a reconciliation line such as “18 pieces · 15 placed · 2 missing glass · 1 too large.” Link each exception to its piece. Mark results out of date as soon as inputs change. Distinguish estimated glass area, whole sheets required and quoted cost. Test a directional glass and an offcut with real makers before investing in more layout strategies.

### 6. Print, verify and cut

Tiled output already includes alignment marks, page labels, a map and an optional calibration ruler. The dialog still promises a 100 mm ruler after the checkbox is cleared (ExportDialog.svelte:318–343). More consequentially, a failed inset can yield an original design outline in vector output. A generic check count cannot tell the maker which pattern is affected.

Organize the decision around **Show a client**, **Assemble at full size** and **Cut individual pieces**. Keep file formats available within each choice. Show final physical size, technique, piece count, sheet count and scale together. Offer a one-page calibration print before the entire job. If an inset fails, name the affected piece and retain access to design previews. Never describe a substituted outline as cut-ready.

### 7. Return after a break or client revision

Resume editing and version history are strong starting points. The desktop close dialog offers Discard and Cancel. A maker who wants to save has to cancel, save and close again. Recovered work can look clean despite lacking a saved destination. A late save can also hide newer edits. These last two behaviors were reproduced in controller tests.

Offer **Save**, **Discard** and **Cancel**. Give a recovered project a persistent “Recovered · Save a copy” action. Show the last successful save time. Carry a short revision identifier onto the cartoon, cut list and quote so paper from two revisions can be separated at the bench.

## What to ship and how to tell if it worked

| Sequence | Intervention                                                                       | Observable result                                                                           |
| -------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| First    | Protect edits and recovery, prevent incorrect cut outlines, align readiness counts | No silent lost edit or substituted cut in regression scenarios. A clean sample reaches 4/4  |
| Next     | Empty-library sample, first closure feedback, locate open ends                     | A first-time maker colors a region and repairs a gap without coaching                       |
| Then     | Current stock totals, output choices, calibration page and revision labels         | A maker spots excluded pieces, verifies scale and picks matching documents after a revision |
| Later    | Larger template collection, deeper stock management or studio workflow             | Choose based on repeated unmet tasks in sessions                                            |

## Suggested moderated test

Recruit two makers from each segment for a first round. Use a disposable project and paper. Have one foil and one came example available. Do not explain the controls in advance.

1. From the landing page, decide whether the app can print a pattern at a requested size. Ask what they expect the checks to guarantee.
2. Start a 200 × 250 mm panel from a sketch. Create two adjacent pieces, assign glass and change their shared seam. Record time to first colored piece and any intervention.
3. Give them a panel with one small gap and a normal weight estimate. Ask what remains before cutting. Observe whether they can locate the gap and distinguish information from errors.
4. Change one glass assignment and sheet size. Ask how much stock to buy and which pieces the estimate includes.
5. Produce a full-size pattern, measure the ruler and a dimension crossing a tile seam, and match a piece to the cut list. Record actual millimetres and printer settings.
6. Reopen a recovered revision, save it and identify which paper set is current. Confirm the latest edit survives reopening.

Track unassisted completion, time, wrong decisions and confidence separately. A confident wrong cut or lost revision deserves immediate attention even once. Use the first six sessions to identify failure modes, not to estimate conversion rates. Keep observations local and consent-based to preserve the offline experience.

## Interface references

- [Landing page](../../apps/website/src/sections/Hero.svelte), [installation notes](../../apps/website/src/sections/Download.svelte) and [workflow claims](../../apps/website/src/sections/Workflow.svelte)
- [Library and resume](../../packages/ui/src/library/LibraryScreen.svelte), [panel creation](../../packages/ui/src/library/NewPanelDialog.svelte) and [drawing hints](../../packages/ui/src/shell/DrawPanel.svelte)
- [Readiness](../../packages/ui/src/shell/ReadinessMeter.svelte), [sheet planning](../../packages/ui/src/shell/NestPanel.svelte), [quote warnings](../../packages/ui/src/shell/QuotePanel.svelte) and [print options](../../packages/ui/src/export/ExportDialog.svelte)
