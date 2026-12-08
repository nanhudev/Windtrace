import { Vector3 } from 'three'
import type { Run } from './run'
import { TUNE } from '../core/config'
import { sheathPhases } from '../actors/scabbard'
import { report } from '../core/capture'
import { height } from '../world/terrain'
import { camps, totalFoes } from './field'

export async function fieldChecks(g: Run) {
  const cases: { name: string; pass: boolean; detail: unknown }[] = []
  const expect = (name: string, pass: boolean, detail: unknown) =>
    cases.push({ name, pass, detail })
  const tick = (n: number, cb?: (i: number) => void) => {
    for (let i = 0; i < n && g.mode === 'play'; i++) {
      cb?.(i)
      g.tick(TUNE.step)
    }
  }
  const key = (code: string) => {
    for (const type of ['keydown', 'keyup'])
      document.dispatchEvent(
        new KeyboardEvent(type, { code, bubbles: true, cancelable: true }),
      )
  }
  const tap = (button: number) => {
    g.input.canvas.dispatchEvent(new PointerEvent('pointerdown', { button }))
    window.dispatchEvent(new PointerEvent('pointerup', { button }))
  }
  const start = () => g.start(20208)
  start()
  const initial = g.enemies.map((e) => [e.id, e.kind, e.home.x, e.home.z])
  tick(100)
  expect(
    '固定驻点与开局警戒',
    g.enemies.length === totalFoes &&
      !g.fighting &&
      g.enemies.every((e) => g.physics.freeSpawn(e.home.x, e.home.z)),
    initial,
  )
  g.start(33317)
  expect(
    '换种子时驻点与编号一致',
    JSON.stringify(initial) ===
      JSON.stringify(g.enemies.map((e) => [e.id, e.kind, e.home.x, e.home.z])),
    { sites: camps.length, total: totalFoes },
  )
  const post = g.enemies.find((e) => e.camp === 4)!
  g.physics.reset(post.home.x, post.home.z + 0.7)
  tick(2)
  const calm = g.enemies.filter((e) => e.camp === 5).every((e) => !e.alert)
  expect(
    '同一驻点唤醒并隔离远处敌人',
    calm && g.enemies.filter((e) => e.camp === 4).every((e) => e.alert),
    g.enemies.filter((e) => e.alert).map((e) => e.camp),
  )
  post.take(12, 0, 0, 0)
  const wounded = post.hp
  g.physics.reset(57, 48)
  tick(700)
  expect(
    '脱战回位保留伤势',
    !post.alert && post.hp === wounded && post.pos.distanceTo(post.home) < 1.6,
    {
      state: post.state,
      distance: post.pos.distanceTo(post.home),
      hp: post.hp,
    },
  )
  start()
  g.physics.reset(0, 31)
  tick(3)
  const mouth = g.hero.nodes.Mouth,
    weapon = g.hero.nodes.Weapon,
    guard = new Vector3(0, 0, 0.129)
  const fit = weapon
    .localToWorld(guard.clone())
    .distanceTo(mouth.getWorldPosition(new Vector3()))
  expect(
    '归鞘刀镡贴合鞘口',
    g.hero.carry.state === 'sheathed' &&
      weapon.parent === g.hero.nodes.Sheath &&
      fit < 0.003,
    { fit },
  )
  tap(0)
  tick(1)
  const first = { state: g.hero.carry.state, stage: g.sword.stage }
  tick(12)
  expect(
    '归鞘左键同一步启动居合',
    first.state === 'drawing' &&
      first.stage === 0 &&
      g.hero.carry.state === 'drawn' &&
      weapon.parent === g.hero.nodes.HandR,
    first,
  )
  tick(44)
  const sheathStart = g.elapsed,
    worldAtSheathStart = g.worldTime
  const hiltBefore = g.hero.root.worldToLocal(weapon.getWorldPosition(new Vector3()))
  key('KeyR')
  tick(1)
  const firstStep = g.hero.root.worldToLocal(weapon.getWorldPosition(new Vector3()))
    .distanceTo(hiltBefore)
  const at = g.physics.pos.clone()
  g.input.keys.add('KeyW')
  key('Space')
  let peak = 0,
    slideError = 0,
    holdFrames = 0,
    slowest = 1,
    seatError: number | undefined
  const socket = new Vector3(),
    collar = new Vector3(),
    insertion: number[] = []
  tick(112, () => {
    peak = Math.max(peak, g.physics.pos.y - at.y)
    slowest = Math.min(slowest, g.worldRate)
    if (g.hero.carry.state === 'sheathing') {
      const phase = g.hero.carry.phase
      if (phase >= sheathPhases.align && phase < sheathPhases.slide &&
          weapon.parent === g.hero.nodes.Sheath && g.hero.scabbard?.sliding === 1)
        holdFrames++
      if (phase >= sheathPhases.slide && phase <= sheathPhases.seat)
        insertion.push(g.hero.scabbard!.sliding)
      if (phase > 0.55 && phase < 0.84)
        slideError = Math.max(
          slideError,
          Math.hypot(weapon.position.x, weapon.position.z),
        )
    }
    if (seatError === undefined && g.events.at(-1)?.name === 'seat')
      seatError = weapon.localToWorld(collar.copy(guard)).distanceTo(mouth.getWorldPosition(socket))
  })
  g.input.keys.clear()
  expect(
    '收刀中跑跳和鞘轴滑入',
    at.distanceTo(g.physics.pos) > 3 &&
      peak > 0.8 &&
      slideError < 0.002 &&
      g.hero.carry.state === 'sheathed',
    { meters: at.distanceTo(g.physics.pos), peak, slideError },
  )
  const beats = g.events.filter((event) =>
    event.t >= sheathStart && (event.name === 'slide' || event.name === 'seat'),
  )
  const worldDelay = g.elapsed - sheathStart - (g.worldTime - worldAtSheathStart)
  expect(
    '贴鞘短停，慢入后同步扣合一次',
    holdFrames >= 6 && slowest <= 0.55 && worldDelay > 0.095 &&
      beats.length === 2 && beats[0].name === 'slide' && beats[1].name === 'seat' &&
      beats[1].t - beats[0].t > 0.29 && seatError !== undefined && seatError < 0.003 &&
      g.worldRate === 1,
    { holdFrames, slowest, worldDelay, beats, seatError },
  )
  const speed = insertion.slice(1).map((s, i) => insertion[i] - s)
  const fastest = speed.indexOf(Math.max(...speed))
  const accelerates = speed.slice(0, fastest).every((s, i) => s <= speed[i + 1] + 1e-6)
  const decelerates = speed.slice(fastest, -1).every((s, i) => s >= speed[fastest + i + 1] - 1e-6)
  expect(
    '收刀接续持刀位置并连续滑入',
    firstStep < 0.02 && fastest > 3 && fastest < speed.length - 4 &&
      speed.every((s) => s > 0) && accelerates && decelerates,
    { firstStep, frameCount: insertion.length, fastest, accelerates, decelerates },
  )
  const cancels = []
  for (const [phase, button] of [
    [0.08, 0],
    [0.38, 2],
    [0.67, 0],
    [0.94, 2],
  ]) {
    g.sword.reset()
    g.hero.carry.draw('alert')
    tick(40)
    const start = g.elapsed
    key('KeyR')
    tick(1)
    tick(Math.floor(phase * g.hero.carry.duration / TUNE.step))
    const prior = g.hero.carry.state
    if (button === 2) key('KeyQ')
    else tap(0)
    tick(1)
    cancels.push({
      prior,
      state: g.hero.carry.state,
      live: button === 2 ? g.sword.guardLeft > 0 : g.sword.stage === 0,
      seats: g.events.filter((event) => event.name === 'seat' && event.t >= start).length,
      expectsSeat: phase >= sheathPhases.seat,
    })
    tick(78)
  }
  expect(
    '四个收刀相位即时取消',
    cancels.every(
      (c) => c.prior === 'sheathing' && c.state === 'drawing' && c.live &&
        c.seats === Number(c.expectsSeat),
    ),
    cancels,
  )
  tick(570)
  expect('闲置自动归鞘', g.hero.carry.state === 'sheathed', {
    state: g.hero.carry.state,
  })
  start()
  const enemy = g.enemies[0]
  enemy.pos.set(0, height(0, 3.34), 3.34)
  enemy.face = 0
  enemy.camp = -1
  enemy.wake()
  enemy.rig.carry.advance(0.26)
  enemy.wind()
  let defend = -1,
    after = -1
  const physicalPath: { age: number; pieces: unknown[] }[] = []
  let contactTime = -1
  tick(380, () => {
    if (g.fragments.last && contactTime < 0) contactTime = g.elapsed
    const age = g.elapsed - contactTime
    if (
      contactTime >= 0 &&
      physicalPath.length < 5 &&
      age >= [0, 0.13, 0.39, 0.82, 1.58][physicalPath.length]
    ) {
      physicalPath.push({
        age,
        pieces: g.fragments.pieces.map((p) => ({
          pos: p.body.translation(),
          vel: p.body.linvel(),
          angular: p.body.angvel(),
          mass: p.body.mass(),
          bounds: p.mesh.geometry.boundingSphere?.radius,
          visible: p.mesh.visible,
        })),
      })
    }
    if (enemy.flash) defend = g.elapsed + 0.078
    if (defend >= 0 && g.elapsed >= defend) {
      key('KeyQ')
      defend = -1
    }
    if (g.parries && after < 0) after = g.elapsed + 0.09
    if (after >= 0 && after < 800 && g.elapsed >= after) {
      tap(0)
      after = 999
    }
  })
  const struck = g.fragments.last && { ...g.fragments.last }
  const bonus = g.growth.earned
  expect(
    '真实防反反击击杀、截面与双刚体',
    g.parries > 0 &&
      g.kills === 1 &&
      !!struck &&
      struck.caps > 0 &&
      struck.shapes.every((n) => n > 0) &&
      bonus === 30,
    {
      struck,
      bonus,
      parries: g.parries,
      kills: g.kills,
      counters: g.counters,
      physicalPath,
    },
  )
  g.physics.reset(63, 49)
  tick(330)
  g.physics.reset(-3.5, -7.6)
  tick(12)
  expect(
    '重访驻点不刷新、不重复发经验',
    g.defeated.has(enemy.id) &&
      !g.enemies.includes(enemy) &&
      g.enemies.length === totalFoes - 1 &&
      g.growth.earned === bonus,
    { remaining: g.remaining, bonus },
  )
  const profiles = []
  for (const kind of ['roamer', 'beast', 'guardian', 'duelist'] as const) {
    start()
    const foe = g.enemies.find((e) => e.kind === kind)!
    foe.camp = -1
    foe.wake()
    foe.pos.set(0, height(0, 3.48), 3.48)
    foe.previous.copy(foe.pos)
    foe.face = 0
    foe.hp = 1
    foe.enter('broken', 8)
    // The posed target is on the actor's forward axis. Exercise the finite blade sweep.
    g.sword.parry()
    tick(4)
    tap(0)
    tick(155)
    const parts = g.fragments.pieces
    profiles.push({
      kind,
      caps: g.fragments.last?.caps ?? 0,
      parts: parts.length,
      segments: parts.reduce((sum, p) => sum + p.segments.length, 0),
      colliders: parts.map((p) => p.body.numColliders()),
      travel: parts.map((p) =>
        Math.hypot(
          p.body.translation().x - foe.pos.x,
          p.body.translation().z - foe.pos.z,
        ),
      ),
    })
  }
  expect(
    '四种原始 GLB 的反击切面与落点',
    profiles.every(
      (p) => p.parts === 2 && p.caps > 0 && p.segments > 4 && p.travel.every((d) => d < 6),
    ),
    profiles,
  )
  start()
  const ordinary = g.enemies[0]
  ordinary.pos.set(0, height(0, 3.42), 3.42)
  ordinary.hp = 1
  ordinary.camp = -1
  ordinary.enter('broken', 10)
  tap(0)
  tick(85)
  const severed = g.events.some((event) => event.name === 'sever' && event.id === ordinary.id)
  expect(
    '普通一段斩击也切开倒地并发放基础经验',
    g.kills === 1 &&
      severed &&
      g.fragments.pieces.length === 2 &&
      g.growth.earned === 25,
    { kills: g.kills, xp: g.growth.earned, severed },
  )
  const other = g.enemies[0]
  other.pos.set(0, height(0, 3.35), 3.35)
  other.hp = 1
  other.camp = -1
  other.enter('broken', 10)
  g.physics.reset(0, 5)
  g.hp = 52
  tap(0)
  tick(70)
  key('KeyE')
  tick(1)
  expect(
    '升级直接回血，战斗继续',
    g.mode === 'play' && g.growth.level === 2 && g.hp === 64 && g.sword.stage < 0,
    { level: g.growth.level, hp: g.hp, mode: g.mode, stage: g.sword.stage },
  )
  const combos = []
  for (const stage of [1, 2]) {
    start()
    const foe = g.enemies[0]
    foe.pos.set(0, height(0, 3.42), 3.42)
    foe.hp = stage === 1 ? 24 : 51
    foe.camp = -1
    foe.enter('broken', 10)
    tap(0)
    let finisher = -1
    tick(160, () => {
      if (g.kills && finisher < 0) finisher = g.sword.stage
      if (g.sword.stage >= 0 && g.sword.stage < stage && g.sword.phase > 0.49) tap(0)
    })
    combos.push({ stage, finisher, kills: g.kills, caps: g.fragments.last?.caps ?? 0, xp: g.growth.earned })
  }
  expect(
    '二段与三段终结击均能切开同一目标',
    combos.every((c) => c.finisher === c.stage && c.kills === 1 && c.caps > 0 && c.xp === 25),
    combos,
  )
  start()
  const boss = g.enemies.find((e) => e.kind === 'duelist')!
  g.physics.reset(boss.home.x, boss.home.z + 1.52)
  boss.hp = 1
  boss.enter('broken', 12)
  tap(0)
  tick(350)
  expect(
    '直取残塔触发部分清剿胜利',
    g.mode === 'won' && g.kills === 1 && g.remaining === 12,
    {
      mode: g.mode,
      kills: g.kills,
      remaining: g.remaining,
      level: g.growth.level,
    },
  )
  start()
  expect(
    '新挑战恢复固定名册并归零成长',
    g.remaining === 13 &&
      g.growth.level === 1 &&
      g.growth.earned === 0 &&
      g.fragments.pieces.length === 0,
    { remaining: g.remaining, level: g.growth.level },
  )
  g.start(571, true)
  tick(3700)
  const died = g.mode === 'lost'
  if (died)
    document.querySelector<HTMLElement>('[data-action="retry"]')?.click()
  expect(
    '试炼死亡与重新挑战',
    died && g.mode === 'play' && g.hp === 100 && g.fieldCount === 1,
    { died, mode: g.mode, hp: g.hp },
  )
  start()
  const p = g.physics
  const sampleX = 47, sampleZ = 35, deck = height(sampleX, sampleZ) + 2
  const platform = p.block(sampleX, deck - 0.2, 30, 17, 0.2, 25)
  const feet = new Vector3(sampleX, deck + 0.022, sampleZ)
  const capsule = feet.clone().add(new Vector3(0, 0.86, 0))
  p.pos.copy(feet)
  p.previous.copy(feet)
  p.body.setTranslation(capsule, true)
  p.body.setNextKinematicTranslation(capsule)
  p.world.step()
  const gait = g.hero.locomotion!
  const sole = new Vector3()
  let samples = 0, worstSlip = 0
  g.input.keys.add('KeyW')
  tick(160, (i) => {
    if (i < 46) return
    for (const foot of gait.feet) {
      if (!foot.planted) continue
      samples++
      foot.ankle.localToWorld(sole.set(0, -0.092, 0.132))
      worstSlip = Math.max(worstSlip, sole.distanceTo(foot.plant))
    }
  })
  const runningSpeed = gait.speed
  const steps = g.stepCount
  g.input.keys.delete('KeyW')
  tick(45)
  const stoppedSpeed = gait.speed
  const stoppedSteps = g.stepCount
  tick(30)
  expect(
    '高速跑锁住支撑脚，急停后脚步声随实际位移停止',
    samples >= 30 && worstSlip < 0.03 && runningSpeed > 8 &&
      steps >= 4 && stoppedSpeed < 0.15 && g.stepCount === stoppedSteps,
    { samples, worstSlip, runningSpeed, steps, stoppedSpeed },
  )
  p.world.removeCollider(platform, true)
  g.title()
  await report('V02-systems', {
    passed: cases.filter((t) => t.pass).length,
    total: cases.length,
    cases,
  })
}
