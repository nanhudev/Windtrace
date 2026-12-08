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
import { moveClouds } from './clouds'
import { landscapeShadowLayer, WorldVisibility } from './visibility'
import { Physics } from '../core/physics'
export class World {
  scenery: Sculpt
  grass: Meadow
  air: Air
  sun = new T.DirectionalLight(0xffd5a0, 4.05)
  private env: T.WebGLRenderTarget
  private readonly visible = new WorldVisibility()
  private shadowQuality = 1
  constructor(
    public scene: T.Scene,
    renderer: T.WebGLRenderer,
    physics: Physics,
  ) {
    scene.fog = null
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
            y > 0 ? 0.24 + 0.12 * y + glow : 0.078 + 0.034 * (1 + y),
            y > 0 ? 0.38 + 0.19 * y + glow * 0.77 : 0.064 + 0.034 * (1 + y),
            y > 0 ? 0.53 + 0.24 * y + glow * 0.52 : 0.045 + 0.028 * (1 + y),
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
    scene.environmentIntensity = 0.52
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
    sun.shadow.camera.layers.enable(landscapeShadowLayer)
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
    scene.add(new T.HemisphereLight(0xb8dcff, 0x9b886d, 0.66))
    this.scenery = new Sculpt(scene, physics)
    this.scenery.build()
    scene.add(painterlyGround(this.scenery.contacts, this.scenery.solids))
    this.grass = new Meadow(scene, this.scenery.contacts)
    this.air = new Air(scene, this.grass.sources)
    scene.traverse((o) => {
      if (!(o instanceof T.Mesh)) return
      const style = o.name === 'PaintedGround' ? 'terrain' : o.name === 'AncientCanopies' ? 'canopy' :
        o.name === 'Windbanners' ? 'scenery' : 'surface'
      for (const mat of Array.isArray(o.material) ? o.material : [o.material])
        if (mat.isMeshStandardMaterial || mat.isMeshLambertMaterial)
          daylight(mat, style)
    })
    for(const name of ['PaintedGround','AncientCanopies']) {
      const mesh=scene.getObjectByName(name)
      if(mesh instanceof T.Mesh)this.visible.add(mesh,name==='PaintedGround'?19:12)
    }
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

  update(t: number, p: T.Vector3, speed: number, cam: T.Camera, windStep = false, gust = 0) {
    this.visible.update(cam)
    moveClouds(t)
    this.grass.update(t + gust * 0.28, p, speed, cam, windStep)
    this.scenery.update(t + gust * 0.36)
    this.air.update(t + gust * 0.32, p)
  }
}
