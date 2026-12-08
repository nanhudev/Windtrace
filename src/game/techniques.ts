import { rng } from '../core/config'

export const styles = {
  iai: { name: '居合弹反', mark: '刃' },
  wind: { name: '疾风游击', mark: '風' },
  wave: { name: '剑气清场', mark: '波' },
} as const

export const techniques = {
  listen: { name: '听风', mark: '聽', style: 'iai', description: '精准防反延长 45 毫秒，普通格挡承受的伤害减半。' },
  resonance: { name: '鸣鞘', mark: '鳴', style: 'iai', description: '精准防反或居合命中积攒剑意。满两层后下一次命中的反击、居合或追风伤害翻倍并破势。' },
  undertow: { name: '断浪', mark: '斷', style: 'iai', description: '反击或强化大斜斩命中迸发 4.2 米环斩。鸣鞘满剑意时，环斩更宽更重。' },
  cloudbreak: { name: '拔云', mark: '拔', style: 'iai', description: '收刀后首记居合范围扩大 35%，造成 1.5 倍伤害并破甲。' },
  stride: { name: '逐风', mark: '逐', style: 'wind', description: '高速奔跑或风步累计移动 6 米后，下一刀增伤 65% 并增强击退。' },
  swallow: { name: '燕返', mark: '燕', style: 'wind', description: '挥刀速度提高 18%，风步冷却缩短 25%。' },
  afterimage: { name: '掠影', mark: '掠', style: 'wind', description: '极限闪避刷新风步，并在起步点留下自动斩击的青色残影。配合风步回响，残影会在风旋聚敌后扩斩。' },
  whitewake: { name: '飞白', mark: '飛', style: 'wave', description: '第三段斩击释放 9 米宽的贴地月牙剑气，最远可达 9 米。' },
  chainstar: { name: '连星', mark: '連', style: 'wave', description: '反击、第三刀或其剑气命中时，剑光逐次跳向 7.5 米内的目标，至多跳两次，每招触发一次。' },
  return: { name: '归息', mark: '歸', style: 'wave', description: '每次击杀回复 10 点生命，脱战后更快收刀。' },
  piercing: { name: '贯风剑气', mark: '貫', style: 'wave', description: '大斜斩再发出一道 10 米贯穿月牙。再选一次可提高月牙的伤害和宽度。' },
  vortex: { name: '风步回响', mark: '響', style: 'wind', description: '完美风步在起步处留下 2.5 秒牵引风旋。再选一次可扩大牵引范围并加深减速。' },
  stillwater: { name: '止水还元', mark: '還', style: 'iai', description: '精准防反立即重置追风，每层回复 12 点生命。停顿中可直接消耗一格风息发动追风。' },
  swallowfall: { name: '飞燕连斩', mark: '飛', style: 'iai', description: '每层扩大空中居合落地冲击范围 60%，并返还 15 点风息。' },
  vacuum: { name: '残风借势', mark: '勢', style: 'wave', description: '第三刀释放真空波，削韧翻倍。和飞白同用时真空波附在月牙上，强化沿途破势。' },
  ward: { name: '御风护身', mark: '御', style: 'wind', description: '至少持有两格风息时，每层获得 20% 减伤与 12% 移速。' },
} as const

export type Technique = keyof typeof techniques
const insightPool = Object.keys(techniques) as Technique[]
const schools = Object.keys(styles) as (keyof typeof styles)[]
const repeatable = new Set<Technique>(['piercing', 'vortex', 'stillwater', 'swallowfall', 'vacuum', 'ward'])

const techniquePairs = [
  { cards: ['resonance', 'stillwater'], hint: '精防刷新追风，追风可兑现满剑意' },
  { cards: ['afterimage', 'vortex'], hint: '风旋先聚敌，青色残影随后扩斩' },
  { cards: ['whitewake', 'chainstar'], hint: '远处月牙命中也能引发连星' },
  { cards: ['resonance', 'undertow'], hint: '满剑意反击扩大并强化断浪' },
  { cards: ['whitewake', 'vacuum'], hint: '宽幅月牙同步附带真空破势' },
] as const satisfies readonly { cards: readonly [Technique, Technique]; hint: string }[]

const partnerOf = (id: Technique, [a, b]: readonly [Technique, Technique]) => id === a ? b : id === b ? a : undefined

export function techniqueLink(id: Technique, learned: ReadonlySet<Technique>) {
  return techniquePairs.find(({ cards }) => {
    const partner = partnerOf(id, cards)
    return partner !== undefined && learned.has(partner)
  })?.hint
}

export function maxTechniqueRank(id: Technique) { return repeatable.has(id) ? 2 : 1 }

export const techniqueTune = {
  guardExtension: 0.045,
  technicalHeal: 4,
  levelHeal: 15,
  levelRadius: 2.4,
  insightDelay: 0.5,
  cloudbreakRange: 1.35,
  cloudbreakDamage: 1.5,
  strideDistance: 6,
  strideDamage: 1.65,
  attackRate: 1.18,
  dodgeCooldown: 0.75,
  undertow: { radius: 4.2, damage: 20, resonantRadius: 5.45, resonantDamage: 30 },
  echo: { delay: 0.31, radius: 2.55, damage: 24, vortexDelay: .46, vortexRadius: 3.15, vortexDamage: 32 },
  wave: { range: 9, speed: 21, width: 9, height: 0.95, damage: 25, segments: 16 },
  chain: { range: 7.5, limit: 2, damage: 16 },
  killHeal: 10,
  quietScale: 0.6,
} as const

export function isTechnique(input: unknown): input is Technique {
  return typeof input === 'string' && Object.hasOwn(techniques, input)
}

export function techniqueChoices(seed: number, picks: number, ranks: ReadonlyMap<Technique, number>): Technique[] {
  const next = rng(seed ^ Math.imul(picks + 1, 0x9e3779b1))
  const pool = insightPool.filter(id => (ranks.get(id) ?? 0) < maxTechniqueRank(id))
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  const choices: Technique[] = []
  for (const school of schools) {
    const eligible = pool.filter(id => techniques[id].style === school)
    // Put an unlearned partner ahead of repeats and unrelated picks in this school.
    const complement = techniquePairs.map(pair => pair.cards.find(id => eligible.includes(id) &&
      !ranks.has(id) && pair.cards.some(other => other !== id && ranks.has(other)))).find(id => id !== undefined)
    const pick = complement ?? eligible[0]
    if (pick) choices.push(pick)
  }
  return [...choices, ...pool.filter(id => !choices.includes(id))].slice(0, 3)
}
