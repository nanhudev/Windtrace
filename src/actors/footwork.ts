import { Euler, Object3D, Quaternion, Vector3 } from 'three'
import type { ActionClipSpec } from '../weapons/module'
import { clamp } from '../core/config'
import type { Physics } from '../core/physics'
import { height } from '../world/terrain'
import { solveLimb, worldRotation } from './limbs'

const goal = new Vector3(), pole = new Vector3(), heading = new Vector3()
const sideAxis = new Vector3(), frontAxis = new Vector3()
const tilt = new Euler(), rotation = new Quaternion(), rootQ = new Quaternion()
const up = new Vector3(0, 1, 0), surfaceUp = new Vector3(), slope = new Quaternion()
const ease = (x: number) => {
  const t = clamp(x, 0, 1)
  return t * t * (3 - 2 * t)
}

class Foot {
  at = new Vector3()
  from = new Vector3()
  normal = new Vector3(0, 1, 0)
  planted = false
  ready = false
  constructor(readonly thigh: Object3D, readonly shin: Object3D, readonly ankle: Object3D) {}
}

const REST = -2, GAIT = -1

export class Footwork {
  ground?: Pick<Physics, 'footGround'> & Partial<Pick<Physics, 'height'>>
  readonly contacts: Vector3[] = []
  private readonly feet: [Foot, Foot]
  private lastMode: number | undefined

  constructor(private root: Object3D, n: Record<string, Object3D>) {
    this.feet = [
      new Foot(n.ThighR, n.ShinR, n.FootR),
      new Foot(n.ThighL, n.ShinL, n.FootL),
    ]
  }

  reset() {
    this.lastMode = undefined
    this.contacts.length = 0
    for (const f of this.feet) f.ready = f.planted = false
  }

  step(
    dt: number, cycle: number, speed: number, stance: number, air: number,
    stage: number, phase: number, dead: number, pace: number, stride: number,
    velocity: Vector3, brake: number, dash: number, footwork?: ActionClipSpec['footwork'],
  ) {
    const root = this.root
    this.contacts.length = 0
    const drive = stage >= 0 && !!footwork
    const mode = drive ? stage : speed > .28 ? GAIT : REST
    const plantStrength = (1 - air) * (1 - dead) * (1 - clamp(dash * 1.9, 0, 1))
    const duty = .45 - (.285 - .02 * stance) * pace
    root.getWorldQuaternion(rootQ)
    sideAxis.set(1, 0, 0).applyQuaternion(rootQ)
    frontAxis.set(0, 0, 1).applyQuaternion(rootQ)
    heading.copy(velocity.lengthSq() > .045 ? velocity : frontAxis).normalize()

    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1
      const foot = this.feet[i], ankle = foot.ankle
      const gait = (cycle + i * .5) % 1
      const footName=i===0 ? 'R' : 'L'
      const step=drive ? footwork[footwork[0].foot===footName ? 0 : 1] : undefined
      const start=step?.swing[0] ?? duty
      const end=step?.swing[1] ?? 1
      const clock = drive ? phase : gait
      const u = clamp((clock - start) / (end - start), 0, 1)
      const lifted = clock > start && clock < end && mode !== REST
      const extension = step ? step.extension
        : mode === REST ? .11 * brake : stride * duty * .53

      goal.copy(root.position)
        .addScaledVector(sideAxis, side * (.124 + .062 * stance + .026 * brake) * root.scale.x)
        .addScaledVector(frontAxis, -side * (.13 * stance + .055 * (1-stance) * (1-pace)))
        .addScaledVector(drive ? frontAxis : heading, extension)
      const p = root.position
      const sample = this.ground?.height ?? height
      const ground = sample(p.x, p.z)
      const surface = Math.abs(p.y - ground) < .2 ? sample(goal.x, goal.z) + (p.y - ground) : p.y
      goal.y = surface
      surfaceUp.copy(up)
      if (air < .30 && dead < .1 && dash < .25) this.ground?.footGround(goal, surfaceUp)
      goal.y += .083 * root.scale.x

      if (!foot.ready || dt === 0 || plantStrength < .08) {
        ankle.getWorldPosition(foot.at)
        foot.from.copy(foot.at)
        foot.planted = false
        foot.ready = true
      }
      if (mode !== this.lastMode) {
        ankle.getWorldPosition(foot.at)
        foot.from.copy(foot.at)
        foot.planted = false
      }
      if (lifted) {
        if (foot.planted) foot.from.copy(foot.at)
        foot.planted = false
        foot.at.lerpVectors(foot.from, goal, ease(u))
        // A short lifted step skims the ground. At speed the heel folds up
        // early and extends into the plant before the support foot changes.
        const liftPhase = u + .125 * Math.sin(Math.PI * u) * pace
        const arc = Math.sin(Math.PI*u)
        foot.at.addScaledVector(sideAxis, side*arc*arc*(drive ? .032 : .021*pace))
        foot.at.y += Math.sin(Math.PI * liftPhase) ** 1.4 *
          (drive ? .11 : .061 + .26 * pace * (1 - .26 * stance))
      } else if (mode === REST || plantStrength < .38) {
        foot.at.lerp(goal, 1 - Math.exp(-(8 + 6 * brake) * dt))
        foot.normal.lerp(surfaceUp, 1 - Math.exp(-20 * dt)).normalize()
        foot.planted = true
      } else {
        if (!foot.planted && (!drive || u >= .94)) {
          foot.at.copy(goal)
          foot.normal.copy(surfaceUp)
          if (plantStrength > .68 && speed > .52 && dt > 0) this.contacts.push(foot.at)
        }
        foot.planted = true
      }

      pole.copy(root.position).addScaledVector(sideAxis, side * .21)
        .addScaledVector(heading, .77)
      pole.y += .44
      solveLimb(foot.thigh, foot.shin, ankle, foot.at, pole, plantStrength, root.scale.x)
      const toe = lifted ? -.24 * Math.sin(u * 2 * Math.PI) * (drive ? .64 : pace)
        : gait < duty ? .16 * ease((gait - duty * .56) / (duty * .44)) * pace : 0
      rotation.setFromEuler(tilt.set(toe, 0, -side * .024)).premultiply(rootQ)
      if (!lifted) rotation.premultiply(slope.setFromUnitVectors(up, foot.normal))
      worldRotation(ankle, rotation, plantStrength)
    }
    this.lastMode = mode
  }
}
