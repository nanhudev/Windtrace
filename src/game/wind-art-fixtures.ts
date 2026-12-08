import { PerspectiveCamera, type Scene } from 'three'
import type { EnemyKind } from '../actors/enemy'
import { AIR_IAI_STAGE, TUNE, WIND_SLASH_STAGE, deltaAngle } from '../core/config'
import { report, screenshot } from '../core/capture'
import type { Film } from '../render/film'
import { attacks } from './enemy-attacks'
import type { Run } from './run'
import type { Technique } from './techniques'
import { windTune } from './wind-arts'

export async function windArtChecks(game: Run, film: Film) {
  const cases: { name: string; pass: boolean; detail: unknown }[] = []
  const check = (name: string, pass: boolean, detail: unknown = {}) => cases.push({ name, pass, detail })
  const key = (code: string) => {
    for (const kind of ['keydown', 'keyup']) {
      document.dispatchEvent(new KeyboardEvent(kind, { code, bubbles: true, cancelable: true }))
    }
  }
  const tap = (button = 0) => {
    game.input.canvas.dispatchEvent(new PointerEvent('pointerdown', { button }))
    window.dispatchEvent(new PointerEvent('pointerup', { button }))
  }
  const step = (n: number, until?: () => boolean) => {
    for (let i = 0; i < n && game.mode === 'play'; i++) {
      game.tick(TUNE.step)
      if (until?.()) return
    }
  }
  const saw = (name: string) => game.events.some(event => event.name === name)
  const meshCount = (name: string) => game.effects.wind.group.children.filter(mesh => mesh.visible && mesh.name === name).length
  const camera = new PerspectiveCamera(61, film.w / film.h, .09, 320)
  const frames: Promise<void>[] = []
  const frame = (name: string, direction = -1) => {
    const p = game.physics.pos
    camera.position.set(p.x + 3.35, p.y + 2.4, p.z - direction * 6.8)
    camera.lookAt(p.x, p.y + 1, p.z + direction * 4)
    film.render(game.scene.parent as Scene, camera, game.elapsed, game.film, 0, 0, game.windChargeCenter, game.windCharge)
    frames.push(screenshot(film.canvas, 'wind-art-' + name))
  }
  game.start(143)
  const checkpoint = game.checkpoint()!
  const foes = checkpoint.foes.map(() => 0)
  const begin = (earned = 0, techniques: Technique[] = [], energy = 34) => {
    game.start(143, false, { checkpoint: { ...checkpoint, foes, totalXp: earned, techniques,
      wind: { energy, cooldowns: {} } } })
    game.defeated.clear()
    game.kills = 0
    game.input.setControls('drag', 'both')
  }
  const target = (kind: EnemyKind, x: number, z: number, hp?: number) => {
    const enemy = game.spawn(kind, x, z)
    if (hp !== undefined) enemy.hp = hp
    enemy.enter('broken', 20)
    return enemy
  }
  const timedGuard = (enemy: ReturnType<typeof target>, mouse = false) => {
    const parries = game.parries
    enemy.wind()
    step(140, () => enemy.cueShown)
    if (mouse) tap(2)
    else key('KeyQ')
    step(40, () => game.parries > parries)
  }

  const pool = game.effects.wind.group.children.map(child => child.uuid)
  begin()
  const initial = game.windHud
  key('KeyC'); step(1); key('Digit3'); step(1)
  check('Lv.1 shows two ready arts and two locked arts with one mark',
    initial.windEnergy === 34 && initial.windPips === 1 &&
    initial.skills.map(art => art.isReady).join() === 'true,true,false,false' &&
    initial.skills.map(art => art.unlockLevel).join() === '1,1,2,3' &&
    game.wind.energy === 34 && !saw('wind-cast-repulse') && !saw('wind-cast-release'), initial)

  const guardian = target('guardian', .4, .9, 121)
  const outside = target('roamer', 0, -1.2, 150)
  key('KeyE')
  step(24)
  const held = guardian.hp === 121 && !saw('wind-slash')
  step(13, () => guardian.hp < 121)
  frame('slash')
  check('E winds up, spends one mark and damages a guardian inside the terrain wave',
    held && guardian.hp === 83 && guardian.state === 'broken' && game.wind.energy === 0 &&
    outside.hp === 150 && game.windHud.skills[0].cooldownRemaining > 3.6 && meshCount('wind-art-slash') === 2,
    { held, hp: guardian.hp, posture: guardian.state, outside: outside.hp, state: game.windHud })
  step(80)
  key('KeyE'); step(1)
  check('a second E during cooldown does not cast', game.events.filter(e => e.name === 'wind-cast-slash').length === 1)

  begin(45, ['stillwater'], 5)
  game.wind.restore({ energy: 5, cooldowns: { slash: 3.5, pursuit: 4.8 } })
  game.hp = 65
  const incoming = target('roamer', 0, 3.24, 155)
  const reach = target('roamer', -.32, -.9, 155)
  const flank = target('roamer', 3.28, .65, 155)
  timedGuard(incoming, true)
  const braced = game.windHud
  const hpAfterParry = game.hp
  const filmBefore = game.film
  const parryHp = incoming.hp
  const parryOpenedFinisher = incoming.canFinish
  const postureFinisher = game.finishTarget === incoming
  key('KeyE'); step(1)
  const after = game.windHud
  const instant = game.sword.stage === WIND_SLASH_STAGE && saw('wind-slash')
  const filmOnCast = game.film
  step(45, () => reach.hp < 155)
  frame('parry')
  check('right-click precision grants 35 wind, Stillwater refreshes F, and E exits monochrome with a targeted finisher',
    game.parries === 1 && filmBefore >= .9 && braced.windEnergy === 40 && braced.skills[1].cooldownRemaining === 0 &&
    hpAfterParry === 77 && braced.skills[0].isParryEnhanced && braced.skills[0].isReady &&
    after.windEnergy === 40 && instant && filmOnCast === 0 &&
    parryOpenedFinisher && postureFinisher && !incoming.canFinish &&
    incoming.hp === parryHp - 77 && reach.hp === 102 && meshCount('wind-art-sever') === 1,
    { parries: game.parries, filmBefore, filmOnCast, hpAfterParry, instant, attack: incoming.hp,
      reach: reach.hp, parryOpenedFinisher, postureFinisher, finisherConsumed: !incoming.canFinish, braced, after })
  step(55)
  check('the enhanced gold cut also sweeps the widened flank', flank.hp === 102, { hp: flank.hp })

  for (const binding of ['KeyF', 'Digit1']) {
    begin(45, ['swallowfall'])
    const early = target('roamer', -.32, 2.2, 130)
    const late = target('beast', .2, -3.04, 160)
    key(binding)
    if (binding === 'Digit1') tap()
    step(31, () => saw('pursuit-ready'))
    const displacement = Math.hypot(game.physics.pos.x, game.physics.pos.z - 5)
    const afterDash = game.windHud
    const ghosts = meshCount('wind-art-ghost')
    check(binding + ' dashes through both enemies for 8.5 m and shows three ghosts',
      displacement > 7.85 && displacement < 8.9 && early.hp === 106 && late.hp === 136 &&
      afterDash.windEnergy === 0 && afterDash.skills[1].cooldownRemaining > 5.2 && ghosts === 3,
      { early: early.hp, late: late.hp, displacement, ghosts, state: afterDash })
    const turn = Math.atan2(late.pos.x - game.physics.pos.x, late.pos.z - game.physics.pos.z)
    check(binding + ' faces a live pierced target during the turn stop',
      Math.abs(deltaAngle(game.physics.facing, turn)) < .1 && game.stop >= windTune.pursuit.turnStop &&
      meshCount('wind-art-pursuit-seam') === 1, { facing: game.physics.facing, turn, stop: game.stop })
    if (binding === 'Digit1') {
      step(1, () => saw('pursuit-rise'))
      tap()
      step(1)
      key('Space')
      step(80, () => saw('air-iai-land'))
      check('an early click during F, then click and Space during recovery, execute lift and dive in order',
        ['pursuit-rise', 'pursuit-lift', 'air-iai', 'air-iai-land'].every((name, i, moves) => {
          const index = game.events.findIndex(e => e.name === name)
          return index >= 0 && (!i || index > game.events.findIndex(e => e.name === moves[i - 1]))
        }), { events: game.events.slice(-16) })
      continue
    }
    frame('pursuit')
    tap()
    step(60, () => saw('pursuit-lift'))
    const lifted = saw('pursuit-lift')
    const wing = target('roamer', game.physics.pos.x + 3.2, game.physics.pos.z, 130)
    key('Space'); tap()
    step(1)
    const air = game.sword.stage === AIR_IAI_STAGE && saw('air-iai')
    step(140, () => saw('air-iai-land'))
    check('F follows into a lift and Space + left click lands a wider Iai with a 15-point refund',
      lifted && air && saw('air-iai-land') && wing.hp === 112 && game.wind.energy >= 15,
      { lifted, air, wing: wing.hp, energy: game.wind.energy, events: game.events.slice(-14) })
  }

  begin(120, ['stillwater', 'resonance'], 5)
  const firstDuel = target('roamer', 0, 3.28, 150)
  timedGuard(firstDuel)
  key('KeyF'); step(45)
  const firstDamage = 150 - firstDuel.hp
  const intent = game.swordIntent
  const stillCooling = game.windHud.skills[1].cooldownRemaining > 4
  firstDuel.enter('broken', 20)
  game.physics.reset(0, 5)
  const secondDuel = target('guardian', 0, 3.3, 150)
  timedGuard(secondDuel)
  const ready = game.windHud.skills[1].isReady
  key('KeyF'); step(45)
  check('two precise parries relay into two F casts while the main cooldown would still be running',
    firstDamage === 24 && intent === 2 && stillCooling && ready && game.parries === 2 &&
    game.events.filter(e => e.name === 'parry-pursuit').length === 2 && saw('resonance') &&
    secondDuel.hp === 102 && secondDuel.state === 'broken' && game.swordIntent === 0,
    { firstDamage, intent, stillCooling, ready, second: secondDuel.hp, posture: secondDuel.state, events: game.events.slice(-20) })

  begin(45, ['ward'])
  const lunging = target('beast', 4.8, 5, 130)
  lunging.wind()
  const stone = target('guardian', -3.6, 5, 121)
  stone.wind()
  const far = target('roamer', 6.25, 5, 130)
  key('Digit2'); step(1)
  check('2 releases a full circle, interrupts light attacks and adds heavy poise damage',
    lunging.hp === 112 && !lunging.attackLive && lunging.knock.length() > 6 &&
    stone.hp === 107 && stone.posture > .35 && stone.attackLive && far.hp === 130 &&
    game.wind.energy === 0 && game.windHud.skills[2].cooldownRemaining === 7,
    { light: lunging.hp, heavy: stone.hp, posture: stone.posture, far: far.hp, state: game.windHud })
  step(23)
  frame('repulse')

  begin(45, ['ward'])
  const swordMaster = target('duelist', 0, -4, 212)
  const projectile = attacks.duelist.find(move => move.beats[0].style === 'crescent')!
  swordMaster.wind(projectile)
  step(150, () => saw('crescent'))
  step(37)
  key('KeyC'); step(1)
  const reflected = saw('wind-reflect')
  step(100, () => swordMaster.hp < 212)
  check('C reflects an in-flight wind crescent back along its route at double power',
    reflected && swordMaster.hp === 136 && game.hp === 100,
    { reflected, enemy: swordMaster.hp, hp: game.hp, events: game.events.slice(-12) })

  begin(45, ['ward'])
  const scout = target('wisp', 0, -4.3, 54)
  scout.wind()
  step(180, () => saw('wind-arrow'))
  game.physics.reset(2.8, 5)
  step(69)
  key('KeyC'); step(1)
  step(120, () => scout.hp < 54)
  check('C retraces a curving scout arrow and kills its sender with 54 reflected damage',
    saw('wind-reflect') && saw('wind-reflect-hit') && scout.hp === 0 && game.hp === 100 && game.kills === 1,
    { scout: scout.hp, hp: game.hp, events: game.events.slice(-12) })
  frame('reflection')

  for (const binding of ['KeyX', 'Digit3']) {
    begin(120, ['ward', 'piercing'], 100)
    const boss = target('duelist', 0, -4.6, 212)
    const adjacent = target('roamer', 3.8, -1, 130)
    key(binding); step(38)
    const charging = boss.hp === 212 && game.windCharge > .8 &&
      meshCount('wind-art-charge-inflow') === 1 && meshCount('wind-art-charge-ring') === 1
    if (binding === 'KeyX') frame('charge')
    step(5, () => saw('release-cut'))
    const released = boss.hp
    if (binding === 'KeyX') {
      step(12)
      frame('release')
    }
    const cuts = meshCount('wind-art-release')
    const marks = meshCount('wind-art-release-mark')
    step(40, () => saw('release-detonate'))
    const delayed = (game.events.find(e => e.name === 'release-detonate')?.t ?? 0) -
      (game.events.find(e => e.name === 'release-cut')?.t ?? 0)
    check(binding + ' spends all marks, holds 350 ms, then strikes and detonates after 250 ms',
      charging && released === 173 && boss.hp === 119 && adjacent.hp === 130 &&
      Math.abs(delayed - windTune.release.aftershock) <= TUNE.step && game.stop === windTune.release.hitstop &&
      game.wind.energy === 0 && cuts >= 4 && marks === 3 && meshCount('wind-art-release-burst') === 3,
      { charging, released, boss: boss.hp, adjacent: adjacent.hp, cuts, marks, delayed, stop: game.stop, state: game.windHud })
    if (binding === 'KeyX') {
      step(8)
      frame('detonate')
    }
  }

  begin(120, ['piercing', 'vortex'], 100)
  const breaker = target('roamer', 0, 3.48, 150)
  breaker.wind()
  step(150, () => breaker.secondsToImpact < .135)
  key('KeyX')
  step(31, () => saw('wind-armor'))
  const protectedCharge = saw('wind-armor') && game.windCharge > 0 && game.hp < 100 && game.sword.stun === 0
  step(78, () => saw('release-detonate'))
  check('an incoming hit takes health while the 350 ms ultimate charge completes through super armor',
    protectedCharge && saw('release-cut') && saw('release-detonate'), { hp: game.hp, events: game.events.slice(-12) })

  begin(45, ['piercing'])
  const distant = target('roamer', 0, -4.6, 130)
  key('KeyE'); step(100)
  check('Throughwind gives E a separate ten-metre piercing wave', saw('piercing-hit') && distant.hp === 109,
    { hp: distant.hp })

  begin(45, ['vortex'], 10)
  const attacker = target('roamer', 0, 3.47, 130)
  attacker.wind()
  step(150, () => attacker.secondsToImpact < .135)
  key('ShiftLeft')
  step(36)
  check('a timed Shift gives 28 wind once and builds a slowing vortex',
    saw('near-dodge') && saw('vortex') && game.wind.energy === 38 && attacker.windSlow > 0 && game.hp === 100,
    { energy: game.wind.energy, hp: game.hp, slow: attacker.windSlow, events: game.events.slice(-12) })

  begin(120, ['vortex', 'afterimage'], 10)
  const chaser = target('roamer', 0, 3.47, 130)
  const edge = target('roamer', 2.82, 5, 130)
  chaser.wind()
  step(150, () => chaser.secondsToImpact < .135)
  key('ShiftLeft')
  step(40, () => saw('afterimage'))
  const stepRefreshed = game.windStepCharge === 1
  step(80, () => saw('afterimage-hit'))
  const draw = game.events.find(e => e.name === 'vortex')
  const echo = game.events.find(e => e.name === 'afterimage-hit')
  const echoDelay = (echo?.t ?? 0) - (draw?.t ?? 0)
  check('Vortex draws enemies before Afterimage expands into a single cyan cut',
    stepRefreshed && Math.abs(echoDelay - .46) < .022 && edge.hp === 98 &&
    game.events.filter(e => e.name === 'afterimage-hit').length === 1 && meshCount('wind-art-echo-cut') === 1,
    { stepRefreshed, echoDelay, edge: edge.hp, events: game.events.slice(-14) })
  frame('echo')

  begin(120, ['whitewake', 'chainstar'])
  game.hero.carry.draw('attack')
  game.hero.carry.advance(.2)
  const firstWave = target('roamer', .1, -2.1, 140)
  const secondWave = target('roamer', 5.65, -2.1, 140)
  const thirdWave = target('roamer', 11.25, -2.1, 140)
  for (let stage = 0; stage < 3; stage++) {
    tap()
    step(55, () => game.sword.stage === stage && game.sword.phase > .49)
  }
  step(82, () => saw('chainstar'))
  const jumps = game.events.filter(e => e.name === 'chainstar').map(e => e.id)
  check('a distant third-strike Whitewake hit launches two distinct chained arcs with per-hop range',
    firstWave.hp === 115 && secondWave.hp === 124 && thirdWave.hp === 124 &&
    jumps.join() === [secondWave.id, thirdWave.id].join(),
    { hp: [firstWave.hp, secondWave.hp, thirdWave.hp], jumps, events: game.events.slice(-14) })
  frame('chain')

  begin(45, ['vacuum'], 10)
  game.hero.carry.draw('attack')
  game.hero.carry.advance(.2)
  const combo = target('guardian', .23, 3.62, 400)
  const waveTarget = target('roamer', -.4, .95, 140)
  for (let stage = 0; stage < 3; stage++) {
    tap()
    step(55, () => game.sword.stage === stage && game.sword.phase > .48)
  }
  step(68)
  check('light slashes return wind and the third slash sends the stacked build wave',
    saw('vacuum') && saw('vacuum-hit') && waveTarget.hp < 140 && combo.hp < 400 && game.wind.energy >= 26,
    { energy: game.wind.energy, combo: combo.hp, wave: waveTarget.hp, events: game.events.slice(-14) })

  begin(45, ['ward'], 67)
  const wardEnemy = target('roamer', 0, 3.46)
  wardEnemy.wind()
  step(150, () => game.taken > 0)
  check('two marks activate Ward damage reduction', game.hp === 90, { hp: game.hp })

  begin()
  check('resets return every effect to its pool without replacing objects',
    game.effects.wind.group.children.every((child, i) => child.uuid === pool[i] && !child.visible) &&
    game.effects.wind.group.children.length === pool.length, { meshes: pool.length })
  const gl = film.renderer.getContext()
  check('skill shaders render without a WebGL error', gl.getError() === gl.NO_ERROR)
  await Promise.all(frames)
  await report('V03-wind-arts', { cases, passed: cases.filter(entry => entry.pass).length, total: cases.length })
}
