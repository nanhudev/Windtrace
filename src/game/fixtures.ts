import { Vector3 } from 'three'
import { turnCamera } from './replay-input'
import { Run } from './run'
import { TUNE, WIND_SLASH_STAGE } from '../core/config'
import { height } from '../world/terrain'
import { report } from '../core/capture'
import { Sound } from './audio'
type Case = { name: string; pass: boolean; detail: unknown }
export async function mechanics(g: Run) {
  const cases: Case[] = [],
    record = (name: string, pass: boolean, detail: unknown) => {
      cases.push({ name, pass, detail })
    }
  const clean = () => {
    for (const e of g.enemies) {
      e.rig.dispose()
      g.effects.remove(e.id)
    }
    g.enemies.splice(0)
  }
  const begin = () => {
    g.start(12013)
    g.input.firstPerson = false
    clean()
    g.hero.carry.draw('alert')
    g.hero.carry.advance(1)
    const sentinel = g.spawn('roamer', 22, 35)
    sentinel.enter('broken', 90)
  }
  const place = (x: number, z: number, hp = 200) => {
    const e = g.spawn('roamer', x, z)
    e.hp = hp
    e.enter('broken', 30)
    return e
  }
  const tick = (n: number, fn?: (j: number) => void) => {
    for (let j = 0; j < n && g.mode === 'play'; j++) {
      fn?.(j)
      g.tick(TUNE.step)
    }
  }
  const strike = () => g.input.strike++
  const sendQ = (down: boolean, repeat = false) =>
    document.dispatchEvent(
      new KeyboardEvent(down ? 'keydown' : 'keyup', {
        code: 'KeyQ',
        key: 'q',
        repeat,
        bubbles: true,
        cancelable: true,
      }),
    )
  const rightClick = () => {
    g.input.canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 2 }))
    window.dispatchEvent(new PointerEvent('pointerup', { button: 2 }))
  }
  const pressE = (repeat = false) => {
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', repeat }))
    document.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyE' }))
  }
  begin()
  sendQ(true)
  tick(1)
  const qWindow = g.sword.guardLeft
  const guardExpirySteps = Math.ceil(TUNE.combat.guardWindow / TUNE.step) + 1
  tick(guardExpirySteps)
  rightClick()
  tick(1)
  const mouseDuringCooldown = g.sword.guardLeft
  tick(60)
  sendQ(true, true)
  tick(1)
  const heldWindow = g.sword.guardLeft
  sendQ(false)
  rightClick()
  tick(1)
  const mouseWindow = g.sword.guardLeft
  tick(guardExpirySteps)
  sendQ(true)
  sendQ(false)
  tick(1)
  const qDuringCooldown = g.sword.guardLeft
  g.pause()
  sendQ(true)
  sendQ(false)
  const pausedInput = g.input.guard
  record(
    'Q 与右键共用窗口和冷却，长按和暂停输入均不会追加防反',
    qWindow === TUNE.combat.guardWindow &&
      mouseWindow === qWindow &&
      mouseDuringCooldown === 0 &&
      qDuringCooldown === 0 &&
      heldWindow === 0 &&
      pausedInput === 0,
    {
      qWindow,
      mouseWindow,
      mouseDuringCooldown,
      qDuringCooldown,
      heldWindow,
      pausedInput,
    },
  )
  for (const [kind, fraction, shouldExecute] of [
    ['roamer', 0.19, true],
    ['roamer', 0.2, false],
    ['beast', 0.19, true],
    ['guardian', 0.09, true],
    ['guardian', 0.1, false],
    ['duelist', 0.07, false],
  ] as const) {
    begin()
    const enemy = g.spawn(kind, 0, 3.42)
    enemy.hp = enemy.spec.hp * fraction
    enemy.enter('broken', 30)
    const rear = place(0, 7.2)
    const far = place(0, -2)
    g.sword.parry()
    g.slow = TUNE.combat.slowDuration
    pressE(true)
    tick(1)
    const heldDidNothing = g.sword.stage < 0
    pressE()
    tick(1)
    const started = g.sword.stage === WIND_SLASH_STAGE
    pressE()
    tick(110)
    const executed = g.events.some((event) => event.name === 'execute' && event.id === enemy.id)
    const severed = g.events.some((event) => event.name === 'sever' && event.id === enemy.id)
    const hits = g.events.filter((event) => event.name === 'hit' && event.id === enemy.id).length
    const activations = g.events.filter((event) => event.name === 'wind-slash').length
    record(
      '斜斩命中与斩杀边界 ' + kind + ' ' + Math.round(fraction * 100) + '%',
      heldDidNothing && started && hits === 1 && activations === 1 &&
        executed === shouldExecute && (!shouldExecute || (enemy.hp === 0 && severed)) &&
        rear.hp === 200 && far.hp === 200,
      { hp: enemy.hp, executed, severed, hits, activations, heldDidNothing, started, rear: rear.hp, far: far.hp },
    )
  }
  begin()
  const left = place(-0.86, 3.45, 5)
  const right = place(0.86, 3.45, 5)
  g.sword.parry()
  g.slow = TUNE.combat.slowDuration
  pressE()
  tick(110)
  record(
    '同一记斜斩沿刀路处决两个低血量目标',
    left.hp === 0 && right.hp === 0 && g.hits === 2 && g.kills === 2,
    { left: left.hp, right: right.hp, hits: g.hits, kills: g.kills },
  )
  for (const firstPerson of [false, true]) {
    begin()
    g.input.firstPerson = firstPerson
    const center = place(0, -0.65, 52)
    const wing = place(-4, 2, 52)
    const flank = place(5.1, 4.1, 52)
    const beyond = place(0, -2, 52)
    g.sword.parry()
    g.slow = TUNE.combat.slowDuration
    pressE()
    tick(110)
    record(
      '斜斩扇面远端与侧沿扣血 ' + (firstPerson ? '第一人称' : '第三人称'),
      center.hp === 20 && wing.hp === 20 && flank.hp === 52 && beyond.hp === 52 &&
        g.hits === 2 && g.windSlashDamage === 64,
      { center: center.hp, wing: wing.hp, flank: flank.hp, beyond: beyond.hp, damage: g.windSlashDamage },
    )
  }
  begin()
  pressE()
  tick(1)
  const idle = g.sword.stage < 0
  g.sword.parry()
  g.slow = TUNE.combat.filmSlowThreshold
  pressE()
  tick(1)
  record('褪色结束或未弹反时按 E 不出刀',
    idle && g.sword.canCounter && g.sword.stage < 0,
    { idle, canCounter: g.sword.canCounter, stage: g.sword.stage },
  )
  begin()
  const behind = place(0, 7.2)
  strike()
  tick(65)
  record('朝向相反的空挥不扣血', behind.hp === 200, { hp: behind.hp })
  begin()
  const e = g.spawn('roamer', 0, 3.33)
  e.face = 0
  e.wind()
  g.input.guard++
  tick(145)
  record('过早防反承受伤害', g.parries === 0 && g.hp < 100, {
    hp: g.hp,
    parries: g.parries,
  })
  begin()
  const early = g.spawn('roamer', 0, 3.33)
  early.face = 0
  early.wind()
  sendQ(true)
  tick(42)
  const heldPastWindow = g.sword.guarding && g.sword.guardLeft === 0
  tick(72)
  sendQ(false)
  record('按住 Q 越过弹反窗仍可普通格挡并减伤 70%',
    heldPastWindow && g.parries === 0 &&
      g.hp === 100 - Math.round(early.spec.damage * TUNE.combat.blockDamage) &&
      g.events.some((event) => event.name === 'block') &&
      g.guardFeedback === 'early',
    { hp: g.hp, heldPastWindow, feedback: g.guardFeedback },
  )
  begin()
  const stepFrom = g.physics.pos.clone()
  g.input.keys.add('KeyD')
  document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ShiftLeft' }))
  tick(1)
  const stepping = g.dodgeTime > 0 && g.hero.lastPose === 'dodge'
  tick(48)
  g.input.keys.clear()
  record('持刀时 Shift 触发定向风步并回到常态',
    stepping && g.dodgeTime === 0 && g.physics.pos.x - stepFrom.x > 1.5 &&
      g.events.some((event) => event.name === 'wind-step'),
    { stepping, moved: g.physics.pos.x - stepFrom.x, pose: g.hero.lastPose },
  )
  begin()
  const late = g.spawn('roamer', 0, 3.33)
  late.face = 0
  late.wind()
  let pressedLate = false
  tick(155, () => {
    if (g.taken && !pressedLate) {
      g.input.guard++
      pressedLate = true
    }
  })
  record(
    '命中之后按右键不能追溯防反',
    pressedLate && g.parries === 0 && g.hp < 100,
    { hp: g.hp, pressedLate },
  )
  const cameraStart = new Vector3(-11, height(-11, -12) + 1.2, -8),
    dir = new Vector3(0, 0, -1)
  const distance = g.physics.cameraDistance(cameraStart, dir, 8)
  record('镜头球体在古树树干前收回', distance > 1.4 && distance < 4.5, {
    sweptDistance: distance,
    requested: 8,
  })
  begin()
  g.physics.reset(0, 5)
  g.input.jump++
  let peak = -99,
    landed = false
  const floor = g.physics.pos.y
  tick(150, () => {
    peak = Math.max(peak, g.physics.pos.y)
    if (peak - floor > 0.8 && g.physics.grounded) landed = true
  })
  record('跳跃起落连贯', peak - floor > 1.15 && landed, {
    height: peak - floor,
    landed,
  })
  begin()
  const clockEnemy = g.spawn('roamer', 0, 3.35)
  clockEnemy.face = 0
  clockEnemy.wind()
  let guardTime = -1,
    when = -1
  for (let j = 0; j < 170 && when < 0; j++) {
    if (clockEnemy.flash) guardTime = g.elapsed + 0.083 + TUNE.combat.cueAdvance
    if (guardTime >= 0 && g.elapsed >= guardTime) {
      sendQ(true)
      sendQ(false)
      guardTime = -1
    }
    g.tick(TUNE.step)
    if (g.parries > 0) when = g.elapsed
  }
  const worldStart = g.worldTime,
    xStart = g.physics.pos.x,
    yawStart = g.input.yaw
  g.input.keys.add('KeyD')
  for (let j = 0; j < 76; j++) {
    if (j === 1) turnCamera(g.input,57)
    g.tick(TUNE.step)
  }
  g.input.keys.clear()
  const ratio = (g.worldTime - worldStart) / (76 * TUNE.step),
    moved = g.physics.pos.x - xStart,
    yawDelta = Math.abs(g.input.yaw - yawStart)
  record(
    'Q 成功防反并进入慢动作，期间保留移动和视角输入',
    when >= 0 && ratio < 0.36 && moved > 1 && yawDelta > 0.09,
    { parryAt: when, worldToWallRatio: ratio, moved, yawDelta },
  )
  g.title()
  try {
    const waveform = async (
      method: 'hit' | 'parry' | 'swing' | 'step' | 'cue' | 'seat',
    ) => {
      const ctx = new OfflineAudioContext(2, 44100, 44100),
        audio = new Sound()
      audio.ctx = ctx as unknown as AudioContext
      audio.bus = ctx.createBiquadFilter()
      audio.bus.type = 'lowpass'
      audio.bus.frequency.value = 15500
      audio.mix = ctx.createGain()
      audio.mix.gain.value = 0.41
      audio.bus.connect(audio.mix).connect(ctx.destination)
      audio.noise = ctx.createBuffer(1, 44100, 44100)
      const n = audio.noise.getChannelData(0)
      let r = 10
      for (let i = 0; i < n.length; i++) {
        r = (r * 16807) % 2147483647
        n[i] = (2 * r) / 2147483647 - 1
      }
      if (method === 'hit') audio.hit()
      else if (method === 'parry') audio.parry()
      else if (method === 'swing') audio.swing(0)
      else if (method === 'cue') audio.cue('roamer', 0.63)
      else if (method === 'seat') audio.metal('seat')
      else audio.step(true)
      const out = await ctx.startRendering(),
        y = out.getChannelData(0),
        yr = out.getChannelData(1)
      let energy = 0,
        peak = 0,
        later = 0,
        rEnergy = 0
      for (let i = 0; i < y.length; i++) {
        energy += y[i] * y[i]
        rEnergy += yr[i] * yr[i]
        peak = Math.max(peak, Math.abs(y[i]), Math.abs(yr[i]))
        if (i > 4410) later += y[i] * y[i]
      }
      return {
        rms: Math.sqrt(energy / y.length),
        peak,
        tail: later / (energy || 1),
        panRatio: rEnergy / (energy || 1),
      }
    }
    const modes = ['hit', 'parry', 'swing', 'step', 'cue', 'seat'] as const,
      out = Object.fromEntries(
        await Promise.all(modes.map(async (k) => [k, await waveform(k)])),
      )
    record(
      '音频渲染、金属余响与方位提示',
      modes.every((k) => out[k].rms > 0.0001 && out[k].peak < 1) &&
        out.parry.tail > out.hit.tail &&
        out.cue.panRatio > 1.8,
      out,
    )
    record(
      '刀镡扣合是短促的近场响声',
      out.seat.rms > 0.001 && out.seat.tail < 0.02 && out.seat.peak < 0.9,
      out.seat,
    )
  } catch (error) {
    record('音频渲染', false, String(error))
  }
  await report('V03-combat', {
    passed: cases.filter((c) => c.pass).length,
    total: cases.length,
    cases,
  })
  return cases
}
