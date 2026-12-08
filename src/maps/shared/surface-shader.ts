import * as T from 'three'
import type { MapId } from '../types'
import type { Tracks } from './tracks'

export interface Atmosphere {
  zone: MapId
  clock: { value: number }
  sun: T.Vector3
  haze: T.Color
}
export const neutralSky: Atmosphere = {
  zone: 'shrine', clock: { value: 0 }, sun: new T.Vector3(.64, .31, -.70).normalize(), haze: new T.Color('#8e9184'),
}
interface SurfaceSettings {
  scale: number
  triplanar: boolean
  weather: boolean
  worldGround?: boolean
  foliage?: boolean
  coated?: boolean
  frost?: boolean
  refracts?: boolean
  transmission?: number
  sparkle?: 'sand' | 'snow'
  tracks?: Tracks
  vortex?: T.Vector3
  stone?: T.MeshStandardMaterial
}
const soil: Record<MapId, string> = { shrine: '#51664b', desert: '#d79755', snow: '#c7def4' }

export function shadeSurface(material: T.MeshStandardMaterial, air: Atmosphere, settings: SurfaceSettings) {
  const { zone } = air
  const { worldGround, triplanar, stone, sparkle, tracks, vortex, weather, frost, coated, foliage, refracts, transmission } = settings
  material.customProgramCacheKey = () => [
    zone, settings.scale, triplanar, +!!worldGround, +!!stone, sparkle, +!!tracks, +!!vortex, weather,
    +!!frost, +!!coated, +!!foliage, +!!refracts, transmission,
  ].join('/')
  material.onBeforeCompile = shader => {
    shader.uniforms.uLabClock = air.clock
    shader.uniforms.uLabSun = { value: air.sun }
    shader.uniforms.uLabHaze = { value: air.haze }
    shader.uniforms.uLabWeather = { value: new T.Color(soil[zone]) }
    if (stone) {
      shader.uniforms.uLabStone = { value: stone.map }
      shader.uniforms.uLabStoneBump = { value: stone.normalMap }
      shader.uniforms.uLabStoneOrm = { value: stone.roughnessMap }
    }
    if (vortex) shader.uniforms.uLabVortex = { value: vortex }
    tracks?.apply(shader)
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `
      #include <common>
      varying vec3 vLabWorld;
      varying vec3 vLabNormal;
      varying vec2 vLabBlend;
      attribute vec2 labBlend;
    `).replace('#include <project_vertex>', `
      vec4 labPosition = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        labPosition = instanceMatrix * labPosition;
      #endif
      vLabWorld = (modelMatrix * labPosition).xyz;
      vLabNormal = transformDirectionByInverseViewMatrix(normalize(transformedNormal), viewMatrix);
      vLabBlend = labBlend;
      #include <project_vertex>
    `)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      varying vec3 vLabWorld;
      varying vec3 vLabNormal;
      varying vec2 vLabBlend;
      uniform vec3 uLabSun, uLabHaze, uLabWeather;
      uniform float uLabClock;
      ${stone ? 'uniform sampler2D uLabStone, uLabStoneBump, uLabStoneOrm;' : ''}
      ${vortex ? 'uniform vec3 uLabVortex;' : ''}
      float labHash(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * .1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float labNoise(vec2 p) {
        vec2 i = floor(p), f = smoothstep(0.,1.,fract(p));
        return mix(mix(labHash(i),labHash(i+vec2(1.,0.)),f.x),
                   mix(labHash(i+vec2(0.,1.)),labHash(i+1.),f.x),f.y);
      }
      float labSunMask(vec3 p) {
        vec2 drift=p.xz*${zone === 'shrine' ? '.026' : '.014'}+vec2(-.012,.006)*uLabClock;
        float cloud=smoothstep(.38,.77,labNoise(drift)*.74+labNoise(drift*2.38+13.41)*.26);
        ${zone === 'shrine' ? `
          vec2 leaf=p.xz*.20+vec2(.024,.037)*uLabClock+p.y*.041;
          return 1.-cloud*.34-smoothstep(.39,.78,labNoise(leaf)*.67+labNoise(leaf*2.43)*.33)*.18;
        ` : 'return 1.-cloud*.26;'}
      }
      struct SurfaceSample { vec3 color; vec3 slope; vec4 orm; };
      SurfaceSample labTri(sampler2D albedo,sampler2D normalDetail,sampler2D orm,vec3 p,vec3 n,float nearDetail) {
        vec3 sg=sign(n+vec3(.00001));
        vec3 w=pow(max(abs(n)-.085,0.),vec3(4.));
        w/=max(.001,w.x+w.y+w.z);
        vec2 x=vec2(-sg.x*p.z,p.y),y=vec2(p.x,-sg.y*p.z),z=vec2(sg.z*p.x,p.y);
        SurfaceSample result=SurfaceSample(vec3(0.),vec3(0.),vec4(0.));
        if(w.x>.013){
          vec2 b=texture2D(normalDetail,x).rg*2.-1.;
          result.slope+=vec3(0.,b.y,-sg.x*b.x)*w.x;
          result.color+=texture2D(albedo,x).rgb*w.x;
          result.orm+=texture2D(orm,x)*w.x;
        }
        if(w.y>.013){
          vec2 b=texture2D(normalDetail,y).rg*2.-1.;
          result.slope+=vec3(b.x,0.,-sg.y*b.y)*w.y;
          result.color+=texture2D(albedo,y).rgb*w.y;
          result.orm+=texture2D(orm,y)*w.y;
        }
        if(w.z>.013){
          vec2 b=texture2D(normalDetail,z).rg*2.-1.;
          result.slope+=vec3(sg.z*b.x,b.y,0.)*w.z;
          result.color+=texture2D(albedo,z).rgb*w.z;
          result.orm+=texture2D(orm,z)*w.z;
        }
        if(nearDetail>.015){
          vec2 fine=texture2D(normalDetail,y*6.6+vec2(.113,.361)).rg*2.-1.;
          result.slope+=vec3(fine.x,0.,-sg.y*fine.y)*nearDetail*w.y*.39;
          if(w.y<.83){
            vec2 flank=texture2D(normalDetail,(w.x>w.z?x:z)*7.1+.27).rg*2.-1.;
            result.slope+=(w.x>w.z?vec3(0.,flank.y,-sg.x*flank.x):vec3(sg.z*flank.x,flank.y,0.))*nearDetail*(1.-w.y)*.41;
          }
        }
        return result;
      }
      ${tracks ? `
        uniform sampler2D uTrackTex;
        uniform vec2 uTrackOrigin;
        uniform vec3 uTrackInfo;
        uniform float uTrackTime;
        vec2 labTrail(vec2 uv){
          if(max(abs(uv.x-.5),abs(uv.y-.5))>=.499)return vec2(0.);
          vec4 d=texture2D(uTrackTex,uv);
          if(max(d.r,d.a)<.004)return vec2(0.);
          vec2 exact=(floor(uv/uTrackInfo.y)+.5)*uTrackInfo.y;
          vec2 when=floor(texture2D(uTrackTex,exact).gb*255.+.5);
          float age=mod(uTrackTime*4.-dot(when,vec2(1.,256.))+65536.5,65536.)*.25;
          return d.ra*(1.-smoothstep(uTrackInfo.z*.28,uTrackInfo.z,age));
        }
      ` : ''}
    `).replace('#include <lights_pars_begin>', T.ShaderChunk.lights_pars_begin.replace(
      'max( pow( lightDistance, decayExponent ), 0.01 )', 'max( pow( lightDistance, decayExponent ) + 0.14, 0.01 )'
    )).replace('#include <map_fragment>', `
      vec3 labP=vLabWorld,labN=normalize(vLabNormal);
      float labDistance=length(cameraPosition-labP),detail=1.-smoothstep(3.,29.,labDistance);
      float broken=labNoise(labP.xz*.34+labP.y*.121);
      float rock=0.;
      ${triplanar ? `
        vec3 labM=labP/${settings.scale.toFixed(4)};
        ${worldGround ? 'labM.xz=mat2(.91,-.41,.41,.91)*labM.xz; labM.z+=labNoise(labP.xz*.064)*.48;' : ''}
        ${sparkle === 'sand' ? `
          float slip=smoothstep(.04,.48,dot(labN.xz,vec2(.79,.61)));
          labM.x+=labNoise(labP.xz*.12+3.1)*.31;
          labM.z+=sin(labP.x*.21-labP.z*.082)*.23+slip*.43;
        ` : ''}
        SurfaceSample lab=labTri(map,normalMap,roughnessMap,labM,labN,detail);
        ${sparkle === 'sand' ? 'lab.slope*=1.-slip*.49;' : ''}
      ` : `
        vec2 bump=texture2D(normalMap,vNormalMapUv).rg*2.-1.;
        vec2 fine=texture2D(normalMap,vNormalMapUv*7.1+.127).rg*2.-1.;
        SurfaceSample lab=SurfaceSample(texture2D(map,vMapUv).rgb,vec3(bump+fine*detail*.27,0.),texture2D(roughnessMap,vRoughnessMapUv));
      `}
      ${stone ? `
        float ledge=labNoise(labP.xz*.091+17.),altitude=smoothstep(17.,65.,labP.y);
        rock=1.-smoothstep(.46+.095*broken,.81+.10*ledge,labN.y+altitude*${zone === 'snow' ? '.13' : '.047'});
        rock=smoothstep(.075,.96,rock);
        if(rock>.013){
          SurfaceSample basalt=labTri(uLabStone,uLabStoneBump,uLabStoneOrm,labP*.36,labN,detail);
          lab.color=mix(lab.color,basalt.color,rock);
          lab.slope=mix(lab.slope,basalt.slope,rock);
          lab.orm=mix(lab.orm,basalt.orm,rock);
        }
      ` : ''}
      ${weather ? `
        float crust=labNoise(labP.xz*1.25+labP.y*.81)*.46+broken*.54;
        float bed=smoothstep(.21,.81,vLabBlend.x+(crust-.53)*.36);
        float top=smoothstep(.51,.86,labN.y+crust*.19)*smoothstep(.47,.80,crust)*${zone === 'snow' ? '.94' : '.69'};
        float cover=max(bed*${coated ? '.70' : '.93'},top*${frost ? '.94' : coated ? '.12' : '.70'});
        lab.color=mix(lab.color,uLabWeather*(.74+crust*.46),cover);
        lab.orm.g=mix(lab.orm.g,${zone === 'shrine' ? '.53-crust*.17' : zone === 'snow' ? '.51+crust*.29' : '.74+crust*.13'},cover);
        lab.orm.r*=1.-bed*.16;
      ` : ''}
      ${vortex ? `
        vec2 core=(labP.xz-uLabVortex.xy)/uLabVortex.z;
        float r=length(core), ripple=sin(atan(core.y,core.x)*3.+r*23.+uLabClock*2.1);
        float tongue=(1.-smoothstep(.48,1.14,r))*(.31+.12*ripple);
        lab.color=mix(lab.color,lab.color*vec3(.62,.31,.26)+vec3(.18,.061,.039),tongue);
        lab.slope.xz+=normalize(core+vec2(.0001))*tongue*ripple*.22;
      ` : ''}
      ${tracks ? `
        vec2 trailUV=(labP.xz-uTrackOrigin)/uTrackInfo.x;
        vec2 trail=labTrail(trailUV)*(1.-rock);
        if(max(trail.x,trail.y)>.01){
          float ds=uTrackInfo.y;
          vec2 a=labTrail(trailUV-vec2(ds,0.)),b=labTrail(trailUV+vec2(ds,0.));
          vec2 c=labTrail(trailUV-vec2(0.,ds)),d=labTrail(trailUV+vec2(0.,ds));
          lab.slope.xz+=vec2(dot(b-a,vec2(1.,-.58)),dot(d-c,vec2(1.,-.58)))*(1.-rock)*1.17;
          lab.color*=1.-trail.x*${zone === 'snow' ? 'vec3(.53,.29,.10)' : 'vec3(.29,.35,.47)'}+trail.y*.49;
          lab.orm.g=mix(lab.orm.g,${zone === 'snow' ? '.33' : '.49'},trail.x*.61);
          lab.orm.r*=1.-trail.x*.34;
        }
      ` : ''}
      diffuseColor.rgb*=lab.color;
      ${foliage ? `
        float edge=abs(vMapUv.x-.5)*2.;
        float needles=.78+.19*sin(vMapUv.y*86.4+edge*4.7)+.061*cos(vMapUv.y*51.2);
        diffuseColor.a*=1.-smoothstep(needles-.12,needles,edge);
      ` : ''}
    `).replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(roughness*lab.orm.g,.24,.93);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=metalness*lab.orm.b;')
      .replace('#include <normal_fragment_maps>', triplanar ? `
        vec3 labSlope=lab.slope-labN*dot(lab.slope,labN);
        normal=normalize(mat3(viewMatrix)*normalize(labN+labSlope*${worldGround ? '.81' : '1.05'}));
      ` : 'normal=normalize(tbn*vec3(lab.slope.xy*normalScale,1.));')
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>', `
      float labDirect=0.;
      float labCloud=labSunMask(vLabWorld);
      ${T.ShaderChunk.lights_fragment_begin
        .replace('getDirectionalLightInfo( directionalLight, directLight );',
          'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= labCloud;')
        .replace('vDirectionalShadowCoord[ i ] ) : 1.0;\n\t\t#endif',
          'vDirectionalShadowCoord[ i ] ) : 1.0;\n\t\t#endif\n\t\tlabDirect=max(labDirect,max(directLight.color.r,max(directLight.color.g,directLight.color.b)));')}
    `).replace('#include <aomap_fragment>', `
      float labAO=clamp(lab.orm.r*(1.-vLabBlend.y*.73),.19,1.);
      reflectedLight.indirectDiffuse*=labAO;
      #if defined(USE_ENVMAP) && defined(STANDARD)
        reflectedLight.indirectSpecular*=computeSpecularOcclusion(saturate(dot(geometryNormal,geometryViewDir)),labAO,material.roughness);
      #endif
    `).replace('#include <opaque_fragment>', `
      vec3 eye=normalize(cameraPosition-vLabWorld);
      ${sparkle ? `
        vec3 worldN=transformDirectionByInverseViewMatrix(normal,viewMatrix);
        vec2 cell=floor(labP.xz*${sparkle === 'snow' ? '66.' : '101.'});
        vec2 spread=vec2(labHash(cell+18.31),labHash(cell-7.71))-.5;
        vec3 grain=normalize(worldN+vec3(spread.x,0.,spread.y)*1.18);
        float glint=pow(max(dot(grain,normalize(uLabSun+eye)),0.),87.)*step(${sparkle === 'snow' ? '.924' : '.965'},labHash(cell+59.));
        float resolve=1.-smoothstep(.019,.122,max(length(dFdx(labP)),length(dFdy(labP))));
        outgoingLight+=${sparkle === 'snow' ? 'vec3(.79,1.08,1.57)' : 'vec3(2.24,1.56,.70)'} *
          glint*resolve*min(1.,labDirect*.76)*(1.-rock)*(1.+1.1*pow(1.-max(dot(eye,labN),0.),3.));
        ${sparkle === 'snow' ? 'outgoingLight+=vec3(.046,.091,.17)*pow(1.-abs(dot(labN,eye)),2.7)*max(dot(eye,-uLabSun),0.)*labCloud*(1.-rock);' : ''}
      ` : ''}
      ${refracts ? `
        #if defined(USE_ENVMAP) && defined(ENVMAP_TYPE_CUBE_UV)
          vec3 iceN=transformDirectionByInverseViewMatrix(normal,viewMatrix);
          vec3 through=textureCubeUV(envMap,refract(-eye,iceN,.748),.19+lab.orm.g*.25).rgb*vec3(.19,.40,.66);
          float rim=pow(1.-abs(dot(iceN,eye)),4.2);
          outgoingLight=mix(outgoingLight,through,(1.-rim)*.29)+through*rim*.68;
        #endif
      ` : ''}
      ${foliage || transmission ? `
        float rear=pow(max(dot(eye,-uLabSun),0.),2.)*(.39+.61*abs(dot(labN,uLabSun)));
        outgoingLight+=diffuseColor.rgb*vec3(1.43,1.09,.55)*rear*labCloud*${transmission?.toFixed(3) ?? '.47'};
      ` : ''}
      ${worldGround || triplanar ? `
        float haze=1.-exp(-labDistance*${zone === 'desert' ? '.0091' : '.0041'}*exp(-abs(labP.y-cameraPosition.y*.42)*.046));
        outgoingLight=mix(outgoingLight,uLabHaze,haze*${zone === 'desert' ? '.38' : '.22'});
      ` : ''}
      #include <opaque_fragment>
    `)
  }
}
