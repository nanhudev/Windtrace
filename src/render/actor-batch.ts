import * as T from 'three'

type Part = {
  object: T.Mesh
  geometry: T.BufferGeometry
  slot: number
  start: number
  count: number
}
type Parts = { parts: Part[]; painted: boolean }
type Packet = Parts & { mesh: T.SkinnedMesh; bones: T.Bone[]; layout: string }
type Attribute = T.BufferAttribute | T.InterleavedBufferAttribute

const meshLayouts = new Map<string, { geometry: T.BufferGeometry; refs: number }>()
const paintedMaterials = new WeakMap<T.MeshStandardMaterial, T.MeshStandardMaterial>()

function materialOf({ object, slot }: Part) {
  return Array.isArray(object.material) ? object.material[slot] : object.material
}

function attributeNames(geometry: T.BufferGeometry) {
  return Object.keys(geometry.attributes).sort()
}

function paintLayout(geometry: T.BufferGeometry, mat: T.Material) {
  if (mat.constructor !== T.MeshStandardMaterial || !geometry.hasAttribute('color')) return ''
  const paint = mat as T.MeshStandardMaterial
  if (!paint.vertexColors || paint.alphaTest > 0 || paint.alphaHash || paint.opacity !== 1 ||
    paint.alphaMap || paint.bumpMap || paint.emissiveMap || paint.lightMap ||
    paint.displacementMap || paint.envMap) return ''

  // Keep texture and shader state uniform across a packet. The original PBR
  // factors become per-part vertex data.
  return [
    paint.map?.id, paint.normalMap?.id, paint.aoMap?.id,
    paint.roughnessMap?.id, paint.metalnessMap?.id, paint.aoMapIntensity,
    paint.normalScale.x, paint.normalScale.y, paint.normalMapType,
    paint.envMapIntensity, paint.side, paint.flatShading,
    paint.emissive.r, paint.emissive.g, paint.emissive.b, paint.emissiveIntensity,
    paint.customProgramCacheKey(),
  ].join(':')
}

function batches(root: T.Object3D, transient: boolean) {
  const groups = new Map<string, Parts>()
  root.traverse((object) => {
    if (!(object instanceof T.Mesh) || object instanceof T.SkinnedMesh ||
      !object.layers.isEnabled(0) || object.userData.dynamicFabric) return
    const geometry: T.BufferGeometry = object.geometry
    if (!geometry.hasAttribute('normal') || Object.keys(geometry.morphAttributes).length !== 0) return

    const material = object.material
    if (Array.isArray(material) ? !transient || material.some((m) => m.transparent) : material.transparent) return
    const ranges = Array.isArray(material)
      ? geometry.groups.map(({ start, count, materialIndex }) => ({ start, count, slot: materialIndex ?? 0 }))
      : [{ start: 0, count: geometry.index?.count ?? geometry.getAttribute('position').count, slot: 0 }]
    const layout = attributeNames(geometry)
      .map((name) => name + geometry.getAttribute(name).itemSize).join(',')
    for (const range of ranges) {
      const part = { object, geometry, ...range }
      const mat = materialOf(part)
      const paint = paintLayout(geometry, mat)
      const key = (paint ? 'paint/' + paint : mat.uuid) + '/' + layout
      const match = groups.get(key)
      if (match) match.parts.push(part)
      else groups.set(key, { parts: [part], painted: !!paint })
    }
  })
  return Array.from(groups.values()).filter(({ parts }) => transient || parts.length > 1)
}

// Pack the rigid nodes without replacing the source hierarchy used by the
// first-person rig, the contact geometry, and Rapier.
function joinedGeometry(parts: Part[], painted: boolean, transient: boolean) {
  const key = transient ? '' : parts.map((part) => {
    const material = materialOf(part) as T.MeshStandardMaterial
    const c = material.color
    const finish = painted ? [c.r, c.g, c.b, material.roughness, material.metalness].join('/') : ''
    return [part.geometry.id, part.start, part.count, finish].join('/')
  }).join(',')
  const cached = key && meshLayouts.get(key)
  if (cached) {
    cached.refs++
    return { geometry: cached.geometry, key }
  }

  const vertices = ({ count, geometry }: Part) => geometry.index
    ? geometry.getAttribute('position').count
    : count
  const vertexCount = parts.reduce((n, part) => n + vertices(part), 0)
  const indexCount = parts.reduce((n, part) => n + part.count, 0)
  const indices = new Uint32Array(indexCount)
  const skinIndex = new Uint16Array(vertexCount * 4)
  const skinWeight = new Float32Array(vertexCount * 4)
  const finish = painted ? new Float32Array(vertexCount * 2) : undefined

  const merged = new T.BufferGeometry()
  const first = parts[0].geometry
  const attributes = attributeNames(first).map((name) => {
    const itemSize = first.getAttribute(name).itemSize
    const array = new Float32Array(vertexCount * itemSize)
    merged.setAttribute(name, new T.BufferAttribute(array, itemSize))
    return { name, itemSize, array }
  })

  let vertexBase = 0
  let indexBase = 0
  parts.forEach((part, bone) => {
    const { geometry, start, count } = part
    const index = geometry.getIndex()
    const vertexStart = index ? 0 : start
    const vertexTotal = vertices(part)
    for (let i = 0; i < count; i++)
      indices[indexBase + i] = vertexBase + (index ? index.getX(start + i) : i)
    for (let i = 0; i < vertexTotal; i++) {
      skinIndex[(vertexBase + i) * 4] = bone
      skinWeight[(vertexBase + i) * 4] = 1
    }
    const paint = materialOf(part) as T.MeshStandardMaterial
    const tint = painted ? paint.color.toArray() : undefined
    for (const { name, itemSize, array } of attributes) {
      const source: Attribute = geometry.getAttribute(name)
      for (let i = 0; i < vertexTotal; i++) {
        for (let j = 0; j < itemSize; j++) {
          const value = source.getComponent(vertexStart + i, j)
          array[(vertexBase + i) * itemSize + j] = name === 'color' && tint && j < 3 ? value * tint[j] : value
        }
      }
    }
    if (finish) {
      for (let i = 0; i < vertexTotal; i++) {
        finish[(vertexBase + i) * 2] = paint.roughness
        finish[(vertexBase + i) * 2 + 1] = paint.metalness
      }
    }
    vertexBase += vertexTotal
    indexBase += count
  })

  merged.setIndex(new T.BufferAttribute(indices, 1))
  merged.setAttribute('skinIndex', new T.BufferAttribute(skinIndex, 4))
  merged.setAttribute('skinWeight', new T.BufferAttribute(skinWeight, 4))
  if (finish) merged.setAttribute('partFinish', new T.BufferAttribute(finish, 2))
  if (key) meshLayouts.set(key, { geometry: merged, refs: 1 })
  return { geometry: merged, key }
}

function paintedVariant(original: T.MeshStandardMaterial) {
  let mat = paintedMaterials.get(original)
  if (!mat) {
    mat = original.clone()
    mat.color.setRGB(1, 1, 1)
    mat.roughness = mat.metalness = 1
    mat.onBeforeCompile = (shader, renderer) => {
      original.onBeforeCompile(shader, renderer)
      shader.vertexShader =
        'attribute vec2 partFinish; varying vec2 finish;\n' + shader.vertexShader
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nfinish = partFinish;',
      )
      shader.fragmentShader = 'varying vec2 finish;\n' + shader.fragmentShader
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= finish.x;')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= finish.y;')
    }
    mat.customProgramCacheKey = () => original.customProgramCacheKey() + '/posed-paint'
    paintedMaterials.set(original, mat)
    original.addEventListener('dispose', () => {
      paintedMaterials.get(original)?.dispose()
      paintedMaterials.delete(original)
    })
  }
  return mat
}

export class ActorBatch {
  readonly display = new T.Group()
  private packets: Packet[]
  private inverseRoot = new T.Matrix4()
  private partBounds = new T.Sphere()

  constructor(private root: T.Object3D, private model: T.Object3D, private transient = false) {
    this.display.name = transient ? 'CutBodyDrawPackets' : 'ActorDrawPackets'
    this.display.matrixAutoUpdate = false
    this.packets = batches(model, transient).map(({ parts, painted }) => {
      const { geometry, key } = joinedGeometry(parts, painted, transient)
      const mesh = new T.SkinnedMesh(geometry, materialOf(parts[0]))
      const bones = parts.map(() => new T.Bone())
      const skeleton = new T.Skeleton(bones, bones.map(() => new T.Matrix4()))
      mesh.bindMode = T.DetachedBindMode
      mesh.bind(skeleton, new T.Matrix4())
      mesh.boundingSphere = new T.Sphere()
      mesh.receiveShadow = true
      this.display.add(mesh)
      for (const part of parts) part.object.layers.disable(0)
      return { parts, painted, mesh, bones, layout: key }
    })
  }

  sync() {
    const parent = this.root.parent
    if (!parent || !this.packets.length) return
    if (this.display.parent !== parent) parent.add(this.display)
    this.display.visible = this.root.visible && this.model.visible
    if (!this.display.visible) return

    this.root.updateWorldMatrix(true, true)
    this.display.matrix.copy(this.root.matrix)
    this.display.matrixWorldNeedsUpdate = true
    this.inverseRoot.copy(this.root.matrixWorld).invert()

    for (const { mesh, parts, bones, painted } of this.packets) {
      const material = materialOf(parts[0])
      mesh.material = painted ? paintedVariant(material as T.MeshStandardMaterial) : material
      mesh.boundingSphere!.makeEmpty()
      parts.forEach((part, i) => {
        const pose = bones[i].matrixWorld
        for (let object: T.Object3D | null = part.object; object && object !== this.model; object = object.parent) {
          if (!object.visible) {
            pose.makeScale(0, 0, 0)
            return
          }
        }
        pose.multiplyMatrices(this.inverseRoot, part.object.matrixWorld)
        if (!part.geometry.boundingSphere) part.geometry.computeBoundingSphere()
        this.partBounds.copy(part.geometry.boundingSphere!).applyMatrix4(pose)
        mesh.boundingSphere!.union(this.partBounds)
      })
      mesh.visible = !mesh.boundingSphere!.isEmpty()
    }
  }

  dispose() {
    this.display.removeFromParent()
    for (const { mesh, layout } of this.packets) {
      mesh.skeleton.dispose()
      const cached = meshLayouts.get(layout)
      if (cached && --cached.refs > 0) continue
      meshLayouts.delete(layout)
      mesh.geometry.dispose()
    }
    this.packets.length = 0
  }
}
