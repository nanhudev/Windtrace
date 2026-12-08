import * as T from 'three'
import { Fires, Hangings } from '../shared/interactive'
import type { OutdoorContext } from '../shared/outdoor'
import { quatY } from '../shared/props'
import { ashlar, turned, variableTube } from '../shared/sculpt'
import { archGeometry, bridge } from '../shared/structures'
import { hash, mix } from '../shared/terrain'
import { ledge } from './terrain'
import { brazierBasket, iceSpire } from './ice'

export function snowStructures(ctx: OutdoorContext, fires: Fires, cloth: Hangings) {
  const { root, props, materials, height } = ctx
  const wood = materials.surface('wood', { color: '#b1a69d' })
  const stone = materials.surface('basalt')
  const frost = materials.surface('ice', { color: '#d7e6f1' })
  const clearIce = materials.surface('ice', { color:'#b5d9ed', transparent:true, opacity:.83, depthWrite:false })
  const red = materials.surface('cloth', { color: '#d64f40', side: T.DoubleSide, vertexColors: true })
  const gold = materials.surface('cloth', { color: '#e29b70', side: T.DoubleSide, vertexColors: true })
  const iron=materials.surface('iron',{color:'#8f7b70'})
  const ember=materials.surface('basalt',{color:'#7b3029'})
  const rope=materials.surface('cloth',{color:'#a2907c'})
  const rim=turned([[.34,-.5],[.42,-.24],[.48,-.04],[.50,.056],[.46,.19],[.37,.41],[.355,.5]],9)
  const base=turned([[.499,-.50],[.50,-.28],[.448,-.18],[.393,.04],[.419,.18],[.44,.38],[.39,.50]],8)
  const barrel=brazierBasket(), stones=[ashlar(34),ashlar(42),ashlar(45)]
  const icicle=[iceSpire(21,true),iceSpire(29,true)]
  function banner(x: number, z: number, h = 3.7, yaw = .2, ochre = false) {
    const y=height(x,z), pole=new T.Vector3(x,y+h,z)
    props.add(props.trunk,wood,x,y+h*.45,z,.27,h*1.13,.27,yaw,168)
    const crossbar=new T.Vector3(Math.cos(yaw),0,-Math.sin(yaw))
    const l=pole.clone().addScaledVector(crossbar,-.27)
    const r=pole.clone().addScaledVector(crossbar,1.58)
    props.beam(l,r,.103,.111,wood,164,props.trunk)
    props.add(rim,iron,x,y+h+.08,z,.17,.33,.17,yaw,113)
    cloth.add(ochre?gold:red,pole.clone().addScaledVector(crossbar,.86),1.10,h*.74,yaw,true)
  }
  function brazier(x: number, z: number, on = false) {
    const y = height(x, z)
    props.add(stones[1],stone,x,y+.10,z,1.27,.34,1.24,.111)
    props.add(base,stone,x,y+.43,z,.87,.68,.86,.111)
    props.add(rim,stone,x,y+.767,z,1.21,.25,1.17,.111)
    props.add(barrel,iron,x,y+1.10,z,1.33,1.09,1.33,.15)
    for(let n=0;n<12;n++){
      const a=n*Math.PI/6, dx=Math.cos(a),dz=Math.sin(a)
      props.beam(new T.Vector3(x+dx*.42,y+.94,z+dz*.42),
        new T.Vector3(x+dx*.60,y+1.20,z+dz*.60),.055,.058,iron,115,props.trunk)
      if(n<8)props.add(stones[n%3],ember,x+dx*.33,y+.967+n*.008,z+dz*.39,.24,.147,.20,a,98)
    }
    props.add(rim,iron,x,y+1.174,z,1.25,.088,1.21,.111)
    props.cylinder(x,y+.55,z,.49,.58)
    fires.add(root,x,y+1.071,z,on)
  }
  function walkways() {
    const length = ledge.curve.getLength(), n = Math.floor(length / .58)
    for (let i = 0; i < n; i++) {
      const u = (i + .5) / n, p = ledge.curve.getPointAt(u), d = ledge.curve.getTangentAt(u)
      const a = Math.atan2(d.x, d.z), width = 3.12 + Math.sin(i * 1.43) * .22
      const slab=stones[i%3], jag=hash(i,16)-.5
      props.add(slab,wood,p.x,p.y-.12,p.z,width,.27,.614,a+jag*.055,185)
      const border=(i%2===0?1:-1)*(width*.5-.15)
      const trim=p.clone().add(new T.Vector3(d.z*border,.016,-d.x*border))
      props.add(stones[(i+1)%3],frost,trim.x,trim.y,trim.z,.28+Math.abs(jag)*.19,.072,.54,a,99,false)
      if(i%4===0)props.add(icicle[i%2],clearIce,trim.x,trim.y-.42,trim.z,.23,.70+jag*.51,.19,a,109,false)
      props.box(p.x, p.y - .12, p.z, width * .5, .135, .304, a)
      if (i % 6 !== 0) continue
      const next = ledge.curve.getPointAt(Math.min(1, u + 6 / n))
      for (const s of [-1, 1]) {
        const q = new T.Vector3(p.x + d.z * 1.44 * s, p.y + 1.0, p.z - d.x * 1.44 * s)
        const foot = q.clone().add(new T.Vector3(0, -1.26, 0))
        const rock = foot.clone().add(new T.Vector3(0, -6.4, 0))
        props.beam(foot,q,.20,.21,wood,173,props.trunk)
        props.add(rim,rope,q.x,q.y-.16,q.z,.26,.11,.27,a,130)
        if (i % 12 === 0) {
          rock.x += s * 1.10
          props.beam(foot,rock,.35,.37,wood,197,props.trunk)
        }
        if (s === 1 || i % 18 === 0) {
          const rail = new T.Vector3(next.x + d.z * 1.42 * s, next.y + .74, next.z - d.x * 1.42 * s)
          const top = q.clone().add(new T.Vector3(0, -.22, 0))
          const center=top.clone().lerp(rail,.50);center.y-=.19
          const line=new T.CatmullRomCurve3([top,center,rail])
          props.add(variableTube(line,6,6,()=>.046),rope,0,0,0,1,1,1,0,175)
          props.box(center.x,center.y,center.z,.08,.080,top.distanceTo(rail)*.40,a)
        }
        if (i % 18 === 0 && s === 1) {
          cloth.add(red, q, .37, .61, a, true)
        }
      }
    }
    const center = new T.Vector3(-11, 59.92, -58.0)
    bridge(ctx, center, 0, 22, 3.8, stone, 'stone', [11, 12, 13])
    const ruinedArch = archGeometry(11, 8.1, 1.16, 1.20)
    for (const offset of [-1.35, 1.35]) {
      props.add(ruinedArch,stone,center.x+offset,center.y-9.06,center.z-5.4,.75,.82,1,Math.PI/2,165)
      props.add(ruinedArch,frost,center.x+offset,center.y-11.43,center.z+4.6,.76,.95,.92,Math.PI/2,165)
      for(let i=0;i<6;i++){
        const z=center.z+(i-2)*1.82
        props.add(icicle[i%2],clearIce,center.x+offset,center.y-1.05-(i%3)*.27,z,.35,1.67-(i%2)*.59,.31,.18,136,false)
      }
    }
    for (const side of [-1, 1]) {
      const z = center.z + side * 10.77, floor = height(-11, z + side * 3.8)
      for (let i = 0; i < 6; i++) {
        const t = i / 5, y = mix(center.y - .31, floor, t)
        props.add(stones[i%3], stone, -11, y - .12, z + (i + .05) * .7 * side, 3.9, .27, .77)
        props.box(-11, y - .12, z + (i + .05) * .7 * side, 1.95, .135, .39)
      }
    }
  }
  function altar() {
    const x = 18, y = 94, z = -145
    for (let i = 0; i < 5; i++) {
      const d = 12 - i * 1.65
      props.add(base, i % 2 ? frost : stone, x, y + .30 + i * .33, z, d, .47, d, Math.PI / 8, 230)
      props.cylinder(x, y + .30 + i * .33, z, d * .460, .22)
    }
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * Math.PI * 1.32 - Math.PI * 1.17
      const rx = x + Math.cos(a) * 7.32, rz = z + Math.sin(a) * 5.85
      const h = 3.7 + Math.sin(i * .49) ** 2 * 2.9
      const q = quatY(-a).multiply(new T.Quaternion().setFromEuler(new T.Euler(.13, 0, -.10)))
      props.add(props.stone, stone, rx, y + h * .37, rz, 1.63, h * 1.19, 1.3, q, 225)
      props.solid(props.stone, rx, y + h * .37, rz, 1.63, h * 1.19, 1.3, q)
    }
    props.add(props.stone, stone, x, y + 4.19, z - 3.1, 3.85, 7.59, 2.43, .14, 232)
    props.solid(props.stone, x, y + 4.19, z - 3.1, 3.85, 7.59, 2.43, .14)
    for(let i=0;i<4;i++){
      props.add(stones[i%3],stone,x,y+.25+i*.26,z+6.1-i*.48,6.8-i*.52,.27,.60,0,195)
      props.box(x,y+.25+i*.26,z+6.1-i*.48,3.4-i*.26,.135,.31)
    }
    for(let j=0;j<3;j++)props.add(icicle[j%2],clearIce,x+j*.39-.53,y+3.09-j*.28,z-1.62,.43,1.94-j*.41,.27,.16,215,false)
    banner(12.9, -138.1, 5.9, .15)
    banner(23.2, -137.4, 6.4, -.38)
    brazier(21.5, -137.0, true)
  }
  return { banner, brazier, walkways, altar, frost, stone, wood }
}

