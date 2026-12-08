import type { PerspectiveCamera } from 'three'
import { damp } from '../core/config'
import { HUD } from './hud'
import { ChaseCamera } from '../render/camera'
import { Film } from '../render/film'
import { foes } from '../actors/enemy'
import { Session } from '../flow/session'
import type { RangeSetting } from '../flow/persistence'
import type { VolumeSetting } from '../game/audio'
import { formatSetting, menuMarkup, rangeFill, settingsTabs, type MenuOverlay, type SettingsTab } from './menu'

const volumeKeys = new Set<string>(['volume', 'effectsVolume', 'ambienceVolume', 'menuVolume'])
const focusable = 'button:not(:disabled), input:not(:disabled), select:not(:disabled)'

export class Interface {
  host = document.getElementById('ui')!
  hud = document.getElementById('hud')!
  debugBox = document.getElementById('debug')!
  private tab: SettingsTab = 'video'
  private overlay: MenuOverlay
  private readonly display = new HUD(this.hud)
  private hudTime = 0
  fps = 0
  p95 = 0

  constructor(
    private session: Session,
    public camera: ChaseCamera,
    public film: Film,
  ) {
    this.apply()
    const flow = this.game.flow
    this.host.addEventListener('click', (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>('[data-action]')
      if (!button || button.disabled) return
      if (!['start', 'confirm-new', 'continue', 'practice', 'resume', 'retry', 'continue-field', 'replay-opening'].includes(button.dataset.action ?? ''))
        this.game.sound.menuChime()
      switch (button.dataset.action) {
        case 'settings':
          this.tab = 'video'
          flow.panel('settings')
          break
        case 'settings-tab':
          if (button.dataset.tab && Object.hasOwn(settingsTabs, button.dataset.tab))
            this.openTab(button.dataset.tab as SettingsTab)
          break
        case 'defaults':
          this.session.preferences.restore(settingsTabs[this.tab].keys)
          this.apply()
          this.render('[data-action="defaults"]')
          break
        case 'save-settings':
        case 'cancel-settings':
          this.session.closeSettings(button.dataset.action === 'save-settings')
          break
        case 'clear-save':
          this.overlay = 'clear-save'
          this.render('[data-action="dismiss-overlay"]')
          break
        case 'confirm-clear':
          if (this.session.clearJourney()) {
            this.dismissOverlay()
            this.showStatus(this.session.saves.status === 'memory'
              ? '已清除当前标签页的记录。' : '旅途记录已清空。')
          } else this.showStatus('另一标签页更新了记录，请返回确认。')
          break
        case 'techniques':
          this.overlay = 'techniques'
          this.render('[data-action="inspect-technique"]')
          break
        case 'inspect-technique': {
          const open = button.getAttribute('aria-expanded') !== 'true'
          button.setAttribute('aria-expanded', String(open))
          this.host.querySelector<HTMLElement>('#technique-note')!.hidden = !open
          break
        }
        case 'dismiss-overlay':
          this.dismissOverlay()
          break
        case 'fullscreen':
          void this.fullscreen()
          break
        case 'back':
          flow.panel('home')
          break
        case 'start':
          this.session.newJourney()
          break
        case 'confirm-new':
          this.session.newJourney(true)
          break
        case 'continue':
          this.session.continueJourney()
          if (flow.state.mode === 'title') this.render()
          break
        case 'practice':
          this.session.practice()
          break
        case 'retry':
          this.session.retry()
          break
        case 'continue-field':
          this.session.continueField()
          break
        case 'replay-opening':
          this.session.replayOpening()
          break
        case 'resume':
          this.game.resume()
          break
        case 'title':
          this.session.title()
          break
      }
    })
    this.host.addEventListener('input', (event) => {
      const input = event.target
      if (!(input instanceof HTMLInputElement || input instanceof HTMLSelectElement) || !input.dataset.key) return
      const key = input.dataset.key
      const value = input instanceof HTMLSelectElement ? input.value
        : input.type === 'checkbox' ? input.checked : input.valueAsNumber
      this.session.updateSettings({ [key]: value })
      this.apply()
      const output = input.parentElement?.querySelector('output')
      if (output && typeof value === 'number') {
        const label = formatSetting(key as RangeSetting, value)
        output.textContent = label
        input.setAttribute('aria-valuetext', label)
        input.style.setProperty('--range-fill', rangeFill(key as RangeSetting, value))
      }
    })
    this.host.addEventListener('change', event => {
      const key = (event.target as HTMLElement).dataset.key
      if (key && volumeKeys.has(key)) this.game.sound.previewVolume(key as VolumeSetting)
      else this.game.sound.menuChime()
    })
    document.addEventListener('keydown', event => this.navigate(event))
    new ResizeObserver(() => {
      const clearance = this.debugBox.hidden ? 0 : this.debugBox.offsetHeight + 20
      this.hud.style.setProperty('--debug-clearance', clearance + 'px')
    }).observe(this.debugBox)
    document.addEventListener('fullscreenchange', () => this.reflectFullscreen())
    flow.subscribe((state, previous) => {
      this.overlay = undefined
      this.apply()
      if (state.mode === 'opening') this.render()
      else if (state.panel === 'settings')
        this.render(previous.mode === 'opening' ? '[data-action="replay-opening"]' : '[aria-selected="true"]')
      else if (state.panel === 'replace') this.render('[data-action="back"]')
      else if (state.mode === 'pause')
        this.render(previous.mode === 'pause' ? '[data-action="settings"]' : '[data-action="resume"]')
      else if (state.mode === 'title' && previous.mode === 'title' && previous.panel === 'settings')
        this.render('[data-action="settings"]')
      else this.render(state.mode !== 'play' ? '.action' : undefined)
    })
    this.game.input.onPause = () => this.game.pause()
    this.game.input.onZoom = (d) => {
      this.session.updateSettings({ distance: this.session.settings.distance + d })
      this.apply()
    }
    this.game.input.onDebug = () => {
      this.game.debug = !this.game.debug
      this.debugBox.hidden = !this.game.debug
    }
    this.render()
  }

  get game() {
    return this.session.game
  }

  private openTab(tab: SettingsTab) {
    this.tab = tab
    this.render('[aria-selected="true"]')
  }

  private showStatus(message: string) {
    const status = this.host.querySelector('.settings-status')
    if (status) status.textContent = message
  }

  private dismissOverlay() {
    const last = this.overlay
    this.overlay = undefined
    this.render(last === 'techniques' ? '[data-action="techniques"]'
      : this.session.saves.checkpoint || this.session.saves.result
        ? '[data-action="clear-save"]' : '[aria-selected="true"]')
  }

  private navigate(event: KeyboardEvent) {
    if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return
    const state = this.game.flow.state
    if (state.mode === 'opening' || state.mode === 'play') return
    const inSettings = state.panel === 'settings'
    if (event.code === 'Escape' && !event.repeat) {
      if (this.overlay) {
        this.game.sound.menuChime()
        this.dismissOverlay()
      } else if (inSettings) {
        this.game.sound.menuChime()
        this.session.closeSettings(false)
      } else if (state.panel === 'replace') this.game.flow.panel('home')
      else if (state.mode === 'pause') this.game.resume()
      return
    }
    if (!inSettings && !this.overlay && state.panel !== 'replace') return
    const target = document.activeElement
    const tab = target instanceof HTMLElement && target.dataset.tab
    const direction = event.code === 'ArrowLeft' || event.code === 'ArrowUp' ? -1 : 1
    const horizontal = event.code === 'ArrowLeft' || event.code === 'ArrowRight'
    if (tab && horizontal) {
      const tabs = Object.keys(settingsTabs) as SettingsTab[]
      event.preventDefault()
      this.game.sound.menuChime()
      this.openTab(tabs[(tabs.length + tabs.indexOf(this.tab) + direction) % tabs.length])
      return
    }
    if (target instanceof HTMLSelectElement && horizontal) {
      event.preventDefault()
      target.selectedIndex = (target.selectedIndex + direction + target.length) % target.length
      target.dispatchEvent(new Event('input', { bubbles: true }))
      target.dispatchEvent(new Event('change', { bubbles: true }))
      return
    }
    if (target instanceof HTMLInputElement && target.type === 'range' && horizontal) return
    if (!(event.code.startsWith('Arrow') || event.code === 'Tab')) return
    const controls = [...this.host.querySelectorAll<HTMLElement>(focusable)]
      .filter(control => control.tabIndex >= 0 && control.getClientRects().length > 0)
    if (!controls.length) return
    event.preventDefault()
    const current = controls.indexOf(target as HTMLElement)
    const step = event.code === 'Tab' ? (event.shiftKey ? -1 : 1) : direction
    controls[current < 0 ? 0 : (current + step + controls.length) % controls.length].focus()
    if (event.code !== 'Tab') this.game.sound.menuChime()
  }

  private apply() {
    const o = this.session.settings
    this.game.input.sensitivity = o.sensitivity
    this.game.input.invertY = o.invertY
    this.game.input.pointerMode = o.pointerMode
    this.game.hero.carry.autoSheath = o.autoSheath
    this.camera.distance = o.distance
    this.camera.fov = o.fov
    this.film.vignette = o.vignette
    this.game.sound.volume = o.volume
    this.game.sound.effectsVolume = o.effectsVolume
    this.game.sound.ambienceVolume = o.ambienceVolume
    this.game.sound.menuVolume = o.menuVolume
    this.game.sound.level()
    if (this.film.quality !== o.quality) this.film.setQuality(o.quality)
  }

  private reflectFullscreen() {
    const button = this.host.querySelector<HTMLButtonElement>('[data-action="fullscreen"]')
    if (!button) return
    const on = !!document.fullscreenElement
    button.textContent = on ? '退出全屏' : '全屏'
    button.setAttribute('aria-pressed', String(on))
  }

  private async fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      const status = this.host.querySelector('.settings-status')
      if (status) status.textContent = '浏览器未能切换全屏。'
    }
  }

  render(focus?: string) {
    const mode = this.game.mode
    this.hud.hidden = mode !== 'play'
    this.debugBox.hidden = !this.game.debug || mode !== 'play'
    this.host.className = 'mode-' + mode
    this.host.hidden = mode === 'play' || mode === 'opening'
    this.host.innerHTML = menuMarkup(this.session, this.tab, this.overlay)
    this.reflectFullscreen()
    if (focus) this.host.querySelector<HTMLElement>(focus)?.focus()
  }

  update(dt: number, active: PerspectiveCamera = this.camera.camera, entry = 1) {
    const g = this.game
    const state = g.flow.state
    if (state.mode === 'opening') this.film.blur = 0
    else {
      const menu = state.panel !== 'home' || state.mode === 'pause' || state.mode === 'won' || state.mode === 'lost'
      this.film.blur = damp(this.film.blur, state.panel === 'settings' ? 0.2 : menu ? 1 : 0, menu ? 7.5 : 11, dt)
    }
    this.display.update(g, active, dt, entry, this.session.settings)
    this.hudTime -= dt
    if (this.hudTime > 0) return
    this.hudTime = .07
    if (g.debug) {
      const s = g.sword
      this.debugBox.textContent =
        '帧率 ' +
        this.fps.toFixed(0) +
        ' FPS　P95 ' +
        this.p95.toFixed(1) +
        ' ms\n绘制 ' +
        this.film.lastDraws +
        '　△ ' +
        Math.round(this.film.lastTriangles / 1000) +
        'k\n动画 ' +
        g.hero.lastPose +
        '　' +
        g.hero.carry.state +
        (g.hero.carry.state === 'drawn' ? '　脱战 ' + g.hero.carry.quiet.toFixed(2) + ' / ' + (g.hero.carry.autoSheath ? g.hero.carry.autoSheath.toFixed(2) + 's' : '关闭') : '') +
        (s.iai && s.stage >= 0 ? '　居合' : '') +
        '　刀段 ' +
        (s.stage + 1) +
        '　有效帧 ' +
        s.active +
        '\n防反 ' +
        (s.guardLeft * 1000).toFixed(0) +
        ' / ' +
        (s.window * 1000).toFixed(0) +
        ' ms　冷却 ' +
        s.guardCD.toFixed(2) +
        '\n世界倍率 ' +
        (g.stop > 0 ? '0' : g.worldRate.toFixed(2)) +
        '　种子 ' +
        g.seed +
        '\n' +
        g.enemies
          .filter(
            (e) => e.alert && e.pos.distanceToSquared(g.physics.pos) < 26 * 26,
          )
          .map(
            (e) =>
              foes[e.kind].name +
              '  ' +
              e.state +
              ' ' +
              Math.round(e.phase * 100) +
              '%',
          )
          .join('\n')
    }
  }
}
