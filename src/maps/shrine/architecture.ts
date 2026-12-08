import * as T from 'three'
import type { OutdoorContext } from '../shared/outdoor'
import { Hangings, Spring } from '../shared/interactive'
import { local, meshAt } from '../shared/props'
import { clamp, hash } from '../shared/terrain'
import { ashlar, beamLoft, carved, indexed, joined, turned, variableTube } from '../shared/sculpt'
import type { Slash } from '../shared/interactive'
import { affects } from '../shared/interactive'

export function architecture(ctx: OutdoorContext, cloth: Hangings) {
  const { root, props, materials } = ctx
  const red = materials.surface('lacquer'), dark = materials.surface('wood', { color: '#c4ae9e' })
  const stone = materials.surface('granite'), tiled = materials.surface('basalt', { color: '#7d9287', side: T.DoubleSide })
  const iron = materials.surface('iron', { color: '#939891' })
  const brass = materials.surface('brass', { color: '#ffdb98' })
  const ropeMat = materials.surface('cloth', { color: '#c1a477', side: T.DoubleSide })
  const paper = materials.surface('paper', { color: '#fff0d2', side: T.DoubleSide, vertexColors: true })
  const cap = beamLoft(4.93,.35,.04,.57,.33)
  props.detail(cap,beamLoft(4.93,.35,.04,.57,.33,5))
  const lintel=beamLoft(4.72,.078,.031,.38,.243,8)
  const lichen = materials.surface('granite', { color: '#96ab8e' })
  const shaft = carved(turned([[.46,-.50],[.47,-.44],[.47,-.32],[.48,-.17],[.442,.23],[.414,.50]],12),(_x,y)=>.44*(.5-y))
  const knob = turned([[.27,-.49],[.30,-.37],[.48,-.24],[.49,.01],[.34,.30],[.11,.44],[.006,.50]],12)
  const knobFoot = carved(turned([[.48,-.50],[.50,-.29],[.43,-.21],[.40,-.14],[.49,.004],[.47,.15],[.366,.40],[.36,.50]],10),
    (_x,y)=>.14+.48*(.5-y))
  const chipped=[ashlar(6),ashlar(9),ashlar(14)]
  const plaque=ashlar(22)
  const lanternCanopy=turned([[.39,-.5],[.52,-.41],[.57,-.25],[.54,-.16],[.44,-.11],[.33,.04],[.22,.30],[.13,.50]],6)
  const lanternStem=turned([[.42,-.5],[.38,-.389],[.21,-.29],[.22,-.12],[.27,.17],[.33,.24],[.44,.33],[.45,.47]],10)
  const roofEdge=beamLoft(1.02,.067,0,.72,.45,5)
  function gate(p: T.Vector3, angle: number, s: number, large: boolean, mossy = false) {
    const timbers = mossy ? lichen : red
    const add = (g: T.BufferGeometry, m: T.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
      const v = local(p, angle, x * s, y * s, z * s)
      props.add(g, m, v.x, v.y, v.z, sx * s, sy * s, sz * s, angle, 172)
      return v
    }
    for (const sign of [-1, 1]) {
      const x = 1.75 * sign
      const foot=local(p,angle,x*s,0,0)
      const base=clamp((ctx.height(foot.x,foot.z)-p.y)/s,-1.25,.97)
      const bottom=base+.12, top=3.36, length=top-bottom
      const v=add(shaft,timbers,x,(top+bottom)*.5,0,.39,length,.39)
      props.cylinder(v.x,v.y,v.z,.196*s,length*s*.5)
      add(knobFoot,stone,x,base+.05,0,.65,.62,.65)
      add(shaft,iron,x,base+.37,0,.445,.22,.45)
      add(plaque, dark, x, 2.54, .031, .59, .13, .47)
    }
    const lower=add(lintel,timbers,0,2.657,0,1,1,1)
    const upper=add(cap,timbers,0,3.30,0,1,1,1)
    props.box(lower.x,lower.y,lower.z,2.22*s,.140*s,.18*s,angle)
    props.box(upper.x,upper.y,upper.z,2.34*s,.206*s,.29*s,angle)
    add(cap,mossy?lichen:tiled,0,3.48,0,1.058,.53,1.18)
    add(plaque,dark,0,2.998,.034,.45,.63,.26)
    add(plaque,brass,0,3.00,.173,.34,.48,.039)
    if (large) {
      for(const d of [-1,1]) for(let i=0;i<3;i++)add(plaque,iron,d*.077,2.89+i*.108,.196,.072,.026,.025)
      for (const x of [-.80, -.35, .35, .80]) cloth.add(paper, local(p, angle, x * s, 2.54 * s, .08), .26 * s, .51 * s, angle, true)
    }
  }
  function lantern(x: number, z: number, y: number) {
    const yaw=.19*Math.sin(x*1.11)
    props.add(knobFoot,stone,x,y+.11,z,1.05,.36,.98,yaw)
    props.add(lanternStem,stone,x,y+.62,z,.64,.99,.59,yaw)
    props.add(knobFoot,stone,x,y+1.11,z,.83,.24,.80,yaw)
    for (let side=0;side<6;side++){
      const a=side*Math.PI/3+yaw
      props.add(plaque,stone,x+Math.sin(a)*.267,y+1.42,z+Math.cos(a)*.267,.105,.52,.12,a)
    }
    props.add(lanternCanopy,stone,x,y+1.82,z,1.04,.41,1.03,yaw)
    props.add(knob, stone, x, y + 1.99, z, .31, .37, .31)
    props.cylinder(x, y + .55, z, .32, .59)
    return new T.Vector3(x, y + 1.43, z)
  }
  const ropePivot = new T.Group(), spring = new Spring()
  const shrineP = new T.Vector3(0, 36.31, -78.5)
  function hall() {
    const { x, y, z } = shrineP
    props.add(props.cube, stone, x, y - .11, z, 26, .68, 17, 0, 230)
    props.add(props.cube, stone, x, y + .29, z, 24.8, .48, 15.5, 0, 230)
    for(const side of [-1,1])for(let course=0;course<3;course++){
      for(let i=0;i<18;i++){
        const xx=(i-8.5)*1.39+(course%2)*.47
        props.add(chipped[(i+course)%3],stone,xx,y-.45+course*.264,z+side*(8.49-course*.31),1.41,.28,.69,0,215)
      }
      for(let i=0;i<11;i++)props.add(chipped[(i+course+1)%3],stone,side*(12.87-course*.20),
        y-.45+course*.264,z+(i-5)*1.41+(course%2)*.48,.71,.28,1.47,0,213)
    }
    props.box(x, y + .29, z, 12.4, .24, 7.75)
    for (let step = 0; step < 5; step++) {
      props.add(chipped[step%3], stone, x, y + .02 * step, z + 9.7 - step * .45, 14.3 - step * .2, .20 + .095 * step, .55, 0, 180)
      props.box(x, y + .02 * step, z + 9.7 - step * .45, 7.1 - step * .10, .10 + .0475 * step, .28)
    }
    for (const zz of [-6.9, .3, 6.5]) for (const xx of [-10.6, -6.4, -2.1, 2.1, 6.4, 10.6]) {
      props.add(shaft, red, xx, y + 3.31, z + zz, .84, 5.64, .85, 0, 230)
      props.cylinder(xx, y + 3, z + zz, .41, 2.7)
      props.add(knobFoot, stone, xx, y + .75, z + zz, 1.20, .46, 1.13, 0, 230)
      props.add(props.cube, dark, xx, y + 5.46, z + zz, 1.47, .37, 1.28, 0, 230)
      props.add(plaque, red, xx, y + 5.87, z + zz, 1.86, .44, 1.62, 0, 230)
      for(const a of [-1,1])for(let tier=0;tier<3;tier++){
        const p=new T.Vector3(xx+a*(.55+tier*.21),y+5.33+tier*.24,z+zz+a*1.04)
        props.add(roofEdge,dark,p.x,p.y,p.z,1.12+tier*.08,.58,1.01,Math.PI/2,207)
        props.add(plaque,red,p.x,p.y+.135,p.z,.31,.20,1.17+tier*.19,0,207)
      }
      props.add(props.cube, brass, xx, y + 1.11, z + zz, .90, .19, .92)
    }
    // The monumental timber backdrop closes off the rear of the outdoor worship terrace.
    props.add(props.cube, dark, 0, y + 2.98, z - 3.4, 20.7, 4.8, 5.44, 0, 225)
    props.box(0, y + 2.98, z - 3.4, 10.35, 2.4, 2.72)
    for (let xx = -10; xx <= 10; xx += .49) {
      props.add(props.cube, Math.abs(xx) > 7 ? red : dark, xx, y + 2.98, z - .62, .44, 4.7, .17, 0, 225)
      props.add(props.cube, brass, xx, y + 4.85, z - .50, .14, .12, .10, 0, 225)
    }
    for (const zz of [-7.4, .3, 6.6]) {
      props.add(props.cube, red, 0, y + 5.82, z + zz, 23.3, .47, .84, 0, 230)
      props.add(props.cube, dark, 0, y + 6.23, z + zz, 24, .32, .57, 0, 230)
    }
    roof(28, 19, 6.2, 5.1, y + 6.25, z, x, false)
    roof(18.5, 11, 3.6, 3.2, y + 10.1, z - .5, x, true)
    const platformZ = z + 7.6
    const line = (offset: number, twist: number) => new T.CatmullRomCurve3(Array.from({ length: 49 }, (_, i) => {
      const t = i / 48, k = t * 2 - 1, spin = t * 82 + twist
      const strand = .15 * (1 - k * k) + .073
      return new T.Vector3(k * 7.5, .72 * k * k + offset + Math.sin(spin) * strand, Math.cos(spin) * strand)
    }))
    ropePivot.position.set(0, y + 4.15, platformZ)
    root.add(ropePivot)
    const twist=joined(Array.from({length:4},(_,i)=>variableTube(line(0,i*Math.PI*.50),117,6,
      (t,a)=>(.12+.038*Math.sin(Math.PI*t))*(.93+.1*Math.sin(a*3+t*83)))))
    meshAt(ropePivot,twist,ropeMat,0,0,0)
    const tassels: T.BufferGeometry[]=[]
    for (let i = -5; i <= 5; i++) {
      const p = new T.Vector3(i * 1.22, y + 4.14 + (i / 6) ** 2 * .72, platformZ + .10)
      cloth.add(paper, p, .45, .83 + .13 * Math.abs(i % 3), 0, true)
      if (i % 2 === 0) {
        tassels.push(turned([[.065,-.43],[.092,-.30],[.088,-.21],[.067,-.15],[.16,-.094],[.101,.03]],9)
          .translate(p.x,p.y-ropePivot.position.y,.03))
      }
    }
    meshAt(ropePivot,joined(tassels),ropeMat,0,0,0)
    const bell = new T.LatheGeometry([
      new T.Vector2(.30, .065), new T.Vector2(.33,.0),new T.Vector2(.39, .0), new T.Vector2(.42, .09),
      new T.Vector2(.36, .15),new T.Vector2(.33,.21),new T.Vector2(.34,.25), new T.Vector2(.28, .56),
      new T.Vector2(.20,.70),new T.Vector2(.138, .73), new T.Vector2(.075, .82),
    ], 17)
    meshAt(ropePivot, bell, brass, 0, -.97, 0, 1.7, 1.4, 1.7)
    meshAt(ropePivot,variableTube(new T.CatmullRomCurve3([new T.Vector3(0,-.91,.10),new T.Vector3(.074,-1.54,.12),
      new T.Vector3(.022,-2.22,.16)]),24,8,(t,a)=>.048*(1+.14*Math.sin(a*3+t*79))),ropeMat,0,0,0)
    props.add(props.cube, stone, 0, y + .27, platformZ, 3.7, .60, 2.2, 0, 210)
    props.box(0, y + .28, platformZ, 1.85, .30, 1.10)
  }
  function roof(w: number, depth: number, raise: number, curvature: number, base: number, z: number, x: number, top: boolean) {
    const yAt = (u: number, v: number) => (1-Math.pow(Math.abs(v),.58))*raise +
      Math.pow(Math.abs(u),5)*(curvature*.32+Math.abs(v)*1.08)
    function surface(side:number,rows:number,sculpted:boolean){
      const positions:number[]=[],uv:number[]=[],ids:number[]=[]
      for(let row=0;row<=rows;row++)for(let column=0;column<=side;column++){
        const u=column/side*2-1,v=row/rows*2-1,n=row*(side+1)+column
        const ripple=sculpted? [0,.052,.10,.047][column%4]+hash(column%19,row)*.022+(row%2)*.023:0
        positions.push(u*w*.5,yAt(u,v)+ripple,v*depth*.5)
        uv.push(u*w*.27,v*depth*.25)
        if(row<rows && column<side)ids.push(n,n+side+1,n+1,n+1,n+side+1,n+side+2)
      }
      return carved(indexed(positions,uv,ids),(_x,y)=>.26*(1-clamp(y/raise)))
    }
    const canopy=surface(top?132:196,top?22:28,true)
    props.detail(canopy,surface(36,14,true))
    props.shadowDetail(canopy,surface(18,10,false))
    props.add(canopy,tiled,x,base,z,1,1,1,0,250)
    for (const v of [-1, 0, 1]) {
      const line = new T.CatmullRomCurve3(Array.from({ length: 29 }, (_, j) => {
        const u = j / 14 - 1
        return new T.Vector3(u * w * .5, yAt(u, v) + .06, v * depth * .5)
      }))
      props.add(variableTube(line,38,8,()=>v===0?.20:.23),v===0?dark:iron,x,base,z,1,1,1,0,240)
    }
    for (let u = -.95; u <= .98; u += top ? .089 : .056) {
      for (const v of [-1, 1]) {
        const a = new T.Vector3(x + u * w * .5, base+yAt(u, v) - .045, z + v * depth * .5)
        const b = new T.Vector3(x + u * w * .5, base+yAt(u, v * .69) - .09, z + v * depth * .345)
        props.beam(a,b,.182,.171,dark,193,plaque)
      }
    }
    for (const s of [-1, 1]) {
      props.add(knobFoot,tiled,x+s*w*.50,base+yAt(s,0)+.31,z,.81,1.04,.73,0,235)
      if(top){
        const at=new T.Vector3(x+s*w*.431,base+yAt(s,0)+.41,z)
        for(const t of [-1,1])props.beam(at.clone().add(new T.Vector3(s*.43,-.23,t*.76)),
          at.clone().add(new T.Vector3(s*.57,1.11,-t*.69)),.31,.27,dark,235,plaque)
      }
      props.add(cap, red, x + s * w * .37, base - .52, z + depth * .36, .84, 1.97, .63, s * Math.PI * .27, 180)
    }
    if(top) for(let i=-2;i<=2;i++){
      const u=i*.21
      props.add(shaft,dark,x+u*w*.5,base+yAt(u,0)+.25,z,.36,2.58,.35,Math.PI/2,220)
    }
  }
  function ropeStep(dt: number, p: T.Vector3) {
    if (Math.abs(p.x) < 2 && Math.abs(p.z - ropePivot.position.z) < 1.1 && p.y > shrineP.y - .3) spring.kick(dt * .9)
    ropePivot.rotation.x = clamp(spring.step(dt), -.28, .28)
  }
  function strike(slash: Slash) {
    const target = ropePivot.position.clone().add(new T.Vector3(0, -2.2, 0))
    if (!affects(slash, target, 5)) return false
    spring.kick(4.2)
    ctx.play('bell')
    return true
  }
  return { gate, lantern, hall, stone, ropeStep, strike }
}
