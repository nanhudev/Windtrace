import type { EnemyKind } from '../actors/enemy'
import { maxTechniqueRank, techniqueChoices, type Technique } from './techniques'
export type Post = readonly [
  kind: EnemyKind,
  x: number,
  z: number,
  patrol: number,
]
type Camp = {
  name: string
  subtitle: string
  center: readonly [number, number]
  sight: number
  posts: readonly Post[]
}
export const camps: readonly Camp[] = [
  {
    name: '风息古道',
    subtitle: 'The Quiet Road',
    center: [0, -9],
    sight: 12,
    posts: [
      ['roamer', -3.5, -7.6, 0],
      ['roamer', 3.7, -10.1, 1.45],
    ],
  },
  {
    name: '西古树林',
    subtitle: 'The Western Grove',
    center: [-15, -14],
    sight: 12,
    posts: [
      ['beast', -14.5, -12, 0],
      ['beast', -17.2, -16, 1.25],
    ],
  },
  {
    name: '东石碑坡',
    subtitle: 'The Eastern Stelae',
    center: [16, -12],
    sight: 13,
    posts: [
      ['roamer', 13.3, -9.9, 0.95],
      ['beast', 18.6, -13.1, 0],
    ],
  },
  {
    name: '三连断拱门',
    subtitle: 'The Broken Arcades',
    center: [4.5, -27],
    sight: 13,
    posts: [
      ['guardian', 4.6, -25.5, 0],
      ['roamer', -2.6, -24.9, 1.2],
      ['roamer', 10, -29.4, 0],
    ],
  },
  {
    name: '西北遗石',
    subtitle: 'The Standing Stones',
    center: [-27, -26],
    sight: 12.5,
    posts: [
      ['guardian', -26.3, -26, 0],
      ['beast', -23.7, -25, 1.1],
      ['roamer', -29.1, -23.5, 0.95],
    ],
  },
  {
    name: '残塔风坛',
    subtitle: 'The Wind Altar',
    center: [26, -42],
    sight: 14,
    posts: [['duelist', 25.5, -38.4, 0]],
  },
]
// Keep the original thirteen IDs stable for journey saves and stage fixtures.
const oldPosts = camps.flatMap((camp, index) => camp.posts.map(post => ({ post, camp: index })))
const scouts: {post: Post; camp: number}[] = [
  { post: ['wisp', 9.45, -23.4, .65], camp: 3 },
  { post: ['wisp', -30.5, -29.1, .75], camp: 4 },
]
export const scoutHealth = 42
export const fixedPosts = [...oldPosts, ...scouts]
export const legacyFoeCount = oldPosts.length
export const totalFoes = fixedPosts.length
export const bossId = 1 + oldPosts.findIndex(({post}) => post[0] === 'duelist')
export type SkillId = 'wind-slash'
export const bounty: Record<EnemyKind, number> = {
  roamer: 26,
  beast: 32,
  guardian: 75,
  duelist: 180,
  wisp: 38,
}
export const thresholds = [45, 75, 110, 155, 210] as const
export class Growth {
  level = 1
  xp = 0
  earned = 0
  readonly owned = new Set<SkillId>()
  private mastered = new Set<Technique>()
  private ranks = new Map<Technique, number>()
  private picks: Technique[] = []

  get learned(): ReadonlySet<Technique> { return this.mastered }
  get selections(): readonly Technique[] { return this.picks }
  get pending() { return this.level - 1 - this.picks.length }
  get next() { return thresholds[this.level - 1] ?? 0 }
  rank(id: Technique) { return this.ranks.get(id) ?? 0 }

  reset() {
    this.level = 1
    this.xp = this.earned = 0
    this.mastered.clear()
    this.ranks.clear()
    this.picks.length = 0
    this.owned.clear()

  }

  choices(seed: number) {
    return this.pending > 0 ? techniqueChoices(seed, this.picks.length, this.ranks) : []
  }

  learn(seed: number, id: Technique) {
    if (!this.choices(seed).includes(id)) return false
    this.add(id)
    return true
  }

  private add(id: Technique) {
    this.mastered.add(id)
    this.ranks.set(id, this.rank(id) + 1)
    this.picks.push(id)
  }

  restore(earned: number, learned: readonly Technique[] = []) {
    this.reset()
    this.earn(earned)
    for (const id of learned) {
      if (this.pending === 0) break
      if (this.rank(id) < maxTechniqueRank(id)) this.add(id)
    }
  }

  award(kind: EnemyKind, technical: boolean) {
    const base = bounty[kind]
    const bonus = technical ? Math.round(base * 0.25) : 0
    const value = base + bonus
    return { value, bonus, levels: this.earn(value) }
  }

  private earn(value: number) {
    const before = this.level
    this.earned += value
    this.xp += value
    while (this.next && this.xp >= this.next) {
      this.xp -= this.next
      this.level++
    }
    return this.level - before

  }
}
export function closestCamp(x: number, z: number) {
  let best = 0,
    distance = Infinity
  camps.forEach((camp, i) => {
    const d = (camp.center[0] - x) ** 2 + (camp.center[1] - z) ** 2
    if (d < distance) {
      best = i
      distance = d
    }
  })
  return best
}
