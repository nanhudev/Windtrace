import { Vector3, type Quaternion } from 'three'
import { TUNE, clamp } from '../core/config'

export const impactProfiles = {
  guard:     { rank: 0, stop: .026, shake: .19, fov: .2, rim: .04, flash: .11, sparks: 15, spread: .58, speed: 6.8 },
  light:     { rank: 1, stop: .022, shake: .10, fov: 0,   rim: 0,   flash: .10, sparks: 9,  spread: .45, speed: 4.8 },
  kill:      { rank: 2, stop: .042, shake: .24, fov: 1,   rim: .12, flash: .18, sparks: 15, spread: .55, speed: 5.6 },
  heavy:     { rank: 3, stop: .053, shake: .37, fov: 2.1, rim: .26, flash: .31, sparks: 17, spread: .58, speed: 6.2 },
  iai:       { rank: 4, stop: .062, shake: .44, fov: 2.8, rim: .32, flash: .36, sparks: 21, spread: .43, speed: 7.0 },
  break:     { rank: 5, stop: .066, shake: .53, fov: 2.9, rim: .43, flash: .44, sparks: 23, spread: .85, speed: 6.1 },
  parry:     { rank: 6, stop: TUNE.combat.parryStop, shake: .47, fov: 1.7, rim: .34, flash: .61, sparks: 30, spread: .92, speed: 7.6 },
  execute:   { rank: 7, stop: .103, shake: .67, fov: 4.4, rim: .64, flash: .56, sparks: 32, spread: .65, speed: 8.1 },
} as const

export type ImpactKind = keyof typeof impactProfiles
export type ImpactProfile = typeof impactProfiles[ImpactKind]

export class ContactFeedback {
  readonly point = new Vector3()
  readonly direction = new Vector3()
  kind: ImpactKind = 'light'
  age = 1

  private accent = 0
  private readonly localImpulse = new Vector3()
  clear() { this.age = 1; this.accent = 0 }

  addImpulse(heading: Quaternion, local: readonly [number, number, number], weight: number) {
    this.accent = Math.max(this.accent, weight)
    this.localImpulse.fromArray(local).applyQuaternion(heading)
    this.direction.addScaledVector(this.localImpulse, weight).normalize()
  }

  begin(kind: ImpactKind, point: Vector3, direction: Vector3) {
    if (this.age < .045 && impactProfiles[kind].rank <= impactProfiles[this.kind].rank) return false
    this.age = 0
    this.accent = 0
    this.kind = kind
    this.point.copy(point)
    this.direction.copy(direction)
    return true
  }

  tick(dt: number) { this.age = Math.min(1, this.age + dt) }

  get flash() {
    const p = impactProfiles[this.kind]
    const specularTime = Math.min(.038, p.stop)
    return p.flash * Math.max(0, 1 - this.age / specularTime) ** 2
  }
  get shake() { return (impactProfiles[this.kind].shake + this.accent) * Math.max(0, 1 - this.age / .18) ** 2 }
  get rim() {
    const t = clamp(this.age / .26, 0, 1)
    return impactProfiles[this.kind].rim * (1 - t) ** 2
  }
  get fov() {
    const p = impactProfiles[this.kind]
    // Read the blade on contact, then let the lens overshoot as the stroke releases.
    const t = clamp((this.age - p.stop * .42) / (.18 + p.stop * .66), 0, 1)
    return -p.fov * Math.cos(t * Math.PI * 1.52) * (1 - t) ** 2
  }
}
