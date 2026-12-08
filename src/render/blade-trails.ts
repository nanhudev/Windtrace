import * as T from 'three'
import { WIND_SLASH_STAGE } from '../core/config'

const lifetimes = [0.143, 0.167, 0.225, 0.192, 0.31] as const
const capacity = 160
const radial = [0, 1, 1, 0, 1, 0]
const current = [false, false, true, false, true, true]
type Head = { root: T.Vector3; tip: T.Vector3; time: number; length: number }
const vertex = `
attribute vec4 trace;
attribute float style;
varying vec4 blade;
varying float strokeStyle;
void main() {
  blade = trace;
  strokeStyle = style;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
const fragment = `
uniform float now;
varying vec4 blade;
varying float strokeStyle;
float line(float r, float center, float width) {
  float aa = max(fwidth(r)*0.8, 0.0014);
  return 1.0 - smoothstep(width, width+aa, abs(r-center));
}
vec4 windSlash(float r, float flow, float age) {
  float end = 0.972 - 0.063*age;
  float fade = (1.0-smoothstep(0.14,1.0,age)) * smoothstep(0.025,0.65,flow);
  float wave = sin(flow*5.1-12.0*r);
  float body = smoothstep(0.25+0.08*wave,0.71,r) * (1.0-smoothstep(end-0.022,end+0.006,r));
  float rim = line(r,end-0.017,0.012);
  float halo = line(r,end-0.040,0.039);
  float ember = line(r,end-0.102-0.018*sin(5.0*flow),0.009);
  float thread = line(r,end-0.242-0.065*sin(2.7*flow),0.007) * smoothstep(-0.5,0.7,wave);
  float shear = smoothstep(-0.6,0.75,sin(flow*14.0+42.0*r+wave));
  vec3 color = mix(vec3(0.065,0.036,0.14),vec3(1.32,0.36,2.63),body*(0.46+0.30*shear));
  color = mix(color,vec3(2.86,0.74,4.45),max(halo*0.72,ember));
  color = mix(color,vec3(3.83,3.57,4.61),max(rim,thread*0.72));
  float alpha = max(body*(0.23+0.13*shear),max(halo*0.37,max(rim,thread*0.82)));
  return vec4(color,alpha*fade);
}
void main() {
  float age = clamp((now-blade.y)/blade.z, 0.0, 1.0);
  if(age >= 1.0) discard;
  float r=blade.x, flow=blade.w, style=strokeStyle;
  if(style > ${(WIND_SLASH_STAGE - 0.5).toFixed(1)}) {
    gl_FragColor = windSlash(r,flow,age);
    if(gl_FragColor.a < 0.012) discard;
    return;
  }
  float spin = 1.0-step(0.45, abs(style-2.0));
  float gold = step(2.5, style);
  float diagonal = 1.0-step(0.45, abs(style-1.0));
  float inkIn = smoothstep(0.0, 0.45, flow);
  float fade = (1.0-age*age) * inkIn;
  float end = 0.985 - 0.072*age*age;
  float rim = line(r, end-0.016, 0.008+0.003*spin+0.005*gold);
  float wake = smoothstep(end-0.152-0.045*spin,end-0.028,r)
    * (1.0-smoothstep(end-0.031,end,r));
  vec3 tint = mix(vec3(0.22,1.24,1.28),vec3(0.41,0.87,1.53),diagonal);
  tint = mix(tint,vec3(1.45,0.8,0.28),spin*0.36);
  tint = mix(tint,vec3(2.0,1.02,0.27),gold);
  vec3 color = mix(tint,mix(vec3(1.58,2.45,2.5),vec3(3.0,1.94,0.82),gold),rim);
  float alpha = max(wake*0.23*(1.0-age),rim*(0.74+0.18*gold));
  alpha *= fade * (1.0-smoothstep(end-0.002, end+0.01, r));
  if(alpha < 0.012) discard;
  gl_FragColor = vec4(color,alpha);
}`

// Fixed-size GPU history. Disjoint weapons and projectile echoes keep independent endpoints.
export class BladeTrails {
  readonly mesh: T.Mesh
  private geo = new T.BufferGeometry()
  private material: T.ShaderMaterial
  private positions = new Float32Array(capacity * 6 * 3)
  private traces = new Float32Array(capacity * 6 * 4)
  private styles = new Float32Array(capacity * 6)
  private heads = new Map<number, Head>()
  private cursor = 0
  private count = 0
  private time = 0
  private expires = 0
  constructor() {
    this.geo.setAttribute(
      'position',
      new T.BufferAttribute(this.positions, 3).setUsage(T.DynamicDrawUsage),
    )
    this.geo.setAttribute(
      'trace',
      new T.BufferAttribute(this.traces, 4).setUsage(T.DynamicDrawUsage),
    )
    this.geo.setAttribute(
      'style',
      new T.BufferAttribute(this.styles, 1).setUsage(T.DynamicDrawUsage),
    )
    this.geo.setDrawRange(0, 0)
    this.material = new T.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      uniforms: { now: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
    })
    this.mesh = new T.Mesh(this.geo, this.material)
    this.mesh.frustumCulled = false
    this.mesh.visible = false
    this.mesh.renderOrder = 3
  }
  add(root: T.Vector3, tip: T.Vector3, id: number, stage: number) {
    const last = this.heads.get(id)
    if (!last) {
      this.heads.set(id, {
        root: root.clone(),
        tip: tip.clone(),
        time: this.time,
        length: 0,
      })
      return false
    }
    const prevLength = last.length
    const length = prevLength + last.tip.distanceTo(tip)
    const life = lifetimes[stage]
    for (let k = 0; k < 6; k++) {
      const atHead = current[k],
        outer = radial[k] === 1,
        i = this.cursor * 6 + k
      const point = atHead ? (outer ? tip : root) : outer ? last.tip : last.root
      point.toArray(this.positions, i * 3)
      this.traces[i * 4] = radial[k]
      this.traces[i * 4 + 1] = atHead ? this.time : last.time
      this.traces[i * 4 + 2] = life
      this.traces[i * 4 + 3] = atHead ? length : prevLength
      this.styles[i] = stage
    }
    last.root.copy(root)
    last.tip.copy(tip)
    last.time = this.time
    last.length = length
    this.expires = Math.max(this.expires, this.time + life)
    this.cursor = (this.cursor + 1) % capacity
    this.count = Math.min(capacity, this.count + 1)
    this.geo.setDrawRange(0, this.count * 6)
    this.geo.attributes.position.needsUpdate =
      this.geo.attributes.trace.needsUpdate =
      this.geo.attributes.style.needsUpdate =
        true
    this.mesh.visible = true
    return Math.floor(length / 0.58) > Math.floor(prevLength / 0.58)
  }
  update(dt: number) {
    this.time += dt
    this.material.uniforms.now.value = this.time
    for (const [id, head] of this.heads)
      if (this.time - head.time > 0.24) this.heads.delete(id)
    if (this.time >= this.expires && this.count) {
      this.cursor = this.count = 0
      this.mesh.visible = false
      this.geo.setDrawRange(0, 0)
    }
  }
  clear() {
    this.heads.clear()
    this.time = this.expires = this.cursor = this.count = 0
    this.material.uniforms.now.value = 0
    this.mesh.visible = false
    this.geo.setDrawRange(0, 0)
  }
}
