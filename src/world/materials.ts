import { MathUtils } from 'three'
import { campSites, overlookSite, spawnSite } from './chapter'

export const meadowColors = {
  hollow: '#316744',
  sunlit: '#a0ae54',
  grass: '#487848',
  dryGrass: '#aeaf62',
  reed: '#d7be7c',
}

// The blades and the underlying hillside share the same metre-scale colour field.
export function meadowWarmth(x: number, y: number, z: number) {
  const drifts = Math.sin(z * .061 + x * .042 + .75 * Math.sin(x * .057))
  const slopes = Math.cos(x * .077 - z * .028)
  const grove = MathUtils.smoothstep(-x, 10, 44) * (1 - MathUtils.smoothstep(Math.abs(z+48), 17, 59))
  return MathUtils.clamp(.40 + .21 * drifts + .17 * slopes +
    .22 * MathUtils.smoothstep(y, 0, 17) - .25 * grove, 0, 1)
}

// The worn track broadens into the northern stairs. Both vegetation and
// shading use the same width and terminus on the survey.
export const roadEnds = {
  north: overlookSite.z - 2, south: spawnSite.z + 30, fade: 11,
}
export function roadHalfWidth(z: number) {
  return 1.82 + .23 * Math.cos(z * .067) + .44 * MathUtils.smoothstep(-z, 56, 101)
}
export function roadCoverage(z: number) {
  return MathUtils.smoothstep(z, roadEnds.north, roadEnds.north + roadEnds.fade) *
    (1 - MathUtils.smoothstep(z, roadEnds.south - roadEnds.fade, roadEnds.south))
}

// Repeated footfalls keep the inside of the broken duelling ring close-cropped.
export function altarClearing(x: number, z: number) {
  const dx = x - campSites[5].x, dz = z - campSites[5].z
  return 1 - MathUtils.smoothstep(dx*dx + dz*dz, 8.8**2, 13**2)
}

// A grass crest exposes its warmer underside. Continue the same moving swath
// on the terrain after the last physical blades have blended into the hillside.
export const grassWindTime = { value: 0 }
export const grassWaveShader = `
  uniform float windTime;
  uniform vec2 windAxis;
  float meadowCrest(vec2 at, out float phase, out float weave) {
    weave = sin(dot(at,vec2(-windAxis.y,windAxis.x)) * .094);
    phase = dot(at,windAxis) * .168 - windTime * 1.07;
    return pow(.5 + .5*cos(phase + .83*weave), 2.65);
  }
`

export const meadowFinish = {
  grass: .91,
  earth: .86,
  stone: .78,
  bark: .92,
  canopy: .88,
  cloth: .87,
}

export function roadShoulder(z: number, side: number) {
  return .51 * Math.sin(z * .31 + side * 1.7) + .23 * Math.cos(z * .72 - side * .91)
    + .21 * Math.sin(z * .105 - side)
}
