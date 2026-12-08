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
import { meadowClock, moveClouds } from './clouds'
import { landscapeShadowLayer, WorldVisibility } from './visibility'
import { Physics } from '../core/physics'
const shadowHalfSpan = 53
const sunRight = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), sunDirection).normalize()
const sunUp = new T.Vector3().crossVectors(sunDirection, sunRight)

// Snap in the light's image plane, including when the player ascends the northern terrace.
export function snapSunTarget(out: T.Vector3, focus: T.Vector3, resolution: number) {
  const texel = (2 * shadowHalfSpan) / resolution
  const x = focus.dot(sunRight), y = focus.dot(sunUp)
  return out.copy(focus)
    .addScaledVector(sunRight, Math.round(x / texel) * texel - x)
    .addScaledVector(sunUp, Math.round(y / texel) * texel - y)
}

export class World {
  scenery: Sculpt
  grass: Meadow
  air: Air
  sun = new T.DirectionalLight(0xffdfb1, 3.37)
  private env: T.WebGLRenderTarget
  private readonly visible = new WorldVisibility()
  private shadowQuality = 1
  private readonly shadowAnchor = new T.Vector3(Infinity, 0, 0)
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
    const sun = this.sun
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    // Actors already have moving contact shadows; only landscape casters enter this cached sun atlas.
    sun.shadow.camera.layers.set(landscapeShadowLayer)
    sun.shadow.camera.left = sun.shadow.camera.bottom = -shadowHalfSpan
    sun.shadow.camera.right = sun.shadow.camera.top = shadowHalfSpan
    sun.shadow.camera.near = 0.5
    sun.shadow.camera.far = 252
    sun.shadow.camera.updateProjectionMatrix()
    sun.shadow.bias = -0.00011
    sun.shadow.normalBias = 0.021
    sun.shadow.radius = 2.2
    sun.shadow.autoUpdate = false
    sun.shadow.needsUpdate = true
    scene.add(sun, sun.target)
    scene.add(new T.HemisphereLight(0xb4daff, 0x9eaa8d, .67))
    resetCanopies()
    this.scenery = new Sculpt(scene, physics)
    this.scenery.build()
    scene.getObjectByName('Windbanners')?.layers.enable(landscapeShadowLayer)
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
    const size = [1024, 2048, 3072][quality]
    shadow.map?.dispose()
    shadow.map = null
    shadow.mapSize.set(size, size)
    this.shadowAnchor.x = Infinity
    shadow.needsUpdate = true
  }

  update(t: number, p: T.Vector3, speed: number, cam: T.Camera, windStep = false, gust = 0) {
    // Reuse the atlas during small movements. A refresh shifts by whole shadow texels.
    if (this.shadowAnchor.distanceToSquared(p) >= 2.5 ** 2) {
      this.shadowAnchor.copy(p)
      snapSunTarget(this.sun.target.position, p, this.sun.shadow.mapSize.x)
      this.sun.position.copy(this.sun.target.position).addScaledVector(sunDirection, 138)
      this.sun.shadow.needsUpdate = true
    }
    meadowClock.value = t + gust * .28
    this.visible.update(cam)
    moveClouds(t)
    this.grass.update(t + gust * 0.28, p, speed, cam, windStep)
    this.scenery.update(t + gust * 0.36)
    this.air.update(t + gust * 0.32, p)
  }
}
