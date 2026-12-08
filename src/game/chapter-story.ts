import { archSites, campSites, memorySite, overlookSite, spawnSite, type Site } from '../world/chapter'
import { roadCenter } from '../world/terrain'
import { camps, closestCamp } from './field'

const pass = { name: '归风口', subtitle: 'The Homeward Pass' }

export function chapterArea(x: number, z: number, camp = closestCamp(x, z)) {
  return z > 49 ? pass : camps[camp]
}

type Inscription = {
  id: string
  at: Site
  radius: number
  line: string
  afterDuel?: boolean
}

export const inscriptions: readonly Inscription[] = [
  { id: 'pass', at: spawnSite, radius: 13, line: '路是从这里，慢慢变浅的。' },
  { id: 'milestone', at: { x: roadCenter(35), z: 35 }, radius: 10, line: '碑上还剩里数，地名已磨平。' },
  { id: 'east', at: campSites[2], radius: 12, line: '石影指北，字却朝南。' },
  { id: 'grove', at: memorySite, radius: 9, line: '故乡失名那夜，林中只剩风声。' },
  { id: 'gates', at: archSites[0], radius: 8, line: '第三道门后，再没有城。' },
  { id: 'altar', at: { x: roadCenter(-89), z: -89 }, radius: 10, line: '阶上无人留名，阶尽有人候剑。' },
  { id: 'bearings', at: overlookSite, radius: 8, afterDuel: true, line: '一缕入千鸟，一缕过沙，一缕向雪。' },
]

export function inscriptionAt(x: number, z: number, completed: boolean, read: ReadonlySet<string>) {
  return inscriptions.find(mark => !read.has(mark.id) && (!mark.afterDuel || completed) &&
    (mark.at.x - x) ** 2 + (mark.at.z - z) ** 2 <= mark.radius ** 2)
}
