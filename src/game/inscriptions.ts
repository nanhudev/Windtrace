import { camps } from './field'
import { meadowSpawn, northOverlook, roadCenter } from '../world/terrain'

// The compass names the land underfoot even when the next patrol is far away.
export function meadowArea(x: number, z: number) {
  if (z > 49) return '归风口'
  if (z > -16) return Math.abs(x - roadCenter(z)) < 15 ? camps[0].name : '无名碑林'
  if (z < -122 && Math.abs(x - northOverlook.x) < 22) return '风坛北崖'
  if (z < -82) return camps[5].name
  if (x < -25) return z < -54 ? camps[4].name : camps[1].name
  if (x > 27) return camps[2].name
  return camps[3].name
}

export const meadowInscriptions = [
  { id: 'return', x: meadowSpawn.x, z: meadowSpawn.z, radius: 16, line: '风从背后起。旧路还在脚下。' },
  { id: 'milestone', x: roadCenter(40) - 5.5, z: 40, radius: 10, line: '碑上还留着里数，地名已经空了。' },
  { id: 'arcades', x: roadCenter(-44), z: -44, radius: 14, line: '过了这道门，当年就算是回家了。' },
  { id: 'grove', x: -60, z: -51, radius: 10, line: '故乡被抹去的那一夜，唯余长风。' },
  { id: 'stelae', x: 58, z: -53, radius: 12, line: '几行碑影，向北排成了剑列。' },
  { id: 'steps', x: roadCenter(-86), z: -86, radius: 10, line: '石阶尽处，有人一直候着。' },
  { id: 'horizon', x: northOverlook.x, z: northOverlook.z, radius: 6, line: '千鸟居　圣沙古道　苍雪古脊' },
] as const

type Inscription = typeof meadowInscriptions[number]
export class MeadowInscriptions {
  private read = new Set<Inscription['id']>()
  private current?: Inscription
  private age = 0

  get reachedOverlook() { return this.read.has('horizon') }
  get opacity() { return Math.max(0, Math.min(1, this.age / .4, (3 - this.age) / .65)) }

  update(x: number, z: number, completed: boolean, quiet: boolean, dt: number) {
    if (!quiet) {
      // A fight can interrupt the first syllable. Leave unread stones available on return.
      this.current = undefined
      this.age = 0
      return
    }
    if (!this.current) {
      this.current = meadowInscriptions.find(stone => !this.read.has(stone.id) &&
        (stone.id !== 'horizon' || completed) && (stone.id !== 'steps' || !completed) &&
        (stone.x - x) ** 2 + (stone.z - z) ** 2 <= stone.radius ** 2)
      this.age = 0
    }
    if (!this.current) return
    this.age += dt
    if (this.age >= 1.35) this.read.add(this.current.id)
    if (this.age >= 3) { this.current = undefined; return }
    return this.current
  }
}
