import * as T from 'three'
import { Sculpt } from './scenery'
import { painterlyGround } from './ground-art'
import { Meadow } from './meadow'
import {
  daylight,
  sunDirection,
  resetCanopies,
} from '../render/daylight'
import { Air } from './air'
import { moveClouds } from './clouds'
import { landscapeShadowLayer, WorldVisibility } from './visibility'
import { FollowingSunShadow } from './sun-shadow'
import { Physics } from '../core/physics'
export class World {
  scenery: Sculpt
  grass: Meadow
  air: Air
  sun = new T.DirectionalLight(0xffdfb1, 3.37)
  private env: T.WebGLRenderTarget
  private readonly visible = new WorldVisibility()
  private readonly occluders = new WorldVisibility()
  private readonly shadows = new FollowingSunShadow(this.sun, sunDirection)
  constructor(
    public scene: T.Scene,
    renderer: T.WebGLRenderer,
    physics: Physics,
  ) {
    scene.fog = null
    scene.userData.meadowSkylight = true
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
          glow = .44 * g ** 24,
          sky = T.MathUtils.smoothstep(y, -.16, .4)
        data.set(
          [
            T.MathUtils.lerp(.106, .248, sky) + glow,
            T.MathUtils.lerp(.113, .47, sky) + glow * .85,
            T.MathUtils.lerp(.105, .73, sky) + glow * .63,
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
    scene.environmentIntensity = .64
    t.dispose()
    gen.dispose()
    scene.add(this.sun, this.sun.target)
    scene.add(new T.HemisphereLight(0xb4daff, 0x9eaa8d, .67))
    resetCanopies()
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
    scene.traverse(o => {
      if (o instanceof T.Mesh && o.castShadow && o.layers.isEnabled(landscapeShadowLayer))
        this.occluders.add(o, 16)
    })
    // The moving cloth uses its current geometry whenever the light plate refreshes.
    scene.getObjectByName('Windbanners')?.layers.enable(landscapeShadowLayer)
    for(const name of ['PaintedGround','AncientCanopies']) {
      const mesh=scene.getObjectByName(name)
      if(mesh instanceof T.Mesh)this.visible.add(mesh,name==='PaintedGround'?19:12, this.occluders)
    }
  }
  setShadowQuality(quality: number) {
    this.shadows.setQuality(quality)
  }

  update(t: number, p: T.Vector3, speed: number, cam: T.Camera, windStep = false, gust = 0) {
    this.visible.update(cam)
    if (this.shadows.update(p, cam)) this.occluders.select(this.sun.shadow.getFrustum())
    moveClouds(t)
    this.grass.update(t + gust * 0.28, p, speed, cam, windStep)
    this.scenery.update(t + gust * 0.36)
    this.air.update(t + gust * 0.32, p)
  }
}
