import './ui/style.css'
import * as T from 'three'
import { initPhysics, Physics } from './core/physics'
import { Input } from './core/input'
import { ChaseCamera } from './render/camera'
import { EntryShot } from './render/entry-shot'
import { foregroundFade } from './render/daylight'
import { FirstPersonRig } from './render/first-person'
import { EnemyVisibility } from './render/enemy-visibility'
import { TUNE, clamp, damp, deltaAngle } from './core/config'
import type { FlowState } from './flow/flow'
import { loadActors } from './actors/rig'
import { Run } from './game/run'
import { Sound } from './game/audio'
import { Effects } from './render/effects'
import { Film } from './render/film'
import { World } from './world/world'
import { HorizonSilhouettes } from './world/visibility'
import { Interface } from './ui/interface'
import { boundaryWind, height } from './world/terrain'
import { Session } from './flow/session'
import { Opening } from './cinematic/opening'
const canvas = document.querySelector<HTMLCanvasElement>('#game')!
async function boot() {
  const film = new Film(canvas),
    scene = new T.Scene(),
    gameplay = new T.Group(),
    camera = new ChaseCamera(),
    input = new Input(canvas)
  scene.add(gameplay)
  await Promise.all([initPhysics(), loadActors()])
  const physics = new Physics(),
    effects = new Effects(gameplay),
    game = new Run(gameplay, physics, input, effects, new Sound()),
    session = new Session(game),
    world = new World(scene, film.renderer, physics),
    ui = new Interface(session, camera, film, world),
    opening = new Opening(scene, game.sound),
    hands = new FirstPersonRig(game.hero),
    enemyVisibility = new EnemyVisibility(),
    horizon = new HorizonSilhouettes(scene, film.renderer.extensions.has('WEBGL_multi_draw')),
    entry = new EntryShot(),
    titleCam = new T.PerspectiveCamera(48, 1, 0.09, 320)
  camera.camera.add(hands.root)
  scene.add(camera.camera)
  let frozenFrame: FlowState | undefined
  const resize = () => {
    frozenFrame = undefined
    film.resize(innerWidth, innerHeight)
    camera.resize(innerWidth, innerHeight)
    titleCam.aspect = innerWidth / innerHeight
    titleCam.updateProjectionMatrix()
    opening.resize(innerWidth, innerHeight)
  }
  window.addEventListener('resize', resize)
  resize()
  const metrics: number[] = []
  let frames = 0,
    nowT = 0,
    visualTime = 0,
    prev = performance.now(),
    acc = 0,
    previousMode = game.mode,
    measure = 0
  const position = new T.Vector3(),
    heroTitle = new T.Vector3(0, height(0, 5) + 0.02, 5),
    openingSpawn = new T.Vector3(0, height(0, 5) + 0.04, 5)
  let titleSpace = 0
  const titleView = (t: number, dt = 0) => {
    const state = game.flow.state
    const settings = state.mode === 'title' && state.panel === 'settings'
    titleSpace = damp(titleSpace, settings ? 1 : 0, 13, dt)
    if (titleSpace < .001 && !settings) titleSpace = 0
    const narrow = clamp((1.65 - titleCam.aspect) / .65, 0, 1)
    const portrait = Math.max(0, 1 / titleCam.aspect - 1)
    const portraitDistance = narrow * 2.8 + portrait * 5.1
    const sideOffset = .292 + .013 * narrow + .04 * clamp(portrait / .6, 0, 1)
    titleCam.position.set(
      1.59 + 0.14 * Math.sin(t * 0.12) + .31 * titleSpace,
      heroTitle.y + 1.45 + 0.035 * Math.sin(t * 0.3) + .07 * titleSpace,
      8.91 + 0.09 * Math.sin(t * 0.14) + (1.18 + portraitDistance) * titleSpace,
    )
    titleCam.lookAt(heroTitle.x - 1.24 * (1 - titleSpace), heroTitle.y + 1.21, heroTitle.z + 0.1)
    const lens = 48 + (camera.fov - TUNE.camera.fov) * .72 * titleSpace
    const lensChanged = titleCam.fov !== lens
    titleCam.fov = lens
    if (titleSpace > 0)
      titleCam.setViewOffset(innerWidth, innerHeight, -sideOffset * titleSpace * innerWidth, 0, innerWidth, innerHeight)
    else if (titleCam.view?.enabled) titleCam.clearViewOffset()
    else if (lensChanged) titleCam.updateProjectionMatrix()
  }
  titleView(0)
  game.flow.subscribe((state, previous) => {
    if (state.mode === 'opening') {
      acc = 0
      game.sound.resetCinema()
      const launch = state.target === 'play'
      const chase = launch ? camera : new ChaseCamera()
      chase.fov = camera.fov
      chase.distance = camera.distance
      chase.resize(innerWidth, innerHeight)
      chase.reset()
      chase.update(0, launch ? physics.pos : openingSpawn, 0, {
        yaw: 0,
        pitch: TUNE.camera.pitch,
        firstPerson: false,
      }, physics, 0)
      const destination = state.target === 'title' ? titleCam : camera.camera
      gameplay.visible = false
      hands.update(false)
      opening.start(chase.camera, destination, !launch)
    } else if (previous.mode === 'opening') {
      opening.stop()
      game.sound.resetCinema()
      acc = 0
      gameplay.visible = true
    }
  })
  let qa: typeof import('./game/replay') | undefined
  const query = new URL(location.href).searchParams
  const inspectTraveler = import.meta.env.DEV && query.get('qa') === 'traveler'
  const fastReplay = import.meta.env.DEV && query.has('fast') && query.get('qa') === 'acceptance'
  if (inspectTraveler) {
    const { installTravelerReview } = await import('./game/traveler-review')
    installTravelerReview(game, world, ui, film, camera)
  } else if (import.meta.env.DEV && query.has('qa')) {
    qa = await import('./game/replay')
    qa.initReplay(game, ui, film)
  }
  document.getElementById('loading')!.hidden = true
  if (inspectTraveler) return
  film.renderer.setAnimationLoop((stamp) => {
    const state = game.flow.state
    const still = !qa && state.mode !== 'title' && state.mode !== 'play' && state.mode !== 'opening' &&
      state.panel !== 'settings'
    if (still && state === frozenFrame) {
      prev = stamp
      return
    }
    if (!qa && game.mode !== 'play' && game.mode !== 'opening' && stamp - prev < 15) return
    const raw = (stamp - prev) / 1000
    prev = stamp
    const dt = clamp(raw, 0, TUNE.maxFrame)
    nowT += dt
    frames++
    if (raw > 0 && raw < 1) {
      metrics.push(raw * 1000)
      if (metrics.length > 240) metrics.shift()
    }
    measure += dt
    if (measure > 0.45) {
      measure = 0
      const a = [...metrics].sort((a, b) => a - b)
      ui.fps = 1000 / (a.reduce((s, v) => s + v, 0) / (a.length || 1) || 16.67)
      ui.p95 = a[Math.floor(a.length * 0.95)] || 0
    }
    let active: T.PerspectiveCamera,
      sceneryTime = visualTime,
      scenerySpeed = 0,
      gust = 0
    if (game.mode === 'opening') {
      entry.cancel()
      const frame = opening.advance(document.hidden ? 0 : clamp(raw, 0, 0.25))
      previousMode = game.mode
      if (frame.done) {
        if (game.flow.state.mode === 'opening' && game.flow.state.target === 'play') visualTime += frame.time
        session.finishOpening()
        return
      }
      active = frame.camera
      position.copy(frame.position)
      gameplay.visible = frame.handoff
      if (frame.handoff) {
        const toPause = game.flow.state.mode === 'opening' && game.flow.state.target === 'pause'
        game.hero.root.visible = !toPause || !camera.eyeView
        hands.update(toPause && camera.eyeView)
        if (toPause) position.copy(physics.pos)
      }
      if (!frame.handoff || (game.flow.state.mode === 'opening' && game.flow.state.target === 'play'))
        sceneryTime += frame.time
      gust = frame.gust
    } else if (game.mode === 'title') {
      entry.cancel()
      visualTime += dt
      const t = visualTime
      game.hero.root.visible = true
      hands.update(false)
      game.hero.update(
        dt,
        heroTitle,
        1.17 + 0.038 * Math.sin(t * 0.19),
        0,
        true,
        0,
      )
      effects.shadow(0, heroTitle, height(0, 5), 1.31)
      effects.update(0)
      titleView(t, dt)
      sceneryTime = visualTime
      active = titleCam
      position.copy(heroTitle)
      for (const e of game.enemies) e.rig.root.visible = false
    } else {
      const entering = game.mode === 'play' && previousMode === 'title' && !qa &&
        physics.pos.distanceToSquared(openingSpawn) < 0.25
      if (game.mode === 'play' && previousMode !== 'play') {
        acc = 0
        if (
          previousMode === 'title' ||
          previousMode === 'won' ||
          previousMode === 'lost'
        ) {
          camera.reset()
          physics.previous.copy(physics.pos)
        }
      }
      if (game.mode !== 'play') entry.cancel()
      if (game.mode === 'play' && !entry.active && !entering) {
        acc += fastReplay ? TUNE.step * 12 : dt
        let count = 0
        while (
          acc + 1e-9 >= TUNE.step &&
          count++ < 14 &&
          game.mode === 'play'
        ) {
          qa?.beforeTick(game)
          game.tick(TUNE.step)
          acc -= TUNE.step
        }
      }
      const alpha = clamp(acc / TUNE.step, 0, 1)
      const poseAlpha = game.mode === 'play' && game.stop <= 0 ? alpha : 1
      position.lerpVectors(physics.previous, physics.pos, poseAlpha)
      game.hero.root.position.copy(position)
      game.hero.poseHistory.display(poseAlpha)

      for (const e of game.enemies) {
        e.rig.root.visible = !e.released
        e.rig.poseHistory?.display(poseAlpha)
        e.rig.root.position.lerpVectors(e.previous, e.pos, alpha)
      }
      game.fragments.render(poseAlpha)
      const speed = Math.hypot(physics.vel.x, physics.vel.z)
      if (game.mode === 'play' && game.stop <= 0)
        visualTime += dt * game.worldRate
      sceneryTime = visualTime
      scenerySpeed = Math.hypot(physics.vel.x, physics.vel.z)
      const shake = session.settings.shake
      if (session.settings.reducedFlash || shake === 0) camera.impact = 0
      else if (game.mode === 'play') camera.impact = Math.max(camera.impact, game.pulse * shake)
      camera.update(
        dt,
        position,
        speed,
        input,
        physics,
        Math.max(game.film, game.sheathCinema * 0.7, game.finisherFocus * 1.34),
        game.hitDirection,
        {
          drawn: game.hero.carry.state !== 'sheathed',
          target: game.lock.target?.rig.root.position ?? game.cameraTarget,
          locked: !!game.lock.target,
          targetHeight: game.lock.target ? game.lock.target.spec.h * 0.66 : undefined,
        },
      )
      game.hero.root.visible = !camera.eyeView
      hands.update(camera.eyeView)
      active = camera.camera
      if (entering) entry.start(titleCam, camera.camera)
      if (entry.active) {
        active = entry.move(Math.min(raw, .15), camera.camera, physics)
        const heading = 1.17 + deltaAngle(1.17, physics.facing) *
          (entry.progress ** 2 * (3 - 2 * entry.progress))
        game.hero.update(dt, position, heading, 0, true, 0)
      }
      if (game.debug) {
        const pts = [
          game.hero.prevBase,
          game.hero.prevTip,
          game.hero.base,
          game.hero.tip,
          game.hero.prevTip,
          game.hero.tip,
        ]
        for (const e of game.enemies) {
          pts.push(e.rig.base, e.rig.tip)
          const y = e.pos.y + e.spec.h * 0.5
          for (let j = 0; j < 12; j++) {
            const a = (j / 12) * 6.283,
              b = ((j + 1) / 12) * 6.283
            pts.push(
              new T.Vector3(
                e.pos.x + Math.cos(a) * e.spec.r,
                y,
                e.pos.z + Math.sin(a) * e.spec.r,
              ),
              new T.Vector3(
                e.pos.x + Math.cos(b) * e.spec.r,
                y,
                e.pos.z + Math.sin(b) * e.spec.r,
              ),
            )
          }
        }
        effects.hitboxes(pts)
      } else if (effects.debug.visible) effects.hitboxes([])
    }
    previousMode = game.mode
    const sceneTime = qa?.review(active, position, sceneryTime) ?? sceneryTime
    world.update(
      sceneTime,
      position,
      scenerySpeed,
      active,
      game.mode === 'play' && game.dodgeTime > 0,
      gust,
    )
    active.updateMatrixWorld()
    foregroundFade.anchor.value.copy(position)
    foregroundFade.anchor.value.y += 1.17
    foregroundFade.strength.value = active === camera.camera && !camera.eyeView && game.mode === 'play'
      ? .34 + camera.battle * .56 : 0
    const rimGust = game.mode === 'play' ? boundaryWind(position.x, position.z) * .65 : 0
    game.sound.cinema(game.mode === 'play' ? game.film : 0, gust + rimGust)
    session.update(dt)
    ui.update(dt, active, entry.progress)
    if (gameplay.visible) {
      game.hero.traveler?.fabric.present()
      game.hero.batch?.sync()
      for (const enemy of game.enemies) enemy.rig.batch?.sync()
    }
    if (game.mode === 'play')
      effects.signals.present(game.enemies, active, game.lock.target, position, physics.facing, session.settings.reducedFlash)
    else effects.signals.hideTactical()
    try {
      if (game.mode !== 'title' && game.mode !== 'opening')
        enemyVisibility.apply(game.enemies, active.position, position, camera.eyeBlend, dt, (enemy) => enemy.rig.batch?.display)
      if (gameplay.visible) horizon.apply(game.enemies.map(enemy => enemy.rig.root))
      film.render(
        scene,
        active,
        nowT,
        game.mode === 'title' || game.mode === 'opening' ? 0 :
          game.film * (session.settings.reducedFlash ? .55 : 1),
        game.mode === 'play' && !session.settings.reducedFlash ? game.pulse : 0,
        gameplay.visible && game.mode !== 'opening' && effects.windSlash.mesh.visible,
        game.mode === 'play' && !session.settings.reducedFlash ? game.dodgeSlow / 0.4 : 0,
      )
    } finally {
      horizon.restore()
      enemyVisibility.restore()
      game.hero.poseHistory?.restore()
      for (const enemy of game.enemies) enemy.rig.poseHistory?.restore()
    }
    frozenFrame = still ? state : undefined
    qa?.afterFrame(game, ui, film, raw, frames)
    if (qa?.complete()) film.renderer.setAnimationLoop(null)
  })
}
boot().catch((error) => {
  console.error(error)
  const box = document.querySelector<HTMLElement>('#loading span')!
  box.textContent = '未能启动游戏：' + String(error?.message || error)
})
