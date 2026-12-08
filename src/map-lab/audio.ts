import type { MapId, MapSound } from '../maps/types'

export class MapAudio {
  private audio?: AudioContext
  private noise?: AudioBuffer
  private wind?: GainNode
  private filter?: BiquadFilterNode
  private air?: AudioBufferSourceNode
  unlock() {
    if (this.audio) {
      if (this.audio.state === 'suspended') void this.audio.resume().catch(() => {})
      return
    }
    const Audio = window.AudioContext
    if (!Audio) return
    const a = new Audio()
    this.audio = a
    const noise = a.createBuffer(1, a.sampleRate * 3, a.sampleRate)
    const samples = noise.getChannelData(0)
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
    this.noise = noise
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain()
    s.buffer = noise
    s.loop = true
    f.type = 'bandpass'
    f.frequency.value = 380
    f.Q.value = .49
    g.gain.value = .031
    s.connect(f).connect(g).connect(a.destination)
    s.start()
    this.wind = g
    this.filter = f
    this.air = s
    void a.resume().catch(() => {})
  }
  update(map: MapId, strength: number, moving: boolean, hush: number) {
    const a = this.audio
    if (!a || !this.wind || !this.filter) return
    const now = a.currentTime
    const gain = (map === 'shrine' ? .013 : .027) + strength * .076 + (moving ? .07 : 0)
    const frequency = (map === 'shrine' ? 690 : 290) + strength * 360 + (moving ? 440 : 0)
    this.wind.gain.setTargetAtTime(gain * (1 - hush * .86), now, .27)
    this.filter.frequency.setTargetAtTime(frequency * (1 - hush * .52), now, .30)
  }
  sound(kind: MapSound | 'slash') {
    const a = this.audio
    if (!a || a.state !== 'running' || !this.noise) return
    const now = a.currentTime
    if (kind === 'bell' || kind === 'fire') {
      for (const [frequency, vol, decay] of kind === 'bell' ? [[274, .14, 1.16], [598, .078, .64], [1027, .035, .48]] :
        [[128, .034, .71], [231, .027, .36]]) {
        const o = a.createOscillator(), gain = a.createGain()
        o.frequency.value = frequency
        gain.gain.setValueAtTime(.0002, now)
        gain.gain.exponentialRampToValueAtTime(vol, now + .025)
        gain.gain.exponentialRampToValueAtTime(.0002, now + decay)
        o.connect(gain).connect(a.destination)
        o.start(now); o.stop(now + decay + .03)
      }
    }
    const sound = a.createBufferSource(), gain = a.createGain(), filter = a.createBiquadFilter()
    sound.buffer = this.noise
    filter.type = 'bandpass'
    const frequency = { water: 1760, sand: 840, snow: 660, leaf: 1430, slash: 1550, fire: 370, bell: 410 }[kind]
    const duration = { water: .23, sand: .24, snow: .34, leaf: .23, slash: .17, fire: .52, bell: .16 }[kind]
    filter.frequency.setValueAtTime(frequency, now)
    filter.frequency.exponentialRampToValueAtTime(frequency * (kind === 'water' ? .68 : .33), now + duration)
    filter.Q.value = kind === 'water' ? 2.7 : .77
    gain.gain.setValueAtTime(.001, now)
    gain.gain.linearRampToValueAtTime(kind === 'slash' ? .24 : kind === 'water' ? .25 : .13, now + .024)
    gain.gain.exponentialRampToValueAtTime(.001, now + duration)
    sound.connect(filter).connect(gain).connect(a.destination)
    sound.start(now, Math.random() * 1.9, duration + .02)
  }
  dispose() {
    this.air?.stop()
    void this.audio?.close().catch(() => {})
  }
}

