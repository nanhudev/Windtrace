import * as T from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import type { EnemyKind } from './enemy'
import { Sculpture, type Point } from './sculpt-surface'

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
  const iron = finish(0x697775, .4, .72), wood = finish(0x312d2a, .86)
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
  roamer: { cloth:0x647052, shade:0x39413a, accent:0xaa7752, mask:0x262d27, eye:0xebac62,
    width:.97, shell:.86, head:[.94,.92,.83], hoodLean:.079, cape:.58, clothSweep:1.94, clothFlare:.095 },
  guardian: { cloth:0x828a7a, shade:0x454c45, accent:0xa2a592, mask:0x595e52, eye:0xf3bc7f,
    width:1.23, shell:.48, head:[1.11,1.01,.70], hoodLean:.021, cape:.55, clothSweep:1.21, clothFlare:.10 },
  duelist: { cloth:0x343a40, shade:0x2e3033, accent:0x913e39, mask:0xb6aa91, eye:0x91ddcf,
    width:1.02, shell:.72, head:[1.07,.99,1.03], hoodLean:-.014, cape:.88, clothSweep:1.83, clothFlare:.16 },
  wisp: { cloth:0x426e66, shade:0x2b423e, accent:0x6f998b, mask:0x456c62, eye:0xa0d8ba,
    width:.88, shell:.88, head:[.86,.90,1.13], hoodLean:-.076, cape:.96, clothSweep:2.10, clothFlare:.20 },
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
  1:{cloth:0x662022,shade:0x382437,accent:0xe57635,mask:0xf3dcaf,eye:0xff593a,
    cape:1.09,clothFlare:.26,clothSweep:2.12,width:1.05,hoodLean:-.12},
  2:{cloth:0xae7744,shade:0x453d42,accent:0x4d847a,mask:0x544935,eye:0xffd477,
    cape:.75,clothFlare:.22,clothSweep:1.6,width:1.26},
  3:{cloth:0x284065,shade:0x132533,accent:0x89c9d5,mask:0x4c7183,eye:0xc5fffe,
    cape:.72,clothFlare:.29,clothSweep:1.68,width:.94,hoodLean:.09},
  4:{cloth:0x312239,shade:0x1c1826,accent:0xbd2451,mask:0xe4af64,eye:0xff8855,
    cape:1.12,clothFlare:.29,clothSweep:2.36,width:1.18,hoodLean:0},
}
function mantle(scene: T.Group, cape: T.Bone, hem: T.Bone, kind: Human, stage:number) {
  const art = {...profiles[kind],...wardens[stage]}, body = new Sculpture<Paint>()
  // One draped sheet with a supported shoulder line and two broad folds.
  for (let row = 0, previous: number[] = []; row <= 12; row++) {
    const t = row / 12, fall = T.MathUtils.smoothstep(t,0,.24)
    const ring: number[] = []
    for (let col = 0; col <= 18; col++) {
      const u = (col - 9) / 9, sweep = u * art.clothSweep
      const fold = Math.cos(u*8.7)*.020*t*t
      const x = Math.sin(sweep)*(.175+.085*fall+art.clothFlare*t)*art.width
      const y = 1.417-art.cape*t-.078*u*u*(1-t)+(.085*u-.078*Math.cos(u*4))*t*t
      const z = -.037-(.153+.095*fall+.075*t+fold)*Math.cos(sweep) + (kind==='wisp'?.056*u*t:0)
      const shade = .87+.12*u*u + .07*Math.cos(u*8.7)*t
      ring.push(body.vertex([x,y,z],mark(stage>0 && row===11 ? art.mask : kind==='duelist'?art.accent:art.cloth,
        [cape,hem,T.MathUtils.smoothstep(t,.23,.89)],shade)))
    }
    for (let i = 0; row && i < 18; i++) {
      body.indices.push(previous[i], ring[i], ring[i+1], previous[i], ring[i+1], previous[i+1])
    }
    previous = ring
  }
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
    [.741,.201,.118],[.814,.22,.151],[.911,.225,.149],[1.024,.202,.143],
    [1.161,.249,.164],[1.240,.273,.177],[1.355,.296,.166,-.008],[1.401,.217,.139,-.011],
    [1.445,.132,.109],[1.491,.115,.109,.021],[1.514,.128,.129,.029],
    [1.563,.165,.145,.039],[1.636,.182,.150,.034],[1.686,.176,.147,.023],
    [1.748,.150,.126,-.014],[1.812,.101,.092,-.044],[1.864,.043,.051,-.071],
  ]
  const [headWidth, headDepth, headHeight] = art.head
  const rings = torso.map(([y,w,d,z = 0], i) => {
    const crown = Math.max(0,(i - 13) / 3)
    const height = i < 10 ? y : 1.491 + (y-1.491)*headHeight
    const shoulder = heavy && i >= 5 && i <= 6 ? 1.13 : 1
    const brim = heavy && i >= 11 ? 1.1 + crown*.43 : boss && i >= 12 ? 1.16 : 1
    const ring = body.ring([art.hoodLean*crown,height,z], w*(i < 9 ? art.width*shoulder : headWidth*brim),
      d*(i < 9 ? art.width : headDepth),16,'up',angle => {
      const front = -Math.sin(angle)
      const visor = i >= 10 && i <= 13 && front > (heavy ? .55 : .69)
      const breast = heavy && i >= 4 && i <= 7 && front > .27
      const collar = !heavy && i === 8
      const tint = visor ? art.mask : breast || collar ? art.accent : i < 3 ? art.shade : art.cloth
      const bind: Bind = i < 3 ? [pelvis] : i === 3 ? [pelvis,chest,.60] :
        i === 8 ? [chest,head,.18] : i === 9 ? [chest,head,.57] : i >= 10 ? [head] : [chest]
      return mark(tint,bind,(.91+.11*front)* (i === 8 ? .87 : 1))
    }, i <= 9 ? art.shell : heavy ? .53 : boss ? .66 : .79)
    for (let n=0; n<ring.length; n++) {
      const vertex = ring[n], [x,h,depth] = body.points[vertex]
      const tip = i >= 13 && i <= 15 && (n === 10 || n === 14)
      if (stage===1 && i===14) body.points[vertex]=[x*2.05,h-.089,depth*1.64]
      else if (stage===3 && tip) body.points[vertex]=[x*1.78,h+(i===14?.22:.05),depth-.087]
      else if (stage===4 && i===15) body.points[vertex]=[x*1.55,h+.16-.14*Math.abs(Math.sin(n*Math.PI/4)),depth]
      else if (tip && boss) body.points[vertex] = [x*1.43,h+(i===14?.135:.040),depth-.031]
      else if (tip && heavy) body.points[vertex] = [x*1.08,h+(i===15?.076:.024),depth]
      else if (i === 6 && heavy) body.points[vertex] = [x,h+.054*Math.abs(x)/.4,depth]
    }
    return ring
  })
  const legs = [ {start:14,span:4}, {start:6,span:4} ]
  const arms = [ {start:14,span:4}, {start:6,span:4} ]
  for (let i = 1; i < rings.length; i++)
    body.band(rings[i-1],rings[i], i === 1 ? legs : i === 6 ? arms : [])
  body.cap(rings[0],[0,.72,0],mark(art.shade,[pelvis]),true)
  body.cap(rings.at(-1)!,[art.hoodLean*1.24,1.491+.415*headHeight,-.097],mark(art.cloth,[head]))
  const shoulder = heavy ? .293 : .261
  for (const side of [-1,1]) {
    const id = side < 0 ? 'R' : 'L'
    const hole = side < 0 ? 1 : 0
    const thigh = joint(pelvis,'Thigh'+id,[side*.128,-.015,0])
    const shin = joint(thigh,'Shin'+id,[0,-.37,0])
    const foot = joint(shin,'Foot'+id,[0,-.35,0])
    limb(body,{ port:body.port(rings[0],rings[1],legs[hole].start,4), x:side*.128,z:0,
      rows:[[.701,.098,.109],[.607,.091,.098],[.51,.079,.089,.015],[.453,.073,.079,.016],
        [.389,.075,.083,.01],[.255,.063,.067,-.013],[.157,.061,.066],[.105,.066,.103,.035],[.07,.064,.124,.047]],
      bind:[[pelvis,thigh,.72],[thigh],[thigh,shin,.20],[thigh,shin,.53],[thigh,shin,.90],[shin],
        [shin,foot,.33],[foot],[foot]],
      tints:[art.shade,art.shade,art.cloth,art.cloth,art.shade,art.shade,art.shade,art.shade,art.shade] })
    const arm = joint(chest,'Arm'+id,[side*shoulder,.43,0])
    const fore = joint(arm,'Fore'+id,[0,-.285,0])
    const hand = joint(fore,'Hand'+id,[0,-.26,0])
    const upper = heavy?.118:boss?.103:.086
    limb(body,{ port:body.port(rings[5],rings[6],arms[hole].start,4), x:side*shoulder,z:0,
      rows:[[1.204,upper,.104],[1.13,upper*.88,.092],[1.073,.076,.077],[1.026,.066,.071],
        [.967,.067,.071],[.849,.061,.061],[.788,.055,.056],[.747,.059,.061,.01],[.707,.048,.058,.013]],
      bind:[[arm,chest,.12],[arm],[arm,fore,.17],[arm,fore,.59],[fore],[fore],[fore,hand,.27],[hand],[hand]],
      tints:[art.cloth,art.cloth,art.cloth,art.shade,art.shade,art.shade,art.shade,art.mask,art.mask] })
    if (side < 0) weapon(hand,kind)
  }
  if (kind === 'roamer' || boss) {
    const sheath = joint(pelvis, 'Sheath', [.307,.082,.06]), length = kind === 'roamer' ? 1.10 : 1.43
    joint(sheath, 'Mouth', [0,.104,0])
    solid(sheath,'ScabbardBody','up',[[-length+.039,.015,.014,.057],[-length+.089,.046,.024,.055],
      [-length*.67,.067,.030,.035],[-.27,.080,.034,.011],[.104,.080,.035]],8,finish(boss?0x282b2d:0x494438,.77),.62)
  }
  bindBody(scene,body,heavy?.81:.92,heavy?.09:boss?.07:0)
  eyes(head,art.eye,heavy?.141:boss?.111:.106,(heavy?.119:boss?.161:.132),.034+.149*headDepth)
  mantle(scene,cape,hem,kind,stage)
}

function beast(scene: T.Group) {
  const blue = 0x526d70, dark = 0x354a4b, bone = 0x9c9c84
  const chest = joint(scene,'Chest',[0,.82,0]), head = joint(chest,'Head',[0,.15,.449])
  const tail = joint(chest,'Tail',[0,.048,-.50]), end = joint(tail,'TailTip',[0,.12,-.91])
  joint(head,'BladeBase',[0,-.023,.20])
  joint(head,'BladeTip',[0,-.101,.59])
  const body = new Sculpture<Paint>()
  type Back = readonly [z:number,y:number,w:number,d:number,bind:Bind]
  const back: readonly Back[] = [
    [-1.49,.99,.021,.031,[end]],[-1.34,.99,.061,.05,[tail,end,.76]],
    [-1.10,1.00,.073,.062,[tail,end,.24]],[-.83,.945,.101,.078,[tail]],
    [-.61,.90,.14,.133,[chest,tail,.48]],[-.48,.88,.202,.199,[chest]],
    [-.25,.871,.236,.23,[chest]],[-.11,.831,.205,.211,[chest]],
    [.11,.875,.237,.249,[chest]],[.245,.899,.275,.257,[chest]],
    [.471,.899,.247,.256,[chest]],[.565,.943,.202,.219,[chest,head,.43]],
    [.636,.986,.182,.191,[head]], [.743,.993,.185,.151,[head]],
    [.842,.957,.155,.103,[head]],[.938,.951,.095,.065,[head]],
    [.995,.929,.07,.046,[head]],
  ]
  const rings = back.map(([z,y,w,d,bind],i) => {
    const ring = body.ring([0,y,z],w,d,16,'front',angle => {
      const sky = Math.sin(angle)
      return mark(i > 11 && sky > -.32 && i < 16 ? bone : sky > -.52 && i > 3 && i < 12 ? blue : dark,
        bind,.94 + .14*sky)
    }, i > 11 ? .71 : .97)
    if (i === 12 || i === 13)
      for (const side of [2,6]) {
        const j = ring[side], [x,h,depth] = body.points[j]
        body.points[j] = [x*1.15,h+(i===12?.217:.082),depth-.12]
      }
    return ring
  })
  const ports = [{start:8,span:3},{start:13,span:3}]
  // The flanks branch into four limbs, with the belly between their roots.
  for (let i = 1; i < rings.length; i++) body.band(rings[i-1],rings[i],i===6||i===10?ports:[])
  body.cap(rings[0],[0,.99,-1.55],mark(dark,[end]),true)
  body.cap(rings.at(-1)!,[0,.92,1.018],mark(dark,[head]))
  for(const [id,x,z] of [['FR',-.206,.358],['FL',.206,.358],['BR',-.206,-.366],['BL',.206,-.366]] as const) {
    const front = id[0] === 'F'
    const leg = joint(chest,'Leg'+id,[x,-.063,z])
    const knee = joint(leg,'Knee'+id,[0,-.306,front?-.022:-.065])
    const paw = joint(knee,'Paw'+id,[0,-.332,front?.045:.078])
    const band = front ? 10 : 6, hinge = front ? -.022 : -.065, pad = front ? .023 : .013
    limb(body,{ port:body.port(rings[band-1],rings[band],ports[x<0?0:1].start,3),x,z,
      rows:[[.61,front?.114:.123,front?.118:.144,-.024],[.53,.089,.092,hinge*.65],
        [.452,.062,.078,hinge],[.39,.057,.059,hinge-.011],[.29,.046,.045,hinge+.014],
        [.18,.04,.037,pad],[.12,.052,.067,pad+.032],[.078,.058,.087,pad+.047]],
      bind:[[leg,chest,.12],[leg],[leg,knee,.56],[leg,knee,.91],[knee],[knee,paw,.27],[paw],[paw]],
      tints:[blue,blue,blue,dark,dark,dark,dark,dark] })
  }
  bindBody(scene,body,.87,.035)
  const glow = new T.MeshStandardMaterial({color:0xffb866,emissive:0xffb866,emissiveIntensity:.68,side:T.DoubleSide})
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
