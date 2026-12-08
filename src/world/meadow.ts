import * as T from 'three'
import { rng, clamp } from '../core/config'
import { height, track } from './terrain'
import { daylight } from '../render/daylight'
import { surface } from './scenery'

type P = [number, number, number]
type UV = [number, number]
export type FloraSource = { position: P; petal: boolean }
type Plant = { position: P; color: T.Color; turn: number; width: number; tall: number }
type Tile = { sphere: T.Sphere; matrices: Float32Array; colors: Float32Array }

const TILE_SIZE = 12
const MEADOW_RADIUS = 57

class PlantBatch {
  readonly mesh: T.InstancedMesh
  private tiles: Tile[] = []
  private lastVisible = ''

  constructor(scene: T.Scene, geo: T.BufferGeometry, material: T.Material, plants: Plant[], name: string) {
    const groups = new Map<string, Plant[]>()
    for (const plant of plants) {
      const [x, , z] = plant.position
      const key = Math.floor(x / TILE_SIZE) + ',' + Math.floor(z / TILE_SIZE)
      const tile = groups.get(key)
      if (tile) tile.push(plant)
      else groups.set(key, [plant])
    }

    const transform = new T.Object3D()
    const point = new T.Vector3()
    for (const group of groups.values()) {
      const bounds = new T.Box3()
      const matrices = new Float32Array(group.length * 16)
      const colors = new Float32Array(group.length * 3)
      group.forEach(({ position, color, turn, width, tall }, i) => {
        transform.position.fromArray(position)
        transform.rotation.y = turn
        transform.scale.set(width, tall, width)
        transform.updateMatrix()
        transform.matrix.toArray(matrices, i * 16)
        color.toArray(colors, i * 3)
        bounds.expandByPoint(point.fromArray(position))
      })
      bounds.expandByScalar(1.2)
      this.tiles.push({ sphere: bounds.getBoundingSphere(new T.Sphere()), matrices, colors })
    }

    this.mesh = new T.InstancedMesh(geo, material, plants.length)
    this.mesh.name = name
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    this.mesh.receiveShadow = true
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(plants.length * 3), 3)
      .setUsage(T.DynamicDrawUsage)
    scene.add(this.mesh)
  }

  update(frustum: T.Frustum, position: T.Vector3) {
    const visible: number[] = []
    this.tiles.forEach(({ sphere }, i) => {
      const x = sphere.center.x - position.x
      const z = sphere.center.z - position.z
      const reach = MEADOW_RADIUS + sphere.radius
      if (x * x + z * z < reach * reach && frustum.intersectsSphere(sphere)) visible.push(i)
    })
    const key = visible.join(',')
    if (key === this.lastVisible) return
    this.lastVisible = key
    const transforms = this.mesh.instanceMatrix
    const colors = this.mesh.instanceColor!
    let count = 0
    for (const i of visible) {
      const tile = this.tiles[i]
      transforms.array.set(tile.matrices, count * 16)
      colors.array.set(tile.colors, count * 3)
      count += tile.matrices.length / 16
    }
    this.mesh.count = count
    if (!count) return
    for (const attribute of [transforms, colors]) {
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(0, count * attribute.itemSize)
      attribute.needsUpdate = true
    }
  }
}

const triangleUV: [UV, UV, UV] = [[0, 0], [1, 0], [0.5, 1]]
const stemTip: P = [0.11, 0.78, 0.025]
const white = new T.Color(1, 1, 1)
const rootTone = white.clone().multiplyScalar(0.63)
const tipTone = new T.Color(1.16, 1.1, 0.77)

class PlantShape {
  private position: number[] = []
  private uv: number[] = []
  private bend: number[] = []
  private color: number[] = []

  triangle(points: [P, P, P], tint: [T.Color, T.Color, T.Color], flex: [number, number, number], uv = triangleUV) {
    points.forEach((p, i) => {
      this.position.push(...p)
      this.color.push(tint[i].r, tint[i].g, tint[i].b)
      this.bend.push(flex[i])
      this.uv.push(...uv[i])
    })
  }

  geometry(lift: number) {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(this.position, 3))
    geo.setAttribute('color', new T.Float32BufferAttribute(this.color, 3))
    geo.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2))
    geo.setAttribute('bend', new T.Float32BufferAttribute(this.bend, 1))
    geo.computeVertexNormals()
    const normals = geo.attributes.normal
    const normal = new T.Vector3()
    for (let i = 0; i < normals.count; i++) {
      normal.fromBufferAttribute(normals, i)
      if (normal.y < 0) normal.negate()
      normal.y += lift
      normal.normalize()
      normals.setXYZ(i, normal.x, normal.y, normal.z)
    }
    return geo
  }
}

function blades() {
  const shape = new PlantShape()
  for (const [i, length] of [1, 0.76, 0.88, 0.64].entries()) {
    const a = i * 2.4
    const x = Math.cos(a)
    const z = Math.sin(a)
    const base: P = [x * 0.07 - z * 0.031, 0, z * 0.07 + x * 0.031]
    const other: P = [x * 0.07 + z * 0.031, 0, z * 0.07 - x * 0.031]
    const middle: P = [x * 0.127 + z * 0.01, length * 0.58, z * 0.127 - x * 0.01]
    const end: P = [x * 0.22 + 0.035, length, z * 0.22]
    shape.triangle([base, other, middle], [rootTone, rootTone, white], [0, 0, 0.62], [[.05, 0], [.95, 0], [.68, .58]])
    shape.triangle([base, middle, end], [rootTone, white, tipTone], [0, .62, 1], [[.05, 0], [.68, .58], [.52, 1]])
  }
  return shape.geometry(0.61)
}

function stems() {
  const shape = new PlantShape()
  const tip = stemTip
  shape.triangle([[-0.016, 0, 0], [0.016, 0, 0], tip], [rootTone, rootTone, white], [0, 0, 0.92])
  for (let i = 0; i < 4; i++) {
    const v = i / 4
    const x = tip[0] + v * 0.06
    const y = tip[1] + v * 0.22
    const side = i % 2 ? 1 : -1
    shape.triangle(
      [[x, y, tip[2]], [x + 0.088 * side, y + 0.14, tip[2] + 0.024], [x + 0.024, y + 0.064, tip[2] - 0.018]],
      [white, tipTone, white], [0.86, 1, 0.94],
    )
  }
  return shape.geometry(0.35)
}

function corollas() {
  const shape = new PlantShape()
  const petalPoint = (x: number, y: number, z: number): P =>
    [stemTip[0] + x, stemTip[1] + y, stemTip[2] + z]
  const edgeTint = new T.Color(1.08, 0.96, 0.88)
  const shade = new T.Color(0.78, 0.71, 0.66)
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * 0.4
    const x = Math.cos(a) * 0.095
    const z = Math.sin(a) * 0.095
    const rim = petalPoint(x, 0.092, z)
    const left = petalPoint(x * 0.64 - z * 0.53, 0.033, z * 0.64 + x * 0.53)
    const right = petalPoint(x * 0.70 + z * 0.60, 0.051, z * 0.70 - x * 0.60)
    shape.triangle([stemTip, left, rim], [shade, white, edgeTint], [.92, .92, .92], [[.5, .06], [.08, .61], [.5, .97]])
    shape.triangle([stemTip, rim, right], [shade, edgeTint, white], [.92, .92, .92], [[.5, .06], [.5, .97], [.92, .67]])
  }
  return shape.geometry(0.2)
}

export class Meadow {
  private time = { value: 0 }
  private player = { value: new T.Vector3() }
  private speed = { value: 0 }
  private windStep = { value: 0 }
  private frustum = new T.Frustum()
  private view = new T.Matrix4()
  private batches: PlantBatch[]
  readonly sources: FloraSource[] = []

  constructor(scene: T.Scene) {
    const random = rng(61209)
    const greens = ['#72964e', '#7da75a', '#a5ac68', '#a6bc72', '#5d8d59', '#669960']
      .map((hex) => new T.Color(hex))
    const flowers = ['#e9dda8', '#fff0c3', '#d38f49', '#c85935']
      .map((hex) => new T.Color(hex))
    const wheat = new T.Color('#c6b77b')
    const grass: Plant[] = []
    const seed: Plant[] = []
    const petal: Plant[] = []
    const place = (list: Plant[], x: number, y: number, z: number, color: T.Color, width: number, tall: number) => {
      const plant: Plant = { position: [x, y, z], color, turn: random() * 6.283, width, tall }
      list.push(plant)
      return plant
    }
    for (let i = 0; i < 28900; i++) {
      const area = i < 18200 ? 76 : 176
      const x = (random() - 0.5) * area
      const z = (random() - 0.5) * area
      const edge = clamp((track(x, z) - 1.12) / 1.63, 0, 1)
      const patch = 0.81 + 0.16 * Math.sin(x * 0.44 + z * 0.29) * Math.cos(z * 0.58)
      if (random() > (0.023 + edge * patch)) continue
      const base = height(x, z)
      const tall = (0.18 + random() * 0.29) * (0.42 + 0.58 * edge)
      const color = greens[Math.floor(random() * greens.length)]
      place(grass, x, base - 0.018, z, color, 0.69 + random() * 0.66, tall)
    }
    for (let i = 0; i < 198; i++) {
      const centerX = (random() - 0.5) * 99
      const centerZ = (random() - 0.5) * 98
      const poppies = i % 4 === 0
      const crop = poppies ? 10 : 20
      for (let j = 0; j < crop; j++) {
        const x = centerX + (random() - 0.5) * 4.35
        const z = centerZ + (random() - 0.5) * 3.82
        if (track(x, z) < 1.96) continue
        const base = height(x, z) - 0.012
        const tall = 0.29 + random() * 0.43
        const radius = 0.57 + random() * 0.32
        const color = poppies ? greens[2] : wheat
        const stalk = place(seed, x, base, z, color, radius, tall)
        const cs = Math.cos(stalk.turn)
        const sn = Math.sin(stalk.turn)
        const tip: P = [x + radius * (cs * stemTip[0] + sn * stemTip[2]),
          base + tall * stemTip[1], z + radius * (cs * stemTip[2] - sn * stemTip[0])]
        if (poppies || j % 9 === 0) {
          const color = poppies ? flowers[3] : flowers[Math.floor(random() * 3)]
          petal.push({ ...stalk, color })
        }
        if (j < 1 && i % 2 === 0) this.sources.push({ position: tip, petal: poppies })
      }
    }
    const leaves = this.material('meadow-blade', 0.32)
    this.batches = [
      new PlantBatch(scene, blades(), leaves, grass, 'InstancedMeadowBlades'),
      new PlantBatch(scene, stems(), leaves, seed, 'InstancedMeadowStems'),
      new PlantBatch(scene, corollas(), this.material('meadow-petal', 0.24), petal, 'InstancedMeadowFlowers'),
    ]
  }

  private material(kind: string, detail: number) {
    const mat = surface(kind, 0.97)
    mat.normalScale.set(detail, detail)
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.windTime = this.time
      shader.uniforms.traveler = this.player
      shader.uniforms.runSpeed = this.speed
      shader.uniforms.windStep = this.windStep
      shader.vertexShader =
        'attribute float bend; uniform float windTime, runSpeed, windStep; uniform vec3 traveler;\n' +
        shader.vertexShader
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 anchor = instanceMatrix[3].xyz;
        vec2 localToPlayer = anchor.xz - traveler.xz;
        float dist = length(localToPlayer);
        float wave = sin(anchor.x * .30 + anchor.z * .19 + windTime * 1.69)
          + .49 * sin(anchor.z * .52 - windTime * 2.08);
        float foot = 1. - smoothstep(.06, 1.5 + windStep * 1.55, dist);
        vec2 away = localToPlayer / max(.025, dist);
        vec3 push = vec3(.082 * wave, -.06 * foot, .038 * wave);
        push.xz += away * foot * (.11 + .022 * runSpeed + .31 * windStep);
        vec3 localPush = vec3(
          dot(push, instanceMatrix[0].xyz) / dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz),
          dot(push, instanceMatrix[1].xyz) / dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz),
          dot(push, instanceMatrix[2].xyz) / dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz)
        );
        transformed += bend * bend * localPush;
        float bed = 1. - smoothstep(44., 55., dist);
        transformed *= bed;`,
      )
    }
    daylight(mat, 'grass')
    return mat
  }

  update(time: number, p: T.Vector3, speed: number, cam: T.Camera, windStep: boolean) {
    const dt = clamp(time - this.time.value, 0, 0.1)
    this.time.value = time
    this.player.value.copy(p)
    this.speed.value = speed
    this.windStep.value += (Number(windStep) - this.windStep.value) *
      (1 - Math.exp(-(windStep ? 27 : 7) * dt))
    cam.updateMatrixWorld()
    this.view.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.view)
    for (const batch of this.batches) batch.update(this.frustum, p)
  }
}
