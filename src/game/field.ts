import type { EnemyKind } from '../actors/enemy'
import { campSites, type Site } from '../world/chapter'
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
// Post offsets keep the persistent encounter slots attached to their terrace.
function camp(site: Site, name: string, subtitle: string, sight: number, offsets: readonly Post[]): Camp {
  return {
    name, subtitle, sight, center: [site.x, site.z],
    posts: offsets.map(([kind, dx, dz, patrol]) => [kind, site.x + dx, site.z + dz, patrol]),
  }
}

export const camps: readonly Camp[] = [
  camp(campSites[0], '风息古道', 'The Old Wind Road', 17, [
    ['roamer', -2.7, 1.7, 0], ['roamer', 3.4, -2.0, 1.4],
  ]),
  camp(campSites[1], '苍林静谷', 'The Stillwood Hollow', 16, [
    ['beast', 2.3, 1.6, 0], ['beast', -2.7, -2.8, 1.5],
  ]),
  camp(campSites[2], '东石碑坡', 'The Eastern Stelae', 19, [
    ['roamer', -3.3, 2.2, 1.15], ['beast', 3.2, -1.5, 0],
  ]),
  camp(campSites[3], '三连断拱门', 'The Broken Arcades', 18, [
    ['guardian', .4, 2.3, 0], ['roamer', -1.9, -3.5, 1.05], ['wisp', 2.6, -3.9, .7],
  ]),
  camp(campSites[4], '西北遗石', 'The Erased Stone', 16, [
    ['guardian', .4, 2, 0], ['beast', 3.1, -.5, 1.15], ['wisp', -3.8, -1.2, .75],
  ]),
  camp(campSites[5], '断塔风坛', 'Altar of the Severed Tower', 20, [
    ['duelist', 0, -1.6, 0],
  ]),
]

// The first flock rises off the pass; two families of deer graze in western
// clearings. Every refuge is on the same shelf as its home.
export const meadowHabitats = {
  flocks: [
    [-2, 55, -11, 52], [-12, 19, -21, 18], [-35, -21, -45, -17],
    [-51, -52, -58, -49], [15, -62, 23, -63], [35, -26, 29, -36],
  ],
  blooms: [
    [-6.5, 51, false], [7, 26, false], [-24, -16, false], [-42, -23, true],
    [-53, -53, true], [14, -59, false], [35, -20, false], [-63, -58, true],
  ],
  deer: [
    [-33, -25, -39, -20, .72], [-36, -23, -43, -18, .64],
    [-54, -47, -61, -47, .84], [-57, -45, -64, -44, .61],
  ],
} as const

// Read the western inscription, cross to the eastern lookout, then pass the
// three gates on the final approach. Players remain free to take either fork.
export const journeyOrder = [0, 1, 4, 2, 3, 5] as const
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
