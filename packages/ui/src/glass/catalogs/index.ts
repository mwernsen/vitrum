import type { Glass } from '@vitrum/model'
import { oceanside } from './oceanside'
const collections = [{ value: 'oceanside', label: 'Oceanside', glasses: oceanside }]
export const collectionOptions = [
  { value: '', label: 'My library' },
  ...collections.map(({ value, label }) => ({ value, label })),
]
export function collectionGlasses(value: string, personal: Glass[]) {
  return collections.find((c) => c.value === value)?.glasses ?? personal
}
export function chip(glass: Glass) {
  const { color, accentColor } = glass
  if (glass.swatch) {
    const tint = glass.photoSurface
      ? 'background-color: ' + color + ';background-blend-mode: soft-light;'
      : ''
    return `background-image: url(${glass.swatch}); background-size: cover; background-position:center; ${tint}`
  }
  return glass.pattern &&
    accentColor &&
    [color, accentColor].every((c) => /^#[0-9a-f]{6}$/i.test(c))
    ? `background: linear-gradient(165deg,${color},${accentColor},${color});`
    : `background-color: ${color};`
}
