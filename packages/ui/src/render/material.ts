import { FINISH_KIND, PATTERN_KIND, hexToRgb, type Rgb, type SheetAppearance } from '@vitrum/core'

/** Both shaders supply gnoise, hash and toLinear. No supplier data belongs in these passes. */
export const MATERIAL_GLSL = `
uniform int uPattern;
uniform int uFinish;
uniform float uGrainMm;
uniform vec3 uAccent;
uniform vec3 uAccentLit;

float pigmentMix(vec2 q){
  if(uPattern==0) return 0.0;
  vec2 uv=q/max(uGrainMm,1.0);
  float drift=gnoise(uv*vec2(.65,.85))-.5;
  float band=uv.y+drift*1.6;
  if(uPattern==3) return smoothstep(.33,.67,gnoise(uv));
  if(uPattern==4) return smoothstep(.3,.75,sin(6.2831853*band+3.0*gnoise(uv)));
  if(uPattern==2) return smoothstep(.4,.6,gnoise(vec2(uv.x*.35,band*2.7)));
  return .8*smoothstep(.52,.72,gnoise(vec2(uv.x*.52,band*5.0)));
}

vec3 finishLight(vec2 q,vec3 n) {
  if(uFinish==1) {
    float phase=12.0*gnoise(q*.012)+5.0*(n.x+n.y);
    return .045*(1.0+cos(phase+vec3(0.,2.094,4.189)));
  }
  if(uFinish==2) return vec3(.035);
  if(uFinish==3) {
    float coverage=1.0-smoothstep(.25,1.5,length(fwidth(q)));
    return vec3(.35*mix(.014,step(.986,hash(floor(q*2.0))),coverage));
  }
  return vec3(0.);
}
`

export function materialUniforms(gl: WebGL2RenderingContext, program: WebGLProgram) {
  const uniform = (name: string) => gl.getUniformLocation(program, name)
  const pattern = uniform('uPattern'),
    finish = uniform('uFinish'),
    size = uniform('uGrainMm')
  const accent = uniform('uAccent'),
    accentLit = uniform('uAccentLit')
  return (sheet: SheetAppearance | undefined, illuminate?: (color: Rgb) => Rgb) => {
    const kind = sheet?.pattern && sheet.accentColor && illuminate ? PATTERN_KIND[sheet.pattern] : 0
    gl.uniform1i(pattern, kind)
    gl.uniform1i(finish, sheet?.finish ? FINISH_KIND[sheet.finish] : 0)
    if (kind && sheet?.accentColor && illuminate) {
      const rgb = hexToRgb(sheet.accentColor)
      const lit = illuminate(rgb)
      gl.uniform1f(size, sheet.grainMm ?? 36)
      gl.uniform3f(accent, rgb.r, rgb.g, rgb.b)
      gl.uniform3f(accentLit, lit.r, lit.g, lit.b)
    }
  }
}
