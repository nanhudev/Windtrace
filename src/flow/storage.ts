export type BrowserStorage = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>

export function availableStorage(): BrowserStorage | undefined {
  try { return window.localStorage } catch { return undefined }
}

export function read(storage: BrowserStorage | null | undefined, key: string) {
  try { return storage?.getItem(key) ?? null } catch { return null }
}

export function write(storage: BrowserStorage | null | undefined, key: string, value: string) {
  if (!storage) return false
  try {
    storage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

export function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

export function parse(raw: string | null) {
  try { return record(JSON.parse(raw ?? 'null')) } catch { return {} }
}
