import { clamp, TUNE } from './config'

const gameKeys = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyR', 'KeyV', 'KeyE',
  'ShiftLeft', 'ShiftRight', 'Space', 'Escape',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
])

export class Input {
  keys = new Set<string>()
  yaw = 0
  pitch: number = TUNE.camera.pitch
  firstPerson = false
  sensitivity = 1
  invertY = false
  pointerMode: 'lock' | 'drag' = 'lock'
  active = false
  locked = false
  strike = 0
  guard = 0
  sheath = 0
  windSlash = 0
  jump = 0
  dodge = 0
  onPause = () => {}
  onDebug = () => {}
  onZoom = (n: number) => {}
  private mouseButtons = 0
  get guardHeld() {
    return this.keys.has('KeyQ') || (this.mouseButtons & 2) !== 0
  }
  constructor(public canvas: HTMLCanvasElement) {
    const events = ['contextmenu', 'auxclick']
    for (const name of events)
      canvas.addEventListener(name, (e) => e.preventDefault())
    document.addEventListener('keydown', (e) => {
      if (e.code === 'F3') {
        if (!this.active) return
        e.preventDefault()
        if (!e.repeat) this.onDebug()
        return
      }
      if (!this.active || e.metaKey || e.ctrlKey || e.altKey || !gameKeys.has(e.code)) return
      e.preventDefault()
      // Releasing focus clears held keys. An OS repeat must not restart them.
      if (e.repeat || this.keys.has(e.code)) return
      const guarding = this.guardHeld,
        shifting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')
      this.keys.add(e.code)
      switch (e.code) {
        case 'KeyV': {
          this.firstPerson = !this.firstPerson
          const tilt = TUNE.camera.framingTilt * (this.firstPerson ? -1 : 1)
          this.pitch = this.limitPitch(this.pitch + tilt)
          break
        }
        case 'KeyR':
          this.sheath = 1
          break
        case 'KeyE':
          this.windSlash = 1
          break
        case 'KeyQ':
          if (!guarding) this.guard = 1
          break
        case 'Space':
          this.jump++
          break
        case 'ShiftLeft':
        case 'ShiftRight':
          if (!shifting) this.dodge = 1
          break
        case 'Escape':
          this.onPause()
          break
      }
    })
    document.addEventListener('keyup', (e) => this.keys.delete(e.code))
    const mouseDown = (e: MouseEvent) => {
      const mask = mouseButtonMask(e.button)
      if (!this.active || !mask || (this.mouseButtons & mask) !== 0) return
      const guarding = this.guardHeld
      this.mouseButtons |= mask
      if (e.button === 0) this.strike++
      if (e.button === 2 && !guarding) this.guard = 1
      if (!this.locked && e.button !== 1) this.grab()
    }
    const mouseUp = (e: MouseEvent) => {
      this.mouseButtons &= ~mouseButtonMask(e.button)
    }
    canvas.addEventListener('pointerdown', (e) => {
      if (!e.pointerType || e.pointerType === 'mouse') mouseDown(e)
    })
    // Pointerdown only fires for the first button in a chord.
    canvas.addEventListener('mousedown', mouseDown)
    window.addEventListener('pointerup', mouseUp)
    window.addEventListener('mouseup', mouseUp)
    window.addEventListener('pointercancel', () => (this.mouseButtons = 0))
    document.addEventListener('mousemove', (e) => {
      this.mouseButtons &= e.buttons
      if (this.active && (this.locked || this.mouseButtons !== 0)) {
        this.yaw -= e.movementX * TUNE.camera.sensitivity * this.sensitivity
        this.pitch = this.limitPitch(
          this.pitch + e.movementY * TUNE.camera.sensitivity * this.sensitivity * (this.invertY ? -1 : 1),
        )
      }
    })
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.active) {
          e.preventDefault()
          if (!this.firstPerson) this.onZoom(Math.sign(e.deltaY) * 0.3)
        }
      },
      { passive: false },
    )
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked
      this.locked = document.pointerLockElement === canvas
      if (was && !this.locked && this.active) {
        this.clear()
        this.onPause()
      }
    })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.active) {
        this.clear()
        this.onPause()
      }
    })
    window.addEventListener('blur', () => {
      if (this.active) this.onPause()
      this.clear()
    })
  }
  private limitPitch(pitch: number) {
    const view = this.firstPerson ? TUNE.camera.firstPerson : TUNE.camera
    return clamp(pitch, view.minPitch, view.maxPitch)
  }
  grab() {
    if (this.pointerMode === 'drag') return
    try {
      const q = this.canvas.requestPointerLock?.()
      if (q && 'catch' in q) q.catch(() => {})
    } catch {}
  }
  setActive(on: boolean) {
    this.clear()
    this.active = on
    if (on) this.grab()
    else if (document.pointerLockElement === this.canvas)
      document.exitPointerLock()
  }
  clear() {
    this.keys.clear()
    this.jump = this.strike = this.guard = this.sheath = this.windSlash = this.dodge = 0
    this.mouseButtons = 0
  }
  direction() {
    const side = Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA')),
      forward = Number(this.keys.has('KeyW')) - Number(this.keys.has('KeyS')),
      len = Math.max(1, Math.hypot(side, forward))
    return [
      (side * Math.cos(this.yaw) - forward * Math.sin(this.yaw)) / len,
      (-side * Math.sin(this.yaw) - forward * Math.cos(this.yaw)) / len,
    ]
  }
}

function mouseButtonMask(button: number) {
  return button === 0 ? 1 : button === 2 ? 2 : button === 1 ? 4 : 0
}
