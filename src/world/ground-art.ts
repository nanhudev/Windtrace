import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { TUNE } from '../core/config'
import { vistaGrid, height, roadCenter, type GroundContact } from './terrain'
import { surface, surfaceMaps } from './materials'
import { distantRidges } from './ridges'

function contactMap(contacts: readonly GroundContact[]) {
  const size = 256, extent = TUNE.map.extent
  const data = new Uint8Array(size * size)
  const meter = (extent * 2) / size
  for (const contact of contacts) {
    const cx = (contact.x + extent) / meter - 0.5
    const cz = (contact.z + extent) / meter - 0.5
    const reach = contact.radius / meter
    for (let z = Math.max(0, Math.floor(cz - reach)); z <= Math.min(size - 1, Math.ceil(cz + reach)); z++)
      for (let x = Math.max(0, Math.floor(cx - reach)); x <= Math.min(size - 1, Math.ceil(cx + reach)); x++) {
        const distance = Math.hypot(x - cx, z - cz) / reach
        const alpha = Math.max(0, 1 - distance * distance) ** 2
        const index = z * size + x
        data[index] = Math.max(data[index], Math.round(alpha * contact.strength * 255))
      }
  }
  const texture = new T.DataTexture(data, size, size, T.RedFormat)
  texture.minFilter = texture.magFilter = T.LinearFilter
  texture.needsUpdate = true
  return texture
}

const linear = (hex: string) => 'vec3(' + new T.Color(hex).toArray().map(n => n.toFixed(5)).join(',') + ')'
const pigment = `
  varying vec3 terrainShape, ridgeTint;
  uniform sampler2D groundContacts;
  uniform sampler2D soilAlbedo, soilNormal, soilFinish;
  uniform float groundExtent;
  uniform highp sampler2DArray solidAlbedo, solidNormal, solidFinish;
  float groundHash(vec2 p) {
    vec3 q=fract(vec3(p.xyx)*.1031);
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  float groundNoise(vec2 p) {
    vec2 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(groundHash(i),groundHash(i+vec2(1,0)),f.x),
               mix(groundHash(i+vec2(0,1)),groundHash(i+vec2(1,1)),f.x),f.y);
  }
  float groundFbm(vec2 p) {
    return .58*groundNoise(p)+.27*groundNoise(p*2.09+5.3)+.15*groundNoise(p*4.31-8.7);
  }
`
const layers = `
  vec2 worldXZ=fieldPos.xz;
  float broad=groundFbm(worldXZ*.091);
  float weather=groundFbm(worldXZ*.73+17.);
  grain=groundNoise(worldXZ*13.7);
  float footprint=max(length(dFdx(worldXZ)),length(dFdy(worldXZ)));
  detail=1.-smoothstep(.14,.72,footprint);
  float bristles=groundNoise(worldXZ*vec2(15.4,9.2)+grain*2.);
  float slope=1.-clamp(slabNormal.y,0.,1.);
  float curvature=terrainShape.y;
  float elevation=smoothstep(.3,5.9,fieldPos.y);
  float warm=smoothstep(.32,.77,broad*.78+elevation*.33+curvature*.12);
  vec3 meadow=mix(${linear('#42664a')},${linear('#a19158')},warm);
  float sward=groundNoise(vec2(dot(worldXZ,vec2(.91,.42))*.29,
    dot(worldXZ,vec2(-.42,.91))*.65)+broad*1.8);
  float thatch=smoothstep(.39,.82,weather*.47+sward*.53);
  meadow=mix(meadow,mix(${linear('#496746')},${linear('#9c985d')},warm),
    .24+.48*thatch);
  meadow*=.89+.24*sward + detail*(.10*grain+.13*smoothstep(.41,.85,bristles)-.09);
  dirtUv=worldXZ*1.05;
  dirt=texture2D(soilFinish,dirtUv);
  // Road coverage is independent of the roughness used for lighting.
  float soilHeight=.10+.23*grain+.14*weather;
  float sodHeight=.55*thatch+.45*sward;
  float roadDist=abs(terrainShape.x)+(weather-.5)*.94+(sodHeight-soilHeight)*.93;
  roadCore=(1.-smoothstep(.92,1.64,roadDist))*(1.-smoothstep(67.,77.,abs(worldXZ.y)));
  float shoulder=(1.-smoothstep(1.31,2.34,roadDist))*(.28+.59*weather)*
    (1.-smoothstep(67.,77.,abs(worldXZ.y)));
  dirtCover=max(roadCore,shoulder*.73);
  rutX=abs(terrainShape.x+.086*sin(worldXZ.y*.55))-.63;
  rut=exp(-rutX*rutX*33.)*(.57+.43*weather);
  vec3 earth=mix(${linear('#80664b')},${linear('#b5946b')},.14+.70*weather);
  earth*=1.-rut*roadCore*.17;
  cliff=smoothstep(.038,.127,slope+(weather-.5)*.047+max(0.,curvature)*.016);
  float seams=groundFbm(vec2(worldXZ.x*.31+worldXZ.y*.13,fieldPos.y*3.75+worldXZ.y*.16));
  vec3 exposed=mix(${linear('#776354')},${linear('#a59a81')},smoothstep(.21,.78,seams));
  float contact=texture2D(groundContacts,worldXZ/(groundExtent*2.)+.5).r;
  float contactCore=smoothstep(.32,.87,contact)*(.7+.3*weather);
  margin=smoothstep(.03,.29,contact*(.66+.72*weather));
  float fallen=smoothstep(.57,.76,groundNoise(worldXZ*vec2(9.1,5.4)+grain));
  vec3 litter=mix(${linear('#545244')},${linear('#9f7b49')},fallen*.63 + .28*weather);
  vec3 moss=mix(${linear('#4e6240')},${linear('#748059')},thatch);
  litter=mix(litter,moss,smoothstep(.49,.77,weather)*(1.-contactCore)*.69);
  vec3 earthAndGrass=mix(meadow,earth,dirtCover);
  vec3 base=mix(earthAndGrass,exposed,cliff*(1.-roadCore*.87));
  base=mix(base,litter,margin*(.59+.21*fallen));
  base=mix(base,${linear('#413d30')},.70*contactCore);
  diffuseColor.rgb=mix(diffuseColor.rgb,texture2D(soilAlbedo,dirtUv).rgb,dirtCover)*
    base*(.94+.14*weather+detail*(.16*grain-.066));
`

const skyColor = `
vec3 skyColor(vec3 d,vec3 sunAxis) {
  float h = clamp(d.y, 0., 1.);
  vec3 sky = meadowSkyBase(d,sunAxis);
  float facing = max(0., dot(d, sunAxis));
  float cloudHeight = 47.;
  vec2 cloudPoint = cameraPosition.xz + d.xz * (cloudHeight - cameraPosition.y) / max(d.y,.10);
  float field = cloudCover(cloudPoint - cloudHeight * sunAxis.xz / sunAxis.y);
  float cloud = smoothstep(.41,.70,field) * smoothstep(.035,.16,h);
  vec3 vapor = mix(vec3(.49,.58,.67), vec3(.94,.91,.85), smoothstep(.44,.74,field));
  sky = mix(sky, vapor, cloud * .64);
  sky += vec3(1.45, .95, .49) * smoothstep(.9991, .9997, facing) * (1. - cloud * .55);
  return sky;
}
`

function landscapePart(g: T.BufferGeometry, surface: number, color?: T.BufferAttribute | T.InterleavedBufferAttribute) {
  const count = g.attributes.position.count
  const shape = new Float32Array(count * 3)
  for (let i = 2; i < shape.length; i += 3) shape[i] = surface
  g.setAttribute('terrainRelief', new T.BufferAttribute(shape,3))
  g.setAttribute('ridgePigment', color ?? new T.BufferAttribute(new Float32Array(count*3),3))
  return g
}

function solidLayers(first: T.DataTexture, second: T.DataTexture) {
  const { width, height, data } = first.image
  const next = second.image.data
  if (!data || !next || data.length !== next.length)
    throw new Error("Landscape texture layers must have matching pixel data")
  const layer = new Uint8Array(data.length * 2)
  layer.set(data)
  layer.set(next, data.length)
  const texture = new T.DataArrayTexture(layer,width,height,2)
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.magFilter = T.LinearFilter
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.colorSpace = first.colorSpace
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

export function painterlyGround(
  contacts: readonly GroundContact[],
  solids: readonly { kind: string; geometry: T.BufferGeometry }[],
) {
  const { p, ix } = vistaGrid()
  const geometry = new T.BufferGeometry()
  const shape = new Float32Array(p.length)
  const uv = new Float32Array(p.length/3*2)
  for (let i = 0, j = 0; i < p.length; i += 3, j += 2) {
    const x = p[i], y = p[i + 1], z = p[i + 2], d = 1.5
    shape[i] = x - roadCenter(z)
    shape[i + 1] = (y * 4 - height(x-d,z) - height(x+d,z) - height(x,z-d) - height(x,z+d)) * 2.4
    uv.set([x * 1.05, z * 1.05], j)
  }
  geometry.setAttribute('position', new T.BufferAttribute(p, 3))
  geometry.setAttribute('terrainRelief', new T.BufferAttribute(shape, 3))
  geometry.setAttribute('ridgePigment',new T.BufferAttribute(new Float32Array(p.length),3))
  geometry.setAttribute('uv', new T.BufferAttribute(uv, 2))
  geometry.setIndex(new T.BufferAttribute(ix, 1))
  geometry.computeVertexNormals()
  const ridge=distantRidges()
  const peaks=ridge.attributes.position
  const ridgeShape=new Float32Array(peaks.count*3), ridgeUv=new Float32Array(peaks.count*2)
  for(let i=0;i<peaks.count;i++) {
    ridgeShape.set([200,0,1],i*3)
    ridgeUv.set([peaks.getX(i)*.28,peaks.getZ(i)*.28],i*2)
  }
  ridge.setAttribute('ridgePigment',ridge.attributes.color)
  ridge.deleteAttribute('color')
  ridge.setAttribute('terrainRelief',new T.BufferAttribute(ridgeShape,3))
  ridge.setAttribute('uv',new T.BufferAttribute(ridgeUv,2))
  const stonework = solids.map(({ kind, geometry }) => {
    const g = geometry.clone()
    const count = g.attributes.position.count
    g.setIndex(new T.BufferAttribute(Uint32Array.from({ length: count }, (_, i) => i), 1))
    const pigment = g.attributes.color
    g.deleteAttribute('color')
    return landscapePart(g, kind === 'bark' ? 2 : 3, pigment)
  })
  // Draw the inside of the sky dome in the same opaque pass. Its fragment
  // shader uses the viewing direction even when the camera leaves the center.
  const dome = new T.SphereGeometry(270,28,16)
  const domeIndices = dome.index!
  for (let i = 0; i < domeIndices.count; i += 3) {
    const second = domeIndices.getX(i+1)
    domeIndices.setX(i+1,domeIndices.getX(i+2))
    domeIndices.setX(i+2,second)
  }
  const landscape=mergeGeometries([geometry,ridge,...stonework,landscapePart(dome,4)])!
  landscape.userData.skyFirst = landscape.index!.count - domeIndices.count
  for (const piece of [geometry,ridge,...stonework,dome]) piece.dispose()

  const material = surface('turf', 0.94)
  material.vertexColors = false
  material.side = T.DoubleSide
  material.normalScale.set(1.12, 1.12)
  const soil = surfaceMaps('soil')
  const bark = surfaceMaps('bark'), stone = surfaceMaps('stone')
  const albedo = solidLayers(bark.map, stone.map)
  const normal = solidLayers(bark.normalMap, stone.normalMap)
  const finish = solidLayers(bark.roughnessMap, stone.roughnessMap)
  const stamps = contactMap(contacts)
  material.onBeforeCompile = shader => {
    shader.uniforms.groundContacts = { value: stamps }
    shader.uniforms.soilAlbedo = { value: soil.map }
    shader.uniforms.soilNormal = { value: soil.normalMap }
    shader.uniforms.soilFinish = { value: soil.roughnessMap }
    shader.uniforms.groundExtent = { value: TUNE.map.extent }
    shader.uniforms.solidAlbedo = { value: albedo }
    shader.uniforms.solidNormal = { value: normal }
    shader.uniforms.solidFinish = { value: finish }
    shader.vertexShader = 'attribute vec3 terrainRelief,ridgePigment; varying vec3 terrainShape,ridgeTint;\n' + shader.vertexShader
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nterrainShape=terrainRelief;ridgeTint=ridgePigment;')
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      if (terrainShape.z > 3.5) gl_Position.z=gl_Position.w*.99999;`)
    shader.fragmentShader = pigment + shader.fragmentShader
      .replace('void main() {', skyColor + `void main() {
        if (terrainShape.z > 3.5) {
          gl_FragColor=vec4(skyColor(normalize(fieldPos-cameraPosition),sunAxis),1.);
          return;
        }`)
      .replace('#include <map_fragment>', `
        bool turf=terrainShape.z<1.5, bark=terrainShape.z<2.5;
        vec2 dirtUv;
        vec4 dirt=vec4(1.);
        float grain,detail,roadCore,dirtCover,rutX,rut,margin,cliff;
        vec2 solidFinishRG;
        vec3 slabNormal=inverseTransformDirection(normalize(vNormal),viewMatrix);
        vec3 slabWeight=pow(abs(slabNormal),vec3(5.));
        slabWeight/=max(.001,slabWeight.x+slabWeight.y+slabWeight.z);
        vec3 slabPoint=fieldPos*.71;
        if (terrainShape.z<.5) {
          #include <map_fragment>
          ${layers}
        } else if (turf) {
          diffuseColor.rgb*=ridgeTint*.9;
        } else {
          diffuseColor.rgb*=ridgeTint;
          if (bark) {
            solidFinishRG=texture(solidFinish,vec3(vRoughnessMapUv,0.)).rg;
            diffuseColor.rgb*=texture(solidAlbedo,vec3(vMapUv,0.)).rgb;
        vec3 barkWorld=inverseTransformDirection(normalize(vNormal),viewMatrix);
        float lichen=sin(fieldPos.y*1.2+sin(fieldPos.x*2.2)*1.8)*sin(fieldPos.z*1.63+fieldPos.y*.7);
        float moss=smoothstep(.24,.87,lichen)*smoothstep(-.06,.64,barkWorld.y)*
          (1.-smoothstep(1.,7.,fieldPos.y));
        diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.62,.96,.55)+vec3(.009,.015,.004),moss*.72);
          } else {
      solidFinishRG=texture(solidFinish,vec3(slabPoint.zy,1.)).rg*slabWeight.x
        +texture(solidFinish,vec3(slabPoint.xz,1.)).rg*slabWeight.y
        +texture(solidFinish,vec3(slabPoint.xy,1.)).rg*slabWeight.z;
      diffuseColor.rgb*=texture(solidAlbedo,vec3(slabPoint.zy,1.)).rgb*slabWeight.x
        +texture(solidAlbedo,vec3(slabPoint.xz,1.)).rgb*slabWeight.y
        +texture(solidAlbedo,vec3(slabPoint.xy,1.)).rgb*slabWeight.z;
      vec3 worldNormal = inverseTransformDirection(normalize(vNormal), viewMatrix);
      float stain = sin(fieldPos.x*1.42 + sin(fieldPos.z*.83)*2.6)
        * sin(fieldPos.z*1.39 + cos(fieldPos.y*2.51)) + .22*sin(fieldPos.x*6.2 - fieldPos.z*4.1);
      float moss = smoothstep(.08,.76,stain) * smoothstep(.40,.94,worldNormal.y);
      float stoneBed = sin(fieldPos.y*17. + fieldPos.x*.62 + fieldPos.z*1.1 + stain*1.6);
      diffuseColor.rgb *= .94 + .06*stoneBed;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.105,.163,.061) * (1. + stain*.29), moss*.65);
          }
        }`)
      .replace('#include <normal_fragment_maps>', `
        if (turf) {
          if (terrainShape.z<.5) {
            vec3 sod=texture2D(normalMap,vNormalMapUv).xyz*2.-1.;
            vec3 gravel=texture2D(soilNormal,dirtUv).xyz*2.-1.;
            sod.xy*=normalScale;
            gravel.xy*=1.17;
            gravel.x+=rutX*rut*roadCore*.92;
            vec3 relief=mix(sod,gravel,dirtCover);
            // Fade the second frequency before it becomes subpixel.
            float nearDetail=detail*(1.-smoothstep(49.,400.,dot(vViewPosition,vViewPosition)));
            vec2 microUv=vNormalMapUv*4.4;
            vec2 mx=dFdx(microUv), my=dFdy(microUv);
            if (nearDetail>.01) {
              vec2 grit=textureGrad(normalMap,microUv,mx,my).xy*2.-1.;
              relief.xy+=grit*nearDetail*mix(.32,.22,dirtCover);
            }
            normal=normalize(tbn*relief);
          }
        } else if (bark) {
          vec3 tissue=texture(solidNormal,vec3(vNormalMapUv,0.)).xyz*2.-1.;
          tissue.xy*=1.21;
          normal=normalize(tbn*tissue);
        } else {
      vec2 striationX=texture(solidNormal,vec3(slabPoint.zy,1.)).xy*2.-1.;
      vec2 striationY=texture(solidNormal,vec3(slabPoint.xz,1.)).xy*2.-1.;
      vec2 striationZ=texture(solidNormal,vec3(slabPoint.xy,1.)).xy*2.-1.;
      vec3 nudge=slabWeight.x*vec3(0.,striationX.y,striationX.x)
        +slabWeight.y*vec3(striationY.x,0.,striationY.y)
        +slabWeight.z*vec3(striationZ,0.);
      nudge-=slabNormal*dot(nudge,slabNormal);
      normal=normalize(normal+mat3(viewMatrix)*nudge*1.15);
        }`)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor=roughness;
        if (terrainShape.z<.5) {
          float grassRough=roughness*texture2D(roughnessMap,vRoughnessMapUv).g;
          float earthRough=dirt.g-.09*rut*roadCore;
          roughnessFactor=mix(mix(grassRough,.57,cliff),earthRough,dirtCover);
        } else if (!turf) {
          roughnessFactor=solidFinishRG.g;
        }`)
      .replace('#include <aomap_fragment>', `
        float surfaceAO=1.;
        if (turf) {
          if (terrainShape.z<.5)
            surfaceAO=mix(texture2D(aoMap,vAoMapUv).r,dirt.r,dirtCover)*(1.-margin*.16);
        } else {
          surfaceAO=solidFinishRG.r;
        }
        reflectedLight.indirectDiffuse*=surfaceAO;
        #if defined(USE_ENVMAP) && defined(STANDARD)
          float dotNV=saturate(dot(geometryNormal,geometryViewDir));
          reflectedLight.indirectSpecular*=computeSpecularOcclusion(dotNV,surfaceAO,material.roughness);
        #endif`)
  }
  const ground = new T.Mesh(landscape, material)
  ground.name = 'PaintedGround'
  ground.receiveShadow = true
  return ground
}
