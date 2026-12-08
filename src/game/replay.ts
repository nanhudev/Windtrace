// Only loaded in the development build. Normal-path runs deliver keyboard, pointer and menu inputs.
import { Vector3, type PerspectiveCamera } from 'three'
import type { Run } from './run'
import type { Interface } from '../ui/interface'
import type { Film } from '../render/film'
import { report, screenshot } from '../core/capture'
import { TUNE, deltaAngle } from '../core/config'
import { turnCamera } from './replay-input'
import { walkingRoute } from './replay-route'
import { journeyOrder } from './field'
let mode = '',
  done = false,
  clock = 0,
  guardAt = -1,
  evadeAt = -1,
  strikeAt = -1,
  nextCut = 0
let frames = 0,
  shot = 0,
  lastReport = 0,
  frameSum = 0,
  maxCalls = 0,
  maxTris = 0,
  lastMove = 0,
  sideUntil = 0
let lastSever = -10,
  maxMove = 0,
  began = false
let waypoints: Vector3[] = [],
  routeId = -1,
  nextRoute = 0
let guardSerial = 0,
  recorded = false,
  nextShot = false
const held = new Set<string>(),
  visited = new Set<number>(),
  kills: unknown[] = [],
  insights: { time: number; level: number; cards: number }[] = [],
  cuts: unknown[] = [],
  timings: number[] = []
const saved = new Set<string>(),
  lastPos = new Vector3(),
  aimDir = new Vector3(),
  probe = new Vector3()
let observed: Run | undefined
const filmFocus = new Vector3(),
  filmView = new Vector3(),
  filmTarget = new Vector3(),
  up = new Vector3(0, 1, 0)
let filmCamera: PerspectiveCamera | undefined
let motionFilm: Film | undefined
const filmSamples: unknown[] = []
let firstContact = -1
const motionMark =
  new URLSearchParams(location.search).get('mark') === 'before'
    ? 'before'
    : 'after'
const motionMovie = new URLSearchParams(location.search).has('movie')
const attackTimes = [0.93, 1.11, 1.36, 2.95, 3.17, 3.41, 5.55, 5.75, 6.0]
let motionInput = 0
const motionFrames: {
  time: number
  stage: number
  phase: number
  wrist: number[]
  tip: number[]
  hip: number
  cape: number
}[] = []
const shots = [
  { name: 'road', at: [1.5, 2.4, 9.8], look: [-1.7, 1.5, -6], t: 3 },
  { name: 'grove', at: [-3, 2.45, -6], look: [-17, 5, -15], t: 3 },
  { name: 'grove-cloud', at: [-3, 2.45, -6], look: [-17, 5, -15], t: 36 },
] as const
export function review(camera: PerspectiveCamera, p: Vector3, t: number) {
  if (mode === 'motion' && observed?.mode === 'play') {
    // Fix the capture aspect even when the desktop chat panel is resized.
    if (motionFilm && (motionFilm.w !== 1280 || motionFilm.h !== 720))
      motionFilm.resize(1280, 720)
    camera.aspect = 16 / 9
    const pos = observed.physics.pos
    filmFocus.copy(pos).add(filmTarget.set(0, 1.03, -0.14))
    camera.position.copy(filmFocus).add(filmView.set(2.42, 1.45, 2.86))
    camera.fov = 52
    camera.updateProjectionMatrix()
    camera.lookAt(filmFocus)
    camera.updateMatrixWorld()
    p.copy(pos)
    return t
  }
  if (mode === 'film' && observed?.mode === 'play') {
    const g = observed,
      player = g.physics.pos
    const near = g.enemies
      .filter((e) => e.state !== 'dead')
      .sort(
        (a, b) =>
          a.pos.distanceToSquared(player) - b.pos.distanceToSquared(player),
      )[0]
    filmCamera = camera
    const pair = g.fragments.pieces.slice(0, 2)
    if (
      firstContact >= 0 &&
      g.elapsed - firstContact < 2.7 &&
      pair.length === 2
    ) {
      filmFocus.copy(pair[0].mesh.position).lerp(pair[1].mesh.position, 0.56)
    } else {
      filmFocus.copy(player)
      filmFocus.y += 0.94
      if (near && near.pos.distanceToSquared(player) < 22) {
        filmTarget.copy(near.pos)
        filmTarget.y += 0.94
        filmFocus.lerp(filmTarget, 0.52)
      }
    }
    if (firstContact < 0 || g.elapsed - firstContact > 2.7) {
      if (near) {
        filmView.subVectors(near.pos, player)
        filmView.y = 0
        filmView.normalize().applyAxisAngle(up, 1.08)
      } else filmView.set(0.85, 0, -0.53)
      filmView.y = 0.52
      filmView.normalize()
    }
    const d = g.physics.cameraDistance(filmFocus, filmView, 3.85)
    camera.position
      .copy(filmFocus)
      .addScaledVector(filmView, Math.max(0.3, d - 0.05))
    camera.lookAt(filmFocus)
    camera.updateMatrixWorld()
    p.copy(filmFocus)
    return t
  }
  if (mode !== 'light') return t
  const s = shots[Math.min(shot, shots.length - 1)]
  camera.position.set(...(s.at as readonly [number, number, number]))
  camera.lookAt(...(s.look as readonly [number, number, number]))
  p.set(s.look[0], 1, s.look[2])
  return s.t
}
function key(code: string, on: boolean) {
  if (held.has(code) === on) return
  if (on) held.add(code)
  else held.delete(code)
  document.dispatchEvent(
    new KeyboardEvent(on ? 'keydown' : 'keyup', {
      code,
      bubbles: true,
      cancelable: true,
    }),
  )
}
function press(code: string) {
  key(code, true)
  key(code, false)
}
function tap(g: Run, button: number) {
  g.input.canvas.dispatchEvent(
    new PointerEvent('pointerdown', {
      button,
      bubbles: true,
      cancelable: true,
    }),
  )
  window.dispatchEvent(new PointerEvent('pointerup', { button, bubbles: true }))
}
function release() {
  for (const code of [...held]) key(code, false)
}
export function initReplay(g: Run, _ui: Interface, _film: Film) {
  mode = new URLSearchParams(location.search).get('qa') || 'acceptance'
  observed = g
  if (mode === 'motion') {
    motionFilm = _film
    _film.canvas.style.objectFit = 'contain'
  }
  g.onEvent = (name) => {
    const event = g.events.at(-1)!
    if (name === 'cue' || name === 'crescent-cue' || name === 'wind-arrow-cue') {
      guardAt = g.elapsed + TUNE.step
    }
    if (name === 'danger-cue') {
      const source = g.enemies.find(e => e.id === event.id)
      if (source) evadeAt = g.elapsed + Math.max(0, source.secondsToImpact / g.worldRate - .07)
    }
    if (name === 'parry') strikeAt = g.elapsed + 0.088
    if (name === 'perfect-dodge') strikeAt = g.elapsed + 0.13
    if (name === 'kill')
      kills.push({ id: event.id, time: g.elapsed, area: g.area })
    if (name === 'sever') {
      if (firstContact < 0) firstContact = g.elapsed
      lastSever = g.elapsed
      nextShot = true
      cuts.push({
        time: g.elapsed,
        kind: g.enemies.find((e) => e.id === event.id)?.kind,
        ...g.fragments.last,
      })
    }
  }
}
export function beforeTick(g: Run) {
  if (mode === 'motion' && !done && g.mode === 'play') {
    if (
      motionInput < attackTimes.length &&
      g.elapsed >= attackTimes[motionInput]
    ) {
      tap(g, 0)
      motionInput++
    }
    return
  }
  if (
    done ||
    !['acceptance', 'benchmark', 'film'].includes(mode) ||
    g.mode !== 'play'
  )
    return
  if (
    g.ending > 0 ||
    (mode === 'film' && firstContact >= 0 && g.elapsed - firstContact < 2.55)
  ) {
    release()
    return
  }
  const p = g.physics.pos,
    live = g.enemies.filter((e) => e.state !== 'dead')
  const sector = journeyOrder.find((c) => live.some((e) => e.camp === c))
  const priority = live.filter(
    (e) => e.alert && (e.kind !== 'duelist' || sector === 5),
  )
  const pool = priority.length
    ? priority
    : live.filter((e) => g.practice || e.camp === sector)
  const enemy = pool.sort(
    (a, b) => a.pos.distanceToSquared(p) - b.pos.distanceToSquared(p),
  )[0]
  if (!enemy) {
    release()
    return
  }
  if (enemy.alert) visited.add(enemy.camp)
  const dist = p.distanceTo(enemy.pos)
  aimDir.subVectors(enemy.pos, p)
  aimDir.y = 0
  aimDir.normalize()
  const scout = enemy.kind === 'wisp'
  if (dist > (scout ? 2.6 : 4.6)) {
    if (routeId !== enemy.id || g.elapsed > nextRoute) {
      waypoints = walkingRoute(g.physics, p, enemy.pos)
      routeId = enemy.id
      nextRoute = g.elapsed + 1.75
    }
    while (
      waypoints.length &&
      Math.hypot(waypoints[0].x - p.x, waypoints[0].z - p.z) < 0.95
    )
      waypoints.shift()
    if (waypoints.length) {
      aimDir.subVectors(waypoints[0], p)
      aimDir.y = 0
      aimDir.normalize()
    }
  } else {
    routeId = -1
    waypoints = []
  }
  if (dist > (scout ? 2.25 : 3.7) && !waypoints.length) {
    const base = Math.atan2(aimDir.x, aimDir.z)
    probe.copy(p)
    probe.y += 0.74
    for (const a of [0, 0.4, -0.4, 0.76, -0.76, 1.14, -1.14, 1.49, -1.49]) {
      aimDir.set(Math.sin(base + a), 0, Math.cos(base + a))
      if (!g.physics.blocked(probe, aimDir, 1.56)) break
    }
  }
  const wanted = Math.atan2(-aimDir.x, -aimDir.z),
    dy = deltaAngle(g.input.yaw, wanted)
  if (Math.abs(dy) > 0.018)
    turnCamera(g.input,-Math.max(-.14,Math.min(.14,dy))/.00235/g.input.sensitivity)
  if (g.elapsed - lastMove > 1.4) {
    maxMove = Math.max(maxMove, p.distanceTo(lastPos))
    if (dist > (scout ? 2.3 : 3.4) && p.distanceTo(lastPos) < 0.6) {
      sideUntil = g.elapsed + 0.72
      press('Space')
    }
    lastPos.copy(p)
    lastMove = g.elapsed
  }
  key('KeyA', sideUntil > g.elapsed)
  key(
    'KeyW',
    dist > (g.sword.counterLeft > 0 ? 1.38 : 1.68) && Math.abs(dy) < 0.85,
  )
  if (evadeAt >= 0 && g.elapsed >= evadeAt) {
    press(g.windStepCharge >= 0.985 ? 'ShiftLeft' : 'Space')
    evadeAt = -1
  }
  if (guardAt >= 0 && g.elapsed >= guardAt) {
    if (++guardSerial % 2) press('KeyQ')
    else tap(g, 2)
    guardAt = -1
  }
  if (strikeAt >= 0 && g.elapsed >= strikeAt) {
    tap(g, 0)
    strikeAt = -1
    nextCut = g.elapsed + 0.31
  }
  const warning = live.some(
    (e) =>
      e.alert &&
      (e.state === 'windup' || e.state === 'swing') &&
      e.pos.distanceToSquared(p) < 20,
  )
  if (!warning && g.hp <= 55 && g.defense.charges > 0 && g.defense.breathing === 0 &&
      g.sword.stage < 0 && g.sword.stun === 0) press('KeyH')
  if (
    g.elapsed > nextCut &&
    dist < 2.35 &&
    !warning &&
    (enemy.state === 'recover' || enemy.state === 'stagger' || g.parries > 1) &&
    g.sword.guardCD < 0.16
  ) {
    tap(g, 0)
    nextCut = g.elapsed + 0.115
  }
}
function capture(f: Film, name: string) {
  if (saved.has(name)) return
  saved.add(name)
  void screenshot(f.canvas, 'V02-' + name)
}
export function afterFrame(
  g: Run,
  ui: Interface,
  f: Film,
  raw: number,
  _frames: number,
) {
  if (done) return
  clock += Math.max(0, raw)
  frames++
  if (mode === 'motion') {
    if (g.mode === 'title' && clock > 0.8 && !motionMovie) g.start(77331)
    if (g.mode === 'pause' && motionMovie && recorded) {
      void report('V021-motion-' + motionMark, {
        frames: motionFrames,
        inputs: motionInput,
        captures: [...saved],
      })
      done = true
      return
    }
    if (g.mode !== 'play') return
    if (motionMovie && !recorded) {
      recorded = true
      void import('./recording').then((m) =>
        m.record(g, f, 'V021-motion', 7200),
      )
    }
    const { stage, phase } = g.sword
    const prefix = 'motion-' + motionMark + '-'
    if (g.elapsed > 0.28 && g.elapsed < 0.7) capture(f, prefix + 'sheathed')
    if (stage >= 0 && phase >= 0.46 && phase < 0.74)
      capture(f, prefix + 'cut' + (stage + 1))
    if (stage === 2 && phase >= 0.86) capture(f, prefix + 'follow')
    if (g.elapsed > 0.7 && g.elapsed < 2.55)
      motionFrames.push({
        time: g.elapsed,
        stage,
        phase,
        wrist: g.hero.base.toArray(),
        tip: g.hero.tip.toArray(),
        hip: g.hero.nodes.Pelvis.rotation.y,
        cape: g.hero.nodes.Cape.rotation.y,
      })
    if (
      g.elapsed >= 7.06 ||
      (g.flow.state.mode === 'pause' && !motionMovie && g.elapsed >= 6.95)
    ) {
      void report('V021-motion-' + motionMark, {
        frames: motionFrames,
        inputs: motionInput,
        captures: [...saved],
      })
      done = true
    }
    return
  }
  if (mode === 'light') {
    if (frames % 20 === 0) {
      const prefix =
        new URLSearchParams(location.search).get('mark') === 'before'
          ? 'before'
          : 'after'
      const saving = screenshot(
        f.canvas,
        'light-' + prefix + '-' + shots[shot].name,
      )
      if (++shot >= shots.length) {
        done = true
        void saving.finally(() => location.replace(location.pathname))
      }
    }
    return
  }
  if (mode === 'techniques' || mode === 'wind-arts') {
    if (clock > 1) {
      done = true
      const verify = mode === 'techniques'
        ? import('./technique-fixtures').then(m => m.techniqueChecks(g, f))
        : import('./wind-art-fixtures').then(m => m.windArtChecks(g, f))
      void verify.catch((error) => report('V03-' + mode, {
          passed: 0, total: 1, cases: [{ pass: false, error: String(error) }],
      }))
    }
    return
  }
  if (mode === 'mechanics' || mode === 'systems') {
    if (!began && clock > 1) {
      began = true
      done = true
      if (mode === 'mechanics')
        void import('./fixtures').then((m) => m.mechanics(g))
      else
        void import('./field-fixtures')
          .then((m) => m.fieldChecks(g))
          .catch((err) =>
            report('V02-system-error', {
              error: String(err),
              stack: err?.stack,
            }),
          )
    }
    return
  }
  if (mode === 'film' && g.mode === 'play' && !recorded) {
    recorded = true
    began = true
    void import('./recording').then((m) => m.record(g, f))
  }
  if (mode !== 'film' && g.mode === 'title' && clock > 1.3 && !began) {
    began = true
    if (mode === 'acceptance') capture(f, 'title')
    g.start(77331)
    return
  }
  if (g.mode === 'insight') {
    release()
    insights.push({ time: g.elapsed, level: g.growth.level, cards: g.insightChoices.length })
    press('Digit3')
    return
  }
  if (g.mode === 'play') {
    if (raw > 0 && g.elapsed > 1) {
      timings.push(raw * 1000)
      frameSum += raw
      maxCalls = Math.max(maxCalls, f.lastDraws)
      maxTris = Math.max(maxTris, f.lastTriangles)
    }
    if (mode === 'acceptance' && g.film > 0.88) capture(f, 'parry')
    if (mode === 'acceptance' && nextShot && g.elapsed - lastSever > 0.67) {
      capture(f, 'cut')
      nextShot = false
    }
    if (
      mode === 'acceptance' &&
      g.enemies.some((e) => e.kind === 'duelist' && e.alert)
    )
      capture(f, 'tower')
    if (mode === 'acceptance' && clock - lastReport > 4) {
      lastReport = clock
      void report('V02-live', {
        t: g.elapsed,
        mode: g.mode,
        kills: g.kills,
        hp: g.hp,
        parries: g.parries,
        cuts: cuts.length,
        level: g.growth.level,
        area: g.area,
        position: g.physics.pos.toArray(),
        enemies: g.enemies
          .filter((e) => e.state !== 'dead')
          .map((e) => [e.kind, e.state, e.hp, e.pos.toArray()]),
      })
    }
  }
  if (mode === 'film') {
    if (recorded && g.mode === 'pause') done = true
    if (firstContact >= 0 && filmCamera) {
      const age = g.elapsed - firstContact,
        index = filmSamples.length
      if (index < 3 && age > [0.16, 0.63, 1.58][index]) {
        capture(f, ['detail-early', 'detail-flight', 'detail-ground'][index])
        filmSamples.push({
          age,
          focus: filmFocus.toArray(),
          pieces: g.fragments.pieces.map((p) => ({
            center: p.mesh.position.toArray(),
            rotation: p.mesh.quaternion.toArray(),
            velocity: p.body.linvel(),
            angular: p.body.angvel(),
            ndc: p.mesh.position.clone().project(filmCamera!).toArray(),
            tris: p.mesh.geometry.attributes.position.count / 3,
            groups: p.mesh.geometry.groups.length,
            materials: (Array.isArray(p.mesh.material)
              ? p.mesh.material
              : [p.mesh.material]
            ).map((m) => m.name),
          })),
        })
        if (index === 2)
          void report('V02-physical-view', { samples: filmSamples })
      }
    }
    return
  }
  if (
    mode === 'benchmark' &&
    (g.mode === 'won' || g.mode === 'lost') &&
    frameSum < 60
  ) {
    release()
    g.start(g.seed + 1)
    routeId = -1
    lastMove = nextCut = sideUntil = 0
    guardAt = evadeAt = strikeAt = -1
    return
  }
  if (
    g.mode === 'won' ||
    g.mode === 'lost' ||
    clock > 200 ||
    (mode === 'benchmark' && frameSum >= 60)
  ) {
    const sorted = timings.slice().sort((a, b) => a - b),
      pct = (q: number) =>
        sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]
    const ext = f.renderer
      .getContext()
      .getExtension('WEBGL_debug_renderer_info')
    void report(mode === 'benchmark' ? 'V03-performance' : 'V03-journey', {
      result: g.mode,
      time: g.elapsed,
      seed: g.seed,
      spawned: g.fieldCount,
      uniqueKills: [...g.defeated],
      kills,
      cuts,
      insights,
      visited: [...visited],
      level: g.growth.level,
      xp: g.growth.earned,
      parries: g.parries,
      counters: g.counters,
      hp: g.hp,
      performance: {
        seconds: frameSum,
        frames: timings.length,
        fps: timings.length / frameSum,
        p50: pct(0.5),
        p95: pct(0.95),
        p99: pct(0.99),
        worst: pct(1),
        over33ms: timings.filter((v) => v > 33.34).length,
        maxCalls,
        maxTris,
        resolution: [f.canvas.width, f.canvas.height],
        renderer: ext
          ? f.renderer.getContext().getParameter(ext.UNMASKED_RENDERER_WEBGL)
          : '',
        userAgent: navigator.userAgent,
      },
    })
    release()
    done = true
  }
}
export const complete = () => done
