import * as T from 'three'
import { TUNE, clamp, rng } from '../core/config'
import { daylight } from '../render/daylight'
import { meadowWind } from './clouds'
import { altarClearing, grassWaveShader, grassWindTime, meadowColors, meadowFinish, meadowWarmth, roadCoverage, roadHalfWidth, roadShoulder } from './materials'
import { groundSurface, roadCenter, type GroundContact } from './terrain'

type P = [number, number, number]
export type FloraSource = { position: P; petal: boolean }
// Tile data stays in world space. Only the visible plants are copied into the
// shared draw, so GPU instance capacity is bounded by the viewing radius.
type Plot = { bounds: T.Box3; plants: Float32Array; pigments: Uint8Array }
type FoliageBatch = {
  kind: number
  limit: number
  inner: number
  plots: (Plot | undefined)[]
}
const plotWidth = 18
const plantingExtent = TUNE.map.extent + plotWidth
const plotCount = Math.ceil(plantingExtent * 2 / plotWidth)
const shapeStride = 6

class FoliageGeometry {
  private positions: number[] = []
  private colors: number[] = []
  private bends: number[] = []

  triangle(positions: [P, P, P], bend: [number, number, number], color: T.Color) {
    for (let i = 0; i < 3; i++) {
      const rootShade = 0.62 + 0.38 * Math.sqrt(bend[i])
      this.positions.push(...positions[i])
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
      this.triangle([x, y, z], [tipA, tipA, tipB], color)
      if (j < segments - 1) this.triangle([z, y, w], [tipB, tipA, tipB], color)
    }
  }

  finish() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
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
      brush.triangle([b, [b[0] - w * 0.5, y + 0.107, z - w * 0.58], [b[0] + w, y + 0.14, z + w * 0.43]], [.89,1,1], ivory)
      brush.triangle([b, [b[0] + w * 0.94, y + 0.13, z - w * 0.43], [b[0] - w * 0.3, y + 0.1, z + w * 0.61]], [.89,1,1], straw)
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
    brush.triangle([left,top,right], [weight,weight,weight], petals)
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
  const data=new Float32Array(vertices*3*4*shapes.length)
  shapes.forEach((shape,row)=>{
    const {position,normal,color,bend}=shape.attributes
    for(let i=0;i<vertices;i++) {
      const n=i<position.count?i:0
      const offset=(row*vertices+i)*12
      data.set([position.getX(n),position.getY(n),position.getZ(n),bend.getX(n),
        normal.getX(n),normal.getY(n),normal.getZ(n),0,
        color.getX(n),color.getY(n),color.getZ(n),1],offset)
    }
    shape.dispose()
  })
  const texture=new T.DataTexture(data,vertices*3,shapes.length,T.RGBAFormat,T.FloatType)
  texture.needsUpdate=true
  const mesh=new T.BufferGeometry()
  mesh.setAttribute('position',new T.BufferAttribute(new Float32Array(vertices*3),3))
  mesh.setAttribute('normal',new T.BufferAttribute(new Float32Array(vertices*3),3))
  mesh.setAttribute('color',new T.BufferAttribute(new Float32Array(vertices*3).fill(1),3))
  return { geometry:mesh, texture }
}

export class Meadow {
  readonly sources: FloraSource[] = []
  private lastTime = 0
  private readonly player = { value: new T.Vector3() }
  private readonly speed = { value: 0 }
  private readonly windStep = { value: 0 }
  private readonly stepAxis = { value: new T.Vector2(0, -1) }
  private readonly batches: FoliageBatch[] = []
  private readonly lastEye = new T.Vector3(Infinity, Infinity, Infinity)
  private readonly heading = new T.Vector3()
  private readonly lastHeading = new T.Vector3()
  private readonly lastLens = new T.Vector2(NaN, NaN)
  private readonly frustum = new T.Frustum()
  private readonly plantBounds = new T.Sphere(new T.Vector3(), 3.15)
  private readonly projection = new T.Matrix4()
  private readonly mesh: T.InstancedMesh
  private readonly kinds: T.InstancedBufferAttribute

  constructor(scene: T.Scene, contacts: readonly GroundContact[]) {
    const random = rng(61209)
    const dark = new T.Color(meadowColors.grass), gold = new T.Color(meadowColors.dryGrass), reed = new T.Color(meadowColors.reed)
    const flowers=[new T.Color('#ce553e'),new T.Color('#f1dfa0'),new T.Color('#fff5e5')]
    const color = new T.Color()
    const extent = plantingExtent
    const sizeBase = [.48, .57, 1.19, .56], sizeRange = [.46, .58, .6, .35]
    let capacity = 0
    for (const [tier, style] of shapeSettings.entries()) {
      const plots: (Plot | undefined)[] = new Array(plotCount * plotCount)
      const limit = style.fade.y + 3
      const inner = Math.max(0, style.fade.z - 3)
      // One plant at most per jittered lattice square, even when looking straight down.
      capacity += (Math.ceil(2 * limit / style.gap) + 3) ** 2
      for (let row = 0; row < plotCount; row++) {
        for (let col = 0; col < plotCount; col++) {
          const left = col * plotWidth - extent, south = row * plotWidth - extent
          const right = Math.min(left + plotWidth, extent), north = Math.min(south + plotWidth, extent)
          const localContacts = contacts.filter(c => c.x + c.radius >= left && c.x - c.radius <= right &&
            c.z + c.radius >= south && c.z - c.radius <= north)
          const bounds = new T.Box3(), anchor = new T.Vector3()
          const plants: number[] = [], pigments: number[] = []
          for (let j = Math.ceil(south / style.gap); j * style.gap < north; j++)
            for (let i = Math.ceil(left / style.gap); i * style.gap < right; i++) {
              const x = (i + random() - .5) * style.gap
              const z = (j + random() - .5) * style.gap
              const patch = noise(x * .048, z * .048)
              const band = noise(x * .082 + 9, z * .073 + 29)
              const lateral = x - roadCenter(z)
              const shoulder = clamp((Math.abs(lateral) - roadShoulder(z,Math.sign(lateral)) - roadHalfWidth(z) + .28 + (band-.5)*1.05) / 1.65, 0, 1)
              const verge = 1 - roadCoverage(z) * (1 - shoulder)
              const threshold = tier < 2 ? .65 + .32 * patch : tier === 2 ?
                Math.max(0, band-.46) * .69 : Math.max(0, .43-Math.abs(band-.53)*1.24) * .44
              if (random() > threshold * verge) continue
              if (localContacts.some(c => (c.x-x)**2 + (c.z-z)**2 < (c.radius*.49)**2)) continue
              // Carry a thinning fringe past the collision mesh onto the outer shoulders.
              const rim = Math.max(Math.abs(x),Math.abs(z)) + 3.4 * (band-.5)
              const fringe = 1 - T.MathUtils.smoothstep(rim, TUNE.map.extent-6, plantingExtent-2)
              if(fringe <= 0)continue
              const clearing = altarClearing(x,z)
              if(tier > 1 && clearing > .7)continue
              const y = groundSurface(x,z)
              const warmth = meadowWarmth(x,y,z)
              if (tier === 3) color.copy(flowers[Math.floor(random() * flowers.length)])
              else color.copy(dark).lerp(tier === 2 ? reed : gold, warmth)
              const size = (sizeBase[tier] + random()*sizeRange[tier]) * (.46 + .54*verge) * fringe * (1 - .84*clearing)
              const width = (.64 + random()*.65)*fringe, yaw = random()*Math.PI*2
              plants.push(x, y-.018, z, width*Math.cos(yaw), width*Math.sin(yaw), size)
              pigments.push(Math.round(color.r*255), Math.round(color.g*255), Math.round(color.b*255))
              bounds.expandByPoint(anchor.set(x,y,z))
              if (tier > 1 && random() < .13)
                this.sources.push({position:[x,y+size*.83,z],petal:tier===3})
            }
          if (plants.length) plots[row*plotCount+col] = {
            bounds: bounds.expandByScalar(3.3), plants: Float32Array.from(plants), pigments: Uint8Array.from(pigments),
          }
        }
      }
      this.batches.push({ kind:tier, limit, inner, plots })
    }
    const {geometry,texture}=packShapes()
    this.kinds=new T.InstancedBufferAttribute(new Float32Array(capacity),1).setUsage(T.DynamicDrawUsage)
    geometry.setAttribute('meadowKind',this.kinds)
    this.mesh=new T.InstancedMesh(geometry,this.material(texture),capacity)
    this.mesh.instanceColor=new T.InstancedBufferAttribute(new Uint8Array(capacity*3),3,true).setUsage(T.DynamicDrawUsage)
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.mesh.count=0
    this.mesh.name='MeadowFoliage'
    this.mesh.frustumCulled=false
    this.mesh.receiveShadow=true
    scene.add(this.mesh)
  }

  private material(shapes:T.DataTexture) {
    const material = new T.MeshStandardMaterial({
      side: T.DoubleSide, vertexColors: true, roughness: meadowFinish.grass,
    })
    material.onBeforeCompile=shader=>{
      shader.uniforms.meadowShapes={value:shapes}
      shader.uniforms.windTime=grassWindTime
      shader.uniforms.windAxis={value:meadowWind}
      shader.uniforms.traveler=this.player
      shader.uniforms.runSpeed=this.speed
      shader.uniforms.windStep=this.windStep
      shader.uniforms.stepAxis=this.stepAxis
      shader.uniforms.grassFade={value:shapeSettings.map(style=>style.fade)}
      shader.uniforms.grassFlex={value:shapeSettings.map(style=>style.flex)}
      shader.vertexShader=`
        attribute float meadowKind;
        uniform sampler2D meadowShapes;
        ${grassWaveShader}
        uniform float runSpeed,windStep;
        uniform vec3 traveler;
        uniform vec2 stepAxis;
        uniform vec4 grassFade[4];
        uniform float grassFlex[4];
        vec4 plantSlot(int offset){return texelFetch(meadowShapes,ivec2(gl_VertexID*3+offset,int(meadowKind)),0);}
      `+shader.vertexShader
        .replace('#include <color_vertex>', `#include <color_vertex>
          vec3 anchor=(modelMatrix*instanceMatrix[3]).xyz;
          float viewRange=distance(cameraPosition,anchor);
          float leafDetail=1.-smoothstep(18.,46.,viewRange);
          vColor.rgb*=mix(vec3(.83),plantSlot(2).rgb,leafDetail);`)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          objectNormal=normalize(mix(vec3(0.,1.,0.),plantSlot(1).xyz, .35+.65*leafDetail));`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec4 rest=plantSlot(0);
          transformed=rest.xyz;
          float bend=rest.w;
          int kind=int(meadowKind);
          vec4 fade=grassFade[kind];
          float wave, weave;
          float crest=meadowCrest(anchor.xz,wave,weave);
          float flex=bend*bend*grassFlex[kind]*mix(1.,1.29,smoothstep(70.,117.,-anchor.z));
          vec2 stepAway=anchor.xz-traveler.xz;
          float stepPush=1.-smoothstep(.16,1.22+1.9*windStep,length(stepAway));
          vec2 stepSide=vec2(-stepAxis.y,stepAxis.x);
          vec2 breeze=windAxis*(.075+.70*crest+.13*sin(wave*2.17+weave*.7))
            +normalize(stepAway+vec2(.001))*stepPush*(.12+.017*runSpeed)
            +stepSide*sign(dot(stepAway,stepSide))*stepPush*windStep*.49;
          transformed.xz+=flex*vec2(dot(breeze,normalize(instanceMatrix[0].xz)),dot(breeze,normalize(instanceMatrix[2].xz)));
          transformed.y-=flex*(.24*crest+stepPush*.08);
          float scale=1.-smoothstep(fade.x,fade.y,viewRange);
          if(fade.w>0.)scale*=smoothstep(fade.z,fade.w,viewRange);
          transformed.xz*=scale*(.65+.35*scale);
          transformed.y*=scale;`)
    }
    material.addEventListener('dispose', () => shapes.dispose())
    daylight(material,'grass')
    return material
  }

  update(time:number,player:T.Vector3,speed:number,camera:T.Camera,windStep:boolean) {
    const dt=clamp(time-this.lastTime,0,.1)
    this.windStep.value+=(Number(windStep)-this.windStep.value)*(1-Math.exp(-(windStep?27:7)*dt))
    this.lastTime=time
    grassWindTime.value=time
    if (windStep) {
      const dx = player.x - this.player.value.x, dz = player.z - this.player.value.z
      if (dx * dx + dz * dz > 0.000004) this.stepAxis.value.set(dx, dz).normalize()
    }
    this.player.value.copy(player)
    this.speed.value=speed
    const eye=camera.position
    camera.getWorldDirection(this.heading)
    const lens = camera.projectionMatrix.elements
    if(eye.distanceToSquared(this.lastEye)<1.44 && this.heading.dot(this.lastHeading)>.997 &&
      Math.abs(lens[0]-this.lastLens.x)<.005 && Math.abs(lens[5]-this.lastLens.y)<.005) return
    this.lastLens.set(lens[0],lens[5])
    this.lastEye.copy(eye)
    this.lastHeading.copy(this.heading)
    camera.updateMatrixWorld()
    this.frustum.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    const mesh=this.mesh
    const matrices=mesh.instanceMatrix.array as Float32Array, colors=mesh.instanceColor!.array as Uint8Array
    const plant=this.plantBounds
    let count=0
    const tileAt = (coordinate: number) => clamp(Math.floor((coordinate + plantingExtent) / plotWidth), 0, plotCount-1)
    for(const {kind,limit,inner,plots} of this.batches) {
      const left=tileAt(eye.x-limit-2), right=tileAt(eye.x+limit+2)
      const south=tileAt(eye.z-limit-2), north=tileAt(eye.z+limit+2)
      for(let row=south;row<=north;row++) for(let col=left;col<=right;col++) {
        const plot=plots[row*plotCount+col]
        if(!plot || plot.bounds.distanceToPoint(eye)>limit || !this.frustum.intersectsBox(plot.bounds))continue
        const {plants,pigments}=plot
        for(let i=0, sourceTint=0;i<plants.length;i+=shapeStride, sourceTint+=3) {
          plant.center.fromArray(plants,i)
          const d=plant.center.distanceToSquared(eye)
          if(d>=limit*limit || d<inner*inner || !this.frustum.intersectsSphere(plant))continue
          const dest=count*16, tint=count*3
          const cos=plants[i+3], sin=plants[i+4]
          // Only yaw and scale change. Zero-filled off-diagonal entries stay zero.
          matrices[dest]=cos; matrices[dest+2]=-sin; matrices[dest+5]=plants[i+5]
          matrices[dest+8]=sin; matrices[dest+10]=cos
          matrices[dest+12]=plants[i]; matrices[dest+13]=plants[i+1]; matrices[dest+14]=plants[i+2]
          matrices[dest+15]=1
          colors[tint]=pigments[sourceTint]; colors[tint+1]=pigments[sourceTint+1]; colors[tint+2]=pigments[sourceTint+2]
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
