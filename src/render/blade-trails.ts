import * as T from 'three'
import type { BladeTrailStyle } from '../weapons/module'

const lifetimes = [.108, .119, .158, .137, .155, .129, .142] as const
const capacity = 768
const radial = [0, 1, 1, 0, 1, 0]
const row = [0, 0, 1, 0, 1, 1]
type Sample = {root:T.Vector3; tip:T.Vector3; time:number; length:number}
type Head = { slot: number; id: number; used: number; samples: Sample[]; start: number; spans: number }
const rootCurve=new T.CatmullRomCurve3([],false,'centripetal')
const tipCurve=new T.CatmullRomCurve3([],false,'centripetal')
const rowRoot=[new T.Vector3(),new T.Vector3()],rowTip=[new T.Vector3(),new T.Vector3()]
const preRoot=new T.Vector3(),preTip=new T.Vector3(),postRoot=new T.Vector3(),postTip=new T.Vector3()
const before = new T.Vector3(), after = new T.Vector3()

function segment(curve: T.CatmullRomCurve3, key: 'root' | 'tip', a: Sample | undefined,
  b: Sample, c: Sample, d: Sample | undefined, pre: T.Vector3, post: T.Vector3) {
  curve.points[0] = a?.[key] ?? pre.copy(b[key]).multiplyScalar(2).sub(c[key])
  curve.points[1] = b[key]
  curve.points[2] = c[key]
  curve.points[3] = d?.[key] ?? post.copy(c[key]).multiplyScalar(2).sub(b[key])
}
const vertex = `
attribute vec4 trace;
attribute float style;
uniform float tipTravel[32];
varying float behind;
varying vec4 blade;
varying float strokeStyle, playerWeapon;
void main() {
  blade = trace;
  playerWeapon = step(512.0, style);
  float slotStyle = mod(style, 512.0);
  strokeStyle = mod(slotStyle, 16.0);
  behind = max(0.0, tipTravel[int(floor(slotStyle/16.0))] - trace.w);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
const fragment = `
uniform float now, strength, playerWidth, playerDecay;
uniform vec3 playerEdge, playerSmoke, playerHot;
varying float behind;
varying vec4 blade;
varying float strokeStyle, playerWeapon;
float filament(float offset, float width) {
  float aa = max(.001, fwidth(offset) * .55);
  return (1.0 - smoothstep(max(0.0, width-aa), width+aa, abs(offset))) * min(1.0, width/aa);
}
void main() {
  float age = clamp((now-blade.y)/blade.z, 0.0, 1.0);
  if (age >= 1.0) discard;
  float r = blade.x, travel = blade.w;
  float stage = mod(strokeStyle, 8.0);
  float weight = 1.0 - step(.45, min(abs(stage-2.0), abs(stage-4.0)));
  float followup = step(8.0,strokeStyle);
  float edge = .986 - mix(.038,.023,playerWeapon) * age * age;
  float depth = (edge-r) / mix(1.0, playerWidth, playerWeapon);
  // Distances are blade-relative. The wet edge stays true to the measured tip.
  // Fine dry gaps drift along the stroke instead of stepping across a noise grid.
  // A very fast cut can travel several metres before an old sample ages a single frame.
  // Spend the polished edge on the blade itself; distance since passage dries the rest.
  float reach = 1.0 + playerWeapon * (.86+.31*weight+.15*followup);
  float wet = 1.0-smoothstep(.08,(.76+.12*weight)*reach,behind);
  float reserve = 1.0-smoothstep(.46,(1.68+.16*weight)*reach,behind);
  float gaps = smoothstep(-.28,.61,sin(travel*14.6+.74*sin(travel*28.0)));
  float rim = filament(depth-.010, mix(.003,.0064+.0008*weight,wet) * (1.+playerWeapon*.42));
  float fade = smoothstep(0.0,.13,travel) * exp(-mix(3.2, playerDecay, playerWeapon)*age) * (1.0-smoothstep(.65,1.0,age));
  float heat = followup * (1.0-smoothstep(.10,.62,age));
  vec3 color;
  float alpha;
  if (playerWeapon > .5) {
    // Taper both ends by physical distance. A shaded inner lip keeps the
    // bright edge legible against snow and the white cape.
    float brush = smoothstep(0.,.55,travel)*reserve;
    float band = .030 + brush*(.161+.065*weight+.025*heat);
    float wash = (1.-smoothstep(.018,band,depth))*smoothstep(-.006,.014,depth);
    float lip = filament(depth-.030, .011)*brush;
    float afterEdge = filament(depth-band*.76,.0038)*brush;
    float glint = rim*(1.12*wet+.55*(1.-wet)*brush);
    float mist = max(.43*lip,.42*wash*brush);
    float wisp = afterEdge*(.18+.38*gaps);
    float light = max(glint,wisp);
    vec3 silver = mix(playerEdge,playerHot,heat);
    color = mix(mix(playerSmoke,silver,.29),silver*(1.4+1.18*wet),light/max(.001,light+mist));
    alpha = min(.98,light+mist);
  } else {
    float fiber = sin(travel*15.0 + r*20.0) * .005;
    float thread = filament(depth-.047-fiber, .005) * smoothstep(-.7,.4,sin(travel*12.0+age*1.4));
    float inner = .135 + .046*weight + .017*sin(travel*11.0);
    float ink = smoothstep(.012,.044,depth) * (1.0-smoothstep(.048,inner,depth));
    float dry = .4 + .6*smoothstep(-.6,.7,sin(depth*365.0 + 1.3*sin(travel*11.0)));
    float edgeInk = wet + (1.0-wet) * reserve * gaps * .24;
    float airInk = reserve * (.40+.60*wet);
    vec3 silver = mix(vec3(.74,.79,.80), vec3(.90,.86,.79), heat);
    color = mix(vec3(.15,.18,.19),silver,max(rim,thread*.49));
    color = mix(color,vec3(.73,.62,.45), heat*filament(depth-.021,.003)*.64);
    alpha = max(rim*(.62+.04*weight)*edgeInk,max(thread*.19,ink*dry*.11)*airInk);
  }
  alpha *= fade*strength;
  if (alpha < .005) discard;
  gl_FragColor = vec4(color,alpha);
  #include <colorspace_fragment>
}`

// Fixed-size GPU history. Disjoint weapons and projectile echoes keep independent endpoints.
export class BladeTrails {
  readonly mesh: T.Mesh
  private geo = new T.BufferGeometry()
  private material: T.ShaderMaterial
  private positions = new Float32Array(capacity * 6 * 3)
  private traces = new Float32Array(capacity * 6 * 4)
  private styles = new Float32Array(capacity * 6)
  private readonly tipTravel = new Float32Array(32)
  private readonly heads: Head[] = Array.from({ length: this.tipTravel.length }, (_, slot) => ({
    slot, id: 0, used: 0, start: 0, spans: 0,
    samples: Array.from({ length: 4 }, () => ({ root: new T.Vector3(), tip: new T.Vector3(), time: 0, length: 0 })),
  }))
  private cursor = 0
  private count = 0
  private time = 0
  private expires = 0
  private weaponStyle?: BladeTrailStyle
  private longestWeaponTrail = 0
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
      uniforms: {
        now: { value: 0 }, strength: { value: 1 }, tipTravel: { value: this.tipTravel },
        playerWidth: { value: 1 }, playerDecay: { value: 3.2 }, playerEdge: { value: new T.Color(.74,.79,.80) },
        playerSmoke: { value: new T.Color(.15,.18,.19) }, playerHot: { value: new T.Color(.90,.86,.79) },
      },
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
  setWeaponStyle(style: BladeTrailStyle) {
    this.weaponStyle = style
    this.longestWeaponTrail = Math.max(...style.lifetimes)
    const u = this.material.uniforms
    u.playerEdge.value.setHex(style.edgeColor)
    u.playerHot.value.setHex(style.hotColor)
    u.playerSmoke.value.setHex(style.smokeColor)
    u.playerWidth.value = style.width
    u.playerDecay.value = style.decay
  }
  // Draw the newest socket immediately. On the next tick its real next neighbour replaces
  // the extrapolated tangent on the previous segment; both endpoints remain exact.
  private strip(a:Sample|undefined,b:Sample,c:Sample,d:Sample|undefined,start:number,spans:number,lifetime:number,style:number){
    segment(rootCurve, 'root', a, b, c, d, preRoot, postRoot)
    segment(tipCurve, 'tip', a, b, c, d, preTip, postTip)
    rowRoot[0].copy(b.root);rowTip[0].copy(b.tip)
    for(let j=0;j<spans;j++){
      const u=(j+1)/spans
      rootCurve.getPoint((1+u)/3,rowRoot[1]);tipCurve.getPoint((1+u)/3,rowTip[1])
      for(let k=0;k<6;k++){
        const head=row[k],t=(j+head)/spans,i=((start+j)%capacity)*6+k
        ;(radial[k]===1?rowTip:rowRoot)[head].toArray(this.positions,3*i)
        this.traces[4*i]=radial[k]
        this.traces[4*i+1]=b.time+(c.time-b.time)*t
        this.traces[4*i+2]=lifetime
        this.traces[4*i+3]=b.length+(c.length-b.length)*t
        this.styles[i]=style
      }
      rowRoot[0].copy(rowRoot[1]);rowTip[0].copy(rowTip[1])
    }
  }
  add(root: T.Vector3, tip: T.Vector3, id: number, stage: number, burn = false) {
    let head: Head | undefined
    let free: Head | undefined
    for (let i = 0; i < this.heads.length; i++) {
      const entry = this.heads[i]
      if (entry.used && entry.id === id) { head = entry; break }
      if (!free && !entry.used) free = entry
    }
    if (!head) {
      if (!free) return false
      head = free
      head.id = id
      this.tipTravel[head.slot] = 0
      head.used = 1
      const sample = head.samples[0]
      sample.root.copy(root)
      sample.tip.copy(tip)
      sample.time = this.time
      sample.length = 0
      return false
    }
    const h = head.samples, count = head.used, b = h[count - 1], a = h[count - 2]
    const distance = b.tip.distanceTo(tip)
    if (distance < .00002 && b.root.distanceToSquared(root) < 1e-9) return false
    const c = h[count]
    c.root.copy(root)
    c.tip.copy(tip)
    c.time = this.time
    c.length = b.length + distance
    this.tipTravel[head.slot] = c.length
    const custom = id >= 0 ? this.weaponStyle : undefined
    const lifetime = custom?.lifetimes[stage] ?? lifetimes[stage] ?? lifetimes[0]
    const style = head.slot * 16 + stage + (burn ? 8 : 0) + (custom ? 512 : 0)
    if (a && this.cursor - head.start < capacity - head.spans)
      this.strip(h[count - 3], a, b, c, head.start, head.spans, lifetime, style)
    head.start = this.cursor
    const turn = a ? before.subVectors(b.tip, a.tip).angleTo(after.subVectors(tip, b.tip)) : 0
    head.spans = Math.min(18, Math.max(4, Math.ceil(distance / .052), Math.ceil(turn / .095)))
    this.strip(a, b, c, undefined, head.start, head.spans, lifetime, style)
    this.cursor += head.spans
    this.count = Math.min(capacity, this.count + head.spans)
    if (count === 3) {
      const oldest = h[0]
      h[0] = h[1]; h[1] = h[2]; h[2] = c; h[3] = oldest
    } else head.used++
    this.expires=Math.max(this.expires,this.time+lifetime)
    this.geo.setDrawRange(0,this.count*6)
    this.geo.attributes.position.needsUpdate=this.geo.attributes.trace.needsUpdate=this.geo.attributes.style.needsUpdate=true
    this.mesh.visible=true
    return Math.floor(c.length/.58)>Math.floor(b.length/.58)
  }
  update(dt: number) {
    this.time += dt
    this.material.uniforms.now.value = this.time
    for (const head of this.heads)
      if (head.used && this.time - head.samples[head.used - 1].time > Math.max(.21, head.id >= 0 ? this.longestWeaponTrail : 0)) head.used = 0
    if (this.time >= this.expires && this.count) {
      this.cursor = this.count = 0
      this.mesh.visible = false
      this.geo.setDrawRange(0, 0)
    }
  }
  setReduced(reduced: boolean) { this.material.uniforms.strength.value = reduced ? .62 : 1 }
  dispose() {
    this.mesh.removeFromParent()
    this.material.dispose()
    this.geo.dispose()
  }
  clear() {
    for (const head of this.heads) head.used = 0
    this.time = this.expires = this.cursor = this.count = 0
    this.material.uniforms.now.value = 0
    this.mesh.visible = false
    this.geo.setDrawRange(0, 0)
  }
}
