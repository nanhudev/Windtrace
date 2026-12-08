import type { Run } from '../game/run'
import { techniques, techniqueTune } from '../game/techniques'
import { windArtIds, windArts, windTune } from '../game/wind-arts'

export const countdownRing = `<svg class="countdown-ring" viewBox="0 0 40 40" aria-hidden="true">
  <circle class="countdown-track" cx="20" cy="20" r="16"/>
  <circle class="countdown-fill" cx="20" cy="20" r="16" pathLength="100" transform="rotate(-90 20 20)"/>
</svg>`

export function setRing(circle: SVGCircleElement, remaining: number, drain = false) {
  const next = ((drain ? -100 : 100) * (1 - Math.max(0, Math.min(1, remaining)))).toFixed(2)
  if (circle.getAttribute('stroke-dashoffset') !== next) circle.setAttribute('stroke-dashoffset', next)
}

const marks = {
  slash: 'M4 21C12 19 17 8 21 3c-1 7-5 14-11 17l6-1M4 16l7-5',
  pursuit: 'M4 18L21 4l-4 10-4 1m-9-3 6-5m-7 9 4-3m4 7 7-4',
  repulse: 'M19 5C7 0 2 11 8 16c5 4 13-1 9-6-3-3-7-1-7 2m-5 5c3 6 13 6 17-2',
  release: 'M4 20C13 17 17 8 21 3M9 21c5-2 10-5 12-10M3 14C10 12 13 8 16 3m-1 5 5 4',
} as const
const glyph = (key: keyof typeof marks) =>
  `<svg class="weapon-mark" viewBox="0 0 24 24" aria-hidden="true"><path d="${marks[key]}"/></svg>`

const slot = (action: string, label: string, key: string, mark: string) =>
  `<div class="weapon-slot" data-weapon="${action}" aria-label="${label}">
    ${countdownRing}${mark}<span class="weapon-time"></span><kbd>${key}</kbd>
  </div>`

export class WeaponHUD {
  private passives: HTMLElement
  private legacy: HTMLElement
  private energy: HTMLElement
  private energyText: HTMLElement
  private pips: HTMLElement[]
  private step: HTMLElement
  private stepRing: SVGCircleElement
  private slots
  private learned = ''
  private next = -Infinity

  constructor(root: HTMLElement) {
    root.innerHTML = `
      <div class="weapon-passives" hidden></div>
      <div class="weapon-energy" hidden></div>
      <div class="wind-meter" role="meter" aria-label="风息" aria-valuemin="0" aria-valuemax="${windTune.max}">
        <span>风息</span>
        <div class="wind-pips" aria-hidden="true"><span><i></i></span><span><i></i></span><span><i></i></span></div>
        <output></output>
      </div>
      <div class="weapon-slots">
        ${slot('step', '风步', 'Shift', '<span class="weapon-mark" aria-hidden="true">風</span>')}
        ${windArtIds.map(id => {
          const skill = windArts[id]
          return slot(id, skill.name, skill.keyLabel, glyph(skill.iconKey))
        }).join('')}
      </div>`
    this.passives = root.querySelector('.weapon-passives')!
    this.legacy = root.querySelector('.weapon-energy')!
    this.energy = root.querySelector('.wind-meter')!
    this.energyText = this.energy.querySelector('output')!
    this.pips = [...this.energy.querySelectorAll<HTMLElement>('.wind-pips i')]
    this.step = root.querySelector('[data-weapon="step"]')!
    this.stepRing = this.step.querySelector('.countdown-fill')!
    this.slots = windArtIds.map(id => {
      const frame = root.querySelector<HTMLElement>(`[data-weapon="${id}"]`)!
      return { frame, ring: frame.querySelector<SVGCircleElement>('.countdown-fill')!,
        note: frame.querySelector<HTMLElement>('.weapon-time')! }
    })
  }

  update(game: Run, dt: number) {
    this.next -= dt
    if (this.next > 0) return
    this.next = .045
    const state = game.windHud
    const energy = Math.floor(state.windEnergy)
    this.energy.setAttribute('aria-valuenow', String(energy))
    this.energyText.textContent = energy + '/' + windTune.max
    const full = state.windPips === this.pips.length
    this.energy.classList.toggle('full', full)
    const bounds = [0, windTune.floor, windTune.twoPips, windTune.max]
    this.pips.forEach((pip, i) => {
      const fill = Math.max(0, Math.min(1, (state.windEnergy - bounds[i]) / (bounds[i + 1] - bounds[i])))
      pip.style.transform = `scaleX(${fill.toFixed(3)})`
      pip.parentElement!.classList.toggle('charged', i < state.windPips)
    })
    const step = game.windStepCharge
    this.step.classList.toggle('recharging', step < 1)
    setRing(this.stepRing, step)

    state.skills.forEach((skill, i) => {
      const { frame, ring, note } = this.slots[i]
      const cooling = skill.unlocked && skill.cooldownRemaining > 0 && !skill.isParryEnhanced
      frame.classList.toggle('locked', !skill.unlocked)
      frame.classList.toggle('ready', skill.isReady)
      frame.classList.toggle('enhanced', skill.isParryEnhanced)
      frame.classList.toggle('release-ready', skill.id === 'release' && full && skill.isReady)
      frame.classList.toggle('recharging', cooling)
      const label = !skill.unlocked ? 'Lv.' + skill.unlockLevel : skill.isParryEnhanced ? '零耗' :
        cooling ? skill.cooldownRemaining.toFixed(1) + 's' : ''
      if (note.textContent !== label) note.textContent = label
      const accessible = label ? skill.name + ' · ' + label : skill.name + ' · ' + skill.costPips + ' 格风息'
      if (frame.getAttribute('aria-label') !== accessible) frame.setAttribute('aria-label', accessible)
      setRing(ring, skill.isParryEnhanced ? state.parryWindowProgress :
        skill.unlocked ? 1 - skill.cooldownRemaining / skill.cooldownMax : 0)
    })

    const known = game.growth.learned
    const names = game.growth.selections.join(',')
    if (names !== this.learned) {
      this.learned = names
      this.passives.hidden = !known.size
      this.passives.innerHTML = [...known].map(id => {
        const skill = techniques[id], rank = game.growth.rank(id)
        return `<span class="weapon-passive" data-style="${skill.style}" title="${skill.name} · ${skill.description}" aria-label="${skill.name} ${rank} 层">${skill.mark}${rank > 1 ? '<small>Ⅱ</small>' : ''}</span>`
      }).join('')
    }

    const sword = known.has('resonance')
    const stride = known.has('stride')
    this.legacy.hidden = !sword && !stride
    const gauge = (label: string, value: number, max: number) =>
      `<span class="weapon-gauge${value >= max ? ' charged' : ''}" aria-label="${label} ${value.toFixed(1)} / ${max}">
        <span>${label}</span><span class="weapon-gauge-track"><i style="width:${Math.min(100, value / max * 100).toFixed(0)}%"></i></span>
      </span>`
    const markup = (sword ? gauge('剑意', game.swordIntent, 2) : '') +
      (stride ? gauge('逐风', game.strideMeters, techniqueTune.strideDistance) : '')
    if (this.legacy.dataset.gauges !== markup) {
      this.legacy.dataset.gauges = markup
      this.legacy.innerHTML = markup
    }
  }
}
