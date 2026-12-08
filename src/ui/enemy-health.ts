import { type PerspectiveCamera, Vector3 } from 'three'
import type { Enemy } from '../actors/enemy'
import { TUNE, clamp, damp } from '../core/config'
import type { Run } from '../game/run'
import type { EnemyBars } from '../flow/settings'

type Health = { hp: number; trail: number; wait: number }
export const freshMeter = (hp: number): Health => ({ hp, trail: hp, wait: 0 })

export function health(node: HTMLElement, state: Health, hp: number, cap: number, dt: number) {
  if (hp < state.hp) {
    state.trail = Math.max(state.trail, state.hp)
    state.wait = .35
  } else if (hp > state.hp) state.trail = Math.max(state.trail, hp)
  state.hp = hp
  state.wait = Math.max(0, state.wait - dt)
  if (state.wait === 0) state.trail = damp(state.trail, hp, 8.8, dt)
  node.style.setProperty('--life', (100 * hp / cap).toFixed(1) + '%')
  node.style.setProperty('--after-life', (100 * state.trail / cap).toFixed(1) + '%')
}


type Meter = {
  box: HTMLDivElement
  health: Health

  posture: HTMLElement
  occluded: boolean
}

export class EnemyHealth {
  private meters = new Map<Enemy, Meter>()
  private anchor = new Vector3()
  private screen = new Vector3()
  private direction = new Vector3()

  private coverTime = 0

  constructor(private host: HTMLElement) {
    host.setAttribute('aria-hidden', 'true')
  }

  reset() {
    this.host.replaceChildren()
    this.meters.clear()
  }

  update(game: Run, camera: PerspectiveCamera, dt: number, strategy: EnemyBars = 'combat', boss?: Enemy) {
    this.coverTime -= dt
    const checkCover = this.coverTime <= 0
    if (checkCover) this.coverTime = .07
    camera.updateWorldMatrix(true, false)
    for (const [enemy, meter] of this.meters) {
      if (enemy.hp > 0 && !enemy.removed && game.enemies.includes(enemy)) continue
      meter.box.remove()
      this.meters.delete(enemy)
    }
    for (const enemy of game.enemies) {
      const rank = enemy.spec.rank,
        root = enemy.rig.root,
        fraction = enemy.hp / enemy.spec.hp,
        existing = this.meters.get(enemy)
      if (enemy.hp <= 0) {
        existing?.box.remove()
        this.meters.delete(enemy)
        continue
      }
      if (!root.visible || enemy === boss || strategy === 'hidden' || (strategy === 'combat' && !enemy.alert && fraction >= 1 && enemy !== game.lock.target)) {
        if (existing) existing.box.hidden = true
        continue
      }

      this.anchor.copy(root.position)
      this.anchor.y += enemy.spec.h + 0.19
      this.screen.copy(this.anchor).project(camera)
      this.direction.subVectors(this.anchor, camera.position)
      const distance = this.direction.length()
      const meter = existing ?? this.mount(enemy)
      if (distance >= 20 || this.screen.z < -1 || this.screen.z > 1 || Math.abs(this.screen.x) > 0.97 || Math.abs(this.screen.y) > 0.98) {
        meter.box.hidden = true
        continue
      }

      if (checkCover || !existing) {
        this.direction.multiplyScalar(1 / Math.max(0.001, distance))
        meter.occluded = game.physics.blocked(camera.position, this.direction, distance - 0.13)
      }
      meter.box.hidden = meter.occluded
      if (meter.occluded) continue

      const breakable = game.learnedWindSlash && fraction < TUNE.combat.windSlash.executeRatio[rank],
        broken = enemy.state === 'broken',
        scale = clamp(1.18 - distance * 0.026, 0.64, 1)
      meter.box.style.transform =
        `translate3d(${(this.screen.x + 1) * innerWidth / 2}px, ${(1 - this.screen.y) * innerHeight / 2}px, 0) translate(-50%, -100%) scale(${scale})`
      meter.box.classList.toggle('at-execute', breakable)
      meter.box.classList.toggle('execute-ready', breakable && game.canWindSlash)
      meter.box.classList.toggle('broken', broken)
      meter.box.classList.toggle('posture-hit', enemy.posture > 0)
      health(meter.box, meter.health, enemy.hp, enemy.spec.hp, dt)
      meter.posture.style.transform = `scaleX(${enemy.posture})`
    }
  }

  private mount(enemy: Enemy) {
    const box = document.createElement('div')
    box.className = 'enemy-meter life-line' + (enemy.spec.rank === 'elite' ? ' armor' : '')
    box.innerHTML = '<i></i><b></b><span class="enemy-posture"><i></i></span>'
    this.host.append(box)

    const meter = {
      box,
      health: freshMeter(enemy.spec.hp),

      posture: box.querySelector<HTMLElement>('.enemy-posture i')!,
      occluded: false,
    }
    this.meters.set(enemy, meter)
    return meter
  }
}
