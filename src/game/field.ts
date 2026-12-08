import type { EnemyKind } from '../actors/enemy'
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
export const totalFoes = camps.reduce((n, c) => n + c.posts.length, 0)
export const bossId = 1 + camps.flatMap((camp) => camp.posts).findIndex(([kind]) => kind === 'duelist')
export type SkillId = 'wind-slash'
export const bounty: Record<EnemyKind, number> = {
  roamer: 25,
  beast: 30,
  guardian: 65,
  duelist: 150,
}
export const thresholds = [50, 80, 110, 150] as const
export class Growth {
  level = 1
  xp = 0
  earned = 0
  pendingUpgrades = 0
  readonly owned = new Set<SkillId>()
  reset() {
    this.level = 1
    this.xp = this.earned = this.pendingUpgrades = 0
    this.owned.clear()
  }
  get next() {
    return thresholds[this.level - 1] ?? 0
  }
  award(kind: EnemyKind, counter: boolean) {
    const value = Math.round(bounty[kind] * (counter ? 1.2 : 1))
    this.earned += value
    this.xp += value
    let levels = 0
    while (this.next && this.xp >= this.next) {
      this.xp -= this.next
      this.level++
      levels++
    }
    this.pendingUpgrades += levels
    return { value, levels }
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
