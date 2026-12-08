import { Vector3 } from 'three'
import { Run } from './run'
import { TUNE } from '../core/config'
import { upgrades, type Upgrade } from './upgrades'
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
  const begin = (bonus?: Upgrade) => {
    g.start(12013)
    if (bonus) {
      g.growth.pending = 1
      g.choices = [upgrades.find((u) => u.id === bonus)!]
      g.setMode('reward')
      g.select(bonus)
    }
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
  begin('haste')
  const baseDuration = TUNE.combat.attacks[0].duration
  strike()
  let attackTicks = 0
  do {
    tick(1)
    attackTicks++
  } while (g.sword.stage >= 0 && attackTicks < 80)
  record('燕返加快实际第一刀', attackTicks / 120 < baseDuration - 0.025, {
    ticks: attackTicks,
    baseline: baseDuration,
  })
  begin('timing')
  g.input.guard++
  tick(1)
  const upgradedWindow = TUNE.combat.guardWindow + 0.04
  tick(Math.ceil(upgradedWindow / TUNE.step) - 1)
  const lastOpenStep = g.sword.guardLeft
  tick(2)
  record(
    '听风延长并关闭防反窗口',
    g.sword.window === upgradedWindow && lastOpenStep > 0 && g.sword.guardLeft === 0,
    { window: g.sword.window, lastOpenStep, expired: g.sword.guardLeft },
  )
  for (const [bonus, x, expected] of [
    ['ring', 2.98, 38],
    ['chain', 4.82, 43],
  ] as const) {
    begin(bonus)
    place(0, 3.47)
    const other = place(x, 3.49)
    g.sword.parry()
    strike()
    tick(63)
    record(
      bonus === 'ring'
        ? '断浪命中刀路以外的邻敌'
        : '连星跳向超出近战范围的敌人',
      other.hp === 200 - expected,
      { neighborDamage: 200 - other.hp, offset: x },
    )
    begin(bonus)
    place(0, 3.47)
    const lethal = place(x, 3.49, 10)
    g.sword.parry()
    strike()
    tick(63)
    record(
      bonus === 'ring' ? '断浪终结时切开目标' : '连星终结时切开目标',
      g.kills === 1 && g.growth.earned === 30 &&
        g.events.some((e) => e.name === 'sever' && e.id === lethal.id),
      { kills: g.kills, xp: g.growth.earned, hp: lethal.hp },
    )
  }
  begin('heal')
  g.hp = 52
  place(0, 3.42, 5)
  strike()
  tick(67)
  record('归息在击杀时回血', g.hp === 60, { hp: g.hp, kills: g.kills })
  begin('wave')
  const far = place(0, -2)
  const lethalWave = place(0.65, -2.3, 25)
  strike()
  tick(144, () => {
    if (g.sword.stage >= 0 && g.sword.stage < 2 && g.sword.phase > 0.5) strike()
  })
  record('飞白第三刀剑气击中远敌', far.hp === 175, {
    damage: 200 - far.hp,
    metersFromStart: 7,
  })
  record(
    '飞白终结时也会沿刀气方向切开',
    g.kills === 1 && g.growth.earned === 25 &&
      g.events.some((e) => e.name === 'sever' && e.id === lethalWave.id),
    { hp: lethalWave.hp, cuts: g.events.filter((e) => e.name === 'sever').length },
  )
  begin('spirit')
  const sturdy = place(0, 3.4, 250)
  g.streak = 2
  g.sword.parry()
  strike()
  tick(68)
  record('鸣鞘消耗两层剑意并加倍反击', sturdy.hp === 126 && g.streak === 0, {
    damage: 250 - sturdy.hp,
    streak: g.streak,
  })
  begin('stride')
  g.input.keys.add('KeyW')
  tick(123)
  g.input.keys.delete('KeyW')
  const charged = g.strideReady
  const at = g.physics.pos.clone()
  const target = place(at.x, at.z - 1.65)
  strike()
  tick(67)
  record('逐风在七米高速移动后强化首刀', charged && target.hp === 162, {
    charged,
    damage: 200 - target.hp,
    distance: 5 - at.z,
  })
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
    if (j === 1)
      g.input.canvas.dispatchEvent(
        new MouseEvent('mousemove', { bubbles: true, movementX: 57 }),
      )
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
  await report('V02-combat', {
    passed: cases.filter((c) => c.pass).length,
    total: cases.length,
    cases,
  })
  return cases
}
