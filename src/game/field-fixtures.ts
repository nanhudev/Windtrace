import { katanaSeat } from '../weapons/katana-layout'
import { Vector3 } from 'three'
import type { Run } from './run'
import { IAI_STAGE, TUNE } from '../core/config'
import { sheathPhases } from '../actors/scabbard'
import { report } from '../core/capture'
import { spawnSite } from '../world/chapter'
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
  tick(240)
  expect(
    '归风口俯瞰南段前哨，开局两秒安全',
    g.enemies.length === totalFoes &&
      !g.fighting && g.hp === TUNE.health &&
      g.enemies.filter(e => e.camp === 0).every(e => {
        const distance = Math.hypot(e.home.x - spawnSite.x, e.home.z - spawnSite.z)
        return distance >= 42 && distance <= 65
      }) &&
      g.enemies.every((e) => g.physics.enemySpawn(e.home.x, e.home.z, e.spec.r)),
    initial,
  )
  g.start(33317)
  expect(
    '换种子时驻点与编号一致',
    JSON.stringify(initial) ===
      JSON.stringify(g.enemies.map((e) => [e.id, e.kind, e.home.x, e.home.z])),
    { sites: camps.length, total: totalFoes },
  )
  const firstPost = g.enemies[0]
  g.physics.reset(firstPost.home.x, firstPost.home.z + 4)
  tick(4)
  expect('进入第一名斥候的正面视锥仍保留玩家的收刀姿态',
    firstPost.alert && g.hero.carry.state === 'sheathed',
    { alerts: g.enemies.filter((foe) => foe.alert).map((foe) => foe.id), carry: g.hero.carry.state },
  )
  start()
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
  g.physics.reset(spawnSite.x, spawnSite.z)
  tick(3)
  const mouth = g.hero.nodes.Mouth,
    weapon = g.hero.nodes.Weapon,
    guard = new Vector3(0, 0, katanaSeat)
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
  tick(Math.ceil(TUNE.carry.attackDraw / TUNE.step) + 1)
  expect(
    '归鞘左键同一步启动居合',
    first.state === 'drawing' &&
      first.stage === IAI_STAGE &&
      g.hero.carry.state === 'drawn' &&
      weapon.parent === g.hero.nodes.RightHandSocket,
    first,
  )
  tick(44)
  key('KeyR')
  tick(1)
  const at = g.physics.pos.clone()
  g.input.keys.add('KeyW')
  key('Space')
  tick(1)
  const interrupted = g.hero.carry.state
  let peak = 0
  tick(110, () => { peak = Math.max(peak, g.physics.pos.y - at.y) })
  g.input.keys.clear()
  expect(
    '收刀中跑跳从输入帧中断纳刀',
    interrupted === 'drawing' && g.hero.carry.state === 'drawn' && at.distanceTo(g.physics.pos) > 3 && peak > .8,
    { interrupted, meters: at.distanceTo(g.physics.pos), peak },
  )
  const sheathStart = g.elapsed, worldAtSheathStart = g.worldTime
  key('KeyR')
  let slideError = 0,
    holdFrames = 0,
    slowest = 1,
    seatError: number | undefined
  const socket = new Vector3(),
    collar = new Vector3()
  tick(112, () => {
    slowest = Math.min(slowest, g.worldRate)
    if (g.hero.carry.state === 'sheathing') {
      const phase = g.hero.carry.phase
      if (phase >= sheathPhases.align && phase < sheathPhases.slide &&
          weapon.parent === g.hero.nodes.Sheath && g.hero.scabbard?.sliding === 1)
        holdFrames++
      if (phase > 0.55 && phase < 0.84)
        slideError = Math.max(
          slideError,
          Math.hypot(weapon.position.x, weapon.position.z),
        )
    }
    if (seatError === undefined && g.events.at(-1)?.name === 'seat')
      seatError = weapon.localToWorld(collar.copy(guard)).distanceTo(mouth.getWorldPosition(socket))
  })
  expect('静止纳刀沿鞘轴滑入', slideError < .002 && g.hero.carry.state === 'sheathed', { slideError })
  const beats = g.events.filter((event) =>
    event.t >= sheathStart && (event.name === 'slide' || event.name === 'seat'),
  )
  const worldDelay = g.elapsed - sheathStart - (g.worldTime - worldAtSheathStart)
  expect(
    '贴鞘短停，慢入后同步扣合一次',
    holdFrames >= 4 && slowest <= 0.55 && worldDelay > 0.095 &&
      beats.length === 2 && beats[0].name === 'slide' && beats[1].name === 'seat' &&
      beats[1].t - beats[0].t > 0.29 && seatError !== undefined && seatError < 0.003 &&
      g.worldRate === 1,
    { holdFrames, slowest, worldDelay, beats, seatError },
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
      live: button === 2 ? g.sword.guardLeft > 0 : g.sword.stage === IAI_STAGE,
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
  start()
  g.physics.reset(spawnSite.x, spawnSite.z)
  key('KeyR')
  tick(Math.ceil(TUNE.carry.alertDraw / TUNE.step) + 1)
  const untilSheath = Math.ceil((TUNE.carry.idle - g.hero.carry.quiet) / TUNE.step - 1e-7)
  tick(untilSheath - 1)
  const beforeAuto = g.hero.carry.state, quiet = g.hero.carry.quiet
  tick(1)
  const auto = g.hero.carry.state
  tick(Math.ceil(TUNE.carry.sheath / TUNE.step) + 1)
  expect('完全脱战 7 秒前持刀，满 7 秒开始收刀并完成',
    beforeAuto === 'drawn' && auto === 'sheathing' && g.hero.carry.state === 'sheathed', {
    beforeAuto, quiet, auto, final: g.hero.carry.state,
  })
  start()
  g.physics.reset(0, 5)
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
  expect(
    '真实防反反击击杀、截面与双刚体',
    g.parries > 0 &&
      g.kills === 1 &&
      !!struck &&
      struck.caps > 0 &&
      struck.shapes.every((n) => n > 0),
    {
      struck,
      parries: g.parries,
      kills: g.kills,
      counters: g.counters,
      physicalPath,
    },
  )
  g.physics.reset(63, 49)
  tick(330)
  g.physics.reset(enemy.home.x, enemy.home.z + 4)
  tick(12)
  expect(
    '重访驻点不刷新已击败的敌人',
    g.defeated.has(enemy.id) &&
      !g.enemies.includes(enemy) &&
      g.enemies.length === totalFoes - 1,
    { remaining: g.remaining },
  )
  const profiles = []
  for (const kind of ['roamer', 'beast', 'guardian', 'duelist'] as const) {
    start()
    g.physics.reset(0, 5)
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
    tick(270)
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
    '四种敌人的反击切面与落点',
    profiles.every(
      (p) => p.parts === 2 && p.caps > 0 && p.segments >= p.parts && p.colliders.every((count) => count > 0) &&
        p.travel.every((distance) => Number.isFinite(distance) && distance < 6),
    ),
    profiles,
  )
  start()
  g.hero.carry.draw('manual')
  g.hero.carry.advance(1)
  g.physics.reset(0, 5)
  const ordinary = g.enemies[0]
  ordinary.pos.set(0, height(0, 3.42), 3.42)
  ordinary.hp = 1
  ordinary.camp = -1
  ordinary.previous.copy(ordinary.pos)
  ordinary.wake()
  ordinary.enter('broken', 10)
  tap(0)
  tick(137)
  const severed = g.events.some((event) => event.name === 'sever' && event.id === ordinary.id)
  expect(
    '普通一段斩击能切开倒地',
    g.kills === 1 &&
      severed &&
      g.fragments.pieces.length === 2,
    { kills: g.kills, severed },
  )
  const combos = []
  for (const stage of [1, 2]) {
    start()
    g.hero.carry.draw('manual')
    g.hero.carry.advance(1)
    g.physics.reset(0, 5)
    const foe = g.enemies[0]
    foe.pos.set(0, height(0, 3.42), 3.42)
    foe.hp = stage === 1 ? 24 : 51
    foe.camp = -1
    foe.previous.copy(foe.pos)
    foe.wake()
    foe.enter('broken', 10)
    tap(0)
    let finisher = -1
    tick(160, () => {
      if (g.kills && finisher < 0) finisher = g.sword.stage
      if (g.sword.stage >= 0 && g.sword.stage < stage && g.sword.phase > 0.49) tap(0)
    })
    combos.push({ stage, finisher, kills: g.kills, caps: g.fragments.last?.caps ?? 0 })
  }
  expect(
    '二段与三段终结击均能切开同一目标',
    combos.every((c) => c.finisher === c.stage && c.kills === 1 && c.caps > 0),
    combos,
  )
  start()
  const boss = g.enemies.find((e) => e.kind === 'duelist')!
  g.physics.reset(boss.home.x, boss.home.z + 8)
  let largestStride = 0
  const last = boss.pos.clone()
  tick(200, () => {
    largestStride = Math.max(largestStride, last.distanceTo(boss.pos))
    last.copy(boss.pos)
  })
  expect('守坛剑士首次踏步仍在北端风坛', boss.alert && boss.pos.z < -92 && largestStride < .5,
    { largestStride, z: boss.pos.z })
  start()
  const finalBoss = g.enemies.find(e => e.kind === 'duelist')!
  g.physics.reset(finalBoss.home.x, finalBoss.home.z + 1.52)
  finalBoss.wake()
  finalBoss.hp = 1
  finalBoss.enter('broken', 12)
  tap(0)
  tick(350)
  expect(
    '直取残塔触发部分清剿胜利',
    g.mode === 'won' && g.kills === 1 && g.remaining === totalFoes - 1,
    {
      mode: g.mode,
      kills: g.kills,
      remaining: g.remaining,
    },
  )
  const positionAtVictory = g.physics.pos.clone()
  document.querySelector<HTMLElement>('[data-action="continue-field"]')?.click()
  expect(
    '部分清剿结算后继续留图',
    g.flow.state.mode === 'play' && g.kills === 1 && g.remaining === totalFoes - 1 &&
      g.physics.pos.distanceTo(positionAtVictory) === 0,
    { mode: g.mode, kills: g.kills, remaining: g.remaining },
  )
  start()
  expect(
    '新挑战恢复固定名册并清空旧碎片',
    g.remaining === totalFoes &&
      g.fragments.pieces.length === 0,
    { remaining: g.remaining },
  )
  g.start(571, true)
  tick(3700)
  const died = g.mode === 'lost'
  if (died)
    document.querySelector<HTMLElement>('[data-action="retry"]')?.click()
  expect(
    '试炼死亡与重新挑战',
    died && g.flow.state.mode === 'play' && g.hp === 100 && g.fieldCount === 1,
    { died, mode: g.mode, hp: g.hp },
  )
  g.title()
  await report('V03-systems', {
    passed: cases.filter((t) => t.pass).length,
    total: cases.length,
    cases,
  })
  return cases
}
