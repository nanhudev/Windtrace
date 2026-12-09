import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { Masonry, chamfer, dressed, loft, placement, type Finish, type Outline, type RuinMaterials } from './masonry'
export type { RuinMaterials } from './masonry'

type Height = (x: number, z: number) => number
type HeroSlot = 'central-cutwater' | 'west-window-wall'
export interface RuinHero {
  /** Metres, Y up, origin at the ground under the central axis. Tag meshes with userData.finish. */
  object: T.Object3D
  /** Releases the provider's own geometry, textures and original materials on removal. */
  release(): void
}
export interface Ruins {
  replaceHero(slot: HeroSlot, load: () => Promise<RuinHero>): Promise<boolean>
  dispose(): void
}

// Southern elevation faces local +Z. Each facade is a lone structural leaf, open on both sides.
export const ASH_WALLS = [
  [-24, 1, 17, 12, .12], [31,-9,21,15,-.55], [-29,-21,22,16,.48],
  [32,-33,17,18,1.00], [-27,-45,17,12,-.37], [28,-55,17,12,-.30],
  [-46,-61,23,16,.20], [46,-68,16,10,1.22], [-24,-67,13,13,1.45], [27,-76,13,10,.30],
] as const
const pierHeights = [15.7, 18.4, 20.8, 21.65, 20.2, 17.7, 14.9]
const local = (base: T.Matrix4, x: number, y: number, z: number) =>
  base.clone().multiply(new T.Matrix4().makeTranslation(x, y, z))

function cutwater(w: number, d: number, nose: number): Outline {
  return [[-w, -d + nose], [-w * .81, -d + nose * .46], [-w * .22, -d],
    [w * .22, -d], [w * .81, -d + nose * .46], [w, -d + nose],
    [w, d - nose], [w * .80, d - nose * .48], [w * .24, d], [-w * .24, d],
    [-w * .80, d - nose * .48], [-w, d - nose]]
}

function makePier(batch: Masonry, base: T.Matrix4, i: number, h: number) {
  const section = (y: number, w: number, d: number, nose: number) => ({ y, outline: cutwater(w, d, nose) })
  const scale=[.83,1.09,.88,1.13,.94,1.03,.87][i]
  // The massive keel retreats from the wide flood toe to a much lighter bearing table.
  batch.add(loft([section(-3.3, 3.90*scale, 6.45, 2.40), section(.42, 3.87*scale, 6.33, 2.40),
    section(.63, 3.65*scale, 6.14, 2.40), section(1.14, 3.62*scale, 6.10, 2.37),
    section(1.27, 3.46*scale, 5.90, 2.34)]), 'stone', base,.86)
  const capRise=[3.2,3.8,5.6,5.7,3.7,4.9,3.5][i]
  const neck=h-capRise
  // One template of battered hydraulic masonry, read in widely spaced lifts. These are incised
  // construction joints, never an ornamental belt of stacked projecting mouldings.
  const bodyProfile=(y:number,inset=0)=>{
    const f=T.MathUtils.clamp((y-1.18)/(neck-1.18),0,1)
    return section(y,scale*(3.48-.58*f)-inset,5.90-1.12*f-inset,2.34-.68*f)
  }
  const courses=[bodyProfile(1.18)]
  for(const t of [.24,.51,.74]){
    const joint=1.18+(neck-1.18)*t
    courses.push(bodyProfile(joint-.038),bodyProfile(joint,.034),bodyProfile(joint+.032,.034),bodyProfile(joint+.069))
  }
  courses.push(bodyProfile(neck+.03))
  batch.add(loft(courses),'stone',base,.93+i%3*.028)
  // A protruding boat-shaped flood break ends part-way up each upstream face.
  const nose = new T.Shape()
  nose.moveTo(-1.38,-2.3); nose.lineTo(1.38,-2.3); nose.lineTo(1.19,.24)
  nose.lineTo(.25,1.02); nose.lineTo(-.25,1.02); nose.lineTo(-1.19,.24); nose.closePath()
  const keel = new T.ExtrudeGeometry(nose, { depth: h * .26, bevelEnabled: false })
  keel.rotateX(-Math.PI / 2).translate(0, .35, -5.39)
  batch.add(keel, 'limestone',base,.78)
  // The cap is a horizontal piece of infrastructure, cut away by actual voids. Its sockets,
  // delaminated consoles and oblique break faces remain legible from the old south embankment.
  const capSection=(points:Outline,zStart:number,zEnd:number,material:Finish,tint:number)=>{
    const s=new T.Shape()
    points.forEach(([x,y],j)=>j?s.lineTo(x*scale,y):s.moveTo(x*scale,y));s.closePath()
    const g=new T.ExtrudeGeometry(s,{depth:zEnd-zStart,bevelEnabled:true,bevelSegments:1,bevelSize:.057,bevelThickness:.057})
    batch.add(g,material,local(base,0,neck,zStart),tint)
  }
  const n=capRise
  if(i===3){
    // A diagonal rupture opens to the sky, passes through both bearing rooms, then pinches at the neck.
    capSection([[-2.74,-.10],[.74,-.10],[1.04,.58],[.24,1.53],[-.11,1.73],
      [-.58,2.80],[-1.12,3.21],[-1.65,n],[-4.93,n],[-4.93,n-.85],
      [-4.17,n-1.01],[-3.07,1.31],[-2.74,1.12]],-4.31,4.32,'stone',.99)
    capSection([[1.30,-.1],[2.78,-.10],[2.99,.94],[4.29,2.37],[4.17,2.91],
      [2.62,2.62],[2.21,2.04],[1.91,2.10],[1.65,1.34],[1.15,.60]],-4.18,3.98,'limestone',.88)
  }else if(i===1||i===5){
    const flip=i===1?1:-1
    const outline:Outline=[[-2.79,-.13],[2.79,-.13],[2.92,.36],[2.41,.69],[2.49,1.12],
      [1.33,1.04],[1.12,1.47],[.33,1.54],[-.31,2.14],[-.64,n],[-4.80,n],
      [-4.78,n-.75],[-4.16,n-.91],[-2.93,.88]]
    capSection(outline.map(([x,y])=>[x*flip,y]),-4.27,4.18,'stone',.94)
  }else if(i===2||i===6){
    // The lifting table has gone, leaving a slate-coloured core exposed on a sloping cut.
    capSection([[-2.75,-.1],[2.77,-.10],[2.60,n],[1.67,n-.34],[1.30,n-.18],
      [.84,n-1.49],[-.05,n-1.91],[-.40,n-2.42],[-1.45,n-2.67],[-2.72,.44]],
      -4.12,4.05,'stone',.91)
  }else{
    // Surviving tables retain rectangular beam beds. The space between the raised rear stop
    // and the front shear keys remains completely open, including from the side.
    capSection([[-2.78,-.1],[2.78,-.1],[2.88,.66],[4.78,n-1.00],[4.78,n-.23],
      [-4.78,n-.23],[-4.78,n-1.00],[-2.92,.66]],-4.24,4.24,'stone',.96)
  }
  const bearing=(x:number,z:number,w:number,d:number,level:number,exposed:boolean)=>{
    batch.add(dressed(w,.27,d,.036),'shadow',local(base,x*scale,neck+level,z),.78)
    batch.add(dressed(.27,d*.28,d,.05),'stone',local(base,(x-w*.46)*scale,neck+level+.25,z),.86)
    if(!exposed)batch.add(dressed(.27,d*.28,d,.05),'stone',local(base,(x+w*.46)*scale,neck+level+.25,z),.86)
  }
  if(i===0||i===4){
    for(const z of [-2.32,2.32]) for(const x of [-2.73,2.73])
      bearing(x,z,2.51,1.31,n-.2,(i===4&&z>0&&x>0))
  }else if(i===1||i===3||i===5){
    for(const z of [-2.32,2.32])
      bearing(i===5?2.72:-2.72,z,1.96,1.25,n+.03,z>0)
  }

}

type WallKind = 'office' | 'gatehouse' | 'clerestory' | 'party' | 'scar'
type Light = { x:number; width:number; bottom:number; top:number; sash?:boolean; eyebrow?:boolean }
type WallProfile = {
  crown:Outline; lights:Light[]; pilasters:number[]; course:[center:number, length:number, height:number]
}

// Relative widths/heights, read from east to west. The break takes entire bays, not just a few bricks.
const elevations:Record<WallKind,WallProfile> = {
  office:{
    crown:[[.5,.43],[.458,.51],[.464,.59],[.423,.63],[.419,.79],[.32,.79],[.32,.86],[.16,.86],
      [.13,.94],[-.13,.94],[-.18,.90],[-.25,.98],[-.36,.98],[-.47,.95],[-.47,.88],[-.5,.88]],
    lights:[{x:-.314,width:.17,bottom:.39,top:.73,sash:true},{x:-.068,width:.17,bottom:.39,top:.73,sash:true},
      {x:.183,width:.17,bottom:.39,top:.73,eyebrow:true}],pilasters:[-.443,.05],course:[-.16,.56,.81],
  },
  gatehouse:{
    crown:[[.5,.50],[.46,.53],[.46,.685],[.39,.685],[.39,.72],[.33,.72],[.33,.79],
      [.21,.79],[.21,.84],[.088,.84],[.088,.97],[-.015,.97],[-.015,.86],[-.13,.86],
      [-.15,.77],[-.225,.77],[-.225,.70],[-.40,.70],[-.433,.65],[-.5,.65]],
    lights:[{x:-.361,width:.077,bottom:.30,top:.593},{x:-.249,width:.077,bottom:.30,top:.593},
      {x:-.113,width:.095,bottom:.49,top:.684}],pilasters:[-.443,.034],course:[-.27,.41,.64],
  },
  clerestory:{
    crown:[[.5,.285],[.42,.285],[.42,.402],[.351,.402],[.351,.525],[.295,.525],[.295,.71],
      [.203,.71],[.203,.865],[.143,.865],[.143,.94],[.078,.94],[.078,1.09],[-.03,1.09],
      [-.03,1.017],[-.112,1.017],[-.112,.94],[-.347,.94],[-.347,.895],[-.429,.895],[-.429,.79],[-.5,.79]],
    lights:[{x:-.312,width:.088,bottom:.301,top:.833},{x:-.177,width:.088,bottom:.301,top:.833},
      {x:.021,width:.089,bottom:.485,top:.875}],pilasters:[-.405,-.071],course:[-.252,.284,.265],
  },
  party:{
    crown:[[.5,.28],[.428,.28],[.428,.355],[.37,.355],[.35,.402],[.278,.414],[.278,.51],
      [.22,.51],[.204,.58],[.13,.611],[.12,.701],[.04,.701],[.04,.738],[-.10,.738],[-.127,.814],
      [-.27,.814],[-.27,.904],[-.407,.904],[-.407,.777],[-.47,.777],[-.47,.686],[-.5,.686]],
    lights:[{x:-.285,width:.211,bottom:.30,top:.632,sash:true},{x:-.02,width:.133,bottom:.413,top:.608}],
    pilasters:[-.43],course:[-.285,.316,.675],
  },
  scar:{
    crown:[[.5,.355],[.444,.355],[.429,.393],[.314,.393],[.314,.445],[.16,.445],[.16,.605],
      [.028,.605],[.028,.713],[-.088,.713],[-.088,.77],[-.196,.77],[-.196,.942],[-.28,.942],
      [-.304,1.04],[-.376,1.04],[-.376,.93],[-.423,.93],[-.423,.872],[-.5,.872]],
    lights:[{x:-.278,width:.22,bottom:.492,top:.592,eyebrow:true},{x:-.046,width:.063,bottom:.34,top:.53}],
    pilasters:[],course:[-.318,.29,.638],
  },
}
const kinds:readonly WallKind[]=['party','gatehouse','office','clerestory','scar','gatehouse','scar','party','clerestory','office']

// The alpha channel shares the relief texture allocation. Each of the ten
// facades gets a quadrant cell, with runoff beginning at its actual sill ends.
export function facadeRunoff(u:number,v:number) {
  const col=Math.floor(u*4), row=Math.floor(v*4), index=row*4+col
  if(index>=ASH_WALLS.length) return 0
  const shape=elevations[kinds[index]], width=ASH_WALLS[index][2], height=ASH_WALLS[index][3]
  const x=(u*4-col-.5)*width, y=((v*4-row)*1.5-.32)*height
  let stain=0
  for(const window of shape.lights) {
    const drop=window.bottom*height-y
    if(drop<=0 || drop>6) continue
    const offset=Math.abs(x-window.x*width)-window.width*width*.45
    const d=offset+.065*Math.sin(drop*1.7+x)
    stain=Math.max(stain,Math.exp(-d*d/(.032+drop*.014)-drop*.52))
  }
  return stain
}

function facade(batch: Masonry, base: T.Matrix4, width: number, h: number, id: number) {
  const kind=kinds[id], elevation=elevations[kind], arch=kind==='gatehouse'
  const depth=1.18+(id%3)*.15,hw=width/2,doorX=width*.235
  const doorHalf=arch?width*.114:Math.max(1.04,width*.068)
  const doorwayTop=Math.min(arch?5.7:4.0,h*(arch?.40:kind==='scar'?.26:.29))
  const sag=arch?Math.min(doorHalf*.42,.98):.18
  const shape=new T.Shape(),front=depth/2
  shape.moveTo(-hw,-4)
  shape.lineTo(doorX-doorHalf,-4); shape.lineTo(doorX-doorHalf,doorwayTop-sag)
  if(arch) shape.quadraticCurveTo(doorX,doorwayTop+sag,doorX+doorHalf,doorwayTop-sag)
  else {
    shape.lineTo(doorX-doorHalf+.15,doorwayTop);shape.lineTo(doorX+doorHalf-.15,doorwayTop)
    shape.lineTo(doorX+doorHalf,doorwayTop-sag)
  }
  shape.lineTo(doorX+doorHalf,-4);shape.lineTo(hw,-4)
  for(const [x,y] of elevation.crown) shape.lineTo(x*width,y*h)
  shape.closePath()
  for(const light of elevation.lights){
    const x=light.x*width,a=light.width*width/2,bottom=light.bottom*h,top=light.top*h
    const inset=kind==='office'?.22:kind==='clerestory'?.105:.06
    const hole=new T.Path()
    hole.moveTo(x-a,bottom);hole.lineTo(x+a,bottom);hole.lineTo(x+a,top-inset)
    hole.lineTo(x+a-inset,top);hole.lineTo(x-a+inset,top);hole.lineTo(x-a,top-inset);hole.closePath()
    shape.holes.push(hole)
  }
  const leaf=new T.ExtrudeGeometry(shape,{depth,bevelSize:.045,bevelThickness:.045,bevelSegments:1,steps:1,curveSegments:12})
  leaf.translate(0,0,-depth/2)
  const points=leaf.getAttribute('position'), wallUV=new Float32Array(points.count*3)
  for(let i=0;i<points.count;i++){
    wallUV[i*3]=(id%4+.5+points.getX(i)/width)/4
    wallUV[i*3+1]=(Math.floor(id/4)+(points.getY(i)/h+.32)/1.5)/4
    wallUV[i*3+2]=1
  }
  leaf.setAttribute('ashWallUV',new T.BufferAttribute(wallUV,3))
  batch.add(leaf,'stone',base,.95+id%3*.02)
  const block=(w:number,height:number,d:number,finish:Finish,x:number,y:number,z:number,tint=1)=>
    batch.add(dressed(w,height,d),finish,local(base,x,y,z),tint)
  for(const [start,end] of [[-hw,doorX-doorHalf-.10],[doorX+doorHalf+.10,hw]]) {
    block(end-start,.59,depth+.30,'shadow',(start+end)/2,-.28,0,.90)
    block(end-start,.18,depth+.41,'limestone',(start+end)/2,.29,0,.93)
  }
  for(const x of elevation.pilasters) {
    const top=elevation.crown.findIndex(([px])=>px<x)
    const head=Math.min(elevation.crown[top-1][1],elevation.crown[top][1])*h-.19
    const pilasterWidth=kind==='clerestory'?.50:.70
    block(pilasterWidth,head,depth+(kind==='clerestory'?.62:.2),'stone',x*width,0,0,.99)
    block(pilasterWidth+.26,.30,depth+.49,'limestone',x*width,head-.32,0,.93)
  }
  for(const light of elevation.lights) {
    const x=light.x*width,w=light.width*width,bottom=light.bottom*h,top=light.top*h
    if(kind!=='scar'||light.eyebrow)
      block(w+.40,.22,depth+.41,'limestone',x,bottom-.23,0,.99)
    if(light.sash) {
      if(id!==0)block(.115,top-bottom,.16,'shadow',x,bottom,.11,.74)
      block(w,.135,.16,'shadow',x,bottom+(top-bottom)*.71,.11,.77)
    }
    if(light.eyebrow)block(w+.53,.24,.30,'limestone',x,top+.09,front+.06,.98)
  }
  if(arch){
    // Shallow segmental voussoirs have matching reveals on both elevations of the freestanding wall.
    const ring=.37,profile=(t:number,outer:boolean):[number,number]=>[
      doorX+t*(doorHalf+(outer?ring*.82:0)),doorwayTop-sag*t*t+(outer?ring:0)]
    for(let i=0;i<11;i++){
      const t0=i*2/11-1+.004,t1=(i+1)*2/11-1-.004,s=new T.Shape()
      s.moveTo(...profile(t0,false));s.lineTo(...profile(t1,false))
      s.lineTo(...profile(t1,true));s.lineTo(...profile(t0,true));s.closePath()
      const d=depth+(i===5?.40:.26)
      const wedge=new T.ExtrudeGeometry(s,{depth:d,bevelEnabled:false})
      batch.add(wedge.translate(0,0,-d/2),'limestone',base,.91+.05*Math.cos(i*.7))
    }
    for(const side of [-1,1]) {
      block(.41,doorwayTop-sag+.06,depth+.22,'stone',doorX+side*(doorHalf+.22),0,0,.92)
      block(.65,.20,depth+.40,'limestone',doorX+side*(doorHalf+.29),doorwayTop-sag-.10,0)
    }
  }else if(kind!=='scar')block(doorHalf*2+.61,.25,depth+.23,'limestone',doorX,doorwayTop+.04,0,.94)
  const [cx,cw,cy]=elevation.course
  block(width*cw,.16,depth+.32,'shadow',width*cx,h*cy,0,.92)
  block(width*cw+.11,.23,depth+.46,'limestone',width*cx,h*cy+.16,0,.99)
  if(id===2||kind==='scar'){
    // A perpendicular return stops at the first broken bond. No room survives behind it.
    const finH=h*(kind==='scar'?.8:.55)
    const end=loft([{y:-2,outline:chamfer(kind==='scar'?1.32:.78,3.35,.09)},{y:finH,outline:chamfer(.72,2.5,.07),
      rise:[-.8,-.8,0,0,.3,.2,-.4,-.4]}])
    batch.add(end,'stone',local(base,-hw+.40,0,-1.27),.89)
  }
}

function brokenShaft(batch: Masonry, base: T.Matrix4, h: number, w: number, lean: number, i:number) {
  // They were structural jambs before the event. A plinth on every shaft would make the court
  // look intentionally furnished. Only two foundation ledges survive above the powder.
  if(i===1||i===5)batch.add(dressed(w+1.03,.50,w*.87,.12),'limestone',local(base,.19,-.23,0),.88)
  const tilted=base.clone().multiply(new T.Matrix4().makeRotationX(lean))
  const shear=(outline:Outline,depth:number,z:number,finish:Finish,tint:number)=>{
    const s=new T.Shape()
    outline.forEach(([x,y],j)=>j?s.lineTo(x*w,y*h):s.moveTo(x*w,y*h));s.closePath()
    const g=new T.ExtrudeGeometry(s,{depth,bevelEnabled:true,bevelSize:.092,bevelThickness:.09,bevelSegments:1})
    batch.add(g,finish,local(tilted,0,0,z),tint)
  }
  if(i%3===0){
    // A wall return torn off with its jamb. The two leaves separate into a long open V at the head.
    shear([[-.52,-.06],[.34,-.06],[.28,.31],[.17,.53],[-.07,.73],[-.21,.94],
      [-.38,1.0],[-.52,.975]],w*.44,-w*.22,'limestone',.96)
    shear([[.31,.18],[.56,-.055],[.53,.72],[.48,.81],[.29,.78],[.24,.68],[.14,.62]],
      w*.38,-w*.15,'stone',.90)
  }else if(i%3===1){
    // Half a lintel hangs over the outward-leaning post; the socket that carried its neighbor is empty.
    shear([[-.50,-.08],[.46,-.08],[.38,.76],[.72,.76],[.72,.818],[.99,.818],[.99,.89],
      [.64,.917],[.54,.893],[.37,.94],[-.19,1.0],[-.32,.916],[-.43,.91]],
      w*.59,-w*.295,'limestone',.96)
    const back=loft([{y:-.60,outline:chamfer(w*.34,w*.64,.11)},
      {y:h*.58,outline:chamfer(w*.29,w*.46,.11),rise:[.5,.18,-.50,-.57,-.33,.08,.30,.53]}])
    batch.add(back,'stone',local(tilted,-w*.33,0,-w*.22),.87)
  }else{
    // A blind jamb returns through 90 degrees into the remnant of an adjoining wall.
    shear([[-.62,-.08],[.52,-.08],[.48,.32],[.27,.36],[.27,.55],[.126,.55],
      [.126,.79],[-.04,.81],[-.09,.955],[-.28,.94],[-.36,1.0],[-.53,.89]],
      w*.54,-w*.27,'stone',1.03)
    shear([[-.50,-.03],[-.18,-.03],[-.18,.52],[-.29,.64],[-.31,.78],[-.43,.80],[-.50,.73]],
      w*.39,-w*.52,'limestone',.94)
  }

}

function skewPole(batch: Masonry, base: T.Matrix4, h: number, lean: number, intact:boolean) {
  const tilted=base.clone().multiply(new T.Matrix4().makeRotationZ(lean))
  const shaft=new T.CylinderGeometry(.15,.27,h,9).translate(0,h/2-.42,0)
  batch.add(shaft,'iron',tilted,.72)
  batch.add(dressed(.74,.83,.78,.10),'stone',local(base,0,-.47,0),.83)
  for(const y of [h*.19,h*.76]) batch.add(new T.CylinderGeometry(.27-(y/h)*.10,.27-(y/h)*.10,.13,9),'iron',local(tilted,0,y,0))
  batch.add(dressed(intact?2.30:1.35,.17,.21,.028),'iron',local(tilted,intact?0:-.29,h-.96,.17),.67)
  for(const x of intact?[-.86,.86]:[-.72])
    batch.add(new T.CylinderGeometry(.049,.061,.27,8),'iron',local(tilted,x,h-.68,.17),.96)
}

function railing(batch:Masonry,height:Height) {
  const xStart=-34,zStart=99.2
  for(let i=0;i<6;i++){
    const x=xStart+i*2.45,z=zStart+i*.68,y=height(x,z)
    const frame=placement(x,y,z,-.27)
    const postHeight=[1.14,1.14,1.02,.53,1.04,.78][i]
    batch.add(dressed(.40,postHeight,.44,.055),'stone',local(frame,0,-.07,0))
    if(i<2 || i===4) {
      const nextY=height(x+2.45,z+.68)
      const beam=local(frame,1.23,(nextY-y)*.5+.80,0)
      beam.multiply(new T.Matrix4().makeRotationZ(Math.atan2(nextY-y,2.54)))
      batch.add(dressed(2.36,.16,.23,.034),'shadow',beam,.93)
    }
  }
}

export function buildRuins(root:T.Group, physics:RAPIER.World, materials:RuinMaterials,height:Height):Ruins {
  const scenery=new T.Group()
  scenery.name='留影残墟 · 建筑'
  root.add(scenery)
  const body=physics.createRigidBody(RAPIER.RigidBodyDesc.fixed())
  const slots=new Map<HeroSlot,{fallback:T.Group; anchor:T.Matrix4; serial:number; visual?:RuinHero}>()
  const district=(name:string,build:(b:Masonry)=>void)=>{
    const g=new T.Group(); g.name=name
    scenery.add(g)
    const batch=new Masonry(materials)
    build(batch)
    batch.finish(g,physics,body)
    return g
  }
  const pierFrame=(i:number)=>{
    const x=(i-3)*16,z=47+x*.31
    return placement(x,height(x,z),z)
  }
  district('河谷 · 断桥列墩',b=>{
    for(let i=0;i<pierHeights.length;i++) if(i!==3) makePier(b,pierFrame(i),i,pierHeights[i])
    for(const [x,z,w,d,yaw,tilt] of [[-20,34,5.7,3.6,-.37,-.12],[22,61,6.1,3.8,.34,.15],
      [54,67,6.9,4.3,.62,-.14],[-38,19,3.6,2.1,-.43,.21],[3,65,2.2,1.4,.23,.09]]) {
      const bmat=placement(x,height(x,z)-.51,z,yaw).multiply(new T.Matrix4().makeRotationZ(tilt))
      const rim=chamfer(w,d,.31)
      b.add(loft([{y:0,outline:rim},{y:.74,outline:rim,rise:[-.15,-.07,0,.03,.10,-.06,-.31,-.34]}]),'stone',bmat,.91)
    }
  })
  const central=pierFrame(3)
  slots.set('central-cutwater',{anchor:central,serial:0,fallback:district('三号墩 · 空支承',b=>makePier(b,central,3,pierHeights[3]))})
  const wallFrame=(i:number)=>{
    const [x,z,,,yaw]=ASH_WALLS[i]
    return placement(x,height(x,z),z,yaw)
  }
  district('旧町 · 残墙窗格',b=>{
    ASH_WALLS.forEach(([, ,w,h],i)=>{if(i!==2) facade(b,wallFrame(i),w,h,i)})
  })
  const west=wallFrame(2)
  slots.set('west-window-wall',{anchor:west,serial:0,fallback:district('西墙 · 无人窗',b=>facade(b,west,22,16,2))})
  district('北台 · 外倾的断柱',b=>{
    for(const [i,a] of [0.37,1.09,2.25,3.21,3.87,4.81,5.56].entries()){
      const r=[28.2,27.3,29.6,27.4,28.2,26.6,30.4][i]
      const x=12+Math.sin(a)*r,z=-108+Math.cos(a)*r
      const base=placement(x,height(x,z),z,a)
      brokenShaft(b,base,[15.4,18.6,14.5,18,13.4,17.4,15.2][i],
        [3.4,3.2,3.9,3.6,3.7,3.2,3.8][i],[.25,.36,.22,.29,.50,.32,.44][i],i)
    }
  })
  district('旧堤 · 残栏与线柱',b=>{
    railing(b,height)
    for(const [i,[x,z,h,yaw,tilt]] of [[-22,86,8.8,-.62,.09],[20,12,9.8,.34,-.13],
      [-17,-30,10.8,-.70,.11],[23,-66,7.9,.56,.19]].entries())
      skewPole(b,placement(x,height(x,z),z,yaw),h,tilt,i===1||i===2)
  })

  let disposed=false
  return {
    async replaceHero(slot,load) {
      const entry=slots.get(slot)
      if(!entry||disposed) return false
      const request=++entry.serial
      const asset=await load()
      if(disposed||request!==entry.serial){asset.release();return false}
      const originals=new Map<T.Mesh,T.Material|T.Material[]>()
      asset.object.traverse(node=>{
        if(!(node instanceof T.Mesh)) return
        originals.set(node,node.material)
        const key=node.userData.finish
        node.material=Object.hasOwn(materials,key)?materials[key as Finish]:materials.stone
        node.castShadow=node.receiveShadow=true
      })
      asset.object.applyMatrix4(entry.anchor)
      if(entry.visual){entry.visual.object.removeFromParent();entry.visual.release()}
      entry.fallback.visible=false
      scenery.add(asset.object)
      entry.visual={object:asset.object,release(){
        for(const [mesh,original] of originals)mesh.material=original
        asset.release()
      }}
      return true
    },
    dispose(){
      if(disposed) return
      disposed=true
      for(const entry of slots.values()) if(entry.visual){entry.visual.object.removeFromParent();entry.visual.release()}
      scenery.traverse(node=>{if(node instanceof T.Mesh)node.geometry.dispose()})
      scenery.removeFromParent()
      physics.removeRigidBody(body)
    },
  }
}
