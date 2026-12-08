import type {Run} from './run'
import type {Interface} from '../ui/interface'
import type {Film} from '../render/film'
import {report,screenshot} from '../core/capture'
let scenario='',elapsed=0,seen=false,finished=false,ready=false
export function initReplay(g:Run,_ui:Interface,_film:Film){scenario=new URLSearchParams(location.search).get('qa')||'scenery';g.input.grab=()=>{};ready=true}
export function beforeTick(_g:Run){}
export function afterFrame(g:Run,ui:Interface,f:Film,raw:number,frames:number){if(!ready||finished)return;elapsed+=Math.max(0,raw)
 if(elapsed>1.7&&!seen){seen=true;void screenshot(f.canvas,'P3-title-world');g.start(778,false)}
 if(seen&&g.elapsed>2.1){finished=true;void screenshot(f.canvas,'P3-meadow');void report('P3-meadow',{fps:ui.fps,p95:ui.p95,frames,draws:f.lastDraws,triangles:f.lastTriangles,resolution:[f.canvas.width,f.canvas.height],scenario})}
}
