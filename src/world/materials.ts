import { MathUtils } from 'three'

export const meadowColors = {
  hollow: '#4e7756',
  sunlit: '#a9a76b',
  grass: '#679365',
  dryGrass: '#b6a972',
  reed: '#ccaf78',
}

// The blades and the underlying hillside share the same metre-scale colour field.
export function meadowWarmth(x: number, y: number, z: number) {
  const drifts = Math.sin(z * .082 + x * .053 + .64 * Math.sin(x * .082))
  const slopes = Math.cos(x * .116 - z * .046)
  return MathUtils.clamp(.34 + .22 * drifts + .16 * slopes + .34 * MathUtils.smoothstep(y, .6, 7), 0, 1)
}

export const meadowFinish = {
  grass: .91,
  earth: .86,
  stone: .78,
  bark: .92,
  canopy: .88,
  cloth: .87,
}
