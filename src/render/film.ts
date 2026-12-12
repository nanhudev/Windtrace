import * as T from 'three'
import { GpuTimer } from './gpu-timer'
import { clamp } from '../core/config'
const vertex =
  'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}'
const film = `
uniform sampler2D frame, depthMap;
uniform vec2 pixel;
uniform float density, mono, vignette, contactAO, nearZ, farZ, impact, cold, meadowSkylight;
uniform vec2 strikeDirection;
uniform float strikeRim, airPressure;
uniform vec2 steelTangent, steelPoint;
uniform float steelSpan;
varying vec2 v;
#include <tonemapping_pars_fragment>

float luma(vec3 color) {
  return dot(color, vec3(.2126, .7152, .0722));
}
float depth(vec2 uv) {
  float d = texture2D(depthMap, uv).r;
  return nearZ * farZ / (farZ - d * (farZ - nearZ));
}
// Filter high-contrast silhouettes in the grade pass so the HUD stays crisp.
vec3 smoothEdges(vec2 uv, vec3 center) {
  vec4 neighbors = sqrt(max(vec4(0.), vec4(
    luma(texture2D(frame, uv + pixel * vec2(-1., -1.)).rgb),
    luma(texture2D(frame, uv + pixel * vec2( 1., -1.)).rgb),
    luma(texture2D(frame, uv + pixel * vec2(-1.,  1.)).rgb),
    luma(texture2D(frame, uv + pixel * vec2( 1.,  1.)).rgb)
  )));
  float middle = sqrt(max(0.,luma(center)));
  float high = max(middle, max(max(neighbors.x,neighbors.y), max(neighbors.z,neighbors.w)));
  float low = min(middle, min(min(neighbors.x,neighbors.y), min(neighbors.z,neighbors.w)));
  if (high - low < max(.06, high * .16)) return center;
  vec2 axis = vec2(neighbors.z + neighbors.w - neighbors.x - neighbors.y,
    neighbors.x + neighbors.z - neighbors.y - neighbors.w);
  float divisor = min(abs(axis.x),abs(axis.y)) + .023 + dot(neighbors,vec4(.02));
  vec2 offset = clamp(axis / divisor, -2., 2.) * pixel * .28;
  return mix(center, .5 * (texture2D(frame,uv+offset).rgb + texture2D(frame,uv-offset).rgb), .8);
}
float highlightWeight(vec3 color) {
  return smoothstep(1.9, 3.4, luma(color));
}
vec3 highlight(vec2 uv) {
  vec3 color = texture2D(frame, uv).rgb;
  return color * highlightWeight(color);
}
vec3 srgb(vec3 x) {
  return mix(12.92 * x, 1.055 * pow(max(x, 0.), vec3(1. / 2.4)) - .055, step(.0031308, x));
}

void main() {
  vec2 source = v;
  if (airPressure > 0.) {
    // A thin strip of displaced scene color runs across the meeting blade edges.
    vec2 delta = (v-steelPoint)/pixel;
    vec2 normal = vec2(-steelTangent.y, steelTangent.x);
    float along = dot(delta,steelTangent)/steelSpan;
    float across = dot(delta,normal)/max(2.,steelSpan*.17);
    float shear = max(0.,1.-along*along) * max(0.,1.-across*across);
    source += normal * pixel * (across * shear * airPressure * 2.25);
  }
  vec3 color = smoothEdges(source, texture2D(frame, source).rgb);
  vec3 halo = vec3(0.);
  if (contactAO > .5) {
    float z = depth(v);
    if (z < 30.) {
      float radius = clamp(39. / max(1., z), 2., 10.);
      float occlusion = 0.;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * .785398 + .392699;
        vec2 offset = vec2(cos(a), sin(a)) * pixel * radius;
        float dz = z - depth(v + offset);
        occlusion += smoothstep(.036, .26, dz) * (1. - smoothstep(.64, 1.45, dz));
      }
      color *= 1. - .115 * occlusion / 8. * (1. - smoothstep(19., 30., z));
    }
    vec2 spread = pixel * density * 4.;
    vec2 x = vec2(spread.x, 0.);
    vec2 y = vec2(0., spread.y);
    halo = .25 * (highlight(v + x) + highlight(v - x) + highlight(v + y) + highlight(v - y));
  }

  // Subtract the source itself so halation spreads only onto darker neighbors.
  vec3 spill = max(vec3(0.), halo - color * highlightWeight(color));
  color += spill * vec3(.037, .032, .026);
  float light = luma(color);
  float hot = smoothstep(1.18, 2.45, color.r) * smoothstep(.43, 1.18, color.r - color.b)
    * smoothstep(.18, .55, color.g / max(.01, color.r));
  float cinnabar = smoothstep(.04,.16,color.r-color.g) * smoothstep(.03,.14,color.r-color.b) *
    (1.-smoothstep(.46,.77,color.g/max(.01,color.r))) * (1.-smoothstep(.7,1.25,color.r));
  float silver = pow(max(light,0.),1.15)*1.28;
  vec3 desaturated = mix(vec3(silver), color, max(hot*.96,cinnabar*.94));
  vec3 exposed = mix(color * mix(1.31,1.19,meadowSkylight), desaturated * 1.19, mono);
  // A small skylight toe separates shaded stone faces while preserving black in the parry grade.
  exposed += vec3(.002, .004, .006) * (1. - smoothstep(.035,.32,light)) * (1. - mono) * meadowSkylight;
  vec3 mapped = ACESFilmicToneMapping(max(vec3(0.), exposed));
  // Recover the amber edge of the parry sparks after the film curve
  // compresses their HDR peaks. Keep the very centre white.
  if (mono > 0. && airPressure > 0.) {
    float distancePx = length((v-steelPoint)/pixel);
    float contact = 1.-smoothstep(steelSpan,steelSpan*2.8,distancePx);
    float warmth = smoothstep(.22,.65,color.r-color.b)*smoothstep(.72,1.72,color.r);
    float rim = contact*warmth*mono*(1.-smoothstep(2.8,6.,color.g));
    mapped *= mix(vec3(1.),vec3(1.,.64,.16),rim);
  }
  float printLight = luma(mapped);
  float shade = 1. - smoothstep(.09,.48,printLight);
  float gold = smoothstep(.51,.96,printLight);
  mapped *= 1. + (shade*vec3(-.009,.009,.021)+gold*vec3(.014,.006,-.008))*(1.-mono);
  mapped *= mix(vec3(1.), vec3(.80, 1.045, 1.09), cold * .42 * (1.-mono));
  vec3 display = srgb(mapped);

  vec2 lens = (v * 2. - 1.) * vec2(.96, 1.04);
  float edge = smoothstep(.68, 1.46, length(lens));
  display *= 1. - edge * (vignette * .34 + mono * .04);
  if (strikeRim > 0.) {
    float strikeEdge = edge * strikeRim;
    float bearing = smoothstep(-.30, .36, dot(v * 2. - 1., strikeDirection * 2. - 1.));
    display = display * (1. - strikeEdge * .16) +
      vec3(.095, .100, .106) * strikeEdge * (.44 + .56 * bearing);
  }
  gl_FragColor = vec4(display + impact * .025, 1.);
}
`
const gaussian = `
uniform sampler2D image;
uniform vec2 stride;
varying vec2 v;
void main() {
  vec3 c = .227027 * texture2D(image, v).rgb;
  c += .316216 * (texture2D(image, v + stride * 1.384615).rgb + texture2D(image, v - stride * 1.384615).rgb);
  c += .070270 * (texture2D(image, v + stride * 3.230769).rgb + texture2D(image, v - stride * 3.230769).rgb);
  gl_FragColor = vec4(c, 1.);
}`

export class Film {
  renderer: T.WebGLRenderer
  private target: T.WebGLRenderTarget
  private scene = new T.Scene()
  private camera = new T.Camera()
  private mat: T.ShaderMaterial
  private screen = new T.PlaneGeometry(2, 2)
  private blurScene = new T.Scene()
  private blurPass: T.ShaderMaterial
  private blurred: [T.WebGLRenderTarget, T.WebGLRenderTarget]
  readonly gpu: GpuTimer
  blur = 0
  autoResolution = true
  resolutionFactor = 1
  profile = false
  cpuFrame = 0
  cpuSimulation = 0
  private frame = 0
  private lensPoint = new T.Vector3()
  private lensEnd = new T.Vector3()
  contactAO = true
  vignette = 0.13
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
    this.gpu = new GpuTimer(this.renderer.getContext() as WebGL2RenderingContext)
    this.target = new T.WebGLRenderTarget(4, 4, {
      type: this.renderer.extensions.has('EXT_color_buffer_float')
        ? T.HalfFloatType
        : T.UnsignedByteType,
      depthBuffer: true,
      samples: 0,
    })
    this.target.depthTexture = new T.DepthTexture(4, 4, T.UnsignedIntType)
    const quarter = () => new T.WebGLRenderTarget(2, 2, { type: this.target.texture.type, depthBuffer: false })
    this.blurred = [quarter(), quarter()]
    this.blurPass = new T.ShaderMaterial({
      depthTest: false, depthWrite: false, vertexShader: vertex, fragmentShader: gaussian,
      uniforms: { image: { value: this.target.texture }, stride: { value: new T.Vector2() } },
    })
    this.blurScene.add(new T.Mesh(this.screen, this.blurPass))
    this.mat = new T.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        frame: { value: this.target.texture },
        depthMap: { value: this.target.depthTexture },
        pixel: { value: new T.Vector2() },
        density: { value: 1 },
        mono: { value: 0 },
        vignette: { value: this.vignette },
        impact: { value: 0 },
        cold: { value: 0 },
        strikeDirection: { value: new T.Vector2(.5, .5) },
        strikeRim: { value: 0 },
        airPressure: { value: 0 },
        steelTangent: { value: new T.Vector2(1,0) },
        steelPoint: { value: new T.Vector2() },
        steelSpan: { value: 1 },
        contactAO: { value: 1 },
        meadowSkylight: { value: 0 },
        nearZ: { value: 0.13 },
        farZ: { value: 320 },
      },
      vertexShader: vertex,
      fragmentShader: film,
    })
    this.scene.add(new T.Mesh(this.screen, this.mat))
  }
  resize(w: number, h: number) {
    this.w = w
    this.h = h
    const ratio = Math.min(devicePixelRatio || 1, 1.5) * this.scale,
      ww = Math.max(2, Math.round(w * ratio)),
      hh = Math.max(2, Math.round(h * ratio))
    this.renderer.setPixelRatio(1)
    this.renderer.setSize(ww, hh, false)
    this.resizeScene()
  }
  private resizeScene() {
    const ww = Math.max(2, Math.round(this.canvas.width * this.resolutionFactor))
    const hh = Math.max(2, Math.round(this.canvas.height * this.resolutionFactor))
    this.target.setSize(ww, hh)
    for (const target of this.blurred) target.setSize(Math.max(2, Math.ceil(ww / 4)), Math.max(2, Math.ceil(hh / 4)))
    this.mat.uniforms.pixel.value.set(1 / ww, 1 / hh)
    this.mat.uniforms.density.value = ww / this.w
  }
  setAdaptiveScale(scale: number) {
    if (this.resolutionFactor === scale) return
    this.resolutionFactor = scale
    this.resizeScene()
  }
  async warm(scene: T.Scene, camera: T.Camera) {
    const renderer = this.renderer, old = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    const world = renderer.compileAsync(scene, camera)
    renderer.setRenderTarget(this.blurred[0])
    const blur = renderer.compileAsync(this.blurScene, this.camera)
    renderer.setRenderTarget(null)
    const grade = renderer.compileAsync(this.scene, this.camera)
    renderer.setRenderTarget(old)
    await Promise.all([world, blur, grade])
  }
  setResolutionScale(scale: number) {
    if (this.scale === scale) return
    this.scale = scale
    this.resize(this.w, this.h)
  }
  render(
    scene: T.Scene,
    cam: T.PerspectiveCamera,
    _time: number,
    mono: number,
    impact = 0,
    cold = 0,
    hitCenter?: T.Vector3,
    hitRim = 0,
    parryRefraction = 0,
    hitDirection?: T.Vector3,
  ) {
    const r = this.renderer,
      u = this.mat.uniforms
    u.mono.value = clamp(mono, 0, 1)
    u.vignette.value = this.vignette
    u.contactAO.value = this.contactAO && !this.blur ? 1 : 0
    u.impact.value = impact
    u.cold.value = clamp(cold, 0, 1)
    u.meadowSkylight.value = scene.userData.meadowSkylight ? 1 : 0
    u.nearZ.value = cam.near
    u.farZ.value = cam.far
    u.strikeRim.value = hitRim
    u.airPressure.value = 0
    if (hitCenter && (hitRim > 0 || parryRefraction > 0)) {
      const point = this.lensPoint.copy(hitCenter).project(cam)
      const visible = point.z > -1 && point.z < 1
      const x = visible ? clamp(point.x * .5 + .5, .08, .92) : .5
      const y = visible ? clamp(point.y * .5 + .5, .08, .92) : .5
      u.strikeDirection.value.set(x, y)
      if (visible && parryRefraction > 0 && !this.blur) {
        u.steelPoint.value.set(point.x*.5+.5, point.y*.5+.5)
        const dx = this.target.width * .5, dy = this.target.height * .5
        const tangent: T.Vector2 = u.steelTangent.value
        if (hitDirection) {
          const end = this.lensEnd.copy(hitCenter).addScaledVector(hitDirection,.38).project(cam)
          tangent.set((end.x-point.x)*dx, (end.y-point.y)*dy)
        } else tangent.set(0,0)
        const span = tangent.length()
        if (span < .01) tangent.set(1,0)
        else tangent.multiplyScalar(1/span)
        u.steelSpan.value = clamp(span, 6, 42)
        u.airPressure.value = clamp(parryRefraction, 0, 1)
      }
    }
    r.info.reset()
    const measure = this.profile && ++this.frame % 8 === 0
    if (measure) this.gpu.begin(0)
    r.setRenderTarget(this.target)
    r.render(scene, cam)
    if (measure) { this.gpu.end(); this.gpu.begin(1) }
    u.frame.value = this.target.texture
    if (this.blur > 0) {
      const [horizontal, vertical] = this.blurred, pass = this.blurPass.uniforms
      const radius = this.blur * 1.25
      pass.image.value = this.target.texture
      pass.stride.value.set(radius / horizontal.width, 0)
      r.setRenderTarget(horizontal)
      r.render(this.blurScene, this.camera)
      pass.image.value = horizontal.texture
      pass.stride.value.set(0, radius / vertical.height)
      r.setRenderTarget(vertical)
      r.render(this.blurScene, this.camera)
      u.frame.value = vertical.texture
    }
    r.setRenderTarget(null)
    r.render(this.scene, this.camera)
    if (measure) this.gpu.end()
    this.lastDraws = r.info.render.calls
    this.lastTriangles = r.info.render.triangles
  }
}
