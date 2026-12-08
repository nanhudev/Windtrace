import { Vector3, Scene } from 'three'
import { Physics } from '../core/physics'
import { TUNE, clamp, rng, deltaAngle, damp } from '../core/config'
import { Input } from '../core/input'
import { Rig } from '../actors/rig'
import { Enemy, type EnemyKind } from '../actors/enemy'
import { height, track } from '../world/terrain'
import { Sword, swordContact } from './combat'
import { drawThree, waveKinds, type Upgrade } from './upgrades'
import { Effects } from '../render/effects'
import { Sound } from './audio'
export type Mode = 'title' | 'play' | 'pause' | 'reward' | 'won' | 'lost'
type Arc = {
  p: Vector3
  dir: Vector3
  life: number
  seen: Set<number>
  id: number
}
const contact = new Vector3(),
  mid = new Vector3(),
  vec = new Vector3(),
  l = new Vector3(),
  r = new Vector3()
export class Run {
  mode: Mode = 'title'
  hero = new Rig('traveler')
  sword = new Sword()
  enemies: Enemy[] = []
  owned = new Set<Upgrade>()
  choices: ReturnType<typeof drawThree> = []
  random = Math.random
  seed = 0
  wave = 0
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
  streak = 0
  distance = 0
  strideReady = false
  charged = false
  foot = 0
  stepCount = 0
  waveDelay = 0.4
  private uid = 0
  private lastFace = Math.PI
  private shotSeq = 0
  private arcs: Arc[] = []
  private target: Enemy | null = null
  private frozenStride = false
  debug = false
  events: { t: number; name: string; id?: number }[] = []
  changed = () => {}
  onEvent = (_name: string) => {}
  modeBeforePause: Mode = 'play'
  waveIntro = 0
  practice = false
  deathTime = 0
  constructor(
    public scene: Scene,
    public physics: Physics,
    public input: Input,
    public effects: Effects,
    public sound: Sound,
  ) {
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
    this.random = rng(seed)
    for (const e of this.enemies) {
      e.rig.dispose()
      this.effects.remove(e.id)
    }
    this.enemies = []
    this.arcs = []
    this.effects.particles = []
    this.effects.trails = []
    this.effects.hitboxes([])
    this.owned.clear()
    this.sword.reset()
    this.shotSeq = 0
    this.lastFace = Math.PI
    this.physics.crowd = this.enemies
    this.events = []
    this.target = null
    this.elapsed =
      this.worldTime =
      this.wave =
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
      this.streak =
      this.distance =
      this.foot =
      this.stepCount =
        0
    this.strideReady = this.charged = this.frozenStride = false
    this.hp = TUNE.health
    this.deathTime = 0
    this.physics.reset(0, 5)
    this.input.yaw = 0
    this.input.pitch = TUNE.camera.pitch
    this.sound.init()
    this.nextWave()
    this.setMode('play')
  }
  spawn(kind: EnemyKind, x: number, z: number) {
    const e = new Enemy(++this.uid, kind, x, z, this.random() * 6.28)
    e.face = Math.atan2(this.physics.pos.x - x, this.physics.pos.z - z)
    this.enemies.push(e)
    this.scene.add(e.rig.root)
    return e
  }
  nextWave() {
    this.wave++
    this.waveIntro = 2.5
    this.waveDelay = 0.38
    const kinds = this.practice
      ? (['roamer'] as EnemyKind[])
      : waveKinds(this.wave, this.random)
    const p = this.physics.pos,
      rot = this.physics.facing
    for (let i = 0; i < kinds.length; i++) {
      const a =
          rot +
          (i === 0 ? -0.12 : (i % 2 ? 1 : -1) * (0.4 + this.random() * 0.75)),
        d = this.practice
          ? 4.5
          : i === 0
            ? 5.4 + this.random() * 1.9
            : 9.0 + this.random() * 3
      let x = clamp(p.x + Math.sin(a) * d, -82, 82),
        z = clamp(p.z + Math.cos(a) * d, -82, 82)
      for (let j = 0; j < 20 && !this.physics.freeSpawn(x, z); j++) {
        const around = a + (j + 1) * 0.46
        x = clamp(p.x + Math.sin(around) * d, -83, 83)
        z = clamp(p.z + Math.cos(around) * d, -83, 83)
      }
      this.spawn(kinds[i], x, z)
    }
    this.emit('wave', this.wave)
    this.changed()
  }
  select(id: Upgrade) {
    if (this.mode !== 'reward' || !this.choices.some((c) => c.id === id)) return
    this.owned.add(id)
    if (id === 'haste') this.sword.speed *= 1.18
    if (id === 'timing') this.sword.window += 0.04
    this.hp = Math.min(TUNE.health, this.hp + 12)
    this.sound.choose()
    this.nextWave()
    this.setMode('play')
  }
  title() {
    for (const e of this.enemies) {
      e.rig.dispose()
      this.effects.remove(e.id)
    }
    this.enemies.length = 0
    this.effects.trails.length = this.effects.particles.length = 0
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
  private damage(e: Enemy, n: number, force: number) {
    if (e.state === 'dead') return
    vec.subVectors(e.pos, this.physics.pos)
    vec.y = 0
    vec.normalize()
    const died = e.take(Math.round(n), vec.x, vec.z, force)
    mid.copy(e.pos)
    mid.y += e.spec.h * 0.58
    this.effects.burst(mid, died ? 20 : 9, died ? 1.1 : 0.75, false)
    this.hits++
    this.emit('hit', e.id)
    if (died) {
      this.kills++
      this.emit('kill', e.id)
      if (this.owned.has('heal')) this.hp = Math.min(TUNE.health, this.hp + 8)
    }
  }
  private bladeHit(e: Enemy) {
    const s = this.sword
    this.damage(
      e,
      s.damage *
        (this.frozenStride ? 1.65 : 1) *
        (s.stage === 3 && this.charged ? 2 : 1),
      s.stage >= 2 || this.frozenStride ? 8 : 3,
    )
    this.sound.hit(s.stage >= 2)
    this.stop = Math.max(this.stop, TUNE.combat.hitstop)
    this.pulse = Math.max(this.pulse, 0.28)
    if (s.stage !== 3) return
    if (this.owned.has('ring'))
      for (const o of this.enemies)
        if (
          o !== e &&
          o.state !== 'dead' &&
          o.pos.distanceTo(e.pos) < 3.8 &&
          !s.seen.has(o.id)
        ) {
          s.seen.add(o.id)
          this.damage(o, 38, 6)
          this.effects.burst(o.rig.base, 10, 1, true)
        }
    if (this.owned.has('chain')) {
      const o = this.enemies
        .filter(
          (v) =>
            v !== e &&
            v.state !== 'dead' &&
            !s.seen.has(v.id) &&
            v.pos.distanceTo(e.pos) < 7,
        )
        .sort(
          (a, b) =>
            a.pos.distanceToSquared(e.pos) - b.pos.distanceToSquared(e.pos),
        )[0]
      if (o) {
        s.seen.add(o.id)
        this.damage(o, 43, 5)
        for (let j = 0; j < 10; j++) {
          mid.lerpVectors(e.rig.base, o.rig.base, j / 9)
          this.effects.burst(mid, 2, 0.45, true)
        }
      }
    }
    this.slow = Math.min(this.slow, TUNE.combat.riposteHitRelease)
    this.charged = false
    this.emit('riposte-hit', e.id)
  }
  private enemyContact(e: Enemy) {
    e.landed = true
    const p = this.physics.pos
    if (this.sword.guardLeft > 0) {
      this.sword.parry()
      e.break()
      this.target = e
      this.parries++
      this.streak++
      this.stop = TUNE.combat.parryStop
      this.slow = TUNE.combat.slowDuration
      this.pulse = 1
      this.guardFX = TUNE.combat.counterGrace
      mid.copy(contact)
      this.effects.clash(mid, this.input.yaw)
      this.effects.burst(mid, 64, 1.58, true)
      this.sound.parry()
      this.emit('parry', e.id)
      return
    }
    if (this.hurt > 0) return
    this.hp = Math.max(0, this.hp - e.spec.damage)
    this.taken++
    this.streak = 0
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
      this.input.strike = this.input.guard = this.input.jump = 0
      if (this.deathTime === 0) this.setMode('lost')
      return
    }
    this.waveIntro = Math.max(0, this.waveIntro - h)
    this.guardFX = Math.max(0, this.guardFX - h)
    this.hurt = Math.max(0, this.hurt - h)
    this.pulse = Math.max(0, this.pulse - h * 5)
    const frozen = this.stop > 0
    this.stop = Math.max(0, this.stop - h)
    if (!frozen) this.slow = Math.max(0, this.slow - h)
    this.film = damp(
      this.film,
      this.slow > 0.02 ? 1 : 0,
      this.slow > 0.02 ? TUNE.combat.filmFadeIn : TUNE.combat.filmFadeOut,
      h,
    )
    const world = frozen ? 0 : h * (this.slow > 0 ? TUNE.combat.slow : 1),
      actor = frozen ? 0 : h * (this.slow > 0 ? TUNE.combat.parryActorRate : 1)
    this.worldTime += world
    const i = this.input,
      s = this.sword,
      p = this.physics,
      oldStage = s.stage
    s.tick(h, actor, i.strike > 0, i.guard > 0)
    i.strike = i.guard = 0
    if (s.started) {
      this.sound.swing(s.stage)
      this.emit(s.stage === 3 ? 'counter' : 'swing-' + s.stage)
      this.frozenStride = this.strideReady
      if (this.frozenStride) this.distance = 0
      this.strideReady = false
      if (s.stage === 3) {
        this.counters++
        this.charged = this.owned.has('spirit') && this.streak >= 2
        if (this.charged) this.streak = 0
      }
      if (s.stage === 2 && this.owned.has('wave')) this.shotSeq = s.seq
    }
    if (!frozen) {
      const [dx, dz] = i.direction(),
        moving = Math.abs(dx) + Math.abs(dz) > 0.01
      if (s.stage >= 0 && !moving) {
        const target = s.stage === 3 ? this.target : this.nearest()
        if (
          target &&
          target.state !== 'dead' &&
          target.pos.distanceTo(p.pos) < (s.stage === 3 ? 4.5 : 2.65)
        ) {
          const diff = deltaAngle(
            p.facing,
            Math.atan2(target.pos.x - p.pos.x, target.pos.z - p.pos.z),
          )
          if (s.stage === 3 || Math.abs(diff) < 0.78)
            p.facing += clamp(
              diff,
              -actor * (s.stage === 3 ? 24 : 9),
              actor * (s.stage === 3 ? 24 : 9),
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
      p.tick(
        actor,
        dx,
        dz,
        i.jump > 0,
        runSpeed,
        s.drive,
        s.stage >= 0 ? 8 : TUNE.move.turn,
      )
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
      )
      this.lastFace = p.facing
      if (speed > 6.9 && this.owned.has('stride')) {
        this.distance += speed * actor
        this.strideReady = this.distance >= 7
      }
      if (p.grounded) {
        this.foot += speed * actor
        if (this.foot > 1.94) {
          this.foot %= 1.94
          this.sound.step(
            track(p.pos.x, p.pos.z) < 1.5 ||
              p.pos.y - height(p.pos.x, p.pos.z) > 0.2,
          )
          if (++this.stepCount % 3 === 0) this.sound.cloak()
        }
      }
    }
    if (this.shotSeq && s.seq === this.shotSeq && s.active) {
      const pos = p.pos.clone()
      pos.y += 1
      this.arcs.push({
        p: pos,
        dir: new Vector3(Math.sin(p.facing), 0, Math.cos(p.facing)),
        life: 0.36,
        seen: new Set(),
        id: 100000 + s.seq,
      })
      this.shotSeq = 0
    }
    if (s.active && !frozen) {
      this.effects.trail(this.hero.base, this.hero.tip, s.seq, s.stage === 3)
      for (const e of this.enemies) {
        if (
          e.state === 'dead' ||
          s.seen.has(e.id) ||
          e.pos.distanceToSquared(p.pos) > 12
        )
          continue
        if (
          swordContact(
            this.hero.prevBase,
            this.hero.prevTip,
            this.hero.base,
            this.hero.tip,
            e.pos,
            e.spec.r,
            e.spec.h,
          )
        ) {
          s.seen.add(e.id)
          this.bladeHit(e)
        }
      }
    }
    if (oldStage === 3 && s.stage !== 3) this.slow = Math.min(this.slow, TUNE.combat.riposteEndRelease)
    for (const a of this.arcs) {
      a.life -= world
      a.p.addScaledVector(a.dir, world * 22)
      l.set(-a.dir.z, 0, a.dir.x).multiplyScalar(1.0).add(a.p)
      r.copy(a.p).multiplyScalar(2).sub(l)
      this.effects.trail(l, r, a.id, true)
      for (const e of this.enemies) {
        if (e.state === 'dead' || a.seen.has(e.id)) continue
        mid.copy(e.pos)
        mid.y += e.spec.h * 0.48
        if (a.p.distanceToSquared(mid) < 2.4) {
          a.seen.add(e.id)
          this.damage(e, 25, 3)
        }
      }
    }
    this.arcs = this.arcs.filter((a) => a.life > 0)
    let occupied = this.enemies.filter(
      (e) => e.state === 'windup' || e.state === 'swing',
    ).length
    const tokens = this.wave >= 3 ? 2 : 1
    for (const e of this.enemies) {
      const old = e.state
      e.tick(world, p.pos, this.enemies, occupied < tokens, this.physics)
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
      const warning =
        e.state === 'windup'
          ? e.warned
            ? 1
            : 0.15 + 0.3 * e.phase
          : e.state === 'swing' && e.phase < 0.4
            ? 1 - e.phase * 1.6
            : 0
      this.effects.warn(e.id, e.rig.tip, warning)
      this.effects.shadow(e.id, e.pos, height(e.pos.x, e.pos.z), e.spec.r * 3)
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
    this.effects.update(frozen ? 0 : this.slow > 0 ? h * 0.55 : h)
    if (this.mode === 'play' && this.enemies.length === 0) {
      this.waveDelay -= h
      if (this.waveDelay <= 0) {
        if (this.practice) {
          this.nextWave()
        } else if (this.wave >= 4) {
          this.emit('victory')
          this.setMode('won')
        } else {
          this.choices = drawThree(this.owned, this.random)
          this.setMode('reward')
        }
      }
    }
  }
}
