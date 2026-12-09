import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import {
  ashPoses, distanceRange, drawDistanceAtlas, glyphColumns, glyphGuard, glyphSize, type AshPose,
} from './silhouettes'

export type { AshPose } from './silhouettes'
export const epicenter = new T.Vector3(12, 56, -108)
export interface AshStamp {
  /** Foot or ground contact of a vanished occluder, in world space. */
  readonly x: number
  readonly y: number
  readonly z: number
  readonly pose: AshPose
  readonly width: number
  readonly height: number
  readonly mirror?: boolean
}

const cellSize = 8
const pageWidth = 256
const depthSamples = 32
const depthColumns = 8

// Partition the depth atlas by vanished figure rather than by metres of town:
// a bicycle rim and a distant 20-metre pier receive the same angular resolution.
export function receiverDepths(stamps: readonly AshStamp[]) {
  const width = depthSamples*depthColumns
  const rows = Math.max(1,Math.ceil(stamps.length/depthColumns))
  const values = new Float32Array(width*depthSamples*rows).fill(4096)
  const texture = new T.DataTexture(values,width,depthSamples*rows,T.RedFormat,T.FloatType)
  texture.name = 'Ash / first receiving surface'
  texture.needsUpdate = true
  return {
    texture,
    bake(world: RAPIER.World) {
      // Both bridge entry points build the static map before adding an actor.
      // Rapier builds the broad-phase tree on the first simulation step.
      world.step()
      const origin = new T.Vector3(), direction = new T.Vector3()
      const ray = new RAPIER.Ray(origin,direction)
      const flags = RAPIER.QueryFilterFlags.ONLY_FIXED | RAPIER.QueryFilterFlags.EXCLUDE_SENSORS
      const padding = glyphGuard/glyphSize, interior = 1-2*padding
      for (const [id,stamp] of stamps.entries()) {
        const dx = stamp.x-epicenter.x, dz = stamp.z-epicenter.z
        const horizontal = Math.hypot(dx,dz)
        const rightX = dz/horizontal, rightZ = -dx/horizontal
        const tx = (id%depthColumns)*depthSamples, ty = Math.floor(id/depthColumns)*depthSamples
        for (let y = 0; y < depthSamples; y++) for (let x = 0; x < depthSamples; x++) {
          const u = ((x+.5)/depthSamples-padding)/interior
          const v = ((y+.5)/depthSamples-padding)/interior
          const across = (u-.5)*stamp.width*(stamp.mirror ? -1 : 1)
          origin.set(stamp.x+rightX*across,stamp.y+stamp.height*(1-v),stamp.z+rightZ*across)
          direction.subVectors(origin,epicenter).normalize()
          // Back off slightly to capture the sole at a surface or inside a bevel.
          origin.addScaledVector(direction,-.045)
          const hit = world.castRay(ray,210,true,flags)
          values[(ty+y)*width+tx+x] = hit ? Math.max(0,hit.timeOfImpact-.045) : -2
        }
      }
      texture.needsUpdate = true
    },
  }
}

// Bin the swept silhouette cones, not the footprints of the casters. Intersecting
// each cone with y=0 makes the index independent of the height/orientation of
// the eventual receiver. Thus a vertical wall and both faces of a step agree.
function projectionIndex(stamps: readonly AshStamp[]) {
  const casters = stamps.map(stamp => {
    const { x,y,z,width,height } = stamp
    const dx = x - epicenter.x, dz = z - epicenter.z, radius = Math.hypot(dx,dz)
    if (radius < .05 || width <= 0 || height <= 0 || y + height*1.07 >= epicenter.y) {
      throw new RangeError('留影必须位于震心下方，并具有非零投影截面。')
    }
    const rightX = dz/radius, rightZ = -dx/radius
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
    for (const edge of [-.56,.56]) for (const elevation of [-.06,1.06]) {
      const scale = epicenter.y / (epicenter.y - (y + elevation*height))
      const px = epicenter.x + (dx + edge*width*rightX)*scale
      const pz = epicenter.z + (dz + edge*width*rightZ)*scale
      x0 = Math.min(x0,Math.floor(px/cellSize)); x1 = Math.max(x1,Math.floor(px/cellSize))
      z0 = Math.min(z0,Math.floor(pz/cellSize)); z1 = Math.max(z1,Math.floor(pz/cellSize))
    }
    return { stamp,rightX,rightZ,x0,x1,z0,z1 }
  })
  const originX = casters.length ? Math.min(...casters.map(c => c.x0)) : 0
  const originZ = casters.length ? Math.min(...casters.map(c => c.z0)) : 0
  const cols = casters.length ? Math.max(...casters.map(c => c.x1)) - originX + 1 : 1
  const rows = casters.length ? Math.max(...casters.map(c => c.z1)) - originZ + 1 : 1
  const bins = Array.from({ length: cols*rows }, () => [] as number[])
  for (const [index,c] of casters.entries()) {
    for (let z = c.z0; z <= c.z1; z++) for (let x = c.x0; x <= c.x1; x++) {
      bins[(z-originZ)*cols+x-originX].push(index)
    }
  }
  const refCount = bins.reduce((sum,cell) => sum + cell.length,0)
  const firstCaster = bins.length + refCount
  const records = firstCaster + stamps.length*2
  const texHeight = Math.ceil(records/pageWidth)
  const values = new Float32Array(pageWidth*texHeight*4)
  let offset = bins.length, maxOccupancy = 1
  for (const [cell, ids] of bins.entries()) {
    values[cell*4] = offset; values[cell*4+1] = ids.length
    maxOccupancy = Math.max(maxOccupancy,ids.length)
    for (const id of ids) values[4*offset++] = firstCaster+id*2
  }
  for (const [i, { stamp, rightX, rightZ }] of casters.entries()) {
    const { x,y,z,width,height,mirror,pose } = stamp
    values.set([x,y,z,mirror ? -width : width,rightX,rightZ,height,ashPoses.indexOf(pose)],(firstCaster+i*2)*4)
  }
  const texture = new T.DataTexture(values,pageWidth,texHeight,T.RGBAFormat,T.FloatType)
  texture.name = 'Ash / projected occluder index'
  texture.needsUpdate = true
  return { texture, maxOccupancy, firstCaster, domain: new T.Vector4(originX,originZ,cols,rows) }
}

const atlasShader = /* glsl */ `
  varying vec3 vAshReceiver;
  uniform vec3 uAshSource;
  uniform vec4 uAshDomain;
  uniform sampler2D uAshBins, uAshSDF, uAshReceiverDepth;
  uniform int uAshFirstCaster;
  float ashDepthTap(ivec2 origin, ivec2 local, float depth) {
    float first = texelFetch(uAshReceiverDepth,origin+clamp(local,ivec2(0),ivec2(${depthSamples-1})),0).r;
    return 1.-smoothstep(.72,1.16,depth-first);
  }
  float ashFirstSurface(int id, vec2 uv, float depth) {
    ivec2 origin = ivec2(id % ${depthColumns}, id / ${depthColumns})*${depthSamples};
    vec2 texel = uv*${depthSamples}.-.5;
    ivec2 lo = ivec2(floor(texel)); vec2 frac = fract(texel);
    // Compare *before* filtering: interpolating a wall and a distant floor
    // would introduce a fictitious receiving surface in the intervening air.
    return mix(mix(ashDepthTap(origin,lo,depth),ashDepthTap(origin,lo+ivec2(1,0),depth),frac.x),
               mix(ashDepthTap(origin,lo+ivec2(0,1),depth),ashDepthTap(origin,lo+ivec2(1),depth),frac.x),frac.y);
  }
  vec4 ashRecord(int address) {
    return texelFetch(uAshBins, ivec2(address % ${pageWidth}, address / ${pageWidth}), 0);
  }
  vec2 ashPigment(vec3 p) {
    vec3 ray = p-uAshSource;
    vec3 rayDx = dFdx(p), rayDy = dFdy(p);
    if (ray.y > -.03) return vec2(0.);
    vec2 reference = uAshSource.xz - ray.xz*(uAshSource.y/ray.y);
    ivec2 bin = ivec2(floor(reference/${cellSize}.0)-uAshDomain.xy);
    if (any(lessThan(bin,ivec2(0))) || any(greaterThanEqual(bin,ivec2(uAshDomain.zw)))) return vec2(0.);
    vec2 span = ashRecord(bin.y*int(uAshDomain.z)+bin.x).xy;
    float ink = 0., halo = 0.;
    for (int i = 0; i < ASH_MAX_CELL; i++) {
      if (i >= int(span.y)) break;
      int entry = int(ashRecord(int(span.x)+i).x);
      vec4 caster = ashRecord(entry), shape = ashRecord(entry+1);
      vec2 right = shape.xy, forward = vec2(-right.y,right.x);
      float farDepth = dot(ray.xz,forward);
      float nearDepth = dot(caster.xz-uAshSource.xz,forward);
      if (farDepth < nearDepth-.012) continue;
      // Intersection of this exact source→fragment ray with the vanished body.
      float t = nearDepth/max(.0001,farDepth);
      vec3 q = uAshSource+ray*t-caster.xyz;
      vec2 uv = vec2(.5+dot(q.xz,right)/caster.w,1.-q.y/shape.z);
      vec2 tileUV = uv*${((glyphSize-2*glyphGuard)/glyphSize).toFixed(8)}+${(glyphGuard/glyphSize).toFixed(8)};
      if (any(lessThan(tileUV,vec2(.002))) || any(greaterThan(tileUV,vec2(.998)))) continue;
      int casterID = (entry-uAshFirstCaster)/2;
      float visible = ashFirstSurface(casterID,tileUV,length(ray)*(1.-t));
      if (visible <= .001) continue;
      float glyph = shape.w;
      vec2 tile = vec2(mod(glyph,${glyphColumns}.),floor(glyph/${glyphColumns}.));
      float sd = (textureLod(uAshSDF,(tile+tileUV)/${glyphColumns}.,0.).r-.5)*${distanceRange*2}.;
      // Analytic derivatives of the intersection keep stair edges stable even
      // when neighboring fragments lie outside this tile or on another face.
      vec3 dx = t*(rayDx-ray*(dot(rayDx.xz,forward)/farDepth));
      vec3 dy = t*(rayDy-ray*(dot(rayDy.xz,forward)/farDepth));
      vec2 texels = vec2(${glyphSize-2*glyphGuard}.)/vec2(abs(caster.w),shape.z);
      vec2 footprint = (abs(vec2(dot(dx.xz,right),dx.y))+abs(vec2(dot(dy.xz,right),dy.y)))*texels;
      float pixel = clamp(max(footprint.x,footprint.y)*.48,.66,6.6);
      // A finite white source subtends a progressively wider angle in the
      // occluder plane as the receiving stone recedes from the contact point.
      float sourceRadius = .97;
      float penumbra = clamp(sourceRadius*max(0.,1.-t)*sqrt(texels.x*texels.y),0.,10.);
      float softness = sqrt(pixel*pixel+penumbra*penumbra);
      float coverage = smoothstep(-softness,softness,sd);
      float bleachWidth = min(9.4,1.9+.010*sqrt(texels.x*texels.y)+penumbra*.36);
      float bleached = smoothstep(-bleachWidth-softness,-softness*.15,sd)*(1.-coverage);
      ink = max(ink,coverage*visible);
      // The field saturates outside its stored band. Fade that last texel
      // instead of turning a wide penumbra into a faint rectangular wash.
      halo = max(halo,bleached*visible*smoothstep(-${distanceRange}.,-${distanceRange-1.5},sd));
    }
    return vec2(ink,halo*(1.-ink));
  }
`

export function createImprints(stamps: readonly AshStamp[]) {
  const index = projectionIndex(stamps)
  const depths = receiverDepths(stamps)
  const image = drawDistanceAtlas()
  const atlas = new T.DataTexture(image.pixels,image.size,image.size,T.RedFormat)
  atlas.name = 'Ash / hand-cut silhouette distances'
  atlas.magFilter = atlas.minFilter = T.LinearFilter
  atlas.unpackAlignment = 1
  atlas.needsUpdate = true
  const bindings = new Map<T.MeshStandardMaterial, {
    compile: T.MeshStandardMaterial['onBeforeCompile']
    key: T.MeshStandardMaterial['customProgramCacheKey']
  }>()
  return {
    bakeReceivers: depths.bake,
    apply(material: T.MeshStandardMaterial) {
      if (bindings.has(material)) return
      const compile = material.onBeforeCompile, key = material.customProgramCacheKey
      const oldKey = key.call(material)
      bindings.set(material,{ compile,key })
      material.customProgramCacheKey = () => oldKey+'/ash-pigment-'+index.maxOccupancy
      material.onBeforeCompile = function (shader,renderer) {
        compile.call(this,shader,renderer)
        shader.uniforms.uAshSource = { value: epicenter }
        shader.uniforms.uAshDomain = { value: index.domain }
        shader.uniforms.uAshBins = { value: index.texture }
        shader.uniforms.uAshSDF = { value: atlas }
        shader.uniforms.uAshFirstCaster = { value: index.firstCaster }
        shader.uniforms.uAshReceiverDepth = { value: depths.texture }
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vAshReceiver;')
          .replace('#include <project_vertex>', `
            #include <project_vertex>
            vec4 ashReceiver = vec4(transformed,1.);
            #ifdef USE_BATCHING
              ashReceiver = batchingMatrix*ashReceiver;
            #endif
            #ifdef USE_INSTANCING
              ashReceiver = instanceMatrix*ashReceiver;
            #endif
            vAshReceiver = (modelMatrix*ashReceiver).xyz;
          `)
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\n#define ASH_MAX_CELL '+index.maxOccupancy+'\n'+atlasShader)
          .replace('#include <alphahash_fragment>', `
            #include <alphahash_fragment>
            vec2 ashMark = ashPigment(vAshReceiver);
            diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.94,.955,.955),ashMark.y*.64);
            vec3 ashCharcoal = vec3(.006,.008,.011)+diffuseColor.rgb*.030;
            diffuseColor.rgb = mix(diffuseColor.rgb,ashCharcoal,ashMark.x*.985);
          `)
          .replace('#include <normal_fragment_begin>', `
            roughnessFactor = mix(max(.18,roughnessFactor-.24*ashMark.y),.98,ashMark.x);
            metalnessFactor *= 1.-ashMark.x;
            #include <normal_fragment_begin>
          `)
          .replace('#include <lights_physical_fragment>', `
            #include <lights_physical_fragment>
            material.specularColor *= (1.+.34*ashMark.y)*(1.-.86*ashMark.x);
          `)
      }
      material.needsUpdate = true
    },
    dispose() {
      for (const [material,previous] of bindings) {
        material.onBeforeCompile = previous.compile
        material.customProgramCacheKey = previous.key
        material.needsUpdate = true
      }
      bindings.clear(); atlas.dispose(); index.texture.dispose(); depths.texture.dispose()
    },
  }
}
