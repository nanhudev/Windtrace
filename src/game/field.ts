import type { EnemyKind } from '../actors/enemy'
import { meadowStations } from '../world/terrain'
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
// The order of camps and posts is the permanent enemy ID order in journey saves.
export const camps: readonly Camp[] = [
  {
    name: '风息古道',
    subtitle: 'The Wind Road',
    center: meadowStations[0].center,
    sight: 19,
    posts: [
      ['roamer', -8.5, 20.3, 0],
      ['roamer', -2.1, 16.1, 1.5],
    ],
  },
  {
    name: '苍林静谷',
    subtitle: 'The Stillwood Vale',
    center: meadowStations[1].center,
    sight: 19,
    posts: [
      ['beast', -51.2, -28.2, 0],
      ['beast', -56.4, -33.5, 1.6],
    ],
  },
  {
    name: '东石碑坡',
    subtitle: 'The Eastern Stelae',
    center: meadowStations[2].center,
    sight: 21,
    posts: [
      ['roamer', 47.2, -40, 1.3],
      ['beast', 54.8, -45.2, 0],
    ],
  },
  {
    name: '三连断拱门',
    subtitle: 'The Broken Arcades',
    center: meadowStations[3].center,
    sight: 21,
    posts: [
      ['guardian', 3.5, -52.2, 0],
      ['roamer', -1.8, -48.5, 1.3],
      ['wisp', 7.2, -49.5, .9],
    ],
  },
  {
    name: '风蚀残碑',
    subtitle: 'The Weathered Stone',
    center: meadowStations[4].center,
    sight: 18,
    posts: [
      ['guardian', -64.7, -68.1, 0],
      ['beast', -60.6, -64.8, 1.4],
      ['wisp', -69.1, -70.1, 1.0],
    ],
  },
  {
    name: '断塔风坛',
    subtitle: 'The Wind Altar',
    center: meadowStations[5].center,
    sight: 22,
    posts: [['duelist', 12, -116.5, 0]],
  },
]

// Animals cross the margins of the old road and retreat into the lee of its
// western clearings. Endpoints and cover stay on the same side of the ravine.
export const meadowHabitats = {
  flocks: [
    [5, 59, 14, 51], [-16, 24, -24, 16], [-48, -24, -57, -16],
    [-60, -44, -72, -49], [-46, -64, -56, -74], [31, -39, 38, -47],
  ],
  blooms: [
    [2, 53, false], [-13, 19, false], [-31, -13, false], [-46, -28, true],
    [-60, -38, true], [-51, -63, true], [40, -40, false], [13, -87, false],
  ],
  deer: [
    [-42, -22, -50, -18, .76], [-46, -19, -55, -15, .64],
    [-63, -51, -76, -54, .84], [-69, -53, -79, -60, .61],
  ],
} as const
// The west fork links its two clearings before rejoining the central gates.
export const journeyOrder = [0, 1, 4, 3, 2, 5] as const
export const scoutHealth = 42
export const fixedPosts = camps.flatMap((camp, index) => camp.posts.map(post => ({ post, camp: index })))
export const totalFoes = fixedPosts.length
export const bossId = 1 + fixedPosts.findIndex(({ post }) => post[0] === 'duelist')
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
