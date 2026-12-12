import { PerspectiveCamera, Vector3 } from 'three'
import { TUNE, approach, clamp, damp, deltaAngle } from '../core/config'
import type { Input } from '../core/input'
import type { Physics } from '../core/physics'
import type { Enemy } from '../actors/enemy'

type ShotIntent = { drawn: boolean; target: Vector3 | null; locked?: boolean; targetHeight?: number; hitLens?: number; hitShake?: number
  returnAge?:number; returnFocus?:Vector3; returnBearing?:number; returnStrength?:number; boss?:Enemy }

function smoothBeat(x:number) { const u=clamp(x,0,1); return u*u*(3-2*u) }
export function returnShot(t:number) {
  return smoothBeat(t/.205)*(1-smoothBeat((t-.34)/.44))
}
export function entranceShot(t:number) {
  return smoothBeat(t/.29)*(1-smoothBeat((t-.685)/.315))
}

export class ChaseCamera {
  camera = new PerspectiveCamera(TUNE.camera.fov, 1, 0.09, TUNE.camera.far)
  distance: number = TUNE.camera.distance
  fov: number = TUNE.camera.fov
  impact = 0
  battle = 0
  private zoom = this.distance
  private compression = 0
  private yaw = 0
  private pitch = TUNE.camera.pitch - TUNE.camera.framingTilt
  private viewProgress = 0
  private eyeRetreat = 0
  private center = new Vector3()
  private anchor = new Vector3()
  private follow = new Vector3()
  private lag = new Vector3()
  private boom = new Vector3()
  private bank = 0
  private framing = 0
  private lockBlend = 0
  private ready = false
  private lensFov: number = TUNE.camera.fov

  get eyeView() {
    return this.viewProgress >= 0.72
  }

  get eyeBlend() {
    return this.viewProgress ** 2 * (3 - 2 * this.viewProgress)
  }

  reset() {
    this.ready = false
    this.impact = 0
    this.battle = this.bank = this.framing = this.lockBlend = 0
    this.eyeRetreat = 0
  }

  update(
    dt: number,
    position: Vector3,
    speed: number,
    input: Pick<Input, 'yaw' | 'pitch' | 'firstPerson'>,
    physics: Physics,
    cinema: number,
    hitDirection?: Vector3,
    scene?: ShotIntent,
  ) {
    this.center.copy(position)
    this.center.y += 1.23
    const starting = !this.ready || this.follow.distanceToSquared(this.center) > 9
    const target = scene?.target
    this.lockBlend = starting ? Number(!!scene?.locked) : damp(this.lockBlend, scene?.locked ? 1 : 0, 8, dt)
    const range = target ? Math.hypot(target.x - position.x, target.z - position.z) : 0
    const view = input.firstPerson ? 1 : 0,
      pitch = input.pitch - (input.firstPerson ? 0 : TUNE.camera.framingTilt) -
        this.lockBlend * (target ? clamp(Math.atan2(target.y + (scene?.targetHeight ?? 1.3) - this.center.y, Math.max(2.3, range)), -.12, .19) : 0)
    this.viewProgress = starting
      ? view
      : approach(this.viewProgress, view, dt * 4.6)
    const eye = this.eyeBlend,
      chase = 1 - eye
    this.center.y += (TUNE.camera.firstPerson.eyeHeight - 1.23) * eye
    this.battle = damp(this.battle, scene?.drawn ? 1 : 0, scene?.drawn ? 6.4 : 2.85, dt)
    const close = this.battle * chase
    this.center.y -= close * .14
    if (target && range > 0.01) {
      const together = this.lockBlend * chase * Math.min(.84, range * .24) / range
      this.center.x += (target.x - position.x) * together
      this.center.z += (target.z - position.z) * together
    }
    const inputTurn = deltaAngle(this.yaw, input.yaw)

    if (starting) {
      this.follow.copy(this.center)
      this.yaw = input.yaw
      this.pitch = pitch
      this.zoom = this.distance
    } else {
      this.follow.x = damp(this.follow.x, this.center.x, 25, dt)
      this.follow.y = damp(this.follow.y, this.center.y, 15, dt)
      this.follow.z = damp(this.follow.z, this.center.z, 25, dt)
      this.zoom = damp(this.zoom, this.distance, 12, dt)

      // Keep the rendered heading close to the input used by movement, even on flicks.
      const turn = inputTurn
      this.yaw += turn - clamp(turn * Math.exp(-36 * dt), -0.13, 0.13)
      this.pitch =
        pitch - clamp((pitch - this.pitch) * Math.exp(-32 * dt), -0.09, 0.09)
    }

    this.impact *= Math.exp(-20 * dt)
    const kick = Math.max(this.impact, scene?.hitShake ?? 0)
    this.bank = damp(this.bank, clamp(-inputTurn * .17, -.02094, .02094) *
      clamp(speed / 7, 0, 1) * chase * (1 - close * .7), 9.2, dt)
    const aim = target ? deltaAngle(input.yaw, Math.atan2(position.x - target.x, position.z - target.z)) : 0
    this.framing = damp(this.framing, Math.abs(aim) < 1.05 ? clamp(aim * .32, -.14, .14) * close : 0, 6.7, dt)
    this.lag.subVectors(this.follow, this.center)
    const vertical = clamp(this.lag.y, -0.31, 0.31)
    this.lag.y = 0
    this.lag.clampLength(0, 0.24).multiplyScalar(chase)
    this.lag.y = vertical * (1 - eye * 0.8) + kick * (0.062 - 0.04 * eye)

    // Arc around the contact, then give control back without touching input
    // yaw or bypassing the ordinary near-plane collision solver.
    const age=scene?.returnAge ?? 1
    const accent=returnShot(age)*(scene?.returnStrength??0)*chase
    let azimuth=this.yaw
    if(accent && scene?.returnFocus){
      const x=scene.returnFocus.x-position.x,z=scene.returnFocus.z-position.z
      const focus=Math.min(.39,.91/Math.max(.01,Math.hypot(x,z)))
      this.center.x+=(position.x+x*focus-this.center.x)*accent
      this.center.z+=(position.z+z*focus-this.center.z)*accent
      const turn=clamp(deltaAngle(this.yaw,scene.returnBearing??this.yaw),-.7,.7)
      azimuth+=accent*(turn*.68+.54+.31*smoothBeat((age-.12)/.31))
    }
    // The entrance is a continuous move on the normal collision-tested boom.
    // Blend back before an enemy can attack. Never move the player's facing.
    const boss=scene?.boss, strength=(scene?.returnStrength??0)*chase*(1-accent)
    const intro=boss?.state==='intro'?entranceShot(boss.phase)*strength:0
    const load=boss?.state==='windup'?smoothBeat(boss.phase)*strength:
      boss?.state==='swing'?(1-smoothBeat(boss.phase/.57))*strength:0
    let tilt=0
    if(boss && intro){
      const heading=Math.atan2(position.x-boss.pos.x,position.z-boss.pos.z)
      azimuth+=intro*(deltaAngle(this.yaw,heading)+(boss.kind==='guardian'?.79-.41*boss.phase:.71-.91*boss.phase))
      this.center.x+=(boss.pos.x-this.center.x)*intro
      this.center.z+=(boss.pos.z-this.center.z)*intro
      this.center.y+=(boss.pos.y+boss.spec.h*(.53+.075*boss.phase)-this.center.y)*intro
      tilt=(this.pitch+.079-.044*boss.phase)*intro
    }
    const yawSin = Math.sin(azimuth),
      yawCos = Math.cos(azimuth),
      armPitch = this.pitch + TUNE.camera.framingTilt * chase*(1-intro) - .12*accent-tilt,
      pitchCos = Math.cos(armPitch),
      sprint = clamp((speed - 5.8) / (TUNE.move.speed - 5.8), 0, 1),
      lensKick = scene?.hitLens ?? 0,
      shoulder = (1.02 - close * .34 - this.lockBlend * .35 + cinema * TUNE.combat.cameraShoulder - this.framing * 1.8)*(1-.87*accent)*(1-intro),
      distance = this.zoom + .17 * sprint * chase - close * .92 - TUNE.combat.cameraPush * cinema +
        lensKick * .037 + this.lockBlend * chase * clamp(range * .09, .08, .80)

    // Move the eye backward a little when a nearby actor fills the lens.
    let retreat = 0
    if (view > 0) {
      for (const actor of physics.crowd) {
        if (
          actor.state === 'dead' ||
          this.center.y > actor.pos.y + actor.spec.h + 0.2 ||
          this.center.y < actor.pos.y - 0.15
        ) continue
        const x = actor.pos.x - this.center.x,
          z = actor.pos.z - this.center.z,
          forward = -(x * yawSin + z * yawCos),
          side = Math.abs(x * yawCos - z * yawSin),
          coverage = 1 - clamp((side - actor.spec.r) / 0.32, 0, 1)
        if (forward >= -0.1)
          retreat = Math.max(retreat, clamp(actor.spec.r + 0.88 - forward, 0, 0.48) * coverage)
      }
    }
    this.eyeRetreat = starting ? retreat : damp(this.eyeRetreat, retreat, retreat > this.eyeRetreat ? 23 : 9, dt)
    const dolly=distance-(distance-2.85)*accent+((boss?.spec.h??2)*1.56-distance)*intro+.23*load
    this.boom
      .set(
        yawSin * pitchCos * dolly + yawCos * shoulder,
        Math.sin(armPitch) * dolly,
        yawCos * pitchCos * dolly - yawSin * shoulder,
      )
      .multiplyScalar(chase)
      .add(this.lag)
    this.boom.x += yawSin * this.eyeRetreat * eye
    this.boom.z += yawCos * this.eyeRetreat * eye
    if (hitDirection) this.boom.addScaledVector(hitDirection, kick * (.11 + cinema * .07) * (1 - .66 * eye))

    this.boom.y -= cinema * chase * .067

    const targetFov = clamp(
      this.fov + speed * (.43 - eye * .24) +
        sprint * (2.88 - 1.45 * eye) * (1 - cinema) -
        close * (4.1 + speed * .24) - cinema * TUNE.combat.cameraFovPulse,
      65,
      90,
    )
    this.lensFov = starting ? targetFov : damp(this.lensFov, targetFov, 8, dt)
    this.camera.fov = clamp(this.lensFov + lensKick * (1 - .58 * eye)-6*accent-17*intro-2.55*load, 50, 100)
    this.camera.near = .09 + .07 * eye
    this.camera.updateProjectionMatrix()
    const edgeAcrossFrame = hitDirection ? hitDirection.x * yawCos - hitDirection.z * yawSin : 0
    const contactRoll = edgeAcrossFrame * (scene?.hitShake ?? 0) * .016 * chase
    this.camera.rotation.set(-this.pitch - cinema * chase * .026 + close * .025+.12*accent+tilt, azimuth + this.framing*(1-intro), this.bank + contactRoll-.052*accent, 'YXZ')

    // The entire near plane needs clearance, including the corners in wide viewports.
    const halfHeight = Math.tan(this.camera.fov * Math.PI / 360),
      radius = Math.max(
        0.22,
        this.camera.near * Math.hypot(1, halfHeight, halfHeight * this.camera.aspect) + 0.025,
      )
    for (let lift = 0; lift <= 3; lift += 0.75) {
      this.anchor.copy(this.center)
      this.anchor.y += lift
      if (!physics.clearCameraAnchor(this.anchor, radius)) continue

      const length = this.boom.length()
      this.boom.normalize()
      const hit =
        length > 1e-6
          ? physics.cameraDistance(this.anchor, this.boom, length, radius)
          : length
      const clearance = hit < length ? Math.max(0, hit - 0.028) : length,
        required = length - clearance
      this.compression = starting
        ? required
        : Math.max(required, damp(this.compression, 0, 8, dt))
      this.camera.position
        .copy(this.anchor)
        .addScaledVector(this.boom, Math.max(0, length - this.compression))
      this.ready = true
      break
    }
  }

  resize(w: number, h: number) {
    this.camera.aspect = w / Math.max(1, h)
    this.camera.updateProjectionMatrix()
  }
}
