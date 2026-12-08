import * as T from 'three'
import { Sculpt } from './scenery'
import { painterlyGround } from './ground-art'
import { Meadow } from './meadow'
import {
  daylight,
  sunDirection,
  sunOffset,
} from '../render/daylight'
import { Air } from './air'
import { cloudShader, cloudUniforms, moveClouds } from './clouds'
import { distantRidges } from './ridges'
import { Physics } from '../core/physics'
const skyFrag = `
varying vec3 dir;
uniform vec3 key;

${cloudShader}
void main() {
  vec3 d = normalize(dir);
  float h = clamp(d.y, 0., 1.);
  vec3 sky = mix(vec3(.39, .50, .54), vec3(.051, .161, .265), pow(h, .48));
  float facing = max(0., dot(d, key));
  sky += vec3(.43, .215, .075) * pow(facing, 15.);
  float cloudHeight = 47.;
  vec2 cloudPoint = cameraPosition.xz + d.xz * (cloudHeight - cameraPosition.y) / max(d.y,.10);
  float field = cloudCover(cloudPoint - cloudHeight * key.xz / key.y);
  float cloud = smoothstep(.41,.70,field) * smoothstep(.035,.16,h);
  vec3 vapor = mix(vec3(.43,.49,.53), vec3(.92,.88,.76), smoothstep(.44,.74,field));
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
  private birds: T.InstancedMesh
  private bird = new T.Object3D()
  private env: T.WebGLRenderTarget
  private shadowQuality = 1
  constructor(
    public scene: T.Scene,
    renderer: T.WebGLRenderer,
    physics: Physics,
  ) {
    scene.fog = null
    const skyMat = new T.ShaderMaterial({
      uniforms: { ...cloudUniforms, key: { value: sunDirection } },
      vertexShader:
        'varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position.z=gl_Position.w*.99999;}',
      fragmentShader: skyFrag,
      side: T.BackSide,
      depthWrite: false,
      fog: false,
    })
    this.sky = new T.Mesh(new T.SphereGeometry(220, 28, 16), skyMat)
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
    this.scenery = new Sculpt(scene, physics)
    scene.add(distantRidges())
    this.scenery.build()
    scene.add(painterlyGround(this.scenery.contacts))
    this.grass = new Meadow(scene, this.scenery.contacts)
    this.air = new Air(scene, this.grass.sources)
    this.birds = this.flock()
    scene.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      const style = o.name === 'distant' ? 'distant' :
        o.name === 'stone' ? 'stone' : ['bark', 'leaves', 'Windbanners'].includes(o.name) ? 'scenery' : 'surface'
      for (const mat of Array.isArray(o.material) ? o.material : [o.material])
        if (mat.isMeshStandardMaterial || mat.isMeshLambertMaterial)
          daylight(mat, style)
    })
  }
  setShadowQuality(quality: number) {
    if (quality === this.shadowQuality) return
    this.shadowQuality = quality
    const shadow = this.sun.shadow
    const size = [1536, 3072, 4096][quality]
    shadow.map?.dispose()
    shadow.map = null
    shadow.mapSize.set(size, size)
    shadow.needsUpdate = true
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
  update(t: number, p: T.Vector3, speed: number, cam: T.Camera, windStep = false, gust = 0) {
    this.sky.position.copy(cam.position)
    moveClouds(t)
    this.grass.update(t + gust * 0.28, p, speed, cam, windStep)
    this.scenery.update(t + gust * 0.36)
    this.air.update(t + gust * 0.32, p)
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
