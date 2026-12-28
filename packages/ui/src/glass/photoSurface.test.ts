import { it, expect } from 'vitest'
import {
  serializeLibrary,
  deserializeLibrary,
  emptyLibrary,
  upsertGlassInLibrary,
  libraryGlasses,
  type Glass,
} from '@vitrum/model'
import { defaults, heightMap } from './photoSurface'

it('removes constant illumination and preserves the direction of ridges', () => {
  const pixels = new Uint8ClampedArray(32 * 32 * 4).fill(255)
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 16; x++) {
      const i = (32 * y + x) * 4
      pixels.fill(40, i, i + 3)
    }
  heightMap(pixels, 32, 32)
  expect(pixels[0]).toBe(128)
  expect(pixels[31 * 4]).toBe(128)
  expect(pixels[14 * 4]).toBeLessThan(128)
  expect(pixels[17 * 4]).toBeGreaterThan(128)
  expect(pixels.slice(0, 128)).toEqual(pixels.slice(-128))
})
it('round trips relief independently of tint and discards invalid settings', () => {
  const glass: Glass = {
    id: 'a',
    name: 'Ripple',
    color: '#abcdef',
    texture: 'smooth',
    transparency: 'transparent',
    thicknessMm: 3,
    swatch: 'data:image/jpeg;base64,AA==',
    swatchWidthMm: 85,
    photoSurface: { ...defaults, angle: -45 },
  }
  const json = serializeLibrary(upsertGlassInLibrary(emptyLibrary(), glass))
  expect(libraryGlasses(deserializeLibrary(json))[0]).toEqual(glass)
  const bad = JSON.parse(json)
  bad.glasses.a.photoSurface.gloss = 100
  expect(libraryGlasses(deserializeLibrary(JSON.stringify(bad)))[0]?.photoSurface).toBeUndefined()
})
