import type { HueBucket, TextureTag, TransparencyClass } from '@vitrum/model'

const preference = 'vitrum.glass.palette.collection'
function lastCollection() {
  try {
    const value = localStorage.getItem(preference)
    if (value === 'stock') return 'all'
    if (value === 'all' || value === 'oceanside') return value
  } catch {
    /* use default */
  }
  return ''
}

function lastStockFilter() {
  try {
    return (
      localStorage.getItem(preference) === 'stock' ||
      localStorage.getItem(preference + '.stockOnly') === 'true'
    )
  } catch {
    return false
  }
}

// One browsing session per editor, shared between Design and Glass preview.
export class PaletteState {
  collection = $state<string>(lastCollection())
  stockOnly = $state(lastStockFilter())
  chooseCollection(value: string, stockOnly = this.stockOnly) {
    this.stockOnly = stockOnly
    this.collection = value
    try {
      localStorage.setItem(preference, value)
      localStorage.setItem(preference + '.stockOnly', String(stockOnly))
    } catch {
      /* session only */
    }
  }
  scope = $state<'library' | 'project'>('library')
  query = $state('')
  hue = $state<HueBucket | ''>('')
  transparency = $state<TransparencyClass | ''>('')
  texture = $state<TextureTag | ''>('')
}
