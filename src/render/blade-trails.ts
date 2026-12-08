import * as T from 'three'
import type { BladeTone } from './technique-effects'

const lifetimes = [0.143, 0.167, 0.225, 0.192, 0.218, 0.162] as const
const capacity = 768
const radial = [0, 1, 1, 0, 1, 0]
const current = [false, false, true, false, true, true]
type Sample = {root:T.Vector3; tip:T.Vector3; time:number; length:number}
type Head = {samples:Sample[]; start:number; spans:number}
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
  float r=blade.x, flow=blade.w, style=mod(strokeStyle,8.0);
  float tone=floor(strokeStyle/8.0);
  float jade=1.0-step(.45,abs(tone-1.0));
  float ember=step(1.5,tone);
  float heavy = 1.0-step(0.45,abs(style-2.0));
  float crescent = 1.0-step(0.45,abs(style-4.0));
  float gold = 1.0-step(0.45,abs(style-3.0));
  float rising = 1.0-step(0.45,abs(style-1.0));
  float iai = 1.0-step(.45,abs(style-5.0));
  float fade = (1.0-age*age) * smoothstep(0.0,0.44,flow);
  float end = .985-.072*age*age;
  float rim = line(r,end-.016,.010+.005*heavy+.006*gold+.009*crescent+.008*ember+.006*iai);
  float wake = smoothstep(end-.16-.042*heavy-.124*crescent-.098*ember,end-.03,r)
    * (1.0-smoothstep(end-.031,end,r));
  float strand = line(r,end-.083-.025*sin(flow*2.5),.0065)*max(crescent,iai*.79);
  vec3 tint = mix(vec3(.22,1.16,1.23),vec3(.41,.87,1.53),rising);
  tint = mix(tint,vec3(2.0,1.02,.27),max(gold,max(heavy*.55,iai*.72)));
  tint = mix(tint,vec3(1.44,.63,3.25),crescent);
  vec3 shine = mix(vec3(1.58,2.45,2.5),vec3(3.0,1.94,.82),gold);
  tint = mix(tint,vec3(.13,2.62,1.74),jade);
  tint = mix(tint,vec3(4.14,.63,.14),ember);
  shine = mix(mix(shine,vec3(3.7,2.5,4.54),crescent),vec3(1.42,4.0,2.95),jade);
  shine = mix(shine,vec3(3.22,2.52,1.32),max(heavy,iai));
  shine = mix(shine,vec3(4.65,2.35,.45),ember);
  vec3 color = mix(tint,shine,rim);
  float alpha = max(wake*(.23+.17*crescent+.25*ember+.17*jade)*(1.0-age),rim*(.74+.18*gold));
  alpha = max(alpha,strand*.63)*fade*(1.0-smoothstep(end-.002,end+.01,r));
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
  // Draw the newest socket immediately. On the next tick its real next neighbour replaces
  // the extrapolated tangent on the previous segment; both endpoints remain exact.
  private strip(a:Sample|undefined,b:Sample,c:Sample,d:Sample|undefined,start:number,spans:number,stage:number,tone:BladeTone){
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
        this.styles[i]=stage+(tone==='jade'?8:tone==='ember'?16:0)
      }
      rowRoot[0].copy(rowRoot[1]);rowTip[0].copy(rowTip[1])
    }
  }
  add(root:T.Vector3,tip:T.Vector3,id:number,stage:number,tone:BladeTone='default'){
    const head=this.heads.get(id)
    if(!head){
      this.heads.set(id,{samples:[{root:root.clone(),tip:tip.clone(),time:this.time,length:0}],start:0,spans:0})
      return false
    }
    const h=head.samples,count=h.length,b=h[count-1],a=h[count-2]
    const distance=b.tip.distanceTo(tip)
    if(distance<.00002 && b.root.distanceToSquared(root)<1e-9)return false
    const c={root:root.clone(),tip:tip.clone(),time:this.time,length:b.length+distance}
    if(a && this.cursor-head.start<capacity-head.spans)
      this.strip(h[count-3],a,b,c,head.start,head.spans,stage,tone)
    head.start=this.cursor
    head.spans=Math.min(10,Math.max(4,Math.ceil(distance/.065)))
    this.strip(a,b,c,undefined,head.start,head.spans,stage,tone)
    this.cursor+=head.spans
    this.count=Math.min(capacity,this.count+head.spans)
    if(count===3)h.shift()
    h.push(c)
    this.expires=Math.max(this.expires,this.time+lifetimes[stage])
    this.geo.setDrawRange(0,this.count*6)
    this.geo.attributes.position.needsUpdate=this.geo.attributes.trace.needsUpdate=this.geo.attributes.style.needsUpdate=true
    this.mesh.visible=true
    return Math.floor(c.length/.58)>Math.floor(b.length/.58)
  }
  update(dt: number) {
    this.time += dt
    this.material.uniforms.now.value = this.time
    for (const [id, head] of this.heads)
      if (this.time - head.samples[head.samples.length-1].time > 0.24) this.heads.delete(id)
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
