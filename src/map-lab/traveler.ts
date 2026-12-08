import * as T from 'three'
import { TravelerBatch } from '../actors/traveler-batch'
import { travelerSurface } from '../actors/traveler-material'
import { buildTraveler, travelerBladeTip } from '../actors/traveler-procedural'
import { buildTravelerWeapon } from '../actors/weapon-model'
import { clamp } from '../maps/shared/terrain'
import type { Explorer } from './motion'

interface ClothPanel { mesh:T.Mesh; rest:Float32Array; scarf:boolean; outer:boolean }

export class Traveler {
  readonly root = new T.Group()
  private readonly body = buildTraveler().scene
  private readonly hips = ['ThighR','ThighL'].map(name=>this.bone(name))
  private readonly knees = ['ShinR','ShinL'].map(name=>this.bone(name))
  private readonly shoulders = ['ArmR','ArmL'].map(name=>this.bone(name))
  private readonly forearms = ['ForeR','ForeL'].map(name=>this.bone(name))
  private readonly hand = this.bone('HandR')
  private readonly back = new T.Group()
  private readonly panels:ClothPanel[] = []
  private readonly packet:TravelerBatch
  private readonly katana:T.Group
  private readonly blade:T.Object3D
  private readonly arc:T.Mesh<T.BufferGeometry,T.ShaderMaterial>
  private phase=0

  constructor(scene:T.Scene) {
    const {katana,saya}=buildTravelerWeapon(travelerBladeTip[2])
    this.katana=katana
    this.blade=katana.getObjectByName('ChippedSteel')!
    this.back.position.set(-.21,1.23,-.32)
    this.back.rotation.set(.04,.07,-.69)
    this.back.add(saya)
    this.body.add(this.back)
    this.root.add(this.body)
    scene.add(this.root)
    this.sword(false)
    for(const name of ['CapeOuter','CapeLining','ShoulderMantle','ScarfSilk']){
      const mesh=this.body.getObjectByName(name) as T.Mesh
      const positions=mesh.geometry.attributes.position as T.BufferAttribute
      positions.setUsage(T.DynamicDrawUsage)
      this.panels.push({ mesh, rest:new Float32Array(positions.array), scarf:name==='ScarfSilk', outer:name!=='ShoulderMantle' })
    }
    this.packet=new TravelerBatch(this.root,this.body)
    this.packet.sync()
    const line = new T.RingGeometry(1.28, 3.56, 35, 2, .18, Math.PI * 1.15)
    line.rotateX(-Math.PI / 2)
    this.arc = new T.Mesh(line, new T.ShaderMaterial({
      uniforms: { uProgress: { value: 0 } }, transparent: true, depthWrite: false, side: T.DoubleSide,
      blending: T.AdditiveBlending,
      vertexShader: `
        varying vec3 pl;
        void main() { pl = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }
      `,
      fragmentShader: `
        uniform float uProgress;
        varying vec3 pl;
        void main() {
          float r = length(pl.xz);
          float a = atan(-pl.z, pl.x);
          if (a < 0.) a += 6.28318;
          float ripple = sin(a * 2.3 + r * 4.4) * .10;
          float head = .23 + uProgress * 5.4;
          float span = smoothstep(head - 2.9, head - .95, a) * (1. - smoothstep(head - .31, head, a));
          float edge = exp(-abs(r - (3.25 + ripple)) * 19.);
          float ribbon = exp(-abs(r - (3.11 + ripple)) * 4.3) * .48;
          gl_FragColor = vec4(.47 + edge * .51, .89 + edge * .11, .88, span * (edge + ribbon) * (1. - uProgress) * .64);
        }
      `,
    }))
    this.arc.visible = false
    this.arc.position.set(0, .93, .43)
    this.arc.rotation.z = -.23
    this.root.add(this.arc)
  }

  private bone(name:string){return this.body.getObjectByName(name)!}

  private sword(drawn:boolean){
    const parent=drawn?this.hand:this.back
    if(this.katana.parent!==parent)parent.add(this.katana)
    if(drawn){
      this.katana.position.set(.03,-.022,.014)
      this.katana.rotation.set(-.64,.29,-.21)
    }else{
      this.katana.position.set(0,.233,0)
      this.katana.rotation.set(Math.PI/2,0,0)
    }
    this.blade.visible=drawn
  }
  update(dt:number,time:number,player:Explorer,renderAt:T.Vector3,attack:number) {
    const motion=player.traversal,v=player.velocity
    const pace=Math.hypot(v.x,v.z), running=clamp(pace/6.4),slide=motion.sliding
    const stance=player.grounded ? 1 : 0
    const swing=attack<1?Math.sin(clamp(attack*1.19)*Math.PI):0
    this.phase+=dt*(pace*1.82+.16)
    this.root.position.copy(renderAt)
    this.root.rotation.y=Math.atan2(player.orientation.x,player.orientation.z)
    this.body.position.y=(Math.cos(this.phase*2)*.026-.012)*running-.49*motion.sink-player.landing*.042-(slide?.087:0)
    this.body.rotation.x=(slide ? -.14 : .115*running)-.12*(1-stance)
    this.body.rotation.z=slide ? .24 : Math.sin(this.phase)*running*.032+motion.wind*.054
    this.body.rotation.y=-.47*swing
    for(let i=0;i<2;i++){
      const stride=Math.sin(this.phase+i*Math.PI)
      this.hips[i].rotation.x=slide? -.40+i*.26 : stance?stride*.68*running:-.48+i*.35
      this.knees[i].rotation.x=slide?.43:stance?Math.max(0,-stride)*.88*running:.63
      this.shoulders[i].rotation.x=-stride*.47*running-swing*(i===0?1.82:.49)
      this.shoulders[i].rotation.z=(i? .09:-.09)+swing*(i?-.32:-1.03)+(slide?(i?.50:-.47):0)
      this.forearms[i].rotation.x=-.19-.33*running-swing*(i===0?.37:.13)
    }
    this.sword(attack<.82)
    this.arc.visible=attack>.085 && attack<.80
    this.arc.material.uniforms.uProgress.value=(attack-.085)/.72
    this.arc.rotation.y=-.83+attack*1.42
    const gust=motion.wind*(motion.sheltered?.26:1), clothWind=.19+running*.55+gust*.91
    for(const {mesh,rest,scarf,outer} of this.panels){
      const g=mesh.geometry, points=g.attributes.position, uv=g.attributes.uv
      for(let i=0;i<points.count;i++){
        const x=rest[i*3],y=rest[i*3+1],z=rest[i*3+2]
        const u=uv.getX(i)
        const t=scarf?clamp(-z/.76):clamp((-.03-y)/(outer?1.0:.42))
        const streaming=t*t*clothWind, tick=time*(5.1+gust*6.0), swish=Math.sin(tick-8*t+u*40.)*streaming
        if(scarf){
          points.setXYZ(i,x+swish*.18+gust*streaming*.40,y+streaming*.39+swish*.16,z-streaming*.49-swish*.16)
        }else{
          const back=clamp((.18-z)*1.36), loose=streaming*back
          points.setXYZ(i,x+swish*.087+gust*loose*.15,y+loose*.23+swish*.039,z-loose*.35+swish*.075)
        }
      }
      points.needsUpdate=true
      g.computeVertexNormals()
    }
    this.packet.sync()
    // Match the footsteps to the surface response, including dust from wet stone joints.
    this.footstep=pendingFootstep(this.phase,dt,pace,stance)
  }
  footstep=false

  dispose(){
    this.packet.dispose()
    this.root.removeFromParent()
    const material=new Set<T.Material>(), textures=new Set<T.Texture>(), geometries=new Set<T.BufferGeometry>()
    const fabric=travelerSurface()
    const shared=new Set(Object.values(fabric).filter(x=>x instanceof T.Texture))
    this.root.traverse(node=>{
      if(!(node instanceof T.Mesh))return
      geometries.add(node.geometry)
      for(const m of ([] as T.Material[]).concat(node.material)) if(m!==fabric)material.add(m)
    })
    for(const m of material){
      for(const value of Object.values(m)) if(value instanceof T.Texture && !shared.has(value))textures.add(value)
      m.dispose()
    }
    for(const g of geometries)g.dispose()
    for(const t of textures)t.dispose()
  }
}

function pendingFootstep(phase:number,dt:number,speed:number,grounded:number) {
  return !!grounded && speed>1.1 && Math.floor(phase/Math.PI)!==Math.floor((phase-dt*(speed*1.82+.16))/Math.PI)
}
