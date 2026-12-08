import type { PerspectiveCamera } from 'three'
import { clamp, TUNE } from '../core/config'
import { camps } from '../game/field'
import type { Run } from '../game/run'
import { EnemyHealth, freshMeter, health } from './enemy-health'

const clamp01 = (value: number) => clamp(value, 0, 1)
const seconds = (time: number) => String(Math.floor(time / 60)).padStart(2,'0') + ':' +
  String(Math.floor(time % 60)).padStart(2,'0')


const guardHints = {
  early: '挡住了。等刃光转白再轻点',
  blocked: '格挡',
  late: '晚了一拍。刃光转白时出手',
  perfect: '精准防反',
}

export class HUD {
  private player = freshMeter(TUNE.health)
  private lastRun?: number
  private lastTime = -1
  private lastZone = ''
  private nextZone = ''
  private zoneWait = 0
  private zoneTime = 0
  private bindings = 0
  private eyeView = false
  private life: HTMLElement
  private lifeText: HTMLElement
  private growth: HTMLElement
  private level: HTMLElement
  private region: HTMLElement
  private counter: HTMLElement
  private clock: HTMLElement
  private zone: HTMLElement
  private zoneTitle: HTMLElement
  private zoneSubtitle: HTMLElement
  private hint: HTMLElement
  private prompt: HTMLElement
  private seal: HTMLElement
  private boss: HTMLElement
  private bossMeter = freshMeter(0)
  private enemies: EnemyHealth

  constructor(private root: HTMLElement) {
    root.innerHTML = `
      <div class="vital">
        <div class="vital-label"><span>生命</span><b data-life>100 / 100</b></div>
        <div class="life-line"><i></i><b></b></div>
        <div class="growth"><i></i><small data-level></small></div>
      </div>
      <div class="locale"><strong></strong><small><span data-count></span><time></time></small></div>
      <div class="zone" aria-live="polite"><i></i><strong></strong><em lang="en"></em><i></i></div>
      <div class="boss-line" hidden><span>草原剑士</span><div class="life-line"><i></i><b></b></div></div>
      <div class="enemy-meters"></div>
      <div class="battle-hint"></div>
      <div class="view-prompt"></div>
      <div class="wind-seal" aria-label="E 弹反斜斩" hidden><span>风</span><kbd>E</kbd></div>
      <div class="lowlife"></div>`
    const element = (selector: string) => root.querySelector<HTMLElement>(selector)!
    this.life = element('.vital .life-line')
    this.lifeText = element('[data-life]')
    this.growth = element('.growth')
    this.level = element('[data-level]')
    this.region = element('.locale strong')
    this.counter = element('[data-count]')
    this.clock = element('.locale time')
    this.zone = element('.zone')
    this.zoneTitle = element('.zone strong')
    this.zoneSubtitle = element('.zone em')
    this.hint = element('.battle-hint')
    this.prompt = element('.view-prompt')
    this.seal = element('.wind-seal')
    this.boss = element('.boss-line')
    this.enemies = new EnemyHealth(element('.enemy-meters'))
  }

  update(g: Run, camera: PerspectiveCamera, dt: number, entry: number) {
    if (g.mode !== 'play') return
    if (this.lastRun !== g.seed || this.lastTime > g.elapsed) {
      this.player = freshMeter(g.hp)
      this.enemies.reset()
      this.lastRun = g.seed
      this.lastZone = this.nextZone = ''
      this.zoneWait = this.zoneTime = 0
      this.bindings = 6
      this.eyeView = g.input.firstPerson
    }
    this.lastTime = g.elapsed
    this.root.style.setProperty('--reveal', clamp01((entry - .42) / .58).toFixed(3))
    const danger = clamp01((25 - g.hp) / 25)
    this.root.style.setProperty('--danger', (danger * (.47 + .15 * Math.sin(g.elapsed * 3.2))).toFixed(3))
    health(this.life, this.player, g.hp, TUNE.health, dt)
    this.lifeText.textContent = g.hp + ' / ' + TUNE.health
    this.growth.hidden = g.practice
    const growth = g.growth
    this.growth.style.setProperty('--xp', (growth.next ? growth.xp / growth.next * 100 : 100) + '%')
    this.growth.classList.toggle('receiving', g.xpNotice > 0)
    this.level.textContent = 'Lv. ' + growth.level + '    ' +
      (growth.next ? growth.xp + ' / ' + growth.next + ' XP' : '圆满') +
      (g.xpNotice > 0 ? '   +' + g.lastXP : '')
    this.region.textContent = g.area
    this.counter.textContent = '残敌 ' + g.remaining
    this.clock.textContent = seconds(g.elapsed)
    this.markZone(g, dt, entry)
    this.markEnemies(g, camera, dt)

    const previousView = this.eyeView
    this.eyeView = g.input.firstPerson
    this.bindings = previousView !== this.eyeView ? 2.2 : Math.max(0, this.bindings - dt)
    this.prompt.textContent = 'V  ' + (this.eyeView ? '切至第三人称' : '切至第一人称') + '    Esc  暂停'
    this.prompt.style.opacity = clamp01(this.bindings / .55).toFixed(2)
    this.seal.hidden = !g.learnedWindSlash
    this.seal.classList.toggle('ready', g.canWindSlash)
    const message = g.sword.canCounter ? '<strong>精准防反</strong><span>左键 · 反击</span>' +
      (g.canWindSlash ? '<span>E · 大斜斩</span>' : '') :
      g.windSlashNotice > 0 ? '<strong class="wind-slash-text">' +
        (g.windSlashExecuted ? '斩杀' : '斜斩命中') + '</strong><span>−' +
        Math.round(g.windSlashDamage) + ' HP</span>' :
          g.dodgeNotice > 0 ? '<strong>极限闪避</strong>' :
          g.guardFeedback && g.guardFeedbackTime > 0 ? '<strong class="guard-text">' + guardHints[g.guardFeedback] + '</strong>' :
          g.openingPhase === 'followup' && g.elapsed < 10 ? '防反后按左键反击，或按 E 大斜斩' :
            g.elapsed < 7.5 ? '刃光转白时轻点 Q 或右键防反 · 按住架刀' : ''
    if (this.hint.dataset.message !== message) {
      this.hint.dataset.message = message
      this.hint.innerHTML = message
      this.hint.classList.toggle('show', !!message)
    }
  }

  private markZone(g: Run, dt: number, entry: number) {
    if (entry < .92) {
      this.zone.style.opacity = '0'
      return
    }
    if (this.nextZone !== g.area) {
      this.nextZone = g.area
      this.zoneWait = this.lastZone ? .39 : 0
    }
    this.zoneWait -= dt
    if (this.zoneWait <= 0 && this.lastZone !== this.nextZone) {
      this.lastZone = this.nextZone
      this.zoneTime = 2.4
      this.zoneTitle.textContent = this.lastZone
      this.zoneSubtitle.textContent = g.practice ? 'The Parry Trial' : camps[g.region].subtitle
    }
    this.zoneTime = Math.max(0, this.zoneTime - dt)
    const fade = Math.min(clamp01((2.4 - this.zoneTime)/.36), clamp01(this.zoneTime/.63))
    this.zone.style.opacity = fade.toFixed(3)
  }

  private markEnemies(g: Run, camera: PerspectiveCamera, dt: number) {
    const keep = new Set<number>()
    const boss = g.enemies.find(e => e.spec.rank === 'boss' && e.alert)
    this.boss.hidden = !boss
    if (boss) health(this.boss.querySelector<HTMLElement>('.life-line')!, this.bossMeter, boss.hp, boss.spec.hp, dt)
    else this.bossMeter = freshMeter(0)
    this.enemies.update(g, camera, dt)
  }
}
