import { clamp, TUNE } from './config'
import { windBindings, type WindArt } from '../game/wind-arts'

export type LookMode = 'pointerLock' | 'drag'
export type GuardBinding = 'both' | 'mouse' | 'keyboard'
const attackQueueLimit = 4

const gameKeys = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyR', 'KeyV',
  'ShiftLeft', 'ShiftRight', 'Space', 'Escape', 'Tab', ...Object.keys(windBindings),
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyH', 'Digit4',
])

export class Input {
  keys = new Set<string>()
  yaw = 0
  pitch: number = TUNE.camera.pitch
  firstPerson = false
  sensitivity = 1
  invertY = false
  active = false
  locked = false
  strike = 0
  guard = 0
  sheath = 0
  windArt: WindArt | null = null
  insight = false
  jump = 0
  dodge = 0
  lockToggle = false
  lockStep = 0
  targetLocked = false
  breathe = false
  private flick = 0
  private lastFlick = 0
  onPause = () => {}
  onDebug = () => {}
  onZoom = (n: number) => {}
  private mouseButtons = 0
  private requestedLock = false
  private ignoreUnlock = false
  private look: LookMode = 'pointerLock'
  private guardBinding: GuardBinding = 'both'

  get dragged() { return this.mouseButtons !== 0 }
  get guardHeld() {
    return (this.guardBinding !== 'mouse' && this.keys.has('KeyQ')) ||
      (this.guardBinding !== 'keyboard' && (this.mouseButtons & 2) !== 0)
  }

  setControls(mode: LookMode, binding: GuardBinding) {
    if (mode !== this.look) {
      this.look = mode
      if (mode === 'drag') this.releaseLock()
    }
    if (binding !== this.guardBinding) {
      this.guardBinding = binding
      this.keys.delete('KeyQ')
      this.mouseButtons &= ~2
      this.guard = 0
    }
  }

  takeStrike() {
    if (this.strike <= 0) return false
    this.strike--
    return true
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
        case 'KeyQ':
          if (this.guardBinding !== 'mouse' && !guarding) this.guard = 1
          break
        case 'Space':
          this.jump++
          break
        case 'ShiftLeft':
        case 'ShiftRight':
          if (!shifting) this.dodge = 1
          break
        case 'Tab':
          this.insight = true
          this.lockToggle = true
          break
        case 'KeyH':
        case 'Digit4':
          this.breathe = true
          break
        case 'Escape':
          this.onPause()
          break
        default:
          this.windArt ??= windBindings[e.code] ?? null
      }
    })
    document.addEventListener('keyup', (e) => this.keys.delete(e.code))
    const mouseDown = (e: MouseEvent) => {
      const mask = mouseButtonMask(e.button)
      if (!this.active || !mask || (this.mouseButtons & mask) || e.target !== canvas) return
      const guarding = this.guardHeld
      this.mouseButtons |= mask
      // Record the edge before the browser performs its asynchronous lock transition.
      if (e.button === 0) this.strike = Math.min(this.strike + 1, attackQueueLimit)
      if (e.button === 2 && this.guardBinding !== 'keyboard' && !guarding) this.guard = 1
      if (e.button === 1) {
        e.preventDefault()
        this.lockToggle = true
      }
      if (e.button !== 1 && (!('pointerType' in e) || !e.pointerType || e.pointerType === 'mouse')) this.grab()
    }
    const mouseUp = (e: MouseEvent) => {
      this.mouseButtons &= ~mouseButtonMask(e.button)
    }
    canvas.addEventListener('pointerdown', mouseDown)
    // Pointerdown only fires for the first button in a chord.
    canvas.addEventListener('mousedown', (e) => {
      if (!window.PointerEvent || (e.buttons & ~mouseButtonMask(e.button))) mouseDown(e)
    })
    window.addEventListener('pointerup', mouseUp)
    window.addEventListener('mouseup', mouseUp)
    window.addEventListener('pointercancel', () => (this.mouseButtons = 0))
    document.addEventListener('mousemove', (e) => {
      this.mouseButtons &= e.buttons
      if (this.active && (this.locked || this.dragged)) this.lookBy(e.movementX, e.movementY)
    })
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.active) {
          e.preventDefault()
          if (this.targetLocked) this.lockStep = Math.sign(e.deltaY)
        else if (!this.firstPerson) this.onZoom(Math.sign(e.deltaY) * 0.3)
        }
      },
      { passive: false },
    )
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked
      this.requestedLock = false
      const acquired = document.pointerLockElement === canvas
      this.locked = acquired && this.active && this.look === 'pointerLock'
      if (acquired && !this.locked) {
        this.releaseLock()
        return
      }
      const expected = this.ignoreUnlock
      this.ignoreUnlock = false
      if (was && !this.locked && this.active && !expected) this.onPause()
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
  lookBy(x: number, y: number) {
    if (this.targetLocked) {
      const now = performance.now()
      if (now - this.lastFlick > 120) this.flick = 0
      this.lastFlick = now
      this.flick += x * this.sensitivity
      if (Math.abs(this.flick) >= 56) {
        this.lockStep = Math.sign(this.flick)
        this.flick = 0
      }
      return
    }
    this.yaw -= x * TUNE.camera.sensitivity * this.sensitivity
    this.pitch = this.limitPitch(
      this.pitch + y * TUNE.camera.sensitivity * this.sensitivity * (this.invertY ? -1 : 1),
    )
  }

  private limitPitch(pitch: number) {
    const view = this.firstPerson ? TUNE.camera.firstPerson : TUNE.camera
    return clamp(pitch, view.minPitch, view.maxPitch)
  }
  grab() {
    if (!this.active || this.look !== 'pointerLock' || this.locked ||
        this.requestedLock || !this.canvas.requestPointerLock) return
    // Older browsers return void. Only a subsequent click retries a denied lock.
    try {
      const request = this.canvas.requestPointerLock()
      if (request) {
        this.requestedLock = true
        void request.then(
          () => { this.requestedLock = false },
          () => { this.requestedLock = false },
        )
      }
    } catch {
      this.requestedLock = false
    }
  }

  private releaseLock() {
    this.locked = false
    if (document.pointerLockElement !== this.canvas) return
    this.ignoreUnlock = true
    document.exitPointerLock()
  }

  setActive(on: boolean, grab = true) {
    this.clear()
    this.active = on
    if (on && grab) this.grab()
    else this.releaseLock()
  }
  clear() {
    this.keys.clear()
    this.jump = this.strike = this.guard = this.sheath = this.dodge = 0
    this.windArt = null
    this.insight = false
    this.lockToggle = this.breathe = false
    this.lockStep = this.flick = 0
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
