import assert from 'node:assert/strict'
import test from 'node:test'
import { CutsceneDirector, type Timeline } from '../src/cinematic/director'
import { GameFlow } from '../src/flow/flow'
import { decodeJourney, introKey, JourneyStore, saveKey, type JourneySave } from '../src/flow/persistence'
import { normalizeSettings, preferencesKey, SettingsManager } from '../src/flow/settings'
import { bossId, fixedPosts, totalFoes } from '../src/game/field'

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
  assert.equal(flow.panel('settings'), false)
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
  const shippedUi = normalizeSettings({
    pointerMode: 'drag', menuVolume: 0.4, cameraShake: 1.5, autoSheath: 10, enemyHealth: 'off',
  })
  assert.equal(shippedUi.lookMode, 'drag')
  assert.equal(shippedUi.uiVolume, .4)
  assert.equal(shippedUi.shake, 1)
  assert.equal(shippedUi.sheathSeconds, 10)
  assert.equal(shippedUi.enemyBars, 'hidden')
  assert.equal(normalizeSettings({ autoSheath: 0 }).autoSheath, false)
})

const checkpoint: JourneySave = {
  seed: 15, position: [2.4, -16], yaw: 0.75, facing: 1.5, pitch: 0.29, firstPerson: false,
  hp: 82, elapsed: 37,
  parries: 1, counters: 1, tutorialReleased: true, defeated: [1],
  foes: Array.from({ length: totalFoes }, (_, i) => i === 0 ? 0 : 12), completed: false,
}

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
    removeItem: (key: string) => { values.delete(key) },
  }
}

test('settings preview and defaults roll back unless saved', () => {
  const storage = memoryStorage()
  const manager = new SettingsManager(storage)
  const original = manager.snapshot()
  const live: number[] = []
  manager.subscribe((value) => live.push(value.resolutionScale))
  assert.ok(Object.isFrozen(original))
  manager.begin()
  manager.preview({ quality: 3, lookMode: 'drag', uiVolume: 0, enemyBars: 'hidden' })
  assert.equal(manager.value.resolutionScale, 1.35)
  assert.equal(manager.value.shadowQuality, 2)
  assert.equal(manager.value.lookMode, 'drag')
  assert.equal(storage.getItem(preferencesKey), null)
  manager.cancel()
  assert.strictEqual(manager.snapshot(), original)

  manager.begin()
  manager.preview({ quality: 0, resolutionScale: 0.2, guardBinding: 'keyboard' })
  assert.equal(manager.value.resolutionScale, 0.65)
  assert.equal(manager.value.contactAO, false)
  assert.ok(manager.save())
  const restored = new SettingsManager(storage)
  assert.equal(restored.value.guardBinding, 'keyboard')
  assert.equal(restored.value.resolutionScale, 0.65)
  restored.begin()
  restored.restoreDefaults(['quality', 'resolutionScale', 'shadowQuality', 'contactAO'])
  assert.equal(restored.value.quality, 1)
  assert.equal(restored.value.guardBinding, 'keyboard')
  restored.restoreDefaults()
  assert.equal(restored.value.quality, 1)
  assert.equal(restored.value.guardBinding, 'both')
  assert.equal(restored.value.lookMode, 'pointerLock')
  restored.cancel()
  assert.equal(restored.value.quality, 0)
  assert.deepEqual(live, [1.35, 1, 0.65, 0.65])
})

test('journey, results and seen marker survive reloads without overwriting a newer tab', () => {
  const storage = memoryStorage()
  const first = new JourneyStore(storage)
  const other = new JourneyStore(storage)
  assert.ok(first.save(checkpoint))
  const stale = new JourneyStore(storage)
  first.rememberOpening()
  assert.equal(storage.getItem(introKey), '1')
  assert.equal(other.save({ ...checkpoint, elapsed: 1 }), false)
  assert.equal(other.status, 'conflict')
  assert.deepEqual(other.checkpoint, checkpoint)
  const next = new JourneyStore(storage)
  assert.ok(next.seenOpening)
  assert.deepEqual(next.checkpoint, checkpoint)
  assert.ok(next.settle({ outcome: 'lost', elapsed: 38, kills: 2, parries: 1 }))
  const settled = new JourneyStore(storage)
  assert.deepEqual(settled.checkpoint, checkpoint)
  assert.equal(settled.result?.outcome, 'lost')
  assert.equal(decodeJourney({ ...checkpoint, hp: NaN }), null)
  assert.equal(decodeJourney({ ...checkpoint, foes: [] }), null)
  assert.equal(decodeJourney({ ...checkpoint, defeated: [13] }), null)
  const foes = [...checkpoint.foes]
  foes[bossId - 1] = 0
  const victory = { ...checkpoint, foes, defeated: [1, bossId], completed: true }
  assert.ok(settled.settle({ outcome: 'won', elapsed: 40, kills: 2, parries: 1 }, victory))
  assert.deepEqual(new JourneyStore(storage).checkpoint, victory)
  assert.equal(stale.clear(), false)
  assert.equal(stale.status, 'conflict')
  assert.ok(settled.clear())
  assert.equal(storage.getItem(saveKey), null)
  assert.equal(new JourneyStore(storage).checkpoint, null)
  assert.equal(new JourneyStore(storage).seenOpening, true)
})

test('the old storage key migrates while ignoring removed combat progression', () => {
  const storage = memoryStorage()
  const legacy = { ...checkpoint, facing: undefined, defeated: undefined,
    xp: 'obsolete', earned: 55, level: 2, wind: { energy: 61 }, techniques: ['stride'] }
  storage.setItem('windtrace.journey.v1', JSON.stringify({ version: 1, checkpoint: legacy }))
  storage.setItem('windtrace.opening.seen.v1', '1')
  const store = new JourneyStore(storage)
  assert.deepEqual(store.checkpoint?.defeated, [1])
  assert.equal(store.seenOpening, true)
  assert.ok(store.save(store.checkpoint!))
  const written = JSON.parse(storage.getItem(saveKey)!)
  assert.equal(written.version, 3)
  assert.equal(written.layout, 'four-act-prairie')
  assert.deepEqual(Object.keys(written.checkpoint).sort(), Object.keys(checkpoint).sort())
  storage.setItem(saveKey, '{"version":99}')
  assert.equal(new JourneyStore(storage).checkpoint, null)
  storage.setItem(saveKey, '{invalid')
  assert.equal(new JourneyStore(storage).checkpoint, null)
})

test('the 15-enemy format keeps its scout defeats and victory when reopening the 13-enemy field', () => {
  const scoutIds = fixedPosts.flatMap(({ post }, index) => post[0] === 'wisp' ? [index + 1] : [])
  assert.equal(scoutIds.length, 2)
  const storage = memoryStorage()
  const oldFoes = [...checkpoint.foes, 0, 12]
  oldFoes[bossId - 1] = 0
  storage.setItem(saveKey, JSON.stringify({
    version: 1,
    checkpoint: { ...checkpoint, foes: oldFoes, completed: true, defeated: [1, bossId, totalFoes + 1] },
    result: { outcome: 'won', elapsed: 85, kills: totalFoes + 2, parries: 9 },
  }))
  const store = new JourneyStore(storage)
  assert.equal(store.checkpoint?.completed, true)
  assert.deepEqual(store.checkpoint?.defeated, [1, scoutIds[0], bossId])
  assert.equal(store.checkpoint?.foes.length, totalFoes)
  assert.deepEqual(store.result, { outcome: 'won', elapsed: 85, kills: totalFoes, parries: 9 })
})

test('current saves ignore obsolete progression while keeping health and trial records', () => {
  const values = new Map<string, string>()
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
  }
  const retained = { ...checkpoint }
  storage.setItem(saveKey, JSON.stringify({ version: 1, checkpoint: {
    ...retained, level: -2, xp: null, pendingUpgrades: 10, owned: ['obsolete'],
    techniques: { stale: true }, wind: { energy: 95 }, breath: { charges: 2 },
  } }))
  const saved = decodeJourney(JSON.parse(storage.getItem(saveKey)!).checkpoint)!
  assert.deepEqual(saved, retained)
  const store = new JourneyStore(storage)
  assert.ok(store.save(saved))
  store.rememberTrialBest(5)
  store.rememberTrialBest(3)
  const resumed = new JourneyStore(storage)
  assert.equal(resumed.trialBest, 5)
  assert.deepEqual(resumed.checkpoint, saved)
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

test('old compact-map checkpoints resume beside the corresponding enlarged-map landmark only once', () => {
  const storage = memoryStorage()
  storage.setItem(saveKey, JSON.stringify({ version: 1, checkpoint: { ...checkpoint, position: [26, -42] } }))
  const store = new JourneyStore(storage)
  assert.deepEqual(store.checkpoint?.position, [12, -100])
  assert.deepEqual(store.checkpoint?.foes, checkpoint.foes)
  assert.ok(store.save({ ...store.checkpoint!, position: [12, -130], inscriptions: ['grove', 'bearings'] }))
  const after = new JourneyStore(storage).checkpoint!
  assert.deepEqual(after.position, [12, -130])
  assert.deepEqual(after.inscriptions, ['grove', 'bearings'])
})

test('the published four-act checkpoints preserve local camp offsets, wounded slots, victory and result', () => {
  const storage = memoryStorage()
  const foes = [...checkpoint.foes]
  foes[8] = 11
  foes[11] = 3
  foes[bossId - 1] = 0
  const won = { ...checkpoint, foes, defeated: [1, bossId], completed: true }
  const result = { outcome: 'won', elapsed: 340, kills: 2, parries: 6 }
  const camps = [
    [[-6, 18], [2, 20]], [[-53, -31], [-40, -29]], [[51, -43], [43, -32]],
    [[3, -51], [4, -55]], [[-64, -67], [-62, -64]], [[12, -114], [12, -108]],
    [[12, -129], [12, -130]], [[0, 72], [0, 72]], [[122, 100], [122, 100]],
  ]
  for (const [[x,z],[newX,newZ]] of camps) {
    storage.setItem(saveKey, JSON.stringify({ version: 2, checkpoint: { ...won, position: [x + 1, z + 2] }, result }))
    const store = new JourneyStore(storage)
    const expected = { ...won, position: [newX + 1, newZ + 2] }
    assert.deepEqual(store.checkpoint, expected)
    assert.deepEqual(store.result, result)
    assert.ok(store.save(store.checkpoint!))
    assert.deepEqual(new JourneyStore(storage).checkpoint, expected)
  }
})

test('echoes of the reviewed version-two prairie identify its coordinates even before the first inscription', () => {
  const storage = memoryStorage()
  for (const marks of [[], ['pass', 'grove']]) {
    const raw = { ...checkpoint, position: [-53, -31], inscriptions: marks }
    storage.setItem(saveKey, JSON.stringify({ version: 2, checkpoint: raw }))
    assert.deepEqual(new JourneyStore(storage).checkpoint, raw)
  }
})
