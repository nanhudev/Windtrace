import * as T from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import type { EnemyKind } from './enemy'
import { Sculpture, type Point } from './sculpt-surface'
import { veil } from './veil'

type Human = Exclude<EnemyKind, 'beast'>
type Bind = readonly [T.Bone, T.Bone?, number?]
type Paint = { tint: number; bind: Bind; shade: number }
type Body = Sculpture<Paint>
type Profile = readonly [y: number, width: number, depth: number, z?: number]
const mark = (tint: number, bind: Bind, shade = 1): Paint => ({ tint, bind, shade })
const templates = new Map<string, T.Group>()

function joint(parent: T.Object3D, name: string, at: Point = [0, 0, 0]) {
  const bone = new T.Bone()
  bone.name = name
  bone.position.set(...at)
  parent.add(bone)
  return bone
}

function finish(color: number, roughness: number, metalness = 0) {
  return new T.MeshStandardMaterial({ color, roughness, metalness })
}

function mesh(parent: T.Object3D, name: string, geometry: T.BufferGeometry, material: T.MeshStandardMaterial) {
  const object = new T.Mesh(geometry, material)
  object.name = name
  parent.add(object)
  return object
}

function bindBody(scene: T.Group, body: Body, roughness: number, metalness: number, cloth = false) {
  const bones = [...new Set(body.styles.flatMap(({ bind: [a, b] }) => b ? [a, b] : [a]))]
  const indices: number[] = [], weights: number[] = [], colors: number[] = []
  const paint = new T.Color()
  for (const { tint, bind: [a, b, weight = 0], shade } of body.styles) {
    paint.setHex(tint).multiplyScalar(shade)
    colors.push(paint.r, paint.g, paint.b)
    indices.push(bones.indexOf(a), b ? bones.indexOf(b) : 0, 0, 0)
    weights.push(1 - weight, weight, 0, 0)
  }
  const geometry = body.geometry()
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.setAttribute('skinIndex', new T.Uint16BufferAttribute(indices, 4))
  geometry.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4))
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness, metalness, side: cloth ? T.DoubleSide : T.FrontSide })
  const skin = new T.SkinnedMesh(geometry, material)
  skin.name = cloth ? 'SculptedMantle' : 'SculptedBody'
  // The enclosing encounter already culls entire actors. A bind-pose sphere
  // cannot bound a lunging wolf or a raised two-handed hammer.
  skin.frustumCulled = false
  scene.add(skin)
  scene.updateMatrixWorld(true)
  skin.bind(new T.Skeleton(bones))
}

function solid(parent: T.Object3D, name: string, axis: 'up' | 'front', rows: readonly Profile[],
  sides: number, material: T.MeshStandardMaterial, shape = 1) {
  const sculpture = new Sculpture<null>()
  const center = ([height, , , offset = 0]: Profile): Point =>
    axis === 'up' ? [0, height, offset] : [offset, 0, height]
  const rings = rows.map(row => sculpture.ring(center(row), row[1], row[2], sides, axis, () => null, shape))
  for (let i = 1; i < rings.length; i++) sculpture.band(rings[i - 1], rings[i])
  sculpture.cap(rings[0], center(rows[0]), null, true)
  sculpture.cap(rings[rings.length - 1], center(rows[rows.length - 1]), null)
  return mesh(parent, name, sculpture.geometry(), material)
}

function weapon(hand: T.Bone, kind: Human) {
  const w = joint(hand, 'Weapon')
  joint(w, 'BladeBase', [0, 0, .14])
  const iron = finish(0xc3d6db, .32, .65), wood = finish(0x312d2a, .86)
  iron.emissive.setHex(0x1f333e)
  iron.emissiveIntensity=.6
  if (kind === 'guardian') {
    solid(w, 'HammerHaft', 'front', [[-.32,.026,.027],[-.29,.04,.04],[.93,.041,.039],[1.28,.039,.039]], 8, wood)
    const head = joint(w, 'HammerHead', [0, 0, 1.27])
    head.rotation.z = Math.PI / 2
    solid(head, 'HammerStone', 'up', [[-.36,.139,.15],[-.28,.18,.19],[-.20,.188,.192],
      [.20,.188,.192],[.28,.18,.19],[.36,.139,.15]], 8, finish(0x767d6f,.84), .54)
    joint(w, 'BladeTip', [.02, 0, 1.54])
    return
  }
  if (kind === 'wisp') {
    solid(w, 'Staff', 'front', [[-.38,.019,.021],[-.35,.032,.03],[.72,.028,.027],[1.08,.037,.033]], 8, wood)
    const fin = solid(w, 'StaffFinial', 'front', [[.91,.04,.039],[1.04,.136,.046,.028],
      [1.16,.094,.029,.057],[1.24,.014,.008,.092]], 6, finish(0x74a198,.49,.48), .69)
    fin.rotation.z = .3
    joint(w, 'BladeTip', [0, 0, 1.19])
    return
  }
  const short = kind === 'roamer', length = short ? 1.10 : 1.43, bend = short ? .045 : .072
  solid(w, 'SwordGrip', 'front', [[-.23,.024,.025],[-.207,.032,.032],[.095,.032,.031],
    [.101,.105,.050],[.138,.106,.051],[.148,.068,.028]], 10, wood, .62)
  solid(w, 'SwordBlade', 'front', [[.135,.067,.019],[.24,.069,.020],
    [length*.64,.055,.017,bend*.22],[length*.91,.034,.012,bend*.72],[length,.002,.002,bend]], 8, iron)
  joint(w, 'BladeTip', [bend, 0, length])
}

const profiles = {
  roamer: { cloth:0x487253, shade:0x182933, accent:0xe29646, mask:0xe5ca92, eye:0xff9442,
    width:.95, shell:.84, head:[.94,.92,.82], hoodLean:.034, cape:.64, clothSweep:2.19, clothFlare:.14 },
  guardian: { cloth:0x43617a, shade:0x192538, accent:0xd7a348, mask:0xb9cbc7, eye:0xffb32c,
    width:1.18, shell:.41, head:[1.09,1.01,.81], hoodLean:0, cape:.69, clothSweep:1.48, clothFlare:.12 },
  duelist: { cloth:0x203651, shade:0x10172b, accent:0xcb3443, mask:0xeec36e, eye:0xffdc72,
    width:.97, shell:.84, head:[1.01,.99,.99], hoodLean:-.014, cape:1.02, clothSweep:2.1, clothFlare:.19 },
  wisp: { cloth:0x148583, shade:0x232244, accent:0x91f1cf, mask:0xe2fff2, eye:0x54ffda,
    width:.84, shell:.9, head:[.86,.90,.93], hoodLean:-.04, cape:1.12, clothSweep:2.19, clothFlare:.23 },
} as const

function eyes(head: T.Bone, tint: number, width: number, y: number, z: number) {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute([
    -width,y,z-.027, 0,y+.017,z, width,y,z-.027, 0,y+.004,z+.004,
  ], 3))
  g.setIndex([0,3,1,1,3,2])
  g.computeVertexNormals()
  const m = new T.MeshStandardMaterial({ color: tint, emissive: tint, emissiveIntensity: .66, roughness: .63, side: T.DoubleSide })
  mesh(head, 'VisorSlit', g, m)
}

// Province regalia changes the actual cut of the face, collar and mantle.
const wardens: Record<number,Partial<Record<Exclude<keyof typeof profiles.duelist,'head'>,number>>> = {
  1:{cloth:0xa02738,shade:0x211836,accent:0xff843c,mask:0xffebcf,eye:0xff593a,
    cape:1.09,clothFlare:.26,clothSweep:2.12,width:1.05,hoodLean:-.12},
  2:{cloth:0xab542d,shade:0x1b2c43,accent:0x24b59c,mask:0xffdb81,eye:0xffd477,
    cape:.75,clothFlare:.22,clothSweep:1.6,width:1.26},
  3:{cloth:0x244897,shade:0x101d35,accent:0x3ccedd,mask:0xd0f4ff,eye:0xc5fffe,
    cape:.72,clothFlare:.29,clothSweep:1.68,width:.94,hoodLean:.09},
  4:{cloth:0x503061,shade:0x170e29,accent:0xe51e4c,mask:0xffcb68,eye:0xff8855,
    cape:1.12,clothFlare:.29,clothSweep:2.36,width:1.18,hoodLean:0},
}
function mantle(scene: T.Group, cape: T.Bone, hem: T.Bone, kind: Human, stage:number) {
  const art = {...profiles[kind],...wardens[stage]}, body = new Sculpture<Paint>()
  const stone=kind==='guardian', noble=kind==='duelist'
  for (let row = 0, previous: number[] = []; row <= 22; row++) {
    const t = row / 22, fall = T.MathUtils.smoothstep(t,0,.23)
    const ring: number[] = []
    for (let col = 0; col <= 40; col++) {
      const u = (col - 20) / 20, sweep = u * art.clothSweep
      const pleat=Math.cos(u*(stone?18:14)+t*.84)
      const fold=pleat*(stone?.012:.034)*t
      const edge=stone?.046*Math.round(pleat):noble?.14*u-.071*Math.cos(u*5):
        kind==='wisp'?.24*Math.sin(u*7):.06*u+.099*Math.sin(u*5)+.052*Math.cos(u*34)
      const x = Math.sin(sweep)*(.174+.11*fall+art.clothFlare*t+fold)*art.width
      const y = 1.447-art.cape*t-.097*u*u*(1-t)+edge*t*t
      const z = -.037-(.153+.104*fall+.119*t+fold)*Math.cos(sweep) + (kind==='wisp'?.095*u*t:0)
      const shade = .82+.13*u*u+.17*pleat*t
      const dye = row===21 || col===1 || col===39 ? (noble?0xfdd17a:art.accent) :
        row<5 ? art.shade : noble && Math.abs(u)>.46 ? art.accent : art.cloth
      ring.push(body.vertex([x,y,z],mark(dye,[cape,hem,T.MathUtils.smoothstep(t,.23,.89)],shade)))
    }
    for (let i = 0; row && i < 40; i++) {
      body.indices.push(previous[i], ring[i], ring[i+1], previous[i], ring[i+1], previous[i+1])
    }
    previous = ring
  }
  // Cut the short mantle, gorget and coat onto the same skin. Fold shadows
  // and edging have dedicated loops so the colour never smears into the body.
  const chest=cape.parent as T.Bone,pelvis=chest.parent as T.Bone
  const trim=noble ? 0xffcc65 : stone ? 0xf5b34e : art.accent
  function panel(n:number,m:number,make:(angle:number,t:number)=>[Point,Paint],span=Math.PI){
    let prior:number[]=[]
    for(let row=0;row<=m;row++){
      const ring=Array.from({length:n+1},(_,col)=>body.vertex(...make((col/n*2-1)*span,row/m)))
      if(row)for(let i=0;i<n;i++)body.indices.push(prior[i],ring[i],ring[i+1],prior[i],ring[i+1],prior[i+1])
      prior=ring
    }
  }
  // A bevelled shoulder shell follows each upper arm independently of the
  // central bib. Keep the inside open to leave room for the forearm.
  if(stone){
    const rock=stage===2?0xdd9241:0x809c9a
    const inset=stage===2?0x169e90:0x425e73
    for(const side of [-1,1]){
      const arm=scene.getObjectByName(side===1?'ArmL':'ArmR') as T.Bone
      const profile=[[.105,.058],[.088,.143],[.057,.189],[-.08,.198],[-.099,.201],
        [-.109,.202],[-.143,.193],[-.153,.19],[-.165,.152]]
      panel(16,8,(a,t)=>{
        const [h,r]=profile[Math.round(t*8)]
        const edge=Math.round(t*8)
        const facet=(f:number)=>Math.sign(f)*Math.abs(f)**.58
        const x=facet(Math.cos(a)),z=facet(Math.sin(a))
        return [[side*(.303+r*x),1.32+h+.035*x+.014*z,r*z],
          mark(edge===4 || edge===7 ? trim : edge===5 || edge===6 ? inset : edge===8?art.shade:rock,
            [chest,arm,.34+.57*t],.74+.23*x+.17*z)]
      },1.97)
    }
    panel(32,12,(a,t)=>{
      const x=Math.sin(a),z=Math.cos(a), ridge=Math.abs(x)
      const y=1.48-t*(.357-.18*ridge)
      const edge=t>.90?trim:t>.76?inset:art.shade
      return [[x*(.171+.141*t),y,z*(.165+.076*Math.sin(t*2)+.028*(1-ridge))],
        mark(edge,[chest],.86+.22*(1-ridge))]
    })
  }else panel(48,12,(a,t)=>{
    const over=T.MathUtils.smoothstep(t,0,.76)
    const x=Math.sin(a),z=Math.cos(a)
    const contour=(f:number)=>Math.sign(f)*Math.abs(f)**.88
    const scallop=.012*Math.sin(7*a+.7)
    const y=1.482-.247*t+t*t*(.101*Math.abs(x)+scallop+.042*x)
    const edge=t>.90 ? trim : t<.13 || noble ? art.shade : kind==='roamer'?0xc28b46:0x66cbbb
    return [[contour(x)*(.154+.221*over)*art.width,y,contour(z)*(.171+.095*over+scallop*t)],
      mark(edge,[chest],.79+.12*Math.cos(6*a)+.12*t)]
  })
  // Two separate skirts with an open stride. The inner edges ride the
  // matching thigh while the waist stays under the belt.
  for(const side of [-1,1]){
    const thigh=scene.getObjectByName(side===1?'ThighL':'ThighR') as T.Bone
    panel(22,16,(a,t)=>{
      const angle=a+side*1.63,pleat=Math.cos(6*a+side*.5)
      const x=Math.sin(angle)*(.255+.095*t+.016*pleat*t)
      const y=.965-t*(stone?.36:noble?.59:.415)+t*t*(.078*Math.cos(a*2)+.022*pleat)
      const z=Math.cos(angle)*(.218+.092*t+.014*pleat*t)
      const hem=t>.91 || Math.abs(a)>1.23
      return [[x,y,z],mark(hem?trim:t<.19?art.shade:stone?art.cloth:noble?art.accent:art.cloth,
        [pelvis,thigh,T.MathUtils.smoothstep(t,.07,.68)*.99],.8+.19*pleat)]
    },1.32)
  }
  panel(32,8,(a,t)=>[[Math.sin(a)*.236,1.012-.10*t+.012*Math.sin(a),Math.cos(a)*.181],
    mark(t===0||t===1?trim:art.shade,[pelvis],.9)])
  // The open hem is separate from the closed surface used for cut caps.
  bindBody(scene,body,.94,0,true)
}

type Limb = { port: number[]; x: number; z: number; rows: readonly Profile[];
  bind: readonly Bind[]; tints: readonly number[] }
function limb(body: Body, { port, x, z, rows, bind, tints }: Limb) {
  const rings = rows.map(([y,w,d,offset = 0], i) => body.ring([x,y,z+offset], w,d,port.length,'down',
    angle => mark(tints[i], bind[i], .92 + .11*Math.sin(angle)), .81))
  body.graft(port, rings[0])
  for (let i = 1; i < rings.length; i++) body.band(rings[i - 1], rings[i])
  const [y, , , offset = 0] = rows[rows.length - 1]
  body.cap(rings[rings.length - 1], [x,y-.009,z+offset], mark(tints.at(-1)!,bind.at(-1)!))
}

function humanoid(scene: T.Group, kind: Human, stage:number) {
  const art = {...profiles[kind],...wardens[stage]}, heavy = kind === 'guardian', boss = kind === 'duelist'
  const pelvis = joint(scene, 'Pelvis', [0,.84,0]), chest = joint(pelvis, 'Chest', [0,.04,0])
  const head = joint(chest, 'Head', [0,.60,.025])
  const cape = joint(chest, 'Cape', [0,.45,-.034])
  const hem = joint(cape, 'CapeHem', [0,-art.cape*.68,-.071])
  const body = new Sculpture<Paint>()
  const torso: readonly Profile[] = [
    [.723,.19,.113],[.826,.188,.115],[.919,.175,.12],[.992,.173,.123],
    [1.115,.208,.145],[1.231,.261,.18],[1.342,.292,.182,-.009],[1.407,.226,.162,-.02],
    [1.449,.166,.139],[1.489,.121,.12,.018],[1.523,.104,.114,.022],
    [1.574,.132,.12,.032],[1.631,.151,.136,.029],[1.703,.156,.139,.014],
    [1.756,.147,.137,-.009],[1.799,.117,.109,-.029],[1.833,.064,.071,-.042],
  ]
  const [headWidth, headDepth, headHeight] = art.head
  const rings = torso.map(([y,w,d,z = 0], i) => {
    const crown = Math.max(0,(i - 13) / 3)
    const height = i < 10 ? y : 1.491 + (y-1.491)*headHeight
    const shoulder = heavy && i >= 4 && i <= 7 ? [1.06,1.09,1.12,1.14][i-4] : 1
    const brim = heavy && i >= 11 ? 1.09 + crown*.24 : 1
    const ring = body.ring([art.hoodLean*crown,height,z], w*(i < 9 ? art.width*shoulder : headWidth*brim),
      d*(i < 9 ? art.width : headDepth),32,'up',angle => {
      const front = -Math.sin(angle)
      const visor = i >= 10 && i <= 13 && front > (heavy ? .55 : .69)
      const breast = heavy && i >= 4 && i <= 7 && front > .27
      const collar = !heavy && i === 8
      const tint = visor || breast || i<4 ? art.shade : collar ? art.accent : art.cloth
      const bind: Bind = i < 3 ? [pelvis] : i === 3 ? [pelvis,chest,.60] :
        i === 8 ? [chest,head,.18] : i === 9 ? [chest,head,.57] : i >= 10 ? [head] : [chest]
      return mark(tint,bind,(.91+.11*front)* (i === 8 ? .87 : 1))
    }, i <= 9 ? art.shell : heavy ? .53 : boss ? .66 : .79)
    for (let n=0; n<ring.length; n++) {
      const vertex = ring[n], [x,h,depth] = body.points[vertex]
      const fold=Math.cos(n*Math.PI*.375+i*.38)
      if(i<8){
        const ridge=heavy ? .018*Math.cos(n*Math.PI*.5) : .055*fold
        body.points[vertex]=[x*(1+ridge),h+(heavy && i===6?.145*Math.abs(x):.007*fold),
          depth*(1+ridge)+(i>=4 && depth>0?.025*(1-Math.abs(x)*2):0)]
      }
    }
    return ring
  })
  const legs = [ {start:28,span:8}, {start:12,span:8} ]
  const arms = [ {start:28,span:8}, {start:12,span:8} ]
  for (let i = 1; i < rings.length; i++)
    body.band(rings[i-1],rings[i], i === 1 ? legs : i === 6 ? arms : [])
  body.cap(rings[0],[0,.72,0],mark(art.shade,[pelvis]),true)
  body.cap(rings.at(-1)!,[art.hoodLean,1.491+.361*headHeight,-.049],mark(art.cloth,[head]))
  const shoulder = heavy ? .293 : .261
  for (const side of [-1,1]) {
    const id = side < 0 ? 'R' : 'L'
    const hole = side < 0 ? 1 : 0
    const thigh = joint(pelvis,'Thigh'+id,[side*.128,-.015,0])
    const shin = joint(thigh,'Shin'+id,[0,-.37,0])
    const foot = joint(shin,'Foot'+id,[0,-.35,0])
    limb(body,{ port:body.port(rings[0],rings[1],legs[hole].start,8), x:side*.128,z:0,
      rows:[[.684,.113,.134],[.597,.121,.137],[.499,.115,.12,.013],[.44,.094,.1,.019],
        [.376,.079,.081,.018],[.239,.069,.071,-.016],[.149,.05,.057],[.096,.065,.107,.047],[.057,.068,.131,.061]],
      bind:[[pelvis,thigh,.72],[thigh],[thigh,shin,.20],[thigh,shin,.53],[thigh,shin,.90],[shin],
        [shin,foot,.33],[foot],[foot]],
      tints:[art.shade,art.shade,art.cloth,art.cloth,art.shade,art.shade,art.shade,art.shade,art.shade] })
    const arm = joint(chest,'Arm'+id,[side*shoulder,.43,0])
    const fore = joint(arm,'Fore'+id,[0,-.285,0])
    const hand = joint(fore,'Hand'+id,[0,-.26,0])
    const upper = heavy?.148:boss?.104:.096
    limb(body,{ port:body.port(rings[5],rings[6],arms[hole].start,8), x:side*shoulder,z:0,
      rows:[[1.212,upper,upper*1.16],[1.144,upper*1.12,upper*1.17],[1.086,upper*.89,upper*.94],[1.035,.075,.078],
        [.988,upper*.82,upper*.82],[.845,.057,.06],[.801,.046,.052],[.754,.062,.064,.013],[.708,.044,.05,.026]],
      bind:[[arm,chest,.12],[arm],[arm,fore,.17],[arm,fore,.59],[fore],[fore],[fore,hand,.27],[hand],[hand]],
      tints:[art.cloth,art.cloth,art.cloth,art.shade,art.shade,art.shade,art.accent,art.shade,art.shade] })
    if (side < 0) weapon(hand,kind)
  }
  if (kind === 'roamer' || boss) {
    const sheath = joint(pelvis, 'Sheath', [.307,.082,.06]), length = kind === 'roamer' ? 1.10 : 1.43
    joint(sheath, 'Mouth', [0,.104,0])
    solid(sheath,'ScabbardBody','up',[[-length+.039,.015,.014,.057],[-length+.089,.046,.024,.055],
      [-length*.67,.067,.030,.035],[-.27,.080,.034,.011],[.104,.080,.035]],8,finish(boss?0x282b2d:0x494438,.77),.62)
  }
  bindBody(scene,body,heavy?.81:.92,heavy?.09:boss?.07:0)
  veil(head,kind,stage,art.mask,art.shade)
  eyes(head,art.eye,heavy?.141:boss?.111:.106,(heavy?.119:boss?.161:.132),.072+.149*headDepth)
  mantle(scene,cape,hem,kind,stage)
}

function beast(scene: T.Group) {
  const blue = 0x295464, dark = 0x162f40, bone = 0xe3dbc5
  const chest = joint(scene,'Chest',[0,.82,0]), head = joint(chest,'Head',[0,.15,.449])
  const tail = joint(chest,'Tail',[0,.048,-.50]), end = joint(tail,'TailTip',[0,.12,-.91])
  joint(head,'BladeBase',[0,-.023,.20])
  joint(head,'BladeTip',[0,-.101,.59])
  const body = new Sculpture<Paint>()
  type Back = readonly [z:number,y:number,w:number,d:number,bind:Bind]
  const back: readonly Back[] = [
    [-1.61,.93,.019,.024,[end]],[-1.384,1.02,.087,.116,[tail,end,.76]],
    [-1.12,1.068,.111,.132,[tail,end,.24]],[-.842,.972,.089,.081,[tail]],
    [-.63,.932,.143,.136,[chest,tail,.48]],[-.474,.871,.222,.23,[chest]],
    [-.245,.885,.206,.193,[chest]],[-.09,.903,.174,.204,[chest]],
    [.078,.89,.227,.256,[chest]],[.238,.897,.281,.302,[chest]],
    [.482,.946,.265,.319,[chest]],[.553,1.006,.217,.256,[chest,head,.43]],
    [.621,1.021,.178,.174,[head]], [.724,.99,.163,.138,[head]],
    [.838,.956,.123,.077,[head]],[.967,.941,.087,.062,[head]],
    [1.036,.922,.055,.041,[head]],
  ]
  const rings = back.map(([z,y,w,d,bind],i) => {
    const ring = body.ring([0,y,z],w,d,32,'front',angle => {
      const sky = Math.sin(angle)
      return mark(i > 11 && sky > -.32 && i < 16 ? bone : sky > -.52 && i > 3 && i < 12 ? blue : dark,
        bind,.94 + .14*sky)
    }, i > 11 ? .71 : .97)
    return ring
  })
  const ports = [{start:16,span:6},{start:26,span:6}]
  // The flanks branch into four limbs, with the belly between their roots.
  for (let i = 1; i < rings.length; i++) body.band(rings[i-1],rings[i],i===6||i===10?ports:[])
  body.cap(rings[0],[0,.91,-1.65],mark(dark,[end]),true)
  body.cap(rings.at(-1)!,[0,.92,1.058],mark(dark,[head]))
  for(const [id,x,z] of [['FR',-.206,.358],['FL',.206,.358],['BR',-.206,-.366],['BL',.206,-.366]] as const) {
    const front = id[0] === 'F'
    const leg = joint(chest,'Leg'+id,[x,-.063,z])
    const knee = joint(leg,'Knee'+id,[0,-.306,front?-.022:-.065])
    const paw = joint(knee,'Paw'+id,[0,-.332,front?.045:.078])
    const band = front ? 10 : 6, hinge = front ? -.022 : -.065, pad = front ? .023 : .013
    limb(body,{ port:body.port(rings[band-1],rings[band],ports[x<0?0:1].start,6),x,z,
      rows:[[.61,front?.114:.123,front?.118:.144,-.024],[.53,.089,.092,hinge*.65],
        [.452,.062,.078,hinge],[.39,.057,.059,hinge-.011],[.29,.046,.045,hinge+.014],
        [.18,.04,.037,pad],[.12,.052,.067,pad+.032],[.078,.058,.087,pad+.047]],
      bind:[[leg,chest,.12],[leg],[leg,knee,.56],[leg,knee,.91],[knee],[knee,paw,.27],[paw],[paw]],
      tints:[blue,blue,blue,dark,dark,dark,dark,dark] })
  }
  bindBody(scene,body,.87,.035)
  veil(head,'beast',0,bone,dark)
  const glow = new T.MeshStandardMaterial({color:0x87ffee,emissive:0x43eedf,emissiveIntensity:.83,side:T.DoubleSide})
  const eye = new T.BufferGeometry()
  const vertices: number[] = []
  for (const s of [-1,1]) vertices.push(s*.181,.048,.268,s*.167,.035,.358,s*.182,.018,.317)
  eye.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  eye.computeVertexNormals()
  mesh(head,'BeastEyes',eye,glow)
}

export function buildEnemy(kind: EnemyKind, stage=0) {
  const key=kind+'-'+stage
  let template = templates.get(key)
  if (!template) {
    template = new T.Group()
    if (kind === 'beast') beast(template)
    else humanoid(template,kind,stage)
    templates.set(key,template)
  }
  return clone(template)
}
