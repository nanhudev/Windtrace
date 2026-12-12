import { PerspectiveCamera, Vector3 } from 'three'
import type { Run } from './run'
import type { Film } from '../render/film'
import type { World } from '../world/world'
import type { Interface } from '../ui/interface'
import type { ChaseCamera } from '../render/camera'
import { TUNE } from '../core/config'

// Explicit development URL only. The same fixed-step simulation, procedural rigs and film pass power all shots.
export function installTravelerReview(g:Run,world:World,ui:Interface,film:Film,chase:ChaseCamera,
  renderFilm: (camera: PerspectiveCamera, time: number) => void){
  const camera=new PerspectiveCamera(44,innerWidth/innerHeight,.10,TUNE.camera.far),target=new Vector3()
  const step=(n:number)=>{for(let i=0;i<n;i++)g.tick(TUNE.step)}
  const render=(view: string | PerspectiveCamera='play')=>{
    const p=g.physics.pos
    g.hero.traveler!.fabric.present()
    const active=typeof view==='string'?(view==='play'?chase.camera:camera):view
    if(view==='play')chase.update(1/60,p,g.physics.vel.length(),g.input,g.physics,g.film,g.hitDirection,{ drawn: g.hero.carry.state === 'drawn', target: g.cameraTarget, locked: !!g.lock.target,
      returnAge:g.returnAge,returnFocus:g.returnFocus,returnBearing:g.returnBearing,returnStrength:1,
      boss:g.practice ? undefined : g.enemies.find(e=>e.spec.rank==='boss' && e.alert && e.hp>0) })
    else if(typeof view==='string') {
      const local=view==='front'?[-1.62,1.38,3.24]:view==='sword'?[-2.85,1.63,2.39]:[1.58,1.62,-2.95]
      g.hero.root.localToWorld(camera.position.set(local[0],local[1],local[2]))
      target.copy(p);target.y+=1.04;camera.lookAt(target);camera.updateMatrixWorld()
    }
    world.update(g.worldTime,p,g.physics.vel.length(),active)
    g.hero.batch?.sync()
    for(const enemy of g.enemies)enemy.rig.batch?.sync()
    ui.update(1/60,active);renderFilm(active,g.elapsed)

  }
  Object.assign(window,{travelerReview:{g,step,render,film,chase}})
  render('front')
}
