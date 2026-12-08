import { Vector3, Scene } from 'three'
import { Physics } from '../core/physics'
import { TUNE, WIND_SLASH_STAGE, clamp, deltaAngle, damp } from '../core/config'
import { Input } from '../core/input'
import { Rig } from '../actors/rig'
import { sheathFocus } from '../actors/scabbard'
import { Enemy, type EnemyKind } from '../actors/enemy'
import { height, track } from '../world/terrain'
import {
  Sword,
  swordContact,
  windSlashContact,
  windSlashHit,
  windSlashRadius,
} from './combat'
import { camps, closestCamp, Growth, totalFoes } from './field'
import { Fragments } from './fragments'
import { findCut, sweepPlane, type ContactPlane, type Sweep } from './cut-geometry'
import { Effects } from '../render/effects'
import { Sound } from './audio'
export type Mode = 'title' | 'play' | 'pause' | 'won' | 'lost'
type Strike = {
  point: Vector3
  sweep: Sweep
  cut?: ContactPlane
}
const contact = new Vector3(),
  mid = new Vector3(),
  vec = new Vector3(),
  windSight = new Vector3(),
  windDirection = new Vector3(),
  impactDir = new Vector3()
export class Run {
  mode: Mode = 'title'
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
    return this.enemies.some((e) => e.alert)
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
  pulse = 0
  hurt = 0.0
  guardFX = 0
  windSlashNotice = 0
  windSlashDamage = 0
  windSlashExecuted = false
  stepCount = 0
  private uid = 0
  private lastFace = Math.PI
  private target: Enemy | null = null
  private windSlashOrigin = new Vector3()
  private windSlashFacing = 0
  private windSlashFront = 0
  debug = false
  events: { t: number; name: string; id?: number }[] = []
  changed = () => {}
  onEvent = (_name: string) => {}
  cameraImpulse = (_direction: Vector3, _strength: number) => {}
  modeBeforePause: Mode = 'play'
  practice = false
  deathTime = 0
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
    public scene: Scene,
    public physics: Physics,
    public input: Input,
    public effects: Effects,
    public sound: Sound,
  ) {
    this.fragments = new Fragments(scene, physics)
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
  setMode(mode: Mode) {
    this.mode = mode
    this.input.setActive(mode === 'play')
    this.changed()
  }
  start(seed = (Math.random() * 4294967295) >>> 0, practice = false) {
    this.practice = practice
    this.seed = seed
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
    this.target = null
    this.windSlashExecuted = false
    this.windSlashDamage = this.windSlashFront = 0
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
    this.input.yaw = 0
    this.input.pitch = TUNE.camera.pitch
    this.input.firstPerson = false
    this.sound.init()
    if (practice) this.spawn('roamer', -0.45, 0.52)
    else
      camps.forEach((c, camp) =>
        c.posts.forEach(([kind, x, z, patrol]) => {
          let px = x,
            pz = z
          for (let i = 1; i <= 32 && !this.physics.freeSpawn(px, pz); i++) {
            const r = 0.35 * Math.sqrt(i)
            px = x + Math.cos(i * 2.39996) * r
            pz = z + Math.sin(i * 2.39996) * r
          }
          this.spawn(kind, px, pz, camp, patrol)
        }),
      )
    this.hero.update(0, this.physics.pos, this.physics.facing, 0, true, 0)
    this.setMode('play')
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
        if (e.camp === camp && e.state !== 'returning') e.wake()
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
    if (this.mode === 'play') {
      this.modeBeforePause = 'play'
      this.setMode('pause')
    }
  }
  resume() {
    if (this.mode === 'pause') this.setMode(this.modeBeforePause)
  }
  private nearest() {
    let e: Enemy | null = null,
      d = Infinity
    for (const o of this.enemies) {
      const dist = o.pos.distanceToSquared(this.physics.pos)
      if (o.state !== 'dead' && dist < d) {
        e = o
        d = dist
      }
    }
    return e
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
      this.sword.stage === WIND_SLASH_STAGE ? strike.sweep.a1 : strike.sweep.b0,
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
    const hit =
      'damage' in spec
        ? { damage: spec.damage, execute: false }
        : windSlashHit(e.hp, e.spec.hp, e.spec.rank)
    const firstHit = !windSlash || this.windSlashDamage === 0
    const firstExecution = hit.execute && !this.windSlashExecuted
    const hpBefore = e.hp
    if (firstHit) this.hero.motion.contact(s.stage)
    impactDir.subVectors(sweep.b1, sweep.b0).normalize()
    if (s.stage >= 3) this.cameraImpulse(impactDir, windSlash ? .24 : .19)
    e.rig.recoil(impactDir, s.stage >= 2 ? 11 : 8)
    this.damage(
      e,
      hit.damage,
      s.stage >= 2 ? 8 : 3,
      { sweep, cut, point: cut?.point ?? contact },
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
    } else if (firstHit) {
      this.sound.hit(s.stage >= 2)
    }
    if (firstHit || firstExecution) {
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
  }
  private advanceWindSlash() {
    const s = this.sword, spec = TUNE.combat.windSlash
    const previous = this.windSlashFront
    const front = windSlashRadius(s.phase)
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
      if (!windSlashContact(
        origin, facing, previous, front, e.pos, e.spec.r, e.spec.h, contact,
      ))
        continue
      windDirection.subVectors(contact, windSight)
      const distance = windDirection.length()
      if (
        distance > 0.06 &&
        this.physics.blocked(windSight, windDirection.multiplyScalar(1 / distance), distance)
      )
        continue

      const sideX = Math.cos(facing),
        sideZ = -Math.sin(facing)
      const across = new Vector3(sideX, -spec.slope, sideZ).multiplyScalar(e.spec.r + 0.42)
      windDirection.set(contact.x - origin.x, 0, contact.z - origin.z)
      if (windDirection.lengthSq() < 0.001)
        windDirection.set(Math.sin(facing), 0, Math.cos(facing))
      windDirection.normalize()
      windDirection.y = -spec.slope * (windDirection.x * sideX + windDirection.z * sideZ)
      windDirection.multiplyScalar(e.spec.r + 0.19)
      const sweep = {
        a0: contact.clone().sub(across).sub(windDirection),
        b0: contact.clone().add(across).sub(windDirection),
        a1: contact.clone().sub(across).add(windDirection),
        b1: contact.clone().add(across).add(windDirection),
      }
      s.seen.add(e.id)
      this.bladeHit(e, sweep, undefined)
    }
  }
  private enemyContact(e: Enemy) {
    e.landed = true
    const p = this.physics.pos
    if (this.sword.guardLeft > 0) {
      this.sword.parry()
      impactDir.subVectors(e.rig.tip, e.rig.prevTip).normalize()
      this.cameraImpulse(impactDir, .085)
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
      this.emit('parry', e.id)
      return
    }
    if (this.hurt > 0 || this.ending > 0) return
    this.hp = Math.max(0, this.hp - e.spec.damage)
    this.taken++
    this.sword.hit()
    this.hurt = 0.49
    this.sound.hurt()
    this.pulse = 0.5
    this.stop = 0.038
    this.emit('hurt', e.id)
    if (this.hp === 0) {
      this.emit('death')
      this.deathTime = 0.64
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
        1 - this.deathTime / 0.64,
      )
      this.effects.update(h)
      this.pulse = Math.max(0, this.pulse - h * 4)
      this.film = damp(this.film, 0.38, 5, h)
      this.input.strike = this.input.guard = this.input.jump = this.input.windSlash = 0
      if (this.deathTime === 0) this.setMode('lost')
      return
    }
    this.watchPosts()
    this.xpNotice = Math.max(0, this.xpNotice - h)
    this.guardFX = Math.max(0, this.guardFX - h)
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
    const pressedCut = i.strike > 0,
      pressedGuard = i.guard > 0
    s.tick(h, actor, pressedCut, pressedGuard, pressedWindSlash)
    const windSlash = s.stage === WIND_SLASH_STAGE
    const followup = s.stage >= 3
    const close = this.enemies.some(
      (e) =>
        e.alert && e.pos.distanceToSquared(p.pos) < TUNE.carry.alertRange ** 2,
    )
    this.hero.carry.intent(
      h,
      this.fighting,
      close,
      pressedCut || s.started,
      pressedGuard,
      !!i.sheath,
      s.stage >= 0 || s.guardLeft > 0 || s.stun > 0,
      this.elapsed - this.lastKill < 2.4,
    )
    i.sheath = 0
    i.strike = i.guard = i.windSlash = 0
    if (s.started) {
      if (windSlash) {
        this.windSlashFront = this.windSlashDamage = this.windSlashNotice = 0
        this.windSlashExecuted = false
        this.sound.metal('flick')
        this.emit('wind-slash')
      } else {
        this.sound.swing(s.stage)
        this.emit(s.stage === 3 ? 'counter' : 'swing-' + s.stage)
      }
      if (followup) this.counters++
    }
    if (!frozen) {
      const [dx, dz] = i.direction(),
        moving = Math.abs(dx) + Math.abs(dz) > 0.01,
        turn = s.stage >= 0 ? 8 : TUNE.move.turn
      if (i.firstPerson) {
        const angle = deltaAngle(p.facing, i.yaw + Math.PI)
        p.facing += clamp(angle, -turn * actor, turn * actor)
      } else if (s.stage >= 0 && !moving) {
        const target = followup ? this.target : this.nearest()
        if (
          target &&
          target.state !== 'dead' &&
          target.pos.distanceTo(p.pos) < (followup ? 4.5 : 2.65)
        ) {
          const diff = deltaAngle(
            p.facing,
            Math.atan2(target.pos.x - p.pos.x, target.pos.z - p.pos.z),
          )
          if (followup || Math.abs(diff) < 0.78)
            p.facing += clamp(
              diff,
              -actor * (followup ? 24 : 9),
              actor * (followup ? 24 : 9),
            )
        }
      }
      const runSpeed =
        s.stun > 0
          ? 2.1
          : s.stage >= 0
            ? 4.3
            : s.guardLeft > 0
              ? 5.6
              : TUNE.move.speed
      this.fragments.beforeStep()
      p.tick(
        actor,
        dx,
        dz,
        i.jump > 0,
        runSpeed,
        s.drive,
        i.firstPerson ? 0 : turn,
        world,
      )
      this.fragments.step(world)
      i.jump = 0
      const speed = Math.hypot(p.vel.x, p.vel.z)
      this.hero.update(
        actor,
        p.pos,
        p.facing,
        speed,
        p.grounded,
        p.vel.y,
        s.stun > 0
          ? 'stagger'
          : s.stage >= 0
            ? 'cut'
            : s.guardLeft > 0 || s.guardCD > 0.26 || this.guardFX > 0.58
              ? 'guard'
              : speed > 0.28
                ? 'walk'
                : 'idle',
        s.phase,
        Math.max(0, s.stage),
        (deltaAngle(this.lastFace, p.facing) / Math.max(0.002, actor)) * 0.08,
        p.land,
        p,
      )
      this.lastFace = p.facing
      for (const foot of this.hero.locomotion!.contacts) {
        this.sound.step(
          track(foot.x, foot.z) < 1.5 || foot.y - height(foot.x, foot.z) > 0.16,
        )
        if (++this.stepCount % 3 === 0) this.sound.cloak()
      }
    }
    const { base, prevBase, tip, prevTip } = this.hero
    if (
      !frozen &&
      this.hero.carry.state === 'drawn' &&
      s.stage >= 0 &&
      s.phase >= s.spec.open &&
      s.phase <= s.spec.close + 0.1
    ) {
      this.effects.bladeTrace(base, tip, prevTip, s.seq, s.stage)
    }
    if (windSlash && !frozen && this.hero.exposed && s.phase >= s.spec.open) {
      this.advanceWindSlash()
    } else if (!windSlash && s.active && !frozen && this.hero.exposed) {
      const sweep: Sweep = { a0: prevBase, b0: prevTip, a1: base, b1: tip }
      for (const e of this.enemies) {
        if (
          e.state === 'dead' ||
          s.seen.has(e.id) ||
          e.pos.distanceToSquared(p.pos) > 12
        )
          continue
        if (
          swordContact(
            prevBase,
            prevTip,
            base,
            tip,
            e.pos,
            e.spec.r,
            e.spec.h,
            0.09,
            contact,
          )
        ) {
          let cut: ContactPlane | undefined
          if (s.stage === 3) {
            e.rig.root.position.copy(e.pos)
            const exact = findCut(e.rig.root, sweep, contact)
            if (!exact) continue
            cut = exact
          }
          s.seen.add(e.id)
          this.bladeHit(e, sweep, cut)
        }
      }
    }
    if (oldStage >= 3 && s.stage !== oldStage)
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
      this.effects.warn(e.id, e.rig.base, e.rig.tip, e.secondsToCue)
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
    if (this.ending > 0 && this.mode === 'play') {
      this.ending = Math.max(0, this.ending - h)
      if (this.ending === 0) {
        this.emit('victory')
        this.setMode('won')
      }
    }
  }
}
