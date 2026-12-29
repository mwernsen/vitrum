import { copyFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'

// Standalone outside app.asar so stdio clients need neither pnpm nor the checkout.
const out = resolve(import.meta.dirname, '../../apps/desktop/out/mcp')
await build({
  entryPoints: [join(import.meta.dirname, 'src/main.ts')],
  outfile: join(out, 'vitrum.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  banner: {
    js: "import {createRequire as makeRequire} from 'node:module'; const require=makeRequire(import.meta.url);",
  },
  define: { 'import.meta.envBundled': 'true' },
})
await copyFile(
  new URL(import.meta.resolve('@resvg/resvg-wasm/index_bg.wasm')),
  join(out, 'renderer.wasm'),
)
