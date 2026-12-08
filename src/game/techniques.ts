import { rng } from '../core/config'

export const styles = {
  iai: { name: '居合弹反', mark: '刃' },
  wind: { name: '疾风游击', mark: '風' },
  wave: { name: '剑气清场', mark: '波' },
} as const

export const techniques = {
  listen: { name: '听风', mark: '聽', style: 'iai', description: '精准防反延长 45 毫秒，普通格挡承受的伤害减半。' },
  resonance: { name: '鸣鞘', mark: '鳴', style: 'iai', description: '精准防反或居合命中积攒剑意。两层时，下一次命中的反击或居合伤害翻倍并破势。' },
  undertow: { name: '断浪', mark: '斷', style: 'iai', description: '反击命中时迸发 4.2 米环形剑气，震退并斩伤周围敌人。' },
  cloudbreak: { name: '拔云', mark: '拔', style: 'iai', description: '收刀后首记居合范围扩大 35%，造成 1.5 倍伤害并破甲。' },
  stride: { name: '逐风', mark: '逐', style: 'wind', description: '高速奔跑或风步累计移动 6 米后，下一刀增伤 65% 并增强击退。' },
  swallow: { name: '燕返', mark: '燕', style: 'wind', description: '挥刀速度提高 18%，风步冷却缩短 25%。' },
  afterimage: { name: '掠影', mark: '掠', style: 'wind', description: '极限闪避刷新风步，并在起步点留下延迟斩击的青色残影。' },
  whitewake: { name: '飞白', mark: '飛', style: 'wave', description: '第三段斩击释放 9 米宽的贴地月牙剑气，最远可达 9 米。' },
  chainstar: { name: '连星', mark: '連', style: 'wave', description: '反击或第三段斩击命中时，剑光跃向 7.5 米内至多两名其他敌人。' },
  return: { name: '归息', mark: '歸', style: 'wave', description: '每次击杀回复 10 点生命，脱战后更快收刀。' },
  piercing: { name: '贯风剑气', mark: '貫', style: 'wave', description: '大斜斩再发出一道 10 米贯穿月牙。再选一次可提高月牙的伤害和宽度。' },
  vortex: { name: '风步回响', mark: '響', style: 'wind', description: '完美风步在起步处留下 2.5 秒牵引风旋。再选一次可扩大牵引范围并加深减速。' },
  stillwater: { name: '止水还元', mark: '還', style: 'iai', description: '精准防反立即重置追风，每层回复 12 点生命。' },
  swallowfall: { name: '飞燕连斩', mark: '飛', style: 'iai', description: '每层扩大空中居合落地冲击范围 60%，并返还 15 点风息。' },
  vacuum: { name: '残风借势', mark: '勢', style: 'wave', description: '第三刀释放真空波，削韧翻倍。再选一次可增强真空波的削韧和射程。' },
  ward: { name: '御风护身', mark: '御', style: 'wind', description: '至少持有两格风息时，每层获得 20% 减伤与 12% 移速。' },
} as const

export type Technique = keyof typeof techniques
const insightPool = ['piercing', 'vortex', 'stillwater', 'swallowfall', 'vacuum', 'ward'] as const satisfies readonly Technique[]
const repeatable = new Set<Technique>(insightPool)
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
  undertow: { radius: 4.2, damage: 20 },
  echo: { delay: 0.31, radius: 2.55, damage: 24 },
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
  return pool.slice(0, 3)
}
