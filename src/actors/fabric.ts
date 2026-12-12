import {
  Bone, Box3, BufferGeometry, Float32BufferAttribute, Matrix4, Object3D, Quaternion,
  Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3,
} from 'three'
import { clamp } from '../core/config'
import { meadowWind } from '../world/clouds'
import { draperyColors, travelerCape, travelerScarf } from './traveler-material'
import {
  bodySupports, clearSheath, outwardClearance, includeVertex, poseBounds, sheathSupports, skinFrames, transformBox, type Section,
} from './cape-clearance'

const step = 1 / 120
const capeStops = [0,.078,.19,.33,.49,.66,.83,1]
const scarfStops = [0,.07,.15,.25,.37,.51,.67,.83,1]
const rearward = new Vector3(0,0,-1)
const rowsPerBone = 2
const fans = ['LeftFront','LeftBack','CenterBack','RightBack','RightFront'] as const
export const travelerPanels = { cape:[16,16], mantle:[48,10], scarf:[6,17] } as const
type Nodes = Record<string,Object3D>
type Pattern = {
  mesh: SkinnedMesh; bones: Bone[]; roots: Bone[]; rest: Vector3[]; vertices: number[][]
  sections: Section[]; stations: number[]; fanCount: number; firstFreeVertex: number
}
const drapery = new WeakMap<SkinnedMesh,Pattern>()
function ease(a:number,b:number,x:number) {
  const t = clamp((x-a)/(b-a),0,1)
  return t*t*(3-2*t)
}

// Sew to the actual turned hem of the shoulder cape. The first row reuses the
// garment's inverse bind matrices and weights, including its clavicle and arm.
export function buildDrapery(parent: Object3D, scarf: boolean) {
  let root = parent
  while (root.parent) root = root.parent
  root.updateMatrixWorld(true)
  const body = root.getObjectByName('TravelerBody') as SkinnedMesh
  const hem = body.geometry.userData.capeHem as number[]
  const knot = body.geometry.userData.scarfSeam as number[]
  const stations = scarf ? scarfStops : capeStops
  const [cols,rows] = scarf ? travelerPanels.scarf : travelerPanels.cape
  const fanCount = scarf ? 1 : fans.length, count = stations.length, width = cols+1
  const inverse = parent.matrixWorld.clone().invert().multiply(body.matrixWorld)
  const bindEdge: Vector3[] = [], posedEdge: Vector3[] = [], sourceIDs: number[] = []
  const position = body.geometry.attributes.position
  for (let j=0;j<=cols;j++) {
    if (scarf) {
      const along=j*(knot.length-1)/cols, edge=Math.min(knot.length-2,Math.floor(along))
      const p = new Vector3().fromBufferAttribute(position,knot[edge])
        .lerp(new Vector3().fromBufferAttribute(position,knot[edge+1]),along-edge).applyMatrix4(inverse)
      bindEdge.push(p); posedEdge.push(p)
    } else {
      // Right arm opening to left arm opening, via centre back. Each seam vertex
      // corresponds to an actual shared point of the shoulder cape.
      const id = hem[24+cols/2-j]
      sourceIDs.push(id)
      bindEdge.push(new Vector3().fromBufferAttribute(position,id).applyMatrix4(inverse))
      posedEdge.push(body.getVertexPosition(id,new Vector3()).applyMatrix4(inverse))
    }
  }
  const bones: Bone[] = [], roots: Bone[] = [], rest: Vector3[] = []
  function cut(column:number,t:number) {
    const u = 2*column/cols-1, pin = posedEdge[column]
    if (scarf) {
      const twist = .19 + .56*Math.sin(4.4*t)*t
      const halfWidth = (.040+.012*Math.sin(t*Math.PI))*(1-.24*t**4)
      const roll = ease(0,.18,t)
      const center = -.039-.105*t*t+.073*Math.sin(t*Math.PI*1.23)
      return new Vector3(pin.x*(1-roll) + roll*(center+u*halfWidth*Math.cos(twist)),
        pin.y-.869*t+.029*u*t**4, pin.z-.033-.149*(1-Math.exp(-6*t))+.036*u*Math.sin(twist)*roll)
    }
    // Single-panel Blender pattern in chest space. The opening on the hip
    // side sweeps back above the scabbard and widens again towards the hem.
    const flare = ease(0,.38,t)
    const opening = 1.35 - .50*ease(.15,1,u)*Math.sin(Math.PI*t)**2
    const theta = u*opening
    const fold = .016*Math.sin(3*theta-.35+.55*t)*t**.8
    const width = (.366+.048*t*t+fold)*Math.sin(theta)
    const depth = .061-(.251+.018*Math.sin(Math.PI*t)+fold)*Math.cos(theta)-.062*u*u
    const hem = .029*Math.abs(u)**1.7+.017*Math.sin(Math.PI*u)
    const shoulder = pin.y-.046
    return new Vector3(pin.x+(width-pin.x)*flare,
      shoulder+(-.991-shoulder)*t+hem*t*t,pin.z-.019+(depth-pin.z+.019)*flare)
  }
  for (let fan=0;fan<fanCount;fan++) {
    let previous = new Vector3()
    const col = scarf ? cols/2 : cols*fan/(fanCount-1)
    for (let i=0;i<count;i++) {
      const pivot = i ? cut(col,stations[i]) : posedEdge[col]
      const bone = new Bone()
      bone.name = (scarf ? 'Ribbon' : fans[fan])+'Rib'+i
      bone.position.copy(pivot).sub(previous)
      previous = pivot
      if (i) bones[bones.length-1].add(bone)
      else { parent.add(bone); roots.push(bone) }
      bones.push(bone); rest.push(bone.position.clone())
    }
  }
  const positions:number[] = [], indices:number[] = [], joints:number[] = [], weights:number[] = []
  const colors:number[] = [], uv:number[] = []
  const bindOffset = bones.length
  const firstFreeRow = scarf ? 1 : 2
  for (let row=0;row<=rows;row++) for (let col=0;col<=cols;col++) {
    const stitch = row < firstFreeRow, fraction = Math.max(0,row-firstFreeRow)/rowsPerBone
    const rib = Math.min(count-2,Math.floor(fraction)), f = fraction-rib
    const t = stations[rib]+(stations[rib+1]-stations[rib])*f
    const p = stitch ? bindEdge[col].clone() : cut(col,t)
    // A short, skinned return leads out of the shoulder binding before the
    // loose fabric turns down. It holds the whole seam when the sleeve lifts.
    if (!scarf && row === 1) {
      p.y -= .016
      p.z -= .010
    }
    const u = col/cols
    const v = scarf ? t : stitch ? .027*row : .055+.945*t
    positions.push(p.x,p.y,p.z); colors.push(...draperyColors(u*2-1,t,scarf)); uv.push(u,v)
    if (stitch && scarf) { joints.push(bindOffset,0,0,0); weights.push(1,0,0,0) }
    else if (stitch) for (let k=0;k<4;k++) {
      joints.push(bindOffset+body.geometry.attributes.skinIndex.getComponent(sourceIDs[col],k))
      weights.push(body.geometry.attributes.skinWeight.getComponent(sourceIDs[col],k))
    } else {
      const across = u*(fanCount-1)
      const fan = Math.floor(across), neighbour = Math.min(fanCount-1,fan+1)
      const mix = ease(0,1,across-fan)
      joints.push(fan*count+rib,fan*count+rib+1,neighbour*count+rib,neighbour*count+rib+1)
      weights.push((1-f)*(1-mix),f*(1-mix),(1-f)*mix,f*mix)
    }
    if (row<rows && col<cols) {
      const a=row*width+col,b=a+1,c=a+width
      indices.push(a,b,c,b,c+1,c)
    }
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position',new Float32BufferAttribute(positions,3))
  geo.setAttribute('color',new Float32BufferAttribute(colors,3))
  geo.setAttribute('uv',new Float32BufferAttribute(uv,2))
  geo.setAttribute('silk',new Float32BufferAttribute(new Float32Array(positions.length/3).fill(Number(scarf)),1))
  geo.setAttribute('skinIndex',new Uint16BufferAttribute(joints,4))
  geo.setAttribute('skinWeight',new Float32BufferAttribute(weights,4))
  geo.setIndex(indices); geo.computeVertexNormals()
  // The yoke turns under at the join. Its averaged edge normal points along
  // the lining. Give both sides the outward tangent of the hanging fabric.
  if (!scarf) {
    const normal = geo.attributes.normal, dye = body.geometry.attributes.color
    for (const [col,id] of sourceIDs.entries()) {
      body.geometry.attributes.normal.setXYZ(id,normal.getX(col),normal.getY(col),normal.getZ(col))
      geo.attributes.color.setXYZ(col,dye.getX(id),dye.getY(id),dye.getZ(id))
    }
  }
  const mesh = new SkinnedMesh(geo,scarf ? travelerScarf : travelerCape)
  mesh.name = scarf ? 'ScarfSilk' : 'CapeOuter'
  mesh.userData.gridWidth = width
  mesh.userData.sewnFaces = firstFreeRow*cols*2
  mesh.userData.bodySeam = scarf ? knot : sourceIDs
  mesh.frustumCulled=false
  mesh.castShadow=mesh.receiveShadow=true
  parent.add(mesh); parent.updateWorldMatrix(true,true)
  const skeleton = new Skeleton([...bones,...(scarf ? [parent as Bone] : body.skeleton.bones)])
  if (!scarf) body.skeleton.boneInverses.forEach((b,i)=>skeleton.boneInverses[bindOffset+i].copy(b))
  mesh.bind(skeleton,mesh.matrixWorld.clone())
  const local = skinFrames(mesh), sections:Section[] = []
  const bands = scarf ? [[0,3],[3,6]] : Array.from({length:cols},(_,col)=>[col,col+1])
  const lanes = bands.length
  const vertices:number[][]=[]
  for (let rib=0;rib<count-1;rib++) for (let lane=0;lane<lanes;lane++) {
    const section:Section = [], ids:number[]=[]
    for (let row=firstFreeRow+rib*rowsPerBone;row<=firstFreeRow+(rib+1)*rowsPerBone;row++)
      for (let col=bands[lane][0];col<=bands[lane][1];col++)
        { const id=row*width+col; includeVertex(mesh,section,id,local); ids.push(id) }
    vertices.push(ids); sections.push(section)
  }
  drapery.set(mesh,{mesh,bones,roots,rest,sections,stations,fanCount,vertices,firstFreeVertex:firstFreeRow*width})
  return mesh
}

class ClothChain {
  private readonly pitch: Float64Array
  private readonly bank: Float64Array
  private readonly pitchRate: Float64Array
  private readonly bankRate: Float64Array
  private readonly clearance: Float64Array
  private readonly lateral: Float64Array
  private readonly additional: Float64Array
  private readonly frames: Matrix4[]
  private readonly posed: Float64Array
  private readonly binds: Matrix4[]
  private readonly previous = new Quaternion()
  private readonly absolute = new Quaternion()
  private readonly inverse = new Matrix4()
  readonly boxes: Box3[]

  constructor(private readonly data: Pattern, private readonly silk:boolean) {
    const n=data.bones.length
    this.pitch=new Float64Array(n); this.pitchRate=new Float64Array(n)
    this.bank=new Float64Array(n); this.bankRate=new Float64Array(n)
    this.clearance=new Float64Array(n); this.lateral=new Float64Array(n); this.additional=new Float64Array(n)
    this.frames=data.bones.map(()=>new Matrix4())
    this.binds=skinFrames(data.mesh); this.posed=new Float64Array(data.mesh.geometry.attributes.position.count*3)
    this.boxes=data.sections.map(()=>new Box3())
    this.reset()
  }
  reset() {
    this.pitch.fill(0); this.bank.fill(0)
    this.bankRate.fill(0); this.pitchRate.fill(0); this.clearance.fill(0); this.lateral.fill(0)
  }
  advance(stream:number,wind:number,spin:number,time:number,legs:number[]) {
    const {stations,fanCount}=this.data, silk=this.silk
    for (let fan=0;fan<fanCount;fan++) {
      const side = silk ? 0 : fan*.5-1
      const front = Math.abs(side)**2
      const gait = silk ? 0 : Math.max(0,-legs[side>0 ? 0 : 1])*front
      for (let i=1;i<stations.length;i++) {
        const k=fan*stations.length+i,t=stations[i], exposure = Math.sin(Math.PI*.5*t)**.69
        const phase=time*(silk ? 3.2 : 1.82)-t*(silk ? 3.5 : 2.72)+side*.9
        const ripple=Math.sin(phase)
        const wake=.040+stream*(silk ? 1.14 : .99-.34*front)+wind*.035+ripple*(silk ? .056 : .018)
        const pitch=(wake - gait*.24 - front*.14*stream)*exposure
        const lateral=(spin*(silk ? .93 : .45+.18*side)+wind*(silk ? .20 : .075)+
          ripple*(silk ? .105 : .024)+side*(gait*.22+stream*.075))*exposure
        const stiffness=(silk ? 76 : 88)-(silk ? 51 : 48)*t
        const damping=(silk ? 1.31 : 1.51)*Math.sqrt(stiffness)
        this.pitchRate[k]+=((pitch-this.pitch[k])*stiffness-this.pitchRate[k]*damping+1.05*this.pitchRate[k-1])*step
        this.bankRate[k]+=((lateral-this.bank[k])*stiffness-this.bankRate[k]*damping+1.05*this.bankRate[k-1])*step
        this.pitch[k]=clamp(this.pitch[k]+step*this.pitchRate[k],-.04,1.43)
        this.bank[k]=clamp(this.bank[k]+step*this.bankRate[k],-.91,.91)
      }
    }
  }
  private sample(frame:Matrix4) {
    const {roots,bones,vertices,mesh}=this.data
    for (const root of roots) root.updateWorldMatrix(true,true)
    for (let k=0;k<bones.length;k++)
      this.frames[k].multiplyMatrices(frame,bones[k].matrixWorld).multiply(this.binds[k])
    // Skin only contact samples into private scratch space. No rendered vertex
    // or GPU vertex buffer is mutated. Bounds of the actual blended points
    // stay tight even where adjacent independent gores open like a fan.
    const {position,skinIndex,skinWeight}=mesh.geometry.attributes, p=this.posed
    for (let i=this.data.firstFreeVertex;i<position.count;i++) {
      const x=position.getX(i), y=position.getY(i), z=position.getZ(i)
      let px=0,py=0,pz=0
      for (let j=0;j<4;j++) {
        const w=skinWeight.getComponent(i,j)
        if (!w) continue
        const m=this.frames[skinIndex.getComponent(i,j)].elements
        px+=w*(m[0]*x+m[4]*y+m[8]*z+m[12])
        py+=w*(m[1]*x+m[5]*y+m[9]*z+m[13])
        pz+=w*(m[2]*x+m[6]*y+m[10]*z+m[14])
      }
      p[i*3]=px;p[i*3+1]=py;p[i*3+2]=pz
    }
    for (let s=0;s<vertices.length;s++) {
      const box=this.boxes[s].makeEmpty(), lo=box.min,hi=box.max
      for (const id of vertices[s]) {
        const x=p[id*3], y=p[id*3+1], z=p[id*3+2]
        lo.x=Math.min(lo.x,x); lo.y=Math.min(lo.y,y); lo.z=Math.min(lo.z,z)
        hi.x=Math.max(hi.x,x); hi.y=Math.max(hi.y,y); hi.z=Math.max(hi.z,z)
      }
    }
  }
  private pose(frame:Matrix4, side:number) {
    const {bones,stations,rest,fanCount}=this.data, count=stations.length
    for (let fan=0;fan<fanCount;fan++) {
      this.previous.identity()
      for (let i=0;i<count;i++) {
        const k=fan*count+i,bone=bones[k]
        bone.position.copy(rest[k])
        bone.rotation.set(this.pitch[k],this.bank[k]*.24,this.bank[k],'ZXY')
        this.absolute.copy(bone.quaternion)
        bone.quaternion.premultiply(this.previous.invert()); this.previous.copy(this.absolute)
        const delta=this.clearance[k]-(i ? this.clearance[k-1] : 0)
        const left=-side*(this.lateral[k]-(i ? this.lateral[k-1] : 0))
        if (delta || left) {
          this.inverse.multiplyMatrices(frame,bone.parent!.matrixWorld).invert()
          const m=this.inverse.elements
          bone.position.x+=left*m[0]-delta*m[8]
          bone.position.y+=left*m[1]-delta*m[9]
          bone.position.z+=left*m[2]-delta*m[10]
        }
        bone.updateWorldMatrix(false,false)
      }
    }
    this.sample(frame)
  }
  present(frame:Matrix4,body:Box3[],sheath:Box3[],side:number,mantle?:Box3[]) {
    const {sections}=this.data
    // Only angular velocities carry inertia. Accumulating contact offsets
    // would push a shoulder progressively through successive limb bounds.
    this.clearance.fill(0)
    this.lateral.fill(0)
    this.pose(frame,side)
    // Separate the sheath laterally before settling the full cloth toward
    // the back. This keeps the unbroken side gores aligned with the centre.
    this.separateSheath(frame,sheath,side)
    const pushes = this.additional
    for (let pass=0;pass<6;pass++) {
      pushes.fill(0)
      let largest=0
      for (let s=0;s<sections.length;s++) {
        const slab=this.boxes[s]
        let shift=outwardClearance(slab,rearward,body,pass>=3)
        if (mantle) shift=Math.max(shift,outwardClearance(slab,rearward,mantle,true))
        if (shift<.00005) continue
        largest=Math.max(largest,shift)
        for (const joint of sections[s]) pushes[joint.bone]=Math.max(pushes[joint.bone],shift)
      }
      if (largest===0) {
        if (pass<3) { pass=2; continue }
        return
      }
      for (let k=0;k<pushes.length;k++) this.clearance[k]+=pushes[k]
      this.pose(frame,side)
      // A diagonal back mount can enter a different depth band when the sleeve
      // pushes a gore rearward. The hip mount uses the same lateral plane at all depths.
      if (side<0) this.separateSheath(frame,sheath,side)
    }
  }
  private separateSheath(frame:Matrix4,sheath:Box3[],side:number) {
    if (!sheath.length) return
    const pushes=this.additional, sections=this.data.sections
    pushes.fill(0)
    let moved=false
    for (let s=0;s<sections.length;s++) {
      const shift=clearSheath(this.boxes[s],sheath,side)
      if (shift<.00001) continue
      for (const joint of sections[s]) pushes[joint.bone]=Math.max(pushes[joint.bone],shift)
      moved=true
    }
    if (!moved) return
    for (let k=0;k<pushes.length;k++) this.lateral[k]+=pushes[k]
    this.pose(frame,side)
  }
  dispose() {
    this.data.mesh.geometry.dispose(); this.data.mesh.skeleton.dispose()
  }
}
export class TravelerFabric {
  private readonly cape: ClothChain
  private readonly scarf: ClothChain
  private readonly body: SkinnedMesh
  private readonly sections: Section[]
  private readonly bodyBounds: Box3[]
  private readonly frames: Matrix4[]
  private readonly sheathBounds: Box3[]
  private readonly localSheath: Box3[]
  private readonly toCape = new Matrix4()
  private readonly side:number
  private readonly sheathFrame = new Matrix4()
  private accumulator = 0
  private time = 0
  private heading: number | undefined
  private lastSpeed = 0
  private readonly legs = [0,0]
  private lastX = 0
  private lastZ = 0
  private inertia = 0
  private airflow = 0

  constructor(private readonly nodes: Nodes, private readonly sheath = nodes.Sheath) {
    nodes.Root.updateWorldMatrix(true,true)
    sheath.updateWorldMatrix(true,true)
    this.side = nodes.Cape.worldToLocal(sheath.getWorldPosition(new Vector3())).x>=0 ? 1 : -1
    this.body = nodes.TravelerBody as SkinnedMesh
    this.cape = new ClothChain(drapery.get(nodes.CapeOuter as SkinnedMesh)!,false)
    this.scarf = new ClothChain(drapery.get(nodes.ScarfSilk as SkinnedMesh)!,true)
    this.sections = bodySupports(this.body)
    this.bodyBounds = this.sections.map(() => new Box3())
    this.frames = this.body.skeleton.bones.map(() => new Matrix4())
    this.localSheath = sheathSupports(sheath)
    this.sheathBounds = this.localSheath.map(() => new Box3())
  }

  update(dt: number, speed: number, turn: number, vertical: number, land: number,
    stroke: number, yaw: number, x: number, z: number, death = 0, stepGust = 0, wind?: number) {
    if (dt <= 0) return
    this.accumulator += Math.min(dt,.10)
    const delta = yaw - (this.heading ?? yaw)
    const rate = Math.atan2(Math.sin(delta),Math.cos(delta))/dt
    const sideSpeed = this.heading === undefined ? 0 :
      ((x-this.lastX)*Math.cos(yaw)-(z-this.lastZ)*Math.sin(yaw))/dt
    const acceleration = this.heading === undefined ? 0 : (speed-this.lastSpeed)/dt
    this.heading = yaw
    this.lastX = x
    this.lastZ = z
    this.lastSpeed = speed
    const spin = clamp(-rate*.115 - turn*.21 - sideSpeed*.038 + stroke*.45,-1.35,1.35)
    const wake = clamp(speed*.126 + stepGust*.36 + Math.max(0,-vertical)*.036 +
      land*.16 + clamp(acceleration*.004,-.24,.19),0,1.32)*(1-death)
    this.legs[0] = this.nodes.ThighL.rotation.x
    this.legs[1] = this.nodes.ThighR.rotation.x
    while (this.accumulator+1e-9 >= step) {
      this.accumulator -= step
      this.time += step
      this.inertia += (spin-this.inertia)*(1-Math.exp(-step*8.4))
      this.airflow += (wake-this.airflow)*(1-Math.exp(-step*(wake > this.airflow ? 12 : 5)))
      const breeze = wind ?? (.57+.32*Math.sin(x*.063+z*.083+this.time*.91))*
        (meadowWind.x*Math.cos(yaw)-meadowWind.y*Math.sin(yaw))
      this.cape.advance(this.airflow,breeze,this.inertia,this.time,this.legs)
      this.scarf.advance(this.airflow,breeze,this.inertia,this.time,this.legs)
    }
  }

  present() {
    this.nodes.Root.updateWorldMatrix(true,true)
    this.sheath.updateWorldMatrix(true,false)
    this.toCape.copy(this.nodes.Cape.matrixWorld).invert()
    for (let i = 0; i < this.frames.length; i++)
      this.frames[i].multiplyMatrices(this.toCape,this.body.skeleton.bones[i].matrixWorld)
    poseBounds(this.sections,this.frames,this.bodyBounds)
    this.sheathFrame.multiplyMatrices(this.toCape,this.sheath.matrixWorld)
    for (let i = 0; i < this.sheathBounds.length; i++)
      transformBox(this.localSheath[i],this.sheathFrame,this.sheathBounds[i])
    this.cape.present(this.toCape,this.bodyBounds,this.sheathBounds,this.side)
    this.scarf.present(this.toCape,this.bodyBounds,this.sheathBounds,this.side,this.cape.boxes)
  }

  reset() {
    this.accumulator = this.time = this.inertia = this.airflow = 0
    this.heading = undefined
    this.lastSpeed = this.lastX = this.lastZ = 0
    this.cape.reset()
    this.scarf.reset()
  }

  dispose() {
    this.cape.dispose()
    this.scarf.dispose()
  }
}
