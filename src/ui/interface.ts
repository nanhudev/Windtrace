import { clamp } from '../core/config'
import { Run } from '../game/run'
import { ChaseCamera } from '../render/camera'
import { Film } from '../render/film'
import { foes } from '../actors/enemy'
const sigil =
  '<svg viewBox="0 0 44 40" aria-hidden="true"><path d="M2 31 32 3 19 24 8 32Zm13 2L40 9 29 28l-6 5Zm12 2 14-13-6 12Z" fill="currentColor"/></svg>'
const gear =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m10 3 4 0 .8 2.6 2.4 1.4 2.6-.5 2 3.5-1.9 2 .1 2.5 1.4 2-2 3.3-2.7-.4-2.1 1.2-.9 2.4h-3.6l-.9-2.4-2.4-1.4-2.4.5-1.9-3.3L4.1 14v-2.6L2.4 9.7l1.9-3.3 2.8.4 2.2-1.3Z" transform="translate(1 0) scale(.90)"/><circle cx="12" cy="12" r="3.2"/></svg>'
const arrow = '<span class="arrow" aria-hidden="true">⟶</span>'
const guardKeys = '<kbd>Q</kbd> 或 <kbd>右键</kbd>'
const keys = `<span><kbd>WASD</kbd> 移动</span><span><kbd>鼠标</kbd> 自由视角</span><span><kbd>左键</kbd> 挥刀</span><span>${guardKeys} 防反</span><span><kbd>空格</kbd> 跳跃</span><span><kbd>R</kbd> 收拔刀</span><span><kbd>E</kbd> 领悟</span>`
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
  fov: 75,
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
  private hudState = ''
  private hudTime = 0
  private lastMode = ''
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
      } else if (op === 'pick') {
        const card = this.game.choices[Number(el.dataset.n)]
        if (card) this.game.select(card.id)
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
      } else if (e.code === 'Escape' && this.game.mode === 'reward') {
        this.game.setMode('play')
      } else if (
        e.code === 'Escape' &&
        this.game.mode === 'pause' &&
        !this.game.input.active &&
        !e.defaultPrevented
      )
        this.game.resume()
      if (
        this.game.mode === 'reward' &&
        ['Digit1', 'Digit2', 'Digit3'].includes(e.code)
      ) {
        const c = this.game.choices[+e.code.slice(-1) - 1]
        if (c) this.game.select(c.id)
      }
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
    o.fov = clamp(o.fov, 75, 90)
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
      '<div class="scrim"></div><section class="box"><p class="overline">PREFERENCES</p><h2>设置</h2><div class="settings">' +
      slider('sensitivity', '鼠标灵敏度', 0.35, 2.2, 0.05) +
      slider('distance', '镜头距离', 3.4, 8, 0.1) +
      slider('fov', '视野角度', 75, 90, 1) +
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
    this.lastMode = m
    this.hud.hidden = m !== 'play'
    this.host.className = 'mode-' + m
    this.host.hidden = m === 'play'
    this.hudState = ''
    if (m === 'play') {
      this.host.innerHTML = ''
      return
    }
    if (this.settings) {
      this.host.innerHTML = this.controls()
      return
    }
    if (m === 'title') {
      this.host.innerHTML =
        '<div class="title-shade"></div><header class="mast"><div class="brand">' +
        sigil +
        '<b>WINDTRACE</b></div><button class="gear" data-action="settings">' +
        gear +
        '<span>设置</span></button></header><main class="title-block"><p class="overline"><i></i> 第一章 <b>/</b> 风息草原</p><h1>风息之刃</h1><div class="latin" lang="en">Blade of the Quiet Wind</div><p class="story">故乡从地图上消失之后，风还记得那条路。</p><div class="menu-actions"><button class="action" data-action="start">踏入草原 ' +
        arrow +
        '</button><button class="ghost" data-action="practice">防反试炼 <span>↗</span></button></div></main><footer><div class="keys">' +
        keys +
        '</div><span class="version">V 0.3.0</span></footer>'
      return
    }
    let body = ''
    if (m === 'pause')
      body =
        '<p class="overline">PAUSED</p><h2>风声暂歇</h2><div class="stack"><button class="action" data-action="resume">继续挑战 ' +
        arrow +
        '</button><button class="ghost" data-action="settings">设置</button><button class="ghost" data-action="title">回到标题</button></div>'
    if (m === 'reward') {
      const cards = g.choices
        .map(
          (c, j) =>
            '<button class="card" data-action="pick" data-n="' +
            j +
            '"><span class="glyph">' +
            c.sign +
            '</span><small>' +
            c.en +
            '</small><strong>' +
            c.name +
            '</strong><p>' +
            c.text +
            '</p><span class="pick">选择 <kbd>' +
            (j + 1) +
            '</kbd></span></button>',
        )
        .join('')
      body =
        '<p class="overline">WAYFARER’S GIFT</p><h2>择一式，继续前行</h2><p class="caption">风息等级 ' +
        g.growth.level +
        '　·　按 Esc 可稍后领悟。</p><div class="cards">' +
        cards +
        '</div>'
    }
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
      '<div class="scrim"></div><section class="box ' +
      (m === 'reward' ? 'wide' : '') +
      '">' +
      body +
      '</section>'
  }
  update(dt: number) {
    const g = this.game
    if (g.mode !== this.lastMode) this.render()
    this.hudTime -= dt
    if (this.hudTime > 0) return
    this.hudTime = 0.07
    if (g.mode === 'play') {
      const alive = g.enemies.filter((e) => e.state !== 'dead'),
        elite = alive.find((e) => e.kind === 'duelist' && e.alert),
        msg =
          g.guardFX > 0.05
            ? '<strong class="counter-text">精准防反</strong><span>左键反击</span>'
            : g.practice
              ? `<span>金圈收拢时准备，白闪后临近命中按 ${guardKeys}</span>`
              : g.growth.pending
                ? '<span>风息圆满　<kbd>E</kbd> / <kbd>Tab</kbd> 领悟一式</span>'
                : g.kills === 0 && g.elapsed < 8
                  ? `<span><kbd>左键</kbd> 连斩　 ${guardKeys} 精准防反</span>`
                  : g.strideReady
                    ? '<span>逐风已就绪</span>'
                    : ''
      const html =
        '<div class="health"><div class="crest">' +
        sigil +
        '</div><div><div class="hp-name">生命 <b>' +
        g.hp +
        ' <em>/ 100</em></b></div><div class="bar"><i style="width:' +
        g.hp +
        '%"></i></div>' +
        (g.practice
          ? ''
          : '<div class="xp-track"><i style="width:' +
            (g.growth.next ? (100 * g.growth.xp) / g.growth.next : 100) +
            '%"></i></div><small class="experience">Lv. ' +
            g.growth.level +
            '　' +
            (g.growth.next
              ? g.growth.xp + ' / ' + g.growth.next + ' XP'
              : '圆满') +
            (g.xpNotice > 0 ? '　+' + g.lastXP + ' XP' : '') +
            '</small>') +
        '</div></div><div class="wave"><small>' +
        (g.practice ? 'PARRY PRACTICE' : 'WINDSWEPT MEADOW') +
        '</small><strong>' +
        g.area +
        '</strong><span>残敌 ' +
        g.remaining +
        '</span></div>' +
        (elite
          ? '<div class="elite"><span>草原剑士</span><div class="bar"><i style="width:' +
            (100 * elite.hp) / elite.spec.hp +
            '%"></i></div></div>'
          : '') +
        '<div class="hint">' +
        msg +
        '</div><span class="pausehint">ESC　暂停</span>'
      if (html !== this.hudState) {
        this.hud.innerHTML = html
        this.hudState = html
      }
    }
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
        (g.hero.carry.state==='drawn' ? '　脱战 '+g.hero.carry.quiet.toFixed(2)+' / 7.00s' : '') +
        (s.iai && s.stage>=0?'　居合':'') +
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
        (g.stop > 0 ? '0' : g.slow > 0 ? '0.27' : '1.00') +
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
