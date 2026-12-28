import { it, expect } from 'vitest'
import { pigmentMix, finishLight } from '@vitrum/core'
import {
  serializeLibrary,
  deserializeLibrary,
  emptyLibrary,
  upsertGlassInLibrary,
  libraryGlasses,
  matchesGlass,
} from '@vitrum/model'
import { oceanside } from './oceanside'

it('has unique codes, searchable metadata and portable optical properties', () => {
  expect(oceanside).toHaveLength(319)
  expect(oceanside.filter((g) => g.swatch?.startsWith('data:image/jpeg;base64,'))).toHaveLength(294)
  expect(new Set(oceanside.map((g) => g.sku)).size).toBe(319)
  expect(oceanside.some((g) => matchesGlass(g, { query: '1009S-F-IR oceanside' }))).toBe(true)
  for (const sheet of oceanside) {
    expect(sheet.color).toMatch(/^#[a-f0-9]{6}$/i)
    if (sheet.pattern) expect(sheet.accentColor).toMatch(/^#[a-f0-9]{6}$/i)
    const library = upsertGlassInLibrary(emptyLibrary(), sheet)
    expect(libraryGlasses(deserializeLibrary(serializeLibrary(library)))[0]).toEqual(sheet)
  }
})
it('uses physical grain coordinates and independent finishes without manufacturer information', () => {
  expect(pigmentMix({}, 2, 3)).toBe(0)
  for (const pattern of ['wispy', 'flow', 'cloud', 'ribbon'] as const) {
    const sheet = { pattern, accentColor: '#ffaaaa', grainMm: 24 }
    const values = Array.from({ length: 80 }, (_, i) => pigmentMix(sheet, 11, i))
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.1)
    expect(pigmentMix(sheet, 11, 8)).toBeCloseTo(pigmentMix({ ...sheet, grainMm: 48 }, 22, 16))
  }
  expect(finishLight('iridescent', 12, 6, 0)).not.toEqual(finishLight('iridescent', 12, 6, 0.3))
})

it('keeps Artique photo detail without adding Waterglass waves', () => {
  const amber = oceanside.find((glass) => glass.sku === '110-8A-F')
  expect(amber?.texture).toBe('smooth')
  expect(amber?.swatch).toBeTruthy()
  expect(oceanside.find((glass) => glass.sku === '110-8W-F')?.texture).toBe('ripple')
})
it('uses directional relief for Clear Quarter-Reed', () => {
  expect(oceanside.find((g) => g.sku === '100QR-F')?.texture).toBe('reeded')
})
