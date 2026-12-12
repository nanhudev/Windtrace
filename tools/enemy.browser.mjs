import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { launch, url } from './browser.mjs'

const software = process.env.WINDTRACE_SOFTWARE_GPU === '1'
const { browser, page } = await launch(software ? {width:480,height:270} : { width: 768, height: 480 })
if (software) await page.addInitScript(() => {
  localStorage.setItem('windtrace.preferences.v1',JSON.stringify({quality:0,resolutionScale:.7}))
})
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
page.on('console', (message) => {
  if (message.type() === 'error' || /INVALID_(VALUE|OPERATION|ENUM)|shader error/i.test(message.text()))
    errors.push(message.text())
})

try {
  await page.goto(url + '/?qa=traveler')
  await page.waitForFunction(() => !!window.travelerReview, undefined, {timeout:90000})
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
    const scout = g.spawn('wisp', 0, -1.5)
    scout.face = 0
    scout.wind()
    let defend = Infinity, cueTime = 0
    const before = scout.hp
    for (let i = 0; i < 390 && scout.hp === before; i++) {
      if (g.elapsed >= defend) {
        guard()
        defend = Infinity
      }
      const events = g.events.length
      step(1)
      if (g.events.slice(events).some((event) => event.name === 'wind-arrow-cue')) {
        cueTime = g.worldTime
        defend = g.elapsed + .134
      }
    }
    const arrow = {
      fired: g.events.some((event) => event.name === 'wind-arrow'),
      reflected: g.events.some((event) => event.name === 'reflect'),
      damage: before - scout.hp, hp: g.hp, cueTime,
    }

    start()
    const lineup = [
      g.spawn('guardian', 0, 2.8),
      g.spawn('roamer', 1.78, 5),
      g.spawn('roamer', -1.7, 5),
      g.spawn('beast', 2, 6.7),
    ]
    const contacts = []
    let simultaneous = 0, crowdRadius = [], outerSlots = [], closest = 10
    for (let i = 0; i < 1500; i++) {
      const events = g.events.length
      g.hp = 100
      step(1)
      const active = lineup.filter((enemy) => enemy.attackLive).length
      simultaneous = Math.max(simultaneous, active)
      if (i === 600) {
        const outer = lineup.filter((enemy) => !g.director.order(enemy).primary)
        const distanceFromPlayer = point => Math.hypot(point.x-g.physics.pos.x,point.z-g.physics.pos.z)
        crowdRadius = outer.map(enemy=>distanceFromPlayer(enemy.pos))
        outerSlots = outer.map(enemy=>distanceFromPlayer(g.director.order(enemy).anchor))
      }
      for (const e of lineup) for (const other of lineup) if (e.id < other.id)
        closest = Math.min(closest, Math.hypot(e.pos.x - other.pos.x, e.pos.z - other.pos.z))
      if (g.events.slice(events).some((event) => event.name === 'hurt')) contacts.push(g.worldTime)
    }
    const spacing = contacts.slice(1).map((t, i) => t - contacts[i])

    g.start(571, false)
    const { campSites } = await import('/src/world/chapter.ts')
    g.physics.reset(campSites[3].x, campSites[3].z + 3.1)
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
    // Warnings now live on the actor itself. Wait for the actual cue window.
    for(let i=0;i<160 && !g.effects.signals.marker(flank.id);i++)step(1)
    render()
    const mark=g.effects.signals.marker(flank.id)
    const edge=!!mark && mark.position.distanceTo(flank.rig.tip)<.001 && mark.material.uniforms.opacity.value>0
    start()
    g.physics.reset(0,9.7)
    const actor = g.spawn('roamer',0,2.8)
    actor.face=0
    actor.rig.carry.draw('manual')
    actor.rig.carry.advance(1)
    actor.enter('recover',1)
    actor.pose(0)
    const at=actor.pos.clone(), neutral=new at.constructor()
    const initial=actor.rig.tip.y, pelvis=actor.rig.nodes.Pelvis.position.y
    actor.showParry()
    let parryLift=0
    for(let i=0;i<24;i++){step(1);parryLift=Math.max(parryLift,actor.rig.tip.y-initial)}
    actor.break(undefined,true)
    step(66)
    const kneel=pelvis-actor.rig.nodes.Pelvis.position.y
    const forwardKnee=actor.rig.nodes.ShinR.getWorldPosition(at).z
    const backKnee=actor.rig.nodes.ShinL.getWorldPosition(neutral).z

    start()
    g.physics.reset(0,9.7)
    const golem=g.spawn('guardian',0,2.8)
    golem.pose(0)
    const boot = golem.rig.nodes.FootR.getWorldPosition(at).y
    golem.wind(attacks.guardian[2])
    let raisedBoot=0
    for(let i=0;i<72;i++){step(1);raisedBoot=Math.max(raisedBoot,golem.rig.nodes.FootR.getWorldPosition(neutral).y-boot)}
    const models = ['roamer','beast','guardian','duelist','wisp'].map(kind => {
      const e = g.spawn(kind,8,7)
      e.pose(0)
      const skin = e.rig.model.getObjectByName('SculptedBody')
      let dirtyMaps = 0
      e.rig.model.traverse(node => {
        if (node.material?.normalMap || node.material?.roughnessMap) dirtyMaps++
      })
      return {kind, skinned:skin.isSkinnedMesh, vertices:skin.geometry.attributes.position.count, dirtyMaps}
    })
    const pose = {parryLift,kneel,asymmetry:Math.abs(forwardKnee-backKnee),raisedBoot,models}
    const gl = film.renderer.getContext().getError()
    return { defenses, arrow, arcades, simultaneous, crowdRadius, outerSlots, closest, spacing, eye, edge, gl, pose, step: TUNE.step }
  })
  console.log(JSON.stringify(combat))
  assert.ok(combat.defenses.every((row) => row.parries === 1 && row.hp === 100), JSON.stringify(combat.defenses))
  assert.deepEqual(combat.defenses.map(row => row.posture), [1, .72, .4, .28])
  assert.ok(combat.defenses.flatMap((row) => row.windows).every((ms) => ms >= 220 && ms <= 250), JSON.stringify(combat.defenses))
  assert.ok(combat.arrow.fired && combat.arrow.reflected && combat.arrow.damage === 38 && combat.arrow.hp === 100, JSON.stringify(combat.arrow))
  assert.ok(combat.spacing.length >= 2 && Math.min(...combat.spacing) >= .48 - 1e-6)
  assert.ok(combat.simultaneous === 1 && combat.closest >= .68)
  // The slot is stable while a hit can move the player before a circling enemy catches up.
  assert.ok(combat.outerSlots.length >= 1 && combat.outerSlots.every(distance=>distance >= 3.7 && distance <= 5.1))
  assert.ok(combat.crowdRadius.every((distance,i)=>Math.abs(distance-combat.outerSlots[i])<=1.05))
  assert.equal(combat.arcades.archAlerts, 3)
  assert.equal(combat.arcades.archOutside, 0)
  assert.ok(combat.arcades.archAttackers <= 2 && combat.arcades.archGap >= .68)
  assert.equal(combat.eye, true)
  assert.equal(combat.edge, true)
  assert.equal(combat.gl, 0)
  assert.ok(combat.pose.parryLift > .22 && combat.pose.kneel > .24 && combat.pose.asymmetry > .18,JSON.stringify(combat.pose))
  assert.ok(combat.pose.raisedBoot > .15,JSON.stringify(combat.pose))
  assert.ok(combat.pose.models.every(({skinned,vertices,dirtyMaps}) => skinned && vertices > 400 && dirtyMaps === 0))
  assert.deepEqual(errors, [])
  await writeFile('QA/enemy-overhaul.json', JSON.stringify(combat, null, 2))
} finally {
  await browser.close()
}
