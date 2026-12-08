import * as T from 'three'
import { makeMaterials } from '../maps/shared/materials'
import { meshAt } from '../maps/shared/props'
import { clamp } from '../maps/shared/terrain'
import type { Explorer } from './motion'

export class Traveler {
  readonly root = new T.Group()
  private readonly body = new T.Group()
  private readonly look = makeMaterials()
  private readonly hips: T.Group[] = []
  private readonly knees: T.Group[] = []
  private readonly shoulders: T.Group[] = []
  private readonly cape: T.Mesh
  private readonly arc: T.Mesh<T.BufferGeometry, T.ShaderMaterial>
  private phase = 0

  constructor(scene: T.Scene) {
    const cloth = this.look.surface('cloth', { color: '#6e99a0', side: T.DoubleSide })
    const cream = this.look.surface('cloth', { color: '#d5c0a0' })
    const boots = this.look.surface('bark', { color: '#706663' })
    const trim = this.look.surface('cloth', { color: '#d17352', side: T.DoubleSide })
    const steel = this.look.surface('basalt', { color: '#d4e5f1', metalness: .65, roughness: .59 })
    const dark = this.look.surface('cloth', { color: '#352a29' })
    const box = new T.BoxGeometry(1, 1, 1), sphere = new T.SphereGeometry(.50, 12, 8)
    const cylinder = new T.CylinderGeometry(.43, .52, 1, 10)
    this.root.add(this.body)
    scene.add(this.root)
    meshAt(this.body, cylinder, cloth, 0, 1.05, 0, .60, .60, .45)
    meshAt(this.body, cylinder, trim, 0, .85, 0, .60, .085, .46)
    meshAt(this.body, sphere, cloth, 0, 1.51, -.03, .64, .60, .59)
    meshAt(this.body, sphere, dark, 0, 1.47, .187, .49, .38, .16)
    meshAt(this.body, sphere, trim, 0, 1.30, .032, .62, .22, .54)
    meshAt(this.body, box, cream, -.137, 1.13, .218, .069, .235, .049, .06)
    for (const side of [-1, 1]) {
      const hip = new T.Group(), knee = new T.Group(), shoulder = new T.Group()
      hip.position.set(side * .165, .77, .033)
      meshAt(hip, cylinder, cloth, 0, -.176, 0, .225, .38, .26)
      hip.add(knee)
      knee.position.set(0, -.35, 0)
      meshAt(knee, cylinder, boots, 0, -.15, .011, .172, .33, .174)
      meshAt(knee, box, boots, 0, -.35, .083, .176, .149, .318)
      this.body.add(hip)
      this.hips.push(hip)
      this.knees.push(knee)
      shoulder.position.set(side * .292, 1.24, .012)
      const forearm = new T.Group()
      forearm.position.y = -.26
      meshAt(shoulder, cylinder, cream, 0, -.13, 0, .16, .28, .173)
      meshAt(forearm, cylinder, cloth, 0, -.080, .012, .133, .205, .15)
      meshAt(forearm, sphere, boots, 0, -.208, .012, .13, .152, .137)
      if (side === 1) {
        meshAt(forearm, cylinder, boots, .033, -.219, .015, .077, .19, .073)
        meshAt(forearm, box, cream, .031, -.294, .015, .16, .052, .107)
        const blade = meshAt(forearm, new T.CylinderGeometry(.018, .034, .83, 4), steel, .031, -.747, .025, 1.49, 1, .49)
        blade.rotation.z = -.064
      }
      forearm.rotation.x = -.21
      shoulder.add(forearm)
      this.body.add(shoulder)
      this.shoulders.push(shoulder)
    }
    const cape = new T.PlaneGeometry(1, 1, 10, 9)
    cape.boundingSphere = new T.Sphere(new T.Vector3(0, 1, -.2), 1.8)
    this.cape = meshAt(this.body, cape, cloth, 0, 0, 0)
    const line = new T.RingGeometry(1.28, 3.56, 35, 2, .18, Math.PI * 1.15)
    line.rotateX(-Math.PI / 2)
    this.arc = new T.Mesh(line, new T.ShaderMaterial({
      uniforms: { uProgress: { value: 0 } }, transparent: true, depthWrite: false, side: T.DoubleSide,
      blending: T.AdditiveBlending,
      vertexShader: `
        varying vec3 pl;
        void main() { pl = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }
      `,
      fragmentShader: `
        uniform float uProgress;
        varying vec3 pl;
        void main() {
          float r = length(pl.xz);
          float a = atan(-pl.z, pl.x);
          if (a < 0.) a += 6.28318;
          float ripple = sin(a * 2.3 + r * 4.4) * .10;
          float head = .23 + uProgress * 5.4;
          float span = smoothstep(head - 2.9, head - .95, a) * (1. - smoothstep(head - .31, head, a));
          float edge = exp(-abs(r - (3.25 + ripple)) * 19.);
          float ribbon = exp(-abs(r - (3.11 + ripple)) * 4.3) * .48;
          gl_FragColor = vec4(.47 + edge * .51, .89 + edge * .11, .88, span * (edge + ribbon) * (1. - uProgress) * .64);
        }
      `,
    }))
    this.arc.visible = false
    this.arc.position.set(0, .93, .43)
    this.arc.rotation.z = -.23
    this.root.add(this.arc)
  }
  update(dt: number, time: number, player: Explorer, renderAt: T.Vector3, attack: number) {
    const v = player.velocity, motion = player.traversal
    const pace = Math.hypot(v.x, v.z), running = clamp(pace / 5.5)
    this.phase += dt * (pace * 1.86 + .05)
    this.root.position.copy(renderAt)
    this.root.rotation.y = Math.atan2(player.orientation.x, player.orientation.z)
    this.body.position.y = (Math.cos(this.phase * 2) * .037 - .01) * running - motion.sink - player.landing * .067
    this.body.rotation.x = .09 * running - (player.grounded ? 0 : .09)
    this.body.rotation.z = motion.sliding ? .28 : Math.sin(this.phase) * running * .036 + motion.wind * .046
    const swing = attack < 1 ? Math.sin(clamp(attack * 1.19) * Math.PI) : 0
    this.body.rotation.y = -.52 * swing
    for (let i = 0; i < 2; i++) {
      const phase = this.phase + i * Math.PI, stride = Math.sin(phase)
      this.hips[i].rotation.x = motion.sliding ? -.37 + i * .29 :
        player.grounded ? stride * .79 * running : -.54 + i * .30
      this.knees[i].rotation.x = motion.sliding ? .38 : player.grounded ? Math.max(0, -stride) * .94 * running : .56
      this.shoulders[i].rotation.x = -stride * .57 * running - swing * (i ? 1.93 : .29)
      this.shoulders[i].rotation.z = (i ? .12 : -.12) + swing * (i ? -.91 : -.43) + (motion.sliding ? (i ? .63 : -.53) : 0)
    }
    this.arc.visible = attack > .085 && attack < .80
    this.arc.material.uniforms.uProgress.value = (attack - .085) / .72
    this.arc.rotation.y = -.83 + (attack * 1.42)
    const g = this.cape.geometry, pos = g.attributes.position, folds = running * .25 + motion.wind * .25
    for (let i = 0; i < pos.count; i++) {
      const u = i % 11 / 10 - .5, t = Math.floor(i / 11) / 9
      const wave = Math.sin(time * (5.4 + motion.wind * 7) - t * 7 + u * 5) * t * (.05 + folds * .37)
      pos.setXYZ(i, u * (.55 + t * .48) + motion.wind * t * t * .31,
        1.31 - t * (1.08 - folds * .88) + (Math.abs(u) ** 2 + wave) * .25,
        -.23 - t * (.16 + folds * 1.2 + running * .47) + wave + Math.cos(u * 9) * t * .076)
    }
    pos.needsUpdate = true
    g.computeVertexNormals()
  }
  dispose() {
    this.root.removeFromParent()
    const geometries = new Set<T.BufferGeometry>()
    this.root.traverse((o) => {
      if (o instanceof T.Mesh) geometries.add(o.geometry)
    })
    for (const g of geometries) g.dispose()
    this.arc.material.dispose()
    this.look.dispose()
  }
}

