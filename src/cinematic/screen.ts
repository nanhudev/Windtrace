import type { CinematicFrame } from './director'
import '../ui/cinematic.css'

export class CinematicScreen {
  private root = document.createElement('div')
  private abort: AbortController | undefined
  private pressed = new Set<string>()
  private caption: HTMLElement
  private ink: HTMLElement
  private skip: HTMLButtonElement
  private progress: HTMLElement

  constructor() {
    this.root.className = 'cinematic'
    this.root.setAttribute('aria-label', '开场动画')
    this.root.innerHTML = `
      <div class="cinematic-matte top"></div><div class="cinematic-matte bottom"></div>
      <div class="cinematic-ink"></div>
      <p class="cinematic-caption" aria-live="polite" hidden></p>
      <button class="cinematic-skip" type="button">
        <span class="cinematic-progress" aria-hidden="true"></span>
        <span>长按 <kbd>Space</kbd> 或 <kbd>Esc</kbd> 跳过</span>
      </button>`
    this.caption = this.root.querySelector('.cinematic-caption')!
    this.ink = this.root.querySelector('.cinematic-ink')!
    this.skip = this.root.querySelector('button')!
    this.progress = this.root.querySelector('.cinematic-progress')!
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
    this.progress.style.setProperty('--hold-angle', frame.hold * 360 + 'deg')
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
    this.root.remove()
  }
}
