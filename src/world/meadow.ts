import * as T from 'three'
import { clamp, rng } from '../core/config'
import { daylight } from '../render/daylight'
import { meadowWind } from './clouds'
import { surface, surfaceMaps } from './materials'
import { height, track, type GroundContact } from './terrain'

type P = [number, number, number]
type UV = [number, number]
export type FloraSource = { position: P; petal: boolean }
type Instance = { x: number; z: number; size: number; width: number; color: T.Color }
type Plot = { bounds: T.Box3; start: number; end: number }
type FoliageBatch = {
  kind: number
  limit: number
  inner: number
  matrix: Float32Array
  pigment: Float32Array
  plots: Plot[]
}
const plotWidth = 18

class FoliageGeometry {
  private positions: number[] = []
  private colors: number[] = []
  private bends: number[] = []
  private uvs: number[] = []

  triangle(positions: [P, P, P], uv: [UV, UV, UV], bend: [number, number, number], color: T.Color) {
    for (let i = 0; i < 3; i++) {
      const rootShade = 0.43 + 0.57 * Math.sqrt(bend[i])
      this.positions.push(...positions[i])
      this.uvs.push(...uv[i])
      this.bends.push(bend[i])
      this.colors.push(color.r * rootShade, color.g * rootShade, color.b * rootShade)
    }
  }

  blade(base: P, angle: number, length: number, width: number, arc: number, segments: number, color: T.Color) {
    const dx = Math.cos(angle), dz = Math.sin(angle)
    const section = (t: number, side: number): P => {
      const w = width * (1 - t) ** 0.76 * side
      const reach = arc * t * t
      return [base[0] + dx * reach - dz * w, base[1] + length * (t - t ** 3 * 0.085), base[2] + dz * reach + dx * w]
    }
    for (let j = 0; j < segments; j++) {
      const a = j / segments, b = (j + 1) / segments
      const x = section(a, -1), y = section(a, 1), z = section(b, -1), w = section(b, 1)
      const tipA = Math.min(1, a + base[1]), tipB = Math.min(1, b + base[1])
      this.triangle([x, y, z], [[0, a], [1, a], [0, b]], [tipA, tipA, tipB], color)
      if (j < segments - 1) this.triangle([z, y, w], [[0, b], [1, a], [1, b]], [tipB, tipA, tipB], color)
    }
  }

  finish() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uvs, 2))
    g.setAttribute('bend', new T.Float32BufferAttribute(this.bends, 1))
    g.computeVertexNormals()
    const normals = g.attributes.normal, n = new T.Vector3()
    for (let i = 0; i < normals.count; i++) {
      n.fromBufferAttribute(normals, i)
      if (n.y < 0) n.negate()
      n.y += 0.45
      n.normalize()
      normals.setXYZ(i, n.x, n.y, n.z)
    }
    return g
  }
}

function tuft(tier: 'near' | 'middle' | 'plume') {
  const brush = new FoliageGeometry()
  const random = rng(tier === 'near' ? 2501 : tier === 'middle' ? 5507 : 7477)
  const ivory = new T.Color('#fff9e6')
  const straw = new T.Color('#ede5d0')
  const count = tier === 'plume' ? 2 : 3
  for (let i = 0; i < count; i++) {
    const angle = i * 2.39996 + random() * 0.8
    const root: P = [Math.cos(angle) * random() * 0.27, 0, Math.sin(angle) * random() * 0.25]
    brush.blade(root, angle, .46 + random()*.51,
      (tier==='middle' ? .055 : .042) + random()*.042,
      .12 + random()*.35, tier==='near' ? 2 : 1, ivory)
  }
  if (tier === 'plume') {
    const x = -.18, z = .10, h = .91
    brush.blade([x,0,z], 0, h, 0.02, 0.14, 1, straw)
    for (let k = 0; k < 3; k++) {
      const y = h * 0.74 + k * 0.055
      const b: P = [x + 0.14 + k * 0.018, y, z]
      const w = 0.12 * (1 - k * 0.14)
      brush.triangle([b, [b[0] - w * 0.5, y + 0.107, z - w * 0.58], [b[0] + w, y + 0.14, z + w * 0.43]], [[.5,0], [0,.8], [1,1]], [.89,1,1], ivory)
      brush.triangle([b, [b[0] + w * 0.94, y + 0.13, z - w * 0.43], [b[0] - w * 0.3, y + 0.1, z + w * 0.61]], [[.5,0], [0,.8], [1,1]], [.89,1,1], straw)
    }
  }
  return brush.finish()
}

function blooms() {
  const brush = new FoliageGeometry()
  const stem = new T.Color('#759268')
  const x = -.18, z = 0, h = .72
  const petals = new T.Color('#f4e5bf')
  brush.blade([x,0,z], .15, h, .022, .12, 2, stem)
  const at: P = [x + .12, h * .94, z + .017]
  for (let i = 0; i < 5; i++) {
    const a = i * 1.256637, dx = Math.cos(a) * .14, dz = Math.sin(a) * .14
    const left: P = [at[0] + dx * .64 - dz * .64, at[1] + .027, at[2] + dz * .64 + dx * .64]
    const right: P = [at[0] + dx * .64 + dz * .64, at[1] + .03, at[2] + dz * .64 - dx * .64]
    const top: P = [at[0] + dx, at[1] + .054, at[2] + dz]
    const weight = h * .93
    brush.triangle([left,top,right], [[.07,.62],[.5,.98],[.93,.62]], [weight,weight,weight], petals)
  }
  return brush.finish()
}

function noise(x: number, z: number) {
  const ix = Math.floor(x), iz = Math.floor(z)
  const hash = (a: number, b: number) => {
    const f = Math.sin(a * 162.3 + b * 79.1) * 15843.11
    return f - Math.floor(f)
  }
  let u = x - ix, v = z - iz
  u *= u * (3 - 2*u)
  v *= v * (3 - 2*v)
  return T.MathUtils.lerp(T.MathUtils.lerp(hash(ix,iz), hash(ix+1,iz), u),
    T.MathUtils.lerp(hash(ix,iz+1), hash(ix+1,iz+1), u), v)
}

const shapeSettings = [
  { gap:.84, fade:new T.Vector4(15,25,0,0), flex:.74, geometry:()=>tuft('near') },
  { gap:1.29, fade:new T.Vector4(45,65,14,23), flex:1.1, geometry:()=>tuft('middle') },
  { gap:2.42, fade:new T.Vector4(31,58,0,0), flex:1.42, geometry:()=>tuft('plume') },
  { gap:1.31, fade:new T.Vector4(23,42,0,0), flex:.82, geometry:blooms },
]

function packShapes() {
  const shapes=shapeSettings.map(kind=>kind.geometry())
  const vertices=Math.max(...shapes.map(shape=>shape.attributes.position.count))
  const data=new Float32Array(vertices*4*4*shapes.length)
  shapes.forEach((shape,row)=>{
    const {position,normal,color,uv,bend}=shape.attributes
    for(let i=0;i<vertices;i++) {
      const n=i<position.count?i:0
      const offset=(row*vertices+i)*16
      data.set([position.getX(n),position.getY(n),position.getZ(n),bend.getX(n),
        normal.getX(n),normal.getY(n),normal.getZ(n),0,
        color.getX(n),color.getY(n),color.getZ(n),1,
        uv.getX(n),uv.getY(n),0,0],offset)
    }
    shape.dispose()
  })
  const texture=new T.DataTexture(data,vertices*4,shapes.length,T.RGBAFormat,T.FloatType)
  texture.needsUpdate=true
  const mesh=new T.BufferGeometry()
  mesh.setAttribute('position',new T.BufferAttribute(new Float32Array(vertices*3),3))
  mesh.setAttribute('normal',new T.BufferAttribute(new Float32Array(vertices*3),3))
  mesh.setAttribute('color',new T.BufferAttribute(new Float32Array(vertices*3).fill(1),3))
  mesh.setAttribute('uv',new T.BufferAttribute(new Float32Array(vertices*2),2))
  return { geometry:mesh, texture }
}

export class Meadow {
  readonly sources: FloraSource[] = []
  private readonly time = { value: 0 }
  private readonly player = { value: new T.Vector3() }
  private readonly speed = { value: 0 }
  private readonly windStep = { value: 0 }
  private readonly stepAxis = { value: new T.Vector2(0, -1) }
  private readonly batches: FoliageBatch[] = []
  private readonly lastEye = new T.Vector3(Infinity, Infinity, Infinity)
  private readonly heading = new T.Vector3()
  private readonly lastHeading = new T.Vector3()
  private readonly frustum = new T.Frustum()
  private readonly plantBounds = new T.Sphere(new T.Vector3(), 3.15)
  private readonly projection = new T.Matrix4()
  private readonly mesh: T.InstancedMesh
  private readonly kinds: T.InstancedBufferAttribute

  constructor(scene: T.Scene, contacts: readonly GroundContact[]) {
    const random = rng(61209)
    const dark = new T.Color('#678256'), gold = new T.Color('#b8a665'), reed = new T.Color('#cdb27a')
    const flowers=[new T.Color('#ce553e'),new T.Color('#f1dfa0'),new T.Color('#fff5e5')]
    const pose = new T.Object3D()
    let capacity=0
    for (const [tier, style] of shapeSettings.entries()) {
      const tiles = new Map<string, Instance[]>()
      for (let gz = -86; gz < 86; gz += style.gap)
        for (let gx = -86; gx < 86; gx += style.gap) {
          const x = gx + (random() - 0.5) * style.gap, z = gz + (random() - 0.5) * style.gap
          const road = track(x,z)
          const patch = noise(x*.093,z*.093) * .73 + noise(x*.28-8,z*.28+11) * .27
          const band = noise(x*.14+9,z*.11+29)
          const verge = clamp((road + (band-.5)*1.2 - 1.1) / 1.85,0,1)
          const threshold = [.65+.32*patch,.66+.31*patch,Math.max(0,band-.46)*.69,
            Math.max(0,.43-Math.abs(band-.53)*1.24)*.44][tier]
          if (random() > threshold * verge) continue
          if (tier > 0 && contacts.some(c => (c.x-x)**2+(c.z-z)**2 < (c.radius*.49)**2)) continue
          const warmth = clamp((patch-.27)*1.25+Math.max(0,height(x,z)-2)*.047,0,1)
          const color = tier === 3 ? flowers[Math.floor(random()*flowers.length)] :
            dark.clone().lerp(tier===2 ? reed : gold,warmth)
          const size = ([.48,.57,1.19,.56][tier]+random()*[.46,.58,.6,.35][tier])*(.46+.54*verge)
          const width = .64 + random()*.65
          const cell = Math.floor((x+90)/plotWidth)+','+Math.floor((z+90)/plotWidth)
          let plants=tiles.get(cell)
          if(!plants){plants=[];tiles.set(cell,plants)}
          plants.push({x,z,size,width,color})
          if(tier>1&&random()<.15)
            this.sources.push({position:[x,height(x,z)+size*.83,z],petal:tier===3})
        }
      const count=[...tiles.values()].reduce((sum,plants)=>sum+plants.length,0)
      const matrix=new Float32Array(count*16), pigment=new Float32Array(count*3), plots:Plot[]=[]
      let end=0
      for(const plants of tiles.values()) {
        const start=end, bounds=new T.Box3()
        for(const {x,z,size,width,color} of plants) {
          pose.position.set(x,height(x,z)-.021,z)
          bounds.expandByPoint(pose.position)
          pose.rotation.y=(x*2.399+z*1.69)%(Math.PI*2)
          pose.scale.set(width,size,width)
          pose.updateMatrix()
          matrix.set(pose.matrix.elements,end*16)
          color.toArray(pigment,end*3)
          end++
        }
        plots.push({bounds:bounds.expandByScalar(4),start,end})
      }
      capacity+=count
      this.batches.push({kind:tier, limit:style.fade.y+3, inner:Math.max(0,style.fade.z-3),matrix,pigment,plots})
    }
    const {geometry,texture}=packShapes()
    this.kinds=new T.InstancedBufferAttribute(new Float32Array(capacity),1).setUsage(T.DynamicDrawUsage)
    geometry.setAttribute('meadowKind',this.kinds)
    this.mesh=new T.InstancedMesh(geometry,this.material(texture),capacity)
    this.mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(capacity*3),3).setUsage(T.DynamicDrawUsage)
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.mesh.count=0
    this.mesh.name='MeadowFoliage'
    this.mesh.frustumCulled=false
    this.mesh.receiveShadow=true
    scene.add(this.mesh)
  }

  private material(shapes:T.DataTexture) {
    const material=surface('blade',.98)
    material.normalScale.set(.34,.34)
    const petal=surfaceMaps('petal')
    material.onBeforeCompile=shader=>{
      shader.uniforms.meadowShapes={value:shapes}
      shader.uniforms.windTime=this.time
      shader.uniforms.windAxis={value:meadowWind}
      shader.uniforms.traveler=this.player
      shader.uniforms.runSpeed=this.speed
      shader.uniforms.windStep=this.windStep
      shader.uniforms.stepAxis=this.stepAxis
      shader.uniforms.grassFade={value:shapeSettings.map(style=>style.fade)}
      shader.uniforms.grassFlex={value:shapeSettings.map(style=>style.flex)}
      shader.uniforms.petalPigment={value:petal.map}
      shader.vertexShader=`
        attribute float meadowKind;
        uniform sampler2D meadowShapes;
        uniform float windTime,runSpeed,windStep;
        uniform vec3 traveler;
        uniform vec2 windAxis,stepAxis;
        uniform vec4 grassFade[4];
        uniform float grassFlex[4];
        varying float petalLayer;
        vec4 plantSlot(int offset){return texelFetch(meadowShapes,ivec2(gl_VertexID*4+offset,int(meadowKind)),0);}
      `+shader.vertexShader
        .replace('#include <uv_vertex>',`#include <uv_vertex>
          vec2 plantUv=plantSlot(3).xy;
          vMapUv=plantUv;
          vNormalMapUv=plantUv;
          vRoughnessMapUv=plantUv;
          vAoMapUv=plantUv;
          petalLayer=meadowKind;`)
        .replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb*=plantSlot(2).rgb;')
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal=plantSlot(1).xyz;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec4 rest=plantSlot(0);
          transformed=rest.xyz;
          float bend=rest.w;
          int kind=int(meadowKind);
          vec4 fade=grassFade[kind];
          vec3 anchor=(modelMatrix*instanceMatrix[3]).xyz;
          vec2 across=vec2(-windAxis.y,windAxis.x);
          float wave=dot(anchor.xz,windAxis)*.168-windTime*1.07;
          float weave=sin(dot(anchor.xz,across)*.094);
          float crest=pow(.5+.5*cos(wave+.83*weave),2.65);
          float flex=bend*bend*grassFlex[kind];
          vec2 stepAway=anchor.xz-traveler.xz;
          float stepPush=1.-smoothstep(.16,1.22+1.9*windStep,length(stepAway));
          vec2 stepSide=vec2(-stepAxis.y,stepAxis.x);
          vec2 breeze=windAxis*(.075+.70*crest+.13*sin(wave*2.17+weave*.7))
            +normalize(stepAway+vec2(.001))*stepPush*(.12+.017*runSpeed)
            +stepSide*sign(dot(stepAway,stepSide))*stepPush*windStep*.49;
          transformed.xz+=flex*vec2(dot(breeze,normalize(instanceMatrix[0].xz)),dot(breeze,normalize(instanceMatrix[2].xz)));
          transformed.y-=flex*(.24*crest+stepPush*.08);
          float viewRange=distance(cameraPosition,anchor);
          float scale=1.-smoothstep(fade.x,fade.y,viewRange);
          if(fade.w>0.)scale*=smoothstep(fade.z,fade.w,viewRange);
          scale*=1.-smoothstep(75.,86.,length(anchor.xz));
          transformed.xz*=scale*(.65+.35*scale);
          transformed.y*=scale;`)
      shader.fragmentShader='uniform sampler2D petalPigment; varying float petalLayer;\n'+
        shader.fragmentShader.replace('#include <map_fragment>',`
          diffuseColor.rgb*=petalLayer>2.5 ? texture2D(petalPigment,vMapUv).rgb : texture2D(map,vMapUv).rgb;
        `)
    }
    daylight(material,'grass')
    return material
  }

  update(time:number,player:T.Vector3,speed:number,camera:T.Camera,windStep:boolean) {
    const dt=clamp(time-this.time.value,0,.1)
    this.windStep.value+=(Number(windStep)-this.windStep.value)*(1-Math.exp(-(windStep?27:7)*dt))
    this.time.value=time
    if (windStep) {
      const dx = player.x - this.player.value.x, dz = player.z - this.player.value.z
      if (dx * dx + dz * dz > 0.000004) this.stepAxis.value.set(dx, dz).normalize()
    }
    this.player.value.copy(player)
    this.speed.value=speed
    const eye=camera.position
    camera.getWorldDirection(this.heading)
    if(eye.distanceToSquared(this.lastEye)<1.44&&this.heading.dot(this.lastHeading)>.997)return
    this.lastEye.copy(eye)
    this.lastHeading.copy(this.heading)
    camera.updateMatrixWorld()
    this.frustum.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    const mesh=this.mesh
    const matrices=mesh.instanceMatrix.array as Float32Array, colors=mesh.instanceColor!.array as Float32Array
    const plant=this.plantBounds
    let count=0
    for(const {kind,limit,inner,matrix,pigment,plots} of this.batches) {
      for(const {bounds,start,end} of plots) {
        if(bounds.distanceToPoint(eye)>limit||!this.frustum.intersectsBox(bounds))continue
        for(let i=start;i<end;i++) {
          const source=i*16
          plant.center.fromArray(matrix,source+12)
          const d=plant.center.distanceToSquared(eye)
          if(d>=limit*limit||d<inner*inner||!this.frustum.intersectsSphere(plant))continue
          const dest=count*16, color=i*3, tint=count*3
          for(let k=0;k<16;k++)matrices[dest+k]=matrix[source+k]
          for(let k=0;k<3;k++)colors[tint+k]=pigment[color+k]
          this.kinds.setX(count,kind)
          count++
        }
      }
    }
    mesh.count=count
    mesh.visible=count>0
    for(const attribute of [mesh.instanceMatrix,mesh.instanceColor!,this.kinds]) {
      attribute.clearUpdateRanges()
      if(count>0) {
        attribute.addUpdateRange(0,count*attribute.itemSize)
        attribute.needsUpdate=true
      }
    }
  }
}
