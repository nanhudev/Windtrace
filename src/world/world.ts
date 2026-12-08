import * as T from 'three'
import { height, groundGrid, track } from './terrain'
import { Sculpt, surface } from './scenery'
import { Meadow } from './meadow'
import {
  daylight,
  daylightTime,
  sunDirection,
  sunOffset,
} from '../render/daylight'
import { Air } from './air'
import { Physics } from '../core/physics'
import { clamp, rng } from '../core/config'
const skyFrag = `
varying vec3 dir;
uniform float time;
uniform vec3 key;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
    mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}
float cloudShape(vec2 p) {
  return noise(p) * .52 + noise(p * 2.13 + 1.2) * .265
    + noise(p * 4.53 + 5.) * .142 + noise(p * 9.3) * .073;
}
void main() {
  vec3 d = normalize(dir);
  float h = clamp(d.y, 0., 1.);
  vec3 sky = mix(vec3(.39, .50, .54), vec3(.051, .161, .265), pow(h, .48));
  float facing = max(0., dot(d, key));
  sky += vec3(.43, .215, .075) * pow(facing, 15.);
  vec2 cloudUV = d.xz / (max(0., d.y) + .105);
  vec2 p = cloudUV * vec2(1.6, 3.35) + vec2(time * .0027, time * .0013);
  float field = cloudShape(p * .87) + .07 * sin(p.y * 4.);
  float cloud = smoothstep(.55, .69, field) * smoothstep(.014, .12, h);
  vec3 vapor = mix(vec3(.48, .52, .54), vec3(1.01, .94, .81), smoothstep(.51, .70, field));
  sky = mix(sky, vapor, cloud * .64);
  sky += vec3(1.45, .95, .49) * smoothstep(.9991, .9997, facing) * (1. - cloud * .55);
  gl_FragColor = vec4(sky, 1.);
}`

const flockSize = 10
export class World {
  scenery: Sculpt
  grass: Meadow
  air: Air
  sun = new T.DirectionalLight(0xffd9ad, 3.25)
  sky: T.Mesh
  private skyMat: T.ShaderMaterial
  private birds: T.InstancedMesh
  private bird = new T.Object3D()
  private env: T.WebGLRenderTarget
  constructor(
    public scene: T.Scene,
    renderer: T.WebGLRenderer,
    physics: Physics,
  ) {
    scene.fog = null
    this.skyMat = new T.ShaderMaterial({
      uniforms: { time: { value: 0 }, key: { value: sunDirection } },
      vertexShader:
        'varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position.z=gl_Position.w*.99999;}',
      fragmentShader: skyFrag,
      side: T.BackSide,
      depthWrite: false,
      fog: false,
    })
    this.sky = new T.Mesh(new T.SphereGeometry(220, 28, 16), this.skyMat)
    this.sky.frustumCulled = false
    this.sky.renderOrder = -10
    scene.add(this.sky)
    // A procedural high-dynamic-range panorama provides directional sky irradiance, a warm ground bounce and metallic reflections.
    const w = 128,
      h = 64,
      data = new Float32Array(w * h * 4),
      sunDir = sunDirection,
      d = new T.Vector3()
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const phi = ((i + 0.5) / w - 0.5) * Math.PI * 2,
          lat = ((j + 0.5) / h - 0.5) * Math.PI
        d.set(
          Math.cos(phi) * Math.cos(lat),
          Math.sin(lat),
          Math.sin(phi) * Math.cos(lat),
        )
        const y = d.y,
          g = Math.max(0, d.dot(sunDir)),
          glow = 0.4 * g ** 22 + 4.6 * g ** 164
        data.set(
          [
            y > 0 ? 0.19 + 0.10 * y + glow : 0.055 + 0.026 * (1 + y),
            y > 0 ? 0.31 + 0.18 * y + glow * 0.72 : 0.051 + 0.026 * (1 + y),
            y > 0 ? 0.43 + 0.25 * y + glow * 0.45 : 0.026 + 0.019 * (1 + y),
            1,
          ],
          (j * w + i) * 4,
        )
      }
    const t = new T.DataTexture(data, w, h, T.RGBAFormat, T.FloatType)
    t.mapping = T.EquirectangularReflectionMapping
    t.needsUpdate = true
    const gen = new T.PMREMGenerator(renderer)
    this.env = gen.fromEquirectangular(t)
    scene.environment = this.env.texture
    scene.environmentIntensity = 0.32
    t.dispose()
    gen.dispose()
    // Static geometry keeps a real sun shadow for the entire route. Moving
    // actors and fragments use the contact shadow and near-field occlusion.
    scene.traverse((o) => {
      o.castShadow = false
    })
    const sun = this.sun
    sun.target.position.set(1, 1, -19)
    sun.position.copy(sun.target.position).addScaledVector(sunOffset, 2.5)
    sun.castShadow = true
    sun.shadow.mapSize.set(3072, 3072)
    sun.shadow.camera.left = -69
    sun.shadow.camera.right = 69
    sun.shadow.camera.top = 47
    sun.shadow.camera.bottom = -47
    sun.shadow.camera.near = 0.5
    sun.shadow.camera.far = 218
    sun.shadow.bias = -0.00011
    sun.shadow.normalBias = 0.021
    sun.shadow.radius = 1.71
    sun.shadow.autoUpdate = false
    sun.shadow.needsUpdate = true
    scene.add(sun, sun.target)
    scene.add(new T.HemisphereLight(0xb9d2eb, 0x807050, 0.30))
    const g = groundGrid(),
      geo = new T.BufferGeometry(),
      colors = [],
      uv = [],
      c = new T.Color(),
      sage = new T.Color('#69894d'),
      gold = new T.Color('#98a663'),
      shade = new T.Color('#578055'),
      road = new T.Color('#a79676')
    for (let i = 0; i < g.p.length; i += 3) {
      const x = g.p[i],
        z = g.p[i + 2],
        m =
          0.5 +
          0.5 *
            Math.sin(x * 0.11 + Math.sin(z * 0.13) * 2) *
            Math.cos(z * 0.08 + x * 0.02)
      c.copy(sage)
        .lerp(gold, m * 0.88)
        .lerp(shade, clamp((height(x, z) - 0.8) * 0.1, 0, 0.46))
        .lerp(road, clamp((3.0 - track(x, z)) / 1.5, 0, 1) * 0.9)
      colors.push(c.r, c.g, c.b)
      uv.push(x * 0.29, z * 0.29)
    }
    geo.setAttribute('position', new T.BufferAttribute(g.p, 3))
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    geo.setIndex(new T.BufferAttribute(g.ix, 1))
    geo.computeVertexNormals()
    const ground = new T.Mesh(geo, surface('grass', 0.95))
    ground.receiveShadow = true
    scene.add(ground)
    this.scenery = new Sculpt(scene, physics)
    this.mountains()
    this.scenery.build()
    this.grass = new Meadow(scene)
    this.air = new Air(scene, this.grass.sources)
    this.birds = this.flock()
    scene.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      for (const mat of Array.isArray(o.material) ? o.material : [o.material])
        if (mat.isMeshStandardMaterial || mat.isMeshLambertMaterial)
          daylight(mat, o.name === 'distant' ? 'distant' : o.name === 'stone' ? 'stone' : 'surface')
    })
  }
  private mountains() {
    const sc = this.scenery,
      rr = rng(6031)
    // Interlocking ridges lead from cool distant summits to warmer, lower foothills.
    for (let layer = 0; layer < 3; layer++) {
      const base = [184, 143, 105][layer],
        n = [106, 91, 74][layer],
        points: [number, number, number][][] = []
      const colors = [
        ['#6b929e', '#a4b4af', '#c4c9b7', '#718e98'],
        ['#618890', '#8ca59d', '#a5b2a2', '#637f85'],
        ['#597a69', '#799178', '#889a7e', '#688575'],
      ][layer]
      const f = (a: number) =>
        Math.max(0, Math.cos(a * 5 + layer * 0.71)) ** 3 +
        0.62 * Math.max(0, Math.cos(a * 9.0 - 0.63)) ** 4
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.283 + layer * 0.17,
          peak = f(a),
          hh =
            [19, 13, 6.9][layer] +
            peak * [28, 20, 8][layer] +
            rr() * [8, 5.3, 3][layer],
          rad = base + rr() * 8
        points.push(
          [0, 1, 2, 3, 4].map((j) => {
            const ratio = [0, 0.22, 0.48, 0.73, 1][j],
              r = rad - (1 - ratio) * (13 + rr() * 4),
              ang = a + Math.sin(i * 2.2 + j * 0.55) * (1 - ratio) * 0.018
            return [
              Math.sin(ang) * r,
              j === 0 ? -3 : hh * ratio + rr() * 0.8,
              Math.cos(ang) * r,
            ] as [number, number, number]
          }),
        )
      }
      for (let i = 0; i < n; i++) {
        const k = (i + 1) % n,
          slope = points[k][4][1] - points[i][4][1]
        for (let j = 0; j < 4; j++) {
          const left = slope > 1 ? 1 : 0,
            color =
              j === 3 && layer === 0 && points[i][4][1] > 40 && slope > 0
                ? 2
                : left
          sc.tri(
            'distant',
            points[i][j],
            points[k][j + 1],
            points[k][j],
            colors[color],
            0.88 + rr() * 0.17,
          )
          sc.tri(
            'distant',
            points[i][j],
            points[i][j + 1],
            points[k][j + 1],
            colors[slope < -0.6 ? 3 : color],
            0.95 + rr() * 0.12,
          )
        }
      }
    }
  }
  private flock() {
    const g = new T.BufferGeometry()
    g.setAttribute(
      'position',
      new T.Float32BufferAttribute(
        [
          -0.43, 0, 0.005, -0.12, 0.1, 0.04, 0, 0, -0.025, 0, 0, -0.025, 0.12,
          0.1, 0.04, 0.43, 0, 0.005,
        ],
        3,
      ),
    )
    const m = new T.MeshBasicMaterial({ color: 0x4d655e, side: T.DoubleSide })
    const birds = new T.InstancedMesh(g, m, flockSize)
    birds.name = 'DistantWindFlock'
    birds.instanceMatrix.setUsage(T.DynamicDrawUsage)
    birds.boundingSphere = new T.Sphere(new T.Vector3(-3, 15, -34), 19)
    this.scene.add(birds)
    return birds
  }
  update(t: number, p: T.Vector3, speed: number, cam: T.Camera, windStep = false) {
    this.sky.position.copy(cam.position)
    this.skyMat.uniforms.time.value = t
    daylightTime.value = t
    this.grass.update(t, p, speed, cam, windStep)
    this.scenery.update(t)
    this.air.update(t, p)
    const bird = this.bird
    for (let i = 0; i < flockSize; i++) {
      const a = t * 0.052 + i * 0.155
      bird.position.set(
        -8 + i * 1.12 + Math.sin(a) * 8,
        15 + Math.sin(a * 0.8 + i * 0.47) * 1.07,
        -31 - i * 0.69 + Math.cos(a) * 3,
      )
      bird.rotation.set(0, 0.45 + Math.sin(a) * 0.3, 0.13 * Math.sin(t * 3 + i))
      bird.scale.y = 0.6 + Math.sin(t * 4 + i) * 0.55
      bird.updateMatrix()
      this.birds.setMatrixAt(i, bird.matrix)
    }
    this.birds.instanceMatrix.needsUpdate = true
  }
}
