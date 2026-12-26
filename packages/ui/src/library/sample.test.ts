import { expect, it } from 'vitest'
import { DocumentController } from '../document/controller.svelte'
import { createFakeHost } from '../document/fakeHost'
import { startSample } from './sample'

it('opens an editable untitled sample with six closed, cuttable panes', async () => {
  const doc = new DocumentController(createFakeHost())
  try {
    expect(await startSample(doc)).toBe(true)
    const { pieces, diagnostics } = doc.detect()
    expect(pieces).toHaveLength(6)
    expect(diagnostics).toHaveLength(0)
    expect(doc.cutContours(pieces).every((c) => !c.degenerate)).toBe(true)
    expect(doc.currentPath).toBeNull()
    expect(doc.isDirty).toBe(true)
    expect(Object.keys(doc.doc.glasses)).toHaveLength(3)
  } finally {
    doc.dispose()
  }
})
