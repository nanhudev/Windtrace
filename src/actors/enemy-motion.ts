import * as T from 'three'
import { clamp } from '../core/config'
import type { Physics } from '../core/physics'
import { anticipation, type EnemyBeat } from '../game/enemy-attacks'
import type { EnemyKind } from './enemy'
import type { State } from './enemy'
import type { Carry } from './carry'

const up = new T.Vector3(0, 1, 0), down = new T.Vector3(0, -1, 0), front = new T.Vector3(0, 0, 1)
const v = () => new T.Vector3(), q = () => new T.Quaternion()
const smooth = (x: number) => { const u = clamp(x, 0, 1); return u * u * (3 - 2 * u) }
const TAU = 2 * Math.PI
const position = v(), angles = new T.Euler(), rotation = q()
const a = v(), b = v(), c = v(), d = v(), aim = v(), place = v(), pole = v(), normal = v()
const worldRotation = q(), parentRotation = q()

export type EnemyFrame = {
  state: State
  beat: EnemyBeat
  phase: number
  age: number
  travelled: number
  feint: number
  turn: number
  hit: T.Vector3
  hitPower: number
  second: boolean
  air: number
  parry?: number
  parrySide?: number
  physics?: Physics
}

function legJoint(parent: T.Object3D, child: T.Object3D, dir: T.Vector3) {
  parent.getWorldQuaternion(parentRotation).invert()
  child.quaternion.setFromUnitVectors(down, dir.normalize().applyQuaternion(parentRotation))
}
function limb(upper: T.Object3D, lower: T.Object3D, joint: T.Object3D, target: T.Vector3, bend: T.Vector3, scale: number) {
  upper.getWorldPosition(a)
  d.subVectors(target, a)
  const ab = lower.position.length() * scale, bc = joint.position.length() * scale
  const reach = clamp(d.length(), 0.09, (ab + bc) * 0.992)
  d.normalize()
  c.copy(a).addScaledVector(d, reach)
  bend.addScaledVector(d, -d.dot(bend)).normalize()
  const along = (ab * ab - bc * bc + reach * reach) / (2 * reach)
  b.copy(a).addScaledVector(d, along)
    .addScaledVector(bend, Math.sqrt(Math.max(0, ab * ab - along * along)))
  legJoint(upper.parent!, upper, d.subVectors(b, a))
  legJoint(upper, lower, d.subVectors(c, b))
}

function swingTravel(phase: number, impact: number) {
  const pull = phase / impact
  const settle = (phase-impact)/(1-impact)
  return phase < impact
    ? .52*pull**2.22-.035*Math.sin(Math.PI*pull)
    : .52+.48*(1-(1-settle)**3.25)+.047*Math.sin(Math.PI*settle)**2
}

export class EnemyMotion {
  private bind = new Map<string, { node: T.Object3D; x: number; y: number; z: number }>()
  private phase = 0
  private blend = 1
  private idle = 0
  private weaponA = -0.58
  private weaponE = -0.64
  private handZ = 0.14
  private pitch = 0
  private roll = 0
  private feet: { side: number; front: number; upper: string; lower: string; end: string; anchor: T.Vector3; planted: boolean }[]
  constructor(
    private kind: EnemyKind, private root: T.Object3D,
    private model: T.Object3D, private n: Record<string, T.Object3D>,private province=0,
  ) {
    for (const [name, node] of Object.entries(n)) {
      const { x, y, z } = node.position
      this.bind.set(name, { node, x, y, z })
    }
    const wolf = kind === 'beast'
    this.feet = (wolf ? ['FR', 'FL', 'BR', 'BL'] : ['R', 'L']).map((id) => ({
      side: id.endsWith('R') ? -1 : 1,
      front: id[0] === 'B' ? -1 : 1,
      upper: (wolf ? 'Leg' : 'Thigh') + id,
      lower: (wolf ? 'Knee' : 'Shin') + id,
      end: (wolf ? 'Paw' : 'Foot') + id,
      anchor: v(), planted: false,
    }))
  }

  private set(name: string, x = 0, y = 0, z = 0, dy = 0, dz = 0) {
    const bind = this.bind.get(name)
    if (!bind) return
    const node = bind.node
    rotation.setFromEuler(angles.set(x, y, z))
    node.quaternion.slerp(rotation, this.blend)
    position.set(bind.x, bind.y + dy, bind.z + dz)
    node.position.lerp(position, this.blend)
  }

  update(dt: number, f: EnemyFrame, carry: Carry) {
    const { state, beat, phase } = f
    const wolf = this.kind === 'beast', giant = this.kind === 'guardian', boss = this.kind === 'duelist'
    const idle = state === 'idle', patrol = state === 'patrol' || state === 'returning'
    const swing = state === 'swing', wind = state === 'windup'
    const attacking = swing || wind
    const intro = state === 'intro' || state === 'awaken'
    const broken = state === 'broken', dead = state === 'dead'
    const move = f.travelled > 0.001
    const pace = clamp(f.travelled / Math.max(dt, 1e-4) / (wolf ? 5.6 : giant ? 2.85 : 4.5), 0, 1)
    this.idle += dt
    this.phase = (this.phase + f.travelled / (wolf ? 2.15 : giant ? 1.33 : 1.42)) % 1
    const deflection = f.parry ?? 0
    this.blend = dt > 0 ? 1 - Math.exp(-(swing ? 64 : deflection > .7 ? 42 : broken ? 24 : 19) * dt) : 1
    const stride = this.phase * TAU
    const breath = Math.sin(this.idle * (wolf ? 2.1 : giant ? 1.15 : 2.4))
    const gather=wind ? anticipation(beat, f.age) : 0
    const charge = gather - (giant?.14:boss?.11:.07)*Math.sin(Math.PI*gather)
    const travel = swing ? swingTravel(phase, beat.contact) : 0
    const recovery = state === 'recover' ? (1 - smooth(phase)) : 0
    const kick = Math.min(1, f.hitPower) * (giant ? 0.46 : 1)
    const lean = f.hit.dot(front) * kick
    const side = f.hit.x * kick
    const lowered = (idle || patrol ? 0 : 0.045) + pace * (giant ? 0.023 : 0.05)
    const wobble = pace * Math.sin(stride) * (giant ? .081 : boss ? .082 : .135)
    const breathe=breath*(1-pace)*(attacking||dead?0:1)
    let waist = -lowered + pace*(giant?.019:wolf?.051:.026)*(.45+.55*Math.cos(2*stride-.45))+.008*breathe
    let chest = pace * (wolf ? 0.23 : 0.12), chestYaw = -wobble, chestRoll = f.turn * 0.09
    let head = 0.027 * breath, headYaw = 0, headRoll = 0
    let angle = -0.46, elev = -0.46, handZ = 0.14
    let support = 0
    const recoilAge = 1 - deflection
    const bounce = smooth(recoilAge * 13) * (1 - smooth((recoilAge - .14) * 1.16))
    const breakDrop = broken ? smooth((phase - .065) * 8.7) * (1 - smooth((phase - .74) * 3.85)) : 0
    if (idle) {
      if (wolf) { waist -= 0.34; chest = 0.16; head = 0.33 + 0.09 * breath; headYaw = 0.13 * breath }
      else if (giant) { waist = -.015; chest = .09+.025*breathe; head = -.06 }
      else if (!boss) { waist -= .036; chest = .045; chestRoll = -.062; headYaw = -.16+.078*breathe }
      else { chest = -.04; head = .09; chestYaw=.19; headYaw=-.15 }
    }
    if (intro) {
      waist -= 0.06 * Math.sin(Math.PI * phase)
      chest -= (boss||giant?.035:.2) * Math.sin(Math.PI * phase)
      head -= (boss||giant?.015:.12) * Math.sin(Math.PI * phase)
      if (giant || boss) {
        const rise=smooth((phase-.08)/.39), draw=smooth((phase-.43)/.23)
        const plant=smooth((phase-.63)/.1), settle=smooth((phase-.74)/.26)
        const kneel=1-rise, drive=plant-settle
        waist-=.142*kneel+.095*drive
        chest+=.34*kneel-.15*draw+.25*plant-.096*settle
        chestYaw+=-.44*rise+.82*draw-.37*settle
        chestRoll+=.068*rise-.16*draw+.09*settle
        head+=.28*(1-smooth((phase-.04)/.17))+.11*rise+.092*draw-.19*plant
        support=.48*rise-.24*draw+.23*drive
        angle=giant ? -.68+1.87*rise-1.49*plant : .54-2.03*draw+.93*settle
        elev=giant ? -.47+1.18*rise-1.02*plant : -.53+1.23*draw-.87*plant-.25*settle
        handZ=.19+.18*rise-.19*settle
        const reveal=rise-settle
        if(this.province===1){
          chest+=.23*reveal-.19*plant+.19*settle
          chestYaw-=.49*reveal
          head+=.22*reveal
          elev-=.85*draw*(1-settle)
        }else if(this.province===3){
          chestYaw+=.47*reveal
          chestRoll-=.14*reveal
          angle+=1.18*reveal
          elev+=.39*draw*(1-settle)
          support+=.61*reveal
        }else if(this.province===4){
          chestYaw+=.34*reveal
          head+=.19*reveal
          angle-=.43*reveal
          elev-=.52*draw*(1-settle)
          support+=1.23*draw*(1-settle)
        }
      }
    }
    if (attacking) {
      const u = wind ? charge : 1 - travel
      switch (beat.style) {
        case 'wind-arrow':
          waist -= .085 * u
          chestYaw += .46 * u
          chest -= .16 * u
          angle = -.44 * u
          elev = .92 * u + .10
          handZ = .23 + .31 * travel
          break
        case 'thrust':
          waist -= u * 0.09
          chestYaw -= 0.59 * u
          chest += wind ? -0.16 * charge : 0.45 * Math.sin(Math.PI * travel)
          angle = -0.84 * u + 0.035
          elev = -0.07 + 0.21 * u
          handZ = wind ? 0.03 - 0.29 * charge : 0.01 + 0.64 * Math.sin(Math.PI * travel * 0.75)
          break
        case 'leap':
        case 'cross-leap':
          waist -= wind ? 0.27 * charge : 0.1 * (1 - travel)
          chest += wind ? 0.44 * charge : -0.29 + travel * 0.58
          chestYaw += beat.style === 'cross-leap' ? 0.42 * (1 - travel) : 0
          head -= 0.18 * u
          break
        case 'tail':
          chestYaw += wind ? -0.57 * charge : -0.71 + travel * 1.62
          chest += 0.13
          break
        case 'hammer':
        case 'cleave':
          waist -= 0.13 * u
          chest -= 0.36 * u
          chest += swing ? 0.8 * Math.sin(Math.PI * travel * 0.65) : 0
          angle = wind ? -0.32 * charge : -0.32 + 0.72 * travel
          elev = wind ? -0.23 + 1.72 * charge : 1.49 - 2.72 * travel
          handZ = 0.35 + (swing ? 0.23 * Math.sin(Math.PI * travel) : 0)
          break
        case 'stomp':
          waist -= 0.15 * u
          chest -= 0.14 * u
          angle = -1.15
          elev = -0.98
          break
        case 'iai':
          waist -= 0.15 * u
          chestYaw += wind ? 0.54 * charge : 0.54 - 1.15 * travel
          chest += 0.19
          angle = beat.danger ? -1.51 * u - 0.08 : wind ? -1.98 * charge : -1.98 + 3.72 * travel
          elev = beat.danger ? -0.25 + 0.14 * travel : -0.18 + 0.34 * travel
          handZ = wind ? 0.07 : beat.danger ? 0.43 + 0.35 * Math.sin(Math.PI * travel) : 0.43
          break
        case 'low-sweep':
          waist -= 0.24 + 0.09 * u
          chest += 0.21
          chestYaw += wind ? -0.42 * charge : -0.62 + 1.35 * travel
          angle = wind ? -2.17 * charge : -2.17 + 4.24 * travel
          elev = -0.54 + 0.11 * travel
          handZ = 0.44
          break
        case 'rising':
          waist -= 0.115 * u
          chestYaw += wind ? 0.45 * charge : 0.45 - 0.96 * travel
          angle = wind ? 1.58 * charge : 1.58 - 3.08 * travel
          elev = -0.6 + 1.65 * travel
          handZ = 0.43
          break
        default:
          waist -= (beat.style === 'drag' ? 0.14 : 0.095) * u
          chestYaw += wind ? -0.62 * charge : -0.62 + 1.19 * travel
          angle = wind ? -1.83 * charge : -1.83 + 3.71 * travel
          elev = beat.style === 'drag' ? -0.72 + 0.39 * travel :
            0.23 - 0.42 * travel
          handZ = 0.39
          break
      }
      if(boss || giant){
        const tension=wind?charge:1-smooth(travel)
        const strike=swing?Math.sin(Math.PI*clamp(travel,0,1)):0
        const mass=giant?1.24:1
        waist-=mass*((beat.style==='stomp'?0:.053)*tension+.04*strike)
        chest+=mass*(-.095*tension+.12*strike)
        chestRoll+=.13*tension-.092*strike
        head+=.102*tension-.118*strike
        handZ+=.071*strike
      }
      if (wind && beat.danger) {
        const load = smooth(charge)
        const stomp = beat.style === 'stomp'
        waist -= (stomp ? .11 : .068) * load
        chest += (stomp ? -.19 : .17) * load
        chestRoll += (stomp ? -.24 : .12) * load
        head -= .19 * load
        support = .48 * load
      } else if (wind && !wolf && !f.beat.red) {
        support = .24 * charge
        chestRoll -= (giant ? .11 : .17) * charge
        headYaw -= .13 * charge
      }
      if (swing && phase > beat.contact + .045) {
        const follow = smooth((phase - beat.contact - .045) * 3.5)
        chestYaw += (beat.style === 'rising' ? -.30 : .34) * follow
        chest += (giant ? .20 : .12) * follow
        support = -.19 * follow
      }
    } else if (broken) {
      const weakSide = f.parrySide ?? 1
      const loseBalance = Math.sin(Math.PI * clamp(phase * 7.9, 0, 1))
      waist -= (wolf ? .31 : giant ? .40 : .35) * breakDrop
      chest = (wolf ? .29 : .48) * breakDrop - .61 * loseBalance
      chestYaw = (.24 * weakSide) * breakDrop
      chestRoll = (wolf ? .88 : giant ? .27 : .39) * breakDrop
      head = .46 * breakDrop - .16 * loseBalance
      angle = -.87 - .52 * loseBalance
      elev = -.89 * breakDrop + 1.16 * loseBalance
      handZ = .19 + breakDrop * .13
      support = .32 * breakDrop
    } else if (state === 'stagger') {
      const stumble = 1 - smooth(phase)
      waist -= .092 * stumble
      chest -= .31 * stumble
      chestRoll += .26 * stumble * (side < 0 ? 1 : -1)
      head += .16 * stumble
      angle -= .49 * stumble
      elev += .58 * stumble
      support = .19 * stumble
    } else if (dead) {
      const fall = smooth(phase * 1.4)
      waist -= fall * (wolf ? 0.61 : giant ? 0.49 : boss ? 0.35 : 0.48)
      chest = (wolf ? 0.16 : giant ? 0.67 : boss ? 0.46 : 0.94) * fall
      chestRoll = wolf ? 1.61 * fall + 0.53 * Math.sin(phase * Math.PI) :
        (giant ? 0.09 : boss ? -0.07 : -0.31) * fall
      head = 0.46 * fall
      angle = boss || giant ? 0.22 : 1.24 * fall
      elev = -(boss ? 1.42 : giant ? 1.19 : .94) * fall
      handZ = 0.26
    } else {
      chest += .19 * recovery + .18 * f.feint
      angle += .35 * recovery - .41 * f.feint
      elev += .31 * f.feint
    }
    if (!dead && deflection > 0) {
      const bias = f.parrySide ?? 1
      chest -= (giant ? .36 : .46) * bounce
      chestYaw += .45 * bias * bounce
      chestRoll -= .25 * bias * bounce
      head -= .11 * bounce
      waist -= .09 * bounce
      angle += (.96 + .18 * Math.sin(recoilAge * 11)) * bias * bounce
      elev += 1.25 * bounce
      handZ -= .17 * bounce
      support += .41 * bounce
    }
    if(!dead && !broken){
      const gather=wind?charge:0, drive=swing?Math.sin(Math.PI*travel):0
      waist-=(giant?.04:.026)*gather+.035*drive+.047*kick
      chest+=.022*breathe-.024*gather+.06*drive
      chestRoll+=.14*f.turn*pace
      headYaw-=chestYaw*(boss?.38:.23)
      head-=.048*drive+.19*lean
    }
    chest -= lean * .49
    chestRoll -= side * .54
    headRoll += side * .23
    this.model.position.y = f.air
    if (wolf && f.physics && f.air < .025 && !dead && !broken) {
      const pos = this.root.position, yaw = this.root.rotation.y
      const fx = Math.sin(yaw)*.52, fz = Math.cos(yaw)*.52
      const rx = Math.cos(yaw)*.30, rz = -Math.sin(yaw)*.30
      const ground = f.physics
      const h = (x:number,z:number) => {
        place.set(pos.x+x,pos.y,pos.z+z)
        return ground.footGround(place,normal,pos.y) ? place.y : pos.y
      }
      this.pitch = T.MathUtils.lerp(this.pitch, clamp(Math.atan2(h(-fx,-fz)-h(fx,fz),1.04),-.33,.33),this.blend)
      this.roll = T.MathUtils.lerp(this.roll, clamp(Math.atan2(h(rx,rz)-h(-rx,-rz),.60),-.33,.33),this.blend)
      chest += this.pitch
      chestRoll += this.roll
    }
    this.set('Pelvis', 0.015 + chest * 0.26, wobble, chestRoll * 0.39, waist)
    this.set('Chest', chest, chestYaw, chestRoll, wolf ? waist : 0)
    this.set('Head', head, headYaw, headRoll)
    this.set('Cape', pace * 0.66 + 0.23 * Math.abs(chestYaw), f.turn * 0.24, wobble * 0.7)
    this.set('CapeHem', pace * .49 + .14 * pace*Math.sin(stride - .7) + bounce * .31+.05*breath, chestYaw * .28-.18*f.turn, .08*breath)
    this.set('Tail', wolf && beat.style === 'tail' && attacking ? 0.1 : 0.12 * breath,
      wolf && beat.style === 'tail' && attacking ? -1.32 + 3.01 * travel : -0.23 * Math.sin(stride - 0.56), 0.14 * pace)
    this.set('TailTip', .17*breath+.12*pace, .34*Math.sin(stride-1.1)+.26*breath-.25*f.turn, 0)
    this.poseFeet(f, pace, move, dead || broken || intro || (swing && f.air > 0.035), breakDrop)
    if (!wolf) {
      this.set('ArmL', idle && boss ? .53 : -.34 - wobble * 1.9 - .53 * charge - support,
        -.19 * support, idle && boss ? .28 : -.12 - .14 * charge - .63 * support)
      this.set('ForeL', idle && boss ? -.32 : -.58 - charge * .33 + .45 * support)
      this.set('ArmR', idle && boss ? 0.53 : -0.4 + wobble, 0, idle && boss ? -.28 : .11)
      this.set('ForeR', -0.64)
      if (giant || dead || carry.state !== 'sheathed') {
        this.weaponA = T.MathUtils.lerp(this.weaponA, angle, this.blend)
        this.weaponE = T.MathUtils.lerp(this.weaponE, elev, this.blend)
        this.handZ = T.MathUtils.lerp(this.handZ, handZ, this.blend)
        this.grip(giant, this.weaponA, this.weaponE, this.handZ, attacking, dead)
      }
    }
  }

  private poseFeet(f: EnemyFrame, pace: number, moving: boolean, locked: boolean, breakDrop: number) {
    const wolf = this.kind === 'beast'
    const scale = this.root.scale.x
    const swing = f.state === 'swing'
    const stomp = f.beat.style === 'stomp' && f.state === 'windup' ? anticipation(f.beat, f.age) : 0
    for (const foot of this.feet) {
      if (stomp > 0 && foot.upper === 'ThighR') {
        this.set(foot.upper, -1.69 * stomp, 0, -.15 * stomp)
        this.set(foot.lower, 2.24 * stomp)
        this.set(foot.end, -.49 * stomp)
        foot.planted = false
        continue
      }
      const offset = (foot.side > 0 ? 0.5 : 0) + (foot.front < 0 ? 0.28 : 0)
      const phase = (this.phase + offset) % 1
      const stride = Math.cos(TAU * phase) * pace
      if (locked) {
        if(!wolf && (f.state==='intro'||f.state==='awaken')){
          const lift=foot.side<0?Math.sin(Math.PI*clamp((f.phase-.52)/.21,0,1)):0
          const knee=.69*(1-smooth((f.phase-.08)/.39))+.19*Math.sin(Math.PI*f.phase)
          this.set(foot.upper,-.51*knee-.72*lift+.11*foot.side,0,-foot.side*(.19+.06*lift))
          this.set(foot.lower,knee+.95*lift)
          this.set(foot.end,-.49*knee-.23*lift)
          foot.planted=false
          continue
        }
        const fall = f.state === 'dead' ? smooth(f.phase * 1.4) : breakDrop
        if (f.state === 'broken' && !wolf) {
          const planted = foot.side < 0
          this.set(foot.upper, (planted ? -1.16 : .05) * fall, foot.side * .08, -foot.side * .16 * fall, 0, .031 * foot.side * fall)
          this.set(foot.lower, (planted ? 1.41 : 1.69) * fall)
          this.set(foot.end, (planted ? -.27 : -.93) * fall)
        } else {
          this.set(foot.upper, (wolf ? .44 * foot.front : -.75 + .31 * foot.side) * fall
            + (swing ? -.73 * foot.front : 0), 0, -foot.side * .18 * fall)
          this.set(foot.lower, (wolf ? -foot.front * .94 : 1.44) * fall + (swing ? .38 : 0))
          this.set(foot.end, -.45 * fall)
        }
        foot.planted = false
        continue
      }
      const lifting = phase < 0.51 ? 0 : Math.sin(Math.PI * (phase - 0.51) / 0.49)
      const direction = wolf && foot.front < 0 ? -1 : 1
      this.set(foot.upper, 0.58 * stride * direction, 0, wolf ? 0.06 * foot.side : -foot.side * 0.073)
      this.set(foot.lower, (wolf ? -0.21 * foot.front : 0.12) + direction * lifting * pace * 0.97)
      this.set(foot.end, -lifting * pace * 0.3)
      const rig = this.n, ankle = rig[foot.end], thigh = rig[foot.upper]
      if (!f.physics || f.air > 0.02) continue
      ankle.getWorldPosition(place)
      const stance = !moving || phase < (wolf ? 0.46 : 0.51)
      if (stance && !foot.planted) {
        foot.anchor.copy(place)
        if (f.physics.footGround(foot.anchor, normal, this.root.position.y))
          foot.planted = true
      }
      if (!stance) foot.planted = false
      if (!foot.planted) continue
      place.copy(foot.anchor).y += (wolf ? 0.075 : 0.087) * scale
      thigh.getWorldPosition(position)
      const reach = (rig[foot.lower].position.length() + ankle.position.length()) * scale
      if (position.distanceToSquared(place) > (reach + 0.045) ** 2) {
        foot.planted = false
        continue
      }
      pole.copy(front).multiplyScalar(direction).applyQuaternion(this.root.quaternion)
      limb(thigh, rig[foot.lower], ankle, place, pole, scale)
      rig[foot.lower].getWorldQuaternion(parentRotation).invert()
      ankle.quaternion.copy(parentRotation.multiply(this.root.quaternion))
    }
  }

  private grip(twoHanded: boolean, angle: number, elevation: number, reach: number, attacking: boolean, dead: boolean) {
    const n = this.n, scale = this.root.scale.x
    const dir = aim.set(Math.sin(angle) * Math.cos(elevation), Math.sin(elevation), Math.cos(angle) * Math.cos(elevation))
    this.root.getWorldQuaternion(worldRotation)
    place.set(-0.334 + 0.198 * Math.sin(angle), (dead ? 0.53 : 0.98) + 0.31 * Math.sin(elevation), reach)
    if (twoHanded) {
      place.x *= 0.67
      place.y += 0.19
      place.z += 0.14
      if(!attacking && elevation>.1)place.x-=.14*smooth(elevation)
    } else if (attacking) place.y += 0.11
    this.root.localToWorld(place)
    dir.applyQuaternion(worldRotation)
    if(twoHanded){
      // Constrain both palms before solving the elbows. The two reach spheres
      // are expressed at the same pivot, including the supporting hand offset.
      n.ArmL.getWorldPosition(normal).addScaledVector(dir,-.245*scale)
      n.ArmR.getWorldPosition(position)
      const reach=(n.ForeL.position.length()+n.HandL.position.length())*scale*.98
      for(let i=0;i<5;i++){
        place.sub(normal).clampLength(0,reach).add(normal)
        place.sub(position).clampLength(0,reach).add(position)
      }
    }
    pole.set(-0.83, -0.25, -0.31).applyQuaternion(worldRotation)
    limb(n.ArmR, n.ForeR, n.HandR, place, pole, scale)
    n.ForeR.getWorldQuaternion(parentRotation).invert()
    n.HandR.quaternion.setFromUnitVectors(front, d.copy(dir).applyQuaternion(parentRotation))
    n.HandR.rotateZ(0.18 * Math.sin(angle))
    if (twoHanded) {
      n.HandR.getWorldPosition(place).addScaledVector(dir, 0.245 * scale)
      pole.set(0.84, -0.31, -0.43).applyQuaternion(worldRotation)
      limb(n.ArmL, n.ForeL, n.HandL, place, pole, scale)
      n.ForeL.getWorldQuaternion(parentRotation).invert()
      n.HandL.quaternion.setFromUnitVectors(front, d.copy(dir).applyQuaternion(parentRotation))
    }
  }
}
