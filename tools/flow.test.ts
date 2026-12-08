import assert from 'node:assert/strict'
import test from 'node:test'
import { CutsceneDirector, type Timeline } from '../src/cinematic/director'
import { GameFlow } from '../src/flow/flow'
import { SettingsManager } from '../src/flow/settings'
import { decodeJourney, JourneyStore, normalizeSettings, type JourneySave } from '../src/flow/persistence'
import { totalFoes } from '../src/game/field'

const timeline: Timeline<string> = {
  duration: 2,
  camera: [{
    at: 0,
    position: [[0, [0, 1, 5]], [1, [1, 1, 4]], [2, [3, 2, 3]]],
    lookAt: [[0, [0, 1, 0]], [2, [3, 2, 0]]],
    fov: [[0, 60], [2, 50]],
  }],
  letterbox: [[0, 0], [0.25, 1], [2, 0]],
  ink: [[0, 0], [2, 0]],
  captions: [{ from: 0.2, to: 1.8, text: 'Windtrace', fade: 0.2 }],
  events: [[0, 'wind'], [0.5, 'bell'], [1.5, 'sheath']],
}

test('story, opening, paused settings, replay and results have legal return routes', () => {
  const flow = new GameFlow()
  assert.equal(flow.go('won'), false)
  assert.ok(flow.opening('play'))
  assert.equal(flow.go('play'), false)
  assert.equal(flow.panel('settings'), false)
  assert.ok(flow.finishOpening())
  assert.equal(flow.finishOpening(), false)
  assert.ok(flow.go('pause'))
  assert.ok(flow.panel('settings'))
  assert.ok(flow.opening('pause'))
  assert.ok(flow.finishOpening())
  assert.deepEqual(flow.state, { mode: 'pause', panel: 'settings' })
  assert.ok(flow.panel('home'))
  assert.ok(flow.go('play'))
  assert.ok(flow.go('lost'))
  assert.ok(flow.go('title'))
  assert.ok(flow.panel('replace'))
  assert.ok(flow.panel('home'))
})

test('camera, caption and event tracks advance at the same timeline time', () => {
  const fired: [string, number][] = []
  const director = new CutsceneDirector(timeline, (cue, at) => fired.push([cue, at]))
  const mid = director.advance(1, false)
  assert.equal(mid.caption?.opacity, 1)
  assert.deepEqual(director.camera.position.toArray(), [1, 1, 4])
  assert.equal(director.camera.fov, 55)
  assert.deepEqual(fired, [['wind', 0], ['bell', 0.5]])
  assert.ok(director.advance(1.7, false).done)
  assert.deepEqual(director.camera.position.toArray(), [3, 2, 3])
  assert.equal(director.camera.fov, 50)
  director.advance(0.1, false)
  assert.deepEqual(fired, [['wind', 0], ['bell', 0.5], ['sheath', 1.5]])
})

test('short presses reset and a held skip fades through a camera handoff', () => {
  const fired: string[] = []
  const director = new CutsceneDirector(timeline, (cue) => fired.push(cue))
  assert.ok(director.advance(0.28, true).hold > 0)
  assert.equal(director.advance(0.08, false).hold, 0)
  assert.equal(director.advance(0.59, true).handoff, false)
  assert.equal(director.advance(0.011, true).hold, 1)
  assert.ok(director.advance(0.24, false).handoff)
  const done = director.advance(0.27, false)
  assert.ok(done.done)
  assert.equal(done.letterbox, 0)
  assert.deepEqual(fired, ['wind', 'bell'])
})

test('legacy settings keep their values and malformed preferences use sane defaults', () => {
  const o = normalizeSettings({ sensitivity: 8, quality: 1.62, volume: 0, autoOpening: 'false' })
  assert.equal(o.sensitivity, 2.2)
  assert.equal(o.quality, 2)
  assert.equal(o.volume, 0)
  assert.equal(o.autoOpening, true)
  assert.equal(o.effectsVolume, 1)
  assert.equal(o.pointerMode, 'lock')
  assert.equal(o.enemyHealth, 'auto')
})

test('settings preview, page defaults and cancel leave the stored snapshot intact', () => {
  const values = new Map<string, string>()
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
  }
  const preferences = new SettingsManager(storage)
  preferences.begin()
  preferences.update({ pointerMode: 'drag', quality: 2, cameraShake: 0.4 })
  preferences.restore(['quality'])
  assert.equal(preferences.value.quality, 1)
  assert.equal(preferences.value.cameraShake, 0.4)
  assert.equal(values.size, 0)
  preferences.cancel()
  assert.equal(preferences.value.pointerMode, 'lock')
  assert.equal(preferences.value.cameraShake, 1)
  preferences.begin()
  preferences.update({ pointerMode: 'drag', enemyHealth: 'off' })
  preferences.begin()
  preferences.save()
  const restored = new SettingsManager(storage)
  assert.equal(restored.value.pointerMode, 'drag')
  assert.equal(restored.value.enemyHealth, 'off')
})

const checkpoint: JourneySave = {
  seed: 15, position: [2.4, -16], yaw: 0.75, facing: 1.5, pitch: 0.29, firstPerson: false,
  hp: 82, elapsed: 37, level: 2, xp: 5, earned: 55, parries: 1, counters: 1,
  tutorialReleased: true, foes: Array(totalFoes).fill(12),
}

test('journey, results and seen marker survive reloads without overwriting a newer tab', () => {
  const values = new Map<string, string>()
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
  }
  const first = new JourneyStore(storage)
  const other = new JourneyStore(storage)
  assert.ok(first.save(checkpoint))
  first.rememberOpening()
  assert.equal(other.save({ ...checkpoint, elapsed: 1 }), false)
  assert.equal(other.status, 'conflict')
  assert.deepEqual(other.checkpoint, checkpoint)
  const next = new JourneyStore(storage)
  assert.ok(next.seenOpening)
  assert.deepEqual(next.checkpoint, checkpoint)
  assert.ok(next.settle({ outcome: 'lost', elapsed: 38, kills: 2, parries: 1 }))
  const settled = new JourneyStore(storage)
  assert.equal(settled.checkpoint, null)
  assert.equal(settled.result?.outcome, 'lost')
  assert.ok(settled.clear())
  assert.equal(new JourneyStore(storage).result, null)
  assert.equal(new JourneyStore(storage).seenOpening, true)
  assert.equal(decodeJourney({ ...checkpoint, hp: NaN }), null)
  assert.equal(decodeJourney({ ...checkpoint, foes: [] }), null)
})

test('blocked browser storage leaves a usable in-memory checkpoint', () => {
  const store = new JourneyStore({
    getItem: () => { throw Error('blocked') },
    setItem: () => { throw Error('blocked') },
  })
  assert.ok(store.save(checkpoint))
  assert.equal(store.status, 'memory')
  store.refresh()
  assert.deepEqual(store.checkpoint, checkpoint)
})
