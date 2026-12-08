import type { PerspectiveCamera } from 'three'
import { clamp, damp, TUNE } from '../core/config'
import { Run } from '../game/run'
import { ChaseCamera } from '../render/camera'
import { Film } from '../render/film'
import { foes } from '../actors/enemy'
import { HUD } from './hud'
const gear =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m10 3 4 0 .8 2.6 2.4 1.4 2.6-.5 2 3.5-1.9 2 .1 2.5 1.4 2-2 3.3-2.7-.4-2.1 1.2-.9 2.4h-3.6l-.9-2.4-2.4-1.4-2.4.5-1.9-3.3L4.1 14v-2.6L2.4 9.7l1.9-3.3 2.8.4 2.2-1.3Z" transform="translate(1 0) scale(.90)"/><circle cx="12" cy="12" r="3.2"/></svg>'
const arrow = '<span class="arrow" aria-hidden="true">⟶</span>'
const guardKeys = '<kbd>Q</kbd> 或 <kbd>右键</kbd>'
const keys = `<span><kbd>WASD</kbd> 移动</span><span><kbd>鼠标</kbd> 自由视角</span><span><kbd>左键</kbd> 挥刀</span><span>${guardKeys} 格挡</span><span><kbd>空格</kbd> 跳跃</span><span><kbd>Shift</kbd> 风步</span><span><kbd>R</kbd> 收拔刀</span>`
type Settings = {
  sensitivity: number
  distance: number
  fov: number
  vignette: number
  volume: number
  quality: number
}
const defaults: Settings = {
  sensitivity: 1,
  distance: 5.3,
  fov: TUNE.camera.fov,
  vignette: 0.23,
  volume: 0.72,
  quality: 1,
}
export class Interface {
  host = document.getElementById('ui')!
  hud = document.getElementById('hud')!
  debugBox = document.getElementById('debug')!
  settings = false
  options: Settings
  private readonly display = new HUD(this.hud)
  private hudTime = 0
  private lastMode = ''
  private leavingTitle = false
  fps = 0
  p95 = 0
  constructor(
    public game: Run,
    public camera: ChaseCamera,
    public film: Film,
  ) {
    this.options = { ...defaults }
    try {
      const data = JSON.parse(
        localStorage.getItem('windtrace.preferences.v1') || '{}',
      )
      for (const k of Object.keys(defaults) as (keyof Settings)[])
        if (Number.isFinite(data[k])) this.options[k] = data[k]
    } catch {}
    this.apply()
    this.host.addEventListener('click', (ev) => {
      const el = (ev.target as Element).closest<HTMLElement>('[data-action]')
      if (!el) return
      const op = el.dataset.action
      if (op === 'settings') {
        this.settings = true
        this.render()
      } else if (op === 'back') {
        this.settings = false
        this.render()
      } else if (op === 'start' || op === 'practice' || op === 'retry') {
        this.settings = false
        this.camera.reset()
        this.game.start(
          undefined,
          op === 'practice' || (op === 'retry' && this.game.practice),
        )
      } else if (op === 'resume') this.game.resume()
      else if (op === 'title') {
        this.game.title()
        this.settings = false
        this.render()
      }
    })
    this.host.addEventListener('input', (ev) => {
      const e = ev.target as HTMLInputElement
      if (!e.dataset.key) return
      const k = e.dataset.key as keyof Settings
      this.options[k] = +e.value
      this.apply()
      const out = e.parentElement?.querySelector('output')
      if (out) out.textContent = this.format(k, +e.value)
    })
    document.addEventListener('keydown', (e) => {
      if (e.repeat) return
      if (e.code === 'Escape' && this.settings) {
        this.settings = false
        this.render()
      } else if (
        e.code === 'Escape' &&
        this.game.mode === 'pause' &&
        !this.game.input.active &&
        !e.defaultPrevented
      )
        this.game.resume()
    })
    this.game.changed = () => this.render()
    this.game.input.onPause = () => this.game.pause()
    this.game.input.onZoom = (d) => {
      this.options.distance = clamp(this.options.distance + d, 3.4, 8)
      this.apply()
    }
    this.game.input.onDebug = () => {
      this.game.debug = !this.game.debug
      this.debugBox.hidden = !this.game.debug
    }
    this.render()
  }
  private apply() {
    const o = this.options
    o.sensitivity = clamp(o.sensitivity, 0.35, 2.2)
    o.distance = clamp(o.distance, 3.4, 8)
    o.fov = clamp(o.fov, 70, 90)
    o.vignette = clamp(o.vignette, 0, 0.5)
    o.volume = clamp(o.volume, 0, 1)
    o.quality = Math.round(clamp(o.quality, 0, 2))
    this.game.input.sensitivity = o.sensitivity
    this.camera.distance = o.distance
    this.camera.fov = o.fov
    this.film.vignette = o.vignette
    this.game.sound.volume = o.volume
    this.game.sound.level()
    if (this.film.quality !== o.quality) this.film.setQuality(o.quality)
    try {
      localStorage.setItem('windtrace.preferences.v1', JSON.stringify(o))
    } catch {}
  }
  private format(k: keyof Settings, v: number) {
    return k === 'quality'
      ? ['流畅', '标准', '精细'][Math.round(v)]
      : k === 'fov'
        ? v + '°'
        : k === 'distance'
          ? v.toFixed(1) + ' m'
          : k === 'sensitivity'
            ? v.toFixed(2) + '×'
            : Math.round(v * 100) + '%'
  }
  private controls() {
    const slider = (
      k: keyof Settings,
      label: string,
      min: number,
      max: number,
      step: number,
    ) =>
      '<label class="slider"><span>' +
      label +
      '</span><input type="range" data-key="' +
      k +
      '" min="' +
      min +
      '" max="' +
      max +
      '" step="' +
      step +
      '" value="' +
      this.options[k] +
      '"><output>' +
      this.format(k, this.options[k]) +
      '</output></label>'
    return (
      '<div class="scrim"></div><section class="box"><p class="overline" lang="en">Preferences</p><h2>设置</h2><div class="settings">' +
      slider('sensitivity', '鼠标灵敏度', 0.35, 2.2, 0.05) +
      slider('distance', '镜头距离', 3.4, 8, 0.1) +
      slider('fov', '视野角度', 70, 90, 1) +
      slider('vignette', '胶片暗角', 0, 0.5, 0.01) +
      slider('volume', '音量', 0, 1, 0.01) +
      slider('quality', '画面质量', 0, 2, 1) +
      '</div><button class="action" data-action="back">返回 ' +
      arrow +
      '</button></section>'
    )
  }
  render() {
    const g = this.game,
      m = g.mode
    const leaving = this.lastMode === 'title' && this.host.querySelector('.title-block') !== null
    this.lastMode = m
    this.hud.hidden = m !== 'play'
    this.host.className = 'mode-' + m
    this.host.hidden = m === 'play'
    this.leavingTitle = false
    if (m === 'play') {
      if (leaving) {
        this.leavingTitle = true
        this.host.hidden = false
        this.host.className = 'mode-title leaving-title'
        this.host.style.setProperty('--launch', '1')
      } else this.host.innerHTML = ''
      return
    }
    if (this.settings) {
      this.host.innerHTML = this.controls()
      return
    }
    if (m === 'title') {
      this.host.innerHTML =
        '<div class="title-shade"></div><header class="mast"><span class="title-seal" aria-hidden="true">風</span><button class="gear" data-action="settings">' +
        gear +
        '<span>设置</span></button></header><main class="title-block"><p class="overline"><i></i> 风息草原</p><h1>风息之刃</h1><div class="latin" lang="en">Blade of the Quiet Wind</div><p class="story">故乡从地图上消失之后，风还记得那条路。</p><div class="menu-actions"><button class="action" data-action="start">踏入草原 ' +
        arrow +
        '</button><button class="ghost" data-action="practice">防反试炼 <span>↗</span></button></div></main><footer><div class="keys">' +
        keys +
        '</div></footer>'
      return
    }
    let body = ''
    if (m === 'pause')
      body =
        '<p class="overline">PAUSED</p><h2>风声暂歇</h2><div class="stack"><button class="action" data-action="resume">继续挑战 ' +
        arrow +
        '</button><button class="ghost" data-action="settings">设置</button><button class="ghost" data-action="title">回到标题</button></div>'
    if (m === 'won' || m === 'lost') {
      const won = m === 'won',
        heading = g.practice
          ? won
            ? '试炼已成'
            : '再候刃光'
          : won
            ? '风又认得这条路'
            : '止步于风中'
      const stat = (name: string, value: string | number) =>
        '<span>' + name + '<b>' + value + '</b></span>'
      body =
        '<p class="overline">' +
        (g.practice
          ? 'PARRY PRACTICE'
          : won
            ? 'THE ROAD REMEMBERS'
            : 'THE WIND RETURNS') +
        '</p><h2>' +
        heading +
        '</h2>' +
        '<p class="caption">' +
        (g.practice
          ? '风息古道仍在前方。'
          : won
            ? '残塔的风幡落下，一条旧路重新显现。'
            : '古道还记得你的脚步。') +
        '</p><div class="result">' +
        stat('击破', g.kills + ' / ' + g.fieldCount) +
        (g.practice
          ? ''
          : stat('清剿', Math.round((100 * g.kills) / g.fieldCount) + '%') +
            stat('最高等级', g.growth.level)) +
        stat('精准防反', g.parries) +
        stat(
          '用时',
          Math.floor(g.elapsed / 60) + '′ ' + Math.floor(g.elapsed % 60) + '″',
        ) +
        '</div><div class="menu-actions"><button class="action" data-action="retry">' +
        (g.practice ? '再练一次' : '再走一次') +
        ' ' +
        arrow +
        '</button><button class="ghost" data-action="title">回到标题</button></div>'
    }
    this.host.innerHTML =
      '<div class="scrim"></div><section class="box">' + body + '</section>'
  }
  update(dt: number, active: PerspectiveCamera = this.camera.camera, entry = 1) {
    const g = this.game
    if (g.mode !== this.lastMode) this.render()
    const menu = this.settings || g.mode === 'pause' || g.mode === 'won' || g.mode === 'lost'
    this.film.blur = damp(this.film.blur, menu ? 1 : 0, menu ? 7.5 : 11, dt)
    if (this.leavingTitle) {
      this.host.style.setProperty('--launch', Math.max(0, 1 - entry * 2.7).toFixed(3))
      if (entry >= .39) {
        this.host.hidden = true
        this.host.innerHTML = ''
        this.leavingTitle = false
      }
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
