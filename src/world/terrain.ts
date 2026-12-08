import { TUNE } from '../core/config'
export const towerSite = { x: 20.8, z: -47.5, crown: 11 }

export function height(x: number, z: number) {
  const base =
    0.48 * Math.sin(x * 0.073 + z * 0.024) +
    0.52 * Math.cos(z * 0.097 - x * 0.018) +
    0.24 * Math.sin(x * 0.16 - z * 0.054)
  const mound = (cx: number, cz: number, h: number, rx: number, rz: number) =>
    h * Math.exp(-((x - cx) ** 2 / rx ** 2 + (z - cz) ** 2 / rz ** 2))
  return (
    base +
    mound(-28, -20, 4, 17, 18) +
    mound(27, -38, 6.4, 19, 20) +
    mound(-4, -60, 4, 25, 14) +
    mound(36, 12, 2.8, 15, 10) +
    mound(-36, 20, 2.7, 22, 19) +
    mound(-36, -29, 2.6, 10, 6) +
    mound(41, -48, 2.9, 12, 6.3) +
    Math.pow(Math.max(0, (Math.max(Math.abs(x), Math.abs(z)) - 70) / 20), 2) * 7
  )
}
const bends = [
  [-69, 31], [-52, 24], [-43, 19], [-34, 15], [-27, 12.04],
  [-19, 5.2], [-10, 0.7], [2, -0.25], [12, 1.1], [25, 4.5],
] as const
export function roadCenter(z: number) {
  const i = bends.findIndex(([at]) => at > z)
  if (i < 0) return bends[bends.length - 1][1] + (z - 25) * 0.12
  if (i === 0) return bends[0][1] + (z + 69) * -0.28
  const [za, xa] = bends[i - 1], [zb, xb] = bends[i]
  const [zp, xp] = bends[Math.max(0, i - 2)]
  const [zn, xn] = bends[Math.min(bends.length - 1, i + 1)]
  const d = zb - za, t = (z - za) / d, u = t * t
  return xa * (2 * u * t - 3 * u + 1) + xb * (-2 * u * t + 3 * u) +
    (u * t - 2 * u + t) * d * (xb - xp) / (zb - zp) +
    (u * t - u) * d * (xn - xa) / (zn - za)
}
export function track(x: number, z: number) {
  return Math.abs(x - roadCenter(z))
}
export type GroundContact = { x: number; z: number; radius: number; strength: number }
export function groundGrid() {
  const n = TUNE.map.segments,
    e = TUNE.map.extent,
    p = new Float32Array((n + 1) * (n + 1) * 3),
    ix = new Uint32Array(n * n * 6)
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      let k = j * (n + 1) + i,
        x = -e + (2 * e * i) / n,
        z = -e + (2 * e * j) / n
      p.set([x, height(x, z), z], k * 3)
      if (i < n && j < n)
        ix.set(
          [k, k + n + 1, k + 1, k + 1, k + n + 1, k + n + 2],
          (j * n + i) * 6,
        )
    }
  return { p, ix }
}
