import type { PerspectiveCamera } from 'three'
import { HUD } from './hud'
import { ChaseCamera } from '../render/camera'
import { Film } from '../render/film'
import { foes } from '../actors/enemy'
import { Session } from '../flow/session'
import { isTechnique } from '../game/techniques'
import { settingRanges, type RangeSetting, type Settings } from '../flow/settings'
import { cloudUniforms } from '../world/clouds'
import type { World } from '../world/world'

import type { VolumeSetting } from '../game/audio'
import { formatSetting, menuMarkup, rangeFill, settingsTabs, type MenuOverlay, type SettingsTab } from './menu'

const volumeKeys = new Set<string>(['volume', 'effectsVolume', 'ambienceVolume', 'uiVolume'])
const focusable = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), summary'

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
    private world: World,
  ) {
    this.session.settingsManager.subscribe(() => this.apply())
    this.apply()
    const flow = this.game.flow
    this.host.addEventListener('click', (event) => {
      const target = event.target as Element
      if (target.closest('.quick-reference summary')) this.game.sound.menuChime()
      const button = target.closest<HTMLButtonElement>('[data-action]')
      if (!button || button.disabled) return
      if (!['start', 'confirm-new', 'continue', 'practice', 'resume', 'retry', 'continue-field', 'replay-opening', 'preview-combat', 'preview-ui'].includes(button.dataset.action ?? ''))
        this.game.sound.menuChime(button.dataset.action === 'save-settings' ? 'save' : 'tap')
      switch (button.dataset.action) {
        case 'settings':
          this.tab = 'video'
          this.session.openSettings()
          break
        case 'settings-tab':
          if (button.dataset.tab && Object.hasOwn(settingsTabs, button.dataset.tab))
            this.openTab(button.dataset.tab as SettingsTab)
          break
        case 'defaults':
          this.session.settingsManager.restoreDefaults(settingsTabs[this.tab].keys)
          this.render('[data-action="defaults"]')
          break
        case 'save-settings':
        case 'cancel-settings':
          this.session.closeSettings(button.dataset.action === 'save-settings')
          break
        case 'preview-combat':
          this.session.previewCombatSound()
          break
        case 'preview-ui':
          this.session.previewUiSound()
          break
        case 'clear-save':
          this.overlay = 'clear-save'
          this.render('[data-action="dismiss-overlay"]')
          break
        case 'confirm-clear':
          if (this.session.clearSave()) {
            this.dismissOverlay()
            this.showStatus('旅途记录已清空。')
          } else this.showStatus(this.session.saves.status === 'conflict'
            ? '另一标签页更新了存档，请返回确认。'
            : '已清除当前标签页的记录。浏览器未能清除本地存档。')
          break
        case 'techniques':
          this.overlay = 'techniques'
          this.render('[data-action="inspect-technique"], [data-action="dismiss-overlay"]')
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
          this.session.continueGame()
          if (flow.state.mode === 'title') this.render()
          break
        case 'practice':
          this.session.practice()
          break
        case 'retry':
          this.session.retry()
          break
        case 'continue-field':
          this.session.continueExploring()
          break
        case 'replay-opening':
          this.session.replayOpening()
          break
        case 'resume':
          this.game.resume()
          break
        case 'defer-insight':
          this.game.deferInsight()
          break
        case 'learn':
          if (isTechnique(button.dataset.technique) && this.session.chooseTechnique(button.dataset.technique) &&
              this.game.mode === 'insight') this.render('[data-action="learn"]')
          break
        case 'title':
          this.session.title()
          break
      }
    })
    this.host.addEventListener('pointerover', event => {
      if (event.pointerType !== 'mouse') return
      const target = (event.target as Element).closest('button:not(:disabled), summary')
      if (target && !(event.relatedTarget instanceof Node && target.contains(event.relatedTarget)))
        this.game.sound.menuChime('hover')
    })
    this.host.addEventListener('input', (event) => {
      const input = event.target
      if (!(input instanceof HTMLInputElement || input instanceof HTMLSelectElement) || !input.dataset.key) return
      const key = input.dataset.key as keyof Settings
      if (!Object.hasOwn(this.session.settings, key)) return
      const value = input instanceof HTMLSelectElement ? key === 'sheathSeconds' ? Number(input.value) : input.value
        : input.type === 'checkbox' ? input.checked : input.valueAsNumber
      this.session.settingsManager.preview({ [key]: value })
      this.reflectControls()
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
      if (state.mode === 'title' && previous.mode !== 'opening') this.display.clear()
      if (state.mode === 'opening') this.render()
      else if (state.mode === 'insight') this.render('[data-action="learn"]')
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
      this.session.settingsManager.update({ distance: this.session.settings.distance + d })
    }
    this.game.input.onDebug = () => {
      this.game.debug = !this.game.debug
      this.syncDebug()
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
    const inInsight = state.mode === 'insight'
    if (inInsight && !event.repeat && /^(Digit|Numpad)[123]$/.test(event.code)) {
      event.preventDefault()
      const id = this.game.insightChoices[Number(event.code.slice(-1)) - 1]
      if (id && this.session.chooseTechnique(id) && this.game.mode === 'insight')
        this.render('[data-action="learn"]')
      return
    }
    if (event.code === 'Escape' && !event.repeat) {
      if (inInsight) {
        event.preventDefault()
        this.game.deferInsight()
      } else if (this.overlay) {
        this.game.sound.menuChime()
        this.dismissOverlay()
      } else if (inSettings) {
        this.game.sound.menuChime()
        this.session.closeSettings(false)
      } else if (state.panel === 'replace') this.game.flow.panel('home')
      else if (state.mode === 'pause') this.game.resume()
      return
    }
    if (!inSettings && !inInsight && !this.overlay && state.panel !== 'replace') return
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
    this.game.input.setControls(o.lookMode, o.guardBinding)
    this.game.hero.carry.autoSheathAfter = o.autoSheath ? o.sheathSeconds : null
    this.camera.distance = o.distance
    this.camera.fov = o.fov
    this.film.vignette = o.vignette
    this.film.contactAO = o.contactAO
    this.film.autoResolution = o.autoResolution
    this.film.setResolutionScale(o.resolutionScale)
    this.world.setShadowQuality(o.shadowQuality)
    cloudUniforms.cloudShadows.value = o.cloudShadows
    this.game.sound.volume = o.volume
    this.game.sound.effectsVolume = o.effectsVolume
    this.game.sound.ambienceVolume = o.ambienceVolume
    this.game.sound.uiVolume = o.uiVolume
    this.game.sound.muted = o.muted
    this.game.sound.level()
    this.syncDebug()
  }

  private reflectControls() {
    const settings = this.session.settings
    const seconds = this.host.querySelector<HTMLSelectElement>('[data-key="sheathSeconds"]')
    if (seconds) seconds.disabled = !settings.autoSheath
    for (const control of this.host.querySelectorAll<HTMLInputElement>('input[data-key]')) {
      const key = control.dataset.key as keyof Settings
      if (control.type === 'checkbox') {
        control.checked = Boolean(settings[key])
        continue
      }
      if (!Object.hasOwn(settingRanges, key)) continue
      const name = key as RangeSetting
      const value = settings[name]
      control.valueAsNumber = value
      const label = formatSetting(name, value)
      const output = control.parentElement?.querySelector('output')
      if (output) output.textContent = label
      control.setAttribute('aria-valuetext', label)
      control.style.setProperty('--range-fill', rangeFill(name, value))
    }
  }

  private syncDebug() {
    const mode = this.game.mode
    this.debugBox.hidden = mode === 'opening' ||
      (!this.session.settings.showFps && (!this.game.debug || mode !== 'play'))
    this.hudTime = 0
    this.debugBox.textContent = this.debugBox.hidden ? '' : this.fps.toFixed(0) + ' FPS'
  }

  private frameDetails() {
    const { renderer, gpu, resolutionFactor, cpuFrame, cpuSimulation } = this.film
    const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize
    return '纹理 ' + renderer.info.memory.textures + ' · 几何 ' + renderer.info.memory.geometries +
      ' · Heap ' + (heap ? (heap / 1048576).toFixed(1) + ' MiB' : '—') +
      ' · DRS ' + (100 * resolutionFactor).toFixed(0) + '%\nCPU ' + cpuFrame.toFixed(1) +
      ' / 更新 ' + cpuSimulation.toFixed(1) + ' ms' +
      (gpu.supported ? ' · GPU 场景 ' + gpu.ms[0].toFixed(1) + ' / 后处理 ' + gpu.ms[1].toFixed(1) + ' ms' : ' · GPU —')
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
    this.syncDebug()
    this.host.className = 'mode-' + mode
    this.host.hidden = mode === 'play' || mode === 'opening'
    this.host.innerHTML = menuMarkup(this.session, this.tab, this.overlay)
    this.reflectFullscreen()
    if (focus) this.host.querySelector<HTMLElement>(focus)?.focus()
  }

  update(dt: number, active: PerspectiveCamera = this.camera.camera, entry = 1) {
    const g = this.game
    const state = g.flow.state
    this.display.update(g, active, dt, entry, this.session.settings)
    this.hudTime -= dt
    if (this.hudTime > 0) return
    this.hudTime = .07
    if (this.debugBox.hidden) return
    if (g.debug && state.mode === 'play') {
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
        'k\n' + this.frameDetails() + '\n动画 ' +
        g.hero.lastPose +
        '　' +
        g.hero.carry.state +
        (g.hero.carry.state === 'drawn' ? '　脱战 ' + g.hero.carry.quiet.toFixed(2) + ' / ' + (g.hero.carry.autoSheathAfter === null ? '手动' : g.hero.carry.autoSheathAfter.toFixed(2) + 's') : '') +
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
        '\n架势 ' + Math.round(g.defense.posture * 100) + '%　风息 ' + Math.floor(g.defense.wind) +
        '%　调息 ' + g.defense.charges + ' / 3' +
        '\n令牌　近战 ' + g.attackTokens.activeMelee + ' / 1　远程 ' + g.attackTokens.activeRanged + ' / 1' +
        (g.lock.target ? '　锁定 #' + g.lock.target.id : '') +
        (g.duelArena ? '　决斗圈' : '') +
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
              Math.round(e.phase * 100) + '%　架势 ' + Math.round(e.posture * 100) + '%' +
              (e.beat.danger && e.attackLive ? '　危' : e.ranged ? '　风矢' : ''),
          )
          .join('\n')
    } else this.debugBox.textContent = this.fps.toFixed(0) + ' FPS'
  }
}
