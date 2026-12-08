import * as T from 'three'
import { clamp, rng } from '../core/config'
import { daylight } from '../render/daylight'
import { surface } from './scenery'
import { height, track, type GroundContact } from './terrain'

type P = [number, number, number]
type UV = [number, number]
export type FloraSource = { position: P; petal: boolean }
type Instance = { x: number; z: number; size: number; width: number; color: T.Color }
type Patch = {
  mesh: T.InstancedMesh
  x: number
  z: number
  reach: number
  limit: number
  matrix: Float32Array
  pigment: Float32Array
}
const windAxis = new T.Vector2(0.91, 0.42).normalize()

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
  private readonly patches: Patch[] = []
  private readonly lastEye = new T.Vector2(Infinity, Infinity)
  private readonly heading = new T.Vector3()
  private readonly lastHeading = new T.Vector3()

  constructor(scene: T.Scene, contacts: readonly GroundContact[]) {
    const random = rng(61209)
    const dark = new T.Color('#678256'), gold = new T.Color('#b8a665')
    const reed = new T.Color('#cdb27a'), bloom = new T.Color('#fff8e7')
    const styles = [
      { key: 'Short', span: 45, gap: 0.77, limit: 23, geometry: tuft('short'), map: 'meadow-blade', flex: 0.36 },
      { key: 'Wave', span: 60, gap: 1.05, limit: 61, geometry: tuft('wave'), map: 'meadow-blade', flex: 0.96 },
      { key: 'Plume', span: 90, gap: 1.88, limit: 56, geometry: tuft('plume'), map: 'meadow-blade', flex: 1.34 },
      { key: 'Bloom', span: 90, gap: 1.18, limit: 43, geometry: blooms(), map: 'meadow-petal', flex: 0.82 },
    ]
    for (const [tier, style] of styles.entries()) {
      const tiles = new Map<string, Instance[]>()
      const material = this.material(style.map, style.limit, style.flex)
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
          const i = Math.floor((x+90)/style.span), j = Math.floor((z+90)/style.span)
          const key = i + ',' + j
          if (!tiles.has(key)) tiles.set(key, [])
          tiles.get(key)!.push({ x, z, size, width, color })
          if (tier > 1 && random() < .14)
            this.sources.push({ position: [x, height(x,z) + size*.83,z], petal: tier === 3 })
        }
      const object = new T.Object3D()
      for (const [tile, plants] of tiles) {
        const mesh = new T.InstancedMesh(style.geometry, material, plants.length)
        mesh.name = 'Meadow' + style.key
        mesh.receiveShadow = true
        mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
        plants.forEach(({x,z,size,width,color}, i) => {
          object.position.set(x, height(x,z) - .025, z)
          object.rotation.y = (x * 2.399 + z * 1.69) % (Math.PI * 2)
          object.scale.set(width, size, width)
          object.updateMatrix()
          mesh.setMatrixAt(i, object.matrix)
          mesh.setColorAt(i, color)
        })
        mesh.computeBoundingSphere()
        mesh.boundingSphere!.radius += 1.4
        mesh.instanceColor!.setUsage(T.DynamicDrawUsage)
        const matrix = (mesh.instanceMatrix.array as Float32Array).slice()
        const pigment = (mesh.instanceColor!.array as Float32Array).slice()
        const [i, j] = tile.split(',').map(Number)
        this.patches.push({ mesh, x: (i+.5)*style.span-90, z: (j+.5)*style.span-90,
          reach: style.limit+style.span*.72, limit: style.limit + 2, matrix, pigment })
        scene.add(mesh)
      }
    }
  }

  private material(kind: string, reach: number, flex: number) {
    const material = surface(kind, 0.97)
    material.normalScale.set(.27,.27)
    material.onBeforeCompile = shader => {
      shader.uniforms.windTime = this.time
      shader.uniforms.windAxis = { value: windAxis }
      shader.uniforms.traveler = this.player
      shader.uniforms.runSpeed = this.speed
      shader.uniforms.windStep = this.windStep
      shader.uniforms.grassRange = { value: reach }
      shader.uniforms.grassFlex = { value: flex }
      shader.vertexShader = 'attribute float bend; uniform float windTime, runSpeed, grassRange, grassFlex, windStep; uniform vec3 traveler; uniform vec2 windAxis;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 anchor=(modelMatrix*instanceMatrix[3]).xyz;
        vec2 across=vec2(-windAxis.y,windAxis.x);
        float ripple=dot(anchor.xz,windAxis)*.205-windTime*1.19;
        float crest=pow(.5+.5*cos(ripple+.62*sin(dot(anchor.xz,across)*.125)),2.2);
        float secondary=.08*sin(ripple*2.3+anchor.z*.19);
        float flex=bend*bend*grassFlex;
        vec2 stepAway=anchor.xz-traveler.xz;
        float stepPush=1.-smoothstep(.16,1.22+1.4*windStep,length(stepAway));
        vec2 windPush=windAxis*(.055+.49*crest+secondary)+normalize(stepAway+vec2(.001))*stepPush*(.12+.017*runSpeed+.29*windStep);
        transformed.xz+=flex*vec2(dot(windPush,normalize(instanceMatrix[0].xz)),dot(windPush,normalize(instanceMatrix[2].xz)));
        transformed.y-=flex*(.16*crest+stepPush*.08);
        transformed.y*=1.-smoothstep(grassRange-8.,grassRange,distance(cameraPosition.xz,anchor.xz));`)
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
        T.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'))
    }
    daylight(material, 'grass')
    return material
  }

  update(time: number, player: T.Vector3, speed: number, camera: T.Camera, windStep: boolean) {
    const dt = clamp(time - this.time.value, 0, .1)
    this.windStep.value += (Number(windStep) - this.windStep.value) * (1 - Math.exp(-(windStep ? 27 : 7) * dt))
    this.time.value = time
    this.player.value.copy(player)
    this.speed.value = speed
    const eyeX = camera.position.x, eyeZ = camera.position.z
    camera.getWorldDirection(this.heading)
    if ((eyeX - this.lastEye.x) ** 2 + (eyeZ - this.lastEye.y) ** 2 < 2.25 &&
        this.heading.dot(this.lastHeading) > .975) return
    this.lastEye.set(eyeX, eyeZ)
    this.lastHeading.copy(this.heading)
    for (const { mesh, x, z, reach, limit, matrix, pigment } of this.patches) {
      mesh.visible = (eyeX-x)**2 + (eyeZ-z)**2 < reach*reach
      if (!mesh.visible) continue
      let visible = 0
      const matrices = mesh.instanceMatrix.array as Float32Array
      const colors = mesh.instanceColor!.array as Float32Array
      for (let i = 0; i < matrix.length; i += 16) {
        const vx = matrix[i+12] - eyeX, vz = matrix[i+14] - eyeZ, distance = vx*vx + vz*vz
        if (distance >= limit*limit || (distance > 81 && Math.abs(this.heading.y) < .7 &&
          vx*this.heading.x + vz*this.heading.z < -.23*Math.sqrt(distance))) continue
        const m = visible * 16, c = visible * 3, p = (i / 16) * 3
        for (let k = 0; k < 16; k++) matrices[m+k] = matrix[i+k]
        for (let k = 0; k < 3; k++) colors[c+k] = pigment[p+k]
        visible++
      }
      mesh.count = visible
      mesh.visible = visible > 0
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor!.needsUpdate = true
    }
  }
}
