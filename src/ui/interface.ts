import type { PerspectiveCamera } from 'three'
import { damp } from '../core/config'
import { HUD } from './hud'
import { ChaseCamera } from '../render/camera'
import { Film } from '../render/film'
import { foes } from '../actors/enemy'
import { Session } from '../flow/session'
import type { RangeSetting } from '../flow/persistence'
import { formatSetting, menuMarkup, settingsTabs, type SettingsTab } from './menu'

export class Interface {
  host = document.getElementById('ui')!
  hud = document.getElementById('hud')!
  debugBox = document.getElementById('debug')!
  private tab: SettingsTab = 'input'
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
      if (!button) return
      switch (button.dataset.action) {
        case 'settings':
          this.tab = 'input'
          flow.panel('settings')
          break
        case 'settings-tab':
          if (button.dataset.tab && Object.hasOwn(settingsTabs, button.dataset.tab)) {
            this.tab = button.dataset.tab as SettingsTab
            this.render('[aria-pressed="true"][data-tab]')
          }
          break
        case 'defaults':
          this.session.resetSettings()
          this.apply()
          this.render('[data-action="defaults"]')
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
      const input = event.target as HTMLInputElement
      const key = input.dataset.key
      if (!key) return
      this.session.updateSettings({ [key]: input.type === 'checkbox' ? input.checked : input.valueAsNumber })
      this.apply()
      const out = input.parentElement?.querySelector('output')
      if (out) out.textContent = formatSetting(key as RangeSetting, input.valueAsNumber)
      const status = this.host.querySelector('.settings-status')
      if (status) status.textContent = this.session.canSaveSettings ? '' : '设置在当前标签页生效。'
    })
    document.addEventListener('keydown', (event) => {
      if (event.repeat || event.defaultPrevented || event.code !== 'Escape') return
      const state = flow.state
      if (state.mode === 'opening') return
      if (state.panel !== 'home') flow.panel('home')
      else if (state.mode === 'pause') this.game.resume()
    })
    document.addEventListener('fullscreenchange', () => this.reflectFullscreen())
    flow.subscribe((state, previous) => {
      if (state.mode === 'opening') this.render()
      else if (state.panel === 'settings')
        this.render(previous.mode === 'opening' ? '[data-action="replay-opening"]' : '[aria-pressed="true"][data-tab]')
      else if (state.panel === 'replace') this.render('[data-action="back"]')
      else if (state.mode === 'pause') this.render('[data-action="resume"]')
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

  private apply() {
    const o = this.session.settings
    this.game.input.sensitivity = o.sensitivity
    this.game.input.invertY = o.invertY
    this.camera.distance = o.distance
    this.camera.fov = o.fov
    this.film.vignette = o.vignette
    this.game.sound.volume = o.volume
    this.game.sound.effectsVolume = o.effectsVolume
    this.game.sound.ambienceVolume = o.ambienceVolume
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
    this.debugBox.hidden = !this.game.debug || mode === 'opening' || mode === 'title'
    this.host.className = 'mode-' + mode
    this.host.hidden = mode === 'play' || mode === 'opening'
    this.host.innerHTML = menuMarkup(this.session, this.tab)
    this.reflectFullscreen()
    if (focus) this.host.querySelector<HTMLElement>(focus)?.focus()
  }

  update(dt: number, active: PerspectiveCamera = this.camera.camera, entry = 1) {
    const g = this.game
    const state = g.flow.state
    if (state.mode === 'opening') this.film.blur = 0
    else {
      const menu = state.panel !== 'home' || state.mode === 'pause' || state.mode === 'won' || state.mode === 'lost'
      this.film.blur = damp(this.film.blur, menu ? 1 : 0, menu ? 7.5 : 11, dt)
    }
    this.display.update(g, active, dt, entry)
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
        (g.hero.carry.state === 'drawn' ? '　脱战 ' + g.hero.carry.quiet.toFixed(2) + ' / 7.00s' : '') +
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
