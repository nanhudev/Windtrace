import { clamp, TUNE } from './config'
export class Input {
  keys = new Set<string>()
  yaw = 0
  pitch: number = TUNE.camera.pitch
  firstPerson = false
  sensitivity = 1
  active = false
  locked = false
  strike = 0
  guard = 0
  sheath = 0
  onLearn = () => {}
  jump = 0
  onPause = () => {}
  onDebug = () => {}
  onZoom = (n: number) => {}
  private dragged = false
  constructor(public canvas: HTMLCanvasElement) {
    const events = ['contextmenu', 'auxclick']
    for (const name of events)
      canvas.addEventListener(name, (e) => e.preventDefault())
    document.addEventListener('keydown', (e) => {
      if (e.code === 'F3') {
        e.preventDefault()
        if (!e.repeat) this.onDebug()
        return
      }
      if (!this.active) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (
        [
          'KeyW',
          'KeyA',
          'KeyS',
          'KeyD',
          'KeyQ',
          'KeyR',
          'KeyV',
          'KeyE',
          'Tab',
          'Space',
          'Escape',
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight',
        ].includes(e.code)
      )
        e.preventDefault()
      if (!e.repeat) {
        if (e.code === 'KeyV') {
          this.firstPerson = !this.firstPerson
          const tilt = TUNE.camera.framingTilt * (this.firstPerson ? -1 : 1)
          this.pitch = this.limitPitch(this.pitch + tilt)
          return
        }
        if (e.code === 'KeyR') this.sheath = 1
        if (e.code === 'KeyE' || e.code === 'Tab') {
          this.onLearn()
          return
        }
        if (e.code === 'KeyQ') this.guard = 1
        if (e.code === 'Space') this.jump++
        if (e.code === 'Escape') this.onPause()
      }
      this.keys.add(e.code)
    })
    document.addEventListener('keyup', (e) => this.keys.delete(e.code))
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.active) return
      this.dragged = true
      if (e.button === 0) this.strike++
      if (e.button === 2) this.guard = 1
      if (!this.locked) this.grab()
    })
    window.addEventListener('pointerup', () => (this.dragged = false))
    document.addEventListener('mousemove', (e) => {
      if (
        this.active &&
        (this.locked || this.dragged || e.target === this.canvas)
      ) {
        this.yaw -= e.movementX * TUNE.camera.sensitivity * this.sensitivity
        this.pitch = this.limitPitch(
          this.pitch + e.movementY * TUNE.camera.sensitivity * this.sensitivity,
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
      if (was && !this.locked && this.active) this.onPause()
    })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.active) this.onPause()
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
    this.jump = this.strike = this.guard = this.sheath = 0
    this.dragged = false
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
