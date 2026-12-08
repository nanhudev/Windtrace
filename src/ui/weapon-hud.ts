import type { Run } from '../game/run'
import { techniques, techniqueTune } from '../game/techniques'

export const countdownRing = `<svg class="countdown-ring" viewBox="0 0 40 40" aria-hidden="true">
  <circle class="countdown-track" cx="20" cy="20" r="16"/>
  <circle class="countdown-fill" cx="20" cy="20" r="16" pathLength="100" transform="rotate(-90 20 20)"/>
</svg>`

export function setRing(circle: SVGCircleElement, remaining: number, drain = false) {
  const next = ((drain ? -100 : 100) * (1 - Math.max(0, Math.min(1, remaining)))).toFixed(2)
  if (circle.getAttribute('stroke-dashoffset') !== next) circle.setAttribute('stroke-dashoffset', next)
}

const slot = (action: string, label: string, key: string, mark: string) =>
  `<div class="weapon-slot" data-weapon="${action}" aria-label="${label}" title="${label}">
    ${countdownRing}<span class="weapon-mark" aria-hidden="true">${mark}</span><kbd>${key}</kbd>
  </div>`

export class WeaponHUD {
  private passives: HTMLElement
  private energy: HTMLElement
  private step: HTMLElement
  private stepRing: SVGCircleElement
  private slash: HTMLElement
  private learned = ''

  constructor(root: HTMLElement) {
    root.innerHTML = `
      <div class="weapon-energy" hidden></div>
      <div class="weapon-slots">
        <div class="weapon-passives"></div>
        ${slot('step', '风步', 'Shift', '風')}
        ${slot('slash', '弹反大斜斩', 'E', '斩')}
      </div>`
    this.passives = root.querySelector('.weapon-passives')!
    this.energy = root.querySelector('.weapon-energy')!
    this.step = root.querySelector('[data-weapon="step"]')!
    this.slash = root.querySelector('[data-weapon="slash"]')!
    this.stepRing = this.step.querySelector('.countdown-fill')!
  }

  update(game: Run) {
    const charge = game.windStepCharge
    this.step.classList.toggle('recharging', charge < 1)
    setRing(this.stepRing, charge)
    this.slash.hidden = !game.learnedWindSlash
    this.slash.classList.toggle('ready', game.canWindSlash)

    const known = game.growth.learned
    const names = [...known].join(',')
    if (names !== this.learned) {
      this.learned = names
      this.passives.innerHTML = [...known].map(id => {
        const skill = techniques[id]
        return `<span class="weapon-passive" data-style="${skill.style}" title="${skill.name} · ${skill.description}" aria-label="${skill.name}">${skill.mark}</span>`
      }).join('')
    }

    const sword = known.has('resonance')
    const stride = known.has('stride')
    this.energy.hidden = !sword && !stride
    const gauges = (label: string, value: number, max: number) =>
      `<span class="weapon-gauge${value >= max ? ' charged' : ''}" aria-label="${label} ${value.toFixed(1)} / ${max}">
        <span>${label}</span><span class="weapon-gauge-track"><i style="width:${Math.min(100, value / max * 100).toFixed(0)}%"></i></span>
      </span>`
    const markup = (sword ? gauges('剑意', game.swordIntent, 2) : '') +
      (stride ? gauges('逐风', game.strideMeters, techniqueTune.strideDistance) : '')
    if (this.energy.dataset.gauges !== markup) {
      this.energy.dataset.gauges = markup
      this.energy.innerHTML = markup
    }
  }
}
