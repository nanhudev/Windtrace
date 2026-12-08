import * as T from 'three'
import { clamp } from '../core/config'
const vertex =
  'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}'
const film = `
uniform sampler2D frame, depthMap;
uniform vec2 pixel;
uniform float density, time, mono, vignette, contactAO, nearZ, farZ, impact, blur, slash, cold;
varying vec2 v;
#include <tonemapping_pars_fragment>

float luma(vec3 color) {
  return dot(color, vec3(.2126, .7152, .0722));
}
float depth(vec2 uv) {
  float d = texture2D(depthMap, uv).r;
  return nearZ * farZ / (farZ - d * (farZ - nearZ));
}
float hash(vec2 p, float seed) {
  vec3 q = fract(vec3(p, seed) * vec3(.1031, .11369, .13787));
  q += dot(q, q.yzx + 19.19);
  return fract((q.x + q.y) * q.z);
}
float highlightWeight(vec3 color) {
  return smoothstep(1.15, 2.8, luma(color));
}
vec3 highlight(vec2 uv) {
  vec3 color = texture2D(frame, uv).rgb;
  return color * highlightWeight(color);
}
vec3 srgb(vec3 x) {
  return mix(12.92 * x, 1.055 * pow(max(x, 0.), vec3(1. / 2.4)) - .055, step(.0031308, x));
}

void main() {
  vec3 color = texture2D(frame, v).rgb;
  if (blur > .005) {
    float z = depth(v);
    float radius = (5. + 5. * smoothstep(1.5, 21., z)) * blur * density;
    vec3 focus = color * 2.;
    for (int i=0; i<8; i++) {
      float angle = float(i) * .785398;
      focus += texture2D(frame, v + pixel * vec2(cos(angle),sin(angle)) * radius).rgb;
    }
    color = focus * .10;
  }
  vec3 halo = vec3(0.);
  if (contactAO > .5) {
    float z = depth(v);
    if (z < 37.) {
      float radius = clamp(48. / max(1., z), 2., 13.);
      float angle = .392699 + mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.) * .19635;
      float occlusion = 0.;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * .785398 + angle;
        vec2 offset = vec2(cos(a), sin(a)) * pixel * radius;
        float dz = z - depth(v + offset);
        occlusion += smoothstep(.036, .26, dz) * (1. - smoothstep(.64, 1.45, dz));
      }
      color *= 1. - .29 * occlusion / 8. * (1. - blur * .8);
    }
    vec2 spread = pixel * density * 4.;
    vec2 x = vec2(spread.x, 0.);
    vec2 y = vec2(0., spread.y);
    halo = .25 * (highlight(v + x) + highlight(v - x) + highlight(v + y) + highlight(v - y));
  }

  // Subtract the source itself so halation spreads only onto darker neighbors.
  vec3 spill = max(vec3(0.), halo - color * highlightWeight(color));
  color += spill * vec3(.060, .046, .032);
  float light = luma(color);
  float hot = smoothstep(1.18, 2.45, color.r) * smoothstep(.43, 1.18, color.r - color.b)
    * smoothstep(.18, .55, color.g / max(.01, color.r));
  float cinnabar = smoothstep(.04,.16,color.r-color.g) * smoothstep(.03,.14,color.r-color.b) *
    (1.-smoothstep(.46,.77,color.g/max(.01,color.r))) * (1.-smoothstep(.7,1.25,color.r));
  float violet = smoothstep(1.05, 2.48, color.b) * smoothstep(.28, 1.18, color.b - color.g)
    * smoothstep(.27, .51, color.r / max(.01, color.b)) * slash;
  float silver = pow(max(light,0.),1.15)*1.28;
  vec3 desaturated = mix(vec3(silver), color, max(hot*.96,max(cinnabar,violet)*.94));
  vec3 exposed = mix(color * 1.32, desaturated * 1.19, mono);
  vec3 mapped = ACESFilmicToneMapping(max(vec3(0.), exposed));
  float printLight = luma(mapped);
  float shade = 1. - smoothstep(.09,.48,printLight);
  float gold = smoothstep(.51,.96,printLight);
  mapped *= 1. + (shade*vec3(-.035,.033,.059)+gold*vec3(.056,.020,-.039))*(1.-mono);
  mapped *= mix(vec3(1.), vec3(.80, 1.045, 1.09), cold * .42 * (1.-mono));
  vec3 display = srgb(mapped);

  vec2 lens = (v * 2. - 1.) * vec2(.96, 1.04);
  float edge = smoothstep(.68, 1.46, length(lens));
  display *= 1. - edge * (vignette * .48 + mono * .04);
  float frameNumber = mod(floor(time * 24.), 1024.);
  display += (hash(floor(gl_FragCoord.xy), frameNumber) - .5) * .0014;
  gl_FragColor = vec4(display + impact * .025, 1.);
}
`
export class Film {
  renderer: T.WebGLRenderer
  private target: T.WebGLRenderTarget
  private scene = new T.Scene()
  private camera = new T.Camera()
  private mat: T.ShaderMaterial
  contactAO = true
  vignette = 0.23
  blur = 0
  scale = 1
  w = 1
  h = 1
  lastDraws = 0
  lastTriangles = 0
  constructor(public canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({
      canvas,
      alpha: false,
      antialias: false,
      powerPreference: 'high-performance',
    })
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = T.PCFShadowMap
    this.renderer.toneMapping = T.NoToneMapping
    this.renderer.info.autoReset = false
    this.target = new T.WebGLRenderTarget(4, 4, {
      type: this.renderer.extensions.has('EXT_color_buffer_float')
        ? T.HalfFloatType
        : T.UnsignedByteType,
      depthBuffer: true,
      samples: 0,
    })
    this.target.depthTexture = new T.DepthTexture(4, 4, T.UnsignedIntType)
    this.mat = new T.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        frame: { value: this.target.texture },
        depthMap: { value: this.target.depthTexture },
        pixel: { value: new T.Vector2() },
        density: { value: 1 },
        time: { value: 0 },
        mono: { value: 0 },
        vignette: { value: 0.23 },
        impact: { value: 0 },
        blur: { value: 0 },
        slash: { value: 0 },
        cold: { value: 0 },
        contactAO: { value: 1 },
        nearZ: { value: 0.13 },
        farZ: { value: 320 },
      },
      vertexShader: vertex,
      fragmentShader: film,
    })
    this.scene.add(new T.Mesh(new T.PlaneGeometry(2, 2), this.mat))
  }
  resize(w: number, h: number) {
    this.w = w
    this.h = h
    const ratio = Math.min(devicePixelRatio || 1, 1.5) * this.scale,
      ww = Math.max(2, Math.round(w * ratio)),
      hh = Math.max(2, Math.round(h * ratio))
    this.renderer.setPixelRatio(1)
    this.renderer.setSize(ww, hh, false)
    this.target.setSize(ww, hh)
    this.mat.uniforms.pixel.value.set(1 / ww, 1 / hh)
    this.mat.uniforms.density.value = ratio
  }
  setResolutionScale(scale: number) {
    if (this.scale === scale) return
    this.scale = scale
    this.resize(this.w, this.h)
  }
  render(
    scene: T.Scene,
    cam: T.PerspectiveCamera,
    time: number,
    mono: number,
    impact = 0,
    slash = false,
    cold = 0,
  ) {
    const r = this.renderer,
      u = this.mat.uniforms
    u.time.value = time
    u.mono.value = clamp(mono, 0, 1)
    u.vignette.value = this.vignette
    u.contactAO.value = this.contactAO ? 1 : 0
    u.impact.value = impact
    u.blur.value = this.blur
    u.slash.value = slash ? 1 : 0
    u.cold.value = clamp(cold, 0, 1)
    u.nearZ.value = cam.near
    u.farZ.value = cam.far
    r.info.reset()
    r.setRenderTarget(this.target)
    r.render(scene, cam)
    r.setRenderTarget(null)
    r.render(this.scene, this.camera)
    this.lastDraws = r.info.render.calls
    this.lastTriangles = r.info.render.triangles
  }
}
