import { Vector3, Object3D, Quaternion } from 'three'

import { Physics } from '../core/physics'
import { AIR_IAI_STAGE, TUNE, WIND_SLASH_STAGE, clamp, deltaAngle, damp } from '../core/config'
import { Input } from '../core/input'
import { Rig } from '../actors/rig'
import { sheathFocus } from '../actors/scabbard'
import { Enemy, foes, type EnemyKind } from '../actors/enemy'
import { track } from '../world/terrain'
import type { WorldMapModule } from '../maps/types'
import type { FaunaPulse } from '../world/fauna'
import { Sword, swordContact, windSlashHit } from './combat'
import { ContactFeedback, impactProfiles, type ImpactKind } from './impact'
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
import { WindGauge, windTune, type WindArt } from './wind-arts'
import { WindMoves, inReleaseFan } from './wind-moves'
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
  wind?: boolean
  feedback?: boolean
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
  parryReturn: number
  warned: boolean
  whiteAt: number
  arrow: boolean
  byWindArt: boolean
  trace: Float32Array
  tracePoints: number
  rewind: number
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

const windSweep = { a0: new Vector3(), b0: new Vector3(), a1: new Vector3(), b1: new Vector3() }
const windImpact: Strike = { point: skillPoint, sweep: windSweep, stage: 2, wind: true }
const dashSweep = { a0: new Vector3(), b0: new Vector3(), a1: new Vector3(), b1: new Vector3() }
const chainFrom = new Vector3(), chainTo = new Vector3()
const ultimateRibbons = [-.065, .052, 0] as const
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
  readonly contactFeedback = new ContactFeedback()
  rewardTime = 0
  rewardWind = 0
  rewardHealth = 0
  rewardFinish = false
  private artBuffer: WindArt | null = null
  private artBufferLeft = 0
  private castGuardLeft = 0
  private assistLeft = 0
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
  readonly wind = new WindGauge()
  private readonly windMoves: WindMoves
  private mapCut = -1
  private readonly mapCutDirection = new Vector3()
  private cast = {
    id: null as WindArt | null, time: 0, released: false, enhanced: false, resonant: false, facing: 0,
    origin: new Vector3(), seen: new Set<number>(), ghosts: 0,
  }
  private pursuitFollow = 0
  private pursuitTarget: Enemy | null = null
  private pursuitRising = false
  private pursuitJump = 0
  private pursuitDive = 0
  private aerialPending = false
  private aerialLeftGround = false
  private aerialAge = 0
  readonly windChargeCenter = new Vector3()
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
  private waves: { arc: GroundArc; vacuum: number }[] = []
  private echoes: { origin: Vector3; time: number; facing: number; radius: number; damage: number; gathered: boolean }[] = []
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
    return this.map?.name ?? (this.practice ? '防反试炼' : camps[this.region].name)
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
  windDodgeBonus = false
  private dodgeCooldown = 0
  private dodgeBuffer = 0
  private backstep = false
  private dodgeDirection = new Vector3()
  private dodgeOrigin = new Vector3()
  private dodgeFacing = 0
  private dodgedPrecisely = false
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
  onFaunaPulse?: (kind: FaunaPulse, at: Readonly<Vector3>, facing: number) => void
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
      this.dodgeTime === 0 && this.stop === 0 && this.cast.id === null && !this.aerialPending && this.defeats.size === 0 &&
      this.defense.breathing === 0 && this.defense.broken === 0
  }
  get insightChoices() { return this.growth.choices(this.seed) }
  get trialAccuracy() {
    return this.trialAttempts > 0 ? Math.round(this.parries / this.trialAttempts * 100) : null
  }
  get learnedWindSlash() {
    return this.growth.owned.has('wind-slash')
  }
  get openingPhase(): 'parry' | 'followup' | 'travel' | null {
    if (this.map) return null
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
      this.defense.breathing === 0 && this.defense.broken === 0 &&
      this.cast.id === null && this.dodgeTime === 0 &&
      this.slow > TUNE.combat.filmSlowThreshold &&
      this.sword.canCounter
    )
  }

  private get canStartWindArt() {
    return this.mode === 'play' && !this.deathTime && !this.ending && !this.cast.id &&
      !this.dodgeTime && !this.defense.breathing && !this.defense.broken && this.sword.canArt
  }

  get windHud() {
    const finisher = this.finishTarget
    const window = finisher ? Math.max(.01, 1 - finisher.phase) : 0
    return this.wind.snapshot(this.growth.level, this.canStartWindArt, Math.max(window, this.parryWindowProgress), this.canParryPursuit)
  }

  get canParryPursuit() { return this.canWindSlash && this.growth.learned.has('stillwater') }

  get pursuitPrompt() {
    return this.pursuitRising ? 'dive' : this.pursuitFollow > 0 ? 'rise' : null
  }

  get parryWindowProgress() {
    return this.canWindSlash ? Math.min(this.slow / TUNE.combat.slowDuration,
      this.sword.counterLeft / TUNE.combat.counterGrace) : 0
  }

  get windCharge() {
    return this.cast.id === 'release' && !this.cast.released
      ? clamp(this.cast.time / windTune.release.charge, 0, 1) : 0
  }

  private get wardRank() { return this.wind.pips >= 2 ? this.growth.rank('ward') : 0 }
  get attackTokens() { return this.director }
  get finishTarget() {
    if (!this.sword.canArt || this.cast.id || this.dodgeTime > 0 || this.defense.breathing > 0 ||
        this.defense.broken > 0 || this.deathTime > 0 || this.ending > 0) return null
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
    readonly map?: WorldMapModule,
  ) {
    this.windMoves = new WindMoves(physics.height)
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
    this.windMoves.clear()
    this.mapCut = -1
    this.cast.id = null
    this.pursuitFollow = 0
    this.pursuitTarget = null
    this.pursuitRising = this.aerialPending = this.aerialLeftGround = false
    this.pursuitJump = this.pursuitDive = this.aerialAge = 0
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
    practice = practice && !this.map
    const saved = practice || this.map ? undefined : options.checkpoint
    this.practice = practice
    this.seed = saved?.seed ?? seed
    this.resetField()
    this.defeated.clear()
    this.completed = saved?.completed ?? false
    this.defense.reset(saved?.breath)
    this.dodgeSlow = this.timingLeft = this.finisherFocus = 0
    this.contactFeedback.clear()
    this.rewardTime = this.rewardWind = this.rewardHealth = 0
    this.rewardFinish = false
    this.artBuffer = null
    this.artBufferLeft = this.castGuardLeft = this.assistLeft = 0
    this.pressedAt = this.lastImpactAt = this.lastJumpAt = -Infinity
    this.timingText = ''
    this.duelArena = false
    this.groveReward = false
    this.growth.restore(saved?.totalXp ?? 0, saved?.techniques)
    this.wind.restore(saved?.wind)
    this.swordIntent = this.strideMeters = this.trialAttempts = this.trialStreak = this.trialGlow = 0
    this.autoInsight = true
    this.insightReadyAt = saved ? saved.elapsed + 0.6 : 0
    this.stroke = freshStroke()

    this.uid = 0
    this.ending = this.xpNotice = this.lastXP = this.lastXPBonus = 0
    this.lastKill = -99
    this.fieldCount = this.map ? 0 : practice ? 1 : totalFoes
    this.region = 0
    this.applyTechniques()

    this.lastFace = Math.PI
    this.physics.crowd = this.enemies
    this.events = []
    this.lastHitAt = -Infinity
    this.hitProtection = this.dodgeBuffer = this.dodgeNotice = 0
    this.backstep = this.windDodgeBonus = false
    this.hitDirection.set(0, 0, 0)
    this.guardFeedback = null
    this.windSlashDamage = 0
    this.windSlashExecuted = false
    this.guardFeedbackTime = this.dodgeTime = this.dodgeCooldown = 0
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
    const spawn = this.map?.getSpawn()
    if (spawn) this.physics.reset(spawn.at[0], spawn.at[2], spawn.at[1])
    else this.physics.reset(0, 5)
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
    if (spawn) {
      const facing = Math.atan2(spawn.look[0] - spawn.at[0], spawn.look[1] - spawn.at[2])
      this.physics.facing = this.lastFace = facing
      this.input.yaw = deltaAngle(0, facing + Math.PI)
      this.input.pitch = spawn.camera?.pitch ?? TUNE.camera.pitch
    }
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
    else if (!this.map) for (const {camp, post: [kind, x, z, patrol]} of fixedPosts) {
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
    if (this.map || !options.opening || !this.flow.opening('play')) this.setMode('play')
  }
  private rememberSafePosition() {
    const { pos, grounded } = this.physics
    if (!grounded || Math.abs(pos.x) > 88.7 || Math.abs(pos.z) > 88.7 ||
        Math.abs(pos.y - this.physics.height(pos.x, pos.z)) > 0.16 ||
        !this.physics.freeSpawn(pos.x, pos.z) ||
        this.enemies.some((enemy) => enemy.hp > 0 && enemy.pos.distanceToSquared(pos) < (enemy.spec.r + 0.7) ** 2)) return
    this.safePosition.copy(pos)
  }

  checkpoint(): JourneySave | null {
    if (this.map || this.practice || this.hp <= 0) return null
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
      techniques: [...this.growth.selections],
      wind: this.wind.save(),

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
    if (this.map) return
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
    if (strike.wind) {
      this.effects.wind.particles(strike.point, this.physics.facing, died ? 1.7 : .7,
        strike.tone === 'ember' ? 'gold' : 'leaves')
      if (died) {
        e.windDefeat = true
        if (execute) this.releaseWindDefeat(e)
      }
    } else if (died) this.prepareDefeat(e, strike, force, vec, execute)
    else {
      this.effects.dust(e.pos, e.kind === 'guardian' ? 6 : 9, e.kind === 'guardian' ? 0.74 : 0.95)
      if (e.kind === 'guardian' && force < 6) this.effects.burst(strike.point, 13, 0.78, true)
    }
    mid.copy(e.pos)
    mid.y += e.spec.h * 0.58
    if (!strike.wind && !strike.feedback) this.effects.slashContact(
      strike.point,
      strike.sweep.b0,
      strike.sweep.b1,
      strike.stage ?? this.sword.stage,
      execute,
      strike.tone,
    )
    this.hits++
    this.emit('hit', e.id)
    if (died) {
      const windBefore = this.wind.energy, healthBefore = this.hp
      this.wind.gain(windTune.kill)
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
      this.rememberReward(healthBefore, windBefore, execute)
      if (!this.practice && e.camp >= 0) this.onCheckpointChange()
    }
  }
  private releaseWindDefeat(e: Enemy) {
    e.released = true
    e.rig.root.visible = false
    this.effects.remove(e.id)
    this.effects.wind.particles(e.pos, e.face, 1.8, e.kind === 'guardian' ? 'gold' : 'leaves')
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

  private playContact(kind: ImpactKind, point: Vector3, direction: Vector3, enemy: Enemy) {
    if (!this.contactFeedback.begin(kind, point, direction)) {
      if (!(kind === 'break' && this.contactFeedback.kind === 'parry'))
        this.effects.signals.impact(point, direction, 4)
      return
    }
    this.effects.signals.weaponImpact(point, direction, kind)
    this.stop = Math.max(this.stop, impactProfiles[kind].stop)
    this.sound.contact(kind, this.enemyPan(enemy))
  }

  private rememberReward(healthBefore: number, windBefore: number, finisher: boolean) {
    if (this.rewardTime < 1.05) {
      this.rewardHealth = this.rewardWind = 0
      this.rewardFinish = false
    }
    this.rewardHealth += this.hp - healthBefore
    this.rewardWind += this.wind.energy - windBefore
    this.rewardFinish ||= finisher
    this.rewardTime = 1.45
  }

  private rewardFinisher(e: Enemy) {
    const healthBefore = this.hp, windBefore = this.wind.energy
    this.finisherFocus = .42
    this.hp = Math.min(TUNE.health, this.hp + duelRules.finisherHeal)
    this.defense.gainWind(duelRules.windPerFinisher)
    this.wind.gain(duelRules.finisherArtWind)
    this.rememberReward(healthBefore, windBefore, true)
    this.effects.absorb(e.pos, 5, true)
    this.emit('riposte-finisher', e.id)
    if (!this.practice) this.onCheckpointChange()
  }

  private bladeHit(e: Enemy, sweep: Sweep, cut: ContactPlane | undefined) {
    const s = this.sword, stroke = this.stroke, spec = s.spec
    if (!('damage' in spec)) return
    const riposte = s.stage === 3
    const point = cut?.point ?? contact
    if (this.practice && !this.learnedWindSlash) {
      this.effects.whiteSparks(point, 10)
      this.sound.guard()
      this.stop = Math.max(this.stop, 0.028)
      return
    }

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
      if ((s.stage <= 2 || s.iai && !this.aerialPending) && !this.pursuitRising)
        this.wind.gain(s.stage === 2 ? windTune.finisher : windTune.light)
    }

    const pierces = stroke.resonant || stroke.cloudbreak
    if (stroke.resonant || (stroke.cloudbreak && e.armored)) {
      if (e.break(undefined, true)) this.onPostureBreak(e)
    }
    const finishing = this.finisherStrike === e && e.canFinish
    if (finishing) e.consumeFinish()
    const damage = finishing ? Math.max(e.spec.hp * .37, spec.damage * 1.65) * (stroke.resonant ? 2 : 1)
      : spec.damage *
      (stroke.chargingStride ? techniqueTune.strideDamage : 1) *
      (stroke.resonant ? 2 : 1) *
      (stroke.cloudbreak ? techniqueTune.cloudbreakDamage : 1) *
      (e.armored && !pierces ? 0.62 : 1)
    const heavy = riposte || s.stage === 2 || pierces || stroke.chargingStride
    const vacuum = s.stage === 2 ? this.growth.rank('vacuum') : 0
    this.hero.motion.contact(s.stage)
    impactDir.subVectors(sweep.b1, sweep.b0).normalize()
    this.hitDirection.copy(impactDir)
    const execution = finishing && e !== this.trialEnemy && Math.round(damage) >= e.hp
    this.damage(e, damage, stroke.chargingStride ? 13 : heavy ? 8 : 3, {
      sweep, cut, point, tone: finishing ? 'ember' : this.strokeTone, technical: riposte || s.iai, feedback: true,
    }, execution)
    const posture = s.stage === 2 ? .31 * (1 + vacuum) : riposte ? .22
      : stroke.chargingStride ? .25 : s.iai ? .17 : .10
    const broke = this.strainEnemy(e, posture)
    if (this.pursuitRising && e.hp > 0 && e.spec.rank === 'normal') {
      e.liftByWind()
      this.effects.wind.rise(e.pos, this.physics.facing)
      this.emit('pursuit-lift', e.id)
    }
    if (finishing) this.rewardFinisher(e)
    if (execution) this.emit('execute', e.id)
    if (!broke || finishing) {
      const kind = finishing ? 'execute' : s.iai ? 'iai' : heavy ? 'heavy' : e.hp <= 0 ? 'kill' : 'light'
      this.playContact(kind, point, this.hitDirection, e)
    }
    if (riposte) {
      this.slow = Math.min(this.slow, TUNE.combat.riposteHitRelease)
      this.emit('riposte-hit', e.id)
      this.riposteTechniques(e, stroke)
    } else if (s.stage === 2) this.linkStrike(e, stroke)
  }

  private riposteTechniques(e: Enemy, stroke: TechniqueStroke) {
    if (e.camp === 0 && e.id === 1) this.openingReleased = true
    if (!stroke.undertow && this.growth.learned.has('undertow')) {
      stroke.undertow = true
      const tuning = techniqueTune.undertow
      const radius = stroke.resonant ? tuning.resonantRadius : tuning.radius
      const damage = stroke.resonant ? tuning.resonantDamage : tuning.damage
      const origin = this.cast.enhanced && this.cast.id === 'slash' ? e.pos : this.physics.pos
      this.effects.techniques.ring(origin, radius, 'ember')
      if (stroke.resonant) this.effects.wind.shockwave(origin, radius, true)
      this.radialTechnique(origin, radius, damage, 'ember', e)
      this.emit('undertow', e.id)
    }
    this.linkStrike(e, stroke)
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
      if (e === exclude || e.state === 'dead' || !this.inWindRadius(e, origin, radius, 1.9)) continue
      this.auxiliaryHit(e, origin, damage, 9, tone)
    }
  }

  private linkStrike(target: Enemy, stroke: TechniqueStroke) {
    if (stroke.chained || !this.growth.learned.has('chainstar')) return
    stroke.chained = true
    const chain = techniqueTune.chain
    let source = target
    for (let hop = 0; hop < chain.limit; hop++) {
      let next: Enemy | null = null, nearest = chain.range ** 2
      for (const e of this.enemies) {
        if (e === target || e === source || e.state === 'dead') continue
        const distance = e.pos.distanceToSquared(source.pos)
        if (distance > nearest || (distance === nearest && next && e.id > next.id) ||
            !this.inWindRadius(e, source.pos, chain.range, 3)) continue
        next = e
        nearest = distance
      }
      if (!next) break
      chainFrom.copy(source.pos).y += source.spec.h * .53
      chainTo.copy(next.pos).y += next.spec.h * .53
      this.effects.techniques.chain(chainFrom, chainTo)
      this.auxiliaryHit(next, source.pos, chain.damage, 4, 'jade')
      this.emit('chainstar', next.id)
      source = next
    }
  }

  private tickTechniques(real: number, world: number) {
    for (let i = this.echoes.length - 1; i >= 0; i--) {
      const echo = this.echoes[i]
      echo.time -= real
      if (echo.time > 0) continue
      this.effects.techniques.ring(echo.origin, echo.radius, 'jade')
      this.effects.wind.echo(echo.origin, echo.facing, echo.radius, echo.gathered)
      this.sound.windSlash()
      this.radialTechnique(echo.origin, echo.radius, echo.damage, 'jade')
      this.emit('afterimage-hit')
      this.echoes.splice(i, 1)
    }
    if (world === 0) return
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const { arc, vacuum } = this.waves[i]
      arc.advance(world)
      this.effects.techniques.whitewake(arc, arc.facing, vacuum > 0)
      for (const e of this.enemies) {
        if (e.state === 'dead' || arc.hits.has(e.id)) continue
        const sweep = arc.contact(e.pos, e.spec.r, e.spec.h, contact)
        if (!sweep) continue
        arc.hits.add(e.id)
        if (vacuum) {
          this.strainEnemy(e, .43 * vacuum)
          this.emit('vacuum-hit', e.id)
        }
        this.damage(e, (techniqueTune.wave.damage + 6 * vacuum) * (e.armored ? .62 : 1), 5.5, {
          sweep, point: contact, tone: 'jade', stage: 2,
        }, false)
        this.emit('whitewake-hit', e.id)
        this.linkStrike(e, arc.stroke)
      }
      if (arc.ended) this.waves.splice(i, 1)
    }
  }
  private beginWindArt(id: WindArt, mx: number, mz: number) {
    const postureTarget = id === 'slash' && this.canStartWindArt ? this.finishTarget : null
    const enhanced = id === 'slash' && (this.canWindSlash || !!postureTarget)
    const parryPursuit = id === 'pursuit' && this.canParryPursuit
    if ((!enhanced && !parryPursuit && !this.canStartWindArt) || !this.wind.spend(id, this.growth.level, enhanced)) return false
    const cast = this.cast, p = this.physics, s = this.sword, carry = this.hero.carry
    this.finisherStrike = null
    cast.id = id
    cast.time = cast.ghosts = 0
    cast.released = false
    cast.enhanced = enhanced
    cast.resonant = id === 'pursuit' && this.swordIntent >= 2 && this.growth.learned.has('resonance')
    cast.origin.copy(p.pos)
    cast.seen.clear()
    const moving = Math.abs(mx) + Math.abs(mz) > .01
    cast.facing = this.input.firstPerson ? this.input.yaw + Math.PI : moving ? Math.atan2(mx, mz) : p.facing
    if (!enhanced && this.lock.target && this.clearPath(this.lock.target)) cast.facing = this.angleTo(this.lock.target)
    if (id === 'pursuit' || enhanced) {
      let gap: number = enhanced ? 6.4 ** 2 : windTune.pursuit.distance ** 2
      const parryTarget = enhanced || parryPursuit
      let lock: Enemy | null = null
      for (const enemy of this.enemies) {
        const distance = enemy.pos.distanceToSquared(p.pos)
        if (enemy.state === 'dead' || distance > gap ||
          (parryTarget ? enemy !== (postureTarget ?? this.target) : Math.abs(deltaAngle(cast.facing, this.angleTo(enemy))) > .31) ||
          !this.clearPath(enemy)) continue
        lock = enemy
        gap = distance
      }
      if (lock) cast.facing = this.angleTo(lock)
    }
    p.facing = cast.facing
    p.vel.x = p.vel.z = 0
    this.pursuitFollow = this.pursuitJump = this.pursuitDive = 0
    this.pursuitTarget = null
    this.dodgeBuffer = 0
    if (id !== 'pursuit') this.input.strike = 0
    s.windStep()
    s.buffer = 0
    if (enhanced || parryPursuit) {
      this.counters++
      s.counterLeft = this.stop = this.slow = this.film = this.guardFX = 0
      this.contactFeedback.clear()
      this.effects.releaseParryEffects()
    }
    if (id === 'release') {
      if (carry.sheath(false, false)) carry.duration = .26
      if (carry.state !== 'sheathed') carry.duration = Math.min(carry.duration, .26)
      this.windChargeCenter.copy(p.pos).y += .9
      this.effects.wind.charge(this.windChargeCenter, .01, p.pos, cast.facing)
      this.sound.windInhale()
    } else {
      carry.draw('attack')
    }
    if (id === 'slash') {
      this.windSlashDamage = this.windSlashNotice = 0
      this.windSlashExecuted = false
      this.sound.metal('flick')
      s.cut(WIND_SLASH_STAGE)
      if (enhanced) {
        this.emit('wind-slash-enhanced')
        this.fireWindArtSlash(postureTarget?.id)
      }
    } else if (id === 'pursuit') {
      this.effects.wind.pursue(p.pos, cast.facing, windTune.pursuit.duration, cast.resonant)
      this.effects.wind.ghost(p.pos, cast.facing)
      this.sound.windStep()
      if (parryPursuit) this.emit('parry-pursuit')
    } else if (id === 'repulse') {
      s.cut(2)
      this.repulseWind()
    }
    this.emit('wind-cast-' + id)
    this.onCheckpointChange()
    return true
  }

  private fireWindArtSlash(finisherId = 0) {
    const cast = this.cast, p = this.physics, enhanced = cast.enhanced
    cast.released = true
    const main = this.windMoves.front('slash', p.pos, cast.facing, enhanced)
    main.finisherId = finisherId
    main.arc.stroke.landed = main.arc.stroke.chained = false
    main.arc.stroke.undertow = false
    main.arc.stroke.resonant = enhanced && this.swordIntent >= 2
    main.arc.stroke.chargingStride = this.strideReady
    const pierce = this.growth.rank('piercing')
    if (pierce) {
      this.windMoves.front('piercing', p.pos, cast.facing, enhanced, pierce)
      this.emit('piercing')
    }
    this.effects.wind.particles(p.pos, cast.facing, enhanced ? 5.6 : 3.4, enhanced ? 'gold' : 'slash')
    if (enhanced) {
      this.effects.wind.sever(p.pos, cast.facing, true)
      this.sound.windTear()
    } else this.sound.windSlash()
    this.pulse = Math.max(this.pulse, enhanced ? .48 : .32)
    this.emit('wind-slash')
  }

  private windPath(origin: Vector3, target: Vector3) {
    windSight.copy(origin).y += .95
    windDirection.subVectors(target, windSight)
    const length = windDirection.length()
    return length < .02 || !this.physics.sceneryBlocked(windSight, windDirection.divideScalar(length), length)
  }

  private windHit(e: Enemy, origin: Vector3, damage: number, force: number,
    warm = false, technical = false, execute = false, sweep = windSweep, point = skillPoint) {
    if (this.practice && !this.learnedWindSlash) return
    if (sweep === windSweep) {
      skillPoint.copy(e.pos).y += e.spec.h * .52
      skillDirection.set(e.pos.x - origin.x, 0, e.pos.z - origin.z).normalize()
      if (skillDirection.lengthSq() < .01) skillDirection.set(Math.sin(this.cast.facing), 0, Math.cos(this.cast.facing))
      const sideX = -skillDirection.z * (e.spec.r + .23), sideZ = skillDirection.x * (e.spec.r + .23)
      sweep.a1.copy(skillPoint).addScaledVector(skillDirection, .37)
      sweep.b1.copy(sweep.a1)
      sweep.a1.x -= sideX
      sweep.a1.z -= sideZ
      sweep.b1.x += sideX
      sweep.b1.z += sideZ
      sweep.a0.copy(sweep.a1).addScaledVector(skillDirection, -.74)
      sweep.b0.copy(sweep.b1).addScaledVector(skillDirection, -.74)
    }
    windImpact.point = point
    windImpact.origin = origin
    windImpact.sweep = sweep
    windImpact.tone = warm ? 'ember' : 'jade'
    windImpact.technical = technical
    this.damage(e, damage, force, windImpact, execute)
  }

  private advanceWindFronts(world: number) {
    for (const front of this.windMoves.fronts) {
      if (!front.active) continue
      const { arc, kind, enhanced, rank } = front
      arc.advance(world)
      this.effects.wind.front(front)
      if (kind !== 'release') {
        for (const enemy of this.enemies) {
          if (enemy.state === 'dead' || arc.hits.has(enemy.id)) continue
          const sweep = arc.contact(enemy.pos, enemy.spec.r, enemy.spec.h, contact)
          if (!sweep || !this.windPath(arc.origin, contact)) continue
          arc.hits.add(enemy.id)
          if (kind === 'slash') {
            if (this.practice && !this.learnedWindSlash) continue
            const { stroke } = arc
            const result = windSlashHit(enemy.hp, enemy.spec.hp, enemy.spec.rank)
            const finishing = front.finisherId === enemy.id && enemy.canFinish
            const finishingDamage = Math.max(enemy.spec.hp * .37, result.damage * 2.4) * (stroke.resonant ? 2 : 1)
            const execute = enemy !== this.trialEnemy && (finishing ? Math.round(finishingDamage) >= enemy.hp : enhanced && result.execute)
            const damage = finishing ? finishingDamage : execute ? result.damage : TUNE.combat.windSlash.damageByRank[enemy.spec.rank] *
              (enhanced ? windTune.slash.enhancedDamage : 1) *
              (stroke.resonant ? 2 : 1) * (stroke.chargingStride ? techniqueTune.strideDamage : 1)
            const before = enemy.hp
            if (finishing) enemy.consumeFinish()
            else if (stroke.resonant || enemy.kind === 'guardian') {
              if (enemy.break(undefined, true)) this.onPostureBreak(enemy)
            } else this.strainEnemy(enemy, enhanced ? .75 : .56)
            this.windHit(enemy, arc.origin, damage, enhanced || stroke.chargingStride ? 13 : 10,
              enhanced || stroke.resonant, enhanced, execute, sweep, contact)
            if (enemy.hp === before) continue
            this.windSlashDamage += before - enemy.hp
            this.windSlashNotice = .82
            this.windSlashExecuted ||= execute
            if (finishing || execute) this.rewardFinisher(enemy)
            if (!stroke.landed) {
              if (stroke.resonant) {
                this.swordIntent = 0
                this.emit('resonance', enemy.id)
              }
              if (stroke.chargingStride) {
                this.strideMeters = 0
                this.emit('stride', enemy.id)
              }
              if (enhanced) this.riposteTechniques(enemy, stroke)
              skillDirection.set(Math.sin(arc.facing), 0, Math.cos(arc.facing))
              if (!finishing && !execute) this.playContact(enhanced ? 'iai' : 'heavy', contact, skillDirection, enemy)
              stroke.landed = true
            }
            if (finishing || execute) {
              skillDirection.set(Math.sin(arc.facing), 0, Math.cos(arc.facing))
              this.playContact('execute', contact, skillDirection, enemy)
              if (execute) this.emit('execute', enemy.id)
            }
          } else {
            const pierce = kind === 'piercing'
            const damage = pierce ? windTune.piercing.damage * (rank > 1 ? 1.5 : 1) : 10 + 4 * rank
            this.strainEnemy(enemy, (pierce ? .24 : .43) * rank)
            this.windHit(enemy, arc.origin, damage * (enemy.armored && !pierce ? .62 : 1), pierce ? 5.8 : 4,
              enhanced, false, false, sweep, contact)
            this.emit(kind + '-hit', enemy.id)
            if (front.combo) this.linkStrike(enemy, front.combo)
          }
        }
      }
      if (arc.ended) front.active = false
    }
  }

  private repulseWind() {
    const p = this.physics.pos, { radius, damage } = windTune.repulse
    this.effects.wind.shockwave(p, radius)
    if (!this.practice) this.onFaunaPulse?.('repulse', p, this.cast.facing)
    this.effects.wind.particles(p, this.cast.facing, radius, 'leaves')
    this.sound.windBurst()
    this.pulse = Math.max(this.pulse, .3)
    for (const e of this.enemies) {
      if (e.state === 'dead' || !this.inWindRadius(e, p, radius, 1.75)) continue
      const light = e.spec.rank === 'normal'
      this.strainEnemy(e, light ? .65 : .4)
      this.windHit(e, p, damage * (light ? 1 : .8), light ? 14 : 4.15)
    }
    for (const wave of this.crescents) {
      if (wave.reflected || Math.abs(p.y + .73 - wave.pos.y) > 2.15 ||
        Math.hypot(wave.pos.x - p.x, wave.pos.z - p.z) > radius || !this.windPath(p, wave.pos)) continue
      wave.reflected = true
      wave.byWindArt = true
      wave.rewind = wave.tracePoints - 1
      wave.life = 1.9
      this.effects.signals.reflect(wave.mesh)
      this.effects.remove(-wave.owner.id)
      this.effects.wind.particles(wave.pos, this.cast.facing, 1.15, 'gold')
      this.effects.wind.reflect(wave.pos, Math.atan2(-wave.dir.x, -wave.dir.z))
      this.emit('wind-reflect', wave.owner.id)
    }
  }

  private inWindRadius(e: Enemy, origin: Vector3, radius: number, maxHeight: number) {
    if (Math.hypot(e.pos.x - origin.x, e.pos.z - origin.z) > radius || Math.abs(e.pos.y - origin.y) > maxHeight) return false
    skillPoint.copy(e.pos).y += e.spec.h * .5
    return this.windPath(origin, skillPoint)
  }

  private releaseWind(detonate: boolean) {
    const cast = this.cast, spec = windTune.release
    if (detonate) {
      this.effects.wind.detonate(cast.origin, cast.facing)
      this.sound.windBurst(true)
      if (!this.practice && this.onFaunaPulse) {
        skillDirection.set(Math.sin(cast.facing), 0, Math.cos(cast.facing))
        skillPoint.copy(cast.origin).addScaledVector(skillDirection, 6)
        skillPoint.y = this.physics.height(skillPoint.x, skillPoint.z)
        this.onFaunaPulse('aftershock', skillPoint, cast.facing)
      }
      this.pulse = Math.max(this.pulse, .8)
      this.stop = Math.max(this.stop, spec.hitstop)
      this.emit('release-detonate')
    } else {
      cast.released = true
      cast.origin.copy(this.physics.pos)
      this.effects.wind.charge(this.windChargeCenter, 0)
      this.hero.carry.draw('attack')
      this.sword.cut(WIND_SLASH_STAGE)
      for (let i = 0; i < ultimateRibbons.length; i++)
        this.windMoves.front('release', cast.origin, cast.facing + ultimateRibbons[i], false, 1, i)
      this.effects.wind.releaseMarks(cast.origin, cast.facing)
      this.effects.wind.particles(cast.origin, cast.facing, 5.9, 'slash')
      this.sound.windTear()
      this.pulse = Math.max(this.pulse, .55)
      if (!this.practice) this.onFaunaPulse?.('release', cast.origin, cast.facing)
      this.emit('release-cut')
    }
    for (const e of this.enemies) {
      if (e.state === 'dead' || !inReleaseFan(cast.origin, cast.facing, e.pos, e.spec.r, this.physics.height)) continue
      skillPoint.copy(e.pos).y += e.spec.h * .55
      if (!this.windPath(cast.origin, skillPoint)) continue
      if (detonate) e.break(undefined, true)
      else this.strainEnemy(e, .38)
      this.windHit(e, cast.origin, detonate ? spec.detonation : spec.damage, detonate ? 12 : 2, true)
    }
  }

  private tickWindCast(dt: number) {
    const cast = this.cast, p = this.physics, s = this.sword
    cast.time += dt
    if (cast.id === 'slash') {
      const windup = cast.enhanced ? 0 : windTune.slash.windup
      if (!cast.released && cast.time + 1e-9 >= windup) this.fireWindArtSlash()
      const phase = cast.released ? .245 + (cast.time - windup) / .26 * .755 : .245 * cast.time / windup
      s.time = clamp(phase, 0, 1) * TUNE.combat.windSlash.duration
      if (cast.time >= windup + .26) this.endWindCast()
    } else if (cast.id === 'pursuit') {
      const { halfWidth, damage, duration, followup, turnStop, turnRange } = windTune.pursuit
      const sx = Math.cos(cast.facing) * halfWidth, sz = -Math.sin(cast.facing) * halfWidth
      dashSweep.a0.copy(p.previous); dashSweep.b0.copy(p.previous)
      dashSweep.a1.copy(p.pos); dashSweep.b1.copy(p.pos)
      dashSweep.a0.x -= sx; dashSweep.a0.z -= sz; dashSweep.b0.x += sx; dashSweep.b0.z += sz
      dashSweep.a1.x -= sx; dashSweep.a1.z -= sz; dashSweep.b1.x += sx; dashSweep.b1.z += sz
      dashSweep.a0.y += .82; dashSweep.b0.y += .82; dashSweep.a1.y += .82; dashSweep.b1.y += .82
      for (const e of this.enemies) {
        if (e.state === 'dead' || cast.seen.has(e.id) || e.pos.distanceToSquared(p.pos) > 7 ||
          !swordContact(dashSweep.a0, dashSweep.b0, dashSweep.a1, dashSweep.b1, e.pos, e.spec.r, e.spec.h, .08, contact) ||
          !this.windPath(p.previous, contact)) continue
        if (this.practice && !this.learnedWindSlash) continue
        const first = cast.seen.size === 0
        cast.seen.add(e.id)
        if (cast.resonant) {
          if (e.break(undefined, true)) this.onPostureBreak(e)
        } else this.strainEnemy(e, .26)
        this.windHit(e, p.previous, damage * (cast.resonant ? 2 : e.armored ? .72 : 1),
          e.spec.rank === 'normal' ? 6.2 : 4.4, cast.resonant, true, false, dashSweep, contact)
        if (first && this.growth.learned.has('resonance')) {
          this.swordIntent = cast.resonant ? 0 : Math.min(2, this.swordIntent + 1)
          if (cast.resonant) this.emit('resonance', e.id)
        }
        this.emit('pursuit-hit', e.id)
      }
      this.effects.wind.followPursuit(p.pos, cast.facing)
      if (cast.ghosts < 2 && cast.time + 1e-9 >= (cast.ghosts + 1) * duration / 3) {
        cast.ghosts++
        this.effects.wind.ghost(p.pos, cast.facing)
      }
      if (cast.time + 1e-9 >= duration) {
        let nearest = turnRange ** 2
        for (const e of this.enemies) {
          const distance = e.pos.distanceToSquared(p.pos)
          if (!cast.seen.has(e.id) || e.hp <= 0 || distance > nearest || !this.clearPath(e)) continue
          this.pursuitTarget = e
          nearest = distance
        }
        if (this.pursuitTarget) p.facing = this.angleTo(this.pursuitTarget)
        if (this.hero.carry.sheath(false, false)) this.hero.carry.duration = .16
        this.pursuitFollow = followup
        this.stop = Math.max(this.stop, turnStop)
        this.effects.wind.pursuitTrace(cast.origin, p.pos, cast.resonant)
        this.effects.wind.ring(p.pos, 1.65)
        this.sound.metal('seat')
        this.emit('pursuit-ready')
        this.endWindCast()
      }
    } else if (cast.id === 'repulse') {
      s.time = cast.time * TUNE.combat.attacks[2].duration / .33
      if (cast.time >= .33) this.endWindCast()
    } else if (cast.id === 'release') {
      const { charge, aftershock } = windTune.release
      if (!cast.released) {
        const sheath = this.hero.scabbard
        this.windChargeCenter.copy(sheath ? sheath.mouth : p.pos)
        if (!sheath) this.windChargeCenter.y += .9
        this.effects.wind.charge(this.windChargeCenter, Math.min(1, cast.time / charge), p.pos, cast.facing)
        if (cast.time + 1e-9 >= charge) this.releaseWind(false)
      }
      if (cast.released) s.time = (.245 + (cast.time - charge) / .31 * .62) * TUNE.combat.windSlash.duration
      if (cast.time + 1e-9 >= charge + aftershock) {
        this.releaseWind(true)
        this.endWindCast()
      }
    }
  }

  private endWindCast() {
    this.cast.id = null
    this.sword.stage = this.sword.lastStage = -1
    this.sword.time = 0
  }

  private tickWindVortices(world: number) {
    for (const e of this.enemies) e.windSlow = 0
    for (const vortex of this.windMoves.vortices) {
      if (vortex.life <= 0) continue
      vortex.life -= world
      for (const e of this.enemies) {
        if (e.state === 'dead' || !this.inWindRadius(e, vortex.origin, vortex.radius, 1.65)) continue
        skillDirection.subVectors(vortex.origin, e.pos).y = 0
        const distance = skillDirection.length()
        if (distance <= .22) continue
        e.wake()
        e.knock.addScaledVector(skillDirection, Math.min(3, distance) / distance * world * (e.spec.rank === 'normal' ? 11 : 5.6))
        e.windSlow = Math.max(e.windSlow, vortex.rank > 1 ? .53 : .35)
      }
    }
  }

  private landAerialIai() {
    this.aerialPending = this.aerialLeftGround = false
    const p = this.physics.pos, rank = this.growth.rank('swallowfall')
    const spec = windTune.aerial, radius = spec.radius * (1 + spec.expansion * rank)
    this.effects.wind.ring(p, radius, rank > 0)
    this.effects.wind.particles(p, this.physics.facing, radius, rank ? 'gold' : 'leaves')
    if (rank) this.wind.gain(rank * spec.refund)
    for (const e of this.enemies) {
      if (e.state !== 'dead' && this.inWindRadius(e, p, radius, 1.55))
        this.windHit(e, p, spec.damage, 6.1, rank > 0, true)
    }
    this.sound.hit(true)
    this.emit('air-iai-land')
  }

  private cueGuard(feedback: GuardFeedback) {
    this.guardFeedback = feedback
    this.guardFeedbackTime = feedback === 'perfect' ? 0.72 : 1.08
  }
  private enemyPan(e: Enemy) {
    const p = this.physics.pos, yaw = this.input.yaw
    return clamp(((e.pos.x - p.x) * Math.cos(yaw) - (e.pos.z - p.z) * Math.sin(yaw)) / 5, -1, 1)
  }

  private get inPerfectStep() {
    return this.dodgeTime > 0 && TUNE.dodge.duration - this.dodgeTime <= windTune.dodgeWindow
  }

  private perfectWindStep(e: Enemy) {
    if (this.dodgedPrecisely || !this.inPerfectStep) return false
    this.dodgedPrecisely = true
    this.windDodgeBonus = true
    this.wind.gain(windTune.dodge)
    this.dodgeNotice = .62
    this.pulse = Math.max(this.pulse, .18)
    this.effects.wind.ghost(this.dodgeOrigin, this.dodgeFacing, true)
    this.effects.wind.particles(this.dodgeOrigin, this.dodgeFacing, 1.75, 'gold')
    this.sound.nearDodge()
    this.emit('near-dodge', e.id)
    const rank = this.growth.rank('vortex')
    if (rank) {
      const vortex = this.windMoves.vortex(this.dodgeOrigin, rank)
      this.effects.wind.ring(vortex.origin, vortex.radius, false, vortex.life, true)
      this.emit('vortex', e.id)
    }
    if (this.growth.learned.has('afterimage')) {
      this.dodgeCooldown = 0
      const origin = this.dodgeOrigin.clone()
      const spec = techniqueTune.echo
      const time = rank ? spec.vortexDelay : spec.delay
      this.echoes.push({
        origin, time, facing: this.dodgeFacing, gathered: rank > 0,
        radius: rank ? spec.vortexRadius : spec.radius, damage: rank ? spec.vortexDamage : spec.damage,
      })
      this.effects.techniques.ghost(origin, this.dodgeFacing, true, time + .08)
      this.emit('afterimage', e.id)
    }
    return true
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
    this.playContact('break', mid, e.hitDirection, e)
    this.emit('posture-break', e.id)
    this.advanceTrial('break', e)
  }

  private evade(e: Enemy, danger: boolean, vault: boolean) {
    this.emit('dodge', e.id)
    const gainedWind = !vault && this.perfectWindStep(e)
    if (!gainedWind && (this.dodgeNotice === 0 || danger)) {
      this.windDodgeBonus = false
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
    if (this.cast.id === 'pursuit' && this.cast.time <= windTune.pursuit.invulnerable) {
      this.emit('pursuit-evade', e.id)
      return
    }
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
      this.wind.gain(windTune.parry)
      const stillwater = this.growth.rank('stillwater')
      if (stillwater) {
        this.hp = Math.min(TUNE.health, this.hp + windTune.stillwater.heal * stillwater)
        this.wind.resetCooldown('pursuit')
        this.effects.wind.ring(p, 1.3, true, .38)
        this.emit('stillwater', e.id)
      }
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
      this.slow = TUNE.combat.slowDuration
      this.film = Math.max(this.film, .92)
      this.guardFX = TUNE.combat.counterGrace
      this.playContact('parry', contact, impactDir, e)
      this.effects.techniques.bladeAura(this.hero.base, this.hero.tip, 'gold')
      this.cueGuard('perfect')
      this.emit('parry', e.id)
      this.learnWindSlash()
      if (!projectile) e.showParry()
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
    const damage = blocked && !heavy ? 0 :
      Math.round(e.spec.damage * weight * (blocked ? chip : 1) * (1 - this.wardRank * windTune.ward.reduction))
    const superArmor = this.cast.id === 'release' && !this.cast.released
    this.swordIntent = this.trialStreak = 0
    this.hp = Math.max(0, this.hp - damage)
    if (damage > 0) this.taken++
    this.defense.breathing = 0
    this.hero.carry.hurt()
    this.hitDirection.copy(impactDir)
    if (!superArmor && !blocked && e.beat.red) this.physics.repel(e.pos, e.beat.style === 'stomp' ? 6 : 4.5)
    if (!superArmor) this.hero.recoil(impactDir, blocked ? 3 : 8)
    this.hurt = TUNE.combat.damageSpacing
    if (superArmor) {
      this.sound.hurt()
      this.emit('wind-armor', e.id)
    } else if (blocked) {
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
      if (this.cast.id) this.endWindCast()
      this.sword.hit()
      this.input.strike = 0
      this.pursuitFollow = this.pursuitJump = this.pursuitDive = 0
      this.pursuitRising = this.aerialPending = false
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
      this.endWindCast()
      this.effects.wind.charge(this.windChargeCenter, 0)
      this.emit('death')
      this.deathTime = deathDuration
      this.slow = 0.1
      this.pulse = 0.68
    }
  }
  private couldHit(e: Enemy, ground = false, origin = this.physics.pos) {
    const p = ground ? jumpFoot.copy(origin) : origin
    if (ground) p.y = this.physics.height(p.x, p.z)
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
    pos.y = this.physics.height(pos.x, pos.z) + 0.73
    const arrow = e.kind === 'wisp'
    if (arrow) dir.subVectors(this.physics.pos, pos).setY(0).normalize()
    const mesh = this.effects.crescent(arrow)
    if (!mesh) return
    mesh.position.copy(pos)
    mesh.rotation.y = e.face
    const trace = new Float32Array(320)
    trace[0] = pos.x
    trace[1] = pos.z
    this.crescents.push({
      owner: e, mesh, pos, dir, tail: pos.clone(), life: arrow ? 2.45 : 1.45,
      reflected: false, parryReturn: arrow ? 27 : 38, warned: e.cueShown, whiteAt: e.whiteAt, arrow,
      byWindArt: false, trace, tracePoints: 1, rewind: -1,
    })
    this.sound.windSlash()
    this.emit(arrow ? 'wind-arrow' : 'crescent', e.id)
  }
  private moveCrescent(wave: Crescent, travel: number) {
    if (wave.byWindArt) {
      // Walk the recorded route backwards, including the bends in a wind arrow's approach.
      while (wave.rewind >= 0 && travel > 1e-6) {
        const i = wave.rewind * 2
        const dx = wave.trace[i] - wave.pos.x, dz = wave.trace[i + 1] - wave.pos.z
        const distance = Math.hypot(dx, dz)
        if (distance < 1e-5) {
          wave.rewind--
          continue
        }
        wave.dir.set(dx / distance, 0, dz / distance)
        const step = Math.min(travel, distance)
        if (this.physics.sceneryBlocked(wave.pos, wave.dir, step)) return true
        wave.pos.addScaledVector(wave.dir, step)
        wave.pos.y = this.physics.height(wave.pos.x, wave.pos.z) + .74
        travel -= step
        if (step === distance) wave.rewind--
      }
      if (travel <= 1e-6) return false
      // The original launch point can be a step away from a moving shooter.
      wave.dir.subVectors(wave.owner.pos, wave.pos).setY(0).normalize()
    }
    const ended = this.physics.blocked(wave.pos, wave.dir, travel + .045)
    wave.pos.addScaledVector(wave.dir, travel)
    wave.pos.y = this.physics.height(wave.pos.x, wave.pos.z) + .74
    const last = (wave.tracePoints - 1) * 2
    if (!wave.reflected && wave.tracePoints * 2 < wave.trace.length &&
      Math.hypot(wave.pos.x - wave.trace[last], wave.pos.z - wave.trace[last + 1]) >= .16) {
      wave.trace[last + 2] = wave.pos.x
      wave.trace[last + 3] = wave.pos.z
      wave.tracePoints++
    }
    return ended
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
      const ended = this.moveCrescent(wave, travel)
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
        if (wave.byWindArt) {
          this.windHit(owner, wave.pos, wave.parryReturn * 2, 7, true)
          this.effects.wind.reflect(wave.pos, Math.atan2(wave.dir.x, wave.dir.z))
          this.effects.wind.particles(wave.pos, Math.atan2(wave.dir.x, wave.dir.z), 1.6, 'gold')
          this.effects.signals.impact(wave.pos, wave.dir, 1)
          this.sound.hit(true)
          this.emit('wind-reflect-hit', owner.id)
          consumed = true
        } else if (wave.reflected) {
          const along = new Vector3(-wave.dir.z, 0.44, wave.dir.x).multiplyScalar(1.1)
          const back = wave.pos.clone().addScaledVector(wave.dir, -travel - 0.43)
          this.damage(owner, wave.parryReturn, 7, { point: wave.pos, sweep: {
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
      if (!close && !consumed && !wave.reflected && this.inPerfectStep && !this.dodgedPrecisely &&
        Math.hypot(wave.pos.x - this.dodgeOrigin.x, wave.pos.z - this.dodgeOrigin.z) < (wave.arrow ? .64 : crescentReach) &&
        Math.abs(wave.pos.y - this.dodgeOrigin.y - .75) < 1.15 && this.director.impact()) {
        this.evade(owner, false, false)
        consumed = true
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
    if (this.hp >= TUNE.health || !p.grounded || s.stun > 0 || s.stage >= 0 || this.cast.id ||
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
    const i = this.input
    if (i.insight) {
      i.insight = false
      if (this.openInsight()) return
    }
    this.elapsed += h
    const closingStrike = this.contactFeedback.kind === 'execute' &&
      this.contactFeedback.age < .16 && this.contactFeedback.age + h >= .16 && this.deathTime === 0
    this.contactFeedback.tick(h)
    if (closingStrike) this.sound.metal('flick')
    this.rewardTime = Math.max(0, this.rewardTime - h)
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
      i.strike = i.guard = i.jump = i.dodge = 0
      i.windArt = null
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
        this.input.sheath > 0 || this.input.dodge > 0 || this.input.jump > 0 || this.input.windArt !== null))
      this.defense.breathing = 0
    this.safeClock += h
    if (this.safeClock >= 0.25) {
      this.safeClock = 0
      if (!this.map) this.rememberSafePosition()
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
    const [mx, mz] = i.direction()
    const engaged = this.fighting
    this.wind.tick(h, engaged || !!this.cast.id || this.sword.stage >= 0 || this.dodgeTime > 0)
    if (this.stop === 0) {
      this.pursuitFollow = Math.max(0, this.pursuitFollow - h)
      this.pursuitJump = Math.max(0, this.pursuitJump - h)
      this.pursuitDive = Math.max(0, this.pursuitDive - h)
    }
    this.artBufferLeft = Math.max(0, this.artBufferLeft - h)
    this.castGuardLeft = Math.max(0, this.castGuardLeft - h)
    if (i.windArt) {
      this.artBuffer = i.windArt
      this.artBufferLeft = TUNE.combat.skillBuffer
    }
    i.windArt = null
    if (i.guard || i.dodge) this.artBufferLeft = 0
    if (this.cast.id) {
      if (i.guard) this.castGuardLeft = TUNE.combat.skillBuffer
      if (i.dodge) this.dodgeBuffer = TUNE.combat.inputBuffer
      const readyStep = this.dodgeBuffer > 0 && this.dodgeCooldown === 0
      const readyArt = this.artBuffer && this.artBufferLeft > 0 &&
        this.wind.ready(this.artBuffer, this.growth.level, false)
      const slashRecovery = this.cast.id === 'slash' && this.cast.released &&
        this.cast.time >= (this.cast.enhanced ? 0 : windTune.slash.windup) + .12
      const repulseRecovery = this.cast.id === 'repulse' && this.cast.time >= .16
      if ((slashRecovery || repulseRecovery) && !this.defense.broken && !this.sword.stun &&
          (readyStep || this.castGuardLeft > 0 || i.guardHeld || readyArt)) {
        this.endWindCast()
        if (this.castGuardLeft > 0) i.guard = 1
        this.castGuardLeft = 0
        this.emit('wind-cast-cancel')
      }
    } else if (this.castGuardLeft > 0) {
      i.guard = 1
      this.castGuardLeft = 0
    }
    if (this.artBuffer && this.artBufferLeft > 0 && !this.sword.pendingGuard &&
        !i.guard && (!this.dodgeBuffer || this.dodgeCooldown > 0) &&
        (this.canStartWindArt || this.artBuffer === 'slash' && this.canWindSlash ||
          this.artBuffer === 'pursuit' && this.canParryPursuit)) {
      this.beginWindArt(this.artBuffer, mx, mz)
      this.artBufferLeft = 0
    }
    if (!this.artBufferLeft) this.artBuffer = null
    const casting = this.cast.id
    const finishing = this.finishTarget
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
    const s = this.sword,
      p = this.physics,
      oldStage = s.stage,
      guardWasOpen = s.guardLeft > 0,
      learned = this.growth.learned
    const carrying = this.hero.carry
    const pressedStep = !casting && i.dodge > 0
    if (pressedStep) {
      this.dodgeBuffer = TUNE.combat.inputBuffer
      if (carrying.state === 'sheathing') carrying.draw('manual')
    }
    if (!casting && this.dodgeBuffer > 0 && this.dodgeCooldown === 0 && this.dodgeTime === 0 &&
        this.defense.broken === 0 && !breathing && s.canStep)
      this.beginWindStep(mx, mz)
    const dodging = this.dodgeTime > 0
    const linkedRise = this.pursuitRising && s.stage === 1 && !dodging
    if ((casting === 'pursuit' || linkedRise || this.pursuitFollow > 0 && i.strike > 0) && i.jump > 0) {
      this.pursuitJump = windTune.pursuit.linkBuffer
      i.jump = 0
    }
    if (linkedRise && i.takeStrike()) this.pursuitDive = windTune.pursuit.linkBuffer
    const pressedCut = !casting && !dodging && !breathing && !linkedRise && s.buffer === 0 && i.takeStrike()
    const pressedGuard = !casting && !breathing && i.guard > 0 && this.defense.broken === 0
    const canLink = !casting && !dodging && !breathing && !pressedGuard && !i.guardHeld && s.stun === 0
    const rising = canLink && pressedCut && this.pursuitFollow > 0 && s.stage < 0
    const linkedDive = canLink && linkedRise && this.pursuitDive > 0 &&
      (!p.grounded || this.pursuitJump > 0) && (this.stroke.landed || s.phase >= s.spec.close)
    const airCut = canLink && !rising && !s.canCounter && !this.aerialPending &&
      (linkedDive || pressedCut && !finishing && s.stage < 0 && (!p.grounded || i.jump > 0))
    s.tick(h, casting ? 0 : actor * (linkedRise ? 1.25 : 1), pressedCut && !rising && !airCut, pressedGuard, {
      sheathed: carrying.readyForIai,
      holdGuard: !casting && !dodging && !breathing && !this.defense.broken && i.guardHeld,
      stepping: dodging || !!casting || breathing,
      guardDelay: s.pendingGuard || pressedGuard ? this.guardDelay() : 0,
      finisher: !!finishing,
    })
    if (rising || airCut) {
      this.pursuitRising = rising
      this.pursuitFollow = 0
      s.cut(rising ? 1 : AIR_IAI_STAGE)
      if (airCut) {
        if (linkedDive && this.pursuitJump > 0) i.jump = 1
        this.pursuitJump = this.pursuitDive = this.aerialAge = 0
        this.aerialPending = true
        this.aerialLeftGround = !p.grounded
        this.effects.wind.dive(p.pos, p.facing)
        this.emit('air-iai')
      } else this.emit('pursuit-rise')
    } else if (this.pursuitRising && (s.stage !== 1 || s.started)) {
      if (s.stage < 0 && canLink && this.pursuitJump > 0) i.jump = 1
      this.pursuitRising = false
      this.pursuitJump = this.pursuitDive = 0
    }
    if (this.practice) {
      if (s.guardOpened) this.trialAttempts++
      if (guardWasOpen && s.guardLeft <= 0) this.trialStreak = 0
    }
    const followup = s.stage === 3 || this.pursuitRising
    carrying.intent(
      h,
      engaged,
      !casting && !dodging && (pressedCut || s.started),
      !casting && !dodging && (pressedGuard || s.guarding),
      !!i.sheath,
      !!casting || s.stage >= 0 || s.guarding || s.stun > 0 || dodging || pressedStep || breathing,
      learned.has('return') ? techniqueTune.quietScale : 1,
    )
    i.sheath = 0
    i.guard = i.dodge = 0
    if (!casting && s.started) {
      this.assistLeft = TUNE.combat.assistStep
      this.stroke = freshStroke()
      this.stroke.resonant = this.swordIntent === 2 && (s.stage === 3 || s.iai)
      this.stroke.cloudbreak = s.iai && s.stage !== AIR_IAI_STAGE && learned.has('cloudbreak')
      this.stroke.chargingStride = this.strideReady
      this.finisherStrike = s.stage === 3 ? finishing : null
      const target = s.stage === 3 ? this.finisherStrike ?? this.target : this.pursuitRising ? this.pursuitTarget : null
      this.riposteTarget = target && target.state !== 'dead' &&
        target.pos.distanceToSquared(p.pos) <= TUNE.combat.counterRange ** 2 &&
        this.clearPath(target) ? target : null
      this.sound.swing(s.iai ? 0 : s.stage)
      this.emit(s.iai ? 'iai' : s.stage === 3 ? 'counter' : 'swing-' + s.stage)
      if (s.stage === 3) this.counters++
    }
    if (!frozen) {
      if (!casting && !this.pursuitRising && this.pursuitJump > 0 && this.pursuitFollow > 0) {
        i.jump = 1
        this.pursuitJump = 0
      }
      const moving = Math.abs(mx) + Math.abs(mz) > 0.01
      const cameraFacing = i.yaw + Math.PI
      let turn = s.stage >= 0 ? 8 : TUNE.move.turn
      let moveX = dodging ? this.dodgeDirection.x : mx
      let moveZ = dodging ? this.dodgeDirection.z : mz
      let drive = s.drive
      const riposte = followup ? this.riposteTarget : null
      let assist: Enemy | null = null
      if (casting) {
        moveX = moveZ = turn = drive = 0
        p.facing = this.cast.facing
        if (casting === 'pursuit') {
          const { duration, distance } = windTune.pursuit
          drive = Math.min(h, duration - this.cast.time) / actor * distance / duration
        } else if (casting === 'slash' && !this.cast.enhanced && this.cast.time < windTune.slash.windup) {
          drive = 3.1 + 3.1 * this.cast.time / windTune.slash.windup
        }
      } else if (riposte && riposte.state !== 'dead' && !s.seen.has(riposte.id) && this.clearPath(riposte)) {
        const gap = Math.hypot(riposte.pos.x - p.pos.x, riposte.pos.z - p.pos.z) - riposte.spec.r - 0.58
        p.facing = this.angleTo(riposte)
        moveX = moveZ = turn = 0
        drive = clamp(gap / actor, 0, this.pursuitRising ? 14 : TUNE.combat.counterSpeed)
      } else if (dodging) {
        if (this.backstep || i.firstPerson) turn = 0
      } else if (this.lock.target) {
        if (s.stage >= 0 && !followup && this.clearPath(this.lock.target)) assist = this.lock.target
        const offset = deltaAngle(p.facing, this.angleTo(this.lock.target))
        p.facing += clamp(offset, -15 * actor, 15 * actor)
        turn = 0
      } else if (s.stage >= 0 && !followup) {
        const facing = i.firstPerson ? cameraFacing : moving ? Math.atan2(mx, mz) : p.facing
        assist = this.attackTarget(facing)
        if (assist) {
          const diff = deltaAngle(p.facing, this.angleTo(assist))
          p.facing += clamp(diff, -TUNE.combat.assistTurn * actor, TUNE.combat.assistTurn * actor)
          turn = 0
        }
      }
      if (i.firstPerson && turn > 0) {
        const diff = deltaAngle(p.facing, cameraFacing)
        p.facing += clamp(diff, -turn * actor, turn * actor)
        turn = 0
      }
      if (assist && p.grounded && !s.seen.size && s.phase >= .12 && s.phase < .53 && this.assistLeft > 0 &&
          Math.abs(deltaAngle(p.facing, this.angleTo(assist))) < .42) {
        const distance = Math.hypot(assist.pos.x - p.pos.x, assist.pos.z - p.pos.z)
        if (distance < TUNE.combat.assistRange && Math.abs(assist.pos.y - p.pos.y) <= 1) {
          const step = clamp(distance - assist.spec.r - .83 - drive * actor, 0,
            Math.min(this.assistLeft, TUNE.combat.assistSpeed * actor))
          this.assistLeft -= step
          drive += step / actor
        }
      }
      const dodgePhase = 1 - this.dodgeTime / TUNE.dodge.duration
      const runSpeed = casting || breathing ? 0 : dodging ? TUNE.dodge.speed * (0.88 - 0.46 * dodgePhase ** 2) * (this.backstep ? 0.73 : 1)
        : s.stun > 0 ? 2.1
        : s.stage >= 0 ? 2.5
        : s.guarding ? 3.65
        : carrying.state === 'drawn' ? TUNE.move.combatSpeed : TUNE.move.speed
      if (this.aerialPending) {
        this.aerialAge += actor
        if (!p.grounded && this.aerialAge >= windTune.aerial.diveDelay)
          p.vel.y = Math.min(p.vel.y, -windTune.aerial.diveSpeed)
      }
      this.fragments.beforeStep()
      p.tick(
        actor, moveX, moveZ, !casting && !breathing && !dodging && i.jump > 0,
        runSpeed * (dodging ? 1 : 1 + this.wardRank * windTune.ward.speed), drive, turn, world,
      )
      if (!p.grounded && p.vel.y >= TUNE.move.jump - 0.01) this.lastJumpAt = this.elapsed
      this.fragments.step(world)
      i.jump = 0
      if (this.aerialPending) {
        if (!p.grounded) this.aerialLeftGround = true
        else if (this.aerialLeftGround) this.landAerialIai()
        else this.aerialPending = false
      }
      if (casting) this.tickWindCast(h)
      const traveled = Math.hypot(p.pos.x - p.previous.x, p.pos.z - p.previous.z)
      const speed = traveled / actor
      const running = moving && s.stage < 0 && s.stun === 0 && p.grounded && speed >= TUNE.move.combatSpeed * 0.84
      if (learned.has('stride') && (dodging || running))
        this.strideMeters = Math.min(techniqueTune.strideDistance, this.strideMeters + traveled)
      const guarding = s.guarding || this.guardFX > 0.58
      const pursuing = casting === 'pursuit'
      const pose = s.stun > 0 ? 'stagger' : dodging || pursuing ? 'dodge' :
        s.stage >= 0 ? 'cut' : guarding ? 'guard' : speed > 0.28 ? 'walk' : 'idle'
      const phase = pose === 'dodge' ? pursuing ? this.cast.time / windTune.pursuit.duration : dodgePhase :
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
          foot.y - this.physics.height(foot.x, foot.z) > 0.22)
        if (++this.stepCount % 3 === 0) this.sound.cloak()
      }
    }
    const { base, prevBase } = this.hero
    const reach = s.iai && this.stroke.cloudbreak ? techniqueTune.cloudbreakRange : 1
    const tip = reach === 1 ? this.hero.tip : stretchedTip.lerpVectors(base, this.hero.tip, reach)
    const prevTip = reach === 1 ? this.hero.prevTip : stretchedPrevTip.lerpVectors(prevBase, this.hero.prevTip, reach)
    const tone = s.stage >= 0 ? this.strokeTone : 'default'
    const aura = this.trialGlow > 0 ? 'gold' :
      this.canWindSlash || this.swordIntent === 2 || tone === 'ember' || casting === 'release' ||
        (casting === 'pursuit' && this.cast.resonant) ? 'ember' :
      this.strideReady || tone === 'jade' || !!this.wardRank || casting === 'pursuit' ||
        (learned.has('afterimage') && (dodging || this.dodgeCooldown === 0))
        ? 'jade' : 'default'
    this.effects.techniques.bladeAura(base, tip, this.hero.exposed ? aura : 'default')
    if (this.map?.slash && s.active && !frozen && this.hero.exposed && this.mapCut !== s.seq) {
      this.mapCut = s.seq
      this.mapCutDirection.set(Math.sin(p.facing), 0, Math.cos(p.facing))
      this.map.slash({ origin: p.pos, forward: this.mapCutDirection })
    }
    const vacuum = this.growth.rank('vacuum')
    if (!casting && !frozen && s.stage === 2 && s.active && this.hero.exposed &&
        (learned.has('whitewake') || vacuum > 0) && !this.stroke.sentWave) {
      this.stroke.sentWave = true
      this.sound.windStep()
      if (learned.has('whitewake')) {
        this.waves.push({ arc: new GroundArc(p.pos, p.facing, this.stroke, p.height), vacuum })
        this.emit('whitewake')
      }
      if (vacuum) {
        if (!learned.has('whitewake'))
          this.windMoves.front('vacuum', p.pos, p.facing, false, vacuum).combo = this.stroke
        this.emit('vacuum')
      }
    }
    if (
      !casting && !frozen &&
      this.hero.exposed &&
      s.stage >= 0 &&
      s.phase >= s.spec.open &&
      s.phase <= s.spec.close + 0.1
    ) {
      this.effects.bladeTrace(base, tip, prevTip, s.seq, s.move, tone)
    }
    if (!casting && s.active && !frozen && this.hero.exposed) {
      const sweep: Sweep = { a0: prevBase, b0: prevTip, a1: base, b1: tip }
      for (const e of this.enemies) {
        if (e.state === 'dead' || s.seen.has(e.id) || e.pos.distanceToSquared(p.pos) > 16 * reach ** 2) continue
        const locked = followup && e === this.riposteTarget
        if (locked && !this.clearPath(e)) continue
        const physical = swordContact(
          prevBase, prevTip, base, tip, e.pos, e.spec.r, e.spec.h, 0.09, contact,
        )
        if (!physical) {
          if (!locked || s.phase < (this.pursuitRising ? windTune.pursuit.riseAssist : .43)) continue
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
    if (!frozen) {
      this.advanceWindFronts(world)
      this.tickWindVortices(world)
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
          if (e.phase >= 1) {
            if (e.windDefeat) this.releaseWindDefeat(e)
            else this.releaseCorpse(e)
          }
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
        this.effects.shadow(e.id, e.pos, this.physics.height(e.pos.x, e.pos.z), e.spec.r * 3)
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
        const vaulted = e.beat.danger && !p.grounded && p.pos.y - this.physics.height(p.pos.x, p.pos.z) > 0.44
        if (this.couldHit(e, vaulted)) this.enemyContact(e, undefined, vaulted)
        else if (this.inPerfectStep && !this.dodgedPrecisely && this.couldHit(e, false, this.dodgeOrigin) && this.director.impact()) {
          e.landed = true
          this.evade(e, e.beat.danger, false)
        }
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
    this.effects.shadow(0, p.pos, this.physics.height(p.pos.x, p.pos.z), 1.31)
    this.effects.update(this.slow > 0 && !frozen ? h * 0.55 : world)
    if (!frozen) this.dodgeTime = Math.max(0, this.dodgeTime - h)
    if (this.ending > 0 && this.mode === 'play') {
      this.ending = Math.max(0, this.ending - h)
      if (this.ending === 0) {
        this.emit('victory')
        this.setMode('won')
      }
    }
    if (this.autoInsight && this.elapsed >= this.insightReadyAt && this.canChooseTechnique)
      this.openInsight()
  }
}
