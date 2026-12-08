import { Bone, BufferGeometry, Float32BufferAttribute, SkinnedMesh, Uint16BufferAttribute, Vector3 } from 'three'
import { masterColors, travelerCloth } from './traveler-material'

type Finish = Parameters<typeof masterColors>[0]
type Weights = [string, number][]
type Ring = number[]
type Profile = readonly [height: number, width: number, depth: number, sweep?: number]
const sectors = 48, tau = Math.PI * 2
const wrap = (i: number) => (i + sectors) % sectors
export function smooth(lo: number, hi: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - lo) / (hi - lo)))
  return t * t * (3 - 2 * t)
}
function between(a: string, b: string, t: number): Weights {
  return [[a, 1-t], [b, t]]
}

// The garment is one sewn surface. An armhole owns the exact boundary indices
// continued by its sleeve, and both legs share a single front-to-back gusset.
// Only bind-pose construction runs here. The compiled pattern is immutable.
class Pattern {
  readonly points: Vector3[] = []
  readonly triangles: number[] = []
  readonly dyes: Finish[] = []
  private readonly colors: number[] = []
  private readonly finishes: number[] = []
  private readonly sleeves: number[] = []
  private readonly joints: number[] = []
  private readonly weights: number[] = []
  private readonly jointIndex: Map<string,number>
  constructor(order: Bone[]) {
    this.jointIndex = new Map(order.map((bone, index) => [bone.name, index]))
  }
  point(p: Vector3, weights: Weights, color: Finish, shade: number, sleeve = 0) {
    const id = this.points.length
    this.points.push(p)
    this.dyes.push(color)
    this.colors.push(...masterColors(color, shade))
    this.finishes.push(color === 'leather' ? 1 : color === 'shadow' ? -1 : 0)
    this.sleeves.push(sleeve)
    for (let j = 0; j < 4; j++) {
      const slot = weights[j]
      this.joints.push(slot ? this.jointIndex.get(slot[0])! : 0)
      this.weights.push(slot ? slot[1] : 0)
    }
    return id
  }
  quad(a: number,b: number,c: number,d: number) {
    this.triangles.push(a,b,c, a,c,d)
  }
  join(a: Ring,b: Ring) {
    for (let i = 0; i < a.length; i++) {
      const next = (i+1) % a.length
      this.quad(a[i], a[next], b[next], b[i])
    }
  }
  cap(edge: Ring, center: number) {
    for (let i = 0; i < edge.length; i++) this.triangles.push(edge[i],edge[(i+1)%edge.length],center)
  }
  geometry(seam: Ring) {
    // Skip the unused interior samples of the two armholes and the face cutout.
    const remap = new Map<number,number>()
    for (const id of this.triangles) if (!remap.has(id)) remap.set(id,remap.size)
    const used = [...remap.keys()]
    const select = (data: number[], width: number) => used.flatMap(i => data.slice(i*width, (i+1)*width))
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(used.flatMap(i => this.points[i].toArray()), 3))
    geometry.setAttribute('color', new Float32BufferAttribute(select(this.colors,3),3))
    geometry.setAttribute('clothFinish',new Float32BufferAttribute(select(this.finishes,1),1))
    geometry.setAttribute('sleeve', new Float32BufferAttribute(select(this.sleeves,1),1))
    geometry.setAttribute('skinIndex',new Uint16BufferAttribute(select(this.joints,4),4))
    geometry.setAttribute('skinWeight',new Float32BufferAttribute(select(this.weights,4),4))
    geometry.setIndex(this.triangles.map(id => remap.get(id)!))
    geometry.userData.capeSeam = seam.map(id => remap.get(id)!)
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
    return geometry
  }
}

const panelLeft = -5, panelRight = 3
// Ease the two edges of the pale facing into adjacent welts. Their narrow
// paired loops give the cut a clean, physical lip without an overlay mesh.
function cutAngle(column: number, height: number) {
  let i = column > sectors/2 ? column-sectors : column
  if (i === panelLeft-1) i = panelLeft-.13
  if (i === panelRight+1) i = panelRight+.13
  const angle = tau*i/sectors
  const bias = (.75-1.51*smooth(.78,1.49,height)) * (1-smooth(1.435,1.505,height)) * Math.max(0,Math.cos(angle))**2
  return angle+bias
}
function hipWeights(x: number, y: number, side?: 'R'|'L'): Weights {
  const pelvis = smooth(.61,.922,y)
  const across = smooth(-.105,.105,x)
  const split = side ? 1-smooth(.64,.765,y) : 0
  const left = across*(1-split)+(side === 'L' ? split : 0)
  return [['Pelvis',pelvis],['ThighL',(1-pelvis)*left],['ThighR',(1-pelvis)*(1-left)]]
}
function shoulderWeights(y: number, lateral: number): Weights {
  const side = lateral < 0 ? 'R' : 'L', x = Math.abs(lateral)
  const distance = .92*(x-.18)+.62*(1.394-y)
  const arm = smooth(-.03,.226,distance)*smooth(.120,.277,x+.36*(y-1.24))
  const clav = .84*smooth(.087,.225,x)*smooth(1.15,1.31,y)
  return [['Chest',(1-arm)*(1-clav)],['Clav'+side,(1-arm)*clav],['Arm'+side,arm]]
}
function chestWeights(y: number, lateral: number): Weights {
  if (y < .98) return between('Pelvis','Spine',smooth(.86,1.02,y))
  if (y < 1.16) return between('Spine','Chest',smooth(.98,1.16,y))
  if (y < 1.458) return shoulderWeights(y,lateral)
  return between('Chest','Head',smooth(1.459,1.55,y))
}
// A level shoulder, pinched waist and high-cut split robe provide the large
// shape. Section depth is deliberately independent of section width.
const bodyProfile: readonly Profile[] = [
  [.770,.194,.122], [.795,.196,.125], [.842,.188,.123], [.885,.173,.117],
  [.933,.153,.108], [.976,.141,.102], [1.005,.138,.101], [1.066,.149,.108],
  [1.148,.175,.123], [1.213,.192,.134], [1.26,.203,.132],
  [1.286,.211,.133], [1.319,.224,.137], [1.36,.239,.139], [1.398,.243,.134], [1.423,.230,.125],
  [1.436,.204,.117], [1.445,.157,.103], [1.451,.124,.105], [1.457,.107,.099],
  [1.486,.104,.10], [1.496,.105,.10], [1.501,.096,.087], [1.511,.081,.077],
]
const sleeveBottom = 11, sleeveTop = 15, sleeveHalf = 5
const slotColumn = (i: number) => Math.abs(i+.5-sectors/4)<sleeveHalf || Math.abs(i+.5-sectors*3/4)<sleeveHalf
function torso(pattern: Pattern) {
  const rings = bodyProfile.map(([y,rx,rz],row) => Array.from({length:sectors},(_,i) => {
    const angle = cutAngle(i,y), sin = Math.sin(angle), cos = Math.cos(angle)
    const column = i > sectors/2 ? i-sectors : i
    const panel = column >= panelLeft && column <= panelRight
    const cloth = panel && y < 1.448 ? 'lining' : 'outer'
    const fold = panel ? .0045*Math.cos((column+1)*.43) : .0055*Math.cos(angle*4+.8*y)
    const x = rx*Math.sign(sin)*Math.abs(sin)**.91
    const z = (rz+fold)*Math.sign(cos)*Math.abs(cos)**.87 - .006
    const h = y + (row < 2 ? .022*Math.abs(sin)**2 - .008*sin : 0)
      + .0055*sin*smooth(1.445,1.481,y)*(1-smooth(1.484,1.511,y))
      - .008*Math.max(0,cos)*smooth(1.445,1.486,y)
      - .024*(1-Math.max(0,cos))*smooth(1.445,1.515,y)
    // The lower bifurcation already borrows weight on the same side of the pelvis.
    const seam = y === 1.445 && i >= 20 && i <= 28
    const weight: Weights = seam ? [['Chest',1]] : y < .90 ? hipWeights(x,h) : chestWeights(y,x)
    return pattern.point(new Vector3(x,h,z),weight,cloth,.40+.10*cos-.12*sin)
  }))
  for (let row = 0; row < rings.length-1; row++) for (let i = 0; i < sectors; i++) {
    if (row >= sleeveBottom && row < sleeveTop && slotColumn(i)) continue
    const next = wrap(i+1)
    pattern.quad(rings[row][i],rings[row][next],rings[row+1][next],rings[row+1][i])
  }
  return rings
}
// Oriented rectangular hole in a circular grid. Its boundary faces the next
// material section and is reused by index rather than duplicated for seams.
function cutout(grid: Ring[], low: number, high: number, left: number, right: number) {
  const ring: Ring = []
  for (let x = left; x < right; x++) ring.push(grid[low][wrap(x)])
  for (let y = low; y < high; y++) ring.push(grid[y][wrap(right)])
  for (let x = right; x > left; x--) ring.push(grid[high][wrap(x)])
  for (let y = high; y > low; y--) ring.push(grid[y][wrap(left)])
  return ring
}

const hoodProfile: readonly Profile[] = [
  [1.521,.079,.091,-.018], [1.54,.087,.102,-.019],
  [1.572,.088,.106,-.013], [1.587,.093,.114,-.012], [1.607,.095,.121,.003],
  [1.627,.101,.128,-.001], [1.664,.105,.137,-.005], [1.7,.111,.140,-.012],
  [1.731,.111,.143,-.014], [1.739,.108,.141,-.019], [1.756,.10,.132,-.030],
  [1.774,.084,.111,-.043], [1.787,.056,.083,-.051], [1.793,.028,.046,-.063],
]
function hood(pattern: Pattern, collar: Ring) {
  const lower = 2, upper = 8, radius = 8
  const rows = hoodProfile.map(([y,rx,rz,z0],row) => Array.from({length:sectors},(_,i) => {
    const a = tau*i/sectors, u = Math.sin(a), front = Math.cos(a)
    const drape = .005*Math.cos(4*a+.27)*smooth(1.55,1.69,y)
    const brow = Math.max(0,front)**3
    const chin = (1-smooth(1.56,1.63,y))*(.033*(1-brow)-.005*brow)
    const h = y+chin + .017*brow*smooth(1.68,1.724,y)*(1-smooth(1.74,1.79,y))
    const cheeks = 1-.32*(1-smooth(1.55,1.66,y))*Math.max(0,front)**.5
    const nape = (1-smooth(1.53,1.69,y))*(1-Math.max(0,front))
    const eave = smooth(1.68,1.73,y)*(1-smooth(1.73,1.79,y))
    const p = new Vector3((rx+drape+.01*nape)*u*cheeks-.013*smooth(1.73,1.80,y),
      h+.006*u*eave-.027*u*u*Math.max(0,front)*eave-.049*nape,
      z0!+rz*front+(row === upper ? .003*brow : 0))
    return pattern.point(p,chestWeights(y,p.x),'outer',.36+.19*smooth(1.56,1.78,h)-.10*u)
  }))
  pattern.join(collar,rows[0])
  for (let r = 0; r < rows.length-1; r++) for (let i = 0; i < sectors; i++) {
    const j = i > sectors/2 ? i-sectors : i
    if (r >= lower && r < upper && j >= -radius && j < radius) continue
    const k = wrap(i+1)
    pattern.quad(rows[r][i],rows[r][k],rows[r+1][k],rows[r+1][i])
  }
  pattern.cap(rows.at(-1)!,pattern.point(new Vector3(-.013,1.796,-.074),[['Head',1]],'outer',.56))
  const opening = cutout(rows,lower,upper,-radius,radius)
  // Cut the face back underneath the overhanging brow and sculpt the quiet
  // central ridge into the cavity itself. All recess rings share the hood skin.
  let previous = opening
  for (const [scale, setback, ridge, finish] of [
    [.982,.004,.001,'binding'], [.93,.014,.002,'outer'], [.86,.049,.008,'shadow'],
    [.59,.055,.016,'shadow'], [.27,.058,.024,'shadow'],
  ] as const) {
    const rim = opening.map(id => {
      const p = pattern.points[id], x = p.x*scale
      const center = 1-Math.min(1,Math.abs(x)/.095)
      const depth = finish === 'shadow' ? .040+(p.z-.105)*scale*.83+ridge*center
        +.021*smooth(1.68,1.74,p.y)*scale : p.z*scale-setback
      return pattern.point(new Vector3(x,1.65+(p.y-1.65)*scale,depth),
        [['Head',1]],finish, finish==='binding' ? .16 : .23+.28*center)
    })
    pattern.join(previous,rim)
    previous = rim
  }
  pattern.cap(previous,pattern.point(new Vector3(0,1.656,.068),[['Head',1]],'shadow',.4))
}

type Section = readonly [along: number, width: number, depth: number]
const armSections: readonly Section[] = [
  [.02,.072,.077],[.085,.073,.077],[.16,.069,.074],[.28,.063,.066],[.48,.058,.058],
  [.68,.05,.050],[.83,.047,.047],[.93,.046,.046],[1,.044,.046],[1.075,.047,.049],
  [1.17,.05,.05],[1.26,.047,.047],[1.30,.046,.046],[1.33,.044,.044],[1.48,.041,.043],
  [1.7,.033,.038],[1.82,.031,.034],[1.9,.029,.031],[1.96,.031,.032],
  [2,.038,.039],[2.036,.038,.041],[2.071,.035,.037],[2.103,.027,.031],[2.12,.016,.018],
]
const legSections: readonly Section[] = [
  [.30,.083,.11],[.37,.092,.109],[.45,.099,.106],[.53,.103,.105],
  [.60,.105,.103],[.69,.108,.101],[.77,.110,.098],[.79,.108,.095],[.80,.094,.080],
  [.82,.076,.068],[.86,.065,.062],[.89,.061,.060],[.95,.063,.063],[1,.064,.067],[1.055,.060,.061],
  [1.13,.059,.06],[1.22,.061,.061],[1.34,.061,.063],[1.44,.056,.058],
  [1.62,.047,.052],[1.77,.041,.045],[1.89,.039,.042],[1.96,.042,.045],
  [2,.045,.056],[2.06,.046,.091],[2.12,.049,.123],[2.165,.05,.128],[2.19,.047,.124],
]
function limb(pattern: Pattern,bones: Record<string,Bone>,root: Ring,side: 'R'|'L',leg: boolean) {
  const sign = side === 'L' ? 1 : -1
  const [upper,middle,end] = (leg ? ['Thigh','Shin','Foot'] : ['Arm','Fore','Hand']).map(name => bones[name+side])
  const lengthA = middle.position.length(), lengthB = end.position.length()
  let previous = root, last = new Vector3()
  // Project the real cut edge into the first cross-section. The resulting
  // meridians run from armpit to cuff or from crotch to ankle without twisting;
  // closely spaced lapel/welt samples keep the same meridian across the fork.
  const angles = root.map(id => {
    const p = pattern.points[id]
    return leg ? Math.atan2((p.x-sign*.105)/.10,p.z/.115)
      : Math.atan2(sign*(p.y-1.355)/.068,p.z/.076)
  })
  for (const [u,rx,rz] of leg ? legSections : armSections) {
    const along = u <= 1 ? lengthA*u : lengthA+lengthB*(u-1)
    const t = smooth(.83,1.17,u), s = smooth(1.82,2.045,u)
    const w: Weights = u < 1.5 ? between(upper.name,middle.name,t) : between(middle.name,end.name,s)
    const shoulderTurn = leg ? 0 : sign*.51*(1-smooth(.02,.38,u))
    const crownDrop = leg ? 0 : .031*(1-smooth(.02,.34,u))
    const center = new Vector3(leg ? 0 : sign*.016*(1-smooth(.02,.27,u)), -along-crownDrop,
      leg ? .070*smooth(1.97,2.14,u) : -.005)
    last = center.clone().applyMatrix4(upper.matrixWorld)
    const ring = Array.from({length:root.length},(_,i) => {
      const a = angles[i], sin = Math.sin(a), cos = Math.cos(a)
      const sa = Math.sign(sin)*Math.abs(sin)**.85, ca = Math.sign(cos)*Math.abs(cos)**.84
      const fold = leg && u < .80 ? .007*Math.cos(3*a+sign*.7) : 0
      const width = (rx+fold)*sa
      const train = Math.max(0,ca) * (.63-.36*sa)
      const skirt = leg ? (sign === 1 ? -.133*train + .011*sa : .063+.027*sa)
        * smooth(.34,.72,u)*(1-smooth(.80,1.40,u)) : 0
      const thumbWeb = Math.max(0,-sign*sa)*Math.max(0,ca+.25)
      const thumb = leg ? 0 : .019*thumbWeb*smooth(1.92,2.01,u)*(1-smooth(2.04,2.105,u))
      // Four folded fingers form one knuckle shelf wrapping back under the
      // local Z-axis of the grip; the thumb crosses on the opposite face.
      const curl = leg ? 0 : .016*smooth(2.02,2.105,u)
      const knuckle = leg ? 0 : .007*Math.max(0,sa*sign)*smooth(1.96,2.025,u)*(1-smooth(2.04,2.10,u))
      const toe = leg ? smooth(2,2.13,u) : 0
      const p = new Vector3(center.x + width*Math.cos(shoulderTurn)-sign*(thumb+curl)+sign*knuckle,
        center.y + width*Math.sin(shoulderTurn) + skirt + .26*thumb,
        center.z + (rz+fold)*ca + toe*.008*Math.cos(2*a))
      p.applyMatrix4(upper.matrixWorld)
      const facing = leg && pattern.dyes[root[i]] === 'lining' && (sign === 1 ? u < .80 : u < .37)
      const finish = facing ? 'lining' : leg ? (u >= 1.34 ? 'leather' : 'outer') : (u >= 1.33 ? 'leather' : 'outer')
      let skin = !leg && u < .83 ? shoulderWeights(p.y,p.x) : w
      if (leg && u < 1.51) {
        const knee = smooth(.76,1.24,(along-skirt)/lengthA)
        skin = hipWeights(p.x,p.y,side)
        for (const joint of skin) joint[1] *= 1-knee
        skin.push([middle.name,knee])
      }
      return pattern.point(p,skin,finish,.44+.17*ca-.09*sa + toe*.05,leg ? 0 : 1)
    })
    pattern.join(previous,ring)
    previous = ring
  }
  pattern.cap(previous,pattern.point(last,[[end.name,1]], 'leather',.32,leg ? 0 : 1))
}
function tailor(bones: Record<string,Bone>, order: Bone[]) {
  const pattern = new Pattern(order)
  const torsoRows = torso(pattern)
  hood(pattern,torsoRows.at(-1)!)
  const hip = torsoRows[0], backColumn = sectors/2
  // The diagonal lapel shifts the front chart. Split at the anatomical center
  // of the pelvis, independently from the front column of the garment pattern.
  let frontColumn = 0
  for (let i = 1; i < sectors; i++) {
    const p = pattern.points[hip[i]]
    if (p.z > 0 && Math.abs(p.x) < Math.abs(pattern.points[hip[frontColumn]].x)) frontColumn = i
  }
  const front = hip[frontColumn], back = hip[backColumn]
  const gusset = [front]
  for (let i = 1; i < 10; i++) {
    const t = i/10, z = pattern.points[front].z*(1-t)+pattern.points[back].z*t
    const p = new Vector3(pattern.points[front].x*(1-t),.768-.028*Math.sin(t*Math.PI),z)
    gusset.push(pattern.point(p,hipWeights(p.x,p.y),t < .25 ? 'lining' : 'outer',.29))
  }
  gusset.push(back)
  for (const [side,sign] of [['R',-1],['L',1]] as const) {
    const shoulder = sign === 1 ? sectors/4 : sectors*3/4
    limb(pattern,bones,cutout(torsoRows,sleeveBottom,sleeveTop,shoulder-sleeveHalf,shoulder+sleeveHalf),side,false)
    const root: Ring = []
    if (sign === 1) {
      for (let i = backColumn; ; i = wrap(i-1)) {
        root.push(hip[i]); if (i === frontColumn) break
      }
      root.push(...gusset.slice(1,-1))
    } else {
      for (let i = frontColumn; ; i = wrap(i-1)) {
        root.push(hip[i]); if (i === backColumn) break
      }
      root.push(...gusset.slice(1,-1).reverse())
    }
    limb(pattern,bones,root,side,true)
  }
  const yoke = bodyProfile.findIndex(([height]) => height === 1.445)
  return pattern.geometry(torsoRows[yoke].slice(20,29).reverse())
}
let pattern: BufferGeometry | undefined
export function sculptTraveler(bones: Record<string,Bone>, order: Bone[]) {
  pattern ??= tailor(bones,order)
  const mesh = new SkinnedMesh(pattern, travelerCloth)
  mesh.name = 'TravelerBody'
  mesh.frustumCulled = false
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}
