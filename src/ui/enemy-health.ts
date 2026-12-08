import { type PerspectiveCamera, Vector3 } from 'three'
import type { Enemy } from '../actors/enemy'
import { TUNE, clamp } from '../core/config'
import type { Run } from '../game/run'

type Meter = {
  box: HTMLDivElement
  hp: HTMLElement
  posture: HTMLElement
  occluded: boolean
}

export class EnemyHealth {
  private host = document.createElement('div')
  private meters = new Map<Enemy, Meter>()
  private anchor = new Vector3()
  private screen = new Vector3()
  private direction = new Vector3()

  constructor() {
    this.host.className = 'enemy-health'
    this.host.setAttribute('aria-hidden', 'true')
    document.getElementById('hud')?.before(this.host)
  }

  setVisible(visible: boolean) {
    this.host.hidden = !visible
    if (!visible) {
      this.host.replaceChildren()
      this.meters.clear()
    }
  }

  update(game: Run, camera: PerspectiveCamera, checkCover: boolean) {
    camera.updateWorldMatrix(true, false)
    for (const enemy of game.enemies) {
      if (enemy.spec.rank === 'boss') continue
      const rank = enemy.spec.rank,
        root = enemy.rig.root,
        fraction = enemy.hp / enemy.spec.hp,
        existing = this.meters.get(enemy)
      if (!root.visible || enemy.hp <= 0 || (!enemy.alert && fraction >= 1)) {
        if (existing) existing.box.hidden = true
        continue
      }

      this.anchor.copy(root.position)
      this.anchor.y += enemy.spec.h + 0.19
      this.screen.copy(this.anchor).project(camera)
      this.direction.subVectors(this.anchor, camera.position)
      const distance = this.direction.length()
      if (distance >= 20 || this.screen.z < -1 || this.screen.z > 1 || Math.abs(this.screen.x) > 0.97 || Math.abs(this.screen.y) > 0.98) {
        if (existing) existing.box.hidden = true
        continue
      }

      const meter = existing ?? this.mount(enemy)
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
      meter.hp.style.transform = `scaleX(${fraction})`
      meter.posture.style.transform = `scaleX(${1 - enemy.phase})`
    }
  }

  private mount(enemy: Enemy) {
    const box = document.createElement('div')
    box.className = 'enemy-meter' + (enemy.spec.rank === 'elite' ? ' armor' : '')
    box.innerHTML = '<span class="enemy-break">破防</span><span class="enemy-hp"><i></i></span><span class="enemy-posture"><i></i></span>'
    this.host.appendChild(box)
    const meter = {
      box,
      hp: box.querySelector<HTMLElement>('.enemy-hp i')!,
      posture: box.querySelector<HTMLElement>('.enemy-posture i')!,
      occluded: false,
    }
    this.meters.set(enemy, meter)
    return meter
  }
}
