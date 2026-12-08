import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { chamfer, loft, Masonry, placement, type RuinMaterials } from './masonry'
import { ashHeight } from './terrain'
import { groundMarks } from './ground-marks'

// Abandoned paving follows the underlying ground exactly, even on the sunken embankment.
// The old street surfaces through silt in islands. Their stone joins are metres apart.
export function oldRoad(source: T.MeshStandardMaterial) {
  const material = source.clone()
  const wear = groundMarks()
  material.addEventListener('dispose', () => wear.dispose())
  material.name = '旧街路基 · 沉陷铺石'
  const weathering = source.onBeforeCompile
  material.customProgramCacheKey = () => source.customProgramCacheKey() + '-old-roads'
  material.onBeforeCompile = function(shader, renderer) {
    weathering.call(this, shader, renderer)
    shader.uniforms.uAshGroundMarks = { value: wear }
    shader.fragmentShader = 'uniform sampler2D uAshGroundMarks;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec2 town = vAshStonePos.xz;
      float settlement = texture2D(uAshGroundMarks, town/280.+.5).r;
      diffuseColor.rgb *= mix(vec3(.39,.445,.46),vec3(1.),settlement);
      float levee = 1. - smoothstep(5., 9., abs(town.y - 101.5 - .19*town.x));
      float longRoad = (1.-smoothstep(5.7,8.3,abs(town.x - 3. - (-town.y-53.)*.185)))
        * smoothstep(51.,55.,-town.y)*(1.-smoothstep(81.,87.,-town.y));
      float square = (1.-smoothstep(17.,22.,abs(town.x-2.))) *
        (1.-smoothstep(7.,13.,abs(town.y+2.)));
      // Whole setts emerge and disappear along the towpath. Low spatial frequencies only.
      float revealed = clamp(max(levee,max(longRoad,square)),0.,1.);
      float bed = town.x*.959 - town.y*.283;
      float run = town.x*.283 + town.y*.959;
      float row = floor(run/2.22);
      float across = bed/4.95 + .49*mod(row,2.) + .074*sin(row*.83);
      vec2 joint = (.5 - abs(fract(vec2(across,run/2.22))-.5))*vec2(4.95,2.22);
      float seam = min(joint.x,joint.y);
      float stoneID = sin(floor(across)*1.7 + row*3.32)*.5+.5;
      float burial = .43*sin(bed*.16+.65*sin(run*.2)) + .33*cos(run*.26+bed*.057);
      float exposed = smoothstep(-.64,.45,burial+stoneID*.40+.18);
      float field = revealed*exposed;
      float cutter = 1.-smoothstep(.012, .046+fwidth(seam), seam);
      float lip = smoothstep(.035,.11,seam)*(1.-smoothstep(.11,.21,seam));
      diffuseColor.rgb *= mix(vec3(1.), vec3(.92,.925,.923)*
        (1.05 + stoneID*.09 - .22*cutter + .045*lip),field);
    `)
  }
  return material
}

export function buildQuay(root: T.Group, world: RAPIER.World, materials: RuinMaterials) {
  const quay = new T.Group()
  quay.name = '南岸 · 缺口护堤'
  root.add(quay)
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
  const batch = new Masonry(materials)
  const bank = (x: number) => 76 + .085*x + 2.5*Math.sin(.045*x)
  const reaches = [[-83,-46], [-44,-29], [14,35], [38,72]]
  // Place the opening on the path down from the southern entry. The truncated
  // spillwall wings frame the river without forcing a jump from the lip.
  for (const [start,end] of reaches) {
    const length = end - start
    const blocks = Math.ceil(length / 7.9)
    for (let i=0; i<blocks; i++) {
      const w=length/blocks, x=start+(i+.5)*w, z=bank(x)
      const yaw=-Math.atan((bank(x+w/2)-bank(x-w/2))/w)
      const h = 2.72 + .32*Math.sin(x*.13) - (i===0 && x<-40 ? .78 : 0)
      const foot = ashHeight(x,z)-.25
      const base = placement(x,foot,z,yaw)
      const shape=(width:number, depth:number, y:number, side:number) => ({
        y, outline:chamfer(width,depth,.14).map(([a,b])=>[a,b+side] as const),
      })
      batch.add(loft([shape(w-.08,2.1,-.75,0),shape(w-.08,2.0,.35,0),
        shape(w-.12,1.24,h,.28)]), 'stone',base,.83 + .05*Math.cos(x*.2))
      batch.add(loft([shape(w-.04,1.36,h-.11,.26),
        shape(w+.005,1.45,h+.08,.25),shape(w-.07,1.39,h+.19,.25)]), 'limestone',base,.94)
    }
  }
  batch.finish(quay,world,body)
  return {dispose() {
    for (const child of quay.children) (child as T.Mesh).geometry.dispose()
    quay.removeFromParent()
    world.removeRigidBody(body)
  }}
}
