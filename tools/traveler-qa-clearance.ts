import { BufferAttribute, Matrix4, Mesh, SkinnedMesh, Vector3, type Object3D } from 'three'

type Face = { points: Vector3[]; minX: number; maxX: number; minY: number; maxY: number }
const cell = (v: number) => Math.floor(v / .12)
const at = (x: number, y: number) => x * 1024 + y

export function faces(mesh: Mesh, frame: Matrix4) {
  mesh.updateMatrixWorld(true)
  const matrix = new Matrix4().multiplyMatrices(frame,mesh.matrixWorld)
  const index = mesh.geometry.index!
  const positions = mesh.geometry.attributes.position as BufferAttribute
  const vertices = Array.from({ length: positions.count }, (_,i) => mesh.getVertexPosition(i,new Vector3()).applyMatrix4(matrix))
  const result: Face[] = []
  for (let i = 0; i < index.count; i += 3) {
    const a = vertices[index.getX(i)], b = vertices[index.getX(i+1)], c = vertices[index.getX(i+2)]
    result.push({ points:[a,b,c], minX:Math.min(a.x,b.x,c.x), maxX:Math.max(a.x,b.x,c.x),
      minY:Math.min(a.y,b.y,c.y), maxY:Math.max(a.y,b.y,c.y) })
  }
  return result
}

export function behind(cloth: Face[], foreground: Face[], eitherSide = false) {
  const grid = new Map<number, Face[]>()
  for (const face of foreground) for (let x = cell(face.minX); x <= cell(face.maxX); x++)
    for (let y = cell(face.minY); y <= cell(face.maxY); y++) {
      const key = at(x,y), bin = grid.get(key)
      if (bin) bin.push(face)
      else grid.set(key,[face])
    }
  let gap = Infinity, overlaps = 0
  for (const flap of cloth) {
    const seen = new Set<Face>()
    for (let x = cell(flap.minX); x <= cell(flap.maxX); x++) for (let y = cell(flap.minY); y <= cell(flap.maxY); y++) {
      for (const part of grid.get(at(x,y)) ?? []) {
        if (seen.has(part)) continue
        seen.add(part)
        if (flap.minX > part.maxX || flap.maxX < part.minX || flap.minY > part.maxY || flap.maxY < part.minY) continue
        const [a,b,c] = part.points
        const ux = b.x-a.x, uy = b.y-a.y, vx = c.x-a.x, vy = c.y-a.y
        const determinant = ux*vy-uy*vx
        if (Math.abs(determinant) < 1e-9) continue
        // Clip a cloth triangle to the projected silhouette of the other
        // triangle. The smallest separation is at one of the polygon corners.
        let polygon = flap.points
        for (let i = 0; i < 3 && polygon.length; i++) {
          const first = part.points[i], last = part.points[(i+1)%3]
          const side = (p: Vector3) => Math.sign(determinant) * ((last.x-first.x)*(p.y-first.y)-(last.y-first.y)*(p.x-first.x))
          const clipped: Vector3[] = []
          for (let j = 0; j < polygon.length; j++) {
            const p = polygon[j], q = polygon[(j+1)%polygon.length]
            const dp = side(p), dq = side(q)
            if (dp >= 0) clipped.push(p)
            if ((dp >= 0) !== (dq >= 0)) clipped.push(p.clone().lerp(q,dp/(dp-dq)))
          }
          polygon = clipped
        }
        if (!polygon.length) continue
        let min = Infinity, max = -Infinity
        for (const p of polygon) {
          const dx = p.x-a.x, dy = p.y-a.y
          const s = (dx*vy-dy*vx)/determinant, t = (ux*dy-uy*dx)/determinant
          const depth = a.z + s*(b.z-a.z) + t*(c.z-a.z) - p.z
          min = Math.min(min,depth)
          max = Math.max(max,depth)
          overlaps++
        }
        gap = Math.min(gap,eitherSide ? Math.max(min,-max) : min)
      }
    }
  }
  return { gap, overlaps }
}

// A split mantle has two working arm/weapon vents. Front and back can
// legitimately project onto the same body triangle. Test the sign change
// across each clipped polygon, which detects a real 3-D crossing regardless
// of which side of the torso the panel was tailored for.
export function freeTriangles(panel:SkinnedMesh, triangles:Face[]) {
  const width=panel.userData.gridWidth-1, gaps=panel.userData.seamColumns?.length ?? 0
  return triangles.slice(panel.userData.sewnFaces ?? (panel.userData.sewnRows ?? 0)*(width-gaps)*2)
}
// Test instrumentation only. Evaluate skin vertices in the animated cape's
// coordinate frame, then intersect the projected triangles, including edges.
export function inspectTravelerPose(hero: { nodes: Record<string, Object3D> }) {
  const n = hero.nodes
  n.Cape.updateWorldMatrix(true, false)
  const intoCape = n.Cape.matrixWorld.clone().invert()
  const mesh = n.TravelerBody as SkinnedMesh
  const cape = n.CapeOuter as SkinnedMesh, scarf = n.ScarfSilk as SkinnedMesh
  const body = faces(mesh, intoCape)
  const outer = faces(cape, intoCape)
  const ribbon = faces(scarf, intoCape)
  // The hip carry stays on the positive-X side. Check its lateral plane in
  // profile, even when there are no overlapping triangles in the rear view.
  const lateral = new Matrix4().makeRotationY(-Math.PI/2).multiply(intoCape)
  const robeSide = faces(n.CapeOuter as Mesh, lateral).concat(faces(n.ScarfSilk as Mesh, lateral))
  const saya = ['SayaShell', 'SayaFittings', 'SayaLiner'].flatMap(name => faces(n[name] as Mesh, lateral))
  const layers = outer.concat(ribbon)
  const actorGap = behind(layers, body, true)
  const sayaGap = behind(robeSide, saya)
  const seamGap = behind(ribbon, outer)
  const free = freeTriangles
  const freeRibbon = free(scarf, ribbon)
  const freeBody = behind(free(cape, outer).concat(freeRibbon), body, true)
  const freeScarf = behind(freeRibbon, outer)
  const finite = [body, layers, saya].every(group => group.every(triangle =>
    triangle.points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z))))
  const positions = mesh.geometry.attributes.position, index = mesh.geometry.index!
  const first = new Vector3(), second = new Vector3()
  let longestStretch = 0, edgeA = 0, edgeB = 0
  for (let t = 0; t < body.length; t++) {
    const face = body[t]
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3
      first.fromBufferAttribute(positions,index.getX(t*3+i))
      second.fromBufferAttribute(positions,index.getX(t*3+j))
      const restLength = first.distanceTo(second)
      if (restLength < 1e-6) continue
      const ratio = face.points[i].distanceTo(face.points[j])/restLength
      if (ratio > longestStretch) {
        longestStretch = ratio
        edgeA = index.getX(t*3+i)
        edgeB = index.getX(t*3+j)
      }
    }
  }
  return { body: actorGap.gap, sheath: sayaGap.gap, scarf: seamGap.gap, freeBody: freeBody.gap, freeScarf: freeScarf.gap,
    overlaps: actorGap.overlaps + sayaGap.overlaps + seamGap.overlaps, finite, longestStretch,
    mostStretchedEdge: [edgeA, edgeB].map(i => ({
      vertex: i, position: first.fromBufferAttribute(positions,i).toArray(),
      influences: Array.from({ length: 4 }, (_, j) => ({
        joint: mesh.skeleton.bones[mesh.geometry.attributes.skinIndex.getComponent(i,j)].name,
        weight: mesh.geometry.attributes.skinWeight.getComponent(i,j),
      })).filter(slot => slot.weight > 0),
    })) }
}
