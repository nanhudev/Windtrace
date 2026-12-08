import { ashHeight } from './terrain'
import type { AshPose, AshStamp } from './shadows'

// The positions are the vanished objects, never premultiplied ground decals.
// Width is measured across an upright plane facing the flash, in metres.
export function townMemories(): AshStamp[] {
  const memories: AshStamp[] = []
  function place(x: number, z: number, pose: AshPose, width: number, height: number, lift = 0, mirror = false) {
    memories.push({ x, y: ashHeight(x, z) + lift, z, pose, width, height, mirror })
  }

  // A single figure at the south parapet; from the lip it points back across the viewer's route.
  place(-18.55, 99.8, 'returning', 1.23, 2.12)
  place(-28, 88, 'railing', 5.2, 1.2)
  place(-8.8, 74, 'bicycle', 2.35, 1.43)
  place(-7, 69.1, 'stooping', 1.65, 1.62)
  place(6.7, 62, 'carrying', 1.25, 1.92)
  place(-2.0, 58.1, 'runner', 1.65, 2.04, 0, true)
  place(11.8, 48.3, 'gazing', 1.0, 1.95)

  // Turn around beneath the severed deck. Where the ray crosses stone before it reaches
  // the riverbed, the very same body appears upright against the cutwater instead.
  for (const [index, pose, high] of [
    [1, 'runner', 2.9], [2, 'leaning', 0.9], [3, 'falling', 3.35],
    [4, 'gazing', 1.15], [5, 'couple', 1.05],
  ] as const) {
    const x = (index - 3) * 16, z = 47 + x * .31
    place(x + .15, z - 7.4, pose, pose === 'couple' ? 2.25 : 1.72, 2.85, high, index % 2 === 0)
  }
  place(-4.1, 35, 'railing', 5.4, 1.22)
  place(7.8, 25, 'umbrella', 1.95, 2.1)
  place(5.1, 11, 'turning', 1.05, 1.95)

  // The procession is broken into small incidents. Clear gaps frame silhouettes and
  // leave room for the live shadow of the traveller between them on each landing.
  for (const [x, z, pose, w, h, mirror] of [
    [-7.1, -10.8, 'couple', 2.20, 2.15, false], [3.7, -12.6, 'returning', 1.24, 2.0, true],
    [8.5, -15.3, 'carrying', 1.36, 1.95, false], [-.7, -18.5, 'runner', 1.74, 1.91, false],
    [-9, -23.2, 'leaning', 1.48, 2.0, true], [5.3, -25.6, 'umbrella', 2.12, 2.32, false],
    [10, -28.7, 'gazing', 1.16, 2.02, false], [-3.1, -30.1, 'turning', 1.16, 1.97, false],
    [-7.6, -35.6, 'runner', 1.66, 1.92, true], [6.8, -39.4, 'couple', 2.22, 2.12, true],
    [1.3, -42.8, 'sitting', 1.47, 1.42, false], [-4.2, -48.0, 'gazing', 1.18, 2.08, true],
    [9.6, -49.4, 'carrying', 1.42, 1.91, true],
  ] as const) place(x, z, pose, w, h, 0, mirror)

  function mural(cx: number, cz: number, yaw: number, along: number, face: number,
    pose: AshPose, w: number, h: number, lift: number) {
    place(cx + along * Math.cos(yaw) + face * Math.sin(yaw),
      cz - along * Math.sin(yaw) + face * Math.cos(yaw), pose, w, h, lift)
  }
  mural(-29, -21, .48, -5.6, -1.8, 'sitting', 1.58, 1.62, .48)
  mural(-29, -21, .48, -3.2, -1.7, 'gazing', 1.30, 2.38, .57)
  mural(-29, -21, .48, 1.6, -1.8, 'leaning', 1.50, 2.18, .35)
  mural(-24, 1, .12, 2.3, -2.1, 'umbrella', 2.14, 2.40, .8)
  mural(31, -9, -.55, 3.1, -1.9, 'carrying', 1.52, 2.20, .83)
  mural(28, -55, -.3, -4.9, -2.0, 'couple', 2.50, 2.30, .55)
  place(-34.5, -32.9, 'bicycle', 2.4, 1.38)
  place(20, 12, 'pole', 2.20, 9.6)
  place(-17, -30, 'pole', 2.35, 10.5)
  place(7.7, -61.0, 'railing', 4.4, 1.16)
  place(-1.6, -68.3, 'returning', 1.19, 1.97)
  place(8.1, -77.7, 'gazing', 1.04, 2.02)
  // The last 22.5 metres around the source are completely unoccupied.
  return memories
}
