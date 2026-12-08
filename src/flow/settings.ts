import { TUNE, clamp } from '../core/config'
import type { GuardBinding, LookMode } from '../core/input'
import { availableStorage, parse, read, record, write, type BrowserStorage } from './storage'

export const preferencesKey = 'windtrace.preferences.v1'
export const settingRanges = {
  sensitivity: { min: 0.35, max: 2.2, step: 0.05, default: 1 },
  distance: { min: 3.4, max: 8, step: 0.1, default: TUNE.camera.distance },
  fov: { min: 70, max: 90, step: 1, default: TUNE.camera.fov },
  vignette: { min: 0, max: 0.5, step: 0.01, default: 0.23 },
  volume: { min: 0, max: 1, step: 0.01, default: 0.72 },
  effectsVolume: { min: 0, max: 1, step: 0.01, default: 1 },
  ambienceVolume: { min: 0, max: 1, step: 0.01, default: 1 },
  uiVolume: { min: 0, max: 1, step: 0.01, default: 0.8 },
  quality: { min: 0, max: 3, step: 1, default: 1 },
  resolutionScale: { min: 0.65, max: 1.5, step: 0.01, default: 1 },
  shadowQuality: { min: 0, max: 2, step: 1, default: 1 },
  shake: { min: 0, max: 1, step: 0.01, default: 1 },
}
export type RangeSetting = keyof typeof settingRanges
const switchDefaults = {
  invertY: false, reducedFlash: false, autoOpening: true, autoSheath: true,
  cloudShadows: true, contactAO: true, autoResolution: true, showFps: false, muted: false,
}
export type SwitchSetting = keyof typeof switchDefaults
export const settingChoices = {
  lookMode: ['pointerLock', 'drag'],
  guardBinding: ['both', 'mouse', 'keyboard'],
  enemyBars: ['combat', 'always', 'hidden'],
  sheathSeconds: [4, 7, 10],
} as const
export type ChoiceSetting = keyof typeof settingChoices
export type EnemyBars = 'combat' | 'always' | 'hidden'
export type Settings = Record<RangeSetting, number> & Record<SwitchSetting, boolean> & {
  lookMode: LookMode
  guardBinding: GuardBinding
  enemyBars: EnemyBars
  sheathSeconds: 4 | 7 | 10
}

const presets = [
  { resolutionScale: 0.76, shadowQuality: 0, contactAO: false },
  { resolutionScale: 1, shadowQuality: 1, contactAO: true },
  { resolutionScale: 1.12, shadowQuality: 2, contactAO: true },
  { resolutionScale: 1.35, shadowQuality: 2, contactAO: true },
] as const

function number(value: unknown, key: RangeSetting, fallback = settingRanges[key].default) {
  const { min, max, step } = settingRanges[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  const result = clamp(value, min, max)
  return step === 1 ? Math.round(result) : result
}

export function normalizeSettings(value: unknown): Settings {
  const from = record(value), quality = number(from.quality, 'quality')
  const preset = presets[quality]
  const ranges = {} as Record<RangeSetting, number>
  for (const key of Object.keys(settingRanges) as RangeSetting[]) {
    const fallback = key === 'resolutionScale' || key === 'shadowQuality' ? preset[key] : undefined
    const legacy = key === 'uiVolume' ? from.menuVolume : key === 'shake' ? from.cameraShake : undefined
    ranges[key] = number(from[key] ?? legacy, key, fallback)
  }
  const switches = { ...switchDefaults, contactAO: preset.contactAO }
  for (const key of Object.keys(switchDefaults) as SwitchSetting[]) {
    if (typeof from[key] === 'boolean') switches[key] = from[key]
  }
  const { lookMode, guardBinding, sheathSeconds } = from
  const enemyBars = from.enemyBars ?? (from.enemyHealth === 'off' ? 'hidden' : from.enemyHealth)
  const oldSheath = from.autoSheath
  if (typeof oldSheath === 'number' && Number.isFinite(oldSheath)) switches.autoSheath = oldSheath > 0
  const legacySeconds = typeof oldSheath === 'number' && oldSheath > 0
    ? oldSheath < 5.5 ? 4 : oldSheath >= 8.5 ? 10 : 7 : 7
  return {
    ...ranges, ...switches,
    lookMode: (lookMode ?? from.pointerMode) === 'drag' ? 'drag' : 'pointerLock',
    guardBinding: guardBinding === 'mouse' || guardBinding === 'keyboard' ? guardBinding : 'both',
    enemyBars: enemyBars === 'always' || enemyBars === 'hidden' ? enemyBars : 'combat',
    sheathSeconds: sheathSeconds === 4 || sheathSeconds === 7 || sheathSeconds === 10 ? sheathSeconds : legacySeconds,
  }
}

export class SettingsManager {
  private saved: Readonly<Settings>
  private draft?: Readonly<Settings>
  private listeners = new Set<(settings: Readonly<Settings>) => void>()
  canPersist: boolean

  constructor(private storage: BrowserStorage | null | undefined = availableStorage()) {
    this.saved = Object.freeze(normalizeSettings(parse(read(storage, preferencesKey))))
    this.canPersist = !!storage
  }

  get value() { return this.draft ?? this.saved }
  get editing() { return !!this.draft }
  snapshot(): Readonly<Settings> { return this.value }

  subscribe(listener: (settings: Readonly<Settings>) => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  begin() {
    if (!this.draft) this.draft = this.saved
    return this.snapshot()
  }

  preview(change: Partial<Settings>) {
    if (!this.editing) return this.value
    const changedPreset = change.quality === undefined ? {} : presets[number(change.quality, 'quality')]
    this.draft = Object.freeze(normalizeSettings({ ...this.value, ...changedPreset, ...change }))
    this.notify()
    return this.value
  }

  restoreDefaults(keys?: readonly (keyof Settings)[]) {
    if (!this.editing) return
    const defaults = normalizeSettings(null)
    this.draft = Object.freeze(keys
      ? normalizeSettings({ ...this.value, ...Object.fromEntries(keys.map((key) => [key, defaults[key]])) })
      : defaults)
    this.notify()
  }

  cancel() {
    if (!this.editing) return
    this.draft = undefined
    this.notify()
  }

  save() {
    if (this.draft) {
      this.saved = this.draft
      this.draft = undefined
      this.canPersist = write(this.storage, preferencesKey, JSON.stringify(this.saved))
      this.notify()
    }
    return this.canPersist
  }

  update(change: Partial<Settings>) {
    if (this.editing) return this.preview(change)
    this.begin()
    this.preview(change)
    this.save()
    return this.value
  }

  private notify() {
    for (const listener of this.listeners) listener(this.value)
  }
}
