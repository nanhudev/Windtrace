import type { Passage } from '../flow/passage'
import { chapters } from '../flow/passage'
import type { EnemyKind } from '../actors/enemy'
import { foes } from '../actors/enemy'
import type { Run } from './run'
import { campAt, roadX, stride } from '../world/road-profile'

type Site = readonly [name:string, ...party:EnemyKind[]]
const routes: readonly (readonly Site[])[] = [
  [['古道南哨','roamer','roamer'],['无名碑坡','roamer','beast'],['断拱门','guardian','wisp'],['断塔风坛','duelist']],
  [['参道石阶','beast','roamer'],['杉林分岔','wisp','roamer'],['溪上古社','roamer','beast'],['拜殿前庭','duelist']],
  [['沙脊','wisp','beast'],['引水遗迹','roamer','roamer','wisp'],['圣山前哨','beast','guardian'],['裂谷圣山','guardian']],
  [['冻松坡','roamer','wisp'],['分岔路标','beast','beast'],['高脊风口','guardian','roamer'],['雪顶祭坛','duelist']],
  [['旧堤','roamer','wisp'],['干河桥列','beast','roamer','wisp'],['留影大阶','guardian','beast'],['白寂震心','duelist']],
]
export function encounters(p:Passage) {
  const route=routes[p.stage]
  return route.map(([label,...party],i)=>{
    const boss=i===route.length-1
    const roll=(Math.imul(p.seed+31*p.stage+113*i,1664525)>>>12)%7
    if (!boss && roll<3 && party.includes('roamer')) {
      const swap=party.lastIndexOf('roamer')
      party[swap]=party.includes('beast')?'roamer':'beast'
    }
    if (!boss && roll%2) party.reverse()
    const north=-p.stage*stride-[24,64,104,142][i]
    return {label,x:roadX(north),z:north,boss,party}
  })
}
export class Crossing {
  readonly sites
  readonly count
  index = -1
  private expected = 0
  private wait = 0
  get camp() { return campAt(this.profile.stage) }
  get cleared() { return this.index===this.sites.length }
  get current() { return this.sites[Math.min(this.sites.length-1,Math.max(this.index,0))] }
  constructor(readonly profile:Passage) {
    this.sites=encounters(profile)
    this.count=this.sites.reduce((n,s)=>n+s.party.length,0)
  }
  reset(game:Run) {
    if (this.profile.phase==='fire') { this.index=this.sites.length;game.fieldCount=0;return }
    this.index=-1
    this.expected=0
    this.wait=0
    game.fieldCount=this.count
    this.deploy(game)
  }
  private deploy(game:Run) {
    const site=this.sites[++this.index]
    const spots: number[][]=[]
    for (const [i,kind] of site.party.entries()) {
      const offset=(i-(site.party.length-1)/2)*3.7
      let x=site.x+offset, z=site.z+.65*(i%2)
      for (let j=0; j<600; j++) {
        const r=.44*Math.sqrt(j)
        const px=site.x+offset+Math.cos(2.39996*j)*r, pz=site.z+.65*(i%2)+Math.sin(2.39996*j)*r
        if (spots.some(([a,b])=>Math.hypot(a-px,b-pz)<2.1)) continue
        if (!game.physics.enemySpawn(px,pz,foes[kind].r)) continue
        x=px; z=pz; break
      }
      spots.push([x,z])
      const enemy=game.spawn(kind,x,z,-1,0, { stage:this.profile.stage, boss:site.boss?chapters[this.profile.stage].boss:'' })
      enemy.station(-1,0,game.physics.pos)
      enemy.face=Math.atan2(game.physics.pos.x-x,game.physics.pos.z-z)
      this.expected++
    }
  }
  tick(game:Run,h:number) {
    if (game.remaining===0 && game.completed && this.profile.stage<chapters.length-1) {
      this.index=this.sites.length
      const p=game.physics.pos, fire=this.camp
      if (game.physics.grounded && Math.hypot(p.x-fire.x,p.z-fire.z)<3.2) {
        game.hp=game.healthCap
        game.hero.carry.reset()
        game.hero.resetAction()
        game.flow.go('won')
      }
      return
    }
    if (game.kills===this.expected && this.index+1<this.sites.length) {
      this.wait+=h
      if (this.wait>.85) { this.wait=0; this.deploy(game) }
      return
    }
    const p=game.physics.pos
    if (game.enemies.some(e=>e.hp>0 && e.pos.distanceToSquared(p)<(this.current.boss?16:14)**2)) {
      for (const enemy of game.enemies) if (enemy.hp>0 && !enemy.alert) enemy.wake()
    }
  }
}
