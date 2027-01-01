# Connect an AI assistant to Vitrum

Vitrum includes an optional **Model Context Protocol (MCP) server**. An assistant
can inspect the open panel, propose editable linework, compare layouts and prepare
workshop files. You can use Vitrum normally with the connection off.

## Live editor

Use a desktop build that has **AI connection** in the library sidebar. The server
is included in that build. You need an assistant that can launch a **local stdio**
MCP server on the same computer. No separate Node installation or API key is needed
for Vitrum.

1. Open **AI connection** in the library or **Help → AI connection (MCP)** in the editor.
2. Turn on **Local MCP server**, then **Copy configuration**. Use **View JSON** to inspect the settings before copying.
3. In your assistant’s MCP settings, add a local server named `vitrum`.
   - **JSON configuration** — if you are starting fresh, paste the whole configuration.
     If you already have an `mcpServers` object, merge only its new `vitrum` entry.
   - **Separate fields** — use the copied `command` as the executable. Enter each item
     of `args` as a separate argument in order, preserving spaces inside file paths.
     Under environment variables set `ELECTRON_RUN_AS_NODE` to the string `1`.
     Leave the server URL empty.
4. Save the settings and restart or reconnect the client. Open a panel in Vitrum.
   Ask **“Use Vitrum to tell me this panel’s dimensions and piece count.”**
   Check that the answer matches the open panel.

Keep Vitrum open while you work. Vitrum remembers your choice and starts the server
when you reopen the app. Recopy the configuration if you move or reinstall the app at another path.

### What gets shared

While enabled, the assistant can read the **current editor panel**, including
unsaved geometry, selections, glass assignments, material requirements and cost
totals. Opening a different panel changes what the assistant can see. The live
snapshot omits embedded photos, glass swatches and quote client details.
Design readings and temporary highlights do not prompt for approval.

The connection uses a local socket or named pipe. Other programs running as your
user can access the connection. The AI client may send results to its provider.
Only enable access for work you are comfortable sharing. Turn **Local MCP server** off to disconnect and keep it off on future launches. Closing Vitrum disconnects clients until the app reopens.

### Try a design

Start a blank panel with real dimensions. Try these prompts in order.

1. “Preview a 4-row, 5-column brick pattern. Compare several staggers, keep the
   piece count fixed and explain any remaining design warnings.”
2. “Propose the best layout for review.” Check the schematic in Vitrum and select
   **Apply edit** or **Decline**. Each approved batch is one undo step.
3. “Show me the available glass. Suggest a two-colour palette and preview it
   before applying it.”
4. “Check cuttability, highlight the affected pieces and tell me which glass
   still needs a price.”
5. “Number the pieces, list the glass I need and prepare the workshop ZIP.”

You can also ask for a **fan** or **chevron**. Patterns use 2–10 rows and columns.
Strength (0.1–0.8) controls the stagger, taper or seam offset. Optimisation compares
the requested strength with up to four alternatives. It ranks fewer design errors
first, then fewer warnings, then a larger smallest piece. It preserves dimensions
and piece count. A winning pattern can still have problems. Review the checks
before making a cut.

### Workshop files

Review unassigned glass and prices first. Estimates depend on the panel’s price
book, waste factors and labour settings. The workshop export needs closed,
numbered pieces with valid cut contours. It uses the editor’s print settings
(A4 portrait by default). Choose paper and margins in **Export** before requesting
the ZIP. Vitrum asks you where to save it. Cancelling leaves no new archive.

| File                           | Use                                                                |
| ------------------------------ | ------------------------------------------------------------------ |
| `calibration.pdf`              | Print at 100% and measure the ruler before printing the templates. |
| `cartoon.pdf`                  | Full-size tiled design                                             |
| `assembly.pdf`                 | Assembly frame and lead lines                                      |
| `cut.pdf`                      | Technique-adjusted piece outlines                                  |
| `cut-list.pdf`, `cut-list.csv` | Cutting list and bill of materials                                 |

Saving the design itself remains under your control.

### Troubleshooting

- **No tools appear** — verify the assistant supports local stdio, check the executable,
  arguments and environment, then restart the client. A remote URL alone will not work.
- **No active panel** — leave the library and open or create a panel.
- **Panel changed** — ask the assistant to inspect the panel again. The editor rejects
  proposals based on older revisions. A pending review expires after about 55 seconds.
- **Pattern refused** — open a blank sized panel with symmetry off. Construction guides
  can stay. Existing output geometry is preserved.
- **Shared panel** — use Vitrum’s **Edit a copy** before editing a read-only panel.
- **Large designs** — inspection supports up to 2,000 expanded output segments.
  Workshop exports support up to 200 tiles per template.
- **Only four tools appear** — you are using saved-file mode. Use the configuration
  from the desktop dialog for the live editor.

## Tool reference

| Purpose  | Tools                                                                                                          |
| -------- | -------------------------------------------------------------------------------------------------------------- |
| Inspect  | `get_document`, `get_network`, `get_pieces`, `get_selection`, `list_glass`                                     |
| Review   | `render_preview`, `run_checks`, `preview_changes`, `highlight_pieces`                                          |
| Batch    | `generate_from_image`, `apply_design`, `optimize_design`                                                       |
| Design   | `create_panel`, `generate_pattern`, `draw_lines`, `draw_curve`, `move_vertex`, `split_piece`, `apply_symmetry` |
| Finish   | `assign_glass`, `unassign_glass`, `apply_palette`, `number_pieces`, `undo`, `redo`                             |
| Workshop | `get_cut_list`, `calculate_bom`, `estimate_cost`, `prepare_workshop`                                           |

Use the revision from `get_document` for edits. Refresh it and any piece IDs
after a change. Coordinates are in millimetres. `create_panel` configures an
empty editor panel. `generate_pattern` defaults to preview and only proposes
an edit when `review` is true. `preview_changes` simulates geometry or glass
commands. The PNG is a schematic with base colours and fixed-width lines.
History operations include manual edits and require review in Vitrum.

`unassign_glass` is live-only. Pass the current `revision` and 1–100 explicit
`pieceIds` from `get_selection` or `get_pieces`. Vitrum highlights the affected
pieces for approval; decline or cancellation leaves the panel unchanged. One
approved operation is one undo step. Symmetry replicas route to their source,
and stale replica assignments are cleared. If a split or reshaped piece would
still inherit glass from a vanished ancestor, the operation is rejected without
changing any piece; it never clears that shared ancestor. `preview_changes`
cannot simulate this live inheritance; use the editor review instead.

### Working with a whole design

Call `get_document` once. Pass its revision to the tools below. Each proposes
one reviewable, undoable edit and returns compact counts. Use the revision in
the approval response for the next edit. Set `previewOnly: true` to check a
proposal without applying it. Use `get_network` only if you need coordinates.

- For `generate_from_image`, add a reference under **Tracing**, calibrate its
  scale and select it. Vitrum traces dark lines locally at the placed size.
  Adjust `thresholdLuma` or `simplifyMm` for noisy scans. This works best on
  line drawings and does not infer a colour palette from a painting.
- `apply_design` adds lines, cubic curves and optional glass in one operation.
  For example, pass `lines: [[0,0,100,0],[100,0,100,100],[100,100,0,100],[0,100,0,0]]`.
  Each paint entry takes a `glassId` and an interior point such as `at: [50,50]`.
- `optimize_design` tries welds for near misses. Set `allowMerges: true` to
  allow removing internal lead between a small piece and a neighbour when
  both are unpainted and symmetry is off. Up to 16 candidates are checked.
  Total errors and warnings must fall, and errors cannot increase. Review
  remaining checks in Vitrum. If nothing improves, no review opens.

## Saved-file mode

For read-only inspection without a running editor, replace the last two arguments
(`--live` and the connection directory) in a copied configuration with one absolute
path to a trusted `.vitrum` file. Keep the executable, first script argument and
environment unchanged. The server reads that file once at launch. Restart it to
read a newer save. It exposes only `get_document`, `get_pieces`, `run_checks` and
`render_preview`.

## Development

From the repository root, install dependencies with `pnpm install` and start
`pnpm dev`. The desktop build bundles the stdio entry point and renderer into
`apps/desktop/out/mcp`. Restart the desktop build after changing the server.
For a source-only saved-file connection, use `pnpm` with these arguments in order.

```json
[
  "--dir",
  "/absolute/path/to/vitrum/packages/mcp",
  "--silent",
  "start",
  "/absolute/path/to/panel.vitrum"
]
```

Set `VITRUM_MCP_DIR` to choose a separate connection directory. This enables startup by default until the switch is turned off.
Use a short, private directory owned by the current user (0700 on Unix).
The generated connection file contains a session credential. Keep it private.

Define new editor actions in `@vitrum/automation`. Reuse native document commands
and share schemas between the client-facing tools and editor validation.
Geometry belongs in core, candidate scoring in DRC and print composition in paper.

- `pnpm test` runs the workspace unit tests and the saved-file stdio integration.
- `pnpm --filter @vitrum/desktop test:e2e mcp.spec.ts` builds and tests the live workflow.
- Set `VITRUM_MCP_TEST_APP` to an absolute packaged executable path to run that
  test against an installed build with an isolated user profile.
