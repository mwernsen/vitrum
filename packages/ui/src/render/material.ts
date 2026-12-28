import { FINISH_KIND, PATTERN_KIND, hexToRgb, type Rgb, type SheetAppearance } from '@vitrum/core'

/** Both shaders supply gnoise, hash and toLinear. No supplier data belongs in these passes. */
export const MATERIAL_GLSL = `
uniform sampler2D uPhoto;
uniform float uPhotoWidth;
uniform float uPhotoHeader;
uniform vec4 uSurface; // relief mm (-1 for colour swatches), radians, distortion, transmission
uniform vec2 uSeeds; // bubble density and radius in mm

float measuredHeight(vec2 p) {
  vec2 pixels=vec2(textureSize(uPhoto,0));
  vec2 uv=p/max(uPhotoWidth,1.0)*vec2(1.,pixels.x/pixels.y);
  float h=texture(uPhoto,uv).r;
  if(uSeeds.x>0.) {
    vec2 grid=p/(uSeeds.y*5.);
    vec2 cell=floor(grid);
    vec2 offset=vec2(hash(cell),hash(cell+7.))*.5+.25;
    float r=length(fract(grid)-offset)*5.;
    h+=step(hash(cell+17.),uSeeds.x)*.55*(1.-smoothstep(.0,1.,r));
  }
  return h;
}
uniform vec3 uWhiteLit;
uniform int uPattern;
uniform int uFinish;
uniform float uGrainMm;
uniform vec3 uAccent;
uniform vec3 uAccentLit;

// The surface height at a point in texture space (world mm), 0..1 — the mirror of @vitrum/core's
// heightField. Each tag is a shape of *surface*: the same field drives the relief normal, the optical
// path length and the brightness, so they cannot disagree with each other.
float heightAt(vec2 q, float freq) {
  vec2 fq = q * freq;
  if (uTexKind == 6) {
    float t = 2.0 * fract(fq.y) - 1.0;
    float rib = sqrt(max(0.0, 1.0 - t*t));
    return mix(rib, .5, smoothstep(.22, .5, fwidth(fq.y)));
  } else if (uTexKind == 1) {
    // hammered: ridged noise gives rounded hollows rather than hills
    return 1.0 - abs(2.0 * gnoise(fq) - 1.0);
  } else if (uTexKind == 2) {
    // seedy: bubbles sit proud in sparse round patches
    return smoothstep(0.72, 0.92, gnoise(fq));
  } else if (uTexKind == 3) {
    return gnoise(vec2(fq.x / uAniso, fq.y));
  } else if (uTexKind == 4) {
    return 0.5 + 0.5 * sin(fq.y * 18.849556 / uAniso + 5.0 * (gnoise(fq * vec2(.23,.42)) - .5)) * (0.6 + 0.4 * gnoise(fq));
  } else if (uTexKind == 5) {
    return gnoise(fq) * 0.6 + gnoise(fq * 2.7) * 0.4;
  }
  // smooth: a faint long roll, so even "flat" glass is not a dead plane
  return gnoise(fq);
}

vec3 surfaceNormal(vec2 q, float blend, inout vec3 col) {
  // Normal by forward differences on the height field: three evaluations, not five, because the
  // field is multi-octave noise and this runs per fragment (FR-6).
  float hfreq = uFreq > 0.0 ? uFreq : 0.04;
  float st = max(uStep, 0.0001);
  float h0 = heightAt(q, hfreq);
  // Reuse the relief sample for transmission, with weaker banding on ripples.
  float modulation = uTexKind == 2 ? -h0 : (2.0*h0-1.0);
  col *= 1.0 + uAmp * modulation * (uTexKind == 4 ? .35 : 1.0);
  float hx = heightAt(q + vec2(st, 0.0), hfreq);
  float hy = heightAt(q + vec2(0.0, st), hfreq);
  vec3 n = normalize(vec3(-(hx - h0) * uRelief / st, -(hy - h0) * uRelief / st, 1.0));

  if(uSurface.x>=0.0 && uPhotoWidth>0.) {
    float c=cos(uSurface.y),s=sin(uSurface.y);
    mat2 turn=mat2(c,s,-s,c);
    vec2 p=transpose(turn)*q;
    float stepMm=max(.08,uPhotoWidth/float(textureSize(uPhoto,0).x));
    vec2 dx=vec2(stepMm,0.);
    vec2 slope=vec2(measuredHeight(p+dx)-measuredHeight(p-dx),
                    measuredHeight(p+dx.yx)-measuredHeight(p-dx.yx))/(2.*stepMm);
    n=normalize(vec3(-turn*slope*uSurface.x,1.));
    col*=uSurface.w;
  }
  // Beer–Lambert: a tilted surface lengthens the optical path, so relief shows up as varying colour
  // *depth* rather than as varying brightness — the thing that makes glass read as a slab. Relative
  // to the reference thickness, so a flat 3 mm sheet reproduces litColor exactly.
  float ratio = (max(uThickness, 0.1) / 3.0) / max(n.z, 0.25);
  col *= pow(max(mix(toLinear(uGlass),toLinear(uAccent),blend), vec3(0.004)), vec3(ratio - 1.0));

  // Hue drift: real cathedral and streaky glass streaks *different colours* together, so warm and
  // cool are pushed in opposite directions rather than the whole piece just dimming.
  float d = gnoise(q * 0.035) - 0.5;
  col *= vec3(1.0 + d * uHueDrift, 1.0 + d * uHueDrift * 0.15, 1.0 - d * uHueDrift);

  // Printed swatches show ribs at an unknown pitch. Avoid a second crossing pattern.
  if (uSurface.x<0. && uPhotoWidth != 0.0 && !(uTexKind == 6 && uPhotoHeader > 0.0)) {
    vec2 pixels = vec2(textureSize(uPhoto,0));
    float w = uPhotoWidth > 0.0 ? uPhotoWidth : 240.0;
    vec2 physical = vec2(w,w*pixels.y/pixels.x);
    // Snell refraction through a slab of soda-lime glass. Keep placement in sheet mm.
    vec3 inside = refract(vec3(0.,0.,-1.),n,1.0/1.52);
    vec2 uv = (q + inside.xy*uThickness/max(-inside.z,.1))/physical;
    if (uPhotoHeader > 0.0) {
      float span = 1.0-uPhotoHeader;
      uv.y = uPhotoHeader + span * (1.0-abs(mod(uv.y/span,2.0)-1.0));
    }
    vec3 sampleRGB = toLinear(texture(uPhoto,uv).rgb);
    if (uPhotoWidth > 0.0) {
      // A backlit photograph already contains absorption at the sample thickness.
      vec3 transmitted = toLinear(uWhiteLit) * pow(max(sampleRGB,vec3(.001)), vec3(1./max(n.z,.25)));
      col = mix(col,transmitted,uPhotoHeader>0.0 ? .78 : .96);
    } else {
      col *= .73 + .54*dot(sampleRGB,vec3(.299,.587,.114));
    }
  }
  return n;
}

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

// A diffuse daylight field viewed through uneven rolled glass. The field stays in
// world space while streaks and surface slopes follow the sheet placement.
vec3 daylight(vec3 col, vec2 q, vec3 n, mat2 rotation, vec3 light) {
  vec2 flow = q * vec2(.021,.048);
  float body = gnoise(flow) - .5;
  float roll = gnoise(q * vec2(.064,.19) + body * 1.8) - .5;
  float fine = gnoise(q * .68) - .5;
  float resolved = 1.0 - smoothstep(.45,2.4,length(fwidth(q)));
  vec2 slope = rotation * (n.xy + vec2(body,roll) * .065 + fine * .016 * resolved);
  vec3 face = normalize(vec3(slope,1.0));
  vec3 transmitted = refract(vec3(0.,0.,-1.),face,1./1.52);
  vec2 exitPoint = vWorld + transmitted.xy*uThickness/max(-transmitted.z,.1);
  vec2 ray = exitPoint * .006 + slope * 2.4 * uSurface.z;
  float sky = gnoise(ray + vec2(2.4,8.1));
  float diffuse = gnoise(ray * 3.2 + 7.3);
  float variation = (sky-.5)*1.6 + (diffuse-.5)*.8;
  float depth = body*.85 + roll*.58 + fine*.38*resolved;
  float detail = uTexKind == 0 ? .43 : .72;
  // Directional window light gives the two faces of a ridge different brightness.
  if(uSurface.x>=0.) {
    float facing=dot(slope,vec2(.88,-.47));
    col *= exp2(clamp(facing*uSurface.z*1.65,-1.25,.65));
  }
  col *= exp2(depth * detail + uGloss * variation * .82);
  // A soft reflected strip of sky breaks up where the face undulates.
  float angle = dot(slope,vec2(.42,.91)) + (sky-.5)*.08;
  float width = .004 + min(.03, fwidth(angle)*.45);
  float ridge = exp(-pow(abs(angle-.021)/width,2.0)) * (.004/width);
  float sheen = uGloss*uGloss * (ridge*.17*detail + .018*smoothstep(-.02,.04,angle));
  // Analytic studio environment: a divided window, cool sky and warm walls.
  vec3 reflected = reflect(normalize(vec3((vWorld-vec2(120.,150.))*.0009,-1.)),face);
  vec2 windowUV = reflected.xy / max(.3,reflected.z) + vec2(.085,.04);
  vec2 border = smoothstep(vec2(.065,.14),vec2(.085,.16),abs(windowUV));
  vec2 frame = smoothstep(vec2(.002),vec2(.009),abs(windowUV));
  float pane = (1.-border.x)*(1.-border.y)*frame.x*frame.y;
  vec3 room = vec3(.14,.105,.08);
  vec3 skyColour = mix(vec3(1.,.94,.85),vec3(.42,.68,1.),smoothstep(-.16,.16,windowUV.y));
  vec3 environment = mix(room,skyColour,pane*(.9+sky));
  return col + light * (sheen * vec3(.85,.94,1.) + .042*uGloss*uGloss*environment);
}
`

// The offscreen target stores glass thickness in alpha .8..1, leaving
// lower values for metal and empty space. Taps are in physical panel mm.
export const EDGE_GLSL = `
uniform float uPixelsPerMm;
vec3 bevel(sampler2D scene, vec2 uv, vec4 surface) {
  if(surface.a < .79) return surface.rgb;
  float thickness = clamp((surface.a-.8)*50.,.1,10.);
  vec2 stepUV = clamp(thickness*uPixelsPerMm*.38,.85,10.)/vec2(textureSize(scene,0));
  float contact = 0.;
  vec2 gradient = vec2(0.);
  for (int i=0;i<8;i++){
    float a = float(i)*.785398;
    vec2 dir = vec2(cos(a),sin(a));
    float edge = 1.-smoothstep(.55,.79,texture(scene,uv+dir*stepUV).a);
    contact += edge;
    gradient -= edge*dir;
  }
  // Sample inward at the cut edge and deepen the tint along its longer optical path.
  vec3 bent = texture(scene,uv+gradient*stepUV*.22).rgb;
  vec3 colour = mix(surface.rgb,bent,contact*.045);
  float path = min(.55,contact*thickness*.028);
  return colour * pow(clamp(colour,vec3(.06),vec3(.88)),vec3(path));
}
`

export function materialUniforms(gl: WebGL2RenderingContext, program: WebGLProgram) {
  const uniform = (name: string) => gl.getUniformLocation(program, name)
  const white = uniform('uWhiteLit')
  const pattern = uniform('uPattern'),
    finish = uniform('uFinish'),
    size = uniform('uGrainMm')
  const accent = uniform('uAccent'),
    accentLit = uniform('uAccentLit')
  return (sheet: SheetAppearance | undefined, illuminate?: (color: Rgb) => Rgb) => {
    if (illuminate) {
      const lit = illuminate({ r: 1, g: 1, b: 1 })
      gl.uniform3f(white, lit.r, lit.g, lit.b)
    }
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
