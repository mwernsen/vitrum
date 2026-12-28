import type { GlassPieceInput, ResolveSwatch } from './glass-gl'

export function sheetPhotos(gl: WebGL2RenderingContext, program: WebGLProgram) {
  const swatches = new Map<string, { texture: WebGLTexture; source: TexImageSource }>()
  const width = gl.getUniformLocation(program, 'uPhotoWidth')
  const header = gl.getUniformLocation(program, 'uPhotoHeader')
  const surface = gl.getUniformLocation(program, 'uSurface')
  const seeds = gl.getUniformLocation(program, 'uSeeds')
  const sampler = gl.getUniformLocation(program, 'uPhoto')
  function swatchTexture(key: string, source: TexImageSource): WebGLTexture | null {
    const cached = swatches.get(key)
    if (cached && cached.source === source) return cached.texture
    const texture = cached?.texture ?? gl.createTexture()
    if (!texture) return null
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
    gl.generateMipmap(gl.TEXTURE_2D)
    swatches.set(key, { texture, source })
    return texture
  }

  return {
    bind(piece?: GlassPieceInput, resolve?: ResolveSwatch) {
      gl.activeTexture(gl.TEXTURE0)
      const key = piece?.swatchKey
      const source = key && resolve?.(key)
      const texture = key && source ? swatchTexture(key, source) : null
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.uniform1i(sampler, 0)
      const s = texture && piece?.photoSurface
      gl.uniform4f(
        surface,
        s ? s.depth : -1,
        s ? (s.angle * Math.PI) / 180 : 0,
        s ? s.distortion : 1,
        s ? s.transmission : 1,
      )
      gl.uniform2f(seeds, s ? s.bubbles : 0, s ? s.size : 1)
      const top = piece?.swatchHeader ?? 0
      gl.uniform1f(header, top > 0 && top < 1 ? top : 0)
      const mm = piece?.swatchWidthMm
      gl.uniform1f(
        width,
        texture ? (mm && Number.isFinite(mm) && mm > 0 ? mm : top > 0 ? 240 : -1) : 0,
      )
    },
    dispose() {
      for (const { texture } of swatches.values()) gl.deleteTexture(texture)
      swatches.clear()
    },
  }
}
