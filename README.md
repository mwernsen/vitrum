<h1>
  <img src="packages/ui/src/design/assets/logo.svg" alt="" height="44" align="absmiddle" />
  &nbsp;Vitrum
</h1>

Vitrum is a free desktop studio for designing stained glass. Draw or trace a panel,
preview glass in sunlight, check difficult cuts and print a full-size pattern.
Your designs stay on your computer.

[Download Vitrum](https://mwernsen.github.io/vitrum/#download) ·
[Explore the editor](https://mwernsen.github.io/vitrum/#workflow) ·
[Download the practice file](https://mwernsen.github.io/vitrum/last-light.vitrum)

<p align="center">
  <img src="apps/website/src/assets/sunset.webp" width="48%" alt="Sunset, with amber rays over turquoise waves" />
  <img src="apps/website/src/assets/moonrise.webp" width="48%" alt="Moonrise, with a pale moon above violet waves" />
</p>

_Vitrum rendered both versions of **Last light** from the same 66 pieces.
Only the glass changes between Sunset and Moonrise._

## A look inside

![Last light in Vitrum’s design view, with drawing tools, a millimetre grid and the glass list](apps/website/src/assets/editor-design.webp)

Open the practice file and try changing a piece in **Glass preview**. Switch to
**Sunlight** to see how the panel looks at different times of day, then use
**Pattern** to number the pieces for cutting.

[Glass preview](apps/website/src/assets/editor-glass.webp) ·
[Sunlight](apps/website/src/assets/editor-sunlight.webp) ·
[Numbered pattern](apps/website/src/assets/editor-pattern.webp)

## Installing Vitrum

> [!IMPORTANT]
> **Vitrum is in beta.** The core drawing, checking and output tools work, but features
> are still landing and you may hit rough edges. Back up designs that matter, and please
> report anything that breaks.

> [!NOTE]
> **First launch on macOS:** the builds are ad-hoc signed, not signed with an Apple
> Developer ID, so Gatekeeper asks once. Right-click the app and choose **Open** (or
> allow it under System Settings → Privacy & Security). If macOS ever calls a build
> _damaged_, that is a signing fault on our side — please open an issue.

[Download the latest public release](https://mwernsen.github.io/vitrum/). This README
describes the development branch, which may be ahead of the public installers.

## For makers

The idea is simple: the software should feel like part of the craft, not a tax on
it. A few things Vitrum is growing toward:

- **Design the way you think** — sketch panels, cut them into pieces, and let the
  lead lines fall where they should.
- **Catch trouble before the glass does** — checks that flag pieces which are a pain
  (or impossible) to cut before you've wasted a good sheet.
- **From screen to bench** — printable full-size templates, piece numbering, and a
  cutting list that tells you exactly how much of each glass to buy.

Nothing here is a toy render for its own sake — every feature earns its place by
saving you time, glass, or frustration at the bench.

---

## Connect an AI assistant

Open **AI connection** in the desktop library or **Help → AI connection (MCP)**.
Turn on **Local MCP server** and copy the configuration into a local MCP client.
An assistant can check the open panel, preview patterns and prepare workshop
files. You approve edits in Vitrum. The connection is off by default.

[Setup, example prompts and troubleshooting](packages/mcp/README.md)

## For developers

Desktop application for stained glass design, built with Svelte 5 and Electron.

See [GitHub workflows](docs/workflows.md) for weekly checks, issue labels and the draft PR process.

### Structure

pnpm workspace monorepo:

| Package         | Purpose                                                                            |
| --------------- | ---------------------------------------------------------------------------------- |
| `packages/core` | Pure TypeScript domain logic (panels, glass pieces, geometry). No UI dependencies. |
| `packages/ui`   | Svelte 5 components. Can run standalone in a browser for fast iteration.           |
| `apps/desktop`  | Electron shell (main, preload, renderer) built with electron-vite.                 |

### Getting started

```sh
pnpm install
pnpm dev        # Electron app with hot reload
pnpm dev:ui     # UI only, in the browser
```

### Quality gates

Every change must pass all of these (CI enforces them on every push and PR):

```sh
pnpm lint          # ESLint (flat config, TypeScript + Svelte)
pnpm format:check  # Prettier
pnpm check         # tsc + svelte-check per package
pnpm test          # Vitest unit/component tests (core + ui)
pnpm test:layout   # Headless Chrome desktop layout checks (see docs/design/layout.md)
pnpm test:e2e      # Playwright drives Electron with its windows hidden
VITRUM_E2E_HIDDEN=0 pnpm test:e2e  # Show windows for debugging
```

### Workflow: trunk-based development

- `main` is the trunk and is always releasable.
- Work in short-lived branches (hours to a couple of days), merged via small PRs.
- Every PR runs the full quality gate; merge only on green.
- New code ships with tests: domain logic in `core` gets unit tests, components in
  `ui` get Testing Library tests, and user-facing flows get a Playwright E2E test.
- Prefer feature flags over long-lived branches for incomplete work.

### TypeScript

The repo uses stable TypeScript 5.x. TypeScript 7 (the native compiler) is stable
since July 2026, but Svelte template type-checking against it is still experimental.
Once `svelte-check` support stabilizes (expected with TS 7.1), switch by updating the
`typescript` dependency and adding `--tsgo` to the `check` script in `packages/ui`.
