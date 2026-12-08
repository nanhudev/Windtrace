import type { CinematicFrame } from './director'
import '../ui/cinematic.css'

export class CinematicScreen {
  private root = document.createElement('div')
  private abort: AbortController | undefined
  private pressed = new Set<string>()
  private caption: HTMLElement
  private ink: HTMLElement
  private subtitleShade: HTMLElement
  private skip: HTMLButtonElement
  private progress: SVGCircleElement

  constructor() {
    this.root.className = 'cinematic'
    this.root.setAttribute('aria-label', '开场动画')
    this.root.innerHTML = `
      <div class="cinematic-matte top"></div><div class="cinematic-matte bottom"></div>
      <div class="cinematic-subtitle-shade" aria-hidden="true"></div>
      <div class="cinematic-ink"></div>
      <p class="cinematic-caption" aria-live="polite" hidden></p>
      <button class="cinematic-skip" type="button">
        <svg class="cinematic-progress" viewBox="0 0 24 24" aria-hidden="true">
          <circle class="ring-track" cx="12" cy="12" r="9.5"/>
          <circle class="ring-fill" cx="12" cy="12" r="9.5" pathLength="100" transform="rotate(-90 12 12)"/>
        </svg>
        <span>长按 <kbd>Space</kbd> 或 <kbd>Esc</kbd> 跳过</span>
      </button>`
    this.caption = this.root.querySelector('.cinematic-caption')!
    this.ink = this.root.querySelector('.cinematic-ink')!
    this.subtitleShade = this.root.querySelector('.cinematic-subtitle-shade')!
    this.skip = this.root.querySelector('button')!
    this.progress = this.root.querySelector<SVGCircleElement>('.ring-fill')!
  }

  get holding() {
    return this.pressed.size > 0
  }

  show() {
    this.hide()
    this.abort = new AbortController()
    const signal = this.abort.signal
    const key = (e: KeyboardEvent) => e.code === 'Space' || e.code === 'Escape'
    const clear = () => this.pressed.clear()
    window.addEventListener('keydown', (e) => {
      if (!key(e)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat) this.pressed.add(e.code)
    }, { capture: true, signal })
    window.addEventListener('keyup', (e) => {
      if (key(e)) this.pressed.delete(e.code)
    }, { capture: true, signal })
    window.addEventListener('blur', clear, { signal })
    document.addEventListener('visibilitychange', clear, { signal })
    this.skip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return
      this.skip.setPointerCapture(e.pointerId)
      this.pressed.add('pointer')
    }, { signal })
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
      this.skip.addEventListener(name, () => this.pressed.delete('pointer'), { signal })
    document.body.append(this.root)
    this.caption.hidden = true
    this.skip.hidden = false
  }

  draw(frame: CinematicFrame) {
    this.root.style.setProperty('--letterbox', String(frame.letterbox))
    this.root.dataset.shot = String(frame.shot + 1)
    this.ink.style.opacity = String(frame.ink)
    this.skip.hidden = frame.handoff
    this.progress.style.strokeDashoffset = String(100 - frame.hold * 100)
    this.subtitleShade.style.opacity = String(frame.caption && !frame.caption.chapter ? frame.caption.opacity : 0)
    this.caption.hidden = !frame.caption
    if (frame.caption) {
      if (this.caption.textContent !== frame.caption.text) this.caption.textContent = frame.caption.text
      this.caption.classList.toggle('chapter', frame.caption.chapter)
      this.caption.style.opacity = String(frame.caption.opacity)
      this.caption.style.setProperty('--caption-lift', (1 - frame.caption.opacity) * 11 + 'px')
    }
  }

  hide() {
    this.abort?.abort()
    this.abort = undefined
    this.pressed.clear()
    this.progress.style.removeProperty('stroke-dashoffset')
    this.root.style.removeProperty('--letterbox')
    this.subtitleShade.style.removeProperty('opacity')
    this.caption.replaceChildren()
    this.caption.hidden = true
    this.root.remove()
  }
}
