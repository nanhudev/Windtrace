import * as T from 'three'
import { rng } from '../core/config'
import { height } from './terrain'
// Local shafts under the two old trees. Their feathered cross sections fade at either end.
export class Air {
  private pollen: T.Points
  private shafts: T.ShaderMaterial
  private pos: Float32Array
  private seed: Float32Array
  constructor(scene: T.Scene) {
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
              ax + (1 - u) * h * 0.78 + Math.cos(ang) * rad * (1.52 - u * 0.8),
              y + h * u + 0.14,
              az - (1 - u) * h * 0.49 + Math.sin(ang) * rad * (1.52 - u * 0.8),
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
        'uniform float time;varying vec2 u;varying vec3 w;void main(){float fade=sin(3.14159*u.y)*(.7+.3*sin(w.x*1.7+time*.41));gl_FragColor=vec4(.98,.77,.39,fade*.038);}',
    })
    const shafts = new T.Mesh(shaftGeo, this.shafts)
    shafts.renderOrder = 1
    scene.add(shafts)
    this.seed = new Float32Array(160 * 3)
    for (let i = 0; i < this.seed.length; i++) this.seed[i] = random()
    this.pos = new Float32Array(this.seed.length)
    const geo = new T.BufferGeometry()
    geo.setAttribute(
      'position',
      new T.BufferAttribute(this.pos, 3).setUsage(T.DynamicDrawUsage),
    )
    const mat = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      vertexShader:
        'void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;gl_PointSize=clamp(16./max(1.,-mv.z),1.,3.3);}',
      fragmentShader:
        'void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(1.0,.91,.58,(1.-smoothstep(.10,.5,d))*.53);}',
    })
    this.pollen = new T.Points(geo, mat)
    this.pollen.frustumCulled = false
    this.pollen.renderOrder = 2
    scene.add(this.pollen)
  }
  update(t: number, player: T.Vector3) {
    this.shafts.uniforms.time.value = t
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
    }
    this.pollen.geometry.attributes.position.needsUpdate = true
  }
}
