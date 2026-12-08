import * as T from 'three'
import { clamp } from '../core/config'
const vertex =
  'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}'
const film = `
uniform sampler2D frame, depthMap;
uniform vec2 pixel;
uniform float density, time, mono, vignette, quality, nearZ, farZ, impact;
varying vec2 v;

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
vec3 highlight(vec2 uv) {
  vec3 color = texture2D(frame, uv).rgb;
  return color * smoothstep(.78, 2.05, luma(color));
}
vec3 filmic(vec3 x) {
  return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.);
}
vec3 srgb(vec3 x) {
  return mix(12.92 * x, 1.055 * pow(max(x, 0.), vec3(1. / 2.4)) - .055, step(.0031308, x));
}

void main() {
  vec3 color = texture2D(frame, v).rgb;
  vec3 halo = vec3(0.);
  if (quality > .5) {
    float z = depth(v);
    if (z < 37.) {
      float radius = clamp(48. / max(1., z), 2., 13.);
      float angle = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056, .00583715)))) * 6.28318;
      float occlusion = 0.;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * .785398 + angle;
        vec2 offset = vec2(cos(a), sin(a)) * pixel * radius;
        float dz = z - depth(v + offset);
        occlusion += smoothstep(.036, .26, dz) * (1. - smoothstep(.64, 1.45, dz));
      }
      color *= 1. - .30 * occlusion / 8.;
    }
    vec2 spread = pixel * density * 5.;
    vec2 x = vec2(spread.x, 0.);
    vec2 y = vec2(0., spread.y);
    halo = .25 * (highlight(v + x) + highlight(v - x) + highlight(v + y) + highlight(v - y));
  }

  float light = luma(color);
  float shadows = 1. - smoothstep(.07, .43, light);
  float highlights = smoothstep(.26, 1.4, light);
  vec3 graded = mix(vec3(light), color, mix(.88, 1.02, highlights));
  graded *= vec3(1.) + shadows * vec3(-.08, .025, .11) + highlights * vec3(.11, .038, -.085);
  graded += shadows * vec3(.001, .0028, .004);
  float bleed = max(0., luma(halo) - light * .58);
  graded += halo * .10 + bleed * vec3(.22, .063, .024);

  vec3 action = color + halo * .13;
  float hot = smoothstep(1.18, 2.45, action.r) * smoothstep(.43, 1.18, action.r - action.b)
    * smoothstep(.18, .55, action.g / max(.01, action.r));
  float actionLight = luma(action);
  float grey = .008 + pow(max(0., actionLight), 1.13) * 1.12;
  vec3 bw = mix(vec3(.96, .985, 1.) * grey, vec3(1.82, .51, .055) * min(2.3, actionLight + .20), hot * .94);
  vec3 display = srgb(filmic(max(vec3(0.), mix(graded, bw, mono)) * .93));

  vec2 lens = (v * 2. - 1.) * vec2(.94, 1.08);
  float edge = smoothstep(.40, 1.43, length(lens));
  display *= 1. - edge * (vignette + mono * .14);
  vec2 grainPoint = gl_FragCoord.xy / (density * 1.35);
  float frameNumber = mod(floor(time * 24.), 1024.);
  float grain = mix(hash(floor(grainPoint), frameNumber), hash(floor(grainPoint * .48), frameNumber + 31.), .32) - .5;
  float midtone = luma(display);
  display += grain * (mix(.015, .054, 4. * midtone * (1. - midtone)) + mono * .009);
  gl_FragColor = vec4(display + impact * .025, 1.);
}
`
export class Film {
  renderer: T.WebGLRenderer
  private target: T.WebGLRenderTarget
  private scene = new T.Scene()
  private camera = new T.Camera()
  private mat: T.ShaderMaterial
  quality = 1
  vignette = 0.23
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
        quality: { value: 1 },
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
  setQuality(q: number) {
    this.quality = q
    this.scale = q === 0 ? 0.76 : q === 2 ? 1.12 : 1
    this.resize(this.w, this.h)
  }
  render(
    scene: T.Scene,
    cam: T.PerspectiveCamera,
    time: number,
    mono: number,
    impact = 0,
  ) {
    const r = this.renderer,
      u = this.mat.uniforms
    u.time.value = time
    u.mono.value = clamp(mono, 0, 1)
    u.vignette.value = this.vignette
    u.quality.value = this.quality
    u.impact.value = impact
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
