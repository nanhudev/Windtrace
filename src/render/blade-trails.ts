import * as T from 'three'

const lifetimes = [.108, .119, .158, .137, .155, .129, .142] as const
const capacity = 768
const radial = [0, 1, 1, 0, 1, 0]
const current = [false, false, true, false, true, true]
type Sample = {root:T.Vector3; tip:T.Vector3; time:number; length:number}
type Head = { id: number; used: number; samples: Sample[]; start: number; spans: number }
const rootCurve=new T.CatmullRomCurve3([],false,'centripetal')
const tipCurve=new T.CatmullRomCurve3([],false,'centripetal')
const rowRoot=[new T.Vector3(),new T.Vector3()],rowTip=[new T.Vector3(),new T.Vector3()]
const preRoot=new T.Vector3(),preTip=new T.Vector3(),postRoot=new T.Vector3(),postTip=new T.Vector3()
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
void main() {
  float age = clamp((now-blade.y)/blade.z, 0.0, 1.0);
  if(age >= 1.0) discard;
  float r = blade.x, travel = blade.w;
  float stage = mod(strokeStyle, 8.0);
  float burn = step(7.9, strokeStyle) * smoothstep(.58, .91, r);
  float heavy = 1.0 - step(.45, min(abs(stage - 2.0), abs(stage - 4.0)));
  // The outer edge is the measured tip path. Broken inner strands follow the sweep.
  float grain = fract(sin(floor(r * 109.0) * 19.7 + floor(travel * 28.0) * 31.5) * 43758.5453);
  float edge = .985 - .048 * age * age;
  float rim = line(r, edge - .012, .007 + .004 * heavy);
  float ink = smoothstep(edge - .19 - .05 * heavy + grain * .03, edge - .036, r)
    * (1.0 - smoothstep(edge - .037, edge, r));
  float strand = line(r, edge - .078 - .012 * sin(travel * 13.0), .003)
    * smoothstep(.42, .74, grain);
  float fade = (1.0 - age * age) * smoothstep(0.0, .40, travel);
  vec3 wash = vec3(.34, .38, .41);
  vec3 silver = mix(vec3(.80, .85, .91), vec3(1.0, .89, .72), burn * (1.0 - age));
  vec3 color = mix(wash, silver, max(rim, strand * .7));
  float alpha = max(rim * (.63 + .08 * heavy), max(ink * (.08 + grain * .09), strand * .19)) * fade;
  if (alpha < .009) discard;
  gl_FragColor = vec4(color, alpha);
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
  private readonly heads: Head[] = Array.from({ length: 32 }, () => ({
    id: 0, used: 0, start: 0, spans: 0,
    samples: Array.from({ length: 4 }, () => ({ root: new T.Vector3(), tip: new T.Vector3(), time: 0, length: 0 })),
  }))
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
  // Draw the newest socket immediately. On the next tick its real next neighbour replaces
  // the extrapolated tangent on the previous segment; both endpoints remain exact.
  private strip(a:Sample|undefined,b:Sample,c:Sample,d:Sample|undefined,start:number,spans:number,stage:number,burn:boolean){
    const configure=(curve:T.CatmullRomCurve3,key:'root'|'tip',pre:T.Vector3,post:T.Vector3)=>{
      curve.points[0]=a?.[key]??pre.copy(b[key]).multiplyScalar(2).sub(c[key])
      curve.points[1]=b[key];curve.points[2]=c[key]
      curve.points[3]=d?.[key]??post.copy(c[key]).multiplyScalar(2).sub(b[key])
    }
    configure(rootCurve,'root',preRoot,postRoot);configure(tipCurve,'tip',preTip,postTip)
    rowRoot[0].copy(b.root);rowTip[0].copy(b.tip)
    for(let j=0;j<spans;j++){
      const u=(j+1)/spans
      rootCurve.getPoint((1+u)/3,rowRoot[1]);tipCurve.getPoint((1+u)/3,rowTip[1])
      for(let k=0;k<6;k++){
        const head=Number(current[k]),t=(j+head)/spans,i=((start+j)%capacity)*6+k
        ;(radial[k]===1?rowTip:rowRoot)[head].toArray(this.positions,3*i)
        this.traces[4*i]=radial[k]
        this.traces[4*i+1]=b.time+(c.time-b.time)*t
        this.traces[4*i+2]=lifetimes[stage]
        this.traces[4*i+3]=b.length+(c.length-b.length)*t
        this.styles[i]=stage + (burn ? 8 : 0)
      }
      rowRoot[0].copy(rowRoot[1]);rowTip[0].copy(rowTip[1])
    }
  }
  add(root: T.Vector3, tip: T.Vector3, id: number, stage: number, burn = false) {
    let head = this.heads.find(entry => entry.used && entry.id === id)
    if (!head) {
      head = this.heads.find(entry => !entry.used)
      if (!head) return false
      head.id = id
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
    if (a && this.cursor - head.start < capacity - head.spans)
      this.strip(h[count - 3], a, b, c, head.start, head.spans, stage, burn)
    head.start = this.cursor
    head.spans = Math.min(10, Math.max(4, Math.ceil(distance / .065)))
    this.strip(a, b, c, undefined, head.start, head.spans, stage, burn)
    this.cursor += head.spans
    this.count = Math.min(capacity, this.count + head.spans)
    if (count === 3) h.push(h.shift()!)
    else head.used++
    this.expires=Math.max(this.expires,this.time+lifetimes[stage])
    this.geo.setDrawRange(0,this.count*6)
    this.geo.attributes.position.needsUpdate=this.geo.attributes.trace.needsUpdate=this.geo.attributes.style.needsUpdate=true
    this.mesh.visible=true
    return Math.floor(c.length/.58)>Math.floor(b.length/.58)
  }
  update(dt: number) {
    this.time += dt
    this.material.uniforms.now.value = this.time
    for (const head of this.heads)
      if (head.used && this.time - head.samples[head.used - 1].time > .21) head.used = 0
    if (this.time >= this.expires && this.count) {
      this.cursor = this.count = 0
      this.mesh.visible = false
      this.geo.setDrawRange(0, 0)
    }
  }
  clear() {
    for (const head of this.heads) head.used = 0
    this.time = this.expires = this.cursor = this.count = 0
    this.material.uniforms.now.value = 0
    this.mesh.visible = false
    this.geo.setDrawRange(0, 0)
  }
}
