import { TUNE, clamp } from '../core/config'
import { thresholds, totalFoes } from '../game/field'

export type BrowserStorage = Pick<Storage, 'getItem' | 'setItem'>
export function availableStorage(): BrowserStorage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

function read(storage: BrowserStorage | undefined, key: string) {
  try {
    return storage?.getItem(key) ?? null
  } catch {
    return null
  }
}

function write(storage: BrowserStorage | undefined, key: string, value: string) {
  if (!storage) return false
  try {
    storage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function parse(raw: string | null) {
  try {
    return record(JSON.parse(raw ?? 'null'))
  } catch {
    return {}
  }
}

export const settingRanges = {
  sensitivity: { min: 0.35, max: 2.2, step: 0.05, default: 1 },
  distance: { min: 3.4, max: 8, step: 0.1, default: TUNE.camera.distance },
  fov: { min: 70, max: 90, step: 1, default: TUNE.camera.fov },
  vignette: { min: 0, max: 0.5, step: 0.01, default: 0.23 },
  volume: { min: 0, max: 1, step: 0.01, default: 0.72 },
  effectsVolume: { min: 0, max: 1, step: 0.01, default: 1 },
  ambienceVolume: { min: 0, max: 1, step: 0.01, default: 1 },
  menuVolume: { min: 0, max: 1, step: 0.01, default: 0.8 },
  quality: { min: 0, max: 2, step: 1, default: 1 },
  cameraShake: { min: 0, max: 1.5, step: 0.05, default: 1 },
  autoSheath: { min: 0, max: 20, step: 1, default: TUNE.carry.idle },
}
export type RangeSetting = keyof typeof settingRanges
const switchDefaults = { invertY: false, reducedFlash: false, autoOpening: true }
export type SwitchSetting = keyof typeof switchDefaults
export const settingChoices = {
  pointerMode: ['lock', 'drag'],
  enemyHealth: ['auto', 'always', 'off'],
} as const
export type ChoiceSetting = keyof typeof settingChoices
export type Settings = Record<RangeSetting, number> & Record<SwitchSetting, boolean> & {
  [K in ChoiceSetting]: typeof settingChoices[K][number]
}
const preferencesKey = 'windtrace.preferences.v1'

export function normalizeSettings(value: unknown): Settings {
  const source = record(value)
  const ranges = {} as Record<RangeSetting, number>
  for (const [key, range] of Object.entries(settingRanges)) {
    const n = source[key]
    const v = typeof n === 'number' && Number.isFinite(n)
      ? clamp(n, range.min, range.max)
      : range.default
    ranges[key as RangeSetting] = key === 'quality' || key === 'autoSheath' ? Math.round(v) : v
  }
  const switches = { ...switchDefaults }
  for (const key of Object.keys(switchDefaults) as SwitchSetting[]) {
    const v = source[key]
    if (typeof v === 'boolean') switches[key] = v
  }
  const pointerMode = source.pointerMode === 'drag' ? 'drag' : 'lock'
  const enemyHealth = source.enemyHealth === 'off' || source.enemyHealth === 'always'
    ? source.enemyHealth : 'auto'
  return { ...ranges, ...switches, pointerMode, enemyHealth }
}

export function loadSettings(storage: BrowserStorage | undefined) {
  return normalizeSettings(parse(read(storage, preferencesKey)))
}

export function saveSettings(storage: BrowserStorage | undefined, value: Settings) {
  return write(storage, preferencesKey, JSON.stringify(normalizeSettings(value)))
}

export type JourneySave = {
  seed: number
  position: [number, number]
  yaw: number
  facing: number
  pitch: number
  firstPerson: boolean
  hp: number
  elapsed: number
  level: number
  xp: number
  earned: number
  parries: number
  counters: number
  tutorialReleased: boolean
  foes: number[]
}

export type JourneyResult = {
  outcome: 'won' | 'lost'
  elapsed: number
  kills: number
  parries: number
}

const slotKey = 'windtrace.journey.v1',
  openingKey = 'windtrace.opening.seen.v1'
function numberIn(value: unknown, low: number, high: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high
}
function whole(value: unknown, high = Number.MAX_SAFE_INTEGER): value is number {
  return numberIn(value, 0, high) && Number.isInteger(value)
}
export function decodeJourney(value: unknown): JourneySave | null {
  const s = record(value)
  const { seed, position, yaw, facing, pitch, firstPerson, hp, elapsed, level, xp, earned, parries, counters, tutorialReleased, foes } = s
  if (
    !whole(seed, 0xffffffff) ||
    !Array.isArray(position) || position.length !== 2 ||
    !numberIn(position[0], -89, 89) || !numberIn(position[1], -89, 89) ||
    !numberIn(yaw, -Math.PI, Math.PI) || !numberIn(pitch, -1.22, 1.22) ||
    typeof firstPerson !== 'boolean' || !whole(hp, TUNE.health) || hp === 0 ||
    !numberIn(elapsed, 0, Number.MAX_SAFE_INTEGER) ||
    !whole(level, thresholds.length + 1) || level < 1 ||
    !whole(xp) || !whole(earned) || xp > earned || !whole(parries) || !whole(counters) ||
    !Array.isArray(foes) || foes.length !== totalFoes ||
    !foes.every((n: unknown) => whole(n, 10000)) || !foes.some((n) => n > 0)
  ) return null
  return {
    seed, position: [position[0], position[1]], yaw, pitch, firstPerson, hp, elapsed,
    facing: numberIn(facing, -Math.PI, Math.PI) ? facing : yaw + Math.PI,
    level, xp, earned, parries, counters, tutorialReleased: tutorialReleased === true,
    foes: [...foes],
  }
}

function decodeResult(value: unknown): JourneyResult | null {
  const { outcome, elapsed, kills, parries } = record(value)
  if ((outcome !== 'won' && outcome !== 'lost') ||
      !numberIn(elapsed, 0, Number.MAX_SAFE_INTEGER) ||
      !whole(kills, totalFoes) || !whole(parries)) return null
  return { outcome, elapsed, kills, parries }
}

export class JourneyStore {
  checkpoint: JourneySave | null = null
  result: JourneyResult | null = null
  seenOpening = false
  status: 'saved' | 'memory' | 'conflict' = 'saved'
  private raw: string | null = null

  constructor(private storage = availableStorage()) {
    this.refresh()
    this.seenOpening = read(storage, openingKey) === '1'
    if (!storage) this.status = 'memory'
  }

  refresh() {
    const current = read(this.storage, slotKey)
    if (this.status === 'memory' && current === this.raw) return
    this.raw = current
    const data = parse(current)
    this.checkpoint = data.version === 1 ? decodeJourney(data.checkpoint) : null
    this.result = data.version === 1 ? decodeResult(data.result) : null
    if (this.storage) this.status = 'saved'
  }

  rememberOpening() {
    this.seenOpening = true
    write(this.storage, openingKey, '1')
  }

  save(checkpoint: JourneySave, replace = false) {
    return this.commit(checkpoint, this.result, replace)
  }

  settle(result: JourneyResult) {
    return this.commit(null, result, false)
  }

  clear() {
    return this.commit(null, null, false)
  }

  private commit(checkpoint: JourneySave | null, result: JourneyResult | null, replace: boolean) {
    if (read(this.storage, slotKey) !== this.raw) {
      this.refresh()
      if (!replace) {
        this.status = 'conflict'
        return false
      }
      result = this.result
    }
    const encoded = JSON.stringify({ version: 1, checkpoint, result })
    const written = write(this.storage, slotKey, encoded)
    this.checkpoint = checkpoint
    this.result = result
    this.status = written ? 'saved' : 'memory'
    if (written) this.raw = encoded
    return true
  }
}
