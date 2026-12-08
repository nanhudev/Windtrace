import * as T from 'three'
import { clamp, rng } from '../core/config'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { groundSun, sunDirection } from '../render/daylight'
import { cloudShader, cloudUniforms } from './clouds'
import type { FloraSource } from './meadow'
import { height, towerSite } from './terrain'

const windborneLimit = 64

function sunlitAir() {
  const orientation = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), sunDirection)
  const volumes = [
    { x: -2.0, z: -16.2, y: .15, length: 12.2, width: 1.33, opacity: .069 },
    { x: 24.9, z: -25.5, y: .20, length: 10.4, width: 1.17, opacity: .060 },
    { x: towerSite.x + 2.4, z: towerSite.z - 1.35,
      y: towerSite.crown + .65, length: 15.8, width: 1.95, opacity: .082 },
  ]
  const parts = volumes.map(({x,z,y,length,width,opacity}) => {
    const mesh = new T.CylinderGeometry(width * .64, width, length, 16, 3, true)
    const alpha = new Float32Array(mesh.getAttribute('position').count).fill(opacity)
    mesh.setAttribute('shaftOpacity', new T.BufferAttribute(alpha, 1))
    mesh.translate(0, length * .5, 0)
    mesh.applyQuaternion(orientation)
    mesh.translate(x, height(x,z) + y, z)
    return mesh
  })
  const geo = mergeGeometries(parts)
  for (const part of parts) part.dispose()
  const material = new T.ShaderMaterial({
    uniforms: { ...cloudUniforms, sunAxis: { value: sunDirection } },
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `
      attribute float shaftOpacity;
      varying vec3 airPoint, airNormal;
      varying vec2 beamUV;
      varying float opacity;
      void main() {
        airPoint=(modelMatrix*vec4(position,1.)).xyz;
        airNormal=mat3(modelMatrix)*normal;
        beamUV=uv;
        opacity=shaftOpacity;
        gl_Position=projectionMatrix*viewMatrix*vec4(airPoint,1.);
      }`,
    fragmentShader: `
      ${cloudShader}
      uniform vec3 sunAxis;
      varying vec3 airPoint, airNormal;
      varying vec2 beamUV;
      varying float opacity;
      void main() {
        vec3 ray=cameraPosition-airPoint;
        float depth=length(ray);
        float facing=max(0., dot(normalize(airNormal), ray/max(.001,depth)));
        float rim=smoothstep(.09,.96,facing);
        float shaping=smoothstep(0.,.24,beamUV.y) * (1.-smoothstep(.43,1.,beamUV.y));
        float range=smoothstep(1.1,6.,depth)*(1.-smoothstep(70.,125.,depth));
        float sun=cloudLight(airPoint.xz-airPoint.y*sunAxis.xz/sunAxis.y);
        gl_FragColor=vec4(.93,.77,.48,opacity*rim*rim*shaping*range*sun);
      }`,
  })
  const air = new T.Mesh(geo, material)
  air.name = 'SunlitAir'
  air.renderOrder = 1
  return air
}

export class Air {
  private pollen: T.Points
  private pollenLight: Float32Array
  private pos: Float32Array
  private seed: Float32Array
  private drifting: T.InstancedMesh
  private flight: { source: FloraSource; phase: number; period: number; drift: number; color: T.Color }[]
  private particle = new T.Object3D()
  constructor(scene: T.Scene, sources: FloraSource[]) {
    const random = rng(809)
    scene.add(sunlitAir())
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
    const colors = ['#ae472f', '#be593b', '#96634b'].map(hex => new T.Color(hex))
    const straw = new T.Color('#eee1bb')
    this.flight = sources.flatMap(source => Array.from({ length: source.petal ? 2 : 1 }, () => ({
      source,
      phase: random() * 7,
      period: 2.3 + random() * 3.4,
      drift: 0.75 + random() * 0.64,
      color: source.petal ? colors[Math.floor(random() * colors.length)] : straw,
    })))
  }
  update(t: number, player: T.Vector3) {
    for (let i = 0; i < this.pos.length; i += 3) {
      const x = this.seed[i] * 48 + t * 0.38 - player.x,
        z = this.seed[i + 2] * 48 + t * 0.175 - player.z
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
      const z = anchorZ + age * flake.drift * 1.2 + age * Math.cos(t * 1.8 + flake.phase) * 0.33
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
