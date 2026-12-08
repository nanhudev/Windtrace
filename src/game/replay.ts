// Development entry only. The normal challenge replay sends keyboard/mouse/UI events;
// phase-specific fixture tests are kept separate from that play-through.
import type { Run } from './run'
import type { Interface } from '../ui/interface'
import type { Film } from '../render/film'
import type { Enemy } from '../actors/enemy'
import { report, screenshot } from '../core/capture'
import { deltaAngle } from '../core/config'
let scenario = '',
  wall = 0,
  phase = 'title',
  modeTime = 0,
  lastMode = '',
  guardAt = -1,
  tapAt = -1,
  attackAt = 0,
  stageAt = 0,
  sampleTime = 0,
  lastSnapshot = 0
let rounds = 0,
  benchMS = 0,
  maxDraws = 0,
  maxTriangles = 0
const benchRuns: unknown[] = []
let ready = false,
  finished = false,
  parryShot = false,
  eliteShot = false,
  thirdShot = false,
  earlyGuard = false,
  lastJump = 0,
  paused = false,
  unpaused = false
let checksStarted = false
let snapCount = 0,
  playingFrames: number[] = [],
  held = new Set<string>(),
  log: unknown[] = [],
  observed = new Set<string>(),
  perWave: unknown[] = [],
  runSeed = 0
const key = (code: string, value: boolean) => {
  if (value === held.has(code)) return
  if (value) held.add(code)
  else held.delete(code)
  document.dispatchEvent(
    new KeyboardEvent(value ? 'keydown' : 'keyup', {
      code,
      bubbles: true,
      cancelable: true,
    }),
  )
}
function click(op: string) {
  document.querySelector<HTMLElement>('[data-action="' + op + '"]')?.click()
}
function tap(g: Run, button: number) {
  const canvas = g.input.canvas
  canvas.dispatchEvent(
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
function aim(g: Run, e: Enemy) {
  const dx = e.pos.x - g.physics.pos.x,
    dz = e.pos.z - g.physics.pos.z,
    wanted = Math.atan2(-dx, -dz),
    d = deltaAngle(g.input.yaw, wanted)
  if (Math.abs(d) > 0.017)
    g.input.canvas.dispatchEvent(
      new MouseEvent('mousemove', {
        bubbles: true,
        movementX:
          -Math.max(-0.16, Math.min(0.16, d)) / 0.00235 / g.input.sensitivity,
      }),
    )
}
function startNormal(g: Run) {
  g.start(77331 + rounds * 341, false)
  runSeed = g.seed
  phase = 'challenge'
  attackAt = guardAt = tapAt = -1
  modeTime = 0
}
export function initReplay(g: Run, _ui: Interface, _film: Film) {
  scenario = new URLSearchParams(location.search).get('qa') || 'acceptance'
  g.input.grab = () => {}
  ready = true
  g.onEvent = (name) => {
    if (name === 'cue') {
      const e = g.enemies.find((e) => e.flash)
      guardAt =
        g.elapsed +
        (e?.kind === 'beast'
          ? 0.055
          : e?.kind === 'guardian'
            ? 0.122
            : e?.kind === 'duelist'
              ? 0.058
              : 0.086)
    }
    if (name === 'parry') tapAt = g.elapsed + 0.115
    if (
      name === 'kill' ||
      name === 'parry' ||
      name === 'hurt' ||
      name === 'riposte-hit' ||
      name === 'wave'
    )
      log.push({ phase, t: +g.elapsed.toFixed(3), name, w: g.wave, hp: g.hp })
    if (name === 'swing-2') thirdShot = true
  }
}
export function beforeTick(g: Run) {
  if (!ready || finished || g.mode !== 'play') return
  for (const e of g.enemies) observed.add(e.kind)
  if (phase === 'death') {
    if (
      !earlyGuard &&
      g.enemies.some((e) => e.state === 'windup' && e.phase < 0.25)
    ) {
      tap(g, 2)
      earlyGuard = true
    }
    return
  }
  if (phase !== 'challenge' && phase !== 'retry') return
  const e = g.enemies
    .filter((e) => e.state !== 'dead')
    .sort(
      (a, b) =>
        a.pos.distanceToSquared(g.physics.pos) -
        b.pos.distanceToSquared(g.physics.pos),
    )[0]
  if (!e) {
    release()
    return
  }
  aim(g, e)
  const dist = e.pos.distanceTo(g.physics.pos),
    busy = g.enemies.some((x) => x.state === 'windup' || x.state === 'swing')
  // Let the first opponent in each wave present its attack, then pursue wounded opponents.
  key('KeyW', dist > (g.parries >= g.wave ? 1.83 : 2.3))
  if (dist < 1.36 && !busy) key('KeyS', true)
  else key('KeyS', false)
  if (guardAt >= 0 && g.elapsed >= guardAt) {
    if (g.wave % 2 === 1) {
      key('KeyQ', true)
      key('KeyQ', false)
    } else tap(g, 2)
    guardAt = -1
  }
  if (tapAt >= 0 && g.elapsed >= tapAt) {
    tap(g, 0)
    tapAt = -1
    attackAt = g.elapsed + 0.25
  }
  if (
    g.parries >= g.wave &&
    g.elapsed >= attackAt &&
    dist < 2.65 &&
    !busy &&
    g.sword.guardCD < 0.17
  ) {
    tap(g, 0)
    attackAt = g.elapsed + 0.125
  }
  if (g.elapsed - lastJump > 11 && dist > 4.3) {
    key('Space', true)
    key('Space', false)
    lastJump = g.elapsed
  }
}
function perf(f: Film) {
  const a = [...playingFrames].sort((a, b) => a - b)
  return {
    samples: a.length,
    seconds: +(a.reduce((n, v) => n + v, 0) / 1000).toFixed(2),
    meanFPS: +((1000 * a.length) / a.reduce((n, v) => n + v, 0)).toFixed(2),
    p50ms: a[Math.floor(a.length * 0.5)],
    p95ms: a[Math.floor(a.length * 0.95)],
    p99ms: a[Math.floor(a.length * 0.99)],
    above33ms: a.filter((t) => t > 33.34).length,
    resolution: [f.canvas.width, f.canvas.height],
    pixelRatio: devicePixelRatio,
    viewport: [innerWidth, innerHeight],
    userAgent: navigator.userAgent,
    draws: f.lastDraws,
    triangles: f.lastTriangles,
  }
}
export function afterFrame(
  g: Run,
  ui: Interface,
  f: Film,
  raw: number,
  frames: number,
) {
  if (!ready || finished) return
  wall += Math.max(0, raw)
  if (g.mode !== lastMode) {
    modeTime = 0
    lastMode = g.mode
  } else modeTime += Math.min(0.1, Math.max(0, raw))
  if (scenario === 'mechanics') {
    if (!checksStarted && wall > 0.8) {
      checksStarted = true
      finished = true
      void import('./fixtures').then((m) => m.mechanics(g))
    }
    return
  }
  if (scenario === 'film') {
    if (phase === 'title' && g.mode === 'play') {
      phase = 'challenge'
      void import('./recording').then((m) => m.record(g, f))
    }
    if (g.mode === 'reward' && modeTime > 0.35)
      document.dispatchEvent(
        new KeyboardEvent('keydown', { code: 'Digit1', bubbles: true }),
      )
    return
  }
  if (scenario === 'benchmark') {
    if (g.mode === 'title' && wall > 1.1) {
      startNormal(g)
      return
    }
    if (g.mode === 'play' && raw > 0 && g.elapsed > 1.2) {
      playingFrames.push(raw * 1000)
      benchMS += raw * 1000
      maxDraws = Math.max(maxDraws, f.lastDraws)
      maxTriangles = Math.max(maxTriangles, f.lastTriangles)
    }
    if (g.mode === 'reward' && modeTime > 0.32)
      document.dispatchEvent(
        new KeyboardEvent('keydown', { code: 'Digit1', bubbles: true }),
      )
    if (g.mode === 'won' || g.mode === 'lost') {
      benchRuns.push({
        seed: g.seed,
        result: g.mode,
        wave: g.wave,
        parries: g.parries,
        seconds: g.elapsed,
      })
      release()
      rounds++
      startNormal(g)
    }
    if (benchMS >= 60000 || wall > 125) {
      const gl = f.renderer.getContext(),
        ext = gl.getExtension('WEBGL_debug_renderer_info')
      void report('P6-benchmark', {
        ...perf(f),
        maxDraws,
        maxTriangles,
        runs: benchRuns,
        currentWave: g.wave,
        renderer: ext
          ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
          : gl.getParameter(gl.RENDERER),
      })
      finished = true
      g.title()
    }
    return
  }
  if (phase === 'title' && wall > 1.4) {
    void screenshot(f.canvas, 'V01-title-world')
    startNormal(g)
    return
  }
  if (phase === 'challenge' && g.mode === 'play') {
    if (raw > 0 && g.elapsed > 1.2) playingFrames.push(raw * 1000)
    if (g.elapsed > 2.3 && !paused) {
      paused = true
      key('Escape', true)
      key('Escape', false)
    }
    if (!parryShot && g.film > 0.94) {
      parryShot = true
      void screenshot(f.canvas, 'V01-perfect-parry')
    }
    if (
      thirdShot &&
      g.sword.stage === 2 &&
      g.sword.phase > 0.34 &&
      snapCount < 1
    ) {
      snapCount++
      void screenshot(f.canvas, 'V01-spin-cut')
    }
    if (g.wave === 4 && !eliteShot && g.waveIntro < 1.15) {
      eliteShot = true
      void screenshot(f.canvas, 'V01-elite')
    }
    if (wall - lastSnapshot > 5) {
      lastSnapshot = wall
      void report('live-playtest', {
        phase,
        wall,
        g: g.elapsed,
        mode: g.mode,
        hp: g.hp,
        wave: g.wave,
        parries: g.parries,
        kills: g.kills,
        position: g.physics.pos.toArray(),
        enemies: g.enemies.map((e) => [
          e.kind,
          e.state,
          e.hp,
          e.pos.distanceTo(g.physics.pos),
        ]),
        recent: g.events.slice(-12),
      })
    }
  }
  if (g.mode === 'pause' && paused && !unpaused && modeTime > 0.3) {
    unpaused = true
    click('resume')
  }
  if (phase === 'challenge' && g.mode === 'reward' && modeTime > 0.4) {
    perWave.push({
      wave: g.wave,
      hp: g.hp,
      choices: g.choices.map((c) => c.id),
    })
    document.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Digit1', bubbles: true }),
    )
    return
  }
  if (
    phase === 'challenge' &&
    (g.mode === 'won' || g.mode === 'lost' || wall > 150)
  ) {
    release()
    void report('P4-challenge', {
      seed: runSeed,
      result: g.mode,
      wave: g.wave,
      parries: g.parries,
      counters: g.counters,
      kills: g.kills,
      hits: g.hits,
      hp: g.hp,
      seconds: g.elapsed,
      enemies: [...observed],
      rewards: perWave,
      chosen: [...g.owned],
      pauseResume: unpaused,
      events: log,
      performance: perf(f),
      frames,
    })
    if (g.mode !== 'won') {
      finished = true
      return
    }
    phase = 'death'
    modeTime = 0
    click('retry')
    return
  }
  if (phase === 'death' && g.mode === 'lost' && modeTime > 0.35) {
    const before = {
      hp: g.hp,
      parries: g.parries,
      taken: g.taken,
      wave: g.wave,
      elapsed: g.elapsed,
      earlyGuard,
    }
    click('retry')
    phase = 'retry'
    stageAt = g.elapsed
    void report('P4-death-retry', {
      before,
      after: {
        mode: g.mode,
        hp: g.hp,
        wave: g.wave,
        upgrades: [...g.owned],
        kills: g.kills,
        parries: g.parries,
      },
    })
  }
  if (phase === 'retry' && g.elapsed > stageAt + 1.1) {
    g.pause()
    release()
    finished = true
    void import('./fixtures').then((m) => m.mechanics(g))
    void report('P6-summary', {
      scenario,
      wall,
      frames,
      paused,
      unpaused,
      parryShot,
      eliteShot,
      spinShot: snapCount,
      performance: perf(f),
      phases: ['title', 'challenge', 'won', 'death', 'lost', 'retry'],
      displayFPS: ui.fps,
    })
  }
}

export function complete() {
  return finished
}
