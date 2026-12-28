import type { Glass } from '@vitrum/model'
import photos from './oceanside-photos.json'
import { sheets } from './oceanside-data'

// Vendor terminology belongs here. Projects store the resulting independent material.
export const oceanside = sheets.map<Glass>(([sku, name, color, accentColor]) => ({
  id: 'oceanside-' + sku,
  // Original catalogue JPEGs. Use the sheet area below the printed product badge.
  ...(Object.hasOwn(photos, sku)
    ? { swatch: photos[sku as keyof typeof photos], swatchHeader: 0.28 }
    : {}),
  sku,
  name,
  color,
  manufacturer: 'Oceanside Glass',
  thicknessMm: Number(sku.match(/-(2|5)MM-/i)?.[1] ?? 3),
  transparency: /^Black (Opal|Satin)/i.test(name)
    ? 'opaque'
    : /opal|pearl/i.test(name)
      ? 'opalescent'
      : /wispy|streaky|mix|spirit/i.test(name)
        ? 'translucent'
        : 'transparent',
  // Artique has subtle refraction. Keep its angular photo detail over smooth relief.
  texture: /quarter-reed/i.test(name)
    ? 'reeded'
    : /waterglass|ripple/i.test(name)
      ? 'ripple'
      : /rough rolled|hammered/i.test(name)
        ? 'hammered'
        : /seedy/i.test(name)
          ? 'seedy'
          : /granite|ice|chord/i.test(name)
            ? 'granite'
            : 'smooth',
  finish: /iridescent/i.test(name)
    ? 'iridescent'
    : /aventurine/i.test(name)
      ? 'aventurine'
      : /satin/i.test(name)
        ? 'satin'
        : undefined,
  ...(accentColor
    ? {
        accentColor,
        grainMm: 42,
        pattern: /wispy/i.test(name)
          ? 'wispy'
          : /baroque|spirit/i.test(name)
            ? 'ribbon'
            : /pearl|mix/i.test(name)
              ? 'cloud'
              : 'flow',
      }
    : {}),
  sheetSizes: [
    { widthMm: 1219.2, heightMm: 609.6 },
    { widthMm: 609.6, heightMm: 609.6 },
    { widthMm: 304.8, heightMm: 304.8 },
  ],
}))
