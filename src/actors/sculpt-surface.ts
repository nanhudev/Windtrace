import * as T from 'three'

export type Point = readonly [number, number, number]

// Indexed cross-sections share their vertices at every branch. A port replaces
// a patch of the parent surface with a transition into an attached limb.
export class Sculpture<Style> {
  readonly points: Point[] = []
  readonly styles: Style[] = []
  readonly indices: number[] = []

  vertex(point: Point, style: Style) {
    this.styles.push(style)
    return this.points.push(point) - 1
  }

  ring(center: Point, width: number, depth: number, sides: number,
    axis: 'up' | 'down' | 'front', style: (angle: number) => Style, shape = 1) {
    return Array.from({ length: sides }, (_, i) => {
      const angle = i * 2 * Math.PI / sides
      const profile = (value: number) => Math.sign(value) * Math.abs(value) ** shape
      const x = profile(Math.cos(angle)) * width
      const y = profile(Math.sin(angle)) * depth
      const [cx, cy, cz] = center
      return this.vertex(axis === 'front' ? [cx + x, cy + y, cz] :
        [cx + x, cy, cz + (axis === 'up' ? -y : y)], style(angle))
    })
  }

  band(a: number[], b: number[], openings: readonly { start: number; span: number }[] = []) {
    for (let i = 0; i < a.length; i++) {
      if (openings.some(({ start, span }) => (i - start + a.length) % a.length < span)) continue
      const j = (i + 1) % a.length
      this.indices.push(a[i], a[j], b[j], a[i], b[j], b[i])
    }
  }

  port(a: number[], b: number[], start: number, span: number) {
    const edge = (ring: number[]) => Array.from({ length: span + 1 }, (_, i) => ring[(start + i) % ring.length])
    return edge(a).concat(edge(b).reverse())
  }

  // Rotate the first ring to match the opening without introducing a twist.
  graft(port: number[], ring: number[]) {
    const origin = new T.Vector3(), target = new T.Vector3()
    for (const i of port) origin.add(new T.Vector3(...this.points[i]))
    for (const i of ring) target.add(new T.Vector3(...this.points[i]))
    origin.divideScalar(port.length)
    target.divideScalar(ring.length)
    const tangent = target.clone().sub(origin).normalize()
    const offset = target.sub(origin)
    let best = Infinity
    let shift = 0
    for (let n = 0; n < ring.length; n++) {
      let cost = 0
      for (let i = 0; i < port.length; i++) {
        const gap = new T.Vector3(...this.points[port[i]])
          .add(offset).sub(new T.Vector3(...this.points[ring[(i + n) % ring.length]]))
        cost += gap.addScaledVector(tangent, -gap.dot(tangent)).lengthSq()
      }
      if (cost < best) { best = cost; shift = n }
    }
    this.band(port, ring.slice(shift).concat(ring.slice(0, shift)))
  }

  cap(ring: number[], point: Point, style: Style, atStart = false) {
    const tip = this.vertex(point, style)
    for (let i = 0; i < ring.length; i++) {
      const next = (i + 1) % ring.length
      this.indices.push(ring[i], atStart ? tip : ring[next], atStart ? ring[next] : tip)
    }
  }

  geometry() {
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(this.points.flat(), 3))
    geometry.setIndex(this.indices)
    geometry.computeVertexNormals()
    return geometry
  }
}
