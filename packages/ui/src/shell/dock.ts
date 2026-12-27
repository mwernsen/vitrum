import Draw from 'lucide-svelte/icons/pen-tool'
import Glass from 'lucide-svelte/icons/square-stack'
import Trace from 'lucide-svelte/icons/image'
import Make from 'lucide-svelte/icons/list-ordered'
import Print from 'lucide-svelte/icons/printer'
import Texture from 'lucide-svelte/icons/rotate-cw'
import Sun from 'lucide-svelte/icons/sun'
import Lighting from 'lucide-svelte/icons/sliders-horizontal'
import Sheets from 'lucide-svelte/icons/layout-grid'
import Grain from 'lucide-svelte/icons/align-horizontal-distribute-center'
import Check from 'lucide-svelte/icons/shield-check'
import Cost from 'lucide-svelte/icons/circle-dollar-sign'
import History from 'lucide-svelte/icons/history'

export const sections = {
  draw: { label: 'Draw', heading: 'Draw', icon: Draw },
  glass: { label: 'Glass', heading: 'Glass', icon: Glass },
  trace: { label: 'Tracing', heading: 'Tracing', icon: Trace },
  make: { label: 'Number', heading: 'Number pieces', icon: Make },
  print: { label: 'Print', heading: 'Print pattern', icon: Print },
  texture: { label: 'Texture', heading: 'Texture placement', icon: Texture },
  sun: { label: 'Sun', heading: 'Sun position', icon: Sun },
  lighting: { label: 'Lighting', heading: 'Lighting effects', icon: Lighting },
  sheets: { label: 'Sheets', heading: 'Sheets', icon: Sheets },
  grain: { label: 'Grain', heading: 'Grain & spacing', icon: Grain },
  check: { label: 'Checks', heading: 'Checks', icon: Check },
  cost: { label: 'Estimate', heading: 'Costs & quote', icon: Cost },
  history: { label: 'Versions', heading: 'Saved versions', icon: History },
}
export type DockSection = keyof typeof sections
export const projectSections: DockSection[] = ['check', 'cost', 'history']
