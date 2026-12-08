import { type PerspectiveCamera, Vector3 } from 'three'
import { clamp, TUNE } from '../core/config'
import { camps, journeyOrder } from '../game/field'
import type { Run } from '../game/run'
import type { EnemyBars, Settings } from '../flow/settings'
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
  private trial: HTMLElement
  private posture: HTMLElement
  private timing: HTMLElement
  private bossPosture: HTMLElement
  private region: HTMLElement
  private counter: HTMLElement
  private clock: HTMLElement
  private guidance: HTMLElement
  private direction: HTMLElement
  private heading = new Vector3()
  private zone: HTMLElement
  private zoneTitle: HTMLElement
  private zoneSubtitle: HTMLElement
  private hint: HTMLElement
  private prompt: HTMLElement
  private boss: HTMLElement
  private bossMeter = freshMeter(0)
  private enemies: EnemyHealth

  constructor(private root: HTMLElement) {
    root.innerHTML = `
      <div class="vital">
        <div class="vital-label"><span>生命</span><b data-life>100 / 100</b></div>
        <div class="life-line"><i></i><b></b></div>
        <div class="duel-posture" aria-label="主角架势"><i></i></div>
        <div class="trial-stats" hidden></div>
      </div>
      <div class="locale"><strong></strong><small><span data-count></span><time></time></small>
        <div class="wayfinder"><span data-waypoint></span><span class="wayfinder-arrow" aria-hidden="true">↑</span></div>
      </div>
      <div class="zone" aria-live="polite" hidden><i></i><strong></strong><em lang="en"></em><i></i></div>
      <div class="boss-line" hidden><span>草原剑士</span><div class="life-line"><i></i><b></b></div><div class="duel-posture" aria-label="剑士架势"><i></i></div></div>
      <div class="enemy-meters"></div>
      <div class="duel-timing" aria-live="polite" hidden></div>
      <div class="battle-hint">
        <div class="battle-copy"></div>
      </div>
      <div class="view-prompt"></div>
      <div class="lowlife"></div>`
    const element = (selector: string) => root.querySelector<HTMLElement>(selector)!
    this.life = element('.vital .life-line')
    this.lifeText = element('[data-life]')
    this.trial = element('.trial-stats')
    this.posture = element('.vital .duel-posture')
    this.timing = element('.duel-timing')
    this.bossPosture = element('.boss-line .duel-posture')
    this.region = element('.locale strong')
    this.counter = element('[data-count]')
    this.clock = element('.locale time')
    this.guidance = element('[data-waypoint]')
    this.direction = element('.wayfinder-arrow')
    this.zone = element('.zone')
    this.zoneTitle = element('.zone strong')
    this.zoneSubtitle = element('.zone em')
    this.hint = element('.battle-hint')
    this.prompt = element('.view-prompt')
    this.boss = element('.boss-line')
    this.enemies = new EnemyHealth(element('.enemy-meters'))
  }

  clear() {
    this.lastRun = undefined
    this.enemies.reset()
    this.boss.hidden = true
    this.zone.hidden = true
  }

  update(g: Run, camera: PerspectiveCamera, dt: number, entry: number, settings: Readonly<Settings>) {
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
    const danger = clamp01(1 - 4 * g.hp / TUNE.health)
    this.root.style.setProperty('--danger', (danger > 0 ? .09 + danger * .25 : 0).toFixed(3))
    this.root.classList.toggle('still', settings.reducedFlash)
    health(this.life, this.player, g.hp, TUNE.health, dt)
    this.lifeText.textContent = g.hp + ' / ' + TUNE.health
    this.posture.style.setProperty('--posture', String(g.defense.posture))
    this.posture.classList.toggle('broken', g.defense.broken > 0)
    this.timing.hidden = g.timingLeft <= 0
    if (!this.timing.hidden && this.timing.textContent !== g.timingText) this.timing.textContent = g.timingText
    this.markTrial(g)
    this.region.textContent = g.practice ? g.trial.lesson.name : g.area
    this.counter.textContent = g.map ? '探索测试' : g.practice ? g.trial.progress + ' / ' + g.trial.lesson.goal : '残敌 ' + g.remaining
    this.clock.textContent = seconds(g.elapsed)
    this.markZone(g, dt, entry)
    this.region.classList.toggle('announcement-visible',
      !this.zone.hidden && this.zoneTitle.textContent === this.region.textContent)
    this.markWayfinding(g, camera)
    this.markEnemies(g, camera, dt, settings.enemyBars)

    const previousView = this.eyeView
    this.eyeView = g.input.firstPerson
    this.bindings = previousView !== this.eyeView ? 2.2 : Math.max(0, this.bindings - dt)
    this.prompt.textContent = 'Tab / 中键  锁定    V  ' + (this.eyeView ? '第三人称' : '第一人称') + '    Esc  暂停'
    this.prompt.style.opacity = clamp01(this.bindings / .55).toFixed(2)
    const prompt = g.practice && g.trial.wait > 0 ? '<strong>通过</strong><span>进入下一阶</span>' :
      g.practice && g.trial.finished ? '<strong>剑意试炼完成</strong>' :
      g.sword.canCounter ? '<strong>精准防反</strong><span>左键 · ' + (g.finishTarget ? '处决' : '反击') + '</span>' :
      g.finishTarget ? '<strong>破势</strong><span>左键 · 处决</span>' :
      g.dodgeNotice > 0 ? '<strong>极限闪避</strong>' :
      g.guardFeedback && g.guardFeedbackTime > 0 ? '<strong class="guard-text">' + guardHints[g.guardFeedback] + '</strong>' :
      g.practice ? g.trial.lesson.help :
      g.openingPhase === 'followup' && g.elapsed < 10 ? '防反后按左键反击' :
        g.elapsed < 7.5 ? '刃光转白时轻点 ' +
          (settings.guardBinding === 'mouse' ? '右键' : settings.guardBinding === 'keyboard' ? 'Q' : 'Q 或右键') +
          ' 防反 · 按住架刀' : ''
    const recovery = g.rewardTime > 0 && g.rewardHealth >= 1
      ? '<span>+' + Math.floor(g.rewardHealth) + ' 生命</span>' : ''
    this.hint.style.setProperty('--counter', String(g.parryWindowProgress))
    this.hint.classList.toggle('counter-open', g.sword.canCounter)
    const message = (prompt || (recovery ? '<strong>' + (g.rewardFinish ? '绝杀' : '击破') + '</strong>' : '')) + recovery
    if (this.hint.dataset.message !== message) {
      this.hint.dataset.message = message
      this.hint.querySelector('.battle-copy')!.innerHTML = message
      this.hint.classList.toggle('show', !!message)
    }
  }

  private markTrial(g: Run) {
    this.trial.hidden = !g.practice
    if (!this.trial.hidden) {
      const accuracy = g.trialAccuracy === null ? '—' : g.trialAccuracy + '%'
      const trial = '连弹 ' + g.trialStreak + '　最佳 ' + g.trialBest + '　精准度 ' + accuracy
      if (this.trial.textContent !== trial) this.trial.textContent = trial
      this.trial.classList.toggle('milestone', g.trialGlow > 0)
    }
  }

  private markZone(g: Run, dt: number, entry: number) {
    if (entry < .92) {
      this.zone.hidden = true
      return
    }
    const name = g.practice ? g.trial.lesson.name : g.area
    if (this.nextZone !== name) {
      this.nextZone = name
      this.zoneWait = this.lastZone && !g.practice ? .39 : 0
    }
    this.zoneWait -= dt
    if (this.zoneWait <= 0 && this.lastZone !== this.nextZone) {
      this.lastZone = this.nextZone
      this.zoneTime = 2.4
      this.zoneTitle.textContent = this.lastZone
      this.zoneSubtitle.textContent = g.map ? g.map.subtitle ?? '' : g.practice ? g.trial.lesson.help : camps[g.region].subtitle
    }
    this.zoneTime = Math.max(0, this.zoneTime - dt)
    const fade = Math.min(clamp01((2.4 - this.zoneTime)/.32),
      clamp01((this.zoneTime - (g.practice ? 1.2 : 0))/.50))
    this.zone.hidden = fade === 0
    this.zone.style.opacity = fade.toFixed(3)
  }

  private markWayfinding(g: Run, camera: PerspectiveCamera) {
    const pos = g.physics.pos
    const next = journeyOrder.find(camp => g.enemies.some(e => e.camp === camp && e.hp > 0))
    const destination = next === undefined ? undefined : camps[next].center
    const label = next === undefined ? '' : camps[next].name
    this.guidance.parentElement!.hidden = g.practice || !destination
    if (g.practice || !destination) return

    const dx = destination[0] - pos.x, dz = destination[1] - pos.z
    const distance = Math.round(Math.hypot(dx, dz))
    const range = distance + ' m'
    const caption = next === g.region ? range : label + ' · ' + range
    if (this.guidance.textContent !== caption) this.guidance.textContent = caption
    const description = '前往' + label + '，' + distance + ' 米'
    if (this.guidance.getAttribute('aria-label') !== description) this.guidance.setAttribute('aria-label', description)
    camera.getWorldDirection(this.heading)
    const angle = Math.atan2(dx, -dz) - Math.atan2(this.heading.x, -this.heading.z)
    this.direction.style.transform = `rotate(${angle.toFixed(3)}rad)`
  }

  private markEnemies(g: Run, camera: PerspectiveCamera, dt: number, strategy: EnemyBars) {
    const boss = strategy === 'hidden' ? undefined : g.enemies.find(e => e.spec.rank === 'boss' && e.hp > 0 &&
      (e.alert || strategy === 'always' && e.pos.distanceToSquared(g.physics.pos) < 18 ** 2))
    this.boss.hidden = !boss
    if (boss) {
      health(this.boss.querySelector<HTMLElement>('.life-line')!, this.bossMeter, boss.hp, boss.spec.hp, dt)
      this.bossPosture.style.setProperty('--posture', String(boss.posture))
      this.bossPosture.classList.toggle('broken', boss.state === 'broken')
      this.boss.classList.toggle('locked', boss === g.lock.target)
    } else if (this.bossMeter.hp > 0) this.bossMeter = freshMeter(0)
    this.enemies.update(g, camera, dt, strategy, boss)
  }
}
