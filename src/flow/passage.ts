import { availableStorage, parse, read, write, type BrowserStorage } from './storage'
import type { MapId } from '../maps/types'

export const chapters = [
  { id:'meadow', name:'风息草原', boss:'残塔剑士', verse:'风起古道，循白幡至断塔。' },
  { id:'shrine', name:'暮影千鸟居', boss:'千鸟宫守', verse:'沿杉林入山，听殿前的铃。' },
  { id:'desert', name:'圣沙古道', boss:'覆沙镇将', verse:'穿过沙脊，去往裂谷。' },
  { id:'snow', name:'苍雪古脊', boss:'霜脊剑客', verse:'沿背风道攀向祭坛。' },
  { id:'ash', name:'留影残墟', boss:'无名归客', verse:'旧堤尽头，还有一人候你。' },
] as const satisfies readonly {id:MapId|'meadow';name:string;boss:string;verse:string}[]

export const arts = {
  mirror: ['镜返','精准防反时恢复 4 点生命'],
  step: ['掠影','完美闪避后的缓时延长 0.18 秒'],
  moon: ['弦月','居合命中额外削去 15% 架势'],
  tide: ['潮生','三连斩末击命中恢复 5 点生命'],
} as const
export type Art = keyof typeof arts
export const arms = {
  reed:['流萤 · 单手剑','轻快连击，收势短'],
  katana:['风息 · 打刀','出手轻快，适合连续防反'],
  rime:['霜河 · 双手剑','长距离连斩，架势压制'],
  petal:['飞星 · 暗器','轻按发射，蓄力穿透'],
  dusk:['暮烬 · 大剑','起势稍慢，重击破势'],
  chain:['游龙 · 锁链','延展扫击，覆盖多敌'],
} as const
export type Arm = keyof typeof arms
const firstRoad: readonly Arm[] = ['katana','reed','rime','petal','dusk','chain']
const returnRoad: readonly Arm[] = ['chain','reed','rime','petal','dusk','katana']
export interface Passage {
  heir?: 'chain'
  stage: number
  phase: 'fight'|'fire'|'clear'
  seed: number
  arms: Arm
  arts: Art[]
  level: number
  kills: number
  parries: number
  seconds: number
  rev: number
}
export function newPassage(seed = Math.floor(Math.random()*0x7fffffff), prior?: Passage|null): Passage {
  const inherit=prior?.phase==='clear' && !prior.heir
  return { stage:0, phase:'fight', seed, ...(inherit ? {heir:'chain' as const}:{}),
    arms:inherit?'chain':'katana', arts:[], level:1, kills:0, parries:0, seconds:0, rev:0 }
}
// A victory advances the available prefix exactly once. Resting and loading
// never grant equipment. The last trophy starts the next circuit.
export function armRoad(p:Passage) {
  return p.heir==='chain' ? returnRoad : firstRoad
}
export function unlockedArms(p:Passage) {
  return armRoad(p).slice(0,1+p.stage+Number(p.phase!=='fight'))
}
export function balance(p: Passage) {
  const cleared = p.stage + Number(p.phase !== 'fight')
  return cleared*3 - 2*(p.level-1) - p.arts.length
}
export function maxHealth(p?: Passage) { return 100 + (p ? (p.level-1)*6 : 0) }
export type CampAction = 'advance'|'level'|Arm|Art
export function atFire(p: Passage, action: CampAction): Passage {
  if (p.phase !== 'fire') return p
  const next = {...p, rev:p.rev+1}
  if (action === 'advance' && p.stage+1 < chapters.length) return {...next,stage:p.stage+1,phase:'fight'}
  if (action === 'level' && balance(p)>=2 && p.level<5) return {...next,level:p.level+1}
  if (action!==p.arms && unlockedArms(p).includes(action as Arm)) return {...next,arms:action as Arm}
  if (Object.hasOwn(arts,action) && !p.arts.includes(action as Art) && balance(p)>=1)
    return {...next,arts:[...p.arts,action as Art]}
  return p
}
export function finishStage(p: Passage, game: {kills:number;parries:number;elapsed:number}): Passage {
  if (p.phase !== 'fight') return p
  return {...p, phase:p.stage === chapters.length-1 ? 'clear':'fire', rev:p.rev+1,
    kills:p.kills+game.kills, parries:p.parries+game.parries, seconds:p.seconds+Math.round(game.elapsed)}
}
const saveKey = 'windtrace.passage.v1'
export function loadPassage(storage:BrowserStorage|undefined=availableStorage()): Passage|null {
  const value = parse(read(storage,saveKey))
  const p = value as unknown as Passage
  if (![p.stage,p.seed,p.level,p.kills,p.parries,p.seconds,p.rev].every(x=>Number.isSafeInteger(x)&&x>=0) ||
      !chapters[p.stage] || !['fight','fire','clear'].includes(p.phase) ||
      p.phase==='fire' && p.stage>=chapters.length-1 || p.phase==='clear' && p.stage!==chapters.length-1 ||
      (p.heir!==undefined && p.heir!=='chain') || !Object.hasOwn(arms,p.arms) || typeof p.arms!=='string' || p.level<1 || p.level>5 ||
      !Array.isArray(p.arts) || new Set(p.arts).size!==p.arts.length ||
      !p.arts.every(a=>typeof a==='string' && Object.hasOwn(arts,a)) || balance(p)<0) return null
  // Retain progress from saves made when the first fire offered every kit.
  return unlockedArms(p).includes(p.arms) ? p : {...p,arms:armRoad(p)[0]}
}
export function savePassage(next:Passage, previous:Passage|null, storage:BrowserStorage|undefined=availableStorage()) {
  const current=loadPassage(storage)
  if (current?.seed!==previous?.seed || current?.rev!==previous?.rev) return false
  return write(storage,saveKey,JSON.stringify(next))
}
export const passageUrl='./?journey=1'
export function enterPassage() {
  const previous=loadPassage()
  if (previous && previous.phase!=='clear') return location.assign(passageUrl)
  const start=newPassage(undefined,previous)
  if (savePassage(start,previous)) location.assign(passageUrl)
  else window.alert('无法保存闯关进度，请检查浏览器存储或刷新页面。')
}
