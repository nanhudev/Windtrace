import { PerspectiveCamera, type Mesh, type Scene } from 'three'
import type { EnemyKind } from '../actors/enemy'
import { TUNE, WIND_SLASH_STAGE } from '../core/config'
import { report, screenshot } from '../core/capture'
import type { Film } from '../render/film'
import type { Run } from './run'
import { thresholds } from './field'
import { type Technique, techniqueTune } from './techniques'

export async function techniqueChecks(g: Run, film: Film) {
  const cases: { name: string; pass: boolean; detail: unknown }[] = []
  const check = (name: string, pass: boolean, detail: unknown) => cases.push({ name, pass, detail })
  const tick = (count: number, before?: () => void, after?: () => boolean | void) => {
    for (let i = 0; i < count && g.mode === 'play'; i++) {
      before?.()
      g.tick(TUNE.step)
      if (after?.()) break
    }
  }
  const key = (code: string, down: boolean) =>
    document.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true, cancelable: true }))
  const press = (code: string) => { key(code, true); key(code, false) }
  const tap = (button = 0) => {
    g.input.canvas.dispatchEvent(new PointerEvent('pointerdown', { button }))
    window.dispatchEvent(new PointerEvent('pointerup', { button }))
  }
  const equip = (...techniques: Technique[]) => {
    g.start(20208)
    const checkpoint = g.checkpoint()!
    const earned = thresholds.slice(0, techniques.length).reduce((sum: number, n) => sum + n, 0)
    g.start(20208, false, { checkpoint: { ...checkpoint, totalXp: earned, techniques } })
    tick(15)
  }
  const near = (kind: EnemyKind, x: number, z: number) => {
    const enemy = g.spawn(kind, x, z)
    enemy.enter('broken', 15)
    return enemy
  }
  const events = (name: string) => g.events.filter((event) => event.name === name)
  const shown = (name: string) =>
    g.effects.techniques.group.children.some((mesh) => mesh.name.startsWith(name) && mesh.visible)
  const camera = new PerspectiveCamera(60, film.canvas.width / film.canvas.height, .1, 145)
  const capture = (name: string) => {
    const p = g.physics.pos
    camera.position.set(p.x + 3, p.y + 4, p.z + 8)
    camera.lookAt(p.x, p.y + .8, p.z - 3)
    film.render(g.scene.parent as Scene, camera, g.elapsed, 0, 0)
    return screenshot(film.canvas, 'technique-' + name)
  }
  const images: Promise<void>[] = []

  // Reproduce the exact two-threshold kill with a real Iai input and a nearby bystander.
  equip()
  g.growth.award('roamer', false)
  g.hp = 48
  const elite = near('guardian', 0, 3.48), pushed = near('roamer', 1.55, 5)
  elite.hp = 1
  tap()
  tick(80, undefined, () => g.kills === 1)
  check('technical kill crosses two levels, heals and interrupts nearby trash',
    g.growth.level === 3 && g.growth.pending === 2 && g.lastXP === 94 &&
    g.hp === 82 && pushed.state === 'stagger' && shown('technique-ring'),
    { xp: g.lastXP, level: g.growth.level, pending: g.growth.pending, hp: g.hp, nearby: pushed.state })
  tick(90)
  if (g.mode === 'insight') press('Escape')
  g.sword.parry()
  g.slow = TUNE.combat.slowDuration
  press('KeyE')
  tick(1)
  check('E gives the parry slash priority over an unspent choice',
    g.sword.stage === WIND_SLASH_STAGE && g.growth.pending === 2,
    { stage: g.sword.stage, pending: g.growth.pending })

  equip('resonance', 'cloudbreak')
  const armored = near('duelist', 0, 3.48)
  armored.second = true
  const iai = []
  for (let swing = 0; swing < 3; swing++) {
    g.physics.reset(0, 5)
    armored.pos.set(0, armored.home.y, 3.48)
    armored.knock.set(0, 0, 0)
    armored.enter('windup', 15)
    const before = armored.hp
    tap()
    tick(80, undefined, () => armored.hp < before)
    iai.push({ damage: before - armored.hp, intent: g.swordIntent, state: armored.state, aura: shown('technique-blade') })
    if (swing === 2 && iai[2].aura) images.push(capture('resonance'))
    tick(76)
    press('KeyR')
    tick(121)
  }
  check('Iai pierces active armor and two hits charge a double-damage posture break',
    iai[0].damage === 36 && iai[1].damage === 36 && iai[2].damage === 72 &&
    iai[1].intent === 2 && iai[2].intent === 0 && iai.every((cut) => cut.state === 'broken' && cut.aura),
    iai)

  equip('listen', 'undertow', 'chainstar')
  const center = near('guardian', 0, 3.48)
  const behind = near('roamer', 0, 7.5)
  near('beast', -5, 3.8)
  near('beast', 5.7, 3.8)
  g.sword.parry()
  tap()
  tick(90, undefined, () => events('undertow').length > 0)
  check('a 360-degree riposte reaches behind and chains to at most two other foes',
    center.hp < center.spec.hp && behind.hp <= behind.spec.hp - techniqueTune.undertow.damage &&
    events('chainstar').length === 2 && shown('technique-ring') && shown('chainstar-bolt') &&
    Math.abs(g.sword.window - .255) < 1e-9,
    { hp: [center.hp, behind.hp], arcs: events('chainstar').map((event) => event.id), window: g.sword.window })
  if (shown('technique-ring')) images.push(capture('undertow'))

  equip('whitewake')
  g.physics.reset(-29, -34)
  g.input.firstPerson = true
  g.hero.carry.draw('manual')
  g.hero.carry.advance(1)
  const slopeFoes = [near('roamer', -32.15, -41), near('beast', -26.2, -42.5)]
  tap()
  let painted = false, nextLink = 0
  tick(200, () => {
    if (nextLink < 2 && g.sword.stage === nextLink && g.sword.phase > 0.49) {
      tap()
      nextLink++
    }
  }, () => {
    if (!painted && shown('whitewake-crescent') && events('whitewake-hit').length > 0) {
      painted = true
      images.push(capture('whitewake'))
    }
  })
  check('the actual third strike launches a visible crescent that hits both sides of a hill',
    painted && events('whitewake').length === 1 && events('whitewake-hit').length === 2 &&
    slopeFoes.every((enemy) => enemy.hp === enemy.spec.hp - techniqueTune.wave.damage),
    { hits: events('whitewake-hit').map((event) => event.id), hp: slopeFoes.map((enemy) => enemy.hp) })

  equip('afterimage', 'swallow', 'stride', 'return')
  g.hero.carry.draw('manual')
  g.hero.carry.advance(1)
  const chase = near('roamer', 0, 3.6)
  chase.wind()
  let stepped = false
  tick(190, () => {
    if (!stepped && chase.secondsToImpact <= 0.065) {
      press('ShiftLeft')
      stepped = true
    }
  }, () => events('afterimage').length > 0)
  const dodged = events('afterimage').length > 0 && g.hp === TUNE.health && shown('windstep-afterimage')
  if (dodged) images.push(capture('afterimage'))
  tick(45)
  press('ShiftLeft')
  tick(1)
  check('a true near-miss makes an origin echo, damages the attacker and refreshes windstep',
    dodged && chase.hp === chase.spec.hp - techniqueTune.echo.damage &&
    events('wind-step').length === 2 && Math.abs(g.sword.attackRate - 1.18) < 1e-9,
    { dodged, health: g.hp, enemyHealth: chase.hp, steps: events('wind-step').length, rate: g.sword.attackRate })

  tick(75)
  key('KeyW', true)
  tick(160, undefined, () => g.strideReady)
  key('KeyW', false)
  const charged = g.strideReady
  g.physics.reset(0, 5)
  const strideTarget = near('roamer', 0, 3.43)
  tap()
  tick(80, undefined, () => strideTarget.hp < strideTarget.spec.hp)
  const strideDamage = strideTarget.spec.hp - strideTarget.hp
  const strideSpent = g.strideMeters === 0 && events('stride').some((event) => event.id === strideTarget.id)
  tick(78)
  g.hp = 50
  g.physics.reset(0, 5)
  strideTarget.pos.set(0, strideTarget.home.y, 3.43)
  strideTarget.hp = 1
  strideTarget.knock.set(0, 0, 0)
  strideTarget.enter('broken', 10)
  tap()
  tick(80, undefined, () => strideTarget.state === 'dead')
  check('movement charges a damaging strike and the follow-up kill heals with Return',
    charged && strideSpent && strideDamage === Math.round(TUNE.combat.attacks[0].damage * techniqueTune.strideDamage) && g.hp === 60 &&
    events('return').filter((event) => event.id === strideTarget.id).length === 1,
    { charged, spent: strideSpent, damage: strideDamage, health: g.hp, heals: events('return') })

  g.start(571, true)
  let guardAt = Infinity
  tick(4600, () => {
    if (g.trialEnemy?.flash && !g.trialEnemy.beat.danger) guardAt = g.elapsed + TUNE.step
    if (g.elapsed >= guardAt) {
      if (g.parries % 2) tap(2)
      else press('KeyQ')
      guardAt = Infinity
    }
  }, () => g.trialStreak >= 5)
  check('the trial records a five-parry streak and lights both milestones',
    g.trialStreak === 5 && g.trialBest >= 5 && g.trialAccuracy === 100 &&
    events('trial-3').length === 1 && events('trial-5').length === 1,
    { streak: g.trialStreak, best: g.trialBest, accuracy: g.trialAccuracy, attempts: g.trialAttempts })
  tick(68)
  press('KeyQ')
  tick(32)
  const glow = g.scene.getObjectByName('technique-blade-aura') as Mesh
  check('a failed window resets the streak without losing its best',
    g.trialStreak === 0 && g.trialBest >= 5 && g.trialAccuracy === 83,
    { streak: g.trialStreak, best: g.trialBest, accuracy: g.trialAccuracy, blade: glow.visible })
  g.title()

  await Promise.all(images)
  await report('V03-techniques', {
    passed: cases.filter((test) => test.pass).length,
    total: cases.length,
    cases,
  })
}
