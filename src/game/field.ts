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
    center: [0, -13],
    sight: 11,
    posts: [
      ['roamer', -3.1, -12.2, 0],
      ['roamer', 3.55, -13.6, 1.15],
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
      ['wisp', 9.45, -23.4, .65],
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
      ['wisp', -30.5, -29.1, .75],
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
// Refuge points keep startled animals on this side of the cliffs and out of the main path.
export const meadowHabitats = {
  flocks: [
    [-3.1, -6.8, -9.4, -5.2], [-8.7, -9.2, -17.1, -7.5], [-15.8, -15.2, -23.2, -17.4],
    [5.5, -25.6, -.6, -31.8], [11.4, -29.2, 19.1, -23.6], [16.7, -11.2, 23.1, -7.8],
  ],
  blooms: [
    [-2.45, -4.5, false], [3.4, -8.6, false], [-8.7, -12, false], [-14.2, -12.9, true],
    [-16.1, -16.2, true], [10.2, -24.8, false], [12.7, -8.3, false], [-20.4, -17.1, true],
  ],
  deer: [
    [-8, -20, -12.4, -25.9, .72], [16, -21, 23.6, -18.8, .64],
    [-23, -7, -27.1, -12.4, .84], [-25.7, -8.4, -29.6, -12.6, .61],
  ],
} as const
export const journeyOrder = [0, 3, 1, 2, 4, 5] as const
export const scoutHealth = 42
export const fixedPosts = camps.flatMap((camp, index) => camp.posts.map(post => ({ post, camp: index })))
export const totalFoes = fixedPosts.length
export const bossId = 1 + fixedPosts.findIndex(({ post }) => post[0] === 'duelist')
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
