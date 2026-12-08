import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { launch, url } from './browser.mjs'

const { browser, page } = await launch({ width: 768, height: 480 })
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
page.on('console', (message) => {
  if (message.type() === 'error' || /INVALID_(VALUE|OPERATION|ENUM)|shader error/i.test(message.text()))
    errors.push(message.text())
})

try {
  await page.goto(url + '/?qa=traveler')
  await page.waitForFunction(() => !!window.travelerReview)
  const combat = await page.evaluate(async () => {
    const { g, step, render, film } = window.travelerReview
    const { attacks } = await import('/src/game/enemy-attacks.ts')
    const { TUNE } = await import('/src/core/config.ts')
    const start = () => {
      g.start(571, false)
      for (const e of g.enemies) e.rig.dispose()
      g.enemies.splice(0)
      g.physics.reset(0, 5)
    }
    const guard = () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' }))
      document.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyQ' }))
    }
    const kinds = ['roamer', 'beast', 'guardian', 'duelist']
    const defenses = []
    for (const kind of kinds) {
      start()
      const e = g.spawn(kind, 0, kind === 'beast' ? 2.4 : 3.33)
      e.face = 0
      e.rig.carry.advance(1)
      e.wind(attacks[kind][kind === 'duelist' ? 1 : 0])
      let defend = Infinity, flash = 0
      const windows = []
      let parries = 0, posture = 0
      for (let i = 0; i < 490; i++) {
        if (g.elapsed >= defend) {
          guard()
          defend = Infinity
        }
        step(1)
        if (e.flash && !e.beat.danger) {
          flash = g.worldTime
          defend = g.elapsed + .145
        }
        if (g.parries > parries) {
          windows.push(Math.round((g.worldTime - flash) * 1000))
          parries = g.parries
          posture = e.posture
          break
        }
      }
      defenses.push({ kind, parries, windows, posture, hp: g.hp })
    }

    start()
    const boss = g.spawn('duelist', 0, -1.5)
    boss.face = 0
    boss.rig.carry.advance(1)
    boss.hp = 109
    boss.take(5, 0, -1, 3)
    step(97)
    boss.wind(attacks.duelist[3])
    let defend = Infinity, cueTime = 0
    const before = boss.hp
    for (let i = 0; i < 390 && boss.hp === before; i++) {
      if (g.elapsed >= defend) {
        guard()
        defend = Infinity
      }
      const events = g.events.length
      step(1)
      if (g.events.slice(events).some((event) => event.name === 'crescent-cue')) {
        cueTime = g.worldTime
        defend = g.elapsed + .134
      }
    }
    const crescent = {
      phase: boss.second,
      fired: g.events.some((event) => event.name === 'crescent'),
      reflected: g.events.some((event) => event.name === 'reflect'),
      damage: before - boss.hp,
      hp: g.hp,
      cueTime,
    }

    start()
    const lineup = [
      g.spawn('guardian', 0, 2.8),
      g.spawn('roamer', 1.78, 5),
      g.spawn('roamer', -1.7, 5),
      g.spawn('beast', 2, 6.7),
    ]
    const contacts = []
    let simultaneous = 0, crowdRadius = [], closest = 10
    for (let i = 0; i < 1500; i++) {
      const events = g.events.length
      g.hp = 100
      step(1)
      const active = lineup.filter((enemy) => enemy.attackLive).length
      simultaneous = Math.max(simultaneous, active)
      if (i === 600)
        crowdRadius = lineup.filter((enemy) => !g.director.order(enemy).primary).map((enemy) =>
          Math.hypot(enemy.pos.x - g.physics.pos.x, enemy.pos.z - g.physics.pos.z))
      for (const e of lineup) for (const other of lineup) if (e.id < other.id)
        closest = Math.min(closest, Math.hypot(e.pos.x - other.pos.x, e.pos.z - other.pos.z))
      if (g.events.slice(events).some((event) => event.name === 'hurt')) contacts.push(g.worldTime)
    }
    const spacing = contacts.slice(1).map((t, i) => t - contacts[i])

    g.start(571, false)
    g.physics.reset(4.5, -23.9)
    const archFoes = g.enemies.filter((enemy) => enemy.camp === 3)
    let archAttackers = 0, archAlerts = 0, archOutside = 0, archGap = 10
    for (let i = 0; i < 940; i++) {
      g.hp = 100
      step(1)
      archAttackers = Math.max(archAttackers, archFoes.filter((enemy) => enemy.attackLive).length)
      archAlerts = Math.max(archAlerts, archFoes.filter((enemy) => enemy.alert).length)
      archOutside = Math.max(archOutside, g.enemies.filter((enemy) => enemy.camp !== 3 && enemy.alert).length)
      for (const e of archFoes) for (const other of archFoes) if (e.id < other.id)
        archGap = Math.min(archGap, Math.hypot(e.pos.x - other.pos.x, e.pos.z - other.pos.z))
    }
    const arcades = { archAlerts, archAttackers, archOutside, archGap }
    render()
    start()
    const flank = g.spawn('roamer', 3.3, 5)
    flank.face = -Math.PI / 2
    flank.wind()
    window.document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyV' }))
    step(8)
    render()
    const eye = g.input.firstPerson
    const edge = g.effects.signals.edgeVisible
    const gl = film.renderer.getContext().getError()
    return { defenses, crescent, arcades, simultaneous, crowdRadius, closest, spacing, eye, edge, gl, step: TUNE.step }
  })
  console.log(JSON.stringify(combat))
  assert.ok(combat.defenses.every((row) => row.parries === 1 && row.hp === 100), JSON.stringify(combat.defenses))
  assert.deepEqual(combat.defenses.map(row => row.posture), [1, .72, .4, .28])
  assert.ok(combat.defenses.flatMap((row) => row.windows).every((ms) => ms >= 220 && ms <= 250), JSON.stringify(combat.defenses))
  assert.ok(combat.crescent.phase && combat.crescent.fired && combat.crescent.reflected && combat.crescent.damage === 38 && combat.crescent.hp === 100, JSON.stringify(combat.crescent))
  assert.ok(combat.spacing.length >= 2 && Math.min(...combat.spacing) >= .48 - 1e-6)
  assert.ok(combat.simultaneous === 1 && combat.closest >= .68)
  assert.ok(combat.crowdRadius.length >= 1 && combat.crowdRadius.every((distance) => distance >= 3.7 && distance <= 5.6))
  assert.equal(combat.arcades.archAlerts, 3)
  assert.equal(combat.arcades.archOutside, 0)
  assert.ok(combat.arcades.archAttackers <= 2 && combat.arcades.archGap >= .68)
  assert.equal(combat.eye, true)
  assert.equal(combat.edge, true)
  assert.equal(combat.gl, 0)
  assert.deepEqual(errors, [])
  await writeFile('QA/enemy-overhaul.json', JSON.stringify(combat, null, 2))
} finally {
  await browser.close()
}
