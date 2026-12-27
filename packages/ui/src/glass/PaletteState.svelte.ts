import type { HueBucket, TextureTag, TransparencyClass } from '@vitrum/model'

// One browsing session per editor, shared between Design and Glass preview.
export class PaletteState {
  collection = $state('')
  scope = $state<'library' | 'project'>('library')
  query = $state('')
  hue = $state<HueBucket | ''>('')
  transparency = $state<TransparencyClass | ''>('')
  texture = $state<TextureTag | ''>('')
}
