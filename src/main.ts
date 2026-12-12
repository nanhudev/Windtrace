import * as T from 'three'
import { initPhysics, Physics } from './core/physics'
import { Input } from './core/input'
import { ChaseCamera } from './render/camera'
import { EntryShot } from './render/entry-shot'
import { foregroundFade } from './render/daylight'
import { FirstPersonRig } from './render/first-person'
import { EnemyVisibility } from './render/enemy-visibility'
import { TUNE, clamp, damp, deltaAngle } from './core/config'
import { FrameBudget } from './render/frame-budget'
import { loadActors } from './actors/rig'
import { Run } from './game/run'
import { Sound } from './game/audio'
import { Effects } from './render/effects'
import { Film } from './render/film'
import { World } from './world/world'
import { HorizonSilhouettes } from './world/visibility'
import { Fauna } from './world/fauna'
import { Interface } from './ui/interface'
import { boundaryWind, height } from './world/terrain'
import { chapterVistaDistance, overlookSite, spawnSite } from './world/chapter'
import { Session } from './flow/session'
import { Opening } from './cinematic/opening'
import type { MapMount } from './maps/mount'
import { ordinaryMotion } from './maps/types'
import { loadPassage, newPassage, savePassage } from './flow/passage'
import { getWeaponModule } from './weapons/registry'
import { Campfire } from './render/campfire'
import { RoadShrines } from './world/road-shrines'
const canvas = document.querySelector<HTMLCanvasElement>('#game')!
type BootOptions = {
  createMap?: (renderer: T.WebGLRenderer, scene: T.Scene) => MapMount
  status?: (message: string) => void
}

export async function boot(sound: Sound, { createMap, status }: BootOptions = {}) {
  status?.('正在初始化场景…')
  const film = new Film(canvas), scene = new T.Scene()
  let mount: MapMount | undefined
  try {
    await Promise.all([initPhysics(), loadActors()])
    if (!createMap && new URLSearchParams(location.search).get('journey')==='1') {
      const { buildRoad }=await import('./world/road')
      mount=buildRoad(film.renderer,scene)
    } else mount = createMap?.(film.renderer, scene)
    await startMountedGame(sound, film, scene, mount, status)
  } catch (error) {
    try { mount?.dispose() } finally { film.renderer.dispose() }
    throw error
  }
}

async function startMountedGame(sound: Sound, film: Film, scene: T.Scene, mount?: MapMount, status?: BootOptions['status']) {
  const gameplay = new T.Group(), camera = new ChaseCamera(), input = new Input(canvas)
  scene.add(gameplay)
  const map = mount?.map
  const campaign = map?.id==='road'
  let passage = campaign ? loadPassage() : null
  if (campaign && !passage) {
    const first=newPassage()
    if(savePassage(first,null)) passage=first
    else passage=loadPassage()
  }
  if (campaign && (!passage || passage.phase==='clear')) {
    location.replace('./')
    return
  }
  if (map) camera.camera.far = 320
  const physics = mount ? new Physics({
    world: mount.physics, height: (x, z) => mount.map.height(x, z),
    spawn: mount.map.getSpawn().at, size: mount.map.size ?? 256, movement: input => mount.map.movement?.(input) ?? ordinaryMotion,
  }) : new Physics()
  const effects = new Effects(gameplay, physics.height),
    game = new Run(gameplay, physics, input, effects, sound, map, getWeaponModule(passage?.arms), passage??undefined),
    session = new Session(game),
    world = map ? null : new World(scene, film.renderer, physics),
    fauna = world ? new Fauna(scene) : null,
    ui = new Interface(session, camera, film, world ?? mount ?? null),
    opening = world ? new Opening(scene, game.sound) : null,
    enemyVisibility = new EnemyVisibility(),
    horizon = new HorizonSilhouettes(scene, film.renderer.extensions.has('WEBGL_multi_draw')),
    entry = new EntryShot(),
    titleCam = new T.PerspectiveCamera(48, 1, 0.09, map ? 320 : chapterVistaDistance)
  if (fauna) game.onClash = (at) => fauna.startle(at)
  const shrines=game.crossing ? new RoadShrines(scene,physics,game) : null
  const fire=game.crossing ? new Campfire(scene,physics) : null
  let hands=new FirstPersonRig(game.hero)
  game.onEquip=hero=>{
    hands.dispose()
    hands=new FirstPersonRig(hero)
    camera.camera.add(hands.root)
  }
  camera.camera.add(hands.root)
  scene.add(camera.camera)
  const resize = () => {
    film.resize(innerWidth, innerHeight)
    camera.resize(innerWidth, innerHeight)
    titleCam.aspect = innerWidth / innerHeight
    titleCam.updateProjectionMatrix()
    opening?.resize(innerWidth, innerHeight)
  }
  resize()
  const budget = new FrameBudget()
  let wake = () => {}
  let warmedSeed: number | undefined
  let frames = 0,
    nowT = 0,
    visualTime = 0,
    prev = performance.now(),
    acc = 0,
    previousMode = game.mode
  const position = new T.Vector3(),
    heroTitle = map ? physics.pos.clone() : new T.Vector3(spawnSite.x, height(spawnSite.x, spawnSite.z) + .02, spawnSite.z),
    openingSpawn = new T.Vector3(spawnSite.x, height(spawnSite.x, spawnSite.z) + .04, spawnSite.z)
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
      heroTitle.x + 1.59 + 0.14 * Math.sin(t * 0.12) + .31 * titleSpace,
      heroTitle.y + 1.45 + 0.035 * Math.sin(t * 0.3) + .07 * titleSpace,
      heroTitle.z + 3.91 + 0.09 * Math.sin(t * 0.14) + (1.18 + portraitDistance) * titleSpace,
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
    wake()
    if (state.mode !== previous.mode) budget.reset()
    if (state.mode === 'opening' || state.mode === 'play') {
      if (!map && game.seed !== warmedSeed) {
        warmedSeed = game.seed
        game.hero.batch.sync()
        for (const enemy of game.enemies) enemy.rig.batch.sync()
        void film.warm(scene, camera.camera)
      }
    }
    if (state.mode === 'opening' && opening) {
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
      opening?.stop()
      game.sound.resetCinema()
      acc = 0
      gameplay.visible = true
    }
  })
  function renderFilm(active: T.PerspectiveCamera, time: number) {
    const feedback = game.contactFeedback
    const playing = game.mode === 'play'
    const strongEffects = playing && !session.settings.reducedFlash
    const executionGrade = playing && feedback.kind === 'execute' ? Math.max(0, 1 - feedback.age / .16) : 0
    film.render(
      scene,
      active,
      time,
      game.mode === 'title' || game.mode === 'opening' ? 0 :
        Math.max(game.film, executionGrade * .67) * (session.settings.reducedFlash ? .55 : 1),
      strongEffects ? Math.max(game.pulse, feedback.flash) : 0,
      strongEffects ? Math.max(game.dodgeSlow / 0.4, executionGrade * .65) : 0,
      feedback.point,
      strongEffects ? feedback.rim : 0,
      strongEffects && feedback.kind === 'parry' ? Math.max(0, 1 - feedback.age / .045) : 0,
      feedback.direction,
    )
  }
  let qa: typeof import('./game/replay') | undefined
  const query = new URL(location.href).searchParams
  if (import.meta.env.DEV && query.get('qa')==='journey' && passage)
    Object.assign(window,{ crossingReview:{game,session,film,camera} })
  const inspectTraveler = import.meta.env.DEV && query.get('qa') === 'traveler'
  const fastReplay = import.meta.env.DEV && query.has('fast') && query.get('qa') === 'acceptance'
  if (inspectTraveler && world) {
    const { installTravelerReview } = await import('./game/traveler-review')
    effects.setReduced(session.settings.reducedFlash)
    installTravelerReview(game, world, ui, film, camera, renderFilm)
  } else if (import.meta.env.DEV && world && query.has('qa')) {
    qa = await import('./game/replay')
    qa.initReplay(game, ui, film)
  }
  if (inspectTraveler && world) return
  let running = false, closing = false
  let frameTime = 0
  const cameraOptions = { drawn: false, target: null as T.Vector3 | null, locked: false, targetHeight: 1.3, hitLens: 0, hitShake: 0,
    returnAge:1, returnFocus:game.returnFocus, returnBearing:0, returnStrength:0, boss:undefined as typeof game.enemies[number]|undefined }
  const freeze = () => !qa && game.mode !== 'title' && game.mode !== 'play' && game.mode !== 'opening' &&
    !(session.camp?.phase==='fire' && game.mode==='won')
  const frame = (stamp: number) => {
    if (frames > 0 && !qa && game.mode === 'title' && stamp - prev < 15) return
    const started = performance.now()
    film.profile = game.debug
    const raw = (stamp - prev) / 1000
    prev = stamp
    const dt = clamp(raw, 0, TUNE.maxFrame)
    nowT += dt
    frames++
    if (game.mode === previousMode && (game.mode === 'play' || game.mode === 'title')) {
      if (budget.sample(raw * 1000, film.autoResolution && !qa && game.mode === 'play'))
        film.setAdaptiveScale(budget.scale)
      ui.fps = budget.fps
      ui.p95 = budget.p95
    }
    if (freeze()) frameTime ||= nowT
    else frameTime = 0
    let active: T.PerspectiveCamera,
      sceneryTime = visualTime,
      scenerySpeed = 0,
      gust = 0
    if (game.mode === 'opening' && opening) {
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
      effects.shadow(0, heroTitle, physics.height(heroTitle.x, heroTitle.z), 1.31)
      effects.update(0)
      titleView(t, dt)
      sceneryTime = visualTime
      active = titleCam
      position.copy(heroTitle)
      for (const e of game.enemies) e.rig.root.visible = false
    } else {
      const entering = !map && game.mode === 'play' && previousMode === 'title' && !qa &&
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
      const resting=game.mode==='won' && session.camp?.phase==='fire'
      if (resting) {
        visualTime+=dt
        game.hero.update(dt,physics.pos,fire?.heading(physics.pos) ?? .85,0,true,0)
      } else game.hero.poseHistory.display(poseAlpha)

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
      cameraOptions.drawn = game.hero.carry.state !== 'sheathed'
      cameraOptions.target = game.lock.target?.rig.root.position ?? game.cameraTarget
      cameraOptions.locked = !!game.lock.target
      cameraOptions.targetHeight = game.lock.target ? game.lock.target.spec.h * 0.66 : 1.3
      const motionStrength = game.mode === 'play' && !session.settings.reducedFlash ? shake : 0
      cameraOptions.hitLens = game.contactFeedback.fov * motionStrength
      cameraOptions.hitShake = game.contactFeedback.shake * motionStrength
      cameraOptions.returnAge=game.returnAge
      cameraOptions.returnBearing=game.returnBearing
      cameraOptions.returnStrength=motionStrength
      cameraOptions.boss=game.practice ? undefined : game.enemies.find(e=>e.spec.rank==='boss' && e.alert && e.hp>0)
      camera.update(
        dt,
        position,
        speed,
        input,
        physics,
        Math.max(game.film * motionStrength, game.sheathCinema * 0.7, game.finisherFocus * 1.34 * motionStrength),
        cameraOptions.hitShake > camera.impact ? game.contactFeedback.direction : game.hitDirection,
        cameraOptions,
      )
      game.hero.root.visible = resting || !camera.eyeView
      hands.update(!resting && camera.eyeView)
      active = fire ? fire.view(position,camera.camera,resting,dt) : camera.camera
      if (entering) entry.start(titleCam, camera.camera)
      if (entry.active) {
        active = entry.move(Math.min(raw, .15), camera.camera, physics)
        const heading = 1.17 + deltaAngle(1.17, physics.facing) *
          (entry.progress ** 2 * (3 - 2 * entry.progress))
        game.hero.update(dt, position, heading, 0, true, 0)
      }
      if (game.debug) {
        effects.debugSegment(game.hero.prevBase, game.hero.prevTip)
        effects.debugSegment(game.hero.base, game.hero.tip)
        effects.debugSegment(game.hero.prevTip, game.hero.tip)
        for (const e of game.enemies) {
          effects.debugSegment(e.rig.base, e.rig.tip)
          const y = e.pos.y + e.spec.h * 0.5
          for (let j = 0; j < 12; j++) {
            const a = j * Math.PI / 6, b = (j + 1) * Math.PI / 6
            effects.debugPoint(e.pos.x + Math.cos(a) * e.spec.r, y, e.pos.z + Math.sin(a) * e.spec.r)
            effects.debugPoint(e.pos.x + Math.cos(b) * e.spec.r, y, e.pos.z + Math.sin(b) * e.spec.r)
          }
        }
        effects.showHitboxes()
      } else if (effects.debug.visible) effects.showHitboxes()
    }
    previousMode = game.mode
    const sceneTime = qa?.review(active, position, sceneryTime) ?? sceneryTime
    world?.scenery.setWaymarksAwake(game.completed && !game.practice && game.mode !== 'title' && game.mode !== 'opening')
    world?.update(
      sceneTime,
      position,
      scenerySpeed,
      active,
      game.mode === 'play' && game.dodgeTime > 0,
      gust,
    )
    const wildActive = game.mode === 'play' && !game.practice
    fauna?.update(dt, physics.pos, wildActive, wildActive && game.dodgeTime > 0, gust)
    if (map) {
      map.update(game.mode === 'play' ? dt * game.worldRate : 0, sceneTime, position, physics.vel, active, {
        grounded: physics.grounded, motion: physics.traversal ?? ordinaryMotion, mode: 'walk',
        footstep: game.mode === 'play' && !!game.hero.traveler?.footContacts[0],
      })
      map.drainSounds?.()
    }
    active.updateMatrixWorld()
    shrines?.update(sceneTime)
    fire?.update(sceneTime,position,active)
    foregroundFade.anchor.value.copy(position)
    foregroundFade.anchor.value.y += 1.17
    foregroundFade.strength.value = active === camera.camera && !camera.eyeView && game.mode === 'play'
      ? .34 + camera.battle * .56 : 0
    const rimGust = game.mode === 'play' ? map ? physics.traversal?.wind ?? 0 : boundaryWind(position.x, position.z) * .65 : 0
    const altarWind = world && game.mode === 'play' && !game.practice
      ? .58 * (1 - T.MathUtils.smoothstep(Math.hypot(position.x - overlookSite.x, position.z - overlookSite.z), 8, 61)) : 0
    game.sound.cinema(game.mode === 'play' ? game.film : 0, gust + Math.max(rimGust, altarWind))
    session.update(dt)
    ui.update(dt, active, entry.progress)
    if (gameplay.visible) {
      game.hero.traveler?.fabric.present()
      game.hero.batch?.sync()
      for (const enemy of game.enemies) enemy.rig.batch?.sync()
    }
    effects.setReduced(session.settings.reducedFlash)
    if (game.mode !== 'play') effects.signals.hideTactical()
    film.cpuSimulation = performance.now() - started
    const backdrop = game.flow.state
    film.blur = freeze() ? backdrop.mode !== 'opening' && backdrop.panel === 'settings' ? .27 : 1 : 0
    try {
      if (game.mode !== 'title' && game.mode !== 'opening')
        enemyVisibility.apply(game.enemies, active.position, position, camera.eyeBlend, dt, (enemy) => enemy.rig.batch?.display)
      if (gameplay.visible) horizon.apply(game.enemies.map(enemy => enemy.rig.root))
      renderFilm(active, frameTime || nowT)
    } finally {
      horizon.restore()
      enemyVisibility.restore()
      if (game.mode!=='won' || session.camp?.phase!=='fire') game.hero.poseHistory?.restore()
      for (const enemy of game.enemies) enemy.rig.poseHistory?.restore()
    }
    film.cpuFrame = performance.now() - started
    qa?.afterFrame(game, ui, film, raw, frames)
    if (freeze() || qa?.complete()) {
      running = false
      film.renderer.setAnimationLoop(null)
    }
  }
  wake = () => {
    if (running || closing) return
    running = true
    prev = performance.now()
    film.renderer.setAnimationLoop(frame)
  }
  window.addEventListener('resize', () => { resize(); wake() })
  canvas.addEventListener('webglcontextrestored', wake)
  if (mount) window.addEventListener('pagehide', event => {
    if (event.persisted) return
    closing = true
    film.renderer.setAnimationLoop(null)
    try { game.title() } finally {
      try { mount.dispose() } finally { film.renderer.dispose() }
    }
  })
  session.settingsManager.subscribe(() => {
    if (!film.autoResolution) {
      budget.scale = 1
      film.setAdaptiveScale(1)
    }
    wake()
  })
  status?.('正在预热场景光影…')
  game.hero.batch.sync()
  await film.warm(scene, titleCam)
  if (passage) {
    game.start(passage.seed)
    if (passage.phase==='fire') game.flow.go('won')
  }
  prev = performance.now()
  frame(prev)
  wake()
}
