import * as T from 'three'
import { beast, humanoid } from '../../tools/actor-recipes.mjs'
import { Sculpt, quat } from './sculpt.mjs'
import { authoredSurface } from './textures'

class RuntimeModel extends Sculpt {
  clips = []
  material(name, hex, kind = 'linen', roughness = .88, metalness = 0) {
    const { base, normal, orm } = authoredSurface(kind, false)
    const material = new T.MeshStandardMaterial({
      name, color: '#' + hex.replace(/^#/, ''), vertexColors: true, side: T.DoubleSide,
      map: base, normalMap: normal, roughness, roughnessMap: orm,
      metalness, metalnessMap: orm, aoMap: orm, aoMapIntensity: .65,
      normalScale: new T.Vector2().setScalar(kind === 'iron' ? .26 : .62),
    })
    return this.doc.materials.push(material) - 1
  }
  clip(name, duration, channels) {
    const tracks = channels.map(([node, frames, path = 'rotation']) => {
      const times = frames.map(f => f[0] * duration)
      const target = this.doc.nodes[node].name
      if (path === 'rotation') return new T.QuaternionKeyframeTrack(target + '.quaternion', times, frames.flatMap(f => quat(...f.slice(1))))
      return new T.VectorKeyframeTrack(target + '.' + (path === 'translation' ? 'position' : path), times, frames.flatMap(f => f.slice(1)))
    })
    this.clips.push(new T.AnimationClip(name, duration, tracks))
  }
  build() {
    const parts = Array.from(this.doc.nodes, () => [])
    for (const p of this.geo.values()) {
      const g = new T.BufferGeometry()
      for (const [label, array, size] of [['position', p.p, 3], ['normal', p.n, 3], ['uv', p.uv, 2], ['color', p.col, 3]])
        g.setAttribute(label, new T.Float32BufferAttribute(array, size))
      if (p.indices) g.setIndex(new T.Uint16BufferAttribute(p.indices, 1))
      g.computeBoundingSphere()
      parts[p.node].push([g, this.doc.materials[p.mat]])
    }
    for (const [node, source] of this.meshInstances) parts[node] = parts[source]
    const nodes = this.doc.nodes.map((source, index) => {
      const meshes = parts[index]
      const node = meshes.length === 1 ? new T.Mesh(...meshes[0]) : new T.Group()
      node.name = source.name
      node.position.fromArray(source.translation)
      if (meshes.length > 1) meshes.forEach((part, i) => {
        const mesh = new T.Mesh(...part)
        mesh.name = source.name + '_' + (i + 1)
        node.add(mesh)
      })
      return node
    })
    this.doc.nodes.forEach((source, i) => { for (const child of source.children) nodes[i].add(nodes[child]) })
    const scene = new T.Group()
    scene.add(nodes[0])
    return { scene, animations: this.clips }
  }
}
export function createEnemyModel(kind) {
  return (kind === 'beast' ? beast(RuntimeModel) : humanoid(RuntimeModel, kind)).build()
}
