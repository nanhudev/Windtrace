import { loadSettings, normalizeSettings, saveSettings, type BrowserStorage, type Settings } from './persistence'

export class SettingsManager {
  private saved: Settings
  private draft?: Settings
  available: boolean

  constructor(private storage: BrowserStorage | undefined) {
    this.saved = loadSettings(storage)
    this.available = !!storage
  }

  get value() {
    return this.draft ?? this.saved
  }

  begin() {
    this.draft ??= { ...this.saved }
  }

  update(change: Partial<Settings>) {
    const next = normalizeSettings({ ...this.value, ...change })
    if (this.draft) this.draft = next
    else this.persist(next)
  }

  restore(keys: readonly (keyof Settings)[]) {
    const defaults = normalizeSettings(null)
    const selected = Object.fromEntries(keys.map(key => [key, defaults[key]]))
    this.update(selected)
  }

  save() {
    if (!this.draft) return
    this.persist(this.draft)
    this.draft = undefined
  }

  cancel() {
    this.draft = undefined
  }

  private persist(value: Settings) {
    this.saved = value
    this.available = saveSettings(this.storage, value)
  }
}
