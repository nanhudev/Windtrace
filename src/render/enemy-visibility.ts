import { Material, Mesh, Object3D, Vector3 } from 'three'
import type { Enemy } from '../actors/enemy'
import { clamp, damp } from '../core/config'

const coverageSteps = 16

export class EnemyVisibility {
  private visibility = new WeakMap<Object3D, number>()
  private variants = Array.from({ length: coverageSteps }, () => new Map<Material, Material>())
  private swaps: { mesh: Mesh; material: Material | Material[] }[] = []

  apply(
    enemies: readonly Enemy[],
    camera: Vector3,
    player: Vector3,
    eye: number,
    dt: number,
    displayFor?: (enemy: Enemy) => Object3D | undefined,
  ) {
    const x = player.x - camera.x,
      z = player.z - camera.z,
      lengthSquared = x * x + z * z

    for (const enemy of enemies) {
      const { root } = enemy.rig
      if (!root.visible) continue
      const p = root.position,
        dx = p.x - camera.x,
        dz = p.z - camera.z,
        { r, h } = enemy.spec,
        along = (dx * x + dz * z) / Math.max(lengthSquared, 0.001),
        side = Math.hypot(dx - x * along, dz - z * along),
        lineHeight = camera.y + (player.y + 1.28 - camera.y) * along

      const nearBody = lineHeight >= p.y - 0.1 && lineHeight <= p.y + h + 0.24,
        coversHero = along > 0 && along < 1 && side < r + 0.37 && nearBody,
        corridor = coversHero ? clamp((side - r * 0.83) / 0.46, 0.18, 1) : 1
      const containsEyeHeight = camera.y >= p.y - 0.12 && camera.y <= p.y + h + 0.28,
        near = containsEyeHeight ? clamp((Math.hypot(dx, dz) - r - 0.13) / 0.65, 0.04, 1) : 1,
        orbit = Math.min(corridor, near)
      const target = orbit * (1 - eye) + near * eye,
        current = this.visibility.get(root) ?? 1,
        opacity = damp(current, target, target < current ? 24 : 11, dt)
      this.visibility.set(root, opacity)

      const step = clamp(Math.round(opacity * coverageSteps), 0, coverageSteps)
      if (step >= coverageSteps) continue
      this.fade(root, step)
      const display = displayFor?.(enemy)
      if (display) this.fade(display, step)
    }
  }

  restore() {
    for (const entry of this.swaps) entry.mesh.material = entry.material
    this.swaps.length = 0
  }

  private fade(root: Object3D, step: number) {
    root.traverseVisible((object) => {
      if (!(object instanceof Mesh) || !object.layers.isEnabled(0)) return
      const material = object.material
      object.material = Array.isArray(material)
        ? material.map((part) => this.variant(part, step))
        : this.variant(material, step)
      this.swaps.push({ mesh: object, material })
    })
  }

  private variant(original: Material, step: number) {
    const cache = this.variants[step]
    const existing = cache.get(original)
    if (existing) return existing

    const material = original.clone()
    material.opacity *= step / coverageSteps
    material.alphaHash = true
    material.onBeforeCompile = (shader, renderer) => {
      original.onBeforeCompile(shader, renderer)
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <alphahash_fragment>',
        `vec2 tile = mod(floor(gl_FragCoord.xy), 4.0);
         vec2 lo = mod(tile, 2.0);
         vec2 hi = floor(tile / 2.0);
         float cover = (4.0 * mod(dot(lo, vec2(3.0, 2.0)), 4.0)
           + mod(dot(hi, vec2(3.0, 2.0)), 4.0) + 0.5) / 16.0;
         if (diffuseColor.a < cover) discard;`,
      )
    }
    material.customProgramCacheKey = () => original.customProgramCacheKey() + '-view-coverage'
    cache.set(original, material)
    const release = () => {
      original.removeEventListener('dispose', release)
      cache.delete(original)
      material.dispose()
    }
    original.addEventListener('dispose', release)
    return material
  }
}
