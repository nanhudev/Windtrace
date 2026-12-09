import { Bone, BufferGeometry, Float32BufferAttribute, SkinnedMesh, Uint16BufferAttribute, Vector3 } from 'three'
import { finishValue, masterColors, travelerCloth } from './traveler-material'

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
  private readonly colors: number[] = []
  private readonly finishes: number[] = []
  private readonly face: number[] = []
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
    this.colors.push(...masterColors(color, shade))
    this.finishes.push(finishValue(color))
    this.face.push(p.x,p.y-1.650,Number(color === 'shadow'))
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
  geometry(collar: Ring, hem: Ring, scarfSeam: Ring) {
    // Skip the unused interior samples of the two armholes and the face cutout.
    const remap = new Map<number,number>()
    for (const id of this.triangles) if (!remap.has(id)) remap.set(id,remap.size)
    const used = [...remap.keys()]
    const select = (data: number[], width: number) => used.flatMap(i => data.slice(i*width, (i+1)*width))
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(used.flatMap(i => this.points[i].toArray()), 3))
    geometry.setAttribute('color', new Float32BufferAttribute(select(this.colors,3),3))
    // A continuous bias cut in bind-space metres leaves no cylindrical UV seam
    // through the sewn armholes. Cross-grain folds keep a small depth component.
    geometry.setAttribute('uv',new Float32BufferAttribute(used.flatMap(i => {
      const p = this.points[i]
      return [3.5*(p.x+.65*p.z), 3.5*(p.y+.25*p.z)]
    }),2))
    geometry.setAttribute('faceCoord',new Float32BufferAttribute(select(this.face,3),3))
    geometry.setAttribute('clothFinish',new Float32BufferAttribute(select(this.finishes,1),1))
    geometry.setAttribute('sleeve', new Float32BufferAttribute(select(this.sleeves,1),1))
    geometry.setAttribute('skinIndex',new Uint16BufferAttribute(select(this.joints,4),4))
    geometry.setAttribute('skinWeight',new Float32BufferAttribute(select(this.weights,4),4))
    geometry.setIndex(this.triangles.map(id => remap.get(id)!))
    geometry.userData.capeRing = collar.map(id => remap.get(id)!)
    geometry.userData.scarfSeam = scarfSeam.map(id => remap.get(id)!)
    geometry.userData.capeHem = hem.map(id => remap.get(id)!)
    geometry.userData.capeSeam = geometry.userData.capeRing.slice(20,29).reverse()
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
    return geometry
  }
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
  return y < 1.498 ? between('Chest','Neck',smooth(1.459,1.498,y))
    : between('Neck','Head',smooth(1.498,1.552,y))
}
// The inner kosode and broad obi continue into the trouser fork. Front folds
// are cut into the teal fabric, with no second colored panel down either leg.
const bodyProfile: readonly Profile[] = [
  [.770,.187,.121], [.797,.197,.124], [.85,.184,.119], [.89,.169,.114],
  [.916,.156,.109], [.924,.164,.118], [.958,.163,.118], [.991,.159,.117],
  [.998,.146,.106], [1.082,.154,.110], [1.186,.183,.123],
  [1.286,.206,.128], [1.318,.216,.131], [1.356,.233,.133], [1.387,.236,.127], [1.411,.224,.12],
  [1.428,.201,.116], [1.445,.157,.103],
]
const sleeveBottom = 11, sleeveTop = 15, sleeveHalf = 5
const slotColumn = (i: number) => Math.abs(i+.5-sectors/4)<sleeveHalf || Math.abs(i+.5-sectors*3/4)<sleeveHalf
function torso(pattern: Pattern) {
  const rings = bodyProfile.map(([y,rx,rz],row) => Array.from({length:sectors},(_,i) => {
    const angle = tau*i/sectors, front = Math.max(0,Math.cos(angle))
    const lapel = smooth(.990,1.045,y)*(1-smooth(1.374,1.427,y))*front
    const a = angle+(1.24-y)*2.5*front*front*lapel
    const sin = Math.sin(a), cos = Math.cos(a)
    const sewn = i < 2 ? lapel : 0
    const belt = y >= .924 && y <= .991
    const fold = belt ? .003*Math.cos(2*a+row) : .005*Math.cos(6*a+.7*y) + .010*sewn
    const x = rx*sin
    const h = y + (row < 2 ? .018*sin*sin : 0) + (belt ? .012*sin + .004*cos : 0)
    const p = new Vector3(x,h,(rz+fold)*cos-.006)
    const weight: Weights = row === bodyProfile.length-1 ? [['Chest',1]] : y < .90 ? hipWeights(x,h) : chestWeights(y,x)
    // The open robe front has two narrow facings under the shoulder cape.
    // The obi crosses both; the dark centre of the kosode remains exposed.
    const angular = Math.min(i,sectors-i)
    const facing = angular>=6 && angular<=9 && y>.998 && y<1.32
    const backYoke = cos < -.25 && y >= 1.186
    const finish: Finish = belt ? 'leather' :
      facing && angular === 6 ? 'binding' : facing || backYoke ? 'mantle' : 'outer'
    return pattern.point(p,weight,finish,backYoke ? .21 : .47+.13*cos + sewn*(i === 0 ? .32 : -.25))
  }))
  for (let row = 0; row < rings.length-1; row++) for (let i = 0; i < sectors; i++) {
    if (row >= sleeveBottom && row < sleeveTop && slotColumn(i)) continue
    const next = wrap(i+1)
    pattern.quad(rings[row][i],rings[row][next],rings[row+1][next],rings[row+1][i])
  }
  return rings
}

// Follow the lining out from the neck, across the shoulder and around the
// turned hem, then return along its outside. The front cut converges beneath
// the scarf and leaves a V opening over the sternum.
function shoulderCape(pattern: Pattern, yoke: Ring) {
  const bands: [number, number, Finish][] = [
    [.09,-.005,'mantle'], [.52,-.005,'mantle'], [1,-.003,'mantle'],
    [1,0,'binding'], [.989,.001,'binding'], [.971,.001,'mantle'],
    [.77,.002,'mantle'], [.42,.002,'mantle'], [.13,.001,'mantle'], [0,0,'mantle'],
  ]
  let edge = yoke, hem: Ring = []
  for (const [s,offset,finish] of bands) {
    const ring = yoke.map((_,i) => {
      const a = tau*i/sectors, x = Math.sin(a), z = Math.cos(a)
      const front = Math.max(0,z), side = Math.abs(x)
      const opening = front > 0 ? 1-smooth(.03,.49,side) : 0
      const shape = s*(1-.84*opening)
      const swell = 1-(1-shape)**2.06
      const radius = .102 + (.204+.085*side**3)*swell
      const depth = .095 + (.116+.007*side**2)*swell
      const flute = shape*Math.sin(6*a)*(.003+.004*shape)
      const y = 1.467 - .030*front**3 - (.218+.006*side*side)*shape**(1.23+.54*side*side) +
        .010*Math.cos(4*a)*shape*shape
      const p = new Vector3(x*(radius+flute+offset),y+offset*.4,z*(depth+flute+offset)-.006)
      // A shoulder cape rests mainly on the clavicle and peels away from a
      // lifted sleeve. Distribute arm influence continuously around the hem:
      // a steep change between neighboring fronts makes a lifted sleeve tear.
      const suffix = x < 0 ? 'R' : 'L'
      const arm = .71*shape*side**2
      const clav = .70*swell*side*(1-arm)
      const w: Weights = [['Chest',1-clav-arm],['Clav'+suffix,clav],['Arm'+suffix,arm]]
      return pattern.point(p,w,finish,.58+.1*z+.05*Math.cos(a*5)*swell)
    })
    pattern.join(edge,ring)
    edge = ring
    // The free cloak starts under the overlap, above the rolled edge. In
    // profile the shoulder layer therefore covers the top of the long cloth.
    if (s === .77) hem = ring
  }
  return { neck:edge, hem }
}

// Bias-wrapped linen with two lobes, a diagonal crease and a V under the chin.
// Even its highest front point stays below the lowest hood opening.
function neckWrap(pattern: Pattern, base: Ring) {
  let edge = base, tailSeam: Ring = []
  const wraps = [
    [1.453,.125,.112,.00], [1.450,.153,.135,.014], [1.463,.157,.146,.024],
    [1.478,.149,.138,.022], [1.480,.140,.128,.012], [1.486,.151,.145,-.015],
    [1.501,.146,.137,-.012], [1.510,.130,.122,0], [1.508,.112,.105,0],
  ]
  for (const [height,rx,rz,cross] of wraps) {
    const ring = base.map((_,i) => {
      const a = tau*i/sectors, x = Math.sin(a), z = Math.cos(a), front = Math.max(0,z)
      const h = height + cross*x*.70 - (.024 - .022*smooth(1.477,1.504,height))*front**3
      const p = new Vector3(rx*x,h,rz*z-.005)
      // The upper bias follows the turning chin. Keep the back knot pinned
      // to the yoke so the long tail does not open a gap at its attachment.
      const chinFollow = .74*smooth(1.449,1.502,height)*smooth(-.50,.04,z)
      return pattern.point(p,between('Chest','Head',chinFollow),'silk',.46+.16*front-.10*x)
    })
    pattern.join(edge,ring)
    edge = ring
    // Lay the tail into the rear crest, reading its two real sewn edges
    // left-to-right in bind space. Both ends follow the same red bias.
    if (height === 1.463) tailSeam = [ring[27],ring[26],ring[25]]
  }
  return { neck:edge, tailSeam }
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
  [1.521,.076,.092,-.010], [1.54,.086,.106,-.010],
  [1.572,.093,.116,-.007], [1.587,.099,.122,-.010], [1.607,.105,.129,-.004],
  [1.627,.110,.136,-.006], [1.664,.116,.144,-.009], [1.7,.118,.146,-.014],
  [1.731,.115,.145,-.019], [1.739,.111,.143,-.023], [1.756,.10,.132,-.032],
  [1.774,.084,.111,-.043], [1.787,.056,.083,-.051], [1.793,.028,.046,-.063],
]
function hood(pattern: Pattern, collar: Ring) {
  const lower = 2, upper = 8, radius = 8
  const rows = hoodProfile.map(([y,rx,rz,z0],row) => Array.from({length:sectors},(_,i) => {
    // The cheek boundary curves forward under the brow and closes around the
    // chin. A straight meridian here reads as the edge of a rigid helmet.
    const base = tau*i/sectors
    const taper = (1-smooth(1.566,1.687,y))*.34
    const a = base - taper*Math.sin(base)*Math.max(0,Math.cos(base))
    const u = Math.sin(a), front = Math.cos(a)
    const drape = (.005*Math.cos(4*a+.27) + .004*Math.cos(7*a+8*(y-1.65)))*smooth(1.55,1.69,y)
    const brow = Math.max(0,front)**3
    const chin = (1-smooth(1.56,1.63,y))*(.046*(1-brow)-.013*brow)
    const h = .013*smooth(1.744,1.797,y)+1.641+(y-1.65)*1.17+chin + .019*brow*smooth(1.68,1.724,y)*(1-smooth(1.74,1.79,y))
    const cheeks = 1-.32*(1-smooth(1.55,1.66,y))*Math.max(0,front)**.5
    const nape = (1-smooth(1.53,1.69,y))*(1-Math.max(0,front))
    const eave = smooth(1.68,1.73,y)*(1-smooth(1.73,1.79,y))
    const underJaw = 1-smooth(1.56,1.651,y)
    const hoodFold = .010*Math.sin(3*a+1.9*(y-1.61))*smooth(1.52,1.586,y)*(1-smooth(1.75,1.80,y))
    const p = new Vector3(1.21*(rx+drape+.01*nape+hoodFold)*u*cheeks-.011*smooth(1.73,1.80,y),
      h+.006*u*eave-.036*u*u*Math.max(0,front)*eave-.049*nape,
      z0!+1.12*rz*front - .047*underJaw*brow + (row === upper ? .003*brow : 0)
        -.017*smooth(1.73,1.80,y)+hoodFold*u*u)
    // The two panels meet slightly off centre. The upper corner falls over
    // that seam; the pleat below gets wider and shallower towards the nape.
    const rear = Math.max(0,-front)
    const corner = Math.max(0,-Math.cos(a-.17))**9 * smooth(1.689,1.770,y)*(1-smooth(1.774,1.795,y))
    const line = Math.PI+.16 + (1.76-y)*3.7
    const distance = a-line
    const cloth = smooth(1.55,1.605,y)*(1-smooth(1.752,1.793,y))*rear
    const tuck = cloth*(.010*Math.exp(-((distance/.27)**2))-.007*Math.exp(-(((distance-.34)/.26)**2)))
    p.x += tuck*u - .008*corner
    p.z += tuck*front - .060*corner
    p.y -= .037*corner
    return pattern.point(p,chestWeights(y,p.x),'outer',.36+.19*smooth(1.56,1.78,h)-.10*u+3*tuck)
  }))
  pattern.join(collar,rows[0])
  for (let r = 0; r < rows.length-1; r++) for (let i = 0; i < sectors; i++) {
    const j = i > sectors/2 ? i-sectors : i
    if (r >= lower && r < upper && j >= -radius && j < radius) continue
    const k = wrap(i+1)
    pattern.quad(rows[r][i],rows[r][k],rows[r+1][k],rows[r+1][i])
  }
  pattern.cap(rows.at(-1)!,pattern.point(new Vector3(-.011,1.822,-.105),[['Head',1]],'outer',.56))
  const opening = cutout(rows,lower,upper,-radius,radius)
  // Cut the face back underneath the overhanging brow and sculpt the quiet
  // central ridge into the cavity itself. All recess rings share the hood skin.
  let previous = opening
  for (const [scale, setback, ridge, finish] of [
    [.978,.003,.001,'binding'], [.945,.009,.002,'outer'], [.86,.049,.008,'shadow'],
    [.59,.055,.016,'shadow'], [.27,.058,.024,'shadow'],
  ] as const) {
    const rim = opening.map(id => {
      const p = pattern.points[id], x = p.x*scale
      const center = 1-Math.min(1,Math.abs(x)/.095)
      const depth = finish === 'shadow' ? .055+(p.z-.113)*scale*.66+ridge*center
        +.021*smooth(1.68,1.74,p.y)*scale : p.z-setback
      return pattern.point(new Vector3(x,1.65+(p.y-1.65)*scale,depth),
        [['Head',1]],finish, finish==='binding' ? .16 : .23+.28*center)
    })
    pattern.join(previous,rim)
    previous = rim
  }
  pattern.cap(previous,pattern.point(new Vector3(0,1.650,.079),[['Head',1]],'shadow',.4))
}

type Section = readonly [along: number, width: number, depth: number]
// Each armhole continues into a loose sleeve, turned cuff, slim bracer
// and a continuous gripping palm. A gathered knee gives the hakama volume
// before the shin narrows into the boot.
const armSections: readonly Section[] = [
  [.025,.074,.078], [.15,.077,.078], [.36,.070,.070], [.62,.060,.060],
  [.84,.054,.054], [1,.051,.052], [1.15,.056,.056], [1.29,.054,.051],
  [1.325,.050,.050], [1.35,.045,.045], [1.51,.043,.044], [1.76,.036,.039],
  [1.92,.030,.033], [1.97,.031,.033], [2.02,.037,.039], [2.065,.035,.039],
  [2.105,.027,.030], [2.124,.015,.018],
]
const legSections: readonly Section[] = [
  [.27,.086,.111], [.43,.095,.117], [.60,.107,.120], [.77,.108,.116],
  [.89,.103,.104], [1.00,.098,.099], [1.09,.093,.094], [1.16,.078,.082],
  [1.19,.063,.065], [1.24,.064,.064], [1.28,.060,.061], [1.35,.062,.065],
  [1.39,.062,.065], [1.405,.058,.062], [1.52,.055,.060], [1.535,.052,.055],
  [1.66,.051,.054], [1.675,.046,.050], [1.80,.045,.049], [1.815,.042,.046], [1.98,.043,.049],
  [2.035,.046,.069], [2.105,.049,.113], [2.15,.050,.126], [2.16,.051,.127], [2.18,.049,.123],
]
function limb(pattern: Pattern,bones: Record<string,Bone>,root: Ring,side: 'R'|'L',leg: boolean) {
  const sign = side === 'L' ? 1 : -1
  const [upper,middle,end] = (leg ? ['Thigh','Shin','Foot'] : ['Arm','Fore','Hand']).map(name => bones[name+side])
  const lengthA = middle.position.length(), lengthB = end.position.length()
  let previous = root, last = new Vector3()
  // Project the real cut edge into the first cross-section. The resulting
  // meridians run from armpit to cuff or from crotch to ankle without twisting.
  const angles = root.map(id => {
    const p = pattern.points[id]
    return leg ? Math.atan2((p.x-sign*.105)/.10,p.z/.115)
      : Math.atan2(sign*(p.y-1.349)/.066,p.z/.076)
  })
  for (const [u,rx,rz] of leg ? legSections : armSections) {
    const along = u <= 1 ? lengthA*u : lengthA+lengthB*(u-1)
    const t = smooth(.83,1.17,u), s = smooth(1.82,2.045,u)
    const w: Weights = u < 1.5 ? between(upper.name,middle.name,t) : between(middle.name,end.name,s)
    const shoulderTurn = leg ? 0 : -sign*.43*(1-smooth(.02,.38,u))
    const crownDrop = leg ? 0 : .025*(1-smooth(.02,.34,u))
    const center = new Vector3(leg ? 0 : sign*.016*(1-smooth(.02,.27,u)), -along-crownDrop,
      leg ? .070*smooth(1.97,2.14,u) : -.005)
    last = center.clone().applyMatrix4(upper.matrixWorld)
    const ring = Array.from({length:root.length},(_,i) => {
      const a = angles[i], sin = Math.sin(a), cos = Math.cos(a)
      const sa = Math.sign(sin)*Math.abs(sin)**.85, ca = Math.sign(cos)*Math.abs(cos)**.84
      const fullness = leg ? 1-smooth(1.09,1.22,u) : 1-smooth(1.26,1.35,u)
      const fold = fullness*(leg ? .008*Math.cos(5*a+sign*.3+u*.5) + .004*Math.cos(3*a-u)
        : .004*Math.cos(4*a+u*2))
      const width = (rx+fold)*sa
      const skirt = leg ? .015*Math.cos(3*a+sign*.5)*smooth(.75,1.12,u)*(1-smooth(1.18,1.25,u)) : 0
      const thumbWeb = Math.max(0,-sign*sa)*Math.max(0,ca+.25)
      const thumb = leg ? 0 : .019*thumbWeb*smooth(1.92,2.01,u)*(1-smooth(2.04,2.105,u))
      // Four folded fingers form one knuckle shelf wrapping back under the
      // local Z-axis of the grip; the thumb crosses on the opposite face.
      const curl = leg ? 0 : .016*smooth(2.02,2.105,u)
      const knuckle = leg ? 0 : .007*Math.max(0,sa*sign)*smooth(1.96,2.025,u)*(1-smooth(2.04,2.10,u))
      const toe = leg ? smooth(2,2.13,u) : 0
      // The greave winds once around the shin across four raised turns. The
      // opposite handed bias mirrors naturally on the other leg.
      const wrap = leg ? .013*Math.sin(a+sign*u*7)*smooth(1.26,1.39,u)*(1-smooth(1.8,1.98,u)) : 0
      const p = new Vector3(center.x + width*Math.cos(shoulderTurn)-sign*(thumb+curl)+sign*knuckle,
        center.y + width*Math.sin(shoulderTurn) + skirt + wrap + .26*thumb,
        center.z + (rz+fold)*ca + toe*.008*Math.cos(2*a))
      p.applyMatrix4(upper.matrixWorld)
      const finish: Finish = leg ? (u >= 1.19 ? 'leather' : 'trousers') : (u >= 1.35 ? 'leather' : 'outer')
      let skin = !leg && u < .83 ? shoulderWeights(p.y,p.x) : w
      if (!leg && u < .83) {
        const upperOnly = smooth(.12,.59,u)
        skin[0][1] *= 1-upperOnly
        skin[1][1] *= 1-upperOnly
        skin[2][1] = 1-skin[0][1]-skin[1][1]
      }
      if (leg && u < 1.51) {
        const knee = smooth(.76,1.24,(along-skirt)/lengthA)
        skin = hipWeights(p.x,p.y,side)
        for (const joint of skin) joint[1] *= 1-knee
        skin.push([middle.name,knee])
      }
      const bootShade = leg && u > 2.15 ? -.28 : leg && u >= 1.39 && u <= 1.815
        ? .10*Math.cos((u-1.39)*44) : 0
      return pattern.point(p,skin,finish,.44+.17*ca-.09*sa + toe*.05+bootShade,leg ? 0 : 1)
    })
    pattern.join(previous,ring)
    previous = ring
  }
  pattern.cap(previous,pattern.point(last,[[end.name,1]], 'leather',.32,leg ? 0 : 1))
}
function tailor(bones: Record<string,Bone>, order: Bone[]) {
  const pattern = new Pattern(order)
  const torsoRows = torso(pattern)
  const yoke = torsoRows.at(-1)!
  const mantle = shoulderCape(pattern,yoke)
  const scarf = neckWrap(pattern,mantle.neck)
  hood(pattern,scarf.neck)
  const hip = torsoRows[0], backColumn = sectors/2
  const frontColumn = 0
  const front = hip[frontColumn], back = hip[backColumn]
  const gusset = [front]
  for (let i = 1; i < 10; i++) {
    const t = i/10, z = pattern.points[front].z*(1-t)+pattern.points[back].z*t
    const p = new Vector3(pattern.points[front].x*(1-t),.768-.028*Math.sin(t*Math.PI),z)
    gusset.push(pattern.point(p,hipWeights(p.x,p.y),'trousers',.29))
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
  return pattern.geometry(yoke,mantle.hem,scarf.tailSeam)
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
