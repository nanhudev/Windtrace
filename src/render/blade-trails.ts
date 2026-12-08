import * as T from 'three'

const lifetimes = [0.143, 0.167, 0.225, 0.192, 0.184] as const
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
  float r=blade.x, flow=blade.w, style=strokeStyle;
  float spin = 1.0-step(0.45, abs(style-2.0));
  float gold = 1.0-step(.49,abs(style-3.0));
  float moon = step(3.5,style);
  float diagonal = 1.0-step(0.45, abs(style-1.0));
  float inkIn = smoothstep(0.0, 0.45, flow);
  float fade = (1.0-age*age) * inkIn;
  float end = 0.986 - 0.075*age*age;
  float inner = mix(0.73,0.56,spin+gold*0.8) + 0.16*age;
  float wave = sin(6.3*flow+1.1*style+4.0*r);
  float veil = smoothstep(inner-0.20,inner+0.13,r) * (1.0-smoothstep(end-0.035,end,r));
  float rim = line(r,end-0.016, mix(0.012,0.020,spin+gold*0.5));
  float border = line(r,end-0.043,0.019) + line(r,end-0.232,0.009);
  float strandA = line(r,end-0.094-0.038*sin(2.2*flow+0.4),0.0085) * (0.53+0.47*smoothstep(-0.7,0.6,wave));
  float strandB = line(r,end-0.205-0.052*sin(2.9*flow+style),0.006) * (0.42+0.58*spin);
  float feather = line(r,end-0.307-0.047*sin(flow*3.3+0.7),0.008) * (spin+gold) * smoothstep(-0.26,0.8,wave);
  float grain = 0.5+0.5*sin(20.0*flow+74.0*r+2.6*wave);
  vec3 ink = mix(vec3(0.018,0.17,0.20),vec3(0.028,0.12,0.26),diagonal);
  vec3 silk = mix(vec3(0.09,0.86,0.87),vec3(0.23,0.59,1.05),diagonal);
  vec3 pearl = vec3(2.75,4.15,4.2);
  vec3 thread = mix(vec3(0.57,2.5,2.63),vec3(0.94,1.77,3.1),diagonal);
  ink = mix(ink,vec3(0.29,0.095,0.017),gold);
  silk = mix(silk,vec3(1.43,0.62,0.15),gold);
  pearl = mix(pearl,vec3(5.0,3.1,1.13),gold);
  thread = mix(thread,vec3(3.25,1.44,0.26),max(gold,spin*0.77));
  silk=mix(silk,vec3(.20,.66,1.28),moon);
  pearl=mix(pearl,vec3(3.4,4.2,5.2),moon);
  float dust=fract(sin(dot(floor(vec2(flow*66.0,r*103.0)),vec2(12.9898,78.233)))*43758.5453);
  float broken=1.0-smoothstep(.36,.98,age)*smoothstep(.34,.83,dust);
  float glints = max(strandA,max(strandB,feather));
  vec3 color = mix(ink,silk,smoothstep(inner,end,r)*(0.45+0.32*grain));
  color = mix(color,ink,clamp(border*0.90,0.0,1.0));
  color = mix(color,thread,glints);
  color = mix(color,pearl,rim);
  float alpha = max(veil*(0.19+0.17*grain)*(1.0-age),max(0.6*border,max(0.89*glints,rim)));
  alpha *= broken * fade * (1.0-smoothstep(end-0.002, end+0.01, r));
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
  private strip(a:Sample|undefined,b:Sample,c:Sample,d:Sample|undefined,start:number,spans:number,stage:number){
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
        this.styles[i]=stage
      }
      rowRoot[0].copy(rowRoot[1]);rowTip[0].copy(rowTip[1])
    }
  }
  add(root:T.Vector3,tip:T.Vector3,id:number,stage:number){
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
      this.strip(h[count-3],a,b,c,head.start,head.spans,stage)
    head.start=this.cursor
    head.spans=Math.min(10,Math.max(4,Math.ceil(distance/.065)))
    this.strip(a,b,c,undefined,head.start,head.spans,stage)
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
