import { Vector3 } from 'three'
import { turnCamera } from './replay-input'
import { Run } from './run'
import { IAI_STAGE, TUNE, WIND_SLASH_STAGE } from '../core/config'
import { height } from '../world/terrain'
import { report } from '../core/capture'
import { Sound } from './audio'
import { anticipation, attacks, impactSpacing } from './enemy-attacks'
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
    g.input.clear()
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
  const tapPointer = (button: number) => {
    g.input.canvas.dispatchEvent(new PointerEvent('pointerdown', { button }))
    window.dispatchEvent(new PointerEvent('pointerup', { button }))
  }
  const rightClick = () => tapPointer(2)
  const tapShift = () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ShiftLeft' }))
    document.dispatchEvent(new KeyboardEvent('keyup', { code: 'ShiftLeft' }))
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
    const released = enemy.released
    const hits = g.events.filter((event) => event.name === 'hit' && event.id === enemy.id).length
    const activations = g.events.filter((event) => event.name === 'wind-slash').length
    record(
      '斜斩命中与斩杀边界 ' + kind + ' ' + Math.round(fraction * 100) + '%',
      heldDidNothing && started && hits === 1 && activations === 1 &&
        executed === shouldExecute && (!shouldExecute || (enemy.hp === 0 && released)) &&
        rear.hp === 200 && far.hp === 200,
      { hp: enemy.hp, executed, released, hits, activations, heldDidNothing, started, rear: rear.hp, far: far.hp },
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
    const center = place(0, -0.65)
    const wing = place(-2.45, 1.25)
    const flank = place(5.1, 4.1, 52)
    const beyond = place(0, -2, 52)
    g.sword.parry()
    g.slow = TUNE.combat.slowDuration
    pressE()
    tick(110)
    record(
      '斜斩扇面远端与侧沿扣血 ' + (firstPerson ? '第一人称' : '第三人称'),
      center.hp === 147 && wing.hp === 147 && flank.hp === 52 && beyond.hp === 52 &&
        g.hits === 2 && g.windSlashDamage === 106,
      { center: center.hp, wing: wing.hp, flank: flank.hp, beyond: beyond.hp, damage: g.windSlashDamage },
    )
  }
  begin()
  pressE()
  tick(1)
  const active = g.sword.stage === WIND_SLASH_STAGE && g.wind.energy === 0
  tick(72)
  g.sword.parry()
  g.slow = TUNE.combat.filmSlowThreshold
  pressE()
  tick(1)
  record('主动斜斩消耗一格，褪色结束后冷却中的 E 无法瞬发',
    active && g.sword.canCounter && g.sword.stage < 0,
    { active, canCounter: g.sword.canCounter, stage: g.sword.stage },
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
  record('按住 Q 越过弹反窗仍可挡住轻击，消耗架势但不扣血',
    heldPastWindow && g.parries === 0 &&
      g.hp === 100 && g.defense.posture > 0 &&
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
  begin()
  g.hero.carry.reset()
  const comboTarget = place(0, 3.26, 400)
  const combo = [IAI_STAGE, 0, 1, 2]
  let queued = 1
  const drawStart = g.physics.pos.clone()
  tapPointer(0)
  tick(150, () => {
    if (queued < combo.length && g.sword.stage === combo[queued - 1] && g.sword.phase >= 0.43) {
      tapPointer(0)
      queued++
    }
  })
  const cuts = g.events.filter(({ name }) => name === 'iai' || name.startsWith('swing-')).map(({ name }) => name)
  const comboHits = g.events.filter(({ name, id }) => name === 'hit' && id === comboTarget.id).length
  const comboAdvance = drawStart.z - g.physics.pos.z
  record('同帧按下和抬起左键接满居合与三段全身斩击',
    cuts.join() === 'iai,swing-0,swing-1,swing-2' && comboHits === 4 && comboAdvance > 1.1,
    { cuts, comboHits, comboAdvance, hp: comboTarget.hp },
  )
  for (const [name, cancel] of [['Q', () => { sendQ(true); sendQ(false) }], ['Shift', tapShift]] as const) {
    const phases: number[] = []
    for (const stage of combo) {
      begin()
      g.sword.cut(stage)
      tick(Math.ceil(g.sword.spec.duration * 0.42 / TUNE.step))
      cancel()
      tick(23, () => {
        if (g.sword.stage !== stage) return
        if (phases.length < combo.indexOf(stage) + 1) phases.push(g.sword.phase)
        else phases[combo.indexOf(stage)] = g.sword.phase
      })
    }
    record(name + ' 缓冲后在四段斩击约半程取消',
      phases.length === 4 && phases.every((p) => p >= 0.45 && p <= 0.56), { phases })
  }
  begin()
  g.wind.gain(35)
  const testTarget = place(0, 3.33)
  tapPointer(0)
  let confirmPhase = 0, castPhase = 0
  tick(140, () => {
    if (g.sword.seen.has(testTarget.id) && !confirmPhase) {
      confirmPhase = g.sword.phase
      g.input.windArt = 'pursuit'
    }
    if (g.sword.stage === 0) castPhase = g.sword.phase
  })
  record('实刀命中后读入剑技并在收招前突进',
    confirmPhase > 0 && castPhase >= confirmPhase && castPhase < .7 &&
      g.events.some(event => event.name === 'wind-cast-pursuit'),
    { confirmPhase, castPhase },
  )
  begin()
  const artVictim = place(0, 2.9)
  g.input.windArt = 'slash'
  let releasedAt = 0, guardedAt = 0
  tick(120, () => {
    if (!releasedAt && g.events.some(event => event.name === 'wind-slash')) {
      releasedAt = g.elapsed
      sendQ(true)
      sendQ(false)
    }
    if (!guardedAt && g.events.some(event => event.name === 'wind-cast-cancel')) guardedAt = g.elapsed
  })
  record('大斜斩剑气留在场上，格挡可取消挥斩后摇',
    releasedAt > 0 && guardedAt - releasedAt > .10 && guardedAt - releasedAt < .25 && artVictim.hp < 200,
    { releasedAt, guardedAt, hp: artVictim.hp },
  )
  begin()
  const executionTarget = place(0, 3.30, 52)
  executionTarget.enter('stagger', 20)
  executionTarget.posture = .94
  g.hp = 64
  tapPointer(0)
  let executionPressed = 0
  tick(170, () => {
    if (!executionPressed && executionTarget.canFinish) {
      executionPressed = g.elapsed
      g.input.windArt = 'slash'
    }
  })
  const sparks = g.events.find(event => event.name === 'execute' && event.id === executionTarget.id)
  record('轻斩破势后可在同一段收招中接断风绝杀',
    executionPressed > 0 && !!sparks && sparks.t - executionPressed < .20 &&
      executionTarget.hp === 0 && g.hp >= 88 && g.defense.wind >= 52,
    { pressed: executionPressed, execution: sparks?.t, hp: g.hp, wind: g.defense.wind },
  )
  for (const [kind, distance, variant] of [
    ['roamer', 1.65, 0],
    ['roamer', 2.15, 1],
    ['beast', 2.60, 0],
    ['beast', 2.60, 1],
    ['beast', 1.65, 2],
    ['guardian', 2.12, 0],
    ['guardian', 2.12, 1],
    ['duelist', 1.72, 0],
    ['duelist', 1.72, 1],
    ['duelist', 1.72, 2],
  ] as const) {
    begin()
    const enemy = g.spawn(kind, 0, 5 - distance)
    const move = attacks[kind][variant]
    enemy.wind(move)
    let cue = 0, parry = 0, stop = 0, apexHold = 0
    tick(190, () => {
      if (!cue && enemy.flash) {
        cue = g.worldTime
        if (variant % 2 || kind === 'beast') rightClick()
        else {
          sendQ(true)
          sendQ(false)
        }
      }
      if (!parry && cue && enemy.state === 'windup' && anticipation(enemy.beat, enemy.timer) >= 1)
        apexHold += TUNE.step
      if (!parry && g.parries > 0) {
        parry = g.worldTime
        stop = g.stop
        const p = g.physics.pos
        enemy.pos.set(p.x, height(p.x, p.z - 4.68), p.z - 4.68)
        tapPointer(0)
      }
    })
    const cueToContact = Math.round((parry - cue) * 1000)
    const hit = g.events.some(({ name, id }) => name === 'riposte-hit' && id === enemy.id)
    record('白闪首拍精准防反和 4.68 米追击 ' + move.name,
      cueToContact >= 220 && cueToContact <= 250 && apexHold >= 0.075 && apexHold <= 0.105 &&
        stop === TUNE.combat.parryStop && hit && g.hp === TUNE.health,
      { cueToContact, apexHold, stop, hit, hp: g.hp, events: g.events },
    )
  }
  for (const move of attacks.duelist.filter((attack) => attack.beats.length > 1)) {
    begin()
    const enemy = g.spawn('duelist', 0, 3.28)
    enemy.wind(move)
    let cue = 0
    const leads: number[] = []
    tick(580, () => {
      if (enemy.flash && g.parries < move.beats.length) {
        cue = g.worldTime
        rightClick()
      }
      if (cue && g.parries > leads.length) {
        leads.push(Math.round((g.worldTime - cue) * 1000))
        enemy.pos.set(0, height(0, 3.28), 3.28)
        enemy.knock.set(0, 0, 0)
        cue = 0
      }
    })
    record('剑士多拍招式逐拍弹反 ' + move.name,
      leads.length === move.beats.length && leads.every((ms) => ms >= 220 && ms <= 250),
      { leads, hp: g.hp, events: g.events },
    )
  }
  for (const distance of [3.4, 6.5]) {
    begin()
    const enemy = g.spawn('duelist', 0, 5 - distance)
    enemy.second = true
    enemy.wind(attacks.duelist[3])
    let cue = 0, parry = 0
    tick(173, () => {
      if (!cue && g.events.some(({ name }) => name === 'crescent-cue')) {
        cue = g.worldTime
        rightClick()
      }
      if (!parry && g.parries > 0) parry = g.worldTime
    })
    const lead = Math.round((parry - cue) * 1000)
    const reflected = g.events.some(({ name }) => name === 'reflect')
    record('月牙剑气随预计命中转白 ' + distance + ' 米',
      lead >= 220 && lead <= 250 && reflected && g.hp === TUNE.health,
      { lead, reflected, hp: g.hp, events: g.events },
    )
  }
  for (const [control, press] of [
    ['左键', () => tapPointer(0)],
    ['右键', rightClick],
    ['Shift', tapShift],
  ] as const) {
    const phases = [0.01, 0.50, 0.96].map((phase) => {
      begin()
      g.hero.carry.sheath(false)
      g.hero.carry.advance(phase * TUNE.carry.sheath)
      press()
      tick(1)
      const live = control === '左键' ? g.sword.iai
        : control === '右键' ? g.sword.guardLeft > 0 : g.dodgeTime > 0
      return live && g.hero.carry.state !== 'sheathing'
    })
    record(control + ' 一步内打断收刀的前中后段', phases.every(Boolean), { phases })
  }
  begin()
  const dodged = g.spawn('roamer', 0, 3.55)
  dodged.wind()
  let dodgedAt = -1
  tick(152, () => {
    if (dodgedAt < 0 && dodged.secondsToImpact <= 0.065) {
      dodgedAt = g.elapsed
      g.input.keys.add('KeyW')
      tapShift()
    }
  })
  g.input.keys.clear()
  const nearDodges = g.events.filter(({ name }) => name === 'near-dodge').length
  record('风步无敌帧擦过真实刀路，只触发一次极限闪避',
    nearDodges === 1 && g.hp === TUNE.health, { nearDodges, hp: g.hp, dodgedAt, events: g.events })
  const archGroup = (count: number) => {
    begin()
    const x0 = 4.5, z0 = -22.25
    g.physics.reset(x0, z0)
    return [[0, -1.55], [1.6, 0], [-1.55, 0], [0, 1.55]].slice(0, count).map(([x, z], index) => {
      const enemy = g.spawn('roamer', x0 + x, z0 + z)
      if (index === 0) enemy.wind()
      else enemy.enter('broken', 8)
      return enemy
    })
  }
  const group = archGroup(4)
  let protection = 0, safeContact = false
  tick(270, () => {
    const next = group[g.taken]
    if (g.taken > 0 && next?.state === 'broken') {
      next.wind()
      const strikeTime = impactSpacing + TUNE.step - next.beat.swing * next.beat.contact
      next.timer = next.duration - strikeTime
    }
    if (g.hitProtection > 0) {
      protection ||= g.hitProtection
      if (group[2].landed && g.hp === TUNE.health - 2 * group[0].spec.damage) safeContact = true
    }
  })
  record('三连断拱门四向夹击的第三刀被二击保护吸收',
    g.area === '三连断拱门' && protection === TUNE.combat.damageProtection && safeContact && g.taken === 2,
    { area: g.area, protection, safeContact, hp: g.hp, contacts: group.map((e) => e.landed), events: g.events },
  )
  const three = archGroup(3)
  three.slice(1).forEach((enemy) => enemy.wind())
  let hurtAt = 0, stepAt = 0
  tick(133, () => {
    if (!hurtAt && g.taken > 0) hurtAt = g.elapsed
    const recovered = g.events.find(({ name }) => name === 'wind-step')
    if (recovered) stepAt = recovered.t
    if (!stepAt && g.sword.stun > 0 && g.sword.canStep) tapShift()
  })
  const escapeDelay = stepAt - hurtAt
  record('三连断拱门三向夹击中，受击后半段可立刻风步',
    g.area === '三连断拱门' && hurtAt > 0 && escapeDelay >= 0.075 && escapeDelay < 0.10 &&
      g.hp > TUNE.health - 3 * group[0].spec.damage,
    { area: g.area, hurtAt, stepAt, escapeDelay, hp: g.hp, events: g.events },
  )
  begin()
  const rearGuard = g.spawn('roamer', 0, 6.55)
  rearGuard.wind()
  sendQ(true)
  tick(130)
  sendQ(false)
  record('长按架刀只承接正面来刀',
    g.hp === TUNE.health - rearGuard.spec.damage && g.events.some(({ name }) => name === 'hurt'),
    { hp: g.hp, events: g.events },
  )
  const aimChanges = [40, 65].map((bearing) => {
    begin()
    const angle = bearing * Math.PI / 180
    place(2.6 * Math.sin(angle), 5 - 2.6 * Math.cos(angle))
    const facing = g.physics.facing
    g.input.keys.add('KeyW')
    tapPointer(0)
    tick(1)
    return facing - g.physics.facing
  })
  g.input.keys.clear()
  record('走砍朝前方扇形内的目标平滑修正',
    Math.abs(aimChanges[0] - TUNE.combat.assistTurn * TUNE.step) < 0.0001 && Math.abs(aimChanges[1]) < 0.0001,
    { aimChanges },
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
    if (clockEnemy.flash) guardTime = g.elapsed + TUNE.step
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
