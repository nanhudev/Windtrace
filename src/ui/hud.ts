import { type PerspectiveCamera, Vector3 } from 'three'
import { clamp, TUNE } from '../core/config'
import { camps, journeyOrder } from '../game/field'
import { duelRules } from '../game/duel'
import type { Run } from '../game/run'
import type { EnemyBars, Settings } from '../flow/settings'
import { EnemyHealth, freshMeter, health } from './enemy-health'

const clamp01 = (value: number) => clamp(value, 0, 1)
const guardHints = {
  early: '格挡',
  blocked: '格挡',
  late: '失拍',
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
  private life: HTMLElement
  private lifeText: HTMLElement
  private posture: HTMLElement
  private breath: HTMLElement
  private bossPosture: HTMLElement
  private locale: HTMLElement
  private region: HTMLElement
  private counter: HTMLElement
  private guidance: HTMLElement
  private direction: HTMLElement
  private heading = new Vector3()
  private zone: HTMLElement
  private zoneTitle: HTMLElement
  private zoneSubtitle: HTMLElement
  private hint: HTMLElement
  private battleCopy: HTMLElement
  private battleAction: HTMLElement
  private parryClock: HTMLElement
  private parryRing: SVGCircleElement
  private boss: HTMLElement
  private bossMeter = freshMeter(0)
  private enemies: EnemyHealth

  constructor(private root: HTMLElement) {
    root.innerHTML = `
      <div class="vital">
        <div class="vital-label"><span>生命</span><b data-life></b></div>
        <div class="life-line" role="meter" aria-label="生命" aria-valuemin="0" aria-valuemax="${TUNE.health}"><i></i><b></b></div>
        <div class="vital-posture"><span aria-hidden="true">架势</span>
          <div class="duel-posture" role="meter" aria-label="主角架势" aria-valuemin="0" aria-valuemax="100"><i></i></div>
        </div>
        <div class="duel-breath"></div>
      </div>
      <div class="locale"><strong></strong><small data-count></small>
        <div class="wayfinder"><span data-waypoint></span><span class="wayfinder-arrow" aria-hidden="true">↑</span></div>
      </div>
      <div class="zone" aria-live="polite" hidden><i></i><strong></strong><em lang="en"></em><i></i></div>
      <div class="boss-line" hidden><span>草原剑士</span><div class="life-line"><i></i><b></b></div><div class="duel-posture" role="meter" aria-label="剑士架势" aria-valuemin="0" aria-valuemax="100"><i></i></div></div>
      <div class="enemy-meters"></div>
      <div class="battle-hint">
        <svg class="parry-clock" viewBox="0 0 40 40" aria-hidden="true" hidden>
          <circle class="countdown-track" cx="20" cy="20" r="16"/>
          <circle class="countdown-fill" cx="20" cy="20" r="16" pathLength="100" transform="rotate(-90 20 20)"/>
        </svg>
        <div class="battle-copy"><strong></strong><span></span></div>
      </div>
      <div class="lowlife"></div>`
    const element = (selector: string) => root.querySelector<HTMLElement>(selector)!
    this.life = element('.vital .life-line')
    this.lifeText = element('[data-life]')
    this.posture = element('.vital .duel-posture')
    this.breath = element('.duel-breath')
    this.bossPosture = element('.boss-line .duel-posture')
    this.locale = element('.locale')
    this.region = element('.locale strong')
    this.counter = element('[data-count]')
    this.guidance = element('[data-waypoint]')
    this.direction = element('.wayfinder-arrow')
    this.zone = element('.zone')
    this.zoneTitle = element('.zone strong')
    this.zoneSubtitle = element('.zone em')
    this.hint = element('.battle-hint')
    this.battleCopy = element('.battle-copy strong')
    this.battleAction = element('.battle-copy span')
    this.parryClock = element('.parry-clock')
    this.parryRing = this.parryClock.querySelector('.countdown-fill')!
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
    }
    this.lastTime = g.elapsed
    this.root.style.setProperty('--reveal', clamp01((entry - .42) / .58).toFixed(3))
    const danger = clamp01(1 - 4 * g.hp / TUNE.health)
    this.root.style.setProperty('--danger', (danger > 0 ? .09 + danger * .25 : 0).toFixed(3))
    this.root.classList.toggle('still', settings.reducedFlash)
    health(this.life, this.player, g.hp, TUNE.health, dt)
    this.life.setAttribute('aria-valuenow', String(g.hp))
    this.lifeText.textContent = g.hp + ' / ' + TUNE.health
    this.markPosture(this.posture, g.defense.posture, g.defense.broken > 0)
    this.breath.textContent = g.defense.breathing > 0
      ? '调息中 · ' + (Math.ceil(g.defense.breathing * 10) / 10).toFixed(1) + ' s'
      : '调息 ' + g.defense.charges + ' / ' + duelRules.maxBreaths
    this.breath.classList.toggle('charging', g.defense.breathing > 0)

    this.locale.hidden = !g.practice && g.fighting
    if (!this.locale.hidden) {
      this.region.textContent = g.practice ? g.trial.lesson.name : g.area
      this.counter.textContent = g.map ? '探索测试' : g.practice ? g.trial.progress + ' / ' + g.trial.lesson.goal : '残敌 ' + g.remaining
      this.markWayfinding(g, camera)
    }
    this.markZone(g, dt, entry)
    this.region.classList.toggle('announcement-visible',
      !this.zone.hidden && this.zoneTitle.textContent === this.region.textContent)

    const finish = g.finishTarget
    this.markEnemies(g, camera, dt, settings.enemyBars, finish)
    this.markFeedback(g, Boolean(finish))
  }

  private markPosture(node: HTMLElement, posture: number, broken: boolean) {
    node.style.setProperty('--posture', String(posture))
    node.setAttribute('aria-valuenow', String(Math.round(posture * 100)))
    node.classList.toggle('broken', broken)
  }

  private markFeedback(g: Run, canFinish: boolean) {
    const counter = g.sword.canCounter
    let label = '', action = ''
    let showRing = false
    if (g.defense.broken > 0) label = '架势崩溃'
    else if (g.practice && (g.trial.finished || g.trial.wait > 0)) label = g.trial.finished ? '试炼完成' : '通过'
    else if (counter) {
      label = '精准防反'
      action = canFinish ? '左键 · 处决' : '左键 · 反击'
      showRing = true
    } else if (canFinish) {
      label = '破势'
      action = '左键 · 处决'
    } else if (g.dodgeNotice > 0) label = '精准闪避'
    else if (g.guardFeedback && g.guardFeedbackTime > 0) label = guardHints[g.guardFeedback]

    if (this.battleCopy.textContent !== label) this.battleCopy.textContent = label
    if (this.battleAction.textContent !== action) this.battleAction.textContent = action
    this.battleAction.hidden = !action
    this.hint.classList.toggle('show', !!label)
    this.parryClock.toggleAttribute('hidden', !showRing)
    if (showRing) {
      const ringOffset = (-100 * (1 - clamp01(g.parryWindowProgress))).toFixed(2)
      if (this.parryRing.getAttribute('stroke-dashoffset') !== ringOffset)
        this.parryRing.setAttribute('stroke-dashoffset', ringOffset)
    }
  }

  private markZone(g: Run, dt: number, entry: number) {
    if (this.locale.hidden) this.zoneTime = 0
    if (entry < .92 || this.locale.hidden) {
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

  private markEnemies(g: Run, camera: PerspectiveCamera, dt: number, strategy: EnemyBars, finish: Run['finishTarget']) {
    const boss = strategy === 'hidden' ? undefined : g.enemies.find(e => e.spec.rank === 'boss' && e.hp > 0 &&
      (e.alert || strategy === 'always' && e.pos.distanceToSquared(g.physics.pos) < 18 ** 2))
    this.boss.hidden = !boss
    if (boss) {
      health(this.boss.querySelector<HTMLElement>('.life-line')!, this.bossMeter, boss.hp, boss.spec.hp, dt)
      this.markPosture(this.bossPosture, boss.posture, boss.state === 'broken')
      this.boss.classList.toggle('locked', boss === g.lock.target)
    } else if (this.bossMeter.hp > 0) this.bossMeter = freshMeter(0)
    this.enemies.update(g, camera, dt, strategy, boss, finish)
  }
}
