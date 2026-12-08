import { Matrix4, Mesh, Object3D, Vector3 } from 'three'

const columns = 36, rows = 38
const left = -1.15, bottom = -1.53
const columnsPerMeter = columns / 2.30, rowsPerMeter = rows / 1.97
const column = (x: number) => Math.floor((x - left) * columnsPerMeter)
const row = (y: number) => Math.floor((y - bottom) * rowsPerMeter)
export type CapeLattice = { points: Vector3[]; cols: number; rows: number }
export const scarfBackClearance = 0.026

// The mantle and its shoulder panel share the Cape frame. Their projected
// triangles define a conservative back surface even when the cloth billows.
export class CapeClearance {
  private depth = new Float32Array(columns * rows).fill(Infinity)
  private corners = new Float32Array((columns + 1) * (rows + 1)).fill(Infinity)
  private toCape = new Matrix4()
  private toScarf = new Matrix4()
  private point = new Vector3()

  constructor(private cape: Object3D, private scarf: Object3D, private surfaces: Mesh[]) {}

  updateFrames() {
    this.cape.updateWorldMatrix(true, false)
    this.scarf.updateWorldMatrix(true, false)
    this.toCape.copy(this.cape.matrixWorld).invert().multiply(this.scarf.matrixWorld)
    this.toScarf.copy(this.toCape).invert()
  }

  updateSurface() {
    this.depth.fill(Infinity)
    for (const mesh of this.surfaces) {
      const position = mesh.geometry.getAttribute('position').array
      const vertices = mesh.geometry.index?.array
      const count = vertices?.length ?? position.length / 3
      for (let k = 0; k < count; k += 3) {
        const a = (vertices?.[k] ?? k) * 3
        const b = (vertices?.[k + 1] ?? k + 1) * 3
        const c = (vertices?.[k + 2] ?? k + 2) * 3
        this.raster(position[a], position[a+1], position[a+2], position[b], position[b+1], position[b+2],
          position[c], position[c+1], position[c+2])
      }
    }
    this.sampleCorners()
  }

  updateLattice(...panels: CapeLattice[]) {
    this.depth.fill(Infinity)
    for (const { points, cols, rows } of panels) {
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const n = y * (cols + 1) + x
        const a = points[n], b = points[n+1], c = points[n+cols+1], d = points[n+cols+2]
        this.raster(a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z)
        this.raster(b.x,b.y,b.z,c.x,c.y,c.z,d.x,d.y,d.z)
      }
    }
    this.sampleCorners()
  }

  private raster(ax: number, ay: number, az: number, bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number) {
    const ux=bx-ax, uy=by-ay, uz=bz-az, vx=cx-ax, vy=cy-ay, vz=cz-az
    const nz=Math.abs(ux*vy-uy*vx)
    const length=Math.hypot(uy*vz-uz*vy,uz*vx-ux*vz,nz)
    const slope=length>1e-8?Math.max(.48,nz/length):1
    const z=Math.min(az,bz,cz)-scarfBackClearance*(1/slope-1)
    const x0 = Math.max(0, column(Math.min(ax,bx,cx))), x1 = Math.min(columns - 1, column(Math.max(ax,bx,cx)))
    const y0 = Math.max(0, row(Math.min(ay,by,cy))), y1 = Math.min(rows - 1, row(Math.max(ay,by,cy)))
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const cell = y * columns + x
      this.depth[cell] = Math.min(this.depth[cell], z)
    }
  }

  private sampleCorners() {
    for (let y = 0; y <= rows; y++) for (let x = 0; x <= columns; x++) {
      let back = Infinity
      for (let j = Math.max(0, y - 1); j <= Math.min(rows - 1, y); j++)
        for (let i = Math.max(0, x - 1); i <= Math.min(columns - 1, x); i++)
          back = Math.min(back, this.depth[j * columns + i])
      this.corners[y * (columns + 1) + x] = back
    }
  }

  project(p: Vector3) {
    const point = this.point.copy(p).applyMatrix4(this.toCape)
    const u = (point.x - left) * columnsPerMeter, v = (point.y - bottom) * rowsPerMeter
    const x = Math.floor(u), y = Math.floor(v)
    if (x < 0 || x >= columns || y < 0 || y >= rows) return
    const cell = y * (columns + 1) + x
    const at = (i: number) => Number.isFinite(this.corners[i]) ? this.corners[i] : point.z + scarfBackClearance
    const s = u - x, t = v - y
    // All four corners bound every triangle in this cell. Interpolation keeps
    // the constraint continuous as the moving ribbon crosses cell boundaries.
    const low = at(cell) * (1 - s) + at(cell + 1) * s
    const high = at(cell + columns + 1) * (1 - s) + at(cell + columns + 2) * s
    const limit = low * (1 - t) + high * t - scarfBackClearance
    if (point.z > limit) {
      point.z = limit
      p.copy(point).applyMatrix4(this.toScarf)
    }
  }
}
