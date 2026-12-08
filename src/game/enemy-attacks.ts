import { TUNE } from '../core/config'
import type { EnemyKind } from '../actors/enemy'

export type AttackStyle =
  | 'sweep' | 'thrust' | 'leap' | 'cross-leap' | 'tail'
  | 'hammer' | 'drag' | 'stomp' | 'iai' | 'rising' | 'cleave' | 'crescent' | 'wind-arrow'

export type EnemyBeat = {
  style: AttackStyle
  wind: number
  swing: number
  recovery: number
  hold: number
  contact: number
  reach: number
  drive: number
  weight: number
  red: boolean
}
export type EnemyAttack = { name: string; beats: EnemyBeat[] }
export const cueLead = TUNE.combat.whiteLead
export const impactStart = 0.016
export const impactEnd = 0.010
export const impactSpacing = 0.48
const beat = (
  style: AttackStyle,
  wind: number,
  swing: number,
  recovery: number,
  contact: number,
  reach: number,
  drive: number,
  weight = 1,
  red = false,
): EnemyBeat => ({ style, wind, swing, recovery, contact, reach, drive, weight, red, hold: TUNE.combat.apexHold + (red ? 0.008 : 0) })

export const attacks: Record<EnemyKind, EnemyAttack[]> = {
  roamer: [
    { name: '斜步横斩', beats: [beat('sweep', 0.52, 0.36, 0.58, 0.24, 2.07, 2.1)] },
    { name: '撤步延迟突刺', beats: [beat('thrust', 0.57, 0.28, 0.64, 0.28, 2.92, 6.1, 1.14)] },
  ],
  beast: [
    { name: '伏地长扑', beats: [beat('leap', 0.49, 0.39, 0.69, 0.28, 4.5, 11.6, 1.15, true)] },
    { name: '弧线侧掠', beats: [beat('cross-leap', 0.44, 0.43, 0.65, 0.32, 4.6, 10.2)] },
    { name: '回身风尾', beats: [beat('tail', 0.38, 0.29, 0.54, 0.27, 2.16, 1.2, 0.8)] },
  ],
  guardian: [
    { name: '镇碑过顶重砸', beats: [beat('hammer', 0.49, 0.49, 1.03, 0.32, 3.05, 2.3, 1.45, true)] },
    { name: '拖锤低位大横扫', beats: [beat('drag', 0.51, 0.46, 0.92, 0.29, 3.27, 2.6, 1.24, true)] },
    { name: '震地重踏', beats: [beat('stomp', 0.39, 0.34, 0.83, 0.26, 2.36, 1.8, 1.02, true)] },
  ],
  wisp: [
    { name: '风翎追矢', beats: [beat('wind-arrow', .61, .37, .88, .26, 12.2, 0, .88)] },
  ],
  duelist: [
    { name: '居合突袭二连', beats: [
      beat('iai', 0.52, 0.31, 0.12, 0.23, 3.25, 7.5, 1.15),
      beat('rising', 0.335, 0.28, 0.63, 0.24, 2.42, 2.5, 0.95),
    ] },
    { name: '三拍变奏', beats: [
      beat('sweep', 0.55, 0.37, 0.1, 0.27, 2.48, 2.3, 1.05),
      beat('rising', 0.33, 0.28, 0.1, 0.27, 2.35, 2.5, 0.86),
      beat('cleave', 0.52, 0.41, 0.82, 0.31, 2.73, 3.25, 1.4, true),
    ] },
    { name: '撤步穿心刺', beats: [beat('thrust', 0.56, 0.31, 0.62, 0.3, 3.41, 8.1, 1.25)] },
    { name: '残风月牙剑气', beats: [beat('crescent', 0.53, 0.39, 0.76, 0.26, 14, 0, 1.18, true)] },
  ],
}

export function pickAttack(kind: EnemyKind, serial: number, distance: number, behind: boolean, second: boolean) {
  const choices = attacks[kind]
  if (kind === 'wisp') return choices[0]
  if (kind === 'roamer') return choices[distance > 2.05 || serial % 3 === 1 ? 1 : 0]
  if (kind === 'beast') return choices[behind && distance < 2.02 ? 2 : serial % 2]
  if (kind === 'guardian') return choices[distance < 2.22 && (behind || serial % 4 === 2) ? 2 : serial % 2]
  if (second && (distance > 4.1 || serial % 4 === 3)) return choices[3]
  return choices[distance < 1.34 ? 2 : serial % 3]
}

export function contactTime(beat: EnemyBeat) {
  return beat.wind + beat.swing * beat.contact
}

export function anticipation(beat: EnemyBeat, age: number) {
  const flash = contactTime(beat) - cueLead
  const loaded = Math.min(1, age / flash)
  // Load to the glint, hold the silhouette, then drop weight into the release.
  const settle = Math.min(1, Math.max(0, (age - flash - beat.hold) /
    Math.max(0.025, beat.wind - flash - beat.hold)))
  return loaded * loaded * (3 - 2 * loaded) - 0.055 * settle
}

export function attackReservations(move: EnemyAttack, first = 0) {
  let elapsed = 0
  return move.beats.slice(first).map((phase) => {
    const impact = elapsed + contactTime(phase)
    elapsed += phase.wind + phase.swing + phase.recovery
    return impact
  })
}
