import { TUNE } from '../core/config'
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
    Math.pow(Math.max(0, (Math.max(Math.abs(x), Math.abs(z)) - 70) / 20), 2) * 7
  )
}
export function track(x: number, z: number) {
  return Math.abs(x - (3.2 * Math.sin(z * 0.077) + 0.14 * z + 1.8))
}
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
