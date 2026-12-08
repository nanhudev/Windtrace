import * as T from 'three'
import type { Rig } from '../actors/rig'
import type { Enemy } from '../actors/enemy'
import { damp } from '../core/config'

export const actorShadowLayer = 2
type Part = T.Mesh<T.BufferGeometry, T.Material>
type Layout = { groups: { geometry: T.BufferGeometry; part: number }[]; shadow: T.BufferGeometry }
const layouts = new Map<string, Layout>()
const shadowMaterial = new T.MeshBasicMaterial()
const hidden = new T.Matrix4().makeScale(0, 0, 0)
const stageVertex = `
  attribute float actorPart;
  uniform highp sampler2D actorMatrices;
  mat4 stageTransform() {
    int row=int(actorPart);
    return mat4(texelFetch(actorMatrices,ivec2(0,row),0),texelFetch(actorMatrices,ivec2(1,row),0),
                texelFetch(actorMatrices,ivec2(2,row),0),texelFetch(actorMatrices,ivec2(3,row),0));
  }
`

function combine(parts: Part[], indices: number[], shadow = false) {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], color: number[] = [], actorPart: number[] = []
  for (const index of indices) {
    const geometry = parts[index].geometry
    const a = geometry.attributes
    const count = geometry.index?.count ?? a.position.count
    for (let i = 0; i < count; i++) {
      const k = geometry.index?.getX(i) ?? i
      position.push(a.position.getX(k), a.position.getY(k), a.position.getZ(k))
      actorPart.push(index)
      if (shadow) continue
      normal.push(a.normal?.getX(k) ?? 0, a.normal?.getY(k) ?? 1, a.normal?.getZ(k) ?? 0)
      uv.push(a.uv?.getX(k) ?? 0, a.uv?.getY(k) ?? 0)
      color.push(a.color?.getX(k) ?? 1, a.color?.getY(k) ?? 1, a.color?.getZ(k) ?? 1)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(position,3))
  geometry.setAttribute('actorPart', new T.Float32BufferAttribute(actorPart,1))
  if (!shadow) {
    geometry.setAttribute('normal', new T.Float32BufferAttribute(normal,3))
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uv,2))
    geometry.setAttribute('color', new T.Float32BufferAttribute(color,3))
  }
  return geometry
}

// Draw rigid GLTF pieces that share material together. The original hierarchy still supplies
// the posed sockets, cut surfaces and first-person copies.
class DrawnRig {
  readonly root = new T.Group()
  private parts: Part[] = []
  private color = new T.Group()
  private depth?: T.Mesh
  private matrices?: T.DataTexture
  private readonly opacity = { value: 1 }

  constructor(private rig: Rig) {
    rig.model.traverse(object => {
      if (object instanceof T.Mesh && !(object instanceof T.SkinnedMesh) &&
          !Array.isArray(object.material) && !object.morphTargetInfluences?.length &&
          object.material instanceof T.MeshStandardMaterial && !object.material.transparent)
        this.parts.push(object as Part)
    })
    if (!this.parts.length) return
    const key = this.parts.map(mesh => mesh.geometry.uuid + mesh.material.uuid).join('/')
    let layout = layouts.get(key)
    if (!layout) {
      const byMaterial = new Map<T.Material, number[]>()
      this.parts.forEach((mesh, i) => {
        if (!byMaterial.has(mesh.material)) byMaterial.set(mesh.material, [])
        byMaterial.get(mesh.material)!.push(i)
      })
      const indices = this.parts.map((_, i) => i)
      layout = {
        groups: [...byMaterial.values()].map(items => ({ geometry: combine(this.parts, items), part: items[0] })),
        shadow: combine(this.parts, indices.filter(i => this.parts[i].castShadow), true),
      }
      layouts.set(key, layout)
    }
    const data = new Float32Array(this.parts.length * 16)
    const transforms = new T.DataTexture(data, 4, this.parts.length, T.RGBAFormat, T.FloatType)
    this.matrices = transforms
    transforms.needsUpdate = true
    const deform = (shader: T.WebGLProgramParametersWithUniforms) => {
      shader.uniforms.actorMatrices = { value: transforms }
      shader.vertexShader = stageVertex + shader.vertexShader
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal=mat3(stageTransform())*objectNormal;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed=(stageTransform()*vec4(transformed,1.)).xyz;')
    }
    for (const { geometry, part } of layout.groups) {
      const source = this.parts[part].material
      const material = source.clone()
      material.onBeforeCompile = (shader, renderer) => {
        source.onBeforeCompile(shader, renderer)
        deform(shader)
        shader.uniforms.actorOpacity = this.opacity
        shader.fragmentShader = 'uniform float actorOpacity;\n' + shader.fragmentShader.replace(
          '#include <alphatest_fragment>', `#include <alphatest_fragment>
          if(actorOpacity<.999 && fract(dot(gl_FragCoord.xy,vec2(.75487766,.56984029)))>actorOpacity) discard;`)
      }
      material.customProgramCacheKey = () => source.customProgramCacheKey() + '|rig-stage'
      const mesh = new T.Mesh(geometry, material)
      mesh.frustumCulled = false
      mesh.receiveShadow = this.parts[part].receiveShadow
      this.color.add(mesh)
    }
    if (layout.shadow.attributes.position.count) {
      const depth = new T.MeshDepthMaterial()
      depth.onBeforeCompile = deform
      depth.customProgramCacheKey = () => 'rig-stage-depth'
      this.depth = new T.Mesh(layout.shadow, shadowMaterial)
      this.depth.layers.set(actorShadowLayer)
      this.depth.castShadow = true
      this.depth.frustumCulled = false
      this.depth.customDepthMaterial = depth
      this.root.add(this.depth)
    }
    this.root.add(this.color)
    this.parts.forEach(mesh => { mesh.layers.disable(0); mesh.castShadow = false })
  }

  update(dt: number, visible: boolean, shadow: boolean, opacity: number) {
    this.color.visible = visible
    if (this.depth) this.depth.visible = shadow
    this.opacity.value = damp(this.opacity.value, opacity, opacity < this.opacity.value ? 15 : 8, dt)
    if (!this.matrices || (!visible && !shadow)) return
    this.rig.root.updateMatrixWorld(true)
    const data = this.matrices.image.data as Float32Array
    this.parts.forEach((mesh, index) => {
      let draws = mesh.visible
      for (let node = mesh.parent; node && node !== this.rig.model; node = node.parent)
        draws = draws && node.visible
      data.set((draws ? mesh.matrixWorld : hidden).elements, index * 16)
    })
    this.matrices.needsUpdate = true
  }

  dispose() {
    this.root.removeFromParent()
    for (const mesh of this.color.children as T.Mesh<T.BufferGeometry,T.Material>[]) mesh.material.dispose()
    this.depth?.customDepthMaterial?.dispose()
    this.matrices?.dispose()
  }
}

export class ActorDraw {
  private actors = new Map<Rig, DrawnRig>()
  private frustum = new T.Frustum()
  private projection = new T.Matrix4()
  private bounds = new T.Sphere(new T.Vector3(), 2.2)
  private ray = new T.Vector3()
  private point = new T.Vector3()
  constructor(private scene: T.Scene) {}

  update(dt: number, camera: T.Camera, hero: Rig, enemies: readonly Enemy[], center: T.Vector3, eye: boolean, battle: number) {
    this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.projection)
    const present = new Set<Rig>([hero])
    this.draw(hero, dt, hero.root.visible, true, 1)
    this.ray.subVectors(center, camera.position)
    this.ray.y += 1.13
    const range = this.ray.lengthSq()
    for (const enemy of enemies) {
      if (enemy.state === 'dead') continue
      const rig = enemy.rig
      present.add(rig)
      this.bounds.center.copy(rig.root.position)
      this.bounds.center.y += enemy.spec.h * .57
      const distance = this.bounds.center.distanceToSquared(center)
      this.point.subVectors(this.bounds.center, camera.position)
      const t = this.point.dot(this.ray) / Math.max(.01, range)
      const coversHero = battle > .02 && t > .06 && t < .99 &&
        this.point.addScaledVector(this.ray, -t).lengthSq() < (.62 + enemy.spec.r) ** 2
      const nearEye = eye && camera.position.distanceToSquared(this.bounds.center) < (1.21 + enemy.spec.r) ** 2
      const opacity = nearEye ? .12 : coversHero ? 1 - .73 * battle : 1
      const detailed = rig.root.visible && rig.model.visible
      this.draw(rig, dt, detailed && this.frustum.intersectsSphere(this.bounds), detailed && distance < 24 ** 2, opacity)
    }
    for (const [rig, batch] of this.actors)
      if (!present.has(rig)) {
        batch.dispose()
        this.actors.delete(rig)
      }
  }

  private draw(rig: Rig, dt: number, visible: boolean, shadow: boolean, opacity: number) {
    if (!this.actors.has(rig) && (visible || shadow)) {
      const batch = new DrawnRig(rig)
      this.scene.add(batch.root)
      this.actors.set(rig, batch)
    }
    this.actors.get(rig)?.update(dt, visible, shadow, opacity)
  }
}
