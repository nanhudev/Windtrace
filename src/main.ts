import * as T from 'three'
import {initPhysics,Physics} from './core/physics'
import {Input} from './core/input'
import {ChaseCamera} from './render/camera'
import {groundGrid} from './world/terrain'
import {TUNE} from './core/config'
await initPhysics()
const canvas=document.querySelector('canvas')!,r=new T.WebGLRenderer({canvas,antialias:true}),s=new T.Scene(),g=groundGrid(),geo=new T.BufferGeometry()
geo.setAttribute('position',new T.BufferAttribute(g.p,3));geo.setIndex(new T.BufferAttribute(g.ix,1));geo.computeVertexNormals()
s.background=new T.Color(0xa6c6c0);s.add(new T.Mesh(geo,new T.MeshStandardMaterial({color:0x82975e})))
const actor=new T.Mesh(new T.ConeGeometry(.44,1.65,7),new T.MeshStandardMaterial({color:0x304749}));s.add(actor)
s.add(new T.HemisphereLight(0xd4e2df,0x636746,1));const sun=new T.DirectionalLight(0xffe6bd,3);sun.position.set(-10,12,4);s.add(sun)
const p=new Physics(),i=new Input(canvas),c=new ChaseCamera();canvas.onclick=()=>i.setActive(true)
r.setSize(innerWidth,innerHeight);c.resize(innerWidth,innerHeight)
let prev=performance.now(),acc=0,frames=0
Object.assign(window,{probe:()=>({pos:p.pos.toArray(),ground:p.grounded,yaw:i.yaw,frames})})
r.setAnimationLoop((now)=>{const dt=Math.min(.1,(now-prev)/1000);prev=now;acc+=dt
 while(acc>=TUNE.step){const [x,z]=i.direction();p.tick(TUNE.step,x,z,i.jump>0,9.4,0,18);i.jump=0;acc-=TUNE.step}
 actor.position.copy(p.pos);actor.position.y+=.83;c.update(dt,p.pos,0,i,p,0);r.render(s,c.camera);frames++})
if(new URLSearchParams(location.search).has('qa')){const {report,screenshot}=await import('./core/capture');const start=performance.now(),a=p.pos.clone();i.active=true;document.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyW'}));let jump=false,peak=0,captured=false;const run=()=>{const t=(performance.now()-start)/1000;if(t>.8&&!jump){document.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyW'}));document.dispatchEvent(new KeyboardEvent('keydown',{code:'Space'}));jump=true}if(jump)peak=Math.max(peak,p.pos.y-a.y);if(t>1.03&&!captured){r.render(s,c.camera);screenshot(canvas,'P0-control');captured=true}if(t<2.4)requestAnimationFrame(run);else report('P0-control',{start:a.toArray(),end:p.pos.toArray(),peak,grounded:p.grounded,frames,elapsed:t})};requestAnimationFrame(run)}
