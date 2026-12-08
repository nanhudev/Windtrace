import * as T from 'three'
import { clamp, rng } from '../core/config'
import { daylight } from '../render/daylight'
import { meadowWind } from './clouds'
import { surface } from './scenery'
import { height, track, type GroundContact } from './terrain'

type P = [number, number, number]
type UV = [number, number]
export type FloraSource = { position: P; petal: boolean }
type Instance = { x: number; z: number; size: number; width: number; color: T.Color }
type Plot = { x: number; z: number; start: number; end: number }
type FoliageBatch = {
  mesh: T.InstancedMesh
  limit: number
  matrix: Float32Array
  pigment: Float32Array
  plots: Plot[]
}
const plotWidth = 18

class FoliageGeometry {
  private positions: number[] = []
  private colors: number[] = []
  private bends: number[] = []
  private uvs: number[] = []

  triangle(positions: [P, P, P], uv: [UV, UV, UV], bend: [number, number, number], color: T.Color) {
    for (let i = 0; i < 3; i++) {
      const rootShade = 0.43 + 0.57 * Math.sqrt(bend[i])
      this.positions.push(...positions[i])
      this.uvs.push(...uv[i])
      this.bends.push(bend[i])
      this.colors.push(color.r * rootShade, color.g * rootShade, color.b * rootShade)
    }
  }

  blade(base: P, angle: number, length: number, width: number, arc: number, segments: number, color: T.Color) {
    const dx = Math.cos(angle), dz = Math.sin(angle)
    const section = (t: number, side: number): P => {
      const w = width * (1 - t) ** 0.76 * side
      const reach = arc * t * t
      return [base[0] + dx * reach - dz * w, base[1] + length * (t - t ** 3 * 0.085), base[2] + dz * reach + dx * w]
    }
    for (let j = 0; j < segments; j++) {
      const a = j / segments, b = (j + 1) / segments
      const x = section(a, -1), y = section(a, 1), z = section(b, -1), w = section(b, 1)
      const tipA = Math.min(1, a + base[1]), tipB = Math.min(1, b + base[1])
      this.triangle([x, y, z], [[0, a], [1, a], [0, b]], [tipA, tipA, tipB], color)
      if (j < segments - 1) this.triangle([z, y, w], [[0, b], [1, a], [1, b]], [tipB, tipA, tipB], color)
    }
  }

  finish() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uvs, 2))
    g.setAttribute('bend', new T.Float32BufferAttribute(this.bends, 1))
    g.computeVertexNormals()
    const normals = g.attributes.normal, n = new T.Vector3()
    for (let i = 0; i < normals.count; i++) {
      n.fromBufferAttribute(normals, i)
      if (n.y < 0) n.negate()
      n.y += 0.45
      n.normalize()
      normals.setXYZ(i, n.x, n.y, n.z)
    }
    return g
  }
}

function tuft(tier: 'short' | 'wave' | 'plume') {
  const brush = new FoliageGeometry()
  const random = rng(tier === 'short' ? 2501 : tier === 'wave' ? 5507 : 7477)
  const ivory = new T.Color('#fff9e6')
  const straw = new T.Color('#ede5d0')
  const count = tier === 'short' ? 4 : tier === 'wave' ? 6 : 4
  for (let i = 0; i < count; i++) {
    const angle = i * 2.39996 + random() * 0.8
    const root: P = [Math.cos(angle) * random() * 0.27, 0, Math.sin(angle) * random() * 0.25]
    brush.blade(root, angle, 0.55 + random() * 0.45, 0.024 + random() * 0.036,
      0.12 + random() * 0.35, tier === 'short' ? 2 : 3, ivory)
  }
  if (tier === 'plume')
    for (let j = 0; j < 3; j++) {
      const x = j * 0.14 - 0.18, z = Math.cos(j * 2.2) * 0.10, h = 0.91 + j * 0.13
      brush.blade([x,0,z], 0, h, 0.014, 0.14, 4, straw)
      for (let k = 0; k < 5; k++) {
        const y = h * 0.74 + k * 0.055
        const b: P = [x + 0.14 + k * 0.018, y, z]
        const w = 0.12 * (1 - k * 0.14)
        brush.triangle([b, [b[0] - w * 0.5, y + 0.107, z - w * 0.58], [b[0] + w, y + 0.14, z + w * 0.43]], [[.5,0], [0,.8], [1,1]], [.89,1,1], ivory)
        brush.triangle([b, [b[0] + w * 0.94, y + 0.13, z - w * 0.43], [b[0] - w * 0.3, y + 0.1, z + w * 0.61]], [[.5,0], [0,.8], [1,1]], [.89,1,1], straw)
      }
    }
  return brush.finish()
}

function blooms() {
  const brush = new FoliageGeometry()
  const stem = new T.Color('#759268')
  for (let j = 0; j < 2; j++) {
    const x = j * 0.22 - 0.18, z = j * 0.21, h = 0.72 + 0.16 * j
    const petals = new T.Color(j ? '#d15c3c' : '#edd89a')
    brush.blade([x,0,z], .15, h, .018, .12, 4, stem)
    const at: P = [x + .12, h * .94, z + .017]
    for (let i = 0; i < 5; i++) {
      const a = i * 1.256637 + j, dx = Math.cos(a) * .14, dz = Math.sin(a) * .14
      const left: P = [at[0] + dx * .64 - dz * .64, at[1] + .027, at[2] + dz * .64 + dx * .64]
      const right: P = [at[0] + dx * .64 + dz * .64, at[1] + .03, at[2] + dz * .64 - dx * .64]
      const top: P = [at[0] + dx, at[1] + .054, at[2] + dz]
      const weight = h * .93
      brush.triangle([at,left,top], [[.5,.07],[.07,.62],[.5,.98]], [weight,weight,weight], petals)
      brush.triangle([at,top,right], [[.5,.07],[.5,.98],[.93,.62]], [weight,weight,weight], petals)
    }
  }
  return brush.finish()
}

function noise(x: number, z: number) {
  const ix = Math.floor(x), iz = Math.floor(z)
  const hash = (a: number, b: number) => {
    const f = Math.sin(a * 162.3 + b * 79.1) * 15843.11
    return f - Math.floor(f)
  }
  let u = x - ix, v = z - iz
  u *= u * (3 - 2*u)
  v *= v * (3 - 2*v)
  return T.MathUtils.lerp(T.MathUtils.lerp(hash(ix,iz), hash(ix+1,iz), u),
    T.MathUtils.lerp(hash(ix,iz+1), hash(ix+1,iz+1), u), v)
}

export class Meadow {
  readonly sources: FloraSource[] = []
  private readonly time = { value: 0 }
  private readonly player = { value: new T.Vector3() }
  private readonly speed = { value: 0 }
  private readonly windStep = { value: 0 }
  private readonly stepAxis = { value: new T.Vector2(0, -1) }
  private readonly batches: FoliageBatch[] = []
  private readonly lastEye = new T.Vector3(Infinity, Infinity, Infinity)
  private readonly heading = new T.Vector3()
  private readonly lastHeading = new T.Vector3()

  constructor(scene: T.Scene, contacts: readonly GroundContact[]) {
    const random = rng(61209)
    const dark = new T.Color('#678256'), gold = new T.Color('#b8a665')
    const reed = new T.Color('#cdb27a'), bloom = new T.Color('#fff8e7')
    const styles = [
      { key: 'Short', gap: .77, fade: [13, 29], geometry: tuft('short'), map: 'meadow-blade', flex: .37 },
      { key: 'Wave', gap: 1.05, fade: [34, 62], geometry: tuft('wave'), map: 'meadow-blade', flex: 1 },
      { key: 'Plume', gap: 1.88, fade: [31, 59], geometry: tuft('plume'), map: 'meadow-blade', flex: 1.42 },
      { key: 'Bloom', gap: 1.18, fade: [24, 47], geometry: blooms(), map: 'meadow-petal', flex: .82 },
    ]
    for (const [tier, style] of styles.entries()) {
      const tiles = new Map<string, Instance[]>()
      const material = this.material(style.map, style.fade, style.flex)
      for (let gz = -86; gz < 86; gz += style.gap)
        for (let gx = -86; gx < 86; gx += style.gap) {
          const x = gx + (random() - 0.5) * style.gap, z = gz + (random() - 0.5) * style.gap
          const road = track(x,z)
          const patch = noise(x*.093,z*.093) * .73 + noise(x*.28-8,z*.28+11) * .27
          const band = noise(x*.14+9,z*.11+29)
          const verge = clamp((road + (band-.5)*1.2 - 1.1) / 1.85,0,1)
          const threshold = [.88, .51 + patch * .48, Math.max(0,band-.46)*.69, Math.max(0,.43-Math.abs(band-.53)*1.24)*.44][tier]
          if (random() > threshold * verge) continue
          if (tier > 0 && contacts.some(c => (c.x-x)**2+(c.z-z)**2 < (c.radius*.49)**2)) continue
          const warmth = clamp((patch-.27)*1.25+Math.max(0,height(x,z)-2)*.047,0,1)
          const color = tier === 3 ? bloom : dark.clone().lerp(tier === 2 ? reed : gold, warmth)
          const size = ([.20,.65,1.23,.57][tier] + random() * [.16,.54,.64,.35][tier]) * (0.46 + .54 * verge)
          const width = .64 + random() * .65
          const i = Math.floor((x+90)/plotWidth), j = Math.floor((z+90)/plotWidth)
          const key = i + ',' + j
          if (!tiles.has(key)) tiles.set(key, [])
          tiles.get(key)!.push({ x, z, size, width, color })
          if (tier > 1 && random() < .14)
            this.sources.push({ position: [x, height(x,z) + size*.83,z], petal: tier === 3 })
        }
      const count = [...tiles.values()].reduce((sum, plants) => sum + plants.length, 0)
      const mesh = new T.InstancedMesh(style.geometry, material, count)
      mesh.name = 'Meadow' + style.key
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      const object = new T.Object3D()
      const plots: Plot[] = []
      let end = 0
      for (const [tile, plants] of tiles) {
        const start = end
        for (const {x,z,size,width,color} of plants) {
          object.position.set(x, height(x,z) - .025, z)
          object.rotation.y = (x * 2.399 + z * 1.69) % (Math.PI * 2)
          object.scale.set(width, size, width)
          object.updateMatrix()
          mesh.setMatrixAt(end, object.matrix)
          mesh.setColorAt(end, color)
          end++
        }
        const [i, j] = tile.split(',').map(Number)
        plots.push({ x: (i+.5)*plotWidth-90, z: (j+.5)*plotWidth-90, start, end })
      }
      mesh.instanceColor!.setUsage(T.DynamicDrawUsage)
      this.batches.push({
        mesh, limit: style.fade[1] + 3, plots,
        matrix: (mesh.instanceMatrix.array as Float32Array).slice(),
        pigment: (mesh.instanceColor!.array as Float32Array).slice(),
      })
      mesh.count = 0
      scene.add(mesh)
    }
  }

  private material(kind: string, fade: number[], flex: number) {
    const material = surface(kind, .97)
    material.normalScale.set(.27,.27)
    material.onBeforeCompile = shader => {
      shader.uniforms.windTime = this.time
      shader.uniforms.windAxis = { value: meadowWind }
      shader.uniforms.traveler = this.player
      shader.uniforms.runSpeed = this.speed
      shader.uniforms.windStep = this.windStep
      shader.uniforms.stepAxis = this.stepAxis
      shader.uniforms.grassFade = { value: new T.Vector2(fade[0], fade[1]) }
      shader.uniforms.grassFlex = { value: flex }
      shader.vertexShader =
        'attribute float bend; uniform float windTime, runSpeed, grassFlex, windStep; uniform vec3 traveler; uniform vec2 windAxis, grassFade, stepAxis;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 anchor=(modelMatrix*instanceMatrix[3]).xyz;
        vec2 across=vec2(-windAxis.y,windAxis.x);
        float ridge=dot(anchor.xz,windAxis)*.168-windTime*1.07;
        float weave=sin(dot(anchor.xz,across)*.094);
        float crest=pow(.5+.5*cos(ridge+.83*weave),2.65);
        float echo=.13*sin(ridge*2.17+weave*.7);
        float flex=bend*bend*grassFlex;
        vec2 stepAway=anchor.xz-traveler.xz;
        float stepPush=1.-smoothstep(.16,1.22+1.9*windStep,length(stepAway));
        vec2 stepSide=vec2(-stepAxis.y,stepAxis.x);
        float side=dot(stepAway,stepSide);
        vec2 windPush=windAxis*(.075+.70*crest+echo)
          + normalize(stepAway+vec2(.001))*stepPush*(.12+.017*runSpeed)
          + stepSide*sign(side)*stepPush*windStep*.49;
        transformed.xz+=flex*vec2(dot(windPush,normalize(instanceMatrix[0].xz)),dot(windPush,normalize(instanceMatrix[2].xz)));
        transformed.y-=flex*(.24*crest+stepPush*.08);
        float scale=1.-smoothstep(grassFade.x,grassFade.y,distance(cameraPosition,anchor));
        scale*=1.-smoothstep(75.,86.,max(abs(anchor.x),abs(anchor.z)));
        transformed.xz*=scale*(.65+.35*scale);
        transformed.y*=scale;`)
    }
    daylight(material, 'grass')
    return material
  }

  update(time: number, player: T.Vector3, speed: number, camera: T.Camera, windStep: boolean) {
    const dt = clamp(time - this.time.value, 0, .1)
    this.windStep.value += (Number(windStep) - this.windStep.value) * (1 - Math.exp(-(windStep ? 27 : 7) * dt))
    this.time.value = time
    if (windStep) {
      const dx = player.x - this.player.value.x, dz = player.z - this.player.value.z
      if (dx * dx + dz * dz > 0.000004) this.stepAxis.value.set(dx, dz).normalize()
    }
    this.player.value.copy(player)
    this.speed.value = speed
    const eye = camera.position
    camera.getWorldDirection(this.heading)
    if (eye.distanceToSquared(this.lastEye) < 2.25 &&
        this.heading.dot(this.lastHeading) > .975) return
    this.lastEye.copy(eye)
    this.lastHeading.copy(this.heading)

    for (const {mesh, limit, matrix, pigment, plots} of this.batches) {
      const matrices = mesh.instanceMatrix.array as Float32Array
      const colors = mesh.instanceColor!.array as Float32Array
      const reach = limit + plotWidth * .72
      let count = 0
      for (const {x,z,start,end} of plots) {
        if ((eye.x-x)**2 + (eye.z-z)**2 >= reach*reach) continue
        for (let i = start; i < end; i++) {
          const src = i * 16
          const x = matrix[src + 12] - eye.x
          const y = matrix[src + 13] - eye.y
          const z = matrix[src + 14] - eye.z
          const d2 = x*x + y*y + z*z
          if (d2 >= limit*limit) continue
          if (d2 > 81 && Math.abs(this.heading.y) < .7 &&
              x*this.heading.x + z*this.heading.z < -.23*Math.hypot(x,z)) continue
          const dest = count * 16, pigmentStart = i * 3, target = count * 3
          for (let k = 0; k < 16; k++) matrices[dest + k] = matrix[src + k]
          for (let k = 0; k < 3; k++) colors[target + k] = pigment[pigmentStart + k]
          count++
        }
      }
      mesh.count = count
      mesh.visible = count > 0
      for (const attribute of [mesh.instanceMatrix, mesh.instanceColor!]) {
        attribute.clearUpdateRanges()
        if (count > 0) {
          attribute.addUpdateRange(0, count * attribute.itemSize)
          attribute.needsUpdate = true
        }
      }
    }
  }
}
