import LayoutGrid from 'lucide-svelte/icons/layout-grid'
import PenTool from 'lucide-svelte/icons/pen-tool'
import ScrollText from 'lucide-svelte/icons/scroll-text'
import Sparkles from 'lucide-svelte/icons/sparkles'
import Sun from 'lucide-svelte/icons/sun'

import type { DockSection } from './dock'

export const workspaces = {
  design: {
    label: 'Design',
    icon: PenTool,
    tasks: ['draw', 'glass', 'trace'],
    geometry: true,
    materials: true,
    hint: '',
  },
  cartoon: {
    label: 'Pattern',
    icon: ScrollText,
    tasks: ['make', 'print'],
    geometry: false,
    materials: false,
    hint: 'Number pieces or print a full-size cartoon.',
  },
  render: {
    label: 'Glass preview',
    icon: Sparkles,
    tasks: ['glass', 'texture'],
    geometry: false,
    materials: true,
    hint: 'Select a piece to adjust its texture.',
  },
  light: {
    label: 'Sunlight',
    icon: Sun,
    tasks: ['sun', 'lighting'],
    geometry: false,
    materials: false,
    hint: 'Adjust the sun position and lighting to preview your panel.',
  },
  nest: {
    label: 'Sheet layout',
    icon: LayoutGrid,
    tasks: ['sheets', 'grain'],
    geometry: false,
    materials: false,
    hint: 'Choose sheet sizes and grain direction to nest pieces.',
  },
} satisfies Record<
  string,
  {
    label: string
    icon: typeof PenTool
    tasks: [DockSection, ...DockSection[]]
    geometry: boolean
    materials: boolean
    hint: string
  }
>
export type ViewMode = keyof typeof workspaces
export const VIEW_MODES = (Object.keys(workspaces) as ViewMode[]).map((id) => ({
  id,
  ...workspaces[id],
}))

/** The checklist and its destination hints must agree on every view. */
export function taskView(current: ViewMode, task: DockSection): ViewMode {
  if (task === 'glass') return workspaces[current].materials ? current : 'render'
  if (task === 'make' || task === 'print') return 'cartoon'
  return 'design'
}
