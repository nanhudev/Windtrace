import { PerspectiveCamera, Vector3 } from 'three'
import type { Run } from './run'
import type { Film } from '../render/film'
import type { World } from '../world/world'
import type { Interface } from '../ui/interface'
import type { ChaseCamera } from '../render/camera'
import { TUNE } from '../core/config'

// Explicit development URL only. The same Run.tick, Rapier world, GLBs and film pass power all shots.
export function installTravelerReview(g:Run,world:World,ui:Interface,film:Film,chase:ChaseCamera){
  const camera=new PerspectiveCamera(38,innerWidth/innerHeight,.10,320),target=new Vector3()
  const step=(n:number)=>{for(let i=0;i<n;i++)g.tick(TUNE.step)}
  const render=(view='play')=>{
    const p=g.physics.pos
    g.hero.traveler!.fabric.present()
    const active=view==='play'?chase.camera:camera
    if(view==='play')chase.update(1/60,p,g.physics.vel.length(),g.input,g.physics,g.film,g.hitDirection)
    else {
      const local=view==='front'?[-1.62,1.38,2.85]:view==='sword'?[-2.46,1.61,1.94]:[1.58,1.64,-2.60]
      g.hero.root.localToWorld(camera.position.set(local[0],local[1],local[2]))
      target.copy(p);target.y+=1.04;camera.lookAt(target);camera.updateMatrixWorld()
    }
    world.update(g.worldTime,p,g.physics.vel.length(),active)
    ui.update(1/60);film.render(g.scene,active,g.elapsed,g.film,g.pulse)
  }
  Object.assign(window,{travelerReview:{g,step,render,film}})
  render('front')
}
