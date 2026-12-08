import { Vector3, Object3D, Quaternion } from 'three'

import { Physics } from '../core/physics'
import { TUNE, WIND_SLASH_STAGE, clamp, deltaAngle, damp } from '../core/config'
import { Input } from '../core/input'
import { Rig } from '../actors/rig'
import { sheathFocus } from '../actors/scabbard'
import { Enemy, foes, type EnemyKind } from '../actors/enemy'
import { height, track } from '../world/terrain'
import { Sword, swordContact, windSlashContact, windSlashHit, windSlashRadius } from './combat'
import { camps, closestCamp, fixedPosts, Growth, totalFoes } from './field'
import { DuelDefense, duelRules, SwordTrial, trialDistance } from './duel'
import { TargetLock } from './target-lock'
import { Fragments } from './fragments'
import { findCut, sweepPlane, type ContactPlane, type Sweep } from './cut-geometry'
import { Effects } from '../render/effects'
import type { BladeTone } from '../render/technique-effects'
import { techniqueTune, type Technique } from './techniques'
import { GroundArc, sweepAt, type TechniqueStroke } from './technique-combat'
import { Sound } from './audio'
import { CombatDirector } from './combat-director'
import { GameFlow, type PlayMode } from '../flow/flow'
import type { JourneySave } from '../flow/persistence'
export type { Mode } from '../flow/flow'

type GuardFeedback = 'early' | 'blocked' | 'late' | 'perfect'
type Strike = {
  point: Vector3
  sweep: Sweep
  cut?: ContactPlane
  origin?: Vector3
  tone?: BladeTone
  stage?: number
  technical?: boolean
}
type Defeat = { cut: ContactPlane; carry: Vector3; force: number; impact: boolean }
type Crescent = {
  owner: Enemy
  mesh: NonNullable<ReturnType<Effects['crescent']>>
  pos: Vector3
  dir: Vector3
  tail: Vector3
  life: number
  reflected: boolean
  warned: boolean
  whiteAt: number
  arrow: boolean
}
const up = new Vector3(0, 1, 0)
const freshStroke = (): TechniqueStroke => ({
  resonant: false, chargingStride: false, cloudbreak: false,
  landed: false, sentWave: false, chained: false,
})
const skillDirection = new Vector3(), skillPoint = new Vector3()
const stretchedTip = new Vector3(), stretchedPrevTip = new Vector3()
const contact = new Vector3(),
  mid = new Vector3(),
  vec = new Vector3(),
  impactDir = new Vector3(),
  aimOrigin = new Vector3(),
  aimRay = new Vector3(),
  waveSpawn = new Vector3(),
  waveHeading = new Vector3(),
  windSight = new Vector3(),
  windDirection = new Vector3()
const deathDuration = 1.08
const crescentSpeed = 15.5
const crescentReach = 1.1
const arrowReach = 0.66
const crescentStart = 0.81
const jumpFoot = new Vector3()
const bossCamp = camps.length - 1

export class Run {
  readonly flow = new GameFlow()
  get mode() {
    return this.flow.state.mode
  }
  hero = new Rig('traveler')
  sword = new Sword()
  readonly defense = new DuelDefense()
  readonly lock = new TargetLock()
  readonly trial = new SwordTrial()
  enemies: Enemy[] = []
  trialEnemy: Enemy | null = null
  duelArena = false
  finisherFocus = 0
  dodgeSlow = 0
  timingText = ''
  timingLeft = 0
  private pressedAt = -Infinity
  private lastImpactAt = -Infinity
  private lastJumpAt = -Infinity
  private groveReward = false
  private finisherStrike: Enemy | null = null
  seed = 0
  growth = new Growth()
  defeated = new Set<number>()
  completed = false
  private safePosition = new Vector3()
  private safeClock = 0
  onCheckpointChange = () => {}
  fragments: Fragments
  private director = new CombatDirector()
  private defeats = new Map<number, Defeat>()
  private crescents: Crescent[] = []
  fieldCount = totalFoes
  lastKill = -99
  lastXP = 0
  lastXPBonus = 0
  xpNotice = 0
  swordIntent = 0
  strideMeters = 0
  trialAttempts = 0
  trialStreak = 0
  trialBest = 0
  trialGlow = 0
  private autoInsight = true
  private insightReadyAt = 0
  private stroke = freshStroke()
  private waves: { arc: GroundArc; facing: number }[] = []
  private echoes: { origin: Vector3; time: number }[] = []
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
    return focus > 0 && !this.fighting && this.defense.breathing === 0 ? focus : 0
  }
  get worldRate() {
    return this.slow > 0
      ? TUNE.combat.slow
      : this.dodgeSlow > 0 ? duelRules.perfectDodgeRate : 1 - this.sheathCinema * (1 - TUNE.carry.sheathSlow)
  }
  get area() {
    return this.practice ? '防反试炼' : camps[this.region].name
  }
  get cameraTarget() {
    if (this.lock.target) return this.lock.target.pos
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
  private dodgeOrigin = new Vector3()
  private dodgeFacing = 0
  private dodgedPrecisely = false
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
  get strideReady() { return this.strideMeters >= techniqueTune.strideDistance }

  private get windStepCooldown() {
    return TUNE.dodge.cooldown * (this.growth.learned.has('swallow') ? techniqueTune.dodgeCooldown : 1)
  }

  get windStepCharge() {
    return clamp(1 - this.dodgeCooldown / this.windStepCooldown, 0, 1)
  }
  get canChooseTechnique() {
    return this.mode === 'play' && !this.practice && this.growth.pending > 0 &&
      this.deathTime === 0 && this.ending === 0 && !this.canWindSlash &&
      this.sword.stage < 0 && this.sword.stun === 0 && !this.sword.guarding &&
      this.dodgeTime === 0 && this.stop === 0 && this.defense.breathing === 0
  }
  private get insightSafe() {
    const near = techniqueTune.insightClearance ** 2
    const pos = this.physics.pos
    return this.defeats.size === 0 &&
      !this.enemies.some((e) => e.alert && e.pos.distanceToSquared(pos) < near) &&
      !this.crescents.some((wave) => !wave.reflected && wave.pos.distanceToSquared(pos) < near)
  }
  get insightChoices() { return this.growth.choices(this.seed) }
  get trialAccuracy() {
    return this.trialAttempts > 0 ? Math.round(this.parries / this.trialAttempts * 100) : null
  }
  get learnedWindSlash() {
    return this.growth.owned.has('wind-slash')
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
      (this.ending === 0 || (this.practice && this.trial.finished)) &&
      this.defense.breathing === 0 &&
      ((this.slow > TUNE.combat.filmSlowThreshold && this.sword.canCounter) || !!this.finishTarget)
    )
  }
  get attackTokens() { return this.director }
  get finishTarget() {
    if (this.sword.stage >= 0 || this.sword.stun > 0 || this.dodgeTime > 0 || this.defense.breathing > 0)
      return null
    const p = this.physics.pos
    let nearest: Enemy | null = null, best = Infinity
    for (const e of this.enemies) {
      if (!e.canFinish || !e.hp) continue
      const d = e.pos.distanceToSquared(p)
      if (d > TUNE.combat.counterRange ** 2) continue
      const priority = e === this.lock.target ? -2 : e === this.target ? -1 : d
      if (priority >= best || !this.clearPath(e)) continue
      nearest = e
      best = priority
    }
    return nearest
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
        this.input.setActive(state.mode === 'play', previous.mode !== 'opening')
        this.dodgeBuffer = 0
      }
    })
    this.effects.player = physics.pos
    this.effects.onAbsorb = (gilded) => this.sound.absorb(false, gilded)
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
  private learnWindSlash() {
    if (this.learnedWindSlash) return
    this.growth.owned.add('wind-slash')
    this.emit('learn')
    this.onCheckpointChange()
  }

  private resetField() {
    this.clearEncounter()
    this.waves = []
    this.echoes = []
    for (const e of this.enemies) {
      e.rig.dispose()
      this.effects.remove(e.id)
    }
    this.enemies.length = 0
    this.fragments.clear()
    this.effects.trails.clear()
    this.effects.resetField()
    this.effects.showHitboxes()
    this.hero.carry.reset()
    this.hero.resetAction()
    this.sword.reset()
    this.input.clear()
    this.target = this.riposteTarget = this.finisherStrike = this.trialEnemy = null
    this.lock.clear()
    this.input.targetLocked = false
    this.trial.reset()
    this.debug = false
    this.sound.resetCinema()
  }

  private setMode(mode: PlayMode) {
    this.flow.go(mode)
  }
  private applyTechniques() {
    this.sword.guardExtension = this.growth.learned.has('listen') ? techniqueTune.guardExtension : 0
    this.sword.attackRate = this.growth.learned.has('swallow') ? techniqueTune.attackRate : 1
  }
  openInsight() {
    return this.canChooseTechnique && this.flow.go('insight')
  }
  deferInsight() {
    if (this.mode !== 'insight') return
    this.autoInsight = false
    this.setMode('play')
  }
  chooseTechnique(id: Technique) {
    if (this.mode !== 'insight' || !this.growth.learn(this.seed, id)) return false
    this.applyTechniques()
    this.sound.absorb(false, true)
    this.emit('learn-' + id)
    if (!this.growth.pending) this.setMode('play')
    else this.onCheckpointChange()
    return true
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
    this.resetField()
    this.defeated.clear()
    this.completed = saved?.completed ?? false
    this.defense.reset(saved?.breath)
    this.dodgeSlow = this.timingLeft = this.finisherFocus = 0
    this.pressedAt = this.lastImpactAt = this.lastJumpAt = -Infinity
    this.timingText = ''
    this.duelArena = false
    this.groveReward = false
    this.growth.restore(saved?.totalXp ?? 0, saved?.techniques)
    this.swordIntent = this.strideMeters = this.trialAttempts = this.trialStreak = this.trialGlow = 0
    this.autoInsight = true
    this.insightReadyAt = saved ? saved.elapsed + 0.6 : 0
    this.stroke = freshStroke()

    this.uid = 0
    this.ending = this.xpNotice = this.lastXP = this.lastXPBonus = 0
    this.lastKill = -99
    this.fieldCount = practice ? 1 : totalFoes
    this.region = 0
    this.applyTechniques()

    this.lastFace = Math.PI
    this.physics.crowd = this.enemies
    this.events = []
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
      saved.owned.forEach((skill) => this.growth.owned.add(skill))
      this.region = closestCamp(this.physics.pos.x, this.physics.pos.z)
    }
    this.sound.init()
    if (practice) this.spawnTrial()
    else for (const {camp, post: [kind, x, z, patrol]} of fixedPosts) {
      const health = saved?.foes[this.uid]
      if (health === 0) {
        this.defeated.add(++this.uid)
        continue
      }
      let px = x, pz = z
      for (let i = 1; i <= 150 && !this.physics.enemySpawn(px, pz, foes[kind].r); i++) {
        const r = .42 * Math.sqrt(i)
        px = x + Math.cos(i * 2.39996) * r
        pz = z + Math.sin(i * 2.39996) * r
      }
      const enemy = this.spawn(kind, px, pz, camp, patrol)
      if (health !== undefined) enemy.hp = Math.min(enemy.hp, health)
    }
    this.kills = this.defeated.size
    this.groveReward = this.defeated.has(3) && this.defeated.has(4)
    this.safePosition.copy(this.physics.pos)
    this.safeClock = 0
    this.hero.update(0, this.physics.pos, this.physics.facing, 0, true, 0)
    if (!options.opening || !this.flow.opening('play')) this.setMode('play')
  }
  private rememberSafePosition() {
    const { pos, grounded } = this.physics
    if (!grounded || Math.abs(pos.x) > 88.7 || Math.abs(pos.z) > 88.7 ||
        Math.abs(pos.y - height(pos.x, pos.z)) > 0.16 ||
        !this.physics.freeSpawn(pos.x, pos.z) ||
        this.enemies.some((enemy) => enemy.hp > 0 && enemy.pos.distanceToSquared(pos) < (enemy.spec.r + 0.7) ** 2)) return
    this.safePosition.copy(pos)
  }

  checkpoint(): JourneySave | null {
    if (this.practice || this.hp <= 0) return null
    this.rememberSafePosition()
    const foes = Array<number>(totalFoes).fill(0)
    for (const foe of this.enemies)
      if (foe.id <= totalFoes && !this.defeated.has(foe.id)) foes[foe.id - 1] = foe.hp
    return {
      seed: this.seed,
      position: [this.safePosition.x, this.safePosition.z],
      yaw: deltaAngle(0, this.input.yaw),
      facing: deltaAngle(0, this.physics.facing),
      pitch: this.input.pitch,
      firstPerson: this.input.firstPerson,
      hp: this.hp,
      elapsed: this.elapsed,
      level: this.growth.level,
      xp: this.growth.xp,
      totalXp: this.growth.earned,
      pendingUpgrades: this.growth.pending,
      owned: [...this.growth.owned],
      parries: this.parries,
      counters: this.counters,
      tutorialReleased: this.openingReleased,
      defeated: [...this.defeated].filter((id) => id <= totalFoes).sort((a, b) => a - b),
      techniques: [...this.growth.learned],

      foes,
      completed: this.completed,
      breath: this.defense.snapshot(),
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
  private spawnTrial() {
    if (this.trialEnemy) {
      const old = this.trialEnemy
      old.rig.dispose()
      this.effects.remove(old.id)
      const index = this.enemies.indexOf(old)
      if (index >= 0) this.enemies.splice(index, 1)
      this.lock.clear()
      this.target = this.riposteTarget = this.finisherStrike = null
      this.sword.lowerGuard()
      this.sword.counterLeft = 0
      this.director.clear()
    }
    this.physics.reset(0, 5)
    this.input.yaw = 0
    this.hero.carry.draw('manual')
    this.hero.carry.advance(TUNE.carry.alertDraw)
    const e = this.spawn(this.trial.lesson.kind, 0, 5 - trialDistance)
    e.enterTrial(this.trial.tier)
    this.trialEnemy = e
    this.timingLeft = 0
    this.emit('trial-tier', this.trial.tier + 1)
  }
  private advanceTrial(action: 'parry' | 'evade' | 'break', e: Enemy) {
    if (!this.practice || e !== this.trialEnemy || !this.trial.earn(action)) return
    if (this.trial.finished) {
      this.ending = duelRules.postureBreak
      this.emit('trial-complete')
    } else {
      e.retreat()
      this.emit('trial-advance', this.trial.tier + 1)
    }
  }

  private watchPosts() {
    const p = this.physics.pos
    const nearest = closestCamp(p.x, p.z)
    const altar = camps[bossCamp]
    const altarRadius = altar.sight + (this.duelArena ? 4 : 0)
    const atAltar = Math.hypot(altar.center[0] - p.x, altar.center[1] - p.z) <= altarRadius
    this.duelArena = !this.practice && atAltar && this.enemies.some(e => e.camp === bossCamp && e.hp > 0)
    for (const e of this.enemies) {
      if (e.camp < 0 || e.state === 'dead') continue
      const c = camps[e.camp]
      if (this.duelArena && e.camp !== bossCamp || Math.hypot(c.center[0] - p.x, c.center[1] - p.z) > 28) {
        if (e.alert) e.retreat()
        continue
      }
      if (e.camp !== nearest || (e.state !== 'idle' && e.state !== 'patrol')) continue
      if (e.camp === 0) {
        if (!e.sees(p, c.sight) || !this.clearPath(e)) continue
      } else if (Math.hypot(c.center[0] - p.x, c.center[1] - p.z) > c.sight ||
          e.pos.distanceToSquared(p) >= (c.sight - e.slot * 0.18) ** 2) continue
      e.wake()
    }
    this.region = nearest
  }

  title() {
    if (this.mode === 'opening') return
    this.resetField()
    this.setMode('title')
  }
  pause() {
    if (this.mode === 'play') this.setMode('pause')
  }
  resume() {
    const state = this.flow.state
    if (state.mode === 'pause' && state.panel === 'home') this.setMode('play')
  }
  private clearEncounter() {
    this.director.clear()
    this.defeats.clear()
    for (const { mesh, owner } of this.crescents) {
      this.effects.remove(-owner.id)
      this.effects.signals.releaseProjectile(mesh)
    }
    this.crescents.length = 0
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
    let remaining = Infinity
    for (const e of this.enemies) {
      if (!e.cueShown || e.landed || e.beat.danger) continue
      if (e.rangedBeat) remaining = Math.min(remaining, this.crescentImpact(e))
      else if (e.pos.distanceToSquared(this.physics.pos) <= Math.max(3, e.beat.reach + 0.8) ** 2)
        remaining = Math.min(remaining, e.secondsToImpact)
    }
    for (const wave of this.crescents)
      if (wave.warned && !wave.reflected) remaining = Math.min(remaining, this.crescentTravelTime(wave.pos, wave.dir, wave.arrow))
    if (remaining > TUNE.combat.whiteLead + TUNE.step * 2) return 0
    const impact = this.realTimeTo(Math.max(0, remaining))
    // Queue a tap on the first white frame and keep the active guard duration fixed.
    return Math.max(0, impact - this.sword.window + TUNE.combat.cueReserve)
  }
  private realTimeTo(world: number) {
    const parryWorld = Math.min(world, this.slow * TUNE.combat.slow)
    const remaining = world - parryWorld
    const dodgeTime = Math.max(0, this.dodgeSlow - this.stop - this.slow)
    const dodgeWorld = Math.min(remaining, dodgeTime * duelRules.perfectDodgeRate)
    return this.stop + parryWorld / TUNE.combat.slow + dodgeWorld / duelRules.perfectDodgeRate + remaining - dodgeWorld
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
    const learned = this.growth.learned
    this.dodgeCooldown = this.windStepCooldown
    this.dodgeOrigin.copy(p.pos)
    this.dodgeFacing = p.facing
    this.dodgedPrecisely = false
    this.dodgeBuffer = this.dodgeNotice = 0
    const launch = TUNE.dodge.speed * (this.backstep ? 0.64 : 0.88)
    p.vel.x = this.dodgeDirection.x * launch
    p.vel.z = this.dodgeDirection.z * launch
    this.sword.windStep()
    this.sound.windStep()
    const jade = this.strideReady || learned.has('afterimage')
    this.effects.windStep(p.pos, this.dodgeDirection, jade)
    if (jade) this.effects.techniques.ghost(p.pos, p.facing, false)
    this.emit('wind-step')
  }
  private damage(e: Enemy, n: number, force: number, strike: Strike, execute: boolean) {
    if (e.state === 'dead' || (e === this.trialEnemy && this.trial.wait > 0)) return
    if (this.practice && e === this.trialEnemy) n = Math.min(n, e.hp - 1)
    const rearX = this.physics.pos.x - e.pos.x, rearZ = this.physics.pos.z - e.pos.z
    const behind = rearX * Math.sin(e.face) + rearZ * Math.cos(e.face) < -0.45
    if (e.exposed > 0 && behind) {
      n *= 1.35
      if (this.practice && e === this.trialEnemy) n = Math.min(n, e.hp - 1)
      if (this.strainEnemy(e, 0.12)) this.emit('back-opening', e.id)
    }
    vec.subVectors(e.pos, strike.origin ?? this.physics.pos)
    vec.y = 0
    vec.normalize()
    const died = e.take(Math.round(n), vec.x, vec.z, force)
    impactDir.subVectors(strike.sweep.b1, strike.sweep.b0).y = 0
    if (impactDir.lengthSq() > 0.001) e.hitDirection.lerp(impactDir.normalize(), .46).normalize()
    e.rig.setHitFlash(e.materialFlash)
    if (died) this.prepareDefeat(e, strike, force, vec, execute)
    else {
      this.effects.dust(e.pos, e.kind === 'guardian' ? 6 : 9, e.kind === 'guardian' ? 0.74 : 0.95)
      if (e.kind === 'guardian' && force < 6) this.effects.burst(strike.point, 13, 0.78, true)
    }
    mid.copy(e.pos)
    mid.y += e.spec.h * 0.58
    this.effects.slashContact(
      strike.point,
      strike.sweep.b0,
      strike.sweep.b1,
      strike.stage ?? this.sword.stage,
      died,
      execute,
      strike.tone,
    )
    this.hits++
    this.emit('hit', e.id)
    if (died) {
      this.kills++
      this.defeated.add(e.id)
      this.lastKill = this.elapsed
      this.hero.carry.kill()
      if (e.camp === 0 && e.id === 1) this.openingReleased = true
      if (!this.practice) {
        this.defense.kill()
        if (!this.groveReward && e.camp === 1 && this.defeated.has(3) && this.defeated.has(4)) {
          this.groveReward = true
          this.hp = Math.min(TUNE.health, this.hp + duelRules.groveHeal)
          this.defense.gainWind(30)
          this.emit('grove-reprieve', e.id)
        }
        const xp = this.growth.award(e.kind, !!strike.technical)
        this.lastXP = xp.value
        this.lastXPBonus = xp.bonus
        this.xpNotice = 1.6
        this.effects.absorb(mid, 3 + (e.id % 3))
        if (xp.bonus > 0) {
          this.effects.absorb(mid, Math.max(2, Math.ceil(xp.bonus / 12)), true)
          this.hp = Math.min(TUNE.health, this.hp + techniqueTune.technicalHeal)
          this.emit('technical-kill', e.id)
        }
        if (this.growth.learned.has('return')) {
          this.hp = Math.min(TUNE.health, this.hp + techniqueTune.killHeal)
          this.emit('return', e.id)
        }
        if (xp.levels) this.levelUp(xp.levels)
      }
      if (!this.practice && (this.remaining === 0 || (e.kind === 'duelist' && !this.completed)))
        this.ending = Math.max(2.05, e.duration + 1.05)
      if (!this.practice && e.kind === 'duelist') this.completed = true
      this.emit('kill', e.id)
      if (!this.practice && e.camp >= 0) this.onCheckpointChange()
    }
  }
  private levelUp(levels: number) {
    this.hp = Math.min(TUNE.health, this.hp + techniqueTune.levelHeal * levels)
    this.autoInsight = true
    this.insightReadyAt = this.elapsed + techniqueTune.insightDelay
    const origin = this.physics.pos
    this.effects.levelUp()
    this.effects.techniques.ring(origin, techniqueTune.levelRadius, 'gold')
    this.sound.absorb(true)
    for (const e of this.enemies) {
      if (e.state === 'dead' || e.spec.rank !== 'normal' || e.pos.distanceToSquared(origin) > techniqueTune.levelRadius ** 2)
        continue
      e.wake()
      e.knock.subVectors(e.pos, origin)
      e.knock.y = 0
      if (e.knock.lengthSq() < 0.001) e.knock.set(Math.sin(e.face), 0, Math.cos(e.face))
      e.knock.normalize().multiplyScalar(8.4)
      e.hitDirection.copy(e.knock).normalize()
      e.hitPower = 0.9
      e.landed = true
      e.attackLive = false
      e.enter('stagger', 0.35)
    }
    this.emit('level')
  }
  private prepareDefeat(e: Enemy, strike: Strike, force: number, forward: Vector3, execute: boolean) {
    const root = e.rig.root
    root.position.copy(e.pos)
    const carry = e.pos.clone().sub(e.previous)
      .multiplyScalar(e.lastPoseStep > 0 ? 1 / e.lastPoseStep : 0)
    const cut = strike.cut ?? findCut(root, strike.sweep, strike.point) ??
      sweepPlane(strike.sweep, e.rig.nodes.Chest.getWorldPosition(new Vector3()), forward)
    const chest = e.rig.nodes.Chest
    const inverse = chest.getWorldQuaternion(new Quaternion()).invert()
    this.defeats.set(e.id, {
      cut: {
        point: chest.worldToLocal(cut.point.clone()),
        normal: cut.normal.clone().applyQuaternion(inverse),
        direction: cut.direction.clone(),
      },
      carry, force, impact: false,
    })
    if (execute) this.releaseCorpse(e)
  }
  private releaseCorpse(e: Enemy) {
    const pending = this.defeats.get(e.id)
    if (!pending) return
    this.defeats.delete(e.id)
    const root = e.rig.root, chest = e.rig.nodes.Chest
    const { cut, carry, force } = pending
    const plane = {
      point: chest.localToWorld(cut.point.clone()),
      normal: cut.normal.clone().applyQuaternion(chest.getWorldQuaternion(new Quaternion())),
      direction: cut.direction,
    }
    const heavy = e.kind === 'guardian'
    if (e.kind === 'roamer')
      this.fragments.dropWeapon(e.rig.nodes.Weapon, carry, plane.direction)
    const first = this.fragments.pieces.length
    const impact = e.kind === 'beast' ? force * 1.24 : e.kind === 'duelist' ? force * 0.52 : force
    let severed = this.fragments.sever(root, plane, carry, heavy, impact)
    if (!severed) {
      const center = chest.localToWorld(new Vector3(0, e.kind === 'beast' ? 0 : 0.19, 0))
      const projected = { ...plane, point: center }
      severed = this.fragments.sever(root, projected, carry, heavy, impact)
      if (!severed) this.fragments.collapse(root, projected, carry, heavy, impact)
    }
    root.visible = false
    e.released = true
    this.effects.remove(e.id)
    const teal = e.kind === 'beast' || e.kind === 'wisp'
    this.fragments.dissolveFrom(first, teal ? 0x74c5ac : 0xe9b968, e.pos.y)
    this.effects.dust(e.pos, 12, 1.15, teal ? 0x74c5ac : 0xe9b968)
    if (e.kind === 'beast') {
      this.effects.dust(e.pos, 19, 1.2, 0x74c5ac)
      this.sound.enemyWake(e.kind, this.enemyPan(e))
    } else if (e.kind === 'duelist') {
      this.sound.metal('seat')
      this.effects.glint(e.rig.tip, true)
    } else if (heavy && !pending.impact) this.effects.shock(e.pos, 2.1, 0xad8f60)
    if (severed) this.emit('sever', e.id)
  }
  private get strokeTone(): BladeTone {
    if (this.stroke.resonant || this.stroke.cloudbreak) return 'ember'
    return this.stroke.chargingStride ? 'jade' : 'default'
  }

  private bladeHit(e: Enemy, sweep: Sweep, cut: ContactPlane | undefined) {
    const s = this.sword, spec = s.spec, stroke = this.stroke
    const windSlash = s.stage === WIND_SLASH_STAGE
    const riposte = s.stage === 3 || windSlash
    const point = cut?.point ?? contact
    if (this.practice && !this.learnedWindSlash) {
      this.effects.whiteSparks(point, 10)
      this.sound.guard()
      this.stop = Math.max(this.stop, 0.028)
      return
    }

    const hit = 'damage' in spec
      ? { damage: spec.damage, execute: false }
      : windSlashHit(e.hp, e.spec.hp, e.spec.rank)
    const first = !stroke.landed
    stroke.landed = true
    if (first) {
      if (stroke.resonant) {
        this.swordIntent = 0
        this.emit('resonance', e.id)
      } else if (s.iai && this.growth.learned.has('resonance')) {
        this.swordIntent = Math.min(2, this.swordIntent + 1)
      }
      if (stroke.chargingStride) {
        this.strideMeters = 0
        this.emit('stride', e.id)
      }
    }

    const pierces = stroke.resonant || stroke.cloudbreak
    if (stroke.resonant || (stroke.cloudbreak && e.armored)) {
      if (e.break(undefined, true)) this.onPostureBreak(e)
    }
    const finishing = this.finisherStrike === e && e.canFinish
    if (finishing) e.consumeFinish()
    const damage = finishing ? Math.max(e.spec.hp * 0.37, hit.damage * (windSlash ? 2.4 : 1.65))
      : hit.execute ? hit.damage : hit.damage * this.growth.damageScale *
      (stroke.chargingStride ? techniqueTune.strideDamage : 1) *
      (stroke.resonant ? 2 : 1) *
      (stroke.cloudbreak ? techniqueTune.cloudbreakDamage : 1) *
      (e.armored && !windSlash && !pierces ? 0.62 : 1)
    const heavy = riposte || s.stage === 2 || pierces || stroke.chargingStride
    this.hero.motion.contact(s.stage)
    impactDir.subVectors(sweep.b1, sweep.b0).normalize()
    this.hitDirection.copy(impactDir)
    const hpBefore = e.hp
    const execution = e !== this.trialEnemy && (hit.execute || (finishing && damage >= hpBefore))
    const firstExecution = execution && !this.windSlashExecuted
    this.damage(e, damage, stroke.chargingStride ? 13 : heavy ? 8 : 3, {
      sweep, cut, point, tone: finishing ? 'ember' : this.strokeTone, technical: riposte || s.iai,
    }, execution)
    const broke = this.strainEnemy(e, windSlash ? 0.38 : s.stage === 2 ? 0.31 : riposte ? 0.22
      : stroke.chargingStride ? 0.25 : s.iai ? 0.17 : 0.10)
    if (finishing) {
      this.finisherFocus = 0.42
      this.hp = Math.min(TUNE.health, this.hp + duelRules.finisherHeal)
      this.defense.gainWind(duelRules.windPerFinisher)
      this.pulse = Math.max(this.pulse, 0.72)
      this.effects.signals.impact(point, impactDir, 2)
      this.sound.postureBreak()
      this.emit('riposte-finisher', e.id)
      if (!this.practice) this.onCheckpointChange()
    }
    if (windSlash) {
      this.windSlashDamage += hpBefore - e.hp
      this.windSlashNotice = 0.82
      this.windSlashExecuted ||= execution
    }
    if (execution) {
      if (firstExecution) this.sound.windSlashExecute()
      this.emit('execute', e.id)
    } else if (!windSlash || first) {
      this.sound.hit(heavy)
    }
    if (!windSlash || first || firstExecution) {
      this.stop = Math.max(
        this.stop,
        finishing || broke || execution ? 0.045 : TUNE.combat.hitstop[s.stage],
      )
      this.pulse = Math.max(this.pulse, finishing || broke || execution ? 0.71 : windSlash ? 0.43 : 0.19)
    }
    if (s.stage === 3) {
      this.slow = Math.min(this.slow, TUNE.combat.riposteHitRelease)
      this.emit('riposte-hit', e.id)
    }
    if (riposte && e.camp === 0 && e.id === 1) this.openingReleased = true
    if (first && riposte && this.growth.learned.has('undertow')) {
      const { radius, damage } = techniqueTune.undertow
      this.effects.techniques.ring(this.physics.pos, radius, 'ember')
      this.radialTechnique(this.physics.pos, radius, damage, 'ember', e)
      this.emit('undertow', e.id)
    }
    if (riposte || s.stage === 2) this.linkStrike(e, stroke)
  }

  private auxiliaryHit(e: Enemy, origin: Vector3, damage: number, force: number, tone: BladeTone) {
    skillDirection.subVectors(e.pos, origin)
    skillDirection.y = 0
    if (skillDirection.lengthSq() < 0.0001)
      skillDirection.set(Math.sin(e.face), 0, Math.cos(e.face))
    skillDirection.normalize()
    skillPoint.copy(e.pos).y += e.spec.h * 0.55
    const sweep = sweepAt(skillPoint, skillDirection, e.spec.r + 0.3)
    this.damage(e, damage * (e.armored ? .62 : 1), force, {
      sweep, point: skillPoint, origin, tone, stage: 2,
    }, false)
  }

  private radialTechnique(origin: Vector3, radius: number, damage: number, tone: BladeTone, exclude?: Enemy) {
    for (const e of this.enemies) {
      const distance = Math.hypot(e.pos.x - origin.x, e.pos.z - origin.z)
      if (e === exclude || e.state === 'dead' || distance > radius || Math.abs(e.pos.y - origin.y) > 1.9) continue
      this.auxiliaryHit(e, origin, damage, 9, tone)
    }
  }

  private linkStrike(target: Enemy, stroke: TechniqueStroke) {
    if (stroke.chained || !this.growth.learned.has('chainstar')) return
    stroke.chained = true
    const chain = techniqueTune.chain
    const candidates = this.enemies.filter((e) =>
      e !== target && e.state !== 'dead' && e.pos.distanceToSquared(target.pos) <= chain.range ** 2
    ).sort((a, b) =>
      a.pos.distanceToSquared(target.pos) - b.pos.distanceToSquared(target.pos) || a.id - b.id
    ).slice(0, chain.limit)
    let previous = target
    for (const e of candidates) {
      const source = e.pos.distanceToSquared(previous.pos) <= chain.range ** 2 ? previous : target
      const from = source.pos.clone(), to = e.pos.clone()
      from.y += source.spec.h * 0.53
      to.y += e.spec.h * 0.53
      this.effects.techniques.chain(from, to)
      this.auxiliaryHit(e, source.pos, chain.damage, 4, 'jade')
      this.emit('chainstar', e.id)
      previous = e
    }
  }

  private tickTechniques(real: number, world: number) {
    for (let i = this.echoes.length - 1; i >= 0; i--) {
      const echo = this.echoes[i]
      echo.time -= real
      if (echo.time > 0) continue
      const { radius, damage } = techniqueTune.echo
      this.effects.techniques.ring(echo.origin, radius, 'jade')
      this.sound.windStep()
      this.radialTechnique(echo.origin, radius, damage, 'jade')
      this.emit('afterimage-hit')
      this.echoes.splice(i, 1)
    }
    if (world === 0) return
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const { arc, facing } = this.waves[i]
      arc.advance(world)
      this.effects.techniques.whitewake(arc, facing)
      for (const e of this.enemies) {
        if (e.state === 'dead' || arc.hits.has(e.id)) continue
        const sweep = arc.contact(e.pos, e.spec.r, e.spec.h, contact)
        if (!sweep) continue
        arc.hits.add(e.id)
        this.damage(e, techniqueTune.wave.damage * (e.armored ? .62 : 1), 5.5, {
          sweep, point: contact, tone: 'jade', stage: 2,
        }, false)
        this.emit('whitewake-hit', e.id)
        this.linkStrike(e, arc.stroke)
      }
      if (arc.ended) this.waves.splice(i, 1)
    }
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
      this.effects.startWindSlash(origin, this.windSlashFacing, this.strokeTone)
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
  private enemyPan(e: Enemy) {
    const p = this.physics.pos, yaw = this.input.yaw
    return clamp(((e.pos.x - p.x) * Math.cos(yaw) - (e.pos.z - p.z) * Math.sin(yaw)) / 5, -1, 1)
  }
  private noteTiming(message: string) {
    if (!this.practice) return
    this.timingText = message
    this.timingLeft = 1.7
  }

  private diagnoseGuard() {
    this.pressedAt = this.elapsed
    if (!this.practice) return
    if (this.defense.broken > 0) {
      this.noteTiming('架势崩溃 · 先拉开距离')
      return
    }
    const here = this.physics.pos
    let danger = false, upcoming = Infinity, sinceWhite = Infinity
    for (const e of this.enemies) {
      if (e.landed || e.pos.distanceToSquared(here) > Math.max(4, e.beat.reach + 1) ** 2) continue
      const impact = e.rangedBeat ? this.crescentImpact(e) : e.secondsToImpact
      if (impact < -TUNE.step || impact >= upcoming) continue
      upcoming = impact
      danger = e.beat.danger
      sinceWhite = e.secondsToCue
    }
    for (const wave of this.crescents) {
      if (wave.reflected) continue
      const impact = this.crescentTravelTime(wave.pos, wave.dir, wave.arrow)
      if (impact >= upcoming) continue
      upcoming = impact
      sinceWhite = impact - TUNE.combat.whiteLead
      danger = false
    }
    const sinceImpact = this.elapsed - this.lastImpactAt
    if (sinceImpact <= 0.55 && upcoming > 0.42) {
      this.noteTiming('晚了 ' + Math.max(1, Math.round(sinceImpact * 1000)) + ' ms')
    } else if (danger) {
      this.noteTiming('猩红危技 · 风步或跳跃')
    } else if (this.sword.guardCD > 0) {
      this.noteTiming('防反冷却 ' + Math.ceil(this.sword.guardCD * 1000) + ' ms')
    } else if (Number.isFinite(sinceWhite) && sinceWhite > 0) {
      this.noteTiming('早了 ' + Math.max(1, Math.round(this.realTimeTo(sinceWhite) * 1000)) + ' ms')
    } else {
      this.noteTiming(Number.isFinite(upcoming) ? '等待接刃' : '观察对手的刃光')
    }
  }

  private strainEnemy(e: Enemy, amount: number, direction?: Vector3) {
    if (!e.addPosture(amount, direction)) return false
    this.onPostureBreak(e)
    return true
  }

  private onPostureBreak(e: Enemy) {
    mid.copy(e.pos).y += e.spec.h * 0.56
    this.effects.signals.impact(mid, e.hitDirection, 2)
    this.sound.postureBreak()
    this.stop = Math.max(this.stop, 0.045)
    this.pulse = Math.max(this.pulse, 0.65)
    this.emit('posture-break', e.id)
    this.advanceTrial('break', e)
  }

  private evade(e: Enemy, danger: boolean, vault: boolean) {
    this.emit('dodge', e.id)
    if (this.dodgeNotice === 0 || danger) {
      this.dodgeNotice = 0.64
      this.pulse = Math.max(this.pulse, 0.18)
      this.effects.signals.impact(contact, impactDir, 1)
      this.sound.nearDodge()
      this.emit('near-dodge', e.id)
    }
    if (danger) {
      this.dodgeSlow = duelRules.perfectDodge
      this.defense.gainWind(duelRules.windPerDodge)
      e.exposed = duelRules.exposedTime
      this.noteTiming('完美闪避 · 背后空门')
      this.emit('perfect-dodge', e.id)
    }
    if (!vault && !this.dodgedPrecisely && this.growth.learned.has('afterimage')) {
      this.dodgedPrecisely = true
      this.dodgeCooldown = 0
      const origin = this.dodgeOrigin.clone()
      this.echoes.push({ origin, time: techniqueTune.echo.delay })
      this.effects.techniques.ghost(origin, this.dodgeFacing, true)
      this.emit('afterimage', e.id)
    }
    this.advanceTrial('evade', e)
  }

  private enemyContact(e: Enemy, projectile?: Crescent, vaulted = false) {
    if (this.ending > 0 || !this.director.impact()) return
    if (!projectile) e.landed = true
    const p = this.physics.pos
    const danger = !projectile && e.beat.danger
    const dodgeAge = TUNE.dodge.duration - this.dodgeTime
    if (!danger) this.lastImpactAt = this.elapsed
    if (projectile) impactDir.copy(projectile.dir)
    else impactDir.subVectors(e.rig.tip, e.rig.prevTip).normalize()
    if (impactDir.lengthSq() < 0.001) impactDir.subVectors(p, e.pos).normalize()
    if (vaulted || (this.dodgeTime > 0 && dodgeAge < TUNE.dodge.invulnerable)) {
      if (!vaulted || this.elapsed - this.lastJumpAt <= 0.43) this.evade(e, danger, vaulted)
      else this.emit('dodge', e.id)
      return
    }
    if (!danger && this.sword.guardLeft > 0 && this.defense.broken === 0) {
      this.sword.parry()
      this.defense.parry()
      this.hitDirection.copy(impactDir)
      this.hero.recoil(impactDir, 5.5)
      this.hero.motion.contact(3)
      vec.subVectors(e.pos, p).y = 0
      vec.normalize()
      this.target = e
      this.parries++
      if (this.growth.learned.has('resonance')) this.swordIntent = Math.min(2, this.swordIntent + 1)
      if (this.practice) {
        const white = projectile?.whiteAt ?? e.whiteAt
        const margin = Number.isFinite(white) ? Math.max(0, Math.round((this.pressedAt - white) * 1000)) : 0
        this.noteTiming('完美 +' + margin + ' ms')
        this.trialStreak++
        this.trialBest = Math.max(this.trialBest, this.trialStreak)
        if (this.trialStreak === 3 || this.trialStreak === 5) {
          this.trialGlow = this.trialStreak === 5 ? 1.2 : 0.85
          this.effects.glint(this.hero.tip, true)
          this.sound.absorb(false, true)
          this.emit('trial-' + this.trialStreak)
        }
      }
      this.stop = TUNE.combat.parryStop
      this.slow = TUNE.combat.slowDuration
      this.film = Math.max(this.film, .92)
      this.pulse = 1
      this.guardFX = TUNE.combat.counterGrace
      this.effects.signals.impact(contact, impactDir, 0)
      this.sound.parry()
      this.cueGuard('perfect')
      this.emit('parry', e.id)
      this.learnWindSlash()
      const broke = this.strainEnemy(e, duelRules.parryPosture[e.kind], vec)
      if (!broke && !projectile) e.deflect(vec)
      this.advanceTrial('parry', e)
      if (projectile) {
        projectile.reflected = true
        projectile.dir.subVectors(e.pos, projectile.pos).y = 0
        projectile.dir.normalize()
        projectile.life = 1.9
        this.effects.signals.reflect(projectile.mesh)
        this.emit('reflect', e.id)
      }
      if (!this.practice && this.defense.parries === 0) this.onCheckpointChange()
      return
    }
    if (this.hurt > 0 || this.hitProtection > 0) return
    const incoming = projectile ? Math.atan2(-projectile.dir.x, -projectile.dir.z) : this.angleTo(e)
    const front = Math.abs(deltaAngle(this.physics.facing, incoming)) <= TUNE.combat.blockHalfAngle
    const blocked = !danger && this.input.guardHeld && this.sword.guarding && front
    const weight = projectile ? e.ranged ? 0.7 : 1.18 : e.beat.weight
    const heavy = weight >= 1.24
    const chip = this.growth.learned.has('listen') ? 0.15 : TUNE.combat.blockDamage
    const damage = blocked && !heavy ? 0 : Math.round(e.spec.damage * weight * (blocked ? chip : 1))
    this.swordIntent = this.trialStreak = 0
    this.hp = Math.max(0, this.hp - damage)
    if (damage > 0) this.taken++
    this.defense.breathing = 0
    this.hero.carry.hurt()
    this.hitDirection.copy(impactDir)
    if (!blocked && e.beat.red) this.physics.repel(e.pos, e.beat.style === 'stomp' ? 6 : 4.5)
    this.hero.recoil(impactDir, blocked ? 3 : 8)
    this.hurt = TUNE.combat.damageSpacing
    if (blocked) {
      const breakGuard = this.defense.block(weight)
      this.pulse = breakGuard ? 0.66 : 0.20
      this.stop = breakGuard ? 0.045 : 0.022
      this.physics.repel(e.pos, breakGuard ? 4.9 : 1.85)
      this.effects.signals.impact(contact, impactDir, breakGuard ? 2 : 3)
      this.sound.guard()
      this.cueGuard(this.sword.guardAge > this.sword.window ? 'early' : 'blocked')
      this.emit('block', e.id)
      if (breakGuard) {
        this.sword.hit(duelRules.playerBreak)
        this.input.strike = 0
        this.sound.postureBreak()
        this.noteTiming('架势崩溃 · 松开格挡')
        this.emit('guard-break', e.id)
      }
    } else {
      this.sword.hit()
      this.input.strike = 0
      this.dodgeTime = 0
      if (this.elapsed - this.lastHitAt <= TUNE.combat.damagePairTime) {
        this.hitProtection = TUNE.combat.damageProtection
        this.lastHitAt = -Infinity
        this.physics.repel(e.pos, e.beat.red ? 6 : 4.7)
        this.emit('hurt-protection', e.id)
      } else this.lastHitAt = this.elapsed
      this.sound.hurt()
      this.pulse = danger ? 0.65 : 0.44
      this.stop = danger ? 0.045 : 0.022
      this.cueGuard('late')
      if (danger) this.noteTiming('猩红危技 · 风步或跳跃')
      this.emit('hurt', e.id)
    }
    if (this.hp === 0) {
      this.emit('death')
      this.deathTime = deathDuration
      this.slow = 0.1
      this.pulse = 0.68
    }
  }
  private couldHit(e: Enemy, ground = false) {
    const p = ground ? jumpFoot.copy(this.physics.pos) : this.physics.pos
    if (ground) p.y = height(p.x, p.z)
    const dx = p.x - e.pos.x, dz = p.z - e.pos.z, dist = Math.hypot(dx, dz)
    const altitude = p.y - e.pos.y
    if (dist > e.beat.reach + 0.31 || altitude > (e.radial ? 0.61 : 1.38) || altitude < -1.65)
      return false
    mid.copy(e.pos).y += Math.min(e.spec.h * 0.56, 1.29)
    vec.copy(p).y += 0.81
    vec.sub(mid)
    if (this.physics.blocked(mid, vec.normalize(), Math.max(0, Math.hypot(dist, altitude) - .26)))
      return false
    if (!e.radial && swordContact(
      e.rig.prevBase, e.rig.prevTip, e.rig.base, e.rig.tip,
      p, 0.37, 1.85, e.kind === 'beast' ? 0.24 : 0.14, contact,
    )) return true
    if (!e.contactNear(0.012)) return false
    const angle = Math.abs(deltaAngle(e.face, Math.atan2(dx, dz)))
    if (!e.radial && angle > (e.beat.style === 'thrust' || (e.beat.danger && e.beat.style === 'iai') ? 0.39
      : e.beat.style === 'low-sweep' ? 1.08 : e.kind === 'guardian' ? 0.91 : 0.71))
      return false
    contact.copy(p).y += e.radial ? 0.19 : 0.86
    return true
  }
  private crescentTravelTime(from: Vector3, direction: Vector3, arrow: boolean) {
    const reach = arrow ? arrowReach : crescentReach
    const dx = this.physics.pos.x - from.x, dz = this.physics.pos.z - from.z
    if (dx * dx + dz * dz < reach ** 2) return 0
    const along = dx * direction.x + dz * direction.z
    const side = dx * direction.z - dz * direction.x
    if (along < 0 || Math.abs(side) >= reach) return Infinity
    return Math.max(0, along - Math.sqrt(reach ** 2 - side * side)) / (arrow ? 8.2 : crescentSpeed)
  }
  private crescentImpact(e: Enemy) {
    waveHeading.set(Math.sin(e.face), 0, Math.cos(e.face))
    waveSpawn.copy(e.pos).addScaledVector(waveHeading, crescentStart)
    return e.secondsToImpact + this.crescentTravelTime(waveSpawn, waveHeading, e.kind === 'wisp')
  }
  private launchCrescent(e: Enemy) {
    const dir = new Vector3(Math.sin(e.face), 0, Math.cos(e.face))
    const pos = e.pos.clone().addScaledVector(dir, crescentStart)
    pos.y = height(pos.x, pos.z) + 0.73
    const arrow = e.kind === 'wisp'
    if (arrow) dir.subVectors(this.physics.pos, pos).setY(0).normalize()
    const mesh = this.effects.crescent(arrow)
    if (!mesh) return
    mesh.position.copy(pos)
    mesh.rotation.y = e.face
    this.crescents.push({ owner: e, mesh, pos, dir, tail: pos.clone(), life: arrow ? 2.45 : 1.45,
      reflected: false, warned: e.cueShown, whiteAt: e.whiteAt, arrow })
    this.sound.windSlash()
    this.emit(arrow ? 'wind-arrow' : 'crescent', e.id)
  }
  private advanceCrescents(dt: number) {
    if (dt <= 0) return
    for (let i = this.crescents.length - 1; i >= 0; i--) {
      const wave = this.crescents[i], owner = wave.owner
      if (wave.arrow && !wave.reflected && !wave.warned) {
        windDirection.subVectors(this.physics.pos,wave.pos).setY(0)
        if (windDirection.lengthSq() > .81 && wave.dir.dot(windDirection.normalize()) > .16)
          wave.dir.lerp(windDirection, Math.min(1,dt*3.8)).normalize()
      }
      const travel = (wave.reflected ? 17.9 : wave.arrow ? 8.2 : crescentSpeed) * dt
      const ended = this.physics.blocked(wave.pos, wave.dir, travel + 0.045)
      wave.pos.addScaledVector(wave.dir, travel)
      wave.pos.y = height(wave.pos.x, wave.pos.z) + 0.74
      wave.mesh.position.copy(wave.pos)
      wave.mesh.rotation.y = Math.atan2(wave.dir.x, wave.dir.z)
      wave.life -= dt
      const target = wave.reflected ? owner.pos : this.physics.pos
      if (!wave.reflected && !ended) {
        const secondsToCue = this.crescentTravelTime(wave.pos, wave.dir, wave.arrow) - TUNE.combat.whiteLead
        if (!wave.warned && secondsToCue <= 0) {
          wave.warned = true
          wave.whiteAt = this.elapsed
          this.sound.cue(owner.kind, this.enemyPan(owner), !wave.arrow)
          this.emit(wave.arrow ? 'wind-arrow-cue' : 'crescent-cue', owner.id)
        }
        wave.tail.copy(wave.pos).sub(wave.dir)
        if (wave.warned) this.effects.warn(-owner.id, wave.tail, wave.pos, secondsToCue, true, !wave.arrow)
      }
      const close = Math.hypot(wave.pos.x - target.x, wave.pos.z - target.z) < (wave.reflected ? 1.38 : wave.arrow ? arrowReach : crescentReach)
      let consumed = ended || wave.life <= 0 || owner.state === 'dead' ||
        (this.duelArena && owner.camp >= 0 && owner.camp !== bossCamp)
      if (!consumed && close && Math.abs(target.y + 0.75 - wave.pos.y) < 1.15) {
        if (wave.reflected) {
          const along = new Vector3(-wave.dir.z, 0.44, wave.dir.x).multiplyScalar(1.1)
          const back = wave.pos.clone().addScaledVector(wave.dir, -travel - 0.43)
          this.damage(owner, wave.arrow ? 27 : 38, 7, { point: wave.pos, sweep: {
            a0: back.clone().sub(along), b0: back.clone().add(along),
            a1: wave.pos.clone().sub(along), b1: wave.pos.clone().add(along),
          } }, false)
          this.effects.signals.impact(wave.pos, wave.dir, 0)
          consumed = true
        } else if (!this.stop && this.director.canImpact()) {
          contact.copy(wave.pos)
          this.enemyContact(owner, wave)
          if (wave.reflected) this.effects.remove(-owner.id)
          consumed = !wave.reflected
        }
      }
      if (consumed) {
        this.effects.remove(-owner.id)
        this.effects.signals.releaseProjectile(wave.mesh)
        this.crescents.splice(i, 1)
      }
    }
  }
  private startBreathing() {
    const p = this.physics, s = this.sword
    if (this.hp >= TUNE.health || !p.grounded || s.stun > 0 || s.stage >= 0 ||
        this.dodgeTime > 0 || this.ending > 0 || !this.defense.begin()) return
    s.lowerGuard()
    s.counterLeft = 0
    this.input.strike = 0
    this.dodgeBuffer = 0
    p.vel.x = p.vel.z = 0
    if (this.hero.carry.sheath(true, false)) this.hero.carry.duration = duelRules.breatheTime
    this.sound.breathe()
    this.emit('breathe-start')
  }

  tick(h: number) {
    if (this.mode !== 'play') return
    if (this.input.windSlash > 0 && this.openInsight()) return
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
    if (this.practice && this.trial.advance(h)) this.spawnTrial()
    this.watchPosts()
    this.defense.tick(h, this.input.guardHeld)
    this.timingLeft = Math.max(0, this.timingLeft - h)
    this.dodgeSlow = Math.max(0, this.dodgeSlow - h)
    this.finisherFocus = Math.max(0, this.finisherFocus - h)
    if (this.input.guard > 0) this.diagnoseGuard()
    this.input.yaw = this.lock.update(h, this.enemies, this.physics, this.input.yaw,
      this.input.lockToggle, this.input.lockStep)
    this.input.targetLocked = !!this.lock.target
    this.input.lockToggle = false
    this.input.lockStep = 0
    if (this.input.breathe) this.startBreathing()
    this.input.breathe = false
    if (this.defense.breathing > 0 && (this.input.strike > 0 || this.input.guard > 0 ||
        this.input.sheath > 0 || this.input.dodge > 0 || this.input.jump > 0 || this.input.windSlash > 0))
      this.defense.breathing = 0
    this.safeClock += h
    if (this.safeClock >= 0.25) {
      this.safeClock = 0
      this.rememberSafePosition()
    }
    this.xpNotice = Math.max(0, this.xpNotice - h)
    this.guardFX = Math.max(0, this.guardFX - h)
    this.trialGlow = Math.max(0, this.trialGlow - h)
    this.guardFeedbackTime = Math.max(0, this.guardFeedbackTime - h)
    this.dodgeCooldown = Math.max(0, this.dodgeCooldown - h)
    this.dodgeBuffer = Math.max(0, this.dodgeBuffer - h)
    this.dodgeNotice = Math.max(0, this.dodgeNotice - h)
    this.hitProtection = Math.max(0, this.hitProtection - h)
    this.windSlashNotice = Math.max(0, this.windSlashNotice - h)
    this.hurt = Math.max(0, this.hurt - h)
    this.pulse = Math.max(0, this.pulse - h * 5)
    const finishing = this.finishTarget
    const pressedWindSlash = this.input.windSlash > 0 && this.canWindSlash
    const breathing = this.defense.breathing > 0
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
      oldStage = s.stage,
      guardWasOpen = s.guardLeft > 0,
      learned = this.growth.learned
    const [mx, mz] = i.direction()
    const carrying = this.hero.carry
    const pressedStep = i.dodge > 0
    if (pressedStep) {
      this.dodgeBuffer = TUNE.combat.inputBuffer
      if (carrying.state === 'sheathing') carrying.draw('manual')
    }
    if (this.dodgeBuffer > 0 && this.dodgeCooldown === 0 && this.dodgeTime === 0 &&
        this.defense.broken === 0 && !breathing && s.canStep)
      this.beginWindStep(mx, mz)
    const dodging = this.dodgeTime > 0
    const pressedCut = !dodging && !breathing && s.buffer === 0 && i.takeStrike()
    const pressedGuard = i.guard > 0 && this.defense.broken === 0 && !breathing
    s.tick(h, actor, pressedCut, pressedGuard, {
      windSlash: !dodging && pressedWindSlash,
      sheathed: carrying.readyForIai,
      holdGuard: !dodging && !breathing && this.defense.broken === 0 && i.guardHeld,
      stepping: dodging || breathing,
      guardDelay: s.pendingGuard || pressedGuard ? this.guardDelay() : 0,
      finisher: !!finishing,
    })
    if (this.practice) {
      if (s.guardOpened) this.trialAttempts++
      if (guardWasOpen && s.guardLeft <= 0) this.trialStreak = 0
    }
    const windSlash = s.stage === WIND_SLASH_STAGE
    const followup = s.stage === 3 || windSlash
    carrying.intent(
      h,
      this.fighting,
      !dodging && (pressedCut || s.started),
      !dodging && (pressedGuard || s.guarding),
      !!i.sheath,
      s.stage >= 0 || s.guarding || s.stun > 0 || dodging || pressedStep || breathing,
      learned.has('return') ? techniqueTune.quietScale : 1,
    )
    i.sheath = 0
    i.guard = i.windSlash = i.dodge = 0
    if (s.started) {
      this.stroke = freshStroke()
      this.stroke.resonant = this.swordIntent === 2 && (followup || s.iai)
      this.stroke.cloudbreak = s.iai && learned.has('cloudbreak')
      this.stroke.chargingStride = this.strideReady
      this.finisherStrike = followup ? finishing : null
      const target = s.stage === 3 ? this.finisherStrike ?? this.target : null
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
      } else if (this.finisherStrike && s.stage === WIND_SLASH_STAGE && this.windSlashFront === 0) {
        p.facing = this.angleTo(this.finisherStrike)
        turn = 0
      } else if (this.lock.target) {
        const offset = deltaAngle(p.facing, this.angleTo(this.lock.target))
        p.facing += clamp(offset, -15 * actor, 15 * actor)
        turn = 0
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
      const runSpeed = breathing ? 0 : dodging ? TUNE.dodge.speed * (0.88 - 0.46 * dodgePhase ** 2) * (this.backstep ? 0.73 : 1)
        : s.stun > 0 ? 2.1
        : s.stage >= 0 ? 2.5
        : s.guarding ? 3.65
        : carrying.state === 'drawn' ? TUNE.move.combatSpeed : TUNE.move.speed
      this.fragments.beforeStep()
      p.tick(
        actor, moveX, moveZ, !breathing && !dodging && i.jump > 0, runSpeed, drive, turn, world,
      )
      if (!p.grounded && p.vel.y >= TUNE.move.jump - 0.01) this.lastJumpAt = this.elapsed
      this.fragments.step(world)
      i.jump = 0
      const traveled = Math.hypot(p.pos.x - p.previous.x, p.pos.z - p.previous.z)
      const speed = traveled / actor
      const running = moving && s.stage < 0 && s.stun === 0 && p.grounded && speed >= TUNE.move.combatSpeed * 0.84
      if (learned.has('stride') && (dodging || running))
        this.strideMeters = Math.min(techniqueTune.strideDistance, this.strideMeters + traveled)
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
    const { base, prevBase } = this.hero
    const reach = s.iai && this.stroke.cloudbreak ? techniqueTune.cloudbreakRange : 1
    const tip = reach === 1 ? this.hero.tip : stretchedTip.lerpVectors(base, this.hero.tip, reach)
    const prevTip = reach === 1 ? this.hero.prevTip : stretchedPrevTip.lerpVectors(prevBase, this.hero.prevTip, reach)
    const tone = s.stage >= 0 ? this.strokeTone : 'default'
    const aura = this.trialGlow > 0 ? 'gold' :
      this.swordIntent === 2 || tone === 'ember' ? 'ember' :
      this.strideReady || tone === 'jade' || (learned.has('afterimage') && (dodging || this.dodgeCooldown === 0))
        ? 'jade' : 'default'
    this.effects.techniques.bladeAura(base, tip, this.hero.exposed ? aura : 'default')
    if (!frozen && s.stage === 2 && s.active && this.hero.exposed &&
        learned.has('whitewake') && !this.stroke.sentWave) {
      this.stroke.sentWave = true
      this.waves.push({ arc: new GroundArc(p.pos.clone(), p.facing, this.stroke), facing: p.facing })
      this.sound.windStep()
      this.emit('whitewake')
    }
    if (
      !frozen &&
      this.hero.exposed &&
      s.stage >= 0 &&
      s.phase >= s.spec.open &&
      s.phase <= s.spec.close + 0.1
    ) {
      this.effects.bladeTrace(base, tip, prevTip, s.seq, s.move, tone)
    }
    if (windSlash && !frozen && this.hero.exposed && s.phase >= s.spec.open) this.fireWindSlash()
    if (s.active && !frozen && this.hero.exposed && !windSlash) {
      const sweep: Sweep = { a0: prevBase, b0: prevTip, a1: base, b1: tip }
      for (const e of this.enemies) {
        if (e.state === 'dead' || s.seen.has(e.id) || e.pos.distanceToSquared(p.pos) > 16 * reach ** 2) continue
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
    this.tickTechniques(frozen ? 0 : h, world)
    if ((oldStage === 3 || oldStage === WIND_SLASH_STAGE) && s.stage !== oldStage)
      this.slow = Math.min(this.slow, TUNE.combat.riposteEndRelease)
    this.director.update(this.worldTime, p.pos, this.enemies)
    for (const e of this.enemies) {
      e.rig.setHitFlash(e.materialFlash)
      e.materialFlash = Math.max(0, e.materialFlash - h)
      e.tick(world, p.pos, this.enemies, this.director.order(e), this.physics, h)
      if (e.state === 'dead') {
        const pending = this.defeats.get(e.id)
        if (e.kind === 'roamer' && pending && e.phase >= .52) {
          this.fragments.dropWeapon(e.rig.nodes.Weapon, pending.carry, pending.cut.direction)
        }
        if (e.deathImpact) {
          if (e.kind === 'guardian' && pending && !pending.impact) {
            pending.impact = true
            this.effects.shock(e.pos, 2.4, 0xbd9d6a)
            this.sound.enemyFoot(e.kind, this.enemyPan(e), true)
          }
          if (e.phase >= 1) this.releaseCorpse(e)
        }
        continue
      }
      const pan = this.enemyPan(e)
      if (e.wakeSound && !frozen) { this.sound.enemyWake(e.kind, pan); e.wakeSound = false }
      if (e.charge) this.sound.enemyLoad(e.kind, pan, e.beat.red)
      if (!frozen && e.kind === 'beast' && e.feint > .8 && this.stepCount % 37 === e.id % 37)
        this.sound.enemyWake(e.kind, pan)
      if (e.stepSound && e.pos.distanceToSquared(p.pos) < 18 ** 2) {
        this.sound.enemyFoot(e.kind, pan)
        if (e.kind === 'guardian') this.effects.dust(e.pos, 5, 0.67)
      }
      if (e.phaseBurst) {
        this.effects.shock(e.pos, 4.5, 0xff9b68)
        this.effects.burst(mid.copy(e.pos).addScaledVector(up, 1.1), 32, 1.58, true)
        this.sound.windSlash()
        this.emit('boss-phase-two', e.id)
      }
      if (e.flash) {
        if (e.beat.danger) {
          this.sound.danger(pan)
          this.emit('danger-cue', e.id)
        } else {
          e.whiteAt = this.elapsed
          this.sound.cue(e.kind, pan, e.beat.red)
          this.emit('cue', e.id)
        }
      }
      if (e.pos.distanceToSquared(p.pos) < 32 ** 2)
        this.effects.shadow(e.id, e.pos, height(e.pos.x, e.pos.z), e.spec.r * 3)
      else this.effects.hideShadow(e.id)
      if (e.shot) this.launchCrescent(e)
      if (e.kind === 'duelist' && e.second && e.rig.exposed && e.pos.distanceToSquared(p.pos) < 24 ** 2 &&
          !frozen && this.stepCount % 11 === 0)
        this.effects.dust(e.rig.tip, 2, .23, 0xc85e50)
      if (e.beat.style === 'drag' && e.state === 'windup' && e.timer > .22 && this.stepCount % 9 === 0)
        this.effects.burst(e.rig.tip, 3, .43, true)
      if (e.contactNear(world * 1.08) &&
          (e.beat.style === 'stomp' || e.beat.style === 'hammer')) {
        this.effects.shock(e.pos, e.beat.reach + 0.3, 0xdca15f)
        this.sound.enemyFoot(e.kind, pan, true)
      }
      if (e.active && !frozen && this.stop <= 0) {
        const vaulted = e.beat.danger && !p.grounded && p.pos.y - height(p.pos.x, p.pos.z) > 0.44
        if (this.couldHit(e, vaulted)) this.enemyContact(e, undefined, vaulted)
      }
      let cue = e.secondsToCue
      if (e.rangedBeat && Number.isFinite(cue)) {
        const approach = this.crescentImpact(e) - TUNE.combat.whiteLead
        if (approach <= 0 && e.announceCue()) {
          e.whiteAt = this.elapsed
          this.sound.cue(e.kind, pan, !e.ranged)
          this.emit(e.kind === 'wisp' ? 'wind-arrow-cue' : 'crescent-cue', e.id)
        }
        cue = e.cueShown ? approach : Math.max(TUNE.step, Math.min(cue, approach))
      }
      if (world > 0 && e.state === 'swing' && !e.rangedBeat && !e.radial && e.kind !== 'beast' &&
          e.phase < .77 && e.pos.distanceToSquared(p.pos) < 18 ** 2)
        this.effects.trails.add(e.rig.base, e.rig.tip, -e.id, e.beat.red ? 2 : 0,
          e.beat.red ? 'ember' : e.kind === 'duelist' ? 'jade' : 'default')
      if (e.beat.danger && Number.isFinite(cue)) {
        const progress = 1 - clamp(e.secondsToImpact / (e.beat.wind + e.beat.swing * e.beat.contact), 0, 1)
        this.effects.signals.danger(e.id, e.pos, progress, e.radial ? e.beat.reach : e.spec.r + 0.83)
      } else this.effects.warn(e.id, e.rig.base, e.rig.tip, cue, e.cueShown, e.beat.red)
      if (this.mode !== 'play') break
    }
    this.advanceCrescents(world)
    if (!frozen && this.defense.breathe(h)) {
      this.hp = Math.min(TUNE.health, this.hp + duelRules.heal)
      this.effects.signals.impact(this.physics.pos, up, 1)
      this.emit('breathe-heal')
      if (!this.practice) this.onCheckpointChange()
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
    if (this.autoInsight && this.elapsed >= this.insightReadyAt && this.canChooseTechnique && this.insightSafe)
      this.openInsight()
  }
}
