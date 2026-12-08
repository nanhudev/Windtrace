import * as T from 'three'
import {initPhysics,Physics} from './core/physics'
import {Input} from './core/input'
import {ChaseCamera} from './render/camera'
import {groundGrid,height} from './world/terrain'
import {TUNE} from './core/config'
import {loadActors,Rig} from './actors/rig'
import {Sword,swordContact} from './game/combat'
import {report,screenshot} from './core/capture'
await Promise.all([initPhysics(),loadActors()])
const canvas=document.querySelector('canvas')!,r=new T.WebGLRenderer({canvas,antialias:true}),s=new T.Scene(),g=groundGrid(),geo=new T.BufferGeometry()
geo.setAttribute('position',new T.BufferAttribute(g.p,3));geo.setIndex(new T.BufferAttribute(g.ix,1));geo.computeVertexNormals()
s.background=new T.Color(0xa6c6c0);s.add(new T.Mesh(geo,new T.MeshStandardMaterial({color:0x82975e})))
const hero=new Rig('traveler'),target=new Rig('roamer'),dummy=new T.Vector3(0,height(0,3),3);s.add(hero.root,target.root)
s.add(new T.HemisphereLight(0xd4e2df,0x636746,.8));const sun=new T.DirectionalLight(0xffe6bd,3);sun.position.set(-10,12,4);s.add(sun)
const p=new Physics(),i=new Input(canvas),c=new ChaseCamera(),sword=new Sword();canvas.onclick=()=>i.setActive(true)
r.setSize(innerWidth,innerHeight);c.resize(innerWidth,innerHeight);const qa=location.search.includes('qa'),marks:number[]=[],contacts:number[]=[];let t=0,prev=performance.now(),acc=0,frames=0,saved=false,photo=false
if(qa)i.active=true
r.setAnimationLoop(now=>{const dt=Math.min(.1,(now-prev)/1000);prev=now;acc+=dt
 while(acc>=TUNE.step){const h=TUNE.step;acc-=h;t+=h;const [x,z]=i.direction();p.tick(h,x,z,i.jump>0,9.4,0,18);i.jump=0
  const tap=qa&&((sword.seq===0&&t>.2)||(sword.seq===1||sword.seq===2)&&sword.phase>.52);sword.tick(h,h,!!i.strike||tap,!!i.guard);i.strike=i.guard=0
  if(sword.started)marks.push(sword.stage);hero.update(h,p.pos,p.facing,Math.hypot(p.vel.x,p.vel.z),p.grounded,p.vel.y,sword.stage>=0?'cut':'idle',sword.phase,sword.stage);target.update(h,dummy,0,0,true,0)
  if(sword.active&&!sword.seen.has(1)&&swordContact(hero.prevBase,hero.prevTip,hero.base,hero.tip,dummy,.41,1.9)){sword.seen.add(1);contacts.push(sword.stage)}
 }
 c.update(dt,p.pos,0,i,p,0);r.render(s,c.camera);frames++
 if(qa&&!photo&&sword.stage===2&&sword.phase>.35){screenshot(canvas,'P1-blade');photo=true}
 if(qa&&t>2&&!saved){saved=true;report('P1-blade',{stages:marks,contacts,frames,seconds:t,bladeLength:hero.base.distanceTo(hero.tip)})}
})
