export const upgrades = [
  {
    id: 'haste',
    name: '燕返',
    en: 'SWALLOW',
    text: '挥刀速度提高 18%，三段连斩收招更快。',
    sign: '燕',
  },
  {
    id: 'timing',
    name: '听风',
    en: 'LISTEN',
    text: '精准防反窗口延长 40 毫秒。',
    sign: '听',
  },
  {
    id: 'ring',
    name: '断浪',
    en: 'RIPPLE',
    text: '防反反击命中时，斩开身旁 3.8 米内的所有敌人。',
    sign: '浪',
  },
  {
    id: 'heal',
    name: '归息',
    en: 'RETURN',
    text: '每击败一名敌人，恢复 8 点生命。',
    sign: '息',
  },
  {
    id: 'wave',
    name: '飞白',
    en: 'ARC',
    text: '第三段挥刀向前释放一道穿行 8 米的剑气。',
    sign: '白',
  },
  {
    id: 'spirit',
    name: '鸣鞘',
    en: 'RESONANCE',
    text: '连续两次精准防反后，下一次反击伤害翻倍。受伤会中断积累。',
    sign: '鸣',
  },
  {
    id: 'stride',
    name: '逐风',
    en: 'STRIDE',
    text: '高速移动 7 米后，下一刀伤害提高 65%，并加强击退。',
    sign: '逐',
  },
  {
    id: 'chain',
    name: '连星',
    en: 'CHAIN',
    text: '反击命中时，剑光跳向 7 米内最近的另一名敌人。',
    sign: '星',
  },
] as const
export type Upgrade = (typeof upgrades)[number]['id']
export function drawThree(owned: Set<Upgrade>, random: () => number) {
  const pool = upgrades.filter((u) => !owned.has(u.id))
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool.slice(0, 3)
}
export function waveKinds(w: number, r: () => number) {
  const pick = <T>(a: readonly T[]) => a[Math.floor(r() * a.length)]
  if (w === 1) return ['roamer', pick(['roamer', 'beast'] as const)] as const
  if (w === 2)
    return [
      'beast',
      'roamer',
      pick(['beast', 'roamer', 'guardian'] as const),
    ] as const
  if (w === 3)
    return [
      'guardian',
      pick(['beast', 'roamer'] as const),
      pick(['roamer', 'beast'] as const),
    ] as const
  return ['duelist', pick(['beast', 'roamer'] as const)] as const
}
