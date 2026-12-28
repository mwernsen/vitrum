import {
  hexToRgb,
  surfaceParams,
  textureParams,
  transmission,
  worldToScreen,
  type ResolvedSun,
  type Rgb,
  type Viewport,
} from '@vitrum/core'
import { clamp01, type BBox, type Vec2 } from '@vitrum/geometry'

import { sheetPhotos } from '../render/sheetPhotos'
import type { ResolveSwatch } from '../render/glass-gl'
import { EDGE_GLSL, MATERIAL_GLSL, materialUniforms } from '../render/material'
import type { CameRibbonInput, GlassPieceInput } from '../render/glass-gl'
import type { CameJoint } from '../render/joints'

/**
 * The WebGL2 sunlight renderer (F-054) — the dark-stage volumetric look that is Diafane's showpiece.
 * Same factory discipline as the F-053 glass renderer and the F-051 reference underlay
 * (`createLightRenderer` returns `null` when WebGL2 is unavailable, e.g. jsdom, so callers no-op),
 * and the same stencil even-odd glass fills (no triangulator; holes fall out for free).
 *
 * **Two passes.** Pass 1 renders the sun-lit glass into an offscreen framebuffer: each piece's base
 * colour is the glass tinted by the sun colour, scaled by transmission and the panel front factor
 * (grazing / behind → dark), so lighter and more transparent pieces glow brightest. The lead/solder
 * lattice is stamped **black** over it (occluders). Pass 2 is a full-screen light-scattering pass: it
 * marches samples from every fragment toward the sun's screen position through that emission buffer,
 * accumulating volumetric god-rays broken up by the lead lines, adds a solar halo that bleeds through
 * the bright glass, tone-maps, and (optionally) adds photo grain. `preserveDrawingBuffer` keeps the
 * result readable for the F-043 PNG snapshot (photo capture, FR-6).
 *
 * The per-piece lit base colour is computed on the CPU (`sunLit`), mirroring the F-053 discipline of
 * keeping the reference maths off the GPU; the fragment shader only adds procedural texture.
 */

/** The full sunlight scene for one frame. */
export interface LightScene {
  readonly pieces: readonly GlassPieceInput[]
  readonly cames: readonly CameRibbonInput[]
  /** Soldered intersections — stamped as occluders too, so the lattice has no gaps at its nodes. */
  readonly joints: readonly CameJoint[]
  readonly sun: ResolvedSun
  /** Sun position in normalised canvas coords (x: 0 left…1 right, y: 0 top…1 bottom). */
  readonly sunScreen: { readonly x: number; readonly y: number }
  /** Whether glass surface textures show (Diafane "Textures" toggle). */
  readonly showTextures: boolean
  /** Whether the photo-grain overlay is on (Diafane toggle). */
  readonly projection?: 'Panel' | 'Wall' | 'Floor'
  readonly photoGrain: boolean
}

export interface LightRenderer {
  render(
    viewport: Viewport,
    sizeCss: { width: number; height: number },
    dpr: number,
    scene: LightScene,
    resolveSwatch?: ResolveSwatch,
  ): void
  dispose(): void
}

const VERT = `#version 300 es
in vec2 aScreen;
in vec2 aWorld;
uniform vec2 uResolution;
out vec2 vWorld;
void main() {
  vWorld = aWorld;
  vec2 clip = (aScreen / uResolution) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`

// Emission pass: the CPU passes the sun-lit base colour in uColor; here we only add the per-tag
// procedural surface texture (mirrors the F-053 glass shader's noise, minus swatch photos).
const FRAG_EMIT = `#version 300 es
precision highp float;
in vec2 vWorld;
uniform vec3 uColor;
uniform int uTexKind;
uniform float uFreq;
uniform float uAmp;
uniform float uAniso;
// Coverage marker written to alpha, so the scatter pass knows what it is shading: .8–1 = glass,
// 0.5 = came/solder, 0 = empty air (the cleared void). Without this the scatter pass cannot tell
// the panel from the air around it, and its haze fills in the lead lattice.
uniform float uMask;
// The surface material (F-064 thrust A), shared with the render pass so both views agree.
uniform vec3 uGlass;
uniform vec3 uSunColor;
uniform float uRelief;
uniform float uStep;
uniform float uGloss;
uniform float uHueDrift;
uniform float uThickness;
out vec4 frag;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// The same layered, domain-warped grain field as the render pass (F-064) — a single octave shows its
// integer lattice as soft squares at these amplitudes. Kept identical in both shaders and in
// @vitrum/core's textureModulation so the two views and the swatch preview agree.
float fbm(vec2 p) {
  float n = vnoise(p) * 0.5;
  n += vnoise(p * 2.03 + vec2(5.2, 1.3)) * 0.28;
  n += vnoise(p * 4.11 + vec2(9.7, 7.1)) * 0.14;
  return n / 0.92;
}
vec2 warp(vec2 p) {
  float wx = vnoise(p * 0.5 + vec2(1.7, 8.3)) - 0.5;
  float wy = vnoise(p * 0.5 + vec2(4.9, 2.1)) - 0.5;
  return p + vec2(wx, wy) * 1.6;
}
float gnoise(vec2 p) { return fbm(warp(p)); }

// sRGB → linear: the CPU passes the lit base in sRGB-ish space; decode so the emission buffer and
// the scatter accumulation are in linear light (gamma-correct compositing).
vec3 toLinear(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }

${MATERIAL_GLSL}
uniform vec4 uPlacement;
void main() {
  vec2 p=vWorld-uPlacement.xy;
  float c=cos(uPlacement.z),s=sin(uPlacement.z);
  vec2 q=vec2(c*p.x+s*p.y,-s*p.x+c*p.y)/max(uPlacement.w,0.001);
  float blend=pigmentMix(q);
  vec3 base = mix(toLinear(uColor),toLinear(uAccentLit),blend);
  vec3 col = base;

  // Relief, optical depth, hue drift and sheen — the same material terms as the render pass, so a
  // panel does not change substance when the view switches. Skipped when textures are toggled off.
  if (uAmp > 0.0 || uRelief > 0.0) {
    vec3 n = surfaceNormal(q,blend,col);
    float fres = 0.04 + 0.96 * pow(1.0 - clamp(n.z, 0.0, 1.0), 5.0);
    col += toLinear(uSunColor) * (fres * uGloss * 0.18 + finishLight(q,n));
    col = daylight(col,q,n,mat2(c,s,-s,c),toLinear(uSunColor));
  }

  frag = vec4(col, uMask);
}`

// Full-screen light-scattering + composite pass.
const VERT_FS = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`

const FRAG_RAYS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uEmission;
uniform vec2 uSun;            // sun position in vUv space (y-up)
uniform float uRayStrength;   // halo intensity 0..1
uniform float uConcentration; // 0..1 (tighter rays / halo)
uniform float uHaloBoost;     // halo brightness gate (0 at night / behind)
uniform vec3 uSunColor;
uniform int uGrain;
uniform int uProjection;
${EDGE_GLSL}
uniform vec3 uDirection;
uniform float uDirect;
out vec4 frag;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

// sRGB → linear, matching the emission pass — the halo/sun colour arrives in sRGB-ish space.
vec3 toLinear(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }

// Intersect parallel rays with a wall or a horizontal receiver. The floor is
// seen in perspective. Dimensions are illustrative, relative to the viewport.
vec3 projection(vec2 uv) {
  vec2 size = vec2(textureSize(uEmission,0));
  bool ground = uProjection == 2;
  float aspect = size.x/size.y;
  vec2 p = (uv-.5)*vec2(aspect,1.);
  float z = max(.08,uDirection.z);
  vec2 slope = uDirection.xy/z;
  float distanceToPane = .052;
  if (ground) {
    // Track the centre of the cast as the elevation changes. Foreshortening
    // grows towards the far side of the floor.
    float perspective = 1./(1.-p.y*.65);
    p.x *= 1.24*perspective;
    float rise = max(.08,slope.y);
    distanceToPane = (.52-p.y*1.6*perspective) / sqrt(rise);
    p.y = distanceToPane * rise - .52;
  } else {
    p *= 1.36;
    p.y += distanceToPane*slope.y;
  }
  p.x += distanceToPane*slope.x;
  vec2 source = .5+p/vec2(aspect,1.);
  // Integrate an extended source to soften the projected seams with distance.
  vec3 flux = vec3(0.);
  for(int i=0;i<24;i++){
    float a = float(i)*2.399963;
    vec2 disk = vec2(cos(a),sin(a))*sqrt((float(i)+.5)/24.);
    vec2 tap = source+disk*(.002+.012*max(0.,distanceToPane))/vec2(aspect,1.);
    vec4 pane = texture(uEmission,clamp(tap,0.,1.));
    if(all(equal(tap,clamp(tap,0.,1.))) && pane.a>.75) flux += pane.rgb;
  }
  float grain = hash(floor(gl_FragCoord.xy))-.5;
  float plaster = .013 + .019*uv.y + .005*grain;
  vec3 surface = vec3(1.,.96,.89)*(1.+grain*.07);
  // A warm timber receiver gives the floor a visible perspective reference.
  if (ground) {
    vec2 board = (uv-.5)*vec2(aspect,1.)/(1.-(uv.y-.5)*.65);
    float row = floor(board.y*8.);
    float seed = hash(vec2(row,17.));
    float joint = abs(fract(board.y*8.+.5)-.5);
    float gap = smoothstep(.0,.018,joint);
    float fibre = sin(board.y*620.+seed*17.+3.*sin(board.x*12.+row));
    surface *= vec3(1.,.88,.75)*(.94+.12*seed+.018*fibre)*(.58+.42*gap);
    plaster += .012;
  }
  float incidence = ground ? max(.0,uDirection.y) : z;
  return surface*(plaster+flux*(6.5/24.)*uDirect*incidence);
}

const int SAMPLES = 64;
void main() {
  if (uProjection != 0) {
    frag = vec4(pow(1.-exp(-projection(vUv)),vec3(1./2.2)),1.);
    return;
  }
  // The emission buffer is already in linear light (see the emission pass).
  vec4 em = texture(uEmission, vUv);
  vec3 base = bevel(uEmission,vUv,em);

  // What are we standing on? The emission pass wrote a coverage marker into alpha.
  // Scattered light belongs in the *air*; over the panel it must not wash out the subject, and
  // over the lead it must stay out entirely or the lattice — the thing that makes a panel read as
  // stained glass — dissolves into haze.
  float onGlass = smoothstep(0.65, 0.79, em.a);
  float covered = smoothstep(0.25, 0.45, em.a);
  float onCame = (1.0 - onGlass) * covered;
  float inAir = 1.0 - covered;

  // March toward the sun, accumulating emission with distance decay → volumetric rays. Jitter the
  // start per-fragment so the step aliasing reads as fine noise, not concentric rings.
  float density = mix(0.75, 1.05, uConcentration);
  float decay = mix(0.965, 0.905, uConcentration);
  vec2 delta = (uSun - vUv) / float(SAMPLES) * density;
  vec2 uv = vUv + delta * hash(vUv * 1023.7);
  float illum = 1.0;
  vec3 scatter = vec3(0.0);
  for (int i = 0; i < SAMPLES; i++) {
    uv += delta;
    // Integrate over a soft source. The penumbra widens with distance from the glass.
    float t = float(i) / float(SAMPLES);
    float phase = float(i) * 2.399963 + hash(gl_FragCoord.xy)*6.283185;
    vec2 spread = vec2(cos(phase),sin(phase)) * t * mix(.18,.055,uConcentration);
    vec2 tap = uv + spread;
    if (all(equal(tap,clamp(tap,0.0,1.0)))) scatter += texture(uEmission,tap).rgb * illum;
    illum *= decay;
  }
  scatter /= float(SAMPLES);

  // Solar halo: a bright core plus a soft bloom. The bloom term is kept narrow — a wide one reads
  // as a panel-sized smudge rather than a sun.
  vec2 size = vec2(textureSize(uEmission,0));
  float d = length((vUv-uSun)*size)/size.y;
  float tight = mix(26.0, 90.0, uConcentration);
  float halo = exp(-d * d * tight) + 0.28 * exp(-d * d * tight * 0.35);

  // Rays are light in the air: full strength in the void, a fraction over the glass, almost none
  // over the lead.
  float rayWeight = inAir + onGlass * 0.18 + onCame * 0.04;

  // The halo may still bleed through the *lighter* pieces (the F-054 look), so gate its glass
  // contribution on how luminous the glass already is — bright, transparent glass glows, dark and
  // opaque glass stays dense.
  float lum = dot(base, vec3(0.2126, 0.7152, 0.0722));
  float bleed = smoothstep(0.15, 0.75, lum);
  float haloWeight = inAir + onGlass * mix(0.10, 0.65, bleed) + onCame * 0.02;

  // Broad illumination follows the sun across the panel, including beyond the frame.
  vec3 col = base * (1.0 + 2.8 * exp(-d*d*3.2) * uHaloBoost)
    + scatter * uRayStrength * 1.35 * rayWeight
    + toLinear(uSunColor) * halo * uHaloBoost * haloWeight;

  // Filmic-ish tone map in linear, then encode to sRGB for display (gamma-correct output).
  col = vec3(1.0) - exp(-col * 1.35);
  col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));

  if (uGrain == 1) {
    float g = hash(vUv * 1024.0) - 0.5;
    col += g * 0.021;
  }
  frag = vec4(clamp(col, 0.0, 1.0), 1.0);
}`

/** Create the sunlight renderer for `canvas`, or `null` if WebGL2 is unavailable (e.g. jsdom). */
export function createLightRenderer(canvas: HTMLCanvasElement): LightRenderer | null {
  const context = canvas.getContext('webgl2', {
    stencil: true,
    premultipliedAlpha: false,
    alpha: true,
    preserveDrawingBuffer: true,
  }) as WebGL2RenderingContext | null
  if (!context) return null
  const gl: WebGL2RenderingContext = context

  // A half-float (RGBA16F) emission target lets the god-ray march accumulate in linear HDR — an
  // 8-bit target quantises the accumulation into the concentric-ring banding. Fall back to 8-bit
  // where the extension is unavailable (older GPUs / headless).
  const floatColor = !!gl.getExtension('EXT_color_buffer_float')

  const emitProgram = buildProgram(gl, VERT, FRAG_EMIT)
  const rayProgram = buildProgram(gl, VERT_FS, FRAG_RAYS)
  if (!emitProgram || !rayProgram) return null

  const photos = sheetPhotos(gl, emitProgram)
  const setMaterial = materialUniforms(gl, emitProgram)
  const e = {
    uPlacement: gl.getUniformLocation(emitProgram, 'uPlacement'),
    aScreen: gl.getAttribLocation(emitProgram, 'aScreen'),
    aWorld: gl.getAttribLocation(emitProgram, 'aWorld'),
    uResolution: gl.getUniformLocation(emitProgram, 'uResolution'),
    uColor: gl.getUniformLocation(emitProgram, 'uColor'),
    uTexKind: gl.getUniformLocation(emitProgram, 'uTexKind'),
    uFreq: gl.getUniformLocation(emitProgram, 'uFreq'),
    uAmp: gl.getUniformLocation(emitProgram, 'uAmp'),
    uAniso: gl.getUniformLocation(emitProgram, 'uAniso'),
    uMask: gl.getUniformLocation(emitProgram, 'uMask'),
    uGlass: gl.getUniformLocation(emitProgram, 'uGlass'),
    uSunColor: gl.getUniformLocation(emitProgram, 'uSunColor'),
    uRelief: gl.getUniformLocation(emitProgram, 'uRelief'),
    uStep: gl.getUniformLocation(emitProgram, 'uStep'),
    uGloss: gl.getUniformLocation(emitProgram, 'uGloss'),
    uHueDrift: gl.getUniformLocation(emitProgram, 'uHueDrift'),
    uThickness: gl.getUniformLocation(emitProgram, 'uThickness'),
  }
  const r = {
    aPos: gl.getAttribLocation(rayProgram, 'aPos'),
    uEmission: gl.getUniformLocation(rayProgram, 'uEmission'),
    uSun: gl.getUniformLocation(rayProgram, 'uSun'),
    uRayStrength: gl.getUniformLocation(rayProgram, 'uRayStrength'),
    uConcentration: gl.getUniformLocation(rayProgram, 'uConcentration'),
    uHaloBoost: gl.getUniformLocation(rayProgram, 'uHaloBoost'),
    uSunColor: gl.getUniformLocation(rayProgram, 'uSunColor'),
    uPixelsPerMm: gl.getUniformLocation(rayProgram, 'uPixelsPerMm'),
    uProjection: gl.getUniformLocation(rayProgram, 'uProjection'),
    uDirection: gl.getUniformLocation(rayProgram, 'uDirection'),
    uDirect: gl.getUniformLocation(rayProgram, 'uDirect'),
    uGrain: gl.getUniformLocation(rayProgram, 'uGrain'),
  }

  const posBuffer = gl.createBuffer()
  const worldBuffer = gl.createBuffer()
  const cameBuffer = gl.createBuffer()
  const quadBuffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)

  // Offscreen emission target, sized to the backing store (recreated on resize).
  let fbo: WebGLFramebuffer | null = null
  let emissionTex: WebGLTexture | null = null
  let depthStencil: WebGLRenderbuffer | null = null
  let fboW = 0
  let fboH = 0

  function ensureFbo(w: number, h: number): boolean {
    if (fbo && w === fboW && h === fboH) return true
    if (!fbo) fbo = gl.createFramebuffer()
    if (!emissionTex) emissionTex = gl.createTexture()
    if (!depthStencil) depthStencil = gl.createRenderbuffer()
    if (!fbo || !emissionTex || !depthStencil) return false
    gl.bindTexture(gl.TEXTURE_2D, emissionTex)
    if (floatColor) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null)
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.bindRenderbuffer(gl.RENDERBUFFER, depthStencil)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, w, h)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, emissionTex, 0)
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.DEPTH_STENCIL_ATTACHMENT,
      gl.RENDERBUFFER,
      depthStencil,
    )
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    fboW = w
    fboH = h
    return ok
  }

  return {
    render(viewport, sizeCss, dpr, scene, resolveSwatch) {
      const backingW = Math.max(1, Math.round(sizeCss.width * dpr))
      const backingH = Math.max(1, Math.round(sizeCss.height * dpr))
      if (canvas.width !== backingW) canvas.width = backingW
      if (canvas.height !== backingH) canvas.height = backingH

      const sun = scene.sun

      // --- Pass 1: sun-lit glass + black lead lattice → emission FBO ------
      const haveFbo = ensureFbo(backingW, backingH)
      gl.bindFramebuffer(gl.FRAMEBUFFER, haveFbo ? fbo : null)
      gl.viewport(0, 0, backingW, backingH)
      // Near-black void, in linear light. Alpha 0 marks "empty air" for the scatter pass's coverage
      // test — this is where god-rays are allowed to be at full strength.
      gl.clearColor(0.0009, 0.001, 0.0014, 0)
      gl.clearStencil(0)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT)
      gl.disable(gl.DEPTH_TEST)
      gl.disable(gl.BLEND)

      gl.useProgram(emitProgram)
      photos.bind()
      gl.uniform2f(e.uResolution, sizeCss.width, sizeCss.height)
      gl.enable(gl.STENCIL_TEST)

      for (const piece of scene.pieces) {
        const min = worldToScreen(viewport, piece.bbox.min)
        const max = worldToScreen(viewport, piece.bbox.max)
        const rx = Math.floor(Math.min(min.x, max.x) * dpr) - 1
        const ry = Math.floor(Math.min(min.y, max.y) * dpr) - 1
        const rw = Math.ceil(Math.abs(max.x - min.x) * dpr) + 2
        const rh = Math.ceil(Math.abs(max.y - min.y) * dpr) + 2
        gl.enable(gl.SCISSOR_TEST)
        gl.scissor(rx, backingH - (ry + rh), rw, rh)
        gl.clear(gl.STENCIL_BUFFER_BIT)

        gl.colorMask(false, false, false, false)
        gl.stencilFunc(gl.ALWAYS, 0, 0xff)
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT)
        stampRing(gl, posBuffer, worldBuffer, e.aScreen, e.aWorld, viewport, piece.ring)
        for (const hole of piece.holeRings) {
          stampRing(gl, posBuffer, worldBuffer, e.aScreen, e.aWorld, viewport, hole)
        }

        gl.colorMask(true, true, true, true)
        gl.stencilFunc(gl.NOTEQUAL, 0, 0xff)
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP)

        const glassRgb = hexToRgb(piece.color)
        const lit = sunLit(glassRgb, transmission(piece.transparency), sun)
        const tt = piece.textureTransform
        gl.uniform4f(
          e.uPlacement,
          tt.offsetXmm,
          tt.offsetYmm,
          (tt.rotationDeg * Math.PI) / 180,
          tt.scale,
        )
        setMaterial(scene.showTextures ? piece.appearance : undefined, (rgb) =>
          sunLit(rgb, transmission(piece.transparency), sun),
        )
        const tex = scene.showTextures
          ? textureParams(piece.texture)
          : { kind: 0, frequencyPerMm: 0, amplitude: 0, anisotropy: 1 }
        const surf = surfaceParams(piece.texture, piece.transparency)
        gl.uniform3f(e.uGlass, glassRgb.r, glassRgb.g, glassRgb.b)
        const reflected = Math.sqrt(sun.intensity * (0.25 + 0.75 * sun.frontFactor))
        gl.uniform3f(
          e.uSunColor,
          sun.color.r * reflected,
          sun.color.g * reflected,
          sun.color.b * reflected,
        )
        // The textures toggle turns the whole material off, relief included.
        gl.uniform1f(e.uRelief, scene.showTextures ? surf.reliefMm : 0)
        gl.uniform1f(e.uStep, surf.normalStepMm)
        gl.uniform1f(e.uGloss, scene.showTextures ? (piece.photoSurface?.gloss ?? surf.gloss) : 0)
        gl.uniform1f(e.uHueDrift, scene.showTextures ? surf.hueDrift : 0)
        gl.uniform1f(e.uThickness, piece.thicknessMm)
        gl.uniform3f(e.uColor, lit.r, lit.g, lit.b)
        gl.uniform1i(e.uTexKind, tex.kind)
        gl.uniform1f(e.uFreq, tex.frequencyPerMm)
        gl.uniform1f(e.uAmp, tex.amplitude)
        gl.uniform1f(e.uAniso, tex.anisotropy)
        photos.bind(piece, resolveSwatch)
        gl.uniform1f(e.uMask, 0.8 + 0.02 * Math.min(10, piece.thicknessMm))
        drawQuad(gl, posBuffer, worldBuffer, e.aScreen, e.aWorld, viewport, piece.bbox)
      }
      gl.disable(gl.SCISSOR_TEST)
      gl.disable(gl.STENCIL_TEST)

      // Lead / solder as black occluders, so the rays are broken into the leaded lattice.
      const o = worldToScreen(viewport, { x: 0, y: 0 })
      const ox = worldToScreen(viewport, { x: 1, y: 0 })
      const pxPerMm = Math.hypot(ox.x - o.x, ox.y - o.y) || 1
      gl.useProgram(emitProgram)
      photos.bind()
      setMaterial(undefined)
      gl.uniform3f(e.uColor, 0, 0, 0)
      gl.uniform1i(e.uTexKind, 0)
      gl.uniform1f(e.uAmp, 0)
      // Zero the material too, or the lattice inherits the last piece's relief and picks up a sheen —
      // it has to stay a pure black occluder.
      gl.uniform1f(e.uRelief, 0)
      gl.uniform1f(e.uGloss, 0)
      gl.uniform1f(e.uHueDrift, 0)
      // 0.5 marks the lattice: black in the emission buffer so it occludes the rays, and flagged so
      // the scatter pass keeps it crisp instead of hazing over it.
      gl.uniform1f(e.uMask, 0.5)
      for (const came of scene.cames) {
        const strip = ribbon(viewport, came.points, Math.max(1.2, (came.widthMm * pxPerMm) / 2))
        if (!strip) continue
        gl.bindBuffer(gl.ARRAY_BUFFER, cameBuffer)
        gl.bufferData(gl.ARRAY_BUFFER, strip.data, gl.DYNAMIC_DRAW)
        gl.enableVertexAttribArray(e.aScreen)
        gl.vertexAttribPointer(e.aScreen, 2, gl.FLOAT, false, 16, 0)
        // Feed world coords too (unused by the black fill, but the attribute must be bound).
        gl.enableVertexAttribArray(e.aWorld)
        gl.vertexAttribPointer(e.aWorld, 2, gl.FLOAT, false, 16, 0)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, strip.count)
      }

      // Solder joints occlude too, so the lattice has no pinholes at its nodes for rays to leak
      // through. Same black fill and lattice marker as the runs.
      for (const joint of scene.joints) {
        const radiusPx = Math.max(1.2, (joint.widthMm * pxPerMm) / 2) * 1.35
        stampDisc(
          gl,
          posBuffer,
          worldBuffer,
          e.aScreen,
          e.aWorld,
          worldToScreen(viewport, joint.at),
          radiusPx,
        )
      }

      // --- Pass 2: scatter + composite to the visible canvas -------------
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.viewport(0, 0, backingW, backingH)
      gl.clearColor(0.015, 0.017, 0.022, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.useProgram(rayProgram)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, emissionTex)
      gl.uniform1i(r.uEmission, 0)
      // vUv is y-up; the incoming sunScreen is y-down normalised.
      gl.uniform2f(r.uSun, scene.sunScreen.x, 1 - scene.sunScreen.y)
      gl.uniform1f(r.uRayStrength, sun.haloIntensity)
      gl.uniform1f(r.uConcentration, sun.haloConcentration)
      const haloGate = sun.aboveHorizon ? sun.haloIntensity * sun.intensity * sun.frontFactor : 0
      gl.uniform1f(r.uHaloBoost, haloGate)
      gl.uniform3f(r.uSunColor, sun.color.r, sun.color.g, sun.color.b)
      gl.uniform1f(r.uPixelsPerMm, viewport.scale * dpr)
      gl.uniform1i(
        r.uProjection,
        scene.projection === 'Wall' ? 1 : scene.projection === 'Floor' ? 2 : 0,
      )
      gl.uniform3f(r.uDirection, sun.inPlaneX, sun.inPlaneY, sun.frontFactor)
      gl.uniform1f(r.uDirect, sun.aboveHorizon ? sun.intensity * sun.frontFactor : 0)
      gl.uniform1i(r.uGrain, scene.photoGrain ? 1 : 0)
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer)
      gl.enableVertexAttribArray(r.aPos)
      gl.vertexAttribPointer(r.aPos, 2, gl.FLOAT, false, 0, 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    dispose() {
      photos.dispose()
      gl.deleteBuffer(posBuffer)
      gl.deleteBuffer(worldBuffer)
      gl.deleteBuffer(cameBuffer)
      gl.deleteBuffer(quadBuffer)
      if (fbo) gl.deleteFramebuffer(fbo)
      if (emissionTex) gl.deleteTexture(emissionTex)
      if (depthStencil) gl.deleteRenderbuffer(depthStencil)
      gl.deleteProgram(emitProgram)
      gl.deleteProgram(rayProgram)
    },
  }
}

/**
 * The sun-lit base colour of a glass piece: its colour tinted by the sun, scaled by transmission and
 * the panel front factor (grazing / behind → dark), plus a faint bloom of the sun colour through
 * transparent glass. Computed on the CPU so the GPU never re-derives the reference maths (F-053
 * discipline). Below the horizon the sun intensity is already 0, so the piece renders near-black.
 */
function sunLit(glass: Rgb, t: number, sun: ResolvedSun): Rgb {
  const front = 0.25 + 0.75 * sun.frontFactor
  const gain = sun.intensity * front * (0.4 + 0.6 * t)
  const bloom = t * 0.12 * sun.intensity * sun.frontFactor
  return {
    r: clamp01(glass.r * sun.color.r * gain + sun.color.r * bloom),
    g: clamp01(glass.g * sun.color.g * gain + sun.color.g * bloom),
    b: clamp01(glass.b * sun.color.b * gain + sun.color.b * bloom),
  }
}

// --- Low-level GL plumbing (kept local so the light renderer stands alone) ---

function stampRing(
  gl: WebGL2RenderingContext,
  posBuffer: WebGLBuffer | null,
  worldBuffer: WebGLBuffer | null,
  aScreen: number,
  aWorld: number,
  viewport: Viewport,
  ring: readonly Vec2[],
): void {
  if (ring.length < 3) return
  const screen = new Float32Array(ring.length * 2)
  const world = new Float32Array(ring.length * 2)
  ring.forEach((p, i) => {
    const s = worldToScreen(viewport, p)
    screen[i * 2] = s.x
    screen[i * 2 + 1] = s.y
    world[i * 2] = p.x
    world[i * 2 + 1] = p.y
  })
  bindAttrib(gl, posBuffer, aScreen, screen, 2)
  bindAttrib(gl, worldBuffer, aWorld, world, 2)
  gl.drawArrays(gl.TRIANGLE_FAN, 0, ring.length)
}

/**
 * Stamp a filled disc in screen space as a triangle fan — used for the solder-joint occluders, where
 * a square quad would leave visible corners sticking out of the lattice.
 */
function stampDisc(
  gl: WebGL2RenderingContext,
  posBuffer: WebGLBuffer | null,
  worldBuffer: WebGLBuffer | null,
  aScreen: number,
  aWorld: number,
  centre: Vec2,
  radiusPx: number,
): void {
  const steps = 12
  const screen = new Float32Array((steps + 2) * 2)
  const world = new Float32Array((steps + 2) * 2)
  screen[0] = centre.x
  screen[1] = centre.y
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2
    screen[(i + 1) * 2] = centre.x + Math.cos(t) * radiusPx
    screen[(i + 1) * 2 + 1] = centre.y + Math.sin(t) * radiusPx
  }
  bindAttrib(gl, posBuffer, aScreen, screen, 2)
  bindAttrib(gl, worldBuffer, aWorld, world, 2)
  gl.drawArrays(gl.TRIANGLE_FAN, 0, steps + 2)
}

function drawQuad(
  gl: WebGL2RenderingContext,
  posBuffer: WebGLBuffer | null,
  worldBuffer: WebGLBuffer | null,
  aScreen: number,
  aWorld: number,
  viewport: Viewport,
  bbox: BBox,
): void {
  const corners: Vec2[] = [
    { x: bbox.min.x, y: bbox.min.y },
    { x: bbox.max.x, y: bbox.min.y },
    { x: bbox.max.x, y: bbox.max.y },
    { x: bbox.min.x, y: bbox.max.y },
  ]
  const order = [0, 1, 2, 0, 2, 3]
  const screen = new Float32Array(order.length * 2)
  const world = new Float32Array(order.length * 2)
  order.forEach((ci, i) => {
    const p = corners[ci]!
    const s = worldToScreen(viewport, p)
    screen[i * 2] = s.x
    screen[i * 2 + 1] = s.y
    world[i * 2] = p.x
    world[i * 2 + 1] = p.y
  })
  bindAttrib(gl, posBuffer, aScreen, screen, 2)
  bindAttrib(gl, worldBuffer, aWorld, world, 2)
  gl.drawArrays(gl.TRIANGLES, 0, order.length)
}

function bindAttrib(
  gl: WebGL2RenderingContext,
  buffer: WebGLBuffer | null,
  loc: number,
  data: Float32Array,
  size: number,
): void {
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW)
  gl.enableVertexAttribArray(loc)
  gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0)
}

/** Interleaved [x, y, across, along] triangle-strip ribbon for a polyline (as in the glass renderer). */
function ribbon(
  viewport: Viewport,
  points: readonly Vec2[],
  halfPx: number,
): { data: Float32Array; count: number } | null {
  if (points.length < 2) return null
  const screen = points.map((p) => worldToScreen(viewport, p))
  const n = screen.length
  const data = new Float32Array(n * 2 * 4)
  for (let i = 0; i < n; i++) {
    const prev = screen[Math.max(0, i - 1)]!
    const next = screen[Math.min(n - 1, i + 1)]!
    let dx = next.x - prev.x
    let dy = next.y - prev.y
    const len = Math.hypot(dx, dy) || 1
    dx /= len
    dy /= len
    const nx = -dy
    const ny = dx
    const cur = screen[i]!
    data[i * 8] = cur.x + nx * halfPx
    data[i * 8 + 1] = cur.y + ny * halfPx
    data[i * 8 + 2] = 1
    data[i * 8 + 3] = 0
    data[i * 8 + 4] = cur.x - nx * halfPx
    data[i * 8 + 5] = cur.y - ny * halfPx
    data[i * 8 + 6] = -1
    data[i * 8 + 7] = 0
  }
  return { data, count: n * 2 }
}

function buildProgram(
  gl: WebGL2RenderingContext,
  vertSrc: string,
  fragSrc: string,
): WebGLProgram | null {
  const vs = compile(gl, gl.VERTEX_SHADER, vertSrc)
  const fs = compile(gl, gl.FRAGMENT_SHADER, fragSrc)
  if (!vs || !fs) return null
  const program = gl.createProgram()
  if (!program) return null
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return null
  }
  return program
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader)
    return null
  }
  return shader
}
