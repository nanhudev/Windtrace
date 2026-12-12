import { Vector3, Object3D, Quaternion } from 'three'

import { Physics } from '../core/physics'
import { AIR_IAI_STAGE, CHARGED_STAGE, TUNE, clamp, deltaAngle, damp } from '../core/config'
import { Input } from '../core/input'
import { Rig } from '../actors/rig'
import { getWeaponModule } from '../weapons/registry'
import type { ActionEvent, CombatActionId, LocomotionId, WeaponModuleSpec } from '../weapons/module'
import { sheathFocus } from '../actors/scabbard'
import { Enemy, foes, type EnemyKind } from '../actors/enemy'
import { spawnSite } from '../world/chapter'
import { chapterArea } from './chapter-story'
import { track } from '../world/terrain'
import type { WorldMapModule } from '../maps/types'
import { Sword, bladeClashPoint, swordContact } from './combat'
import { ContactFeedback, impactProfiles, type ImpactKind } from './impact'
import { camps, closestCamp, fixedPosts, totalFoes } from './field'
import { DuelDefense, duelRules, SwordTrial, trialDistance } from './duel'
import { TargetLock } from './target-lock'
import { Fragments } from './fragments'
import { findCut, sweepPlane, type ContactPlane, type Sweep } from './cut-geometry'
import { Effects } from '../render/effects'
import { Sound } from './audio'
import { CombatDirector } from './combat-director'
import { GameFlow, type PlayMode } from '../flow/flow'
import type { JourneySave } from '../flow/persistence'
import { chapters, maxHealth, type Passage } from '../flow/passage'
import { Crossing } from './crossing'
import { FlyingStar } from './flying-star'
import { roadX, stride } from '../world/road-profile'
export type { Mode } from '../flow/flow'

type GuardFeedback = 'early' | 'blocked' | 'late' | 'perfect'
type Strike = {
  point: Vector3
  sweep: Sweep
  cut?: ContactPlane
}
type Defeat = { cut: ContactPlane; carry: Vector3; force: number; impact: boolean }
type Arrow = {
  owner: Enemy
  mesh: NonNullable<ReturnType<Effects['arrow']>>
  pos: Vector3
  dir: Vector3
  tail: Vector3
  life: number
  reflected: boolean
  warned: boolean
  whiteAt: number
}
const up = new Vector3(0, 1, 0)
const contact = new Vector3(),
  mid = new Vector3(),
  vec = new Vector3(),
  impactDir = new Vector3(),
  aimOrigin = new Vector3(),
  aimRay = new Vector3(),
  waveSpawn = new Vector3(),
  waveHeading = new Vector3()
const deathDuration = 1.08
const arrowReach = 0.66
const arrowStart = 0.81
const jumpFoot = new Vector3()
const bossCamp = camps.length - 1

export class Run {
  crossing?: Crossing
  get healthCap() { return maxHealth(this.passage) }
  readonly flow = new GameFlow()
  get mode() {
    return this.flow.state.mode
  }
  hero: Rig
  sword: Sword
  onEquip?: (hero:Rig)=>void
  readonly defense = new DuelDefense()
  readonly lock = new TargetLock()
  readonly trial = new SwordTrial()
  enemies: Enemy[] = []
  trialEnemy: Enemy | null = null
  duelArena = false
  finisherFocus = 0
  readonly contactFeedback = new ContactFeedback()

  private assistLeft = 0
  private readonly steelTip = new Vector3()
  private readonly steelDirection = new Vector3()
  private heroSweep: Sweep
  private stars: FlyingStar[]=[]
  private releasedStar=-1
  dodgeSlow = 0
  timingText = ''

  private pressedAt = -Infinity
  private lastImpactAt = -Infinity
  private lastJumpAt = -Infinity
  private groveReward = false
  private finisherStrike: Enemy | null = null
  seed = 0
  private mapCut = -1
  private readonly mapCutDirection = new Vector3()
  private aerialPending = false
  private aerialLeftGround = false
  private aerialAge = 0
  defeated = new Set<number>()
  readonly inscriptions = new Set<string>()
  completed = false
  private safePosition = new Vector3()
  private safeClock = 0
  onCheckpointChange = () => {}
  fragments: Fragments
  private director = new CombatDirector()
  private defeats = new Map<number, Defeat>()
  private arrows: Arrow[] = []
  fieldCount = totalFoes
  lastKill = -99
  trialAttempts = 0
  trialStreak = 0
  trialBest = 0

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
      : this.dodgeSlow > 0 ? duelRules.perfectDodgeRate : 1 - this.sheathCinema * (1 - TUNE.carry.sheathSlow)
  }
  get area() {
    if (this.passage) return chapters[this.passage.stage].name
    return this.map?.name ?? (this.practice ? '防反试炼' : chapterArea(this.physics.pos.x, this.physics.pos.z, this.region).name)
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
  private dodgedPrecisely = false
  private openingReleased = false
  stepCount = 0
  private uid = 0
  private lastFace = Math.PI
  private target: Enemy | null = null
  private riposteTarget: Enemy | null = null
  // The return stroke is armed only by a confirmed perfect contact. The
  // presentation clock continues through hit stop, never through pause.
  private returnMark: Enemy | null = null
  private returnSequence = -1
  returnAge = 1
  readonly returnFocus = new Vector3()
  returnBearing = 0
  get returning() { return this.returnAge < .78 }
  debug = false
  events: { t: number; name: string; id?: number }[] = []
  onEvent = (_name: string) => {}
  onWeaponEvent?: (action: CombatActionId | LocomotionId, event: ActionEvent) => void
  onClash?: (at: Readonly<Vector3>) => void
  practice = false
  deathTime = 0
  get windStepCharge() {
    return clamp(1 - this.dodgeCooldown / TUNE.dodge.cooldown, 0, 1)
  }
  get trialAccuracy() {
    return this.trialAttempts > 0 ? Math.round(this.parries / this.trialAttempts * 100) : null
  }
  get attackTokens() { return this.director }
  get finishTarget() {
    if (!this.sword.canFinish || this.dodgeTime > 0 ||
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
    weaponModule: WeaponModuleSpec = getWeaponModule('katana'),
    public passage?: Passage,
  ) {
    if (passage) this.crossing=new Crossing(passage)
    this.hero = new Rig('traveler', weaponModule)
    this.sword = new Sword(weaponModule)
    this.heroSweep = { a0: this.hero.prevBase, b0: this.hero.prevTip, a1: this.hero.base, b1: this.hero.tip }
    this.effects.trails.setWeaponStyle(weaponModule.ribbonStyle)
    this.fragments = new Fragments(scene, physics)
    this.hero.traveler?.setFootGround(physics)
    this.flow.subscribe((state, previous) => {
      if (state.mode !== previous.mode) {
        this.input.setActive(state.mode === 'play', previous.mode !== 'opening')
        this.dodgeBuffer = 0
      }
    })
    this.mountHero()
  }
  private mountHero() {
    const {physics,scene}=this
    if (this.hero.weaponModule.id==='petal' && !this.stars.length)
      this.stars=Array.from({length:5},()=>new FlyingStar(scene))
    if (this.hero.scabbard)
      this.hero.scabbard.onBeat = (beat) => {
        if (this.mode !== 'play') return
        const action = beat === 'draw' ? 'draw' : 'sheath'
        const kind = beat === 'slide' ? 'scrape' : beat
        for (const marker of this.hero.weaponModule.combatActions[action].events)
          if (marker.kind === kind) this.onWeaponEvent?.(action, marker)
        this.sound.metal(beat)
        if (beat === 'flick') {
          this.hero.nodes.BladeTip.getWorldPosition(this.steelTip)
          this.effects.signals.airCut(this.steelTip, this.steelDirection.subVectors(this.steelTip, this.hero.tip))
        } else if (beat === 'draw' || beat === 'seat') {
          this.effects.sheathGlint(this.hero.nodes.Mouth, beat === 'seat')
        }
        this.emit(beat)
      }
    scene.add(this.hero.root)
    this.hero.update(0, physics.pos, physics.facing, 0, true, 0)
  }
  equip(p:Passage) {
    if (p.arms===this.hero.weaponModule.id) return
    const kit=getWeaponModule(p.arms)
    this.hero.dispose()
    this.hero=new Rig('traveler',kit)
    this.sword=new Sword(kit)
    this.heroSweep={a0:this.hero.prevBase,b0:this.hero.prevTip,a1:this.hero.base,b1:this.hero.tip}
    this.hero.traveler?.setFootGround(this.physics)
    this.effects.trails.setWeaponStyle(kit.ribbonStyle)
    this.mountHero()
    this.onEquip?.(this.hero)
  }
  depart(p:Passage) {
    this.passage=p
    this.crossing=new Crossing(p)
    this.start(p.seed,false,{depart:true})
  }
  emit(name: string, id?: number) {
    this.events.push({ t: +this.elapsed.toFixed(4), name, id })
    if (this.events.length > 240) this.events.shift()
    this.onEvent(name)
  }
  private resetField() {
    this.releasedStar=-1
    for (const star of this.stars) star.clear()
    this.clearEncounter()
    this.mapCut = -1
    this.aerialPending = this.aerialLeftGround = false
    this.aerialAge = 0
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
    this.returnMark = null
    this.returnSequence = -1
    this.returnAge = 1
    this.lock.clear()
    this.input.targetLocked = false
    this.trial.reset()
    this.debug = false
    this.sound.resetCinema()
  }

  private setMode(mode: PlayMode) {
    this.flow.go(mode)
  }
  start(
    seed = (Math.random() * 4294967295) >>> 0,
    practice = false,
    options: { checkpoint?: JourneySave; opening?: boolean; depart?:boolean } = {},
  ) {
    if (this.mode === 'opening') return
    practice = practice && !this.map
    const saved = practice || this.map ? undefined : options.checkpoint
    this.practice = practice
    this.seed = saved?.seed ?? seed
    this.resetField()
    this.defeated.clear()
    this.inscriptions.clear()
    for (const id of saved?.inscriptions ?? []) this.inscriptions.add(id)
    this.completed = saved?.completed ?? false
    this.defense.reset()
    this.dodgeSlow = this.finisherFocus = 0
    this.contactFeedback.clear()

    this.assistLeft = 0
    this.pressedAt = this.lastImpactAt = this.lastJumpAt = -Infinity
    this.timingText = ''
    this.duelArena = false
    this.groveReward = false
    this.trialAttempts = this.trialStreak = 0

    this.uid = 0
    this.ending = 0
    this.lastKill = -99
    this.fieldCount = this.map ? 0 : practice ? 1 : totalFoes
    this.region = 0

    this.lastFace = Math.PI
    this.physics.crowd = this.enemies
    this.events = []
    this.lastHitAt = -Infinity
    this.hitProtection = this.dodgeBuffer = this.dodgeNotice = 0
    this.backstep = false
    this.hitDirection.set(0, 0, 0)
    this.guardFeedback = null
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
      this.stepCount =
        0
    this.hp = this.healthCap
    this.deathTime = 0
    const spawn = this.map?.getSpawn()
    if (options.depart) {
      this.physics.vel.set(0,0,0)
      this.physics.previous.copy(this.physics.pos)
    } else if (this.crossing && (this.passage!.stage>0 || this.passage!.phase==='fire')) {
      const z=-stride*(this.passage!.stage+Number(this.passage!.phase==='fire'))
      this.physics.reset(roadX(z),z+1.2)
    } else if (spawn) this.physics.reset(spawn.at[0], spawn.at[2], spawn.at[1])
    else this.physics.reset(spawnSite.x, spawnSite.z)
    if (saved) {
      const [x, z] = saved.position
      for (let i = 0; i <= 144; i++) {
        const radius = 0.48 * Math.sqrt(i)
        const px = clamp(x + Math.cos(i * 2.39996) * radius, -TUNE.map.extent + 1, TUNE.map.extent - 1)
        const pz = clamp(z + Math.sin(i * 2.39996) * radius, -TUNE.map.extent + 1, TUNE.map.extent - 1)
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
      this.region = closestCamp(this.physics.pos.x, this.physics.pos.z)
    }
    this.sound.init()
    if (this.crossing) this.crossing.reset(this)
    else if (practice) this.spawnTrial()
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
    if (!grounded || Math.abs(pos.x) > TUNE.map.extent - 1 || Math.abs(pos.z) > TUNE.map.extent - 1 ||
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
      parries: this.parries,
      counters: this.counters,
      tutorialReleased: this.openingReleased,
      defeated: [...this.defeated].filter((id) => id <= totalFoes).sort((a, b) => a - b),

      foes,
      completed: this.completed,
      inscriptions: [...this.inscriptions],
    }
  }
  spawn(kind: EnemyKind, x: number, z: number, camp = -1, patrol = 0, encounter?:{stage:number;boss:string}) {
    const id = ++this.uid
    const e = new Enemy(id, kind, x, z, (id * 2.399963) % 6.28318, this.physics.height, encounter)
    e.face = Math.atan2(this.physics.pos.x - x, this.physics.pos.z - z)
    this.enemies.push(e)
    this.scene.add(e.rig.root)
    if (camp >= 0) e.station(camp, patrol, this.physics.pos)
    else if (!encounter) e.rig.carry.draw('alert')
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
      this.returnMark = null
      this.returnAge = 1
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
      if (this.duelArena && e.camp !== bossCamp || Math.hypot(c.center[0] - p.x, c.center[1] - p.z) > c.sight + 15) {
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
    for (const { mesh, owner } of this.arrows) {
      this.effects.remove(-owner.id)
      this.effects.signals.releaseProjectile(mesh)
    }
    this.arrows.length = 0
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
      if (e.rangedBeat) remaining = Math.min(remaining, this.arrowImpact(e))
      else if (e.pos.distanceToSquared(this.physics.pos) <= Math.max(3, e.beat.reach + 0.8) ** 2)
        remaining = Math.min(remaining, e.secondsToImpact)
    }
    for (const wave of this.arrows)
      if (wave.warned && !wave.reflected) remaining = Math.min(remaining, this.arrowTravelTime(wave.pos, wave.dir))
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
    this.dodgeCooldown = TUNE.dodge.cooldown
    this.dodgeOrigin.copy(p.pos)
    this.dodgedPrecisely = false
    this.dodgeBuffer = this.dodgeNotice = 0
    const launch = TUNE.dodge.speed * (this.backstep ? 0.64 : 0.88)
    p.vel.x = this.dodgeDirection.x * launch
    p.vel.z = this.dodgeDirection.z * launch
    this.sword.windStep()
    this.sound.windStep()
    this.effects.windStep(p.pos, this.dodgeDirection)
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
      if (this.strainEnemy(e, 0.12, undefined, strike.point)) this.emit('back-opening', e.id)
    }
    vec.subVectors(e.pos, this.physics.pos)
    vec.y = 0
    vec.normalize()
    const died = e.take(Math.round(n), vec.x, vec.z, force)
    impactDir.subVectors(strike.sweep.b1, strike.sweep.b0).y = 0
    if (impactDir.lengthSq() > 0.001) e.hitDirection.lerp(impactDir.normalize(), .46).normalize()
    e.rig.setHitFlash(e.materialFlash)
    if (died) this.prepareDefeat(e, strike, force, vec, execute)
    else this.effects.dust(e.pos, e.kind === 'guardian' ? 6 : 4, e.kind === 'guardian' ? .74 : .45)
    this.hits++
    this.emit('hit', e.id)
    if (died) {

      this.kills++
      this.defeated.add(e.id)
      this.lastKill = this.elapsed
      this.hero.carry.kill()
      if (e.camp === 0 && e.id === 1) this.openingReleased = true
      if (!this.practice) {
        if (!this.groveReward && e.camp === 1 && this.defeated.has(3) && this.defeated.has(4)) {
          this.groveReward = true
          this.hp = Math.min(TUNE.health, this.hp + duelRules.groveHeal)
          this.emit('grove-reprieve', e.id)
        }
      }
      if (!this.practice && (!this.passage || this.passage.stage===chapters.length-1) &&
          (this.remaining === 0 || (e.kind === 'duelist' && !this.completed)))
        this.ending = Math.max(2.05, e.duration + 1.05)
      if (!this.practice && (e.kind === 'duelist' || this.crossing && this.remaining===0)) this.completed = true
      this.emit('kill', e.id)

      if (!this.practice && e.camp >= 0) this.onCheckpointChange()
    }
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
    this.fragments.dissolveFrom(first, teal ? 0x9a9181 : 0x9e8872, e.pos.y)
    this.effects.dust(e.pos, 12, 1.15, teal ? 0x9a9181 : 0x9e8872)
    if (e.kind === 'beast') {
      this.effects.dust(e.pos, 19, 1.2, 0x9a9181)
      this.sound.enemyWake(e.kind, this.enemyPan(e))
    } else if (heavy && !pending.impact) this.effects.shock(e.pos, 2.1, 0xad8f60)
    if (severed) this.emit('sever', e.id)
  }
  private playContact(kind: ImpactKind, point: Vector3, direction: Vector3, enemy: Enemy) {
    if (!this.contactFeedback.begin(kind, point, direction)) {
      if (!(kind === 'break' && this.contactFeedback.kind === 'parry'))
        this.effects.signals.impact(point, direction, 4)
      return
    }
    this.effects.signals.weaponImpact(point, direction, kind)
    if (!this.practice) this.onClash?.(point)
    this.stop = Math.max(this.stop, impactProfiles[kind].stop)
    this.sound.contact(kind, this.enemyPan(enemy))
  }

  private dispatchWeaponEvents(grounded: boolean) {
    const animator = this.hero.traveler!.animator
    for (let i=0; i<animator.events.length; i++) {
      const event=animator.events[i]
      if (event.kind === 'swish') this.sound.swing(Math.max(0, this.sword.stage))
      else if (event.kind === 'footfall' && grounded && (event.magnitude ?? 1) > 0) {
        this.effects.dust(this.physics.pos, 2, event.magnitude ?? .35)
      } else if (event.kind === 'draw' || event.kind === 'flick' || event.kind === 'scrape' || event.kind === 'seat') {
        if (this.hero.scabbard) continue // The constrained prop reports these at physical contact.
        this.sound.metal(event.kind === 'scrape' ? 'slide' : event.kind)
      }
      this.onWeaponEvent?.(animator.eventActions[i], event)
    }
  }

  private crossesSteel(enemy: Enemy) {
    return !enemy.radial && enemy.kind !== 'beast' && !enemy.rangedBeat
  }

  private guardThreat() {
    let first: Enemy | null = null, soonest = TUNE.combat.whiteLead + 2 * TUNE.step
    for (const foe of this.enemies) {
      if (foe.landed || !foe.attackLive || foe.beat.danger || !this.crossesSteel(foe)) continue
      const time = foe.secondsToImpact
      if (time < -TUNE.step || time >= soonest ||
          foe.pos.distanceToSquared(this.physics.pos) > (foe.beat.reach + .45) ** 2) continue
      first = foe
      soonest = time
    }
    return first
  }

  private playClash(kind: 'guard' | 'break' | 'parry', enemy: Enemy, arrow?: Arrow) {
    const steel = !arrow && this.crossesSteel(enemy)
    if (steel) this.hero.meetGuard(enemy.rig.base, enemy.rig.tip)
    bladeClashPoint(contact, this.hero, contact, steel ? enemy.rig : undefined)
    this.playContact(kind, contact, impactDir, enemy)
  }

  private rewardFinisher(e: Enemy) {

    this.finisherFocus = .42
    this.hp = Math.min(this.healthCap, this.hp + duelRules.finisherHeal)

    this.emit('riposte-finisher', e.id)
    if (!this.practice) this.onCheckpointChange()
  }

  private sampleWeaponSweep(sweep: Sweep, trailId: number, followup: boolean) {
    const s = this.sword
    const { a0, b0, a1, b1 } = sweep
    if (s.trailActive) this.effects.bladeTrace(a1, b1, b0, trailId, s.move, followup || s.iai)
    if (!s.active) return
    const minX = Math.min(a0.x,b0.x,a1.x,b1.x)-.09, maxX = Math.max(a0.x,b0.x,a1.x,b1.x)+.09
    const minZ = Math.min(a0.z,b0.z,a1.z,b1.z)-.09, maxZ = Math.max(a0.z,b0.z,a1.z,b1.z)+.09
    for (const e of this.enemies) {
      if (e.state === 'dead' || s.seen.has(e.id)) continue
      const r = e.spec.r
      if (e !== this.riposteTarget && (e.pos.x < minX-r || e.pos.x > maxX+r ||
          e.pos.z < minZ-r || e.pos.z > maxZ+r)) continue
      const locked = followup && e === this.riposteTarget
      if ((locked || this.passage) && !this.clearPath(e)) continue
      if (!swordContact(a0, b0, a1, b1, e.pos, e.spec.r, e.spec.h, .09, contact)) {
        if (!locked || s.phase < .43) continue
        contact.copy(e.pos)
        contact.y += clamp(a1.y - e.pos.y, .2, e.spec.h - .16)
        if (contact.distanceTo(a1) > a1.distanceTo(b1) + e.spec.r + .07) continue
        aimRay.subVectors(a1, contact).normalize()
        contact.addScaledVector(aimRay, e.spec.r * .6)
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

  private onStar=(star:FlyingStar,e:Enemy)=>{
    this.damage(e,star.damage,star.charged?7:3,{point:star.point,sweep:star.sweep},false)
    this.strainEnemy(e,(star.charged ? .33 : .09)+(star.iai && this.passage?.arts.includes('moon') ? .15 : 0),undefined,star.point)
    if (star.third && this.passage?.arts.includes('tide')) this.hp=Math.min(this.healthCap,this.hp+5)
    if (this.sword.seq===star.seq) this.sword.seen.add(e.id)
    this.effects.signals.glint(star.point,star.velocity,true,.57)
    this.playContact(star.charged?'heavy':'light',star.point,star.velocity,e)
  }
  private bladeHit(e: Enemy, sweep: Sweep, cut: ContactPlane | undefined) {
    const s = this.sword, spec = s.spec
    const riposte = s.stage === 3
    const point = cut?.point ?? contact
    const finishing = this.finisherStrike === e && e.canFinish
    if (finishing) e.consumeFinish()
    const empowered = riposte && s.seq===this.returnSequence && e===this.riposteTarget
    const strength = (spec.damage ?? 0)*(1+.045*((this.passage?.level ?? 1)-1))*(empowered?1.24:1)
    const damage = finishing ? Math.max(e.spec.hp * .37, strength * 1.65)
      : strength * (e.armored ? .62 : 1)
    const charged = s.stage === CHARGED_STAGE
    const heavy = riposte || s.stage === 2 || charged
    this.hero.motion.contact(s.stage, s.spec)
    impactDir.subVectors(sweep.b1, sweep.b0).normalize()
    this.hitDirection.copy(impactDir)
    const execution = finishing && e !== this.trialEnemy && Math.round(damage) >= e.hp
    this.damage(e, damage, finishing ? 11 : heavy ? 8 : s.iai ? 5 : 3.8, { sweep, cut, point }, execution)
    const strain = charged ? .38 : s.stage === 2 ? .31 : riposte ? .22 : s.iai ? .17 : .10
    const moon = s.iai && this.passage?.arts.includes('moon')
    const weapon=this.passage?.arms
    const broke = this.strainEnemy(e, strain*(weapon==='dusk'?1.25:weapon==='rime'?1.18:1)+(moon ? .15 : 0), undefined, point)
    if(weapon==='dusk') this.effects.shock(e.pos,heavy?2.3:1.35,0xff9951)
    if(weapon==='chain'||weapon==='rime') this.effects.signals.glint(point,this.hitDirection,false,.52)
    if (moon) this.effects.shock(point,1.4,0x8fdfff)
    if (s.stage===2 && this.passage?.arts.includes('tide')) {
      this.hp=Math.min(this.healthCap,this.hp+5)
      this.effects.shock(this.physics.pos,1.25,0x72dcc1)
    }
    if (finishing) this.rewardFinisher(e)
    if (execution) this.emit('execute', e.id)
    if (!broke || finishing) {
      const kind = finishing ? 'execute' : s.iai ? 'iai' : heavy ? 'heavy' : e.hp <= 0 ? 'kill' : 'light'
      this.playContact(kind, point, this.hitDirection, e)
    }
    for (const marker of spec.events) {
      if (marker.on !== 'contact' || marker.t > s.phase) continue
      if (marker.kind === 'hitstop') this.stop = Math.max(this.stop, marker.magnitude ?? 0)
      if (marker.kind === 'cameraImpulse' && marker.direction) {
        this.contactFeedback.addImpulse(this.hero.root.quaternion, marker.direction, marker.magnitude ?? 0)
      }
      this.onWeaponEvent?.(s.actionId, marker)
    }
    if (riposte) {
      if (empowered) {
        this.stop=Math.max(this.stop,.092)
        this.effects.shock(point,2.12,0xffda85)
        this.effects.signals.glint(point,impactDir,true,1.15)
        this.effects.signals.impact(point,impactDir,4)
        this.pulse=Math.max(this.pulse,.68)
      }
      this.slow = Math.min(this.slow, TUNE.combat.riposteHitRelease)
      this.emit('riposte-hit', e.id)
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

  private get inPerfectStep() {
    return this.dodgeTime > 0 && TUNE.dodge.duration - this.dodgeTime <= TUNE.dodge.perfectWindow
  }

  private noteTiming(message: string) {
    if (!this.practice) return
    this.timingText = message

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
      const impact = e.rangedBeat ? this.arrowImpact(e) : e.secondsToImpact
      if (impact < -TUNE.step || impact >= upcoming) continue
      upcoming = impact
      danger = e.beat.danger
      sinceWhite = e.secondsToCue
    }
    for (const wave of this.arrows) {
      if (wave.reflected) continue
      const impact = this.arrowTravelTime(wave.pos, wave.dir)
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

  private strainEnemy(e: Enemy, amount: number, direction?: Vector3, point?: Vector3) {
    if (!e.addPosture(amount, direction)) return false
    this.onPostureBreak(e, point)
    return true
  }

  private onPostureBreak(e: Enemy, point?: Vector3) {
    if (!point) mid.copy(e.pos).y += e.spec.h * 0.56
    this.playContact('break', point ?? mid, e.hitDirection, e)
    this.emit('posture-break', e.id)
    this.advanceTrial('break', e)
  }

  private evade(e: Enemy, danger: boolean, vault: boolean) {
    this.emit('dodge', e.id)
    const precise = !vault && this.inPerfectStep && !this.dodgedPrecisely
    if (precise) this.dodgedPrecisely = true
    if (precise || this.dodgeNotice === 0 || danger) {
      this.dodgeNotice = .64
      this.pulse = Math.max(this.pulse, .18)
      this.effects.signals.impact(contact, impactDir, 1)
      this.sound.nearDodge()
      this.emit('near-dodge', e.id)
    }
    const shadow = precise && this.passage?.arts.includes('step')
    if (danger || shadow) {
      this.dodgeSlow = duelRules.perfectDodge + (shadow ? .18 : 0)
      e.exposed = duelRules.exposedTime
      this.noteTiming('完美闪避 · 背后空门')
      this.emit('perfect-dodge', e.id)
    }
    this.advanceTrial('evade', e)
  }

  private enemyContact(e: Enemy, projectile?: Arrow, vaulted = false) {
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
      this.hero.motion.deflect()
      vec.subVectors(e.pos, p).y = 0
      vec.normalize()
      this.target = e
      this.parries++
      if (!this.practice) {
        this.returnAge=0
        this.returnFocus.copy(e.pos)
        this.returnBearing=Math.atan2(p.x-e.pos.x,p.z-e.pos.z)
        this.returnMark=projectile ? null : e
        this.returnSequence=-1
      }
      if (this.passage?.arts.includes('mirror')) {
        this.hp=Math.min(this.healthCap,this.hp+4)
        this.effects.shock(this.physics.pos,1.6,0xffcb72)
      }
      if (this.practice) {
        const white = projectile?.whiteAt ?? e.whiteAt
        const margin = Number.isFinite(white) ? Math.max(0, Math.round((this.pressedAt - white) * 1000)) : 0
        this.noteTiming('完美 +' + margin + ' ms')
        this.trialStreak++
        this.trialBest = Math.max(this.trialBest, this.trialStreak)
        if (this.trialStreak === 3 || this.trialStreak === 5)
          this.emit('trial-' + this.trialStreak)
      }
      this.slow = TUNE.combat.slowDuration
      this.film = Math.max(this.film, .92)
      this.guardFX = TUNE.combat.counterGrace
      this.playClash('parry', e, projectile)
      this.cueGuard('perfect')
      this.emit('parry', e.id)
      if (!projectile) e.showParry()
      const broke = this.strainEnemy(e, duelRules.parryPosture[e.kind], vec, contact)
      if (!broke && !projectile) e.deflect(vec)
      this.advanceTrial('parry', e)
      if (projectile) {
        projectile.reflected = true
        projectile.dir.subVectors(e.pos, projectile.pos).y = 0
        projectile.dir.normalize()
        projectile.life = 1.9
        this.emit('reflect', e.id)
      }
      if (!this.practice) this.onCheckpointChange()
      return
    }
    if (this.hurt > 0 || this.hitProtection > 0) return
    const incoming = projectile ? Math.atan2(-projectile.dir.x, -projectile.dir.z) : this.angleTo(e)
    const front = Math.abs(deltaAngle(this.physics.facing, incoming)) <= TUNE.combat.blockHalfAngle
    const blocked = !danger && this.input.guardHeld && this.sword.guarding && front
    const weight = projectile ? .7 : e.beat.weight
    const heavy = weight >= 1.24
    const chip = TUNE.combat.blockDamage
    const damage = blocked && !heavy ? 0 :
      Math.round(e.spec.damage * weight * (blocked ? chip : 1))
    this.trialStreak = 0
    this.hp = Math.max(0, this.hp - damage)
    if (damage > 0) this.taken++
    this.hero.carry.hurt()
    this.hitDirection.copy(impactDir)
    if (!blocked && e.beat.red) this.physics.repel(e.pos, e.beat.style === 'stomp' ? 6 : 4.5)
    this.hero.recoil(impactDir, blocked ? 3 : 8)
    this.hurt = TUNE.combat.damageSpacing
    if (blocked) {
      const breakGuard = this.defense.block(weight)
      this.pulse = breakGuard ? 0.66 : 0.20
      this.physics.repel(e.pos, breakGuard ? 4.9 : 1.85)
      this.playClash(breakGuard ? 'break' : 'guard', e, projectile)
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
      this.aerialPending = false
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
  private arrowTravelTime(from: Vector3, direction: Vector3) {
    const reach = arrowReach
    const dx = this.physics.pos.x - from.x, dz = this.physics.pos.z - from.z
    if (dx * dx + dz * dz < reach ** 2) return 0
    const along = dx * direction.x + dz * direction.z
    const side = dx * direction.z - dz * direction.x
    if (along < 0 || Math.abs(side) >= reach) return Infinity
    return Math.max(0, along - Math.sqrt(reach ** 2 - side * side)) / 8.2
  }
  private arrowImpact(e: Enemy) {
    waveHeading.set(Math.sin(e.face), 0, Math.cos(e.face))
    waveSpawn.copy(e.pos).addScaledVector(waveHeading, arrowStart)
    return e.secondsToImpact + this.arrowTravelTime(waveSpawn, waveHeading)
  }
  private launchArrow(e: Enemy) {
    const dir = new Vector3(Math.sin(e.face), 0, Math.cos(e.face))
    const pos = e.pos.clone().addScaledVector(dir, arrowStart)
    pos.y = this.physics.height(pos.x, pos.z) + 0.73
    dir.subVectors(this.physics.pos, pos).setY(0).normalize()
    const mesh = this.effects.arrow()
    if (!mesh) return
    mesh.position.copy(pos)
    mesh.rotation.y = e.face
    this.arrows.push({
      owner: e, mesh, pos, dir, tail: pos.clone(), life: 2.45,
      reflected: false, warned: e.cueShown, whiteAt: e.whiteAt,
    })
    this.sound.swing(0)
    this.emit('wind-arrow', e.id)
  }
  private moveArrow(wave: Arrow, travel: number) {
    const ended = this.physics.blocked(wave.pos, wave.dir, travel + .045)
    wave.pos.addScaledVector(wave.dir, travel)
    wave.pos.y = this.physics.height(wave.pos.x, wave.pos.z) + .74
    return ended
  }

  private advanceArrows(dt: number) {
    if (dt <= 0) return
    for (let i = this.arrows.length - 1; i >= 0; i--) {
      const wave = this.arrows[i], owner = wave.owner
      const travel = (wave.reflected ? 17.9 : 8.2) * dt
      const ended = this.moveArrow(wave, travel)
      wave.mesh.position.copy(wave.pos)
      wave.mesh.rotation.y = Math.atan2(wave.dir.x, wave.dir.z)
      wave.life -= dt
      const target = wave.reflected ? owner.pos : this.physics.pos
      if (!wave.reflected && !ended) {
        const secondsToCue = this.arrowTravelTime(wave.pos, wave.dir) - TUNE.combat.whiteLead
        if (!wave.warned && secondsToCue <= 0) {
          wave.warned = true
          wave.whiteAt = this.elapsed
          this.sound.cue(owner.kind, this.enemyPan(owner), false)
          this.emit('wind-arrow-cue', owner.id)
        }
        wave.tail.copy(wave.pos).sub(wave.dir)
        if (wave.warned) this.effects.warn(-owner.id, wave.tail, wave.pos, secondsToCue, true, false)
      }
      const close = Math.hypot(wave.pos.x - target.x, wave.pos.z - target.z) < (wave.reflected ? 1.38 : arrowReach)
      let consumed = ended || wave.life <= 0 || owner.state === 'dead' ||
        (this.duelArena && owner.camp >= 0 && owner.camp !== bossCamp)
      if (!consumed && close && Math.abs(target.y + 0.75 - wave.pos.y) < 1.15) {
        if (wave.reflected) {
          const along = new Vector3(-wave.dir.z, 0.44, wave.dir.x).multiplyScalar(1.1)
          const back = wave.pos.clone().addScaledVector(wave.dir, -travel - 0.43)
          this.damage(owner, this.practice ? 27 : 38, 7, { point: wave.pos, sweep: {
            a0: back.clone().sub(along), b0: back.clone().add(along),
            a1: wave.pos.clone().sub(along), b1: wave.pos.clone().add(along),
          } }, false)
          this.effects.signals.impact(wave.pos, wave.dir, 0)
          if (!this.practice) {
            this.effects.shock(wave.pos,1.65,0xffda85)
            this.playContact('heavy',wave.pos,wave.dir,owner)
          }
          consumed = true
        } else if (!this.stop && this.director.canImpact()) {
          contact.copy(wave.pos)
          this.enemyContact(owner, wave)
          if (wave.reflected) this.effects.remove(-owner.id)
          consumed = !wave.reflected
        }
      }
      if (!close && !consumed && !wave.reflected && this.inPerfectStep && !this.dodgedPrecisely &&
        Math.hypot(wave.pos.x - this.dodgeOrigin.x, wave.pos.z - this.dodgeOrigin.z) < .64 &&
        Math.abs(wave.pos.y - this.dodgeOrigin.y - .75) < 1.15 && this.director.impact()) {
        this.evade(owner, false, false)
        consumed = true
      }
      if (consumed) {
        this.effects.remove(-owner.id)
        this.effects.signals.releaseProjectile(wave.mesh)
        this.arrows.splice(i, 1)
      }
    }
  }
  tick(h: number) {
    if (this.mode !== 'play') return
    const i = this.input
    this.elapsed += h
    const closingStrike = this.contactFeedback.kind === 'execute' &&
      this.contactFeedback.age < .16 && this.contactFeedback.age + h >= .16 && this.deathTime === 0
    this.contactFeedback.tick(h)
    if(this.returning) this.returnAge+=h
    if (closingStrike) this.sound.metal('flick')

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
      if (this.deathTime === 0) this.setMode('lost')
      return
    }
    if (this.practice && this.trial.advance(h)) this.spawnTrial()
    if (this.crossing) this.crossing.tick(this,h)
    else this.watchPosts()
    if (this.mode!=='play') return
    this.defense.tick(h, this.input.guardHeld)

    this.dodgeSlow = Math.max(0, this.dodgeSlow - h)
    this.finisherFocus = Math.max(0, this.finisherFocus - h)
    if (this.input.guard > 0) this.diagnoseGuard()
    this.input.yaw = this.lock.update(h, this.enemies, this.physics, this.input.yaw,
      this.input.lockToggle, this.input.lockStep)
    this.input.targetLocked = !!this.lock.target
    this.input.lockToggle = false
    this.input.lockStep = 0
    this.safeClock += h
    if (this.safeClock >= 0.25) {
      this.safeClock = 0
      if (!this.map) this.rememberSafePosition()
    }
    this.guardFX = Math.max(0, this.guardFX - h)

    this.guardFeedbackTime = Math.max(0, this.guardFeedbackTime - h)
    this.dodgeCooldown = Math.max(0, this.dodgeCooldown - h)
    this.dodgeBuffer = Math.max(0, this.dodgeBuffer - h)
    this.dodgeNotice = Math.max(0, this.dodgeNotice - h)
    this.hitProtection = Math.max(0, this.hitProtection - h)
    this.hurt = Math.max(0, this.hurt - h)
    this.pulse = Math.max(0, this.pulse - h * 5)
    const [mx, mz] = i.direction()
    const moving = Math.abs(mx) + Math.abs(mz) > 0.01
    const engaged = this.fighting
    const finishing = this.finishTarget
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
      guardWasOpen = s.guardLeft > 0
    const carrying = this.hero.carry
    const pressedStep = i.dodge > 0
    if (pressedStep) {
      this.dodgeBuffer = TUNE.combat.inputBuffer
      if (carrying.state === 'sheathing') carrying.draw('manual')
    }
    if (this.dodgeBuffer > 0 && this.dodgeCooldown === 0 && this.dodgeTime === 0 &&
        this.defense.broken === 0 && s.canStep)
      this.beginWindStep(mx, mz)
    const dodging = this.dodgeTime > 0
    const mark=this.returnMark
    if (mark && (dodging || !s.canCounter || !this.returning || mark.state==='dead' ||
        mark.pos.distanceToSquared(p.pos)>TUNE.combat.counterRange**2 || !this.clearPath(mark))) {
      this.returnMark=null
    }
    const autoReturn=!!this.returnMark && !frozen && this.returnAge>=.15
    const pressedCut = !dodging && s.buffer === 0 && (i.takeStrike() || autoReturn)
    const pressedGuard = i.guard > 0 && this.defense.broken === 0
    const airCut = pressedCut && !pressedGuard && !i.guardHeld && s.stun === 0 && !s.canCounter &&
      !finishing && !this.aerialPending && s.stage < 0 && (!p.grounded || i.jump > 0)
    s.tick(h, actor, pressedCut && !airCut, pressedGuard, {
      sheathed: carrying.readyForIai,
      holdGuard: !dodging && !this.defense.broken && i.guardHeld,
      stepping: dodging,
      guardDelay: s.pendingGuard || pressedGuard ? this.guardDelay() : 0,
      finisher: this.returnMark ? finishing===this.returnMark : !!finishing,
      primaryHeld: i.primaryHeld,
    })
    if (airCut) {
      s.cut(AIR_IAI_STAGE)
      this.aerialAge = 0
      this.aerialPending = true
      this.aerialLeftGround = !p.grounded
      this.emit('air-iai')
    }
    if (this.practice) {
      if (s.guardOpened) this.trialAttempts++
      if (guardWasOpen && s.guardLeft <= 0) this.trialStreak = 0
    }
    const followup = s.stage === 3
    carrying.intent(
      h,
      engaged,
      !dodging && (pressedCut || s.started),
      !dodging && (pressedGuard || s.guarding),
      !!i.sheath,
      s.stage >= 0 || s.guarding || s.stun > 0 || dodging || pressedStep,
      moving,
      i.jump > 0 || !p.grounded,
    )
    i.sheath = 0
    i.guard = i.dodge = 0
    if (s.started) {
      this.assistLeft = TUNE.combat.assistStep
      const returned=s.stage===3 ? this.returnMark : null
      this.returnSequence=returned ? s.seq : -1
      this.returnMark=null
      this.finisherStrike = s.stage === 3 && (!returned || finishing===returned) ? finishing : null
      const target = s.stage === 3 ? returned ?? this.finisherStrike ?? this.target : null
      this.riposteTarget = target && target.state !== 'dead' &&
        target.pos.distanceToSquared(p.pos) <= TUNE.combat.counterRange ** 2 &&
        this.clearPath(target) ? target : null
      this.emit(s.iai ? 'iai' : s.stage === 3 ? 'counter' : 'swing-' + s.stage)
      if (s.stage === 3) this.counters++
    }
    if (!frozen) {
      const cameraFacing = i.yaw + Math.PI
      let turn = s.stage >= 0 ? 8 : TUNE.move.turn
      let moveX = dodging ? this.dodgeDirection.x : mx
      let moveZ = dodging ? this.dodgeDirection.z : mz
      let drive = s.drive
      const riposte = followup ? this.riposteTarget : null
      let assist: Enemy | null = null
      if (riposte && riposte.state !== 'dead' && !s.seen.has(riposte.id) && this.clearPath(riposte)) {
        const gap = Math.hypot(riposte.pos.x - p.pos.x, riposte.pos.z - p.pos.z) - riposte.spec.r - 0.58
        p.facing = this.angleTo(riposte)
        moveX = moveZ = turn = 0
        drive = clamp(gap / actor, 0, TUNE.combat.counterSpeed)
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
      const runSpeed = dodging ? TUNE.dodge.speed * (0.88 - 0.46 * dodgePhase ** 2) * (this.backstep ? 0.73 : 1)
        : s.stun > 0 ? 2.1
        : s.stage >= 0 ? 2.5
        : s.guarding ? 3.65
        : carrying.state === 'drawn' ? TUNE.move.combatSpeed : TUNE.move.speed
      if (this.aerialPending) {
        this.aerialAge += actor
        if (!p.grounded && this.aerialAge >= TUNE.combat.airIai.diveDelay)
          p.vel.y = Math.min(p.vel.y, -TUNE.combat.airIai.diveSpeed)
      }
      this.fragments.beforeStep()
      p.tick(
        actor, moveX, moveZ, !dodging && i.jump > 0,
        runSpeed, drive, turn, world,
      )
      if (!p.grounded && p.vel.y >= TUNE.move.jump - 0.01) this.lastJumpAt = this.elapsed
      this.fragments.step(world)
      i.jump = 0
      if (this.aerialPending) {
        if (!p.grounded) this.aerialLeftGround = true
        else if (this.aerialLeftGround) {
          this.aerialPending = false
          this.effects.dust(p.pos, 6, .65)
          this.emit('air-iai-land')
        }
        else this.aerialPending = false
      }
      const speed = Math.hypot(p.pos.x - p.previous.x, p.pos.z - p.previous.z) / actor
      const guarding = s.guarding || this.guardFX > 0.58
      const pose = s.stun > 0 ? 'stagger' : dodging ? 'dodge' :
        s.stage >= 0 ? 'cut' : guarding ? 'guard' : speed > 0.28 ? 'walk' : 'idle'
      const threat = pose === 'guard' ? this.guardThreat() : null
      this.hero.trackGuard(threat?.rig.base, threat?.rig.tip)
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
        s.stage >= 0 ? s.actionId : undefined, s.seq,
      )
      this.dispatchWeaponEvents(p.grounded)
      this.lastFace = p.facing
      const foot = this.hero.traveler?.footContacts[0]
      if (p.grounded && foot) {
        this.sound.step(track(foot.x, foot.z) < 1.5 ||
          foot.y - this.physics.height(foot.x, foot.z) > 0.22)
        if (++this.stepCount % 3 === 0) this.sound.cloak()
      }
    }
    if (this.map?.slash && s.active && !frozen && this.hero.exposed && this.mapCut !== s.seq) {
      this.mapCut = s.seq
      this.mapCutDirection.set(Math.sin(p.facing), 0, Math.cos(p.facing))
      this.map.slash({ origin: p.pos, forward: this.mapCutDirection })
    }
    if (!frozen && this.hero.exposed && (s.active || s.trailActive)) {
      const hand = s.spec.trailHand ?? 'main'
      if (this.passage?.arms==='petal' && s.stage!==3) {
        if(s.active && this.releasedStar!==s.seq) {
          this.releasedStar=s.seq
          this.stars.find(star=>!star.root.visible)?.launch(this.hero.base,p.facing,this.enemies,this.lock.target,
            (s.spec.damage??0)*(1+.045*(this.passage.level-1)),s.stage,s.seq)
        }
      } else if (hand !== 'offhand') this.sampleWeaponSweep(this.heroSweep, s.seq * 2, followup)
      if (hand !== 'main' && this.hero.offhandSweep)
        this.sampleWeaponSweep(this.hero.offhandSweep, s.seq * 2 + 1, followup)
    }
    if (oldStage === 3 && s.stage !== oldStage)
      this.slow = Math.min(this.slow, TUNE.combat.riposteEndRelease)
    for (const star of this.stars) star.advance(world,this.physics,this.enemies,this.onStar)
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
      if (!this.practice && e.spec.rank==='boss' && world>0) {
        if(e.state==='intro'){
          const previousPhase=(e.timer-world)/e.duration
          if(e.phase>=.45 && previousPhase<.45){
            this.sound.metal('flick')
            this.effects.signals.glint(e.rig.tip,vec.subVectors(e.rig.tip,e.rig.base).normalize(),true,.93,true)
          }
          if(e.phase>=.73 && previousPhase<.73){
            this.sound.enemyFoot(e.kind,pan,true)
            this.effects.dust(e.pos,22,1.47)
            this.effects.shock(e.pos,3.15,0xe6b055)
            this.pulse=Math.max(this.pulse,.42)
            this.emit('boss-arrival',e.id)
          }
        }
        if(e.state==='windup' && e.charge) this.effects.dust(e.pos,9,.98)
        if(e.state==='swing' && e.timer>=e.beat.contact*e.duration && e.timer-world<e.beat.contact*e.duration){
          this.effects.dust(e.pos,14,1.26)
          if(e.beat.red || e.second) this.effects.shock(e.pos,1.82,0xd89954)
          if(e.pos.distanceToSquared(p.pos)<25) this.pulse=Math.max(this.pulse,e.beat.red?.36:.18)
        }
      }
      if (!frozen && e.kind === 'beast' && e.feint > .8 && this.stepCount % 37 === e.id % 37)
        this.sound.enemyWake(e.kind, pan)
      if (e.stepSound && e.pos.distanceToSquared(p.pos) < 18 ** 2) {
        this.sound.enemyFoot(e.kind, pan)
        if (e.kind === 'guardian') this.effects.dust(e.pos, 5, 0.67)
      }
      if (e.phaseBurst) {
        this.effects.shock(e.pos, 4.5, 0xff9b68)
        this.effects.burst(mid.copy(e.pos).addScaledVector(up, 1.1), 32, 1.58, true)
        this.sound.swing(2)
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
      if (e.shot) this.launchArrow(e)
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
        const approach = this.arrowImpact(e) - TUNE.combat.whiteLead
        if (approach <= 0 && e.announceCue()) {
          e.whiteAt = this.elapsed
          this.sound.cue(e.kind, pan, !e.ranged)
          this.emit('wind-arrow-cue', e.id)
        }
        cue = e.cueShown ? approach : Math.max(TUNE.step, Math.min(cue, approach))
      }
      if (world > 0 && e.state === 'swing' && !e.rangedBeat && !e.radial && e.kind !== 'beast' &&
          e.phase < .77 && e.pos.distanceToSquared(p.pos) < 18 ** 2)
        this.effects.trails.add(e.rig.base, e.rig.tip, -e.id, e.beat.red ? 2 : 0)
      this.effects.warn(e.id, e.rig.base, e.rig.tip, cue, e.cueShown, e.beat.red, e.beat.danger)
      if (this.mode !== 'play') break
    }
    this.advanceArrows(world)
    for (let j = this.enemies.length - 1; j >= 0; j--) {
      const e = this.enemies[j]
      if (e.removed) {
        e.rig.dispose()
        this.effects.remove(e.id)
        this.enemies.splice(j, 1)
      }
    }
    this.effects.shadow(0, p.pos, this.physics.height(p.pos.x, p.pos.z), 1.31)
    this.effects.update(world, h)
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
