import * as T from 'three'
import { clamp, rng } from '../core/config'
import { groundSun } from '../render/daylight'
import type { FloraSource } from './meadow'
import { height } from './terrain'

const windborneLimit = 64

function windBeacon() {
  const crown = new T.Vector3(26.0, height(26, -43) + 10.65, -43)
  const column = 13
  const geo = new T.CylinderGeometry(0.31, 1.29, column, 12, 1, true)
  const mat = new T.ShaderMaterial({
    uniforms: { time: { value: 0 }, crown: { value: crown } },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec3 beamPoint;
      varying float heightOnBeam;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.);
        beamPoint = w.xyz;
        heightOnBeam = uv.y;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      uniform float time;
      uniform vec3 crown;
      varying vec3 beamPoint;
      varying float heightOnBeam;
      void main() {
        float radial = max(0., dot(normalize(beamPoint.xz - crown.xz), normalize(cameraPosition.xz - beamPoint.xz)));
        float fade = smoothstep(.0,.09,heightOnBeam) * (1. - smoothstep(.44,1.,heightOnBeam));
        float shimmer = .83 + .12 * sin(heightOnBeam * 13. - time * .54) + .05 * cos(time * 1.5);
        float range = length(cameraPosition.xz - crown.xz);
        float haze = smoothstep(5.,12.,range) * (1. - smoothstep(83.,133.,range));
        gl_FragColor = vec4(.91, .74, .39, .24 * shimmer * haze * fade * radial * radial);
      }`,
  })
  const beam = new T.Mesh(geo, mat)
  beam.name = 'QuietWindTowerBeacon'
  beam.position.copy(crown)
  beam.position.y += column * 0.5
  return beam
}

// Local shafts under the two old trees. Their feathered cross sections fade at either end.
export class Air {
  private pollen: T.Points
  private pollenLight: Float32Array
  private shafts: T.ShaderMaterial
  private pos: Float32Array
  private seed: Float32Array
  private drifting: T.InstancedMesh
  private beacon = windBeacon()
  private flight: { source: FloraSource; phase: number; period: number; drift: number; color: T.Color }[]
  private particle = new T.Object3D()
  constructor(scene: T.Scene, sources: FloraSource[]) {
    scene.add(this.beacon)
    const random = rng(809),
      shaftGeo = new T.BufferGeometry(),
      p: number[] = [],
      uv: number[] = []
    for (const [x, z, s] of [
      [-11, -12, 1.62],
      [17, -22, 1.3],
    ]) {
      const y = height(x, z)
      for (let k = 0; k < 5; k++) {
        const ax = x + (random() - 0.5) * 5 * s,
          az = z + (random() - 0.5) * 3.3 * s,
          h = (3.8 + random() * 1.4) * s,
          rad = (0.18 + random() * 0.37) * s
        for (let i = 0; i < 7; i++) {
          const a = (6.283 * i) / 7,
            b = (6.283 * (i + 1)) / 7,
            point = (ang: number, u: number) => [
              ax + (1 - u) * h * 2 + Math.cos(ang) * rad * (1.52 - u * 0.8),
              y + h * u + 0.14,
              az - (1 - u) * h * 1.055 + Math.sin(ang) * rad * (1.52 - u * 0.8),
            ]
          for (const [ang, v, w] of [
            [a, 0, 0],
            [b, 0, 1],
            [b, 1, 1],
            [a, 0, 0],
            [b, 1, 1],
            [a, 1, 0],
          ]) {
            p.push(...point(ang, v))
            uv.push(w, v)
          }
        }
      }
    }
    shaftGeo.setAttribute('position', new T.Float32BufferAttribute(p, 3))
    shaftGeo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    this.shafts = new T.ShaderMaterial({
      uniforms: { time: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: T.FrontSide,
      blending: T.AdditiveBlending,
      vertexShader:
        'varying vec2 u;varying vec3 w;void main(){u=uv;w=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:
        'uniform float time;varying vec2 u;varying vec3 w;void main(){float fade=sin(3.14159*u.y)*(.7+.3*sin(w.x*1.7+time*.41));gl_FragColor=vec4(.98,.77,.39,fade*.027);}',
    })
    const shafts = new T.Mesh(shaftGeo, this.shafts)
    shafts.renderOrder = 1
    scene.add(shafts)
    this.seed = new Float32Array(112 * 3)
    for (let i = 0; i < this.seed.length; i++) this.seed[i] = random()
    this.pos = new Float32Array(this.seed.length)
    this.pollenLight = new Float32Array(this.seed.length / 3)
    const geo = new T.BufferGeometry()
    geo.setAttribute(
      'position',
      new T.BufferAttribute(this.pos, 3).setUsage(T.DynamicDrawUsage),
    )
    geo.setAttribute('sunlight', new T.BufferAttribute(this.pollenLight, 1).setUsage(T.DynamicDrawUsage))
    const mat = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader:
        `attribute float sunlight;varying float light;varying float fade;
        void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;
        gl_PointSize=clamp(12./max(1.,-mv.z),1.,3.);light=sunlight;fade=1.-smoothstep(6.,19.,-mv.z);}`,
      fragmentShader:
        `varying float light;varying float fade;
        void main(){float d=length(gl_PointCoord-.5);float alpha=(1.-smoothstep(.12,.5,d))*fade*light;
        gl_FragColor=vec4(mix(vec3(.35,.31,.19),vec3(.86,.68,.38),light),alpha*.58);}`,
    })
    this.pollen = new T.Points(geo, mat)
    this.pollen.frustumCulled = false
    this.pollen.renderOrder = 2
    scene.add(this.pollen)

    const petal = new T.BufferGeometry()
    petal.setAttribute('position', new T.Float32BufferAttribute([
      0, -0.5, 0, -0.46, 0.08, 0.05, 0, 0.64, 0.17,
      0, -0.5, 0, 0, 0.64, 0.17, 0.4, 0.13, -0.12,
    ], 3))
    petal.computeVertexNormals()
    this.drifting = new T.InstancedMesh(petal, new T.MeshStandardMaterial({ roughness: 0.86, side: T.DoubleSide }), windborneLimit)
    this.drifting.name = 'WindbornePetalsAndSeeds'
    this.drifting.receiveShadow = true
    this.drifting.frustumCulled = false
    this.drifting.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.drifting.count = 0
    scene.add(this.drifting)
    const colors = ['#dc805a', '#dbb477', '#bb9470'].map(hex => new T.Color(hex))
    const straw = new T.Color('#c6b67c')
    this.flight = sources.flatMap(source => Array.from({ length: source.petal ? 2 : 1 }, () => ({
      source,
      phase: random() * 7,
      period: 2.3 + random() * 3.4,
      drift: 0.75 + random() * 0.64,
      color: source.petal ? colors[Math.floor(random() * colors.length)] : straw,
    })))
  }
  update(t: number, player: T.Vector3) {
    this.shafts.uniforms.time.value = t
    this.beacon.material.uniforms.time.value = t
    for (let i = 0; i < this.pos.length; i += 3) {
      const x = this.seed[i] * 48 + t * 0.38 - player.x,
        z = this.seed[i + 2] * 48 + t * 0.09 - player.z
      this.pos[i] = player.x + (((x % 48) + 48) % 48) - 24
      this.pos[i + 2] = player.z + (((z % 48) + 48) % 48) - 24
      this.pos[i + 1] =
        height(this.pos[i], this.pos[i + 2]) +
        0.35 +
        this.seed[i + 1] * 3.5 +
        0.25 * Math.sin(t * 0.9 + i)
      this.pollenLight[i / 3] = groundSun(this.pos[i], this.pos[i + 2])
    }
    this.pollen.geometry.attributes.position.needsUpdate = true
    this.pollen.geometry.attributes.sunlight.needsUpdate = true

    let count = 0
    for (const flake of this.flight) {
      const [anchorX, anchorY, anchorZ] = flake.source.position
      const distance = Math.hypot(anchorX - player.x, anchorZ - player.z)
      if (distance > 21 || count >= windborneLimit) continue
      const age = ((t + flake.phase) % flake.period) / flake.period
      const wobble = Math.sin(age * 14 + flake.phase)
      const x = anchorX + age * flake.drift * 2.6 + age * wobble * 0.23
      const z = anchorZ + age * flake.drift * 0.82 + age * Math.cos(t * 1.8 + flake.phase) * 0.33
      const y = anchorY + Math.sin(Math.PI * age) * flake.drift * 0.53 - age * age * 0.4
      const fade = Math.sin(Math.PI * age) * clamp((21 - distance) / 6, 0, 1)
      const size = (flake.source.petal ? 0.062 : 0.042) * fade
      this.particle.position.set(x, Math.max(height(x, z) + 0.025, y), z)
      this.particle.rotation.set(age * 6.8 + wobble * 0.33, flake.phase + age * 9, wobble * 1.2)
      this.particle.scale.set(size * (flake.source.petal ? 1 : 0.41), size, size)
      this.particle.updateMatrix()
      this.drifting.setMatrixAt(count, this.particle.matrix)
      this.drifting.setColorAt(count, flake.color)
      count++
    }
    this.drifting.count = count
    this.drifting.instanceMatrix.needsUpdate = true
    if (this.drifting.instanceColor) this.drifting.instanceColor.needsUpdate = true
  }
}
