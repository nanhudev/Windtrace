import * as T from 'three'
import {initPhysics,Physics} from './core/physics'
import {Input} from './core/input'
import {ChaseCamera} from './render/camera'
import {groundGrid} from './world/terrain'
import {TUNE} from './core/config'
import {loadActors} from './actors/rig'
import {Run} from './game/run'
import {Sound} from './game/audio'
import {Effects} from './render/effects'
import {Film} from './render/film'
import {report,screenshot} from './core/capture'
await Promise.all([initPhysics(),loadActors()])
const canvas=document.querySelector('canvas')!,f=new Film(canvas),s=new T.Scene(),g=groundGrid(),geo=new T.BufferGeometry()
geo.setAttribute('position',new T.BufferAttribute(g.p,3));geo.setIndex(new T.BufferAttribute(g.ix,1));geo.computeVertexNormals();const terrain=new T.Mesh(geo,new T.MeshStandardMaterial({color:0x889458}));terrain.receiveShadow=true
s.background=new T.Color(0xa6c6c0);s.add(terrain,new T.HemisphereLight(0xd4e2df,0x636746,.7));const sun=new T.DirectionalLight(0xffe6bd,3);sun.position.set(-10,12,4);sun.castShadow=true;s.add(sun)
const p=new Physics(),i=new Input(canvas),c=new ChaseCamera(),fx=new Effects(s),game=new Run(s,p,i,fx,new Sound());f.resize(innerWidth,innerHeight);c.resize(innerWidth,innerHeight)
const qa=location.search.includes('qa');if(qa)i.grab=()=>{};game.start(222,true)
let prev=performance.now(),acc=0,frames=0,guardAt=0,cutAt=0,saved=false,shot=false,n=0;game.onEvent=name=>{if(name==='cue'){guardAt=game.elapsed+.067;n++}if(name==='parry')cutAt=game.elapsed+.16}
f.renderer.setAnimationLoop(now=>{const dt=Math.min(.1,(now-prev)/1000);prev=now;acc+=dt;while(acc>=TUNE.step){acc-=TUNE.step;if(qa&&guardAt&&game.elapsed>=guardAt){i.guard++;guardAt=0}if(qa&&cutAt&&game.elapsed>=cutAt){i.strike++;cutAt=0}game.tick(TUNE.step)}
 c.update(dt,p.pos,0,i,p,game.film);f.render(s,c.camera,game.elapsed,game.film);frames++
 if(qa&&game.film>.9&&!shot){shot=true;screenshot(canvas,'P2-parry')}
 if(qa&&!saved&&(game.kills>0||game.elapsed>9)){saved=true;report('P2-parry',{events:game.events,parries:game.parries,counters:game.counters,kills:game.kills,cues:n,elapsed:game.elapsed,frames})}
})
