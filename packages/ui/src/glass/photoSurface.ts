import type { Glass } from '@vitrum/model'
export type Surface = NonNullable<Glass['photoSurface']>
export const defaults: Surface = {
  depth: 0.65,
  angle: 0,
  distortion: 1,
  gloss: 0.86,
  transmission: 0.95,
  bubbles: 0,
  size: 1,
}

// Estimate relief from local contrast. Subtract the broad lighting gradient with
// a summed-area box filter and suppress sensor noise with a smaller one.
export function heightMap(data: Uint8ClampedArray, w: number, h: number) {
  const stride = w + 1
  const integral = new Float64Array(stride * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      const i = 4 * (y * w + x)
      row +=
        ((data[i]! * 0.2126 + data[i + 1]! * 0.7152 + data[i + 2]! * 0.0722) * data[i + 3]!) / 255
      integral[(y + 1) * stride + x + 1] = row + integral[y * stride + x + 1]!
    }
  }
  function mean(x: number, y: number, r: number) {
    const l = Math.max(0, x - r),
      t = Math.max(0, y - r),
      b = Math.min(h, y + r + 1),
      right = Math.min(w, x + r + 1)
    return (
      (integral[b * stride + right]! -
        integral[b * stride + l]! -
        integral[t * stride + right]! +
        integral[t * stride + l]!) /
      ((right - l) * (b - t))
    )
  }
  const radius = Math.max(3, Math.round(Math.min(w, h) / 24))
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = 4 * (y * w + x)
      const delta = mean(x, y, 1) - mean(x, y, radius)
      data[i] = data[i + 1] = data[i + 2] = 128 + 120 * Math.tanh(delta / 65)
      data[i + 3] = 255
    }
}

export function extract(image: HTMLImageElement, zoom: number, x: number, y: number) {
  const w = image.naturalWidth / zoom,
    h = image.naturalHeight / zoom
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 512 / Math.max(w, h))
  canvas.width = Math.max(1, Math.round(w * scale))
  canvas.height = Math.max(1, Math.round(h * scale))
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(
    image,
    ((image.naturalWidth - w) * x) / 100,
    ((image.naturalHeight - h) * y) / 100,
    w,
    h,
    0,
    0,
    canvas.width,
    canvas.height,
  )
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
  heightMap(pixels.data, canvas.width, canvas.height)
  ctx.putImageData(pixels, 0, 0)
  return canvas.toDataURL('image/jpeg', 0.94)
}
