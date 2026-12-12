import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Physics } from '../core/physics'
import { Crossing } from '../game/crossing'
import type { Run } from '../game/run'

const palettes=[
  [0x564032,0xbfa47b,0x173842,0xf1e1bc],
  [0x6d201a,0x342632,0xcf4125,0xffd49b],
  [0x965a36,0xd1a86c,0x16556a,0xffca75],
  [0x2b4554,0xbdd8df,0x8e222d,0xe0faff],
  [0x292328,0x675251,0x2b2228,0xff9854],
]

// Build the outposts once. Static masonry is one packet, moving silk another.
export class RoadShrines {
  private time={value:0}
  private seal=new T.Group()
  private marker=new T.Group()
  private motes = new T.BufferGeometry()
  constructor(scene:T.Scene, private physics:Physics, private game:Run) {
    const masonry:T.BufferGeometry[]=[], pennants:T.BufferGeometry[]=[]
    const color=new T.Color()
    const dye=(g:T.BufferGeometry,c:number) => {
      color.setHex(c)
      const count=g.attributes.position.count
      const rgb=new Float32Array(count*3)
      for(let i=0;i<count;i++) color.toArray(rgb,i*3)
      g.setAttribute('color',new T.BufferAttribute(rgb,3))
      return g
    }
    const block=(x:number,y:number,z:number,w:number,h:number,d:number,c:number,lean=0)=>{
      const geometry=new T.BoxGeometry(w,h,d).rotateZ(lean).translate(x,y,z)
      masonry.push(dye(geometry,c))
    }
    const flag=(x:number,y:number,z:number,w:number,h:number,cloth:number,gilt:number)=>{
      const sheet=new T.PlaneGeometry(w,h,5,18)
      const p=sheet.attributes.position, uv=sheet.attributes.uv
      const rgb=new Float32Array(p.count*3)
      const edge=new T.Color(gilt), fabric=new T.Color(cloth)
      for (let j=0;j<p.count;j++) {
        const bottom=1-uv.getY(j)
        p.setY(j,p.getY(j)-.28*bottom**8*Math.abs(uv.getX(j)-.5))
        color.copy(fabric).lerp(edge,bottom>.93&&bottom<1 ? .85 : .04*bottom).toArray(rgb,3*j)
      }
      sheet.setAttribute('color',new T.BufferAttribute(rgb,3))
      pennants.push(sheet.translate(x,y-h*.5,z))
    }
    for(const [stage,[dark,pale,cloth,gilt]] of palettes.entries()) {
    for(const site of new Crossing({...game.passage!,stage}).sites) {
      const span=site.boss ? 9 : 6
      for (const side of [-1,1]) {
        const x=site.x+span*side,z=site.z+3,y=physics.height(x,z)
        const h=(site.boss?6.9:4.2)+(stage===2 ? side*.61 : 0)
        const w=stage===2||stage===4 ? .85 : .32
        block(x,y+h/2-.23,z,w,h+.46,w,dark)
        physics.block(x,y+h/2,z,w*.52,h/2,w*.52)
        for(let j=0;j<3;j++) block(x,y+.12+j*.23,z,w+.65-.16*j,.235,w+.65-.16*j,pale)
        for (const band of [.24,.82,.95]) block(x,y+h*band,z,w+.1,.115,w+.1,pale)
        block(x-side*.39,y+h-.19,z,2.5,.14,.23,dark)
        flag(x-side*1.04,y+h-.23,z+.07,.83,h*.59,cloth,gilt)
        if(stage===1) {
          block(x,y+h+.1,z,3.35,.27,.82,pale)
          for (const end of [-1,1]) block(x+end*1.84,y+h+.21,z,.6,.23,.87,pale,end*.27)
        }
        if(stage===3) for(let j=1;j<=4;j++)
          block(x+side*j*.5,y+.45,z-1-j*.23,.33,1+Math.sin(j*.8)*1.9,.52,pale,-side*.16*j)
        if(stage===4||stage===2) {
          for (let j=0;j<5;j++) {
            const a=x+side*(1+j*.94), b=z-2-j*1.95
            const height=1.6+Math.sin(1+j*5)*1.1
            const base=physics.height(a,b)
            block(a,base+height*.45,b,.67,height,.77,pale,side*.06)
            physics.block(a,base+height*.45,b,.33,height*.5,.38)
          }
        }
        if (site.boss) {
          for(let i=1;i<=6;i++) {
            const a=side*i*Math.PI/7
            if (Math.abs(Math.cos(a))<.28) continue
            const u=site.x+span*Math.cos(a),v=site.z+span*Math.sin(a)
            const base=physics.height(u,v)
            block(u,base+.49,v,.26,1.08,.26,dark)
            block(u,base+1.12,v,.41,.28,.41,gilt)
            block(u,base+1.31,v,.54,.1,.54,dark)
            physics.rock(u,v,.21,1.35)
          }
        }
      }
    }
    }
    const root = new T.Group()
    const frames=new T.Mesh(mergeGeometries(masonry),new T.MeshStandardMaterial({vertexColors:true,roughness:.86}))
    frames.castShadow=frames.receiveShadow=true
    const textile=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.8})
    textile.onBeforeCompile=shader=>{
      shader.uniforms.flagTime=this.time
      shader.vertexShader='uniform float flagTime;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        float slack=1.-uv.y;
        transformed.x+=slack*slack*(.58+.28*sin(2.9*flagTime+position.z));
        transformed.z+=slack*(.22*sin(flagTime*3.4+position.y*3.+uv.x)+.065*cos(position.x*8.1));
      `)
    }
    root.add(frames,new T.Mesh(mergeGeometries(pennants),textile))
    const gilt=0xffdc86
    const light=new T.MeshBasicMaterial({color:gilt,side:T.DoubleSide,transparent:true,opacity:.86,depthWrite:false})
    const ring=new T.Mesh(new T.RingGeometry(.91,.95,64),light)
    const eye=new T.Mesh(new T.OctahedronGeometry(.29),light)
    eye.scale.y=2.1
    this.seal.add(ring,eye)
    this.motes.setAttribute('position',new T.BufferAttribute(new Float32Array(3*64),3))
    const wisps=new T.Points(this.motes,new T.PointsMaterial({color:gilt,size:.056,transparent:true,opacity:.88,depthWrite:false}))
    wisps.frustumCulled=false
    this.marker.add(this.seal,wisps)
    root.add(this.marker)
    scene.add(root)
  }
  update(t:number) {
    this.time.value=t
    const route=this.game.crossing!
    this.marker.visible=this.game.mode==='play' && !this.game.fighting
    const s=route.cleared ? route.camp : route.current
    this.marker.position.set(s.x,this.physics.height(s.x,s.z),s.z)
    this.seal.position.y=5.3+.17*Math.sin(2*t)
    this.seal.rotation.y=.45*Math.sin(.85*t)
    this.seal.children[1].rotation.y=t
    const p=this.motes.attributes.position
    for(let i=0;i<p.count;i++) {
      const u=(i*.618+t*.129)%1
      const r=(1-u)*3
      p.setXYZ(i,r*Math.sin(i+t),.4+u*4.8,r*Math.cos(i+t))
    }
    p.needsUpdate=true
  }
}
