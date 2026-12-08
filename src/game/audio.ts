import { clamp } from '../core/config'
export class Sound {
  ctx?: AudioContext
  mix?: GainNode
  bus?: BiquadFilterNode
  wind?: GainNode
  noise?: AudioBuffer
  volume = 0.72
  muted = false
  init() {
    if (!this.ctx) {
      const c = (this.ctx = new AudioContext())
      this.mix = c.createGain()
      this.bus = c.createBiquadFilter()
      this.bus.type = 'lowpass'
      this.bus.frequency.value = 14500
      this.bus.connect(this.mix)
      this.mix.connect(c.destination)
      const buffer = c.createBuffer(1, c.sampleRate * 3, c.sampleRate),
        d = buffer.getChannelData(0)
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 1.65 - 0.825
      this.noise = buffer
      const n = c.createBufferSource(),
        lp = c.createBiquadFilter()
      lp.type = 'bandpass'
      lp.frequency.value = 470
      lp.Q.value = 0.45
      n.buffer = buffer
      n.loop = true
      this.wind = c.createGain()
      this.wind.gain.value = 0.035
      n.connect(lp).connect(this.wind).connect(this.bus)
      n.start()
      this.level()
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {})
  }
  level() {
    if (this.ctx && this.mix)
      this.mix.gain.setTargetAtTime(
        this.muted ? 0 : this.volume * 0.57,
        this.ctx.currentTime,
        0.07,
      )
  }
  private path(t: number, duration: number, level: number, pan = 0) {
    const c = this.ctx!,
      g = c.createGain(),
      p = c.createStereoPanner()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), t + 0.005)
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration)
    p.pan.value = clamp(pan, -1, 1)
    g.connect(p).connect(this.bus!)
    return g
  }
  private tone(
    freq: number,
    end: number,
    dur: number,
    volume: number,
    type: OscillatorType = 'sine',
    delay = 0,
    pan = 0,
  ) {
    if (!this.ctx) return
    const c = this.ctx,
      t = c.currentTime + delay,
      o = c.createOscillator(),
      g = this.path(t, dur, volume, pan)
    o.type = type
    o.frequency.setValueAtTime(freq, t)
    o.frequency.exponentialRampToValueAtTime(end, t + dur)
    o.connect(g)
    o.start(t)
    o.stop(t + dur + 0.012)
    o.onended = () => {
      o.disconnect()
      g.disconnect()
    }
  }
  private air(
    f: number,
    end: number,
    dur: number,
    amp: number,
    q = 0.8,
    pan = 0,
  ) {
    if (!this.ctx || !this.noise) return
    const c = this.ctx,
      t = c.currentTime,
      n = c.createBufferSource(),
      b = c.createBiquadFilter(),
      g = this.path(t, dur, amp, pan)
    n.buffer = this.noise
    n.loop = true
    b.type = 'bandpass'
    b.Q.value = q
    b.frequency.setValueAtTime(f, t)
    b.frequency.exponentialRampToValueAtTime(end, t + dur)
    n.connect(b).connect(g)
    n.start(t, Math.random())
    n.stop(t + dur + 0.01)
    n.onended = () => {
      n.disconnect()
      b.disconnect()
      g.disconnect()
    }
  }
  swing(stage: number) {
    this.air(
      650 + Math.random() * 160,
      stage === 3 ? 7000 : 4400,
      0.11 + stage * 0.012,
      0.49,
      0.83,
    )
    this.tone(235 + stage * 21, 58, 0.09, 0.14, 'triangle')
  }
  windSlash() {
    this.air(820, 4600, 0.16, 0.52, 0.72)
    this.air(2200, 690, 0.23, 0.24, 1.1)
    this.tone(186, 50, 0.17, 0.27, 'triangle')
  }
  windSlashExecute() {
    this.air(3300, 460, 0.13, 0.47)
    this.tone(115, 38, 0.24, 0.58)
    this.tone(1470, 1430, 0.26, 0.21, 'sine', 0.015)
    this.tone(2180, 2090, 0.18, 0.12, 'sine', 0.026)
  }
  metal(beat: 'draw' | 'slide' | 'seat' | 'flick') {
    if (beat === 'draw') {
      this.air(2400, 6700, 0.13, 0.18, 1.8)
      this.tone(1740, 2380, 0.13, 0.11)
    }
    if (beat === 'slide') this.air(3500, 1070, 0.27, 0.17, 2.4)
    if (beat === 'seat') {
      this.air(4650, 1290, 0.029, 0.46, 1.18)
      this.tone(287, 118, 0.079, 0.31, 'triangle')
      this.tone(2930, 1390, 0.045, 0.2, 'triangle', 0.018)
      this.tone(4180, 3270, 0.056, 0.1, 'sine', 0.024)
    }
    if (beat === 'flick') this.air(1250, 2900, 0.065, 0.15)
  }
  absorb(level = false) {
    const notes = level ? [392, 494, 659] : [622, 831]
    notes.forEach((f, i) =>
      this.tone(
        f,
        f * 0.998,
        level ? 0.32 : 0.19,
        level ? 0.115 : 0.065,
        'sine',
        i * 0.06,
      ),
    )
  }
  hit(heavy = false) {
    this.air(2500, 370, 0.12, 0.54)
    this.tone(117, 37, heavy ? 0.21 : 0.13, 0.54)
    this.tone(910, 465, 0.08, 0.13, 'triangle')
  }
  cue(k: string, pan: number) {
    const f =
      k === 'beast'
        ? 970
        : k === 'guardian'
          ? 490
          : k === 'duelist'
            ? 1170
            : 790
    this.tone(f, f * 1.34, 0.105, 0.18, 'sine', 0, pan)
    this.tone(f * 2.65, f * 2.14, 0.077, 0.09, 'triangle', 0.017, pan)
  }
  parry() {
    this.air(7400, 1800, 0.095, 0.81, 0.6)
    this.tone(141, 39, 0.24, 0.73)
    ;[830, 1364, 2153, 3179, 4829].forEach((f, i) =>
      this.tone(
        f,
        f * 0.98,
        0.52 - i * 0.069,
        0.32 / (1 + i * 0.59),
        'sine',
        i * 0.002,
      ),
    )
    this.tone(1650, 2420, 0.27, 0.11, 'sine', 0.065)
  }
  guard() {
    this.air(1500, 460, 0.088, 0.35, 1.15)
    this.tone(156, 70, 0.12, 0.38, 'triangle')
    this.tone(690, 530, 0.08, 0.08, 'sine', 0.013)
  }
  windStep() {
    this.air(500, 2340, 0.18, 0.26, 0.68)
    this.air(810, 290, 0.14, 0.21, 1.04)
  }
  step(stone: boolean) {
    this.air(
      stone ? 2350 : 1800,
      stone ? 600 : 340,
      stone ? 0.059 : 0.12,
      stone ? 0.24 : 0.18,
    )
    this.tone(stone ? 155 : 98, 54, 0.065, 0.19)
  }
  cloak() {
    this.air(1280, 2000, 0.13, 0.085, 1)
  }
  hurt() {
    this.tone(141, 45, 0.25, 0.5, 'triangle')
    this.air(1100, 250, 0.16, 0.33)
  }
  cinema(amount: number) {
    if (this.ctx && this.bus) {
      this.bus.frequency.setTargetAtTime(
        14500 - amount * 10400,
        this.ctx.currentTime,
        0.045,
      )
      this.wind?.gain.setTargetAtTime(
        0.036 + amount * 0.045,
        this.ctx.currentTime,
        0.13,
      )
    }
  }
}
