import { closestCamp, camps, totalFoes } from '../game/field'
import type { Session } from '../flow/session'
import { settingRanges, type RangeSetting, type SwitchSetting } from '../flow/persistence'

const gear =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="7"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/><circle cx="12" cy="12" r="2.5"/></svg>'
const arrow = '<span class="arrow" aria-hidden="true">⟶</span>'
const guardKeys = '<kbd>Q</kbd> 或 <kbd>右键</kbd>'
const keys = `<span><kbd>WASD</kbd> 移动</span><span><kbd>鼠标</kbd> 自由视角</span><span><kbd>左键</kbd> 挥刀</span><span>${guardKeys} 防反</span><span><kbd>空格</kbd> 跳跃</span><span><kbd>Shift</kbd> 风步</span><span><kbd>R</kbd> 收刀拔刀</span>`
export const settingsTabs = { input: '操控', video: '画面', audio: '声音', story: '序章' }
export type SettingsTab = keyof typeof settingsTabs

const action = (id: string, label: string) =>
  `<button class="action" data-action="${id}">${label} ${arrow}</button>`
const ghost = (id: string, label: string) => `<button class="ghost" data-action="${id}">${label}</button>`
const box = (body: string, className = '') =>
  `<div class="scrim"></div><section class="box ${className}" role="dialog" aria-labelledby="panel-heading">${body}</section>`

export function formatSetting(key: RangeSetting, v: number) {
  if (key === 'quality') return ['流畅', '标准', '精细'][Math.round(v)]
  if (key === 'fov') return v + '°'
  if (key === 'distance') return v.toFixed(1) + ' m'
  if (key === 'sensitivity') return v.toFixed(2) + '×'
  return Math.round(v * 100) + '%'
}

function preferences(session: Session, tab: SettingsTab) {
  const o = session.settings
  const slider = (key: RangeSetting, label: string) => {
    const { min, max, step } = settingRanges[key]
    return `<label class="slider"><span>${label}</span><input type="range" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${o[key]}"><output>${formatSetting(key, o[key])}</output></label>`
  }
  const toggle = (key: SwitchSetting, label: string) =>
    `<label class="preference-toggle"><span>${label}</span><input type="checkbox" data-key="${key}" ${o[key] ? 'checked' : ''}></label>`
  const content = {
    input: () => slider('sensitivity', '鼠标灵敏度') + slider('distance', '第三人称镜头距离') +
      slider('fov', '视野角度') + toggle('invertY', '反转鼠标 Y 轴'),
    video: () => slider('quality', '画面质量') + slider('vignette', '胶片暗角') +
      toggle('reducedFlash', '减弱闪白与震动') +
      `<button class="ghost" data-action="fullscreen" ${document.fullscreenEnabled ? '' : 'disabled'}>全屏</button>`,
    audio: () => slider('volume', '总音量') + slider('effectsVolume', '战斗与演出音效') +
      slider('ambienceVolume', '环境风声'),
    story: () => toggle('autoOpening', '开场动画自动播放') +
      '<p class="caption">首次开启旅程时播放序章。</p>' + ghost('replay-opening', '重温序章'),
  }
  return box(`
    <h2 id="panel-heading">设置</h2>
    <nav class="preference-tabs" aria-label="设置分类">
      ${Object.entries(settingsTabs).map(([id, label]) =>
        `<button data-action="settings-tab" data-tab="${id}" aria-pressed="${tab === id}">${label}</button>`).join('')}
    </nav>
    <div class="preference-body">${content[tab]()}</div>
    <p class="settings-status" role="status">${session.canSaveSettings ? '' : '设置在当前标签页生效。'}</p>
    <div class="preference-actions">${action('back', '返回')}${ghost('defaults', '恢复默认设置')}</div>
  `, 'preference-box')
}

export function menuMarkup(session: Session, tab: SettingsTab) {
  const g = session.game
  const state = g.flow.state
  if (state.mode === 'opening' || state.mode === 'play') return ''
  if (state.panel === 'settings') return preferences(session, tab)
  if (state.panel === 'replace') return box(`
    <h2 id="panel-heading">开启新旅程</h2>
    <p class="caption">踏入草原后，新旅程会覆盖当前存档。</p>
    <div class="menu-actions">${action('confirm-new', '开启新旅程')}${ghost('back', '返回')}</div>
  `)
  if (state.mode === 'title') {
    const saved = session.saves.checkpoint
    const result = session.saves.result
    const detail = saved
      ? `${camps[closestCamp(...saved.position)].name}　击破 ${saved.foes.filter((hp) => hp === 0).length} / ${totalFoes}`
      : result ? `上次旅程　${result.outcome === 'won' ? '通关' : '止步'}　${result.kills} / ${totalFoes}` : ''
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
        <div class="menu-actions">${saved
          ? action('continue', '继续旅程') + ghost('start', '新旅程')
          : action('start', '踏入草原')}</div>
        ${detail ? `<p class="journey-detail">${detail}</p>` : ''}
        <div class="title-secondary">${ghost('practice', '防反试炼')}${ghost('replay-opening', '重温序章')}</div>
      </main>
      <footer><div class="keys">${keys}</div></footer>`
  }
  if (state.mode === 'pause') {
    const status = session.saves.status
    const saveStatus = !g.practice && session.saves.checkpoint
      ? `<p class="caption save-status">${status === 'saved'
        ? '旅程已保存' : status === 'conflict' ? '另一标签页已更新存档。' : '旅程在当前标签页可继续。'}</p>`
      : ''
    return box(`
      <h2 id="panel-heading">风声暂歇</h2>
      <div class="stack">${action('resume', '继续挑战')}${ghost('settings', '设置')}${ghost('title', '回到标题')}</div>
      ${saveStatus}`)
  }
  const won = state.mode === 'won'
  const heading = g.practice ? won ? '试炼已成' : '再候刃光' : won ? '风又认得这条路' : '止步于风中'
  const caption = g.practice ? '风息古道仍在前方。' : won ? '残塔的风幡落下，一条旧路重新显现。' : '古道还记得你的脚步。'
  const stat = (label: string, value: string | number) => `<span>${label}<b>${value}</b></span>`
  return box(`
    <h2 id="panel-heading">${heading}</h2><p class="caption">${caption}</p>
    <div class="result">
      ${stat('击破', g.kills + ' / ' + g.fieldCount)}
      ${g.practice ? '' : stat('最高等级', g.growth.level)}
      ${stat('精准防反', g.parries)}
      ${stat('用时', Math.floor(g.elapsed / 60) + '′ ' + Math.floor(g.elapsed % 60) + '″')}
    </div>
    <div class="menu-actions">${action('retry', g.practice ? '再练一次' : '再走一次')}${ghost('title', '回到标题')}</div>`
  )
}
