import { SvelteSet } from 'svelte/reactivity'

const key = 'vitrum.glass.stock.v1'

function readStock(): Set<string> {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(ids)) return new Set(ids.filter((id) => typeof id === 'string'))
  } catch {
    // Storage can be unavailable in private sessions.
  }
  return new Set()
}

// Only references live here. Neither catalogue data nor panel materials carry stock.
export class WorkshopStock {
  readonly ids = new SvelteSet(readStock())
  unsaved = $state(false)

  update(ids: string[], available: boolean) {
    for (const id of ids) {
      if (available) this.ids.add(id)
      else this.ids.delete(id)
    }
    try {
      localStorage.setItem(key, JSON.stringify([...this.ids]))
      this.unsaved = false
    } catch {
      this.unsaved = true
    }
  }
}
