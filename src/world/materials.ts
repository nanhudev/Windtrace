import { MathUtils } from 'three'

export const meadowColors = {
  hollow: '#316744',
  sunlit: '#a0ae54',
  grass: '#487848',
  dryGrass: '#aeaf62',
  reed: '#d7be7c',
}

// The blades and the underlying hillside share the same metre-scale colour field.
export function meadowWarmth(x: number, y: number, z: number) {
  const drifts = Math.sin(z * .046 + x * .027 + .92 * Math.sin(x * .037))
  const slopes = Math.cos(x * .073 - z * .032)
  return MathUtils.clamp(.39 + .24 * drifts + .19 * slopes + .18 * MathUtils.smoothstep(y, 2, 24), 0, 1)
}

export const meadowFinish = {
  grass: .91,
  earth: .86,
  stone: .78,
  bark: .92,
  canopy: .88,
  cloth: .87,
}

// Shared, metre-wide verges feather the old road into both turf and blade cover.
export function roadHalfWidth(z: number) {
  return 2.13 + .48 * Math.cos(z * .079 - .4) + .31 * Math.sin(z * .17 + 1.3)
}

export function roadShoulder(z: number, side: number) {
  return .51 * Math.sin(z * .31 + side * 1.7) + .23 * Math.cos(z * .72 - side * .91)
    + .21 * Math.sin(z * .105 - side)
}
