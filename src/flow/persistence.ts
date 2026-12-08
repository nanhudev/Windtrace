import { TUNE, deltaAngle } from '../core/config'
import { campSites, overlookSite, spawnSite, towerSite, type Site } from '../world/chapter'
import { roadCenter } from '../world/terrain'
import { chapterArea, inscriptions } from '../game/chapter-story'
import { bossId, fixedPosts, totalFoes } from '../game/field'
import { availableStorage, parse, read, record, write, type BrowserStorage } from './storage'


export const saveKey = 'windtrace.save.v1'
export const introKey = 'windtrace.introSeen.v1'
const previousSaveKey = 'windtrace.journey.v1'
const previousIntroKey = 'windtrace.opening.seen.v1'

export type JourneySave = {
  seed: number
  position: [number, number]
  yaw: number
  facing: number
  pitch: number
  firstPerson: boolean
  hp: number
  elapsed: number
  parries: number
  counters: number
  tutorialReleased: boolean
  defeated: number[]

  inscriptions?: string[]
  foes: number[]
  completed: boolean
}

export function summarizeJourney(save: JourneySave | null) {
  if (!save) return null
  return { kills: save.defeated.length, total: totalFoes,
    region: chapterArea(...save.position).name, completed: save.completed }
}

export type JourneyResult = {
  outcome: 'won' | 'lost'
  elapsed: number
  kills: number
  parries: number
}

const trialBestKey = 'windtrace.parry.best.v1'
const legacyAppendedScouts = 2

function numberIn(value: unknown, low: number, high: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high
}

function whole(value: unknown, high = Number.MAX_SAFE_INTEGER): value is number {
  return numberIn(value, 0, high) && Number.isInteger(value)
}

// Positions in version 1 belonged to a different landscape. Keep the player at
// the equivalent landmark, on its clear approach, with foes and stats intact.
const oldSites = [[0, 5], [0, -13], [-15, -14], [16, -12], [4.5, -27], [-27, -26], [26, -42]]
function relocate(x: number, z: number): [number, number] {
  let nearest = 0
  for (let i = 1; i < oldSites.length; i++) {
    const [cx, cz] = oldSites[i], [nx, nz] = oldSites[nearest]
    if ((x-cx)**2 + (z-cz)**2 < (x-nx)**2 + (z-nz)**2) nearest = i
  }
  if (nearest === 0) return [spawnSite.x, spawnSite.z]
  const site = campSites[nearest-1]
  return [site.x, site.z + 8]
}

// Two shipped producers used envelope version 2. Only the reviewed prairie
// writes checkpoint.inscriptions (including [] on a fresh journey). Across
// these layouts enemy slots are identical; just translate local landmarks.
const currentLayout = 'four-act-prairie'
const publishedStations = [[-6,18], [-53,-31], [51,-43], [3,-51], [-64,-67], [12,-114]]
type MigrationAnchor = readonly [x: number, z: number, target: Site]
const publishedAnchors: readonly MigrationAnchor[] = [
  ...publishedStations.map(([x,z], i): MigrationAnchor => [x, z, campSites[i]]),
  [0, 72, spawnSite], [23, -122, towerSite], [12, -129, overlookSite],
  ...[[5,38], [-15,0], [-12,-20], [16,-89]].map(([x,z]): MigrationAnchor => [x, z, { x: roadCenter(z), z }]),
]
function relocatePublished(save: JourneySave) {
  const [x,z] = save.position
  let nearest: MigrationAnchor | undefined
  let distance = 32
  for (const anchor of publishedAnchors) {
    const d = Math.hypot(x - anchor[0], z - anchor[1])
    if (d < distance) { nearest = anchor; distance = d }
  }
  if (!nearest) return
  const [oldX, oldZ, target] = nearest
  // Preserve the local offset within a court. In the open field, let the
  // adjustment fade instead of pulling an explorer all the way back to camp.
  const t = Math.max(0, (distance - 14) / 18)
  const weight = 1 - t * t * (3 - 2 * t)
  save.position = [x + (target.x - oldX) * weight, z + (target.z - oldZ) * weight]
}

export function decodeJourney(value: unknown, legacy = false, oldLayout = false): JourneySave | null {
  const s = record(value)
  const { seed, position, yaw, facing, pitch, firstPerson, hp, elapsed, parries, counters, tutorialReleased, foes } = s
  const limit = oldLayout ? 89 : TUNE.map.extent - 1
  if (
    !whole(seed, 0xffffffff) ||
    !Array.isArray(position) || position.length !== 2 ||
    !numberIn(position[0], -limit, limit) || !numberIn(position[1], -limit, limit) ||
    !numberIn(yaw, -Math.PI, Math.PI) || !numberIn(pitch, -1.22, 1.22) ||
    (!legacy && !numberIn(facing, -Math.PI, Math.PI)) ||
    typeof firstPerson !== 'boolean' || !whole(hp, TUNE.health) || hp === 0 ||
    !numberIn(elapsed, 0, Number.MAX_SAFE_INTEGER) ||
    !whole(parries) || !whole(counters) ||
    !Array.isArray(foes) || (foes.length !== totalFoes && foes.length !== totalFoes + legacyAppendedScouts) || !foes.every((n: unknown) => whole(n, 10000))
  ) return null
  const currentFoes = foes.slice(0, totalFoes)
  if (foes.length > totalFoes) {
    let appendedScout = totalFoes
    for (let i = 0; i < totalFoes; i++) {
      if (fixedPosts[i].post[0] === 'wisp')
        currentFoes[i] = Math.min(currentFoes[i], foes[appendedScout++])
    }
  }
  const killed = currentFoes.flatMap((hp, index) => hp === 0 ? [index + 1] : [])
  const savedKills = foes.flatMap((hp, index) => hp === 0 ? [index + 1] : [])
  const defeated = legacy ? savedKills : s.defeated
  const completed = killed.includes(bossId)
  if (!Array.isArray(defeated) || new Set(defeated).size !== savedKills.length ||
      defeated.length !== savedKills.length || !savedKills.every((id) => defeated.includes(id)) ||
      (!legacy && (typeof s.completed !== 'boolean' || s.completed !== completed))) return null

  return {
    seed, position: oldLayout ? relocate(position[0], position[1]) : [position[0], position[1]], yaw, pitch, firstPerson, hp, elapsed,
    ...(Array.isArray(s.inscriptions) ? { inscriptions: inscriptions.filter(mark => (s.inscriptions as unknown[]).includes(mark.id)).map(mark => mark.id) } : {}),
    facing: numberIn(facing, -Math.PI, Math.PI) ? facing : deltaAngle(0, yaw + Math.PI),
    parries, counters,
    tutorialReleased: tutorialReleased === true, defeated: killed, foes: [...currentFoes], completed,

  }
}

function decodeResult(value: unknown): JourneyResult | null {
  const { outcome, elapsed, kills, parries } = record(value)
  if ((outcome !== 'won' && outcome !== 'lost') ||
      !numberIn(elapsed, 0, Number.MAX_SAFE_INTEGER) ||
      !whole(kills, totalFoes + legacyAppendedScouts) || !whole(parries)) return null
  return { outcome, elapsed, kills: Math.min(kills, totalFoes), parries }
}

export class JourneyStore {
  checkpoint: JourneySave | null = null
  result: JourneyResult | null = null
  seenOpening = false
  trialBest = 0
  status: 'saved' | 'memory' | 'conflict' = 'saved'
  private raw: string | null = null
  private legacy = false

  constructor(private storage: BrowserStorage | null | undefined = availableStorage()) {
    this.refresh()
    this.seenOpening = read(storage, introKey) === '1' || read(storage, previousIntroKey) === '1'
    const best = Number(read(storage, trialBestKey))
    this.trialBest = whole(best) ? best : 0

    if (!storage) this.status = 'memory'
  }

  private persisted() {
    const fresh = read(this.storage, saveKey)
    return fresh !== null ? { raw: fresh, legacy: false }
      : { raw: read(this.storage, previousSaveKey), legacy: true }
  }

  refresh() {
    const current = this.persisted()
    if (this.status === 'memory' && current.raw === this.raw && current.legacy === this.legacy) return
    this.raw = current.raw
    this.legacy = current.legacy
    const data = parse(current.raw)
    const supported = data.version === 1 || data.version === 2 ||
      (data.version === 3 && data.layout === currentLayout)
    this.checkpoint = supported ? decodeJourney(data.checkpoint, current.legacy, data.version === 1) : null
    if (this.checkpoint && data.version === 2 && !Array.isArray(record(data.checkpoint).inscriptions) &&
        this.checkpoint.position.every(v => Math.abs(v) <= 139)) {
      relocatePublished(this.checkpoint)
    }
    this.result = supported ? decodeResult(data.result) : null
    if (this.storage) this.status = 'saved'
  }

  rememberOpening() {
    this.seenOpening = true
    write(this.storage, introKey, '1')
  }

  rememberTrialBest(best: number) {
    if (best <= this.trialBest) return
    const stored = Number(read(this.storage, trialBestKey))
    this.trialBest = Math.max(best, whole(stored) ? stored : 0)
    write(this.storage, trialBestKey, String(this.trialBest))
  }

  save(checkpoint: JourneySave, replace = false) {
    const decoded = decodeJourney(checkpoint)
    return decoded !== null && this.commit(decoded, this.result, replace)
  }

  settle(result: JourneyResult, checkpoint = this.checkpoint) {
    return this.commit(checkpoint, result, false)
  }

  clear(replace = false) {
    const current = this.persisted()
    if (!replace && (current.raw !== this.raw || current.legacy !== this.legacy)) {
      this.refresh()
      this.status = 'conflict'
      return false
    }
    if (this.storage?.removeItem) {
      try {
        this.storage.removeItem(previousSaveKey)
        this.storage.removeItem(saveKey)
        this.checkpoint = this.result = null
        this.raw = null
        this.legacy = true
        this.status = 'saved'
        return true
      } catch { /* A tombstone can still work when removal is blocked. */ }
    }
    this.commit(null, null, true)
    return this.status === 'saved'
  }

  private commit(checkpoint: JourneySave | null, result: JourneyResult | null, replace: boolean) {
    const current = this.persisted()
    if (current.raw !== this.raw || current.legacy !== this.legacy) {
      this.refresh()
      if (!replace) {
        this.status = 'conflict'
        return false
      }
    }
    const encoded = JSON.stringify({ version: 3, layout: currentLayout, checkpoint, result })
    const written = write(this.storage, saveKey, encoded)
    this.checkpoint = checkpoint
    this.result = result
    this.status = written ? 'saved' : 'memory'
    if (written) {
      this.raw = encoded
      this.legacy = false
    }
    return true
  }
}
