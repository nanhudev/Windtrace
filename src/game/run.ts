import { Vector3, Object3D } from 'three'
import { Physics } from '../core/physics'
import { TUNE, WIND_SLASH_STAGE, clamp, deltaAngle, damp } from '../core/config'
import { Input } from '../core/input'
import { Rig } from '../actors/rig'
import { sheathFocus } from '../actors/scabbard'
import { Enemy, type EnemyKind } from '../actors/enemy'
import { height, track } from '../world/terrain'
import { Sword, swordContact, windSlashContact, windSlashHit, windSlashRadius } from './combat'
import { camps, closestCamp, Growth, totalFoes } from './field'
import { Fragments } from './fragments'
import { findCut, sweepPlane, type ContactPlane, type Sweep } from './cut-geometry'
import { Effects } from '../render/effects'
import { Sound } from './audio'
import { GameFlow, type PlayMode } from '../flow/flow'
import type { JourneySave } from '../flow/persistence'
export type { Mode } from '../flow/flow'
type GuardFeedback = 'early' | 'blocked' | 'late' | 'perfect'
type Strike = {
  point: Vector3
  sweep: Sweep
  cut?: ContactPlane
}
const contact = new Vector3(),
  mid = new Vector3(),
  vec = new Vector3(),
  impactDir = new Vector3(),
  aimOrigin = new Vector3(),
  aimRay = new Vector3(),
  windSight = new Vector3(),
  windDirection = new Vector3()
const deathDuration = 1.08
export class Run {
  readonly flow = new GameFlow()
  get mode() {
    return this.flow.state.mode
  }
  hero = new Rig('traveler')
  sword = new Sword()
  enemies: Enemy[] = []
  seed = 0
  growth = new Growth()
  defeated = new Set<number>()
  fragments: Fragments
  fieldCount = totalFoes
  lastKill = -99
  lastXP = 0
  xpNotice = 0
  ending = 0
  region = 0
  get remaining() {
    return this.fieldCount - this.defeated.size
  }
  get fighting() {
    return this.enemies.some(
      (e) => e.alert && e.pos.distanceToSquared(this.physics.pos) < 18 ** 2,
    )
  }
  get sheathCinema() {
    const focus = sheathFocus(this.hero.carry)
    return focus > 0 && !this.fighting ? focus : 0
  }
  get worldRate() {
    return this.slow > 0
      ? TUNE.combat.slow
      : 1 - this.sheathCinema * (1 - TUNE.carry.sheathSlow)
  }
  get area() {
    return this.practice ? '防反试炼' : camps[this.region].name
  }
  get cameraTarget() {
    if (this.target?.alert && this.target.pos.distanceToSquared(this.physics.pos) < 9 ** 2)
      return this.target.pos
    let nearest: Enemy | null = null, distance = 9 ** 2
    for (const e of this.enemies) {
      const range = e.pos.distanceToSquared(this.physics.pos)
      if (e.alert && range < distance) {
        nearest = e
        distance = range
      }
    }
    return nearest?.pos ?? null
  }
  hp: number = TUNE.health
  kills = 0
  parries = 0
  counters = 0
  hits = 0
  taken = 0
  elapsed = 0
  worldTime = 0
  stop = 0
  slow = 0
  film = 0
  hitDirection = new Vector3()
  pulse = 0
  hurt = 0
  hitProtection = 0
  private lastHitAt = -Infinity
  guardFX = 0
  guardFeedback: GuardFeedback | null = null
  guardFeedbackTime = 0
  dodgeTime = 0
  dodgeNotice = 0
  private dodgeCooldown = 0
  private dodgeBuffer = 0
  private backstep = false
  private dodgeDirection = new Vector3()
  private windSlashOrigin = new Vector3()
  private windSlashFacing = 0
  private windSlashFront = 0
  private openingReleased = false
  windSlashNotice = 0
  windSlashDamage = 0
  windSlashExecuted = false
  stepCount = 0
  private uid = 0
  private lastFace = Math.PI
  private target: Enemy | null = null
  private riposteTarget: Enemy | null = null
  debug = false
  events: { t: number; name: string; id?: number }[] = []
  onEvent = (_name: string) => {}
  practice = false
  deathTime = 0
  get learnedWindSlash() {
    return this.parries > 0
  }
  get openingPhase(): 'parry' | 'followup' | 'travel' | null {
    if (this.practice)
      return this.parries === 0 ? 'parry' : this.counters === 0 ? 'followup' : null
    if (this.region !== 0) return null
    if (this.parries > 0 && this.counters === 0) return 'followup'
    if (!this.openingReleased && this.elapsed < 24) return 'parry'
    return this.elapsed < 40 ? 'travel' : null
  }
  get canWindSlash() {
    return (
      this.mode === 'play' &&
      this.deathTime === 0 &&
      this.ending === 0 &&
      this.slow > TUNE.combat.filmSlowThreshold &&
      this.sword.canCounter
    )
  }
  constructor(
    public scene: Object3D,
    public physics: Physics,
    public input: Input,
    public effects: Effects,
    public sound: Sound,
  ) {
    this.fragments = new Fragments(scene, physics)
    this.hero.traveler?.setFootGround(physics)
    this.flow.subscribe((state, previous) => {
      if (state.mode !== previous.mode) {
        this.input.setActive(state.mode === 'play')
        this.dodgeBuffer = 0
      }
    })
    this.effects.player = physics.pos
    this.effects.onAbsorb = () => this.sound.absorb()
    if (this.hero.scabbard)
      this.hero.scabbard.onBeat = (beat) => {
        if (this.mode !== 'play') return
        this.sound.metal(beat)
        if (beat === 'flick') this.effects.burst(this.hero.tip, 5, 0.44, false)
        if (beat === 'draw' || beat === 'seat')
          this.effects.glint(this.hero.scabbard!.mouth, beat === 'seat')
        this.emit(beat)
      }
    scene.add(this.hero.root)
    this.hero.update(0, physics.pos, physics.facing, 0, true, 0)
  }
  emit(name: string, id?: number) {
    this.events.push({ t: +this.elapsed.toFixed(4), name, id })
    if (this.events.length > 240) this.events.shift()
    this.onEvent(name)
  }
  private setMode(mode: PlayMode) {
    this.flow.go(mode)
  }
  start(
    seed = (Math.random() * 4294967295) >>> 0,
    practice = false,
    options: { checkpoint?: JourneySave; opening?: boolean } = {},
  ) {
    if (this.mode === 'opening') return
    const saved = practice ? undefined : options.checkpoint
    this.practice = practice
    this.seed = saved?.seed ?? seed
    for (const e of this.enemies) {
      e.rig.dispose()
      this.effects.remove(e.id)
    }
    this.enemies = []
    this.effects.particles = []
    this.effects.trails.clear()
    this.effects.hitboxes([])
    this.fragments.clear()
    this.defeated.clear()
    this.growth.reset()
    this.hero.carry.reset()
    this.hero.resetAction()
    this.uid = 0
    this.ending = this.xpNotice = this.lastXP = 0
    this.lastKill = -99
    this.fieldCount = practice ? 1 : totalFoes
    this.region = 0
    this.effects.resetField()
    this.sword.reset()
    this.lastFace = Math.PI
    this.physics.crowd = this.enemies
    this.events = []
    this.target = this.riposteTarget = null
    this.lastHitAt = -Infinity
    this.hitProtection = this.dodgeBuffer = this.dodgeNotice = 0
    this.backstep = false
    this.hitDirection.set(0, 0, 0)
    this.guardFeedback = null
    this.windSlashDamage = 0
    this.windSlashExecuted = false
    this.guardFeedbackTime = this.dodgeTime = this.dodgeCooldown = this.windSlashFront = 0
    this.openingReleased = false
    this.elapsed =
      this.worldTime =
      this.kills =
      this.parries =
      this.counters =
      this.hits =
      this.taken =
      this.stop =
      this.slow =
      this.film =
      this.pulse =
      this.hurt =
      this.guardFX =
      this.windSlashNotice =
      this.stepCount =
        0
    this.hp = TUNE.health
    this.deathTime = 0
    this.physics.reset(0, 5)
    if (saved) {
      const [x, z] = saved.position
      for (let i = 0; i <= 24; i++) {
        const radius = 0.24 * Math.sqrt(i)
        const px = clamp(x + Math.cos(i * 2.39996) * radius, -88.7, 88.7)
        const pz = clamp(z + Math.sin(i * 2.39996) * radius, -88.7, 88.7)
        if (!this.physics.freeSpawn(px, pz)) continue
        this.physics.reset(px, pz)
        break
      }
    }
    this.input.yaw = saved?.yaw ?? 0
    this.input.pitch = saved?.pitch ?? TUNE.camera.pitch
    this.input.firstPerson = saved?.firstPerson ?? false
    if (saved) {
      this.physics.facing = saved.facing
      this.lastFace = this.physics.facing
      this.hp = saved.hp
      this.elapsed = saved.elapsed
      this.worldTime = saved.elapsed
      this.parries = saved.parries
      this.counters = saved.counters
      this.openingReleased = saved.tutorialReleased
      this.growth.level = saved.level
      this.growth.xp = saved.xp
      this.growth.earned = saved.earned
      this.region = closestCamp(this.physics.pos.x, this.physics.pos.z)
    }
    this.sound.init()
    if (practice) this.spawn('roamer', -0.45, 0.52)
    else
      camps.forEach((c, camp) =>
        c.posts.forEach(([kind, x, z, patrol]) => {
          const health = saved?.foes[this.uid]
          if (health === 0) {
            this.defeated.add(++this.uid)
            return
          }
          let px = x,
            pz = z
          for (let i = 1; i <= 32 && !this.physics.freeSpawn(px, pz); i++) {
            const r = 0.35 * Math.sqrt(i)
            px = x + Math.cos(i * 2.39996) * r
            pz = z + Math.sin(i * 2.39996) * r
          }
          const enemy = this.spawn(kind, px, pz, camp, patrol)
          if (health !== undefined) enemy.hp = Math.min(enemy.hp, health)
        }),
      )
    this.kills = this.defeated.size
    this.hero.update(0, this.physics.pos, this.physics.facing, 0, true, 0)
    if (!options.opening || !this.flow.opening('play')) this.setMode('play')
  }
  checkpoint(): JourneySave | null {
    if (this.practice || this.hp <= 0 || this.remaining <= 0) return null
    const foes = Array<number>(totalFoes).fill(0)
    for (const foe of this.enemies)
      if (foe.id <= totalFoes && !this.defeated.has(foe.id)) foes[foe.id - 1] = foe.hp
    return {
      seed: this.seed,
      position: [this.physics.pos.x, this.physics.pos.z],
      yaw: deltaAngle(0, this.input.yaw),
      facing: deltaAngle(0, this.physics.facing),
      pitch: this.input.pitch,
      firstPerson: this.input.firstPerson,
      hp: this.hp,
      elapsed: this.elapsed,
      level: this.growth.level,
      xp: this.growth.xp,
      earned: this.growth.earned,
      parries: this.parries,
      counters: this.counters,
      tutorialReleased: this.openingReleased,
      foes,
    }
  }
  spawn(kind: EnemyKind, x: number, z: number, camp = -1, patrol = 0) {
    const id = ++this.uid
    const e = new Enemy(id, kind, x, z, (id * 2.399963) % 6.28318)
    e.face = Math.atan2(this.physics.pos.x - x, this.physics.pos.z - z)
    this.enemies.push(e)
    this.scene.add(e.rig.root)
    if (camp >= 0) e.station(camp, patrol, this.physics.pos)
    else e.rig.carry.draw('alert')
    return e
  }
  private wakeCamp(camp: number) {
    if (camp >= 0)
      for (const e of this.enemies)
        if (e.camp === camp && e.state !== 'returning' &&
            (camp !== 0 || this.openingReleased || e.id === 1)) e.wake()
  }
  private watchPosts() {
    const p = this.physics.pos
    for (const e of this.enemies) {
      if (e.camp < 0 || e.state === 'dead') continue
      const c = camps[e.camp]
      if (Math.hypot(c.center[0] - p.x, c.center[1] - p.z) > 26) {
        if (e.alert) e.retreat()
        continue
      }
      if (
        (e.state === 'idle' || e.state === 'patrol') &&
        e.pos.distanceToSquared(p) < c.sight * c.sight
      )
        this.wakeCamp(e.camp)
    }
    this.region = closestCamp(p.x, p.z)
  }
  title() {
    if (this.mode === 'opening') return
    for (const e of this.enemies) {
      e.rig.dispose()
      this.effects.remove(e.id)
    }
    this.enemies.length = 0
    this.fragments.clear()
    this.hero.carry.reset()
    this.hero.resetAction()
    this.effects.resetField()
    this.effects.trails.clear()
    this.effects.particles.length = 0
    this.effects.update(0)
    this.effects.hitboxes([])
    this.setMode('title')
  }
  pause() {
    if (this.mode === 'play') this.setMode('pause')
  }
  resume() {
    const state = this.flow.state
    if (state.mode === 'pause' && state.panel === 'home') this.setMode('play')
  }
  private angleTo(e: Enemy) {
    const { x, z } = this.physics.pos
    return Math.atan2(e.pos.x - x, e.pos.z - z)
  }
  private clearPath(e: Enemy) {
    aimOrigin.copy(this.physics.pos)
    aimOrigin.y += 0.85
    aimRay.copy(e.pos)
    aimRay.y += Math.min(0.85, e.spec.h * 0.59)
    aimRay.sub(aimOrigin)
    const length = aimRay.length()
    return length < 0.02 || !this.physics.blocked(aimOrigin, aimRay.divideScalar(length), length)
  }
  private attackTarget(facing: number) {
    let target: Enemy | null = null
    let range = TUNE.combat.assistRange ** 2
    for (const e of this.enemies) {
      const distance = e.pos.distanceToSquared(this.physics.pos)
      if (
        e.state === 'dead' || distance > range ||
        Math.abs(deltaAngle(facing, this.angleTo(e))) > TUNE.combat.assistHalfAngle ||
        !this.clearPath(e)
      ) continue
      target = e
      range = distance
    }
    return target
  }
  private guardDelay() {
    let impact = Infinity
    for (const e of this.enemies) {
      const remaining = e.secondsToImpact
      if (
        !e.warned || e.landed || !Number.isFinite(remaining) ||
        remaining > TUNE.combat.whiteLead + TUNE.step * 2 ||
        e.pos.distanceToSquared(this.physics.pos) > Math.max(3.25, e.spec.reach + 0.8) ** 2
      ) continue
      const slowPart = Math.min(remaining, this.slow * TUNE.combat.slow)
      impact = Math.min(impact, remaining + slowPart * (1 / TUNE.combat.slow - 1) + this.stop)
    }
    // A fresh white cue also accepts a tap just before the timed guard opens.
    return Number.isFinite(impact)
      ? Math.max(0, impact - TUNE.combat.guardWindow + TUNE.combat.cueReserve)
      : 0
  }
  private beginWindStep(x: number, z: number) {
    const p = this.physics
    this.backstep = Math.abs(x) + Math.abs(z) < 0.01
    this.dodgeDirection.set(
      this.backstep ? Math.sin(this.input.yaw) : x,
      0,
      this.backstep ? Math.cos(this.input.yaw) : z,
    ).normalize()
    this.dodgeTime = TUNE.dodge.duration
    this.dodgeCooldown = TUNE.dodge.cooldown
    this.dodgeBuffer = this.dodgeNotice = 0
    const launch = TUNE.dodge.speed * (this.backstep ? 0.64 : 0.88)
    p.vel.x = this.dodgeDirection.x * launch
    p.vel.z = this.dodgeDirection.z * launch
    this.sword.windStep()
    if (this.hero.carry.state === 'sheathing') this.hero.carry.draw('manual')
    this.sound.windStep()
    this.effects.windStep(p.pos, this.dodgeDirection)
    this.emit('wind-step')
  }
  private damage(e: Enemy, n: number, force: number, strike: Strike, execute: boolean) {
    if (e.state === 'dead') return
    vec.subVectors(e.pos, this.physics.pos)
    vec.y = 0
    vec.normalize()
    this.wakeCamp(e.camp)
    const died = e.take(Math.round(n), vec.x, vec.z, force)
    const severed = died && this.releaseCorpse(e, strike, force, vec)
    mid.copy(e.pos)
    mid.y += e.spec.h * 0.58
    this.effects.slashContact(
      strike.point,
      strike.sweep.b0,
      strike.sweep.b1,
      this.sword.stage,
      died,
      execute,
    )
    this.hits++
    this.emit('hit', e.id)
    if (died) {
      this.kills++
      this.defeated.add(e.id)
      this.lastKill = this.elapsed
      this.hero.carry.kill()
      if (e.camp === 0 && e.id === 1) this.openingReleased = true
      if (severed) this.emit('sever', e.id)
      if (!this.practice) {
        const xp = this.growth.award(e.kind, this.sword.stage === 3 || execute)
        this.lastXP = xp.value
        this.xpNotice = 1.6
        this.effects.absorb(mid, 3 + (e.id % 3))
        if (xp.levels) {
          this.hp = Math.min(TUNE.health, this.hp + 12 * xp.levels)
          this.effects.levelUp()
          this.sound.absorb(true)
          this.emit('level')
        }
      }
      if (this.practice || e.kind === 'duelist') this.ending = 2.05
      this.emit('kill', e.id)
    }
  }
  private releaseCorpse(e: Enemy, strike: Strike, force: number, forward: Vector3) {
    const root = e.rig.root
    root.position.copy(e.pos)
    const velocity = e.pos
      .clone()
      .sub(e.previous)
      .multiplyScalar(e.lastPoseStep > 0 ? 1 / e.lastPoseStep : 0)
    const heavy = e.kind === 'guardian'
    const exact = strike.cut ?? findCut(root, strike.sweep, strike.point)
    let severed = !!exact && this.fragments.sever(root, exact, velocity, heavy, force)
    if (!severed) {
      const center = e.rig.nodes.Chest.localToWorld(
        new Vector3(0, e.kind === 'beast' ? 0 : 0.21, 0),
      )
      const projected = exact
        ? { ...exact, point: center }
        : sweepPlane(strike.sweep, center, forward)
      severed = this.fragments.sever(root, projected, velocity, heavy, force)
      if (!severed) this.fragments.collapse(root, projected, velocity, heavy, force)
    }
    root.visible = false
    this.effects.remove(e.id)
    return severed
  }
  private bladeHit(e: Enemy, sweep: Sweep, cut: ContactPlane | undefined) {
    const s = this.sword
    const spec = s.spec
    const windSlash = s.stage === WIND_SLASH_STAGE
    const point = cut?.point ?? contact
    if (this.practice && !this.learnedWindSlash) {
      this.effects.whiteSparks(point, 10)
      this.sound.guard()
      this.stop = Math.max(this.stop, 0.028)
      return
    }
    const hit =
      'damage' in spec
        ? { damage: spec.damage, execute: false }
        : windSlashHit(e.hp, e.spec.hp, e.spec.rank)
    this.hero.motion.contact(s.stage)
    impactDir.subVectors(sweep.b1, sweep.b0).normalize()
    this.hitDirection.copy(impactDir)
    const heavy = windSlash || s.stage === 2 || s.stage === 3
    const firstContact = !windSlash || this.windSlashDamage === 0
    const firstExecution = hit.execute && !this.windSlashExecuted
    const hpBefore = e.hp
    e.rig.recoil(impactDir, heavy ? 11 : 8)
    this.damage(
      e,
      e.armored && !windSlash ? hit.damage * 0.62 : hit.damage,
      heavy ? 8 : 3,
      { sweep, cut, point },
      hit.execute,
    )
    if (windSlash) {
      this.windSlashDamage += hpBefore - e.hp
      this.windSlashNotice = 0.82
      this.windSlashExecuted ||= hit.execute
    }
    if (hit.execute) {
      if (firstExecution) this.sound.windSlashExecute()
      this.emit('execute', e.id)
    } else if (firstContact) {
      this.sound.hit(heavy)
    }
    if (firstContact || firstExecution) {
      this.stop = Math.max(
        this.stop,
        hit.execute ? TUNE.combat.windSlash.executeStop : TUNE.combat.hitstop[s.stage],
      )
      this.pulse = Math.max(this.pulse, hit.execute ? 0.67 : windSlash ? 0.48 : 0.28)
    }
    if (s.stage === 3) {
      this.slow = Math.min(this.slow, TUNE.combat.riposteHitRelease)
      this.emit('riposte-hit', e.id)
    }
    if ((s.stage === 3 || windSlash) && e.camp === 0 && e.id === 1)
      this.openingReleased = true
  }
  private fireWindSlash() {
    const s = this.sword, spec = TUNE.combat.windSlash
    const previous = this.windSlashFront, front = windSlashRadius(s.phase)
    if (front <= previous) return
    this.windSlashFront = front
    const origin = this.windSlashOrigin
    if (previous === 0) {
      origin.copy(this.physics.pos)
      this.windSlashFacing = this.physics.facing
      this.effects.startWindSlash(origin, this.windSlashFacing)
      this.effects.glint(this.hero.tip, false)
      this.sound.windSlash()
      this.pulse = Math.max(this.pulse, 0.43)
    }
    this.effects.windSlash.advance(front)

    const facing = this.windSlashFacing
    windSight.copy(origin).y += spec.height
    for (const e of this.enemies) {
      if (e.state === 'dead' || s.seen.has(e.id)) continue
      if (!windSlashContact(origin, facing, previous, front, e.pos, e.spec.r, e.spec.h, contact))
        continue
      windDirection.subVectors(contact, windSight)
      const distance = windDirection.length()
      if (distance > 0.06 && this.physics.blocked(windSight, windDirection.multiplyScalar(1 / distance), distance))
        continue
      const sideX = Math.cos(facing), sideZ = -Math.sin(facing)
      const side = new Vector3(sideX, -spec.slope, sideZ)
        .multiplyScalar(e.spec.r + 0.42)
      windDirection.set(contact.x - origin.x, 0, contact.z - origin.z)
      if (windDirection.lengthSq() < 0.001)
        windDirection.set(Math.sin(facing), 0, Math.cos(facing))
      windDirection.normalize()
      windDirection.y = -spec.slope * (windDirection.x * sideX + windDirection.z * sideZ)
      windDirection.multiplyScalar(e.spec.r + 0.19)
      const a = contact.clone().sub(side), b = contact.clone().add(side)
      const sweep = {
        a0: a.clone().sub(windDirection), b0: b.clone().sub(windDirection),
        a1: a.add(windDirection), b1: b.add(windDirection),
      }
      s.seen.add(e.id)
      this.bladeHit(e, sweep, undefined)
    }
  }
  private cueGuard(feedback: GuardFeedback) {
    this.guardFeedback = feedback
    this.guardFeedbackTime = feedback === 'perfect' ? 0.72 : 1.08
  }
  private enemyContact(e: Enemy) {
    e.landed = true
    const dodgeAge = TUNE.dodge.duration - this.dodgeTime
    if (this.ending > 0) return
    if (this.dodgeTime > 0 && dodgeAge < TUNE.dodge.invulnerable) {
      if (this.dodgeNotice === 0) {
        this.dodgeNotice = 0.62
        this.pulse = Math.max(this.pulse, 0.18)
        this.effects.whiteSparks(contact, 7)
        this.sound.nearDodge()
        this.emit('near-dodge', e.id)
      }
      return
    }
    if (this.sword.guardLeft > 0) {
      this.sword.parry()
      impactDir.subVectors(e.rig.tip, e.rig.prevTip).normalize()
      this.hitDirection.copy(impactDir)
      this.hero.recoil(impactDir, 5.5)
      this.hero.motion.contact(3)
      e.break()
      this.target = e
      this.parries++
      this.stop = TUNE.combat.parryStop
      this.slow = TUNE.combat.slowDuration
      this.film = Math.max(this.film, .92)
      this.pulse = 1
      this.guardFX = TUNE.combat.counterGrace
      mid.copy(contact)
      this.effects.clash(mid, this.input.yaw)
      this.effects.burst(mid, 64, 1.58, true)
      this.sound.parry()
      this.cueGuard('perfect')
      this.emit('parry', e.id)
      return
    }
    if (this.hurt > 0 || this.hitProtection > 0) return
    const front = Math.abs(deltaAngle(this.physics.facing, this.angleTo(e))) <= TUNE.combat.blockHalfAngle
    const blocked = this.input.guardHeld && this.sword.guarding && front
    const damage = Math.round(e.spec.damage * (blocked ? TUNE.combat.blockDamage : 1))
    this.hp = Math.max(0, this.hp - damage)
    this.taken++
    this.hero.carry.hurt()
    impactDir.subVectors(e.rig.tip, e.rig.prevTip).normalize()
    this.hitDirection.copy(impactDir)
    this.hero.recoil(impactDir, blocked ? 3 : 8)
    if (blocked) {
      this.hurt = TUNE.combat.damageSpacing
      this.pulse = 0.29
      this.stop = 0.042
      this.physics.repel(e.pos, 1.95)
      this.effects.whiteSparks(contact, 20)
      this.sound.guard()
      this.cueGuard(this.sword.guardAge > TUNE.combat.guardWindow ? 'early' : 'blocked')
      this.emit('block', e.id)
    } else {
      this.sword.hit()
      this.dodgeTime = 0
      this.hurt = TUNE.combat.damageSpacing
      if (this.elapsed - this.lastHitAt <= TUNE.combat.damagePairTime) {
        this.hitProtection = TUNE.combat.damageProtection
        this.lastHitAt = -Infinity
        this.physics.repel(e.pos, 4.7)
        this.emit('hurt-protection', e.id)
      } else {
        this.lastHitAt = this.elapsed
      }
      this.sound.hurt()
      this.pulse = 0.5
      this.stop = 0.045
      this.cueGuard('late')
      this.emit('hurt', e.id)
    }
    if (this.hp === 0) {
      this.emit('death')
      this.deathTime = deathDuration
      this.slow = 0.1
      this.pulse = 0.68
    }
  }
  tick(h: number) {
    if (this.mode !== 'play') return
    this.elapsed += h
    if (this.deathTime > 0) {
      this.deathTime = Math.max(0, this.deathTime - h)
      this.hero.update(
        h,
        this.physics.pos,
        this.physics.facing,
        0,
        true,
        0,
        'dead',
        1 - this.deathTime / deathDuration,
      )
      this.effects.update(h)
      this.pulse = Math.max(0, this.pulse - h * 4)
      this.film = damp(this.film, 0.38, 5, h)
      this.input.strike = this.input.guard = this.input.jump = this.input.windSlash = this.input.dodge = 0
      if (this.deathTime === 0) this.setMode('lost')
      return
    }
    this.watchPosts()
    this.xpNotice = Math.max(0, this.xpNotice - h)
    this.guardFX = Math.max(0, this.guardFX - h)
    this.guardFeedbackTime = Math.max(0, this.guardFeedbackTime - h)
    this.dodgeCooldown = Math.max(0, this.dodgeCooldown - h)
    this.dodgeBuffer = Math.max(0, this.dodgeBuffer - h)
    this.dodgeNotice = Math.max(0, this.dodgeNotice - h)
    this.hitProtection = Math.max(0, this.hitProtection - h)
    this.windSlashNotice = Math.max(0, this.windSlashNotice - h)
    this.hurt = Math.max(0, this.hurt - h)
    this.pulse = Math.max(0, this.pulse - h * 5)
    const pressedWindSlash = this.input.windSlash > 0 && this.canWindSlash
    const frozen = this.stop > 0
    this.stop = Math.max(0, this.stop - h)
    if (!frozen) this.slow = Math.max(0, this.slow - h)
    const desaturating = this.slow > TUNE.combat.filmSlowThreshold
    this.film = damp(
      this.film,
      desaturating ? 1 : 0,
      desaturating ? TUNE.combat.filmFadeIn : TUNE.combat.filmFadeOut,
      h,
    )
    const world = frozen ? 0 : h * this.worldRate,
      actor = frozen ? 0 : h * (this.slow > 0 ? TUNE.combat.parryActorRate : 1)
    this.worldTime += world
    const i = this.input,
      s = this.sword,
      p = this.physics,
      oldStage = s.stage
    const [mx, mz] = i.direction()
    const carrying = this.hero.carry
    if (i.dodge > 0) this.dodgeBuffer = TUNE.combat.inputBuffer
    if (this.dodgeBuffer > 0 && this.dodgeCooldown === 0 && this.dodgeTime === 0 && s.canStep)
      this.beginWindStep(mx, mz)
    const dodging = this.dodgeTime > 0
    const pressedCut = i.strike > 0, pressedGuard = i.guard > 0
    s.tick(h, actor, pressedCut, pressedGuard, {
      windSlash: !dodging && pressedWindSlash,
      sheathed: carrying.readyForIai,
      holdGuard: !dodging && i.guardHeld,
      stepping: dodging,
      guardDelay: s.pendingGuard || pressedGuard ? this.guardDelay() : 0,
    })
    const windSlash = s.stage === WIND_SLASH_STAGE
    const followup = s.stage === 3 || windSlash
    carrying.intent(
      h,
      this.fighting,
      !dodging && (pressedCut || s.started),
      !dodging && (pressedGuard || s.guarding),
      !!i.sheath,
      s.stage >= 0 || s.guarding || s.stun > 0 || dodging,
    )
    i.sheath = 0
    i.strike = i.guard = i.windSlash = i.dodge = 0
    if (s.started) {
      const target = s.stage === 3 ? this.target : null
      this.riposteTarget = target && target.state !== 'dead' &&
        target.pos.distanceToSquared(p.pos) <= TUNE.combat.counterRange ** 2 &&
        this.clearPath(target) ? target : null
      if (windSlash) {
        this.windSlashFront = 0
        this.windSlashDamage = this.windSlashNotice = 0
        this.windSlashExecuted = false
        this.sound.metal('flick')
        this.emit('wind-slash')
      } else {
        this.sound.swing(s.iai ? 0 : s.stage)
        this.emit(s.iai ? 'iai' : s.stage === 3 ? 'counter' : 'swing-' + s.stage)
      }
      if (followup) this.counters++
    }
    if (!frozen) {
      const moving = Math.abs(mx) + Math.abs(mz) > 0.01
      const cameraFacing = i.yaw + Math.PI
      let turn = s.stage >= 0 ? 8 : TUNE.move.turn
      let moveX = dodging ? this.dodgeDirection.x : mx
      let moveZ = dodging ? this.dodgeDirection.z : mz
      let drive = s.drive
      const riposte = s.stage === 3 ? this.riposteTarget : null
      if (riposte && riposte.state !== 'dead' && !s.seen.has(riposte.id) && this.clearPath(riposte)) {
        const gap = Math.hypot(riposte.pos.x - p.pos.x, riposte.pos.z - p.pos.z) - riposte.spec.r - 0.58
        p.facing = this.angleTo(riposte)
        moveX = moveZ = turn = 0
        drive = clamp(gap / actor, 0, TUNE.combat.counterSpeed)
      } else if (dodging) {
        if (this.backstep || i.firstPerson) turn = 0
      } else if (s.stage >= 0 && !followup) {
        const facing = i.firstPerson ? cameraFacing : moving ? Math.atan2(mx, mz) : p.facing
        const target = this.attackTarget(facing)
        if (target) {
          const diff = deltaAngle(p.facing, this.angleTo(target))
          p.facing += clamp(diff, -TUNE.combat.assistTurn * actor, TUNE.combat.assistTurn * actor)
          turn = 0
        }
      } else if (
        windSlash && !moving && this.windSlashFront === 0 &&
        this.target && this.target.state !== 'dead' && this.target.pos.distanceToSquared(p.pos) < 4.5 ** 2
      ) {
        const diff = deltaAngle(p.facing, this.angleTo(this.target))
        p.facing += clamp(diff, -24 * actor, 24 * actor)
      }
      if (i.firstPerson && turn > 0) {
        const diff = deltaAngle(p.facing, cameraFacing)
        p.facing += clamp(diff, -turn * actor, turn * actor)
        turn = 0
      }
      const dodgePhase = 1 - this.dodgeTime / TUNE.dodge.duration
      const runSpeed = dodging ? TUNE.dodge.speed * (0.88 - 0.46 * dodgePhase ** 2) * (this.backstep ? 0.73 : 1)
        : s.stun > 0 ? 2.1
        : s.stage >= 0 ? 2.5
        : s.guarding ? 3.65
        : carrying.state === 'drawn' ? TUNE.move.combatSpeed : TUNE.move.speed
      this.fragments.beforeStep()
      p.tick(
        actor, moveX, moveZ, !dodging && i.jump > 0, runSpeed, drive, turn, world,
      )
      this.fragments.step(world)
      i.jump = 0
      const speed = Math.hypot(p.pos.x - p.previous.x, p.pos.z - p.previous.z) / actor
      const guarding = s.guarding || this.guardFX > 0.58
      const pose = s.stun > 0 ? 'stagger' : dodging ? 'dodge' :
        s.stage >= 0 ? 'cut' : guarding ? 'guard' : speed > 0.28 ? 'walk' : 'idle'
      const phase = pose === 'dodge' ? dodgePhase :
        pose === 'guard' ? (s.guarding ? s.guardPhase : 1) : s.phase
      this.hero.update(
        actor,
        p.pos,
        p.facing,
        speed,
        p.grounded,
        p.vel.y,
        pose,
        phase,
        Math.max(0, s.move),
        (deltaAngle(this.lastFace, p.facing) / Math.max(0.002, actor)) * 0.08,
        p.land,
      )
      this.lastFace = p.facing
      const foot = this.hero.traveler?.footContacts[0]
      if (p.grounded && foot) {
        this.sound.step(track(foot.x, foot.z) < 1.5 ||
          foot.y - height(foot.x, foot.z) > 0.22)
        if (++this.stepCount % 3 === 0) this.sound.cloak()
      }
    }
    const base = this.hero.base,
      prevBase = this.hero.prevBase,
      tip = this.hero.tip,
      prevTip = this.hero.prevTip
    if (
      !frozen &&
      this.hero.exposed &&
      s.stage >= 0 &&
      s.phase >= s.spec.open &&
      s.phase <= s.spec.close + 0.1
    ) {
      this.effects.bladeTrace(base, tip, prevTip, s.seq, s.move)
    }
    if (windSlash && !frozen && this.hero.exposed && s.phase >= s.spec.open) this.fireWindSlash()
    if (s.active && !frozen && this.hero.exposed && !windSlash) {
      const sweep: Sweep = { a0: prevBase, b0: prevTip, a1: base, b1: tip }
      for (const e of this.enemies) {
        if (e.state === 'dead' || s.seen.has(e.id) || e.pos.distanceToSquared(p.pos) > 16) continue
        const locked = s.stage === 3 && e === this.riposteTarget
        if (locked && !this.clearPath(e)) continue
        const physical = swordContact(
          prevBase, prevTip, base, tip, e.pos, e.spec.r, e.spec.h, 0.09, contact,
        )
        if (!physical) {
          if (!locked || s.phase < 0.43) continue
          contact.copy(e.pos)
          contact.y += clamp(base.y - e.pos.y, 0.2, e.spec.h - 0.16)
          if (contact.distanceTo(base) > base.distanceTo(tip) + e.spec.r + 0.07) continue
          // Give the locked strike the same reach as the weapon and target capsule.
          aimRay.subVectors(base, contact).normalize()
          contact.addScaledVector(aimRay, e.spec.r * 0.6)
        }
        let cut: ContactPlane | undefined
        if (s.stage === 3) {
          e.rig.root.position.copy(e.pos)
          cut = findCut(e.rig.root, sweep, contact) ?? undefined
        }
        s.seen.add(e.id)
        this.bladeHit(e, sweep, cut)
      }
    }
    if ((oldStage === 3 || oldStage === WIND_SLASH_STAGE) && s.stage !== oldStage)
      this.slow = Math.min(this.slow, TUNE.combat.riposteEndRelease)
    let occupied = this.enemies.filter(
      (e) => e.state === 'windup' || e.state === 'swing',
    ).length
    const tokens =
      !this.practice &&
      this.enemies.some(
        (e) => e.alert && (e.kind === 'guardian' || e.kind === 'duelist'),
      )
        ? 2
        : 1
    for (const e of this.enemies) {
      const old = e.state
      e.tick(world, p.pos, this.enemies, occupied < tokens, this.physics)
      if (e.state === 'dead') continue
      e.hitFlash = Math.max(0, e.hitFlash - h)
      e.rig.flash(e.hitFlash > 0)
      if (old === 'chase' && e.state === 'windup') occupied++
      if (e.flash) {
        this.sound.cue(
          e.kind,
          clamp(
            ((e.pos.x - p.pos.x) * Math.cos(i.yaw)) / 5 -
              ((e.pos.z - p.pos.z) * Math.sin(i.yaw)) / 5,
            -1,
            1,
          ),
        )
        this.emit('cue', e.id)
      }
      if (e.pos.distanceToSquared(p.pos) < 32 ** 2)
        this.effects.shadow(e.id, e.pos, height(e.pos.x, e.pos.z), e.spec.r * 3)
      else this.effects.hideShadow(e.id)
      if (
        e.active &&
        !frozen &&
        this.stop <= 0 &&
        e.pos.distanceToSquared(p.pos) < 18 &&
        swordContact(
          e.rig.prevBase,
          e.rig.prevTip,
          e.rig.base,
          e.rig.tip,
          p.pos,
          0.37,
          1.85,
          e.kind === 'beast' ? 0.26 : 0.16,
          contact,
        )
      )
        this.enemyContact(e)
      this.effects.warn(e.id, e.rig.base, e.rig.tip, e.secondsToCue, e.warned)
      if (this.mode !== 'play') break
    }
    for (let j = this.enemies.length - 1; j >= 0; j--) {
      const e = this.enemies[j]
      if (e.removed) {
        e.rig.dispose()
        this.effects.remove(e.id)
        this.enemies.splice(j, 1)
      }
    }
    this.effects.shadow(0, p.pos, height(p.pos.x, p.pos.z), 1.31)
    this.effects.update(this.slow > 0 && !frozen ? h * 0.55 : world)
    if (!frozen) this.dodgeTime = Math.max(0, this.dodgeTime - h)
    if (this.ending > 0 && this.mode === 'play') {
      this.ending = Math.max(0, this.ending - h)
      if (this.ending === 0) {
        this.emit('victory')
        this.setMode('won')
      }
    }
  }
}
