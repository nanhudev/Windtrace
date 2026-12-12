import type { JourneyResult, summarizeJourney } from '../flow/persistence'
import { totalFoes } from '../game/field'
import type { Session } from '../flow/session'
import { settingChoices, settingRanges, type ChoiceSetting, type RangeSetting, type Settings, type SwitchSetting } from '../flow/settings'


const gear =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="7"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/><circle cx="12" cy="12" r="2.5"/></svg>'
import { fireMarkup, passageLabel } from './fire'
import { armRoad, arms } from '../flow/passage'
const arrow = '<span class="arrow" aria-hidden="true">⟶</span>'
const backArrow = '<span class="arrow back-arrow" aria-hidden="true">←</span>'
const keys = [
  [['WASD', '移动'], ['鼠标 / V', '视角'], ['左键', '挥刀'], ['Q / 右键', '防反'], ['Shift', '风步']],
  [['空格', '跳跃'], ['Tab / 中键', '锁定'], ['R', '收拔刀'], ['Esc', '暂停']],
].map(group => `<div class="keys-group">${group.map(([key, label]) =>
  `<span><kbd>${key}</kbd>${label}</span>`).join('')}</div>`).join('')
export const settingsTabs = {
  video: { label: '画面与性能', keys: ['quality', 'resolutionScale', 'shadowQuality', 'cloudShadows', 'contactAO', 'autoResolution', 'vignette', 'showFps', 'reducedFlash'] },
  input: { label: '镜头与操控', keys: ['sensitivity', 'distance', 'fov', 'lookMode', 'invertY', 'shake', 'guardBinding'] },
  audio: { label: '音频', keys: ['volume', 'effectsVolume', 'ambienceVolume', 'uiVolume', 'muted'] },
  story: { label: '游戏与存档', keys: ['autoOpening', 'autoSheath', 'sheathSeconds', 'enemyBars'] },
} as const satisfies Record<string, { label: string; keys: readonly (keyof Settings)[] }>
export type SettingsTab = keyof typeof settingsTabs
export type MenuOverlay = 'clear-save' | undefined

const action = (id: string, label: string) =>
  `<button class="action" data-action="${id}">${label} ${arrow}</button>`
const backAction = (id: string, label: string) =>
  `<button class="action back-action" data-action="${id}">${backArrow} ${label}</button>`
const ghost = (id: string, label: string, disabled = false) =>
  `<button class="ghost" data-action="${id}" ${disabled ? 'disabled' : ''}>${label}</button>`
const box = (body: string, className = '') =>
  `<div class="scrim" aria-hidden="true"></div><section class="box ${className}" role="dialog" aria-modal="true" aria-labelledby="panel-heading">${body}</section>`

export function formatSetting(key: RangeSetting, v: number) {
  if (key === 'quality') return ['流畅', '标准', '精细', '电影'][Math.round(v)]
  if (key === 'shadowQuality') return ['低', '中', '高'][Math.round(v)]
  if (key === 'fov') return v + '°'
  if (key === 'distance') return v.toFixed(1) + ' m'
  if (key === 'sensitivity') return v.toFixed(2) + '×'
  return Math.round(v * 100) + '%'
}

export function rangeFill(key: RangeSetting, value: number) {
  const { min, max } = settingRanges[key]
  return ((value - min) / (max - min) * 100).toFixed(1) + '%'
}

function quickReference(guard: Settings['guardBinding']) {
  const parry = guard === 'mouse' ? '右键' : guard === 'keyboard' ? 'Q' : 'Q / 右键'
  const moves = [
    ['蓄力重斩', '按住左键', '首刀立即出手，持续按住后追加一次重斩。'],
    ['三段斩', '左键 ×3', '收招前接续左键。'],
    ['精准防反', parry, '刃光转白时轻点，近身自动接归风。试炼中用左键接反击。'],
    ['破势处决', '左键', '敌人架势崩溃后，靠近并追击。'],
    ['风步', 'Shift', '配合方向键突进，无方向时后撤。'],
    ['锁定', 'Tab / 中键', '锁定后用滚轮切换目标。'],
  ]
  return `<details class="quick-reference"><summary>招式与键位速查</summary><dl>
    ${moves.map(([name, key, hint]) => `<div><dt>${name} <kbd>${key}</kbd></dt><dd>${hint}</dd></div>`).join('')}
  </dl></details>`
}

function preferences(session: Session, tab: SettingsTab) {
  const o = session.settings
  const hasSave = !!(session.saves.checkpoint ?? session.saves.result)
  const slider = (key: RangeSetting, label: string) => {
    const { min, max, step } = settingRanges[key]
    const value = formatSetting(key, o[key])
    return `<label class="slider"><span>${label}</span><input type="range" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${o[key]}" style="--range-fill:${rangeFill(key, o[key])}" aria-valuetext="${value}"><output>${value}</output></label>`
  }
  const toggle = (key: SwitchSetting, label: string) =>
    `<label class="preference-toggle"><span>${label}</span><input type="checkbox" data-key="${key}" ${o[key] ? 'checked' : ''}></label>`
  const choice = (key: ChoiceSetting, label: string, options: readonly string[]) =>
    `<label class="preference-toggle"><span>${label}</span><select data-key="${key}" ${key === 'sheathSeconds' && !o.autoSheath ? 'disabled' : ''}>${settingChoices[key].map((value, i) =>
      `<option value="${value}" ${o[key] === value ? 'selected' : ''}>${options[i]}</option>`).join('')}</select></label>`
  const content = {
    video: () => slider('quality', '画面质量') + slider('resolutionScale', '分辨率缩放') +
      slider('shadowQuality', '阴影等级') + toggle('cloudShadows', '流动云影') +
      toggle('contactAO', '接触阴影 AO') + toggle('autoResolution', '动态分辨率') + slider('vignette', '胶片暗角') +
      toggle('showFps', '常驻帧率') + toggle('reducedFlash', '减弱闪白与震动') +
      '<button class="ghost" data-action="fullscreen"' + (document.fullscreenEnabled ? '' : ' disabled') + '>全屏</button>',
    input: () => slider('sensitivity', '鼠标灵敏度') + slider('distance', '第三人称镜头距离') +
      slider('fov', '视野角度') + choice('lookMode', '鼠标视角', ['指针锁定', '按住拖拽']) +
      toggle('invertY', '反转鼠标 Y 轴') + slider('shake', '镜头震动') +
      choice('guardBinding', '防反键位', ['右键与 Q', '仅右键', '仅 Q']) + quickReference(o.guardBinding),
    audio: () => slider('volume', '总音量') + slider('effectsVolume', '战斗音效') +
      slider('ambienceVolume', '环境风声') + slider('uiVolume', '界面与演出') +
      toggle('muted', '静音') +
      `<div class="preference-links">${ghost('preview-combat', '试听战斗')}${ghost('preview-ui', '试听界面')}</div>`,
    story: () => toggle('autoOpening', '首次旅程自动播放序章') +
      toggle('autoSheath', '脱战自动收刀') + choice('sheathSeconds', '收刀等待', ['4 秒', '7 秒', '10 秒']) +
      choice('enemyBars', '敌人血条', ['交战显示', '常显', '隐藏']) +
      `<div class="preference-links">${session.game.map ? '' : ghost('replay-opening', '重温序章') + ghost('clear-save', '清空存档', !hasSave)}</div>`,
  }
  return box(`
    <h2 id="panel-heading">设置</h2>
    <nav class="preference-tabs" role="tablist" aria-label="设置分类">
      ${Object.entries(settingsTabs).map(([id, item]) =>
        `<button id="settings-tab-${id}" role="tab" data-action="settings-tab" data-tab="${id}" aria-selected="${tab === id}" aria-controls="settings-content" tabindex="${tab === id ? '0' : '-1'}">${item.label}</button>`).join('')}
    </nav>
    <div class="preference-body" id="settings-content" role="tabpanel" aria-labelledby="settings-tab-${tab}">${content[tab]()}</div>
    <p class="settings-status" role="status">${session.canSaveSettings ? '' : '设置在当前标签页生效。'}</p>
    <div class="preference-actions">
      ${ghost('defaults', '恢复本页默认')}${ghost('cancel-settings', '取消')}${backAction('save-settings', '保存并返回')}
    </div>`, 'preference-box')
}

export function titleMarkup(saved: ReturnType<typeof summarizeJourney>, result: JourneyResult | null) {
  const detail = saved
    ? `已清剿 ${saved.kills}/${saved.total} · ${saved.region}`
    : result ? `上次旅途 · ${result.outcome === 'won' ? '通关' : '止步'} · ${result.kills} / ${totalFoes}` : ''
  return `
    <div class="title-shade"></div>
    <header class="mast">
      <span class="title-seal" aria-hidden="true">風</span>
      <button class="gear" data-action="settings">${gear}<span>设置</span></button>
    </header>
    <main class="title-block">
      <p class="overline"><i></i> 风息草原</p>
      <h1>风息之刃</h1>
      <div class="latin" lang="en">Blade of the Quiet Wind</div>
      <p class="story">故乡从地图上消失之后，风还记得那条路。</p>
      <div class="menu-actions">${action('passage',passageLabel())}${saved
        ? ghost('continue', '继续旅途') + ghost('start', '新启旅途')
        : ghost('start', '踏入草原')}</div>
      ${detail ? `<p class="journey-detail">${detail}</p>` : ''}
      <div class="title-secondary">${ghost('practice', '防反试炼')}${ghost('replay-opening', '重温序章')}</div>
    </main>
    <footer><div class="keys">${keys}</div></footer>`
}

export function menuMarkup(session: Session, tab: SettingsTab, overlay?: MenuOverlay) {
  const g = session.game
  const state = g.flow.state
  if (state.mode === 'opening' || state.mode === 'play') return ''
  if (session.camp && state.mode==='won') {
    const p=session.camp
    if (p.phase==='fire') return fireMarkup(p,session.campSaved)
    return box(`<h2 id="panel-heading">五境归风</h2>
      <p class="caption">终境所得　${arms[armRoad(p)[p.stage+1]][0]}　·　再闯时携此出发</p>
      <p class="caption">击败 ${p.kills}　精准防反 ${p.parries}　用时 ${Math.floor(p.seconds/60)} 分 ${p.seconds%60} 秒</p>
      <div class="menu-actions">${action('passage','再闯五境')}${ghost('title','回到标题')}</div>`)
  }
  if (session.camp && state.mode==='lost') return box(`
    <h2 id="panel-heading">${g.area} · 止步</h2>
    <p class="caption">本境击败 ${g.kills}　精准防反 ${g.parries}　已保留篝火修行</p>
    <div class="menu-actions">${action('retry','重试本境')}${ghost('title','回到标题')}</div>`)
  if (overlay === 'clear-save' && state.panel === 'settings') return box(`
    <h2 id="panel-heading">清空存档</h2>
    <p class="caption">将删除当前浏览器里的旅途进度与上次结算记录。清空后无法恢复。</p>
    <p class="settings-status" role="status"></p>
    <div class="menu-actions">${backAction('dismiss-overlay', '返回设置')}${ghost('confirm-clear', '确认清空')}</div>
  `, 'confirmation')
  if (state.panel === 'settings') return preferences(session, tab)
  if (state.panel === 'replace') return box(`
    <h2 id="panel-heading">新启旅途</h2>
    <p class="caption">踏入草原后，新旅途会覆盖当前存档。</p>
    <div class="menu-actions">${backAction('back', '返回')}${ghost('confirm-new', '确认开启新旅途')}</div>
  `, 'confirmation')
  if (state.mode === 'title' && g.map) return box(`
    <h2 id="panel-heading">${g.map.name}</h2>
    <p class="caption">${g.map.subtitle ?? ''}</p>
    <div class="stack">${action('start', '开始探索')}${ghost('settings', '设置')}</div>
  `)
  if (state.mode === 'title') return titleMarkup(session.getSaveSummary(), session.saves.result)
  if (state.mode === 'pause') {
    const status = session.saves.status
    const saveStatus = !g.practice && session.saves.checkpoint
      ? `<p class="caption save-status">${status === 'saved'
        ? '旅途已保存' : status === 'conflict' ? '另一标签页已更新存档。' : '旅途在当前标签页可继续。'}</p>`
      : ''
    return box(`
      <h2 id="panel-heading">风声暂歇</h2>
      <div class="stack">${action('resume', '继续挑战')}${ghost('settings', '设置')}
      ${ghost('title', '回到标题')}</div>
      ${saveStatus}`)
  }
  if (state.mode !== 'won' && state.mode !== 'lost') return ''
  const won = state.mode === 'won'
  const heading = g.practice ? won ? '试炼已成' : '再候刃光' : won ? '风又认得这条路' : '止步于风中'
  const caption = g.practice ? '风息古道仍在前方。' : won ? '断塔以北，三枚风标转向了远方。' : '古道还记得你的脚步。'
  const canStay = won && !g.practice && g.completed
  const rating = won ? g.practice ? '合格' : g.remaining > 0 ? '通关' : '全清' : '止步'
  const highlight = g.practice && g.trialBest >= 2 ? `一口气接住 ${g.trialBest} 次亮刃。`
    : g.counters > 0 ? '接刃之后仍有余势，反击已连上来招。'
    : g.parries > 0 ? '有一瞬等到了刃光转白。'
    : g.kills > 0 ? '已经为古道清出一段来路。'
    : '留意刃光由暖转白的那一瞬，再轻点防反。'
  const stat = (label: string, value: string | number) => `<div><dt>${label}</dt><dd>${value}</dd></div>`
  return box(`
    <div class="result-heading"><h2 id="panel-heading">${heading}</h2><span class="result-seal" aria-label="评级 ${rating}">${rating}</span></div>
    <p class="caption">${caption}</p>
    <dl class="result">
      ${g.practice ? stat('精准度', g.trialAccuracy === null ? '—' : g.trialAccuracy + '%')
        : stat('清剿', g.kills + ' / ' + g.fieldCount)}
      ${stat('精准防反', g.parries)}
      ${stat('耗时', Math.floor(g.elapsed / 60) + '′ ' + String(Math.floor(g.elapsed % 60)).padStart(2, '0') + '″')}
    </dl>
    <p class="round-highlight"><span>本局一笔</span>${highlight}</p>
    <div class="menu-actions">
      ${canStay ? action('continue-field', '留步望北') + ghost('retry', '再启新旅') : action('retry', g.practice ? '再练一次' : won ? '再启新旅' : '再走一次')}
      ${ghost('title', '回到标题')}
    </div>
  `, 'result-box' + (won ? ' won' : ' lost'))
}
