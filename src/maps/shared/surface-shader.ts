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
  worldGround?: boolean
  foliage?: boolean
  weather?: boolean
  frost?: boolean
  ice?: boolean
  transmission?: number
  tracks?: Tracks
  vortex?: T.Vector3
  stone?: { color: string; roughness: number }
}
const soil: Record<MapId, string> = { shrine: '#697a58', desert: '#c49770', snow: '#d2e1f1' }

export function shadeSurface(material: T.MeshStandardMaterial, air: Atmosphere, settings: SurfaceSettings) {
  const { zone } = air
  const { worldGround, foliage, weather, frost, ice, transmission, tracks, vortex, stone } = settings
  material.customProgramCacheKey = () => [
    zone, +!!worldGround, +!!foliage, +!!weather, +!!frost, +!!ice, transmission, +!!tracks, +!!vortex, +!!stone,
  ].join('/')
  material.onBeforeCompile = shader => {
    shader.uniforms.uLabClock = air.clock
    shader.uniforms.uLabSun = { value: air.sun }
    shader.uniforms.uLabHaze = { value: air.haze }
    if (weather) shader.uniforms.uLabWeather = { value: new T.Color(soil[zone]) }
    if (stone) {
      shader.uniforms.uLabStone = { value: new T.Color(stone.color) }
      shader.uniforms.uLabStoneRoughness = { value: stone.roughness }
    }
    if (vortex) shader.uniforms.uLabVortex = { value: vortex }
    tracks?.apply(shader)
    const varyings = `
      varying vec3 vLabWorld;
      varying vec2 vLabBlend;
      ${foliage ? 'varying vec2 vLabLeaf;' : ''}
    `
    shader.vertexShader = varyings + 'attribute vec2 labBlend;\n' + shader.vertexShader
      .replace('#include <project_vertex>', `
        vec4 labPosition = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          labPosition = instanceMatrix * labPosition;
        #endif
        vLabWorld = (modelMatrix * labPosition).xyz;
        vLabBlend = labBlend;
        ${foliage ? 'vLabLeaf = uv;' : ''}
        #include <project_vertex>
      `)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      ${varyings}
      uniform vec3 uLabSun, uLabHaze;
      uniform float uLabClock;
      ${weather ? 'uniform vec3 uLabWeather;' : ''}
      ${stone ? 'uniform vec3 uLabStone; uniform float uLabStoneRoughness;' : ''}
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
        vec2 drift=p.xz*${zone === 'shrine' ? '.027' : '.019'}+vec2(-.012,.006)*uLabClock;
        float cloud=smoothstep(.34,.74,labNoise(drift)*.77+labNoise(drift*1.93+13.41)*.23);
        return 1.-cloud*${zone === 'shrine' ? '.28' : '.23'};
      }
      ${tracks ? `
        uniform sampler2D uTrackTex;
        uniform vec2 uTrackOrigin;
        uniform vec3 uTrackInfo;
        uniform float uTrackTime;
        vec2 labTrail(vec2 uv) {
          if(max(abs(uv.x-.5),abs(uv.y-.5))>=.499)return vec2(0.);
          vec4 data=texture2D(uTrackTex,uv);
          if(max(data.r,data.a)<.004)return vec2(0.);
          vec2 exact=(floor(uv/uTrackInfo.y)+.5)*uTrackInfo.y;
          vec2 when=floor(texture2D(uTrackTex,exact).gb*255.+.5);
          float age=mod(uTrackTime*4.-dot(when,vec2(1.,256.))+65536.5,65536.)*.25;
          return data.ra*(1.-smoothstep(uTrackInfo.z*.28,uTrackInfo.z,age));
        }
      ` : ''}
    `).replace('#include <lights_pars_begin>', T.ShaderChunk.lights_pars_begin.replace(
      'max( pow( lightDistance, decayExponent ), 0.01 )', 'max( pow( lightDistance, decayExponent ) + 0.14, 0.01 )'
    )).replace('#include <map_fragment>', `
      #include <map_fragment>
      vec3 labP = vLabWorld;
      vec3 labN = transformNormalByInverseViewMatrix(normalize(vNormal),viewMatrix);
      float up = clamp(labN.y,0.,1.);
      float rock = 0.;
      ${worldGround && zone === 'desert' ? `
        float dune = sin(labP.z*.31-labP.x*.17+.76*sin(labP.x*.075));
        diffuseColor.rgb *= .955 + .045*dune;
      ` : ''}
      ${stone ? `
        rock=1.-smoothstep(.44,.76,up + smoothstep(17.,65.,labP.y)*${zone === 'snow' ? '.11' : '.04'});
        diffuseColor.rgb=mix(diffuseColor.rgb,uLabStone*(.91+.19*up),rock);
      ` : ''}
      ${weather ? `
        float bed=smoothstep(.08,.67,vLabBlend.x);
        float top=smoothstep(.47,.97,up);
        float cover=max(bed*.53,top*${frost ? '.54' : '.16'});
        diffuseColor.rgb=mix(diffuseColor.rgb,uLabWeather,cover);
      ` : ''}
      ${vortex ? `
        vec2 core=(labP.xz-uLabVortex.xy)/uLabVortex.z;
        float r=length(core);
        float twist=sin(atan(core.y,core.x)*3.+r*13.+uLabClock*2.1);
        float tongue=(1.-smoothstep(.48,1.14,r))*(.28+.10*twist*smoothstep(0.,.22,r));
        diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.63,.49,.43),tongue);
      ` : ''}
      ${tracks ? `
        vec2 trail=labTrail((labP.xz-uTrackOrigin)/uTrackInfo.x)*(1.-rock);
        diffuseColor.rgb*=1.-trail.x*${zone === 'snow' ? 'vec3(.44,.26,.12)' : 'vec3(.25,.34,.42)'}+trail.y*.28;
      ` : ''}
      ${foliage ? `
        float edge=abs(vLabLeaf.x-.5)*2.;
        float taper=.83-.24*smoothstep(.58,1.,vLabLeaf.y);
        diffuseColor.a*=1.-smoothstep(taper-.14,taper,edge);
      ` : ''}
    `).replace('#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      ${stone ? 'roughnessFactor=mix(roughnessFactor,uLabStoneRoughness,rock);' : ''}
      ${tracks ? `roughnessFactor=mix(roughnessFactor,${zone === 'snow' ? '.56' : '.70'},trail.x*.55);` : ''}
    `)
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>', `
      float labCloud=labSunMask(vLabWorld);
      ${T.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );',
        'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= labCloud;')}
    `).replace('#include <aomap_fragment>', `
      #include <aomap_fragment>
      float labAO=1.-clamp(vLabBlend.y,0.,1.)*.48;
      reflectedLight.indirectDiffuse*=labAO;
      #if defined(USE_ENVMAP) && defined(STANDARD)
        reflectedLight.indirectSpecular*=computeSpecularOcclusion(saturate(dot(geometryNormal,geometryViewDir)),labAO,material.roughness);
      #endif
    `).replace('#include <opaque_fragment>', `
      vec3 eye=normalize(cameraPosition-vLabWorld);
      ${ice ? `
        #if defined(USE_ENVMAP) && defined(ENVMAP_TYPE_CUBE_UV)
          vec3 through=textureCubeUV(envMap,refract(-eye,labN,.75),.46).rgb*vec3(.31,.49,.67);
          float rim=pow(1.-abs(dot(labN,eye)),3.);
          outgoingLight=mix(outgoingLight,through,.13)+through*rim*.12;
        #endif
      ` : ''}
      ${foliage || transmission ? `
        float rear=smoothstep(.1,.95,dot(eye,-uLabSun))*(.55+.45*abs(dot(labN,uLabSun)));
        outgoingLight+=diffuseColor.rgb*vec3(1.12,.91,.55)*rear*labCloud*${transmission?.toFixed(3) ?? '.24'};
      ` : ''}
      ${worldGround ? `
        float distanceToEye=distance(cameraPosition,labP);
        float lowAir=exp(-abs(labP.y-cameraPosition.y*.42)*.046);
        float haze=1.-exp(-max(0.,distanceToEye-24.)*${zone === 'desert' ? '.008' : '.005'}*lowAir);
        outgoingLight=mix(outgoingLight,uLabHaze,haze*${zone === 'desert' ? '.34' : '.20'});
      ` : ''}
      #include <opaque_fragment>
    `)
  }
}
