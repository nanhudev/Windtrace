import { CHARGED_STAGE, IAI_STAGE, clamp } from '../core/config'
import type { ImpactKind } from './impact'
export type OpeningCue = 'wind' | 'bell' | 'sheath'
export type VolumeSetting = 'volume' | 'effectsVolume' | 'ambienceVolume' | 'uiVolume'
type Channel = 'effects' | 'opening' | 'menu' | 'master'

// Modes of the same struck blade; the upper modes lose energy first.
const steelModes = [886, 1427, 2261, 3529, 5017] as const

export class Sound {
  ctx?: AudioContext
  mix?: GainNode
  bus?: BiquadFilterNode
  effects?: GainNode
  private menu?: GainNode
  wind?: GainNode
  noise?: AudioBuffer
  volume = 0.72
  effectsVolume = 1
  ambienceVolume = 1
  uiVolume = 0.8
  muted = false
  private openingMix?: GainNode
  private openingVoices = new Set<AudioScheduledSourceNode>()
  private combatVoices = new Set<AudioScheduledSourceNode>()
  private windStrength = 0.036
  private lastParry = -Infinity
  private parryRise = 0
  private rubbing?: AudioBufferSourceNode
  init() {
    if (!this.ctx) {
      if (typeof AudioContext === 'undefined') return
      let c: AudioContext
      try {
        c = new AudioContext()
      } catch {
        return
      }
      this.ctx = c
      this.mix = c.createGain()
      this.mix.gain.value = this.muted ? 0 : this.volume * 0.57
      this.bus = c.createBiquadFilter()
      this.bus.type = 'lowpass'
      this.bus.frequency.value = 14500
      this.bus.connect(this.mix)
      this.effects = c.createGain()
      this.effects.gain.value = this.effectsVolume
      this.effects.connect(this.bus)
      this.menu = c.createGain()
      this.menu.gain.value = this.uiVolume
      this.menu.connect(this.mix)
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
      this.wind.gain.value = 0.035 * this.ambienceVolume
      n.connect(lp).connect(this.wind).connect(this.bus)
      n.start()
      this.level()
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {})
  }
  level() {
    if (!this.ctx || !this.mix) return
    const now = this.ctx.currentTime
    this.mix.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.57, now, this.muted ? 0.008 : 0.07)
    this.effects?.gain.setTargetAtTime(this.effectsVolume, now, 0.07)
    this.menu?.gain.setTargetAtTime(this.uiVolume, now, 0.05)
    this.wind?.gain.setTargetAtTime(this.windStrength * this.ambienceVolume, now, 0.13)
  }

  menuChime(gesture: 'tap' | 'hover' | 'save' = 'tap') {
    if (this.uiVolume <= 0 || this.muted || this.volume <= 0) return
    if (gesture === 'hover') {
      if (this.ctx?.state === 'running') this.tone(760, 463, 0.052, 0.025, 'triangle', 0, 0, 'menu')
      return
    }
    this.init()
    this.tone(610, 374, 0.091, 0.066, 'triangle', 0, 0, 'menu')
    this.tone(gesture === 'save' ? 1284 : 1010, gesture === 'save' ? 1271 : 984,
      gesture === 'save' ? 0.26 : 0.16, 0.037, 'sine', 0.026, 0, 'menu')
  }

  previewVolume(key: VolumeSetting) {
    if (this[key] <= 0) return
    this.init()
    if (key === 'uiVolume') this.menuChime()
    else if (key === 'ambienceVolume')
      this.air(270, 700, .58, .18 * this.ambienceVolume, .65, 0, 'master', .13)
    else this.tone(420, 333, .22, .15, 'triangle', 0, 0, key === 'volume' ? 'master' : 'effects')
  }
  previewCombatSound() {
    this.init()
    this.hit()
  }

  previewUiSound() {
    this.menuChime()
  }

  private path(t: number, duration: number, level: number, pan: number, channel: Channel, attack: number) {
    const c = this.ctx!,
      g = c.createGain(),
      p = c.createStereoPanner()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), t + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration)
    p.pan.value = clamp(pan, -1, 1)
    const output = channel === 'opening' ? this.openingMix : channel === 'menu'
      ? this.menu : channel === 'effects' ? this.effects : this.bus
    g.connect(p).connect(output ?? this.bus!)
    return { g, p }
  }
  private tone(
    freq: number,
    end: number,
    dur: number,
    volume: number,
    type: OscillatorType = 'sine',
    delay = 0,
    pan = 0,
    channel: Channel = 'effects',
  ) {
    if (!this.ctx) return
    const c = this.ctx,
      t = c.currentTime + delay,
      o = c.createOscillator(),
      { g, p } = this.path(t, dur, volume, pan, channel, 0.005)
    o.type = type
    o.frequency.setValueAtTime(freq, t)
    o.frequency.exponentialRampToValueAtTime(end, t + dur)
    o.connect(g)
    o.start(t)
    o.stop(t + dur + 0.012)
    const voices = channel === 'opening' ? this.openingVoices : channel === 'effects' ? this.combatVoices : undefined
    voices?.add(o)
    o.onended = () => {
      o.disconnect()
      g.disconnect()
      p.disconnect()
      voices?.delete(o)
    }
  }
  private air(
    f: number,
    end: number,
    dur: number,
    amp: number,
    q = 0.8,
    pan = 0,
    channel: Channel = 'effects',
    attack = 0.005,
  ) {
    if (!this.ctx || !this.noise) return
    const c = this.ctx,
      t = c.currentTime,
      n = c.createBufferSource(),
      b = c.createBiquadFilter(),
      { g, p } = this.path(t, dur, amp, pan, channel, attack)
    n.buffer = this.noise
    n.loop = true
    b.type = 'bandpass'
    b.Q.value = q
    b.frequency.setValueAtTime(f, t)
    b.frequency.exponentialRampToValueAtTime(end, t + dur)
    n.connect(b).connect(g)
    n.start(t, Math.random())
    n.stop(t + dur + 0.01)
    const voices = channel === 'opening' ? this.openingVoices : channel === 'effects' ? this.combatVoices : undefined
    voices?.add(n)
    n.onended = () => {
      n.disconnect()
      b.disconnect()
      g.disconnect()
      p.disconnect()
      voices?.delete(n)
      if (this.rubbing === n) this.rubbing = undefined
    }
    return n
  }
  beginOpening() {
    if (!this.ctx || !this.bus) return
    this.endOpening()
    this.openingMix = this.ctx.createGain()
    this.openingMix.connect(this.bus)
  }
  openingCue(cue: OpeningCue, strength = 1) {
    if (!this.openingMix) return
    if ((cue === 'wind' ? this.ambienceVolume : this.uiVolume) <= 0) return
    if (cue === 'wind') {
      this.air(180, 420, 2.6, 0.38 * strength * this.ambienceVolume, 0.5, -0.23, 'opening', 0.9)
    } else if (cue === 'bell') {
      this.tone(143, 141, 2.65, 0.25 * this.uiVolume, 'sine', 0, -0.27, 'opening')
      this.tone(387, 384, 1.71, 0.10 * this.uiVolume, 'sine', 0.014, -0.27, 'opening')
      this.tone(640, 637, 0.86, 0.047 * this.uiVolume, 'sine', 0.021, -0.22, 'opening')
    } else {
      this.air(1480, 540, 0.18, 0.08 * this.uiVolume, 1.4, 0.13, 'opening')
      this.tone(341, 184, 0.13, 0.055 * this.uiVolume, 'sine', 0.024, 0.11, 'opening')
    }
  }
  endOpening() {
    const mix = this.openingMix
    if (!mix) return
    const now = this.ctx!.currentTime
    mix.gain.setTargetAtTime(0, now, 0.017)
    for (const voice of this.openingVoices) voice.stop(now + 0.055)
    this.openingVoices.clear()
    this.openingMix = undefined
    window.setTimeout(() => mix.disconnect(), 85)
  }
  swing(stage: number) {
    const heavy = stage === 2 || stage === CHARGED_STAGE
    const quick = stage === 3 || stage === IAI_STAGE
    const side = stage === 1 ? -.15 : .12
    this.air(heavy ? 880 : 1240, quick ? 6200 : 4080, quick ? .063 : .092, heavy ? .47 : .35, .85, side, 'effects', .014)
    this.air(heavy ? 580 : 870, 240, heavy ? .12 : .074, heavy ? .24 : .13, .72, -side)
  }
  private executeContact(pan: number) {
    this.air(3820, 710, .056, .42, 1.16, pan)
    this.tone(116, 39, .15, .56, 'triangle', 0, pan)
    this.tone(68, 32, .20, .29, 'sine', .008, pan)
    this.tone(1591, 1553, .17, .13, 'sine', .012, pan)
    this.tone(2611, 2527, .09, .07, 'sine', .005, pan)
  }
  metal(beat: 'draw' | 'slide' | 'seat' | 'flick') {
    if (this.rubbing && this.ctx) {
      this.rubbing.stop(this.ctx.currentTime + .004)
      this.rubbing = undefined
    }
    if (beat === 'draw') {
      this.rubbing = this.air(1430, 4350, .093, .20, 1.55)
      this.tone(2018, 2093, .065, .077, 'sine')
    } else if (beat === 'slide') {
      this.rubbing = this.air(2880, 825, .195, .17, 1.95, 0, 'effects', .011)
    } else if (beat === 'seat') {
      // The collar meets the mouth once. Its two resonances share that onset.
      this.air(4040, 1230, .023, .48, 1.03, 0, 'effects', .002)
      this.tone(394, 167, .049, .36, 'triangle')
      this.tone(3297, 3072, .043, .20, 'sine', .002)
    } else {
      this.air(2260, 830, .059, .17, 1.03)
    }
  }
  hit(heavy = false, pan = 0) {
    this.air(heavy ? 2350 : 3650, heavy ? 320 : 720, heavy ? .13 : .071, heavy ? .43 : .32, .96, pan)
    this.tone(heavy ? 103 : 151, heavy ? 34 : 62, heavy ? .21 : .09, heavy ? .56 : .25, 'triangle', 0, pan)
    this.tone(940, 455, .065, heavy ? .12 : .15, 'triangle', 0, pan)
  }
  contact(kind: ImpactKind, pan: number) {
    if (kind === 'guard') return this.guard(pan)
    if (kind === 'parry') return this.parry(pan)
    if (kind === 'break') return this.postureBreak(pan)
    if (kind === 'execute') return this.executeContact(pan)
    this.hit(kind === 'heavy' || kind === 'iai', pan)
    if (kind === 'iai') this.tone(1874, 1206, .14, .16, 'sine', .008, pan)
    if (kind === 'kill') this.tone(522, 791, .14, .11, 'sine', .037, pan)
  }
  enemyLoad(k: string, pan: number, red: boolean) {
    const f = k === 'guardian' ? 73 : k === 'beast' ? 104 : k === 'duelist' ? 148 : 129
    this.tone(f, f * (red ? 1.54 : 1.22), 0.3, 0.16, 'triangle', 0, pan)
    this.tone(f * 2.16, f * 1.29, 0.19, 0.068, 'sine', 0.052, pan)
  }
  enemyWake(k: string, pan: number) {
    if (k === 'guardian') {
      this.air(430, 99, 0.55, 0.24, 0.74)
      this.tone(93, 38, 0.4, 0.22, 'triangle', 0, pan)
    } else if (k === 'beast') this.tone(81, 57, 0.29, 0.23, 'sawtooth', 0, pan)
    else this.tone(710, 1190, k === 'duelist' ? 0.43 : 0.16, 0.1, 'triangle', 0.12, pan)
  }
  enemyFoot(k: string, pan: number, loud = false) {
    const weight = k === 'guardian' ? 1 : k === 'beast' ? 0.32 : 0.47
    this.tone(81 + 43 * (1 - weight), 36, 0.093 + weight * 0.065, (loud ? 0.41 : 0.19) * weight, 'triangle', 0, pan)
  }
  cue(k: string, pan: number, red = false) {
    const f =
      k === 'beast'
        ? 970
        : k === 'guardian'
          ? 490
          : k === 'duelist'
            ? 1170
            : 790
    this.air(7100, 2900, 0.044, red ? 0.26 : 0.21, 1.6, pan)
    this.tone(f, f * 1.34, 0.105, red ? 0.26 : 0.18, 'sine', 0, pan)
    this.tone(f * 2.65, f * 2.14, 0.077, 0.09, 'triangle', 0.017, pan)
    if (k === 'beast') this.tone(284, 132, .14, .11, 'sawtooth', .011, pan)
  }
  danger(pan: number) {
    this.air(510, 113, 0.27, 0.19, 0.76, pan)
    this.tone(138, 56, 0.25, 0.26, 'triangle', 0, pan)
  }
  postureBreak(pan = 0) {
    this.air(5930, 960, .14, .26, 1.3, pan)
    this.tone(89, 35, .23, .36, 'triangle', 0, pan)
    this.tone(388, 375, .33, .16, 'sine', .012, pan)
    this.tone(1106, 1068, .17, .12, 'triangle', .018, pan)
  }
  stoneBreak(pan: number) {
    this.tone(78, 34, .28, .39, 'triangle', 0, pan)
    this.tone(335, 218, .26, .19, 'sine', .01, pan)
    this.tone(710, 680, .32, .12, 'triangle', .049, pan)
  }
  parry(pan = 0) {
    if (!this.ctx) return
    const now = this.ctx.currentTime
    this.parryRise = now - this.lastParry < 3.2 ? Math.min(4, this.parryRise + 1) : 0
    this.lastParry = now
    const ratio = 2 ** (this.parryRise * 24 / 1200)
    this.air(7200, 2590, .031, .59, .85, pan, 'effects', .002)
    this.tone(170, 67, .094, .27, 'triangle', 0, pan)
    for (let i = 0; i < steelModes.length; i++) {
      const hz = steelModes[i] * ratio
      this.tone(hz, hz * .994, .48 - i * .083, .33 / (1 + i * .56), 'sine', i * .0008, pan)
    }
  }
  guard(pan = 0) {
    this.lastParry = -Infinity
    this.air(1620, 490, .059, .36, 1.05, pan)
    this.tone(172, 78, .106, .39, 'triangle', 0, pan)
    this.tone(717, 650, .072, .13, 'sine', .003, pan)
  }
  windStep() {
    this.air(390, 1380, 0.20, 0.27, 0.68)
    this.air(760, 245, 0.15, 0.25, 1.04)
    this.tone(119, 43, 0.17, 0.24, 'triangle')
  }
  nearDodge() {
    this.air(3450, 1460, 0.11, 0.18, 1.27)
    this.tone(1480, 1030, 0.15, 0.064, 'sine')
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
    this.lastParry = -Infinity
    this.tone(141, 45, 0.25, 0.5, 'triangle')
    this.air(1100, 250, 0.16, 0.33)
  }
  resetCinema() {
    this.lastParry = -Infinity
    this.rubbing = undefined
    this.endOpening()
    this.windStrength = 0.036
    if (!this.ctx || !this.bus) return
    const now = this.ctx.currentTime
    for (const voice of this.combatVoices) voice.stop(now)
    this.combatVoices.clear()
    this.bus.frequency.cancelScheduledValues(now)
    this.bus.frequency.setValueAtTime(14500, now)
    this.wind?.gain.cancelScheduledValues(now)
    this.wind?.gain.setValueAtTime(this.windStrength * this.ambienceVolume, now)
  }
  cinema(amount: number, gust = 0) {
    this.windStrength = 0.036 + amount * 0.045 + gust * 0.064
    if (this.ctx && this.bus) {
      this.bus.frequency.setTargetAtTime(
        14500 - amount * 10400,
        this.ctx.currentTime,
        0.045,
      )
      this.wind?.gain.setTargetAtTime(
        this.windStrength * this.ambienceVolume,
        this.ctx.currentTime,
        0.13,
      )
    }
  }
}
