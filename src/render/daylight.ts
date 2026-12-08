import * as T from 'three'
import { clamp } from '../core/config'

export const sunOffset = new T.Vector3(-36, 15.5, 19)
export const sunDirection = sunOffset.clone().normalize()
export const daylightTime = { value: 0 }
const crowns: { x: number; z: number; rx: number; rz: number }[] = []
export function canopy(x: number, z: number, scale: number) {
  crowns.push({
    x: x - (4.1 * scale * sunOffset.x) / sunOffset.y,
    z: z - (4.1 * scale * sunOffset.z) / sunOffset.y,
    rx: 3.25 * scale,
    rz: 2.7 * scale,
  })
}
const smooth = (lo: number, hi: number, value: number) => {
  const t = clamp((value - lo) / (hi - lo), 0, 1)
  return t * t * (3 - 2 * t)
}
export function groundSun(x: number, z: number) {
  const t = daylightTime.value
  const u = x * 0.063 + t * 0.067,
    v = z * 0.083 + t * 0.033
  const field =
    Math.sin(u + 0.69 * Math.sin(v * 0.83)) +
    0.58 * Math.sin(v + 0.7 * u) +
    0.24 * Math.sin(2.29 * u - 0.73 * v)
  let sun = 0.62 + 0.38 * smooth(-0.47, 0.68, field)
  for (const crown of crowns) {
    const d = ((x - crown.x) / crown.rx) ** 2 + ((z - crown.z) / crown.rz) ** 2
    if (d < 1.4) sun *= 0.34 + 0.66 * smooth(0.45, 1.4, d)
  }
  return sun
}

// The fixed terrain shadow map uses an eight-tap, rotated hardware PCF filter.
const shadowChunk = T.ShaderChunk.shadowmap_pars_fragment.replace(
  /shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0, 5,[\s\S]*?\) \* 0\.2;/,
  'shadow = (' +
    Array.from(
      { length: 8 },
      (_, i) =>
        'texture(shadowMap, vec3(shadowCoord.xy + vogelDiskSample(' +
        i +
        ',8,phi)*radius, shadowCoord.z))',
    ).join(' + ') +
    ') * 0.125;',
)
const directSun = T.ShaderChunk.lights_fragment_begin.replace(
  'getDirectionalLightInfo( directionalLight, directLight );',
  'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= sunAtPoint;',
)

type Style = 'surface' | 'grass' | 'actor' | 'distant' | 'steel' | 'stone'
const injected = new WeakSet<T.Material>()
export function daylight(mat: T.Material, style: Style = 'surface') {
  if (injected.has(mat)) return
  injected.add(mat)
  const cacheKey = mat.customProgramCacheKey()
  const previous = mat.onBeforeCompile.bind(mat)
  mat.onBeforeCompile = (s, renderer) => {
    previous(s, renderer)
    s.uniforms.skyClock = daylightTime
    s.uniforms.sunAxis = { value: sunDirection }
    s.vertexShader =
      'varying vec3 fieldPos;\n' +
      (style === 'grass' ? 'varying float grassTip;\n' : '') +
      s.vertexShader
    s.vertexShader = s.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec4 fieldVertex = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        fieldVertex = instanceMatrix * fieldVertex;
      #endif
      fieldPos = (modelMatrix * fieldVertex).xyz;` +
        (style === 'grass' ? 'grassTip=bend;' : ''),
    )
    s.fragmentShader =
      `varying vec3 fieldPos;
uniform float skyClock;
uniform vec3 sunAxis;
float cloudLight(vec2 p) {
  vec2 q=p*vec2(.063,.083)+skyClock*vec2(.067,.033);
  float n=sin(q.x+.69*sin(q.y*.83))+.58*sin(q.y+.7*q.x)+.24*sin(2.29*q.x-.73*q.y);
  return mix(.62,1.,smoothstep(-.47,.68,n));
}
` +
      (style === 'grass' ? 'varying float grassTip;\n' : '') +
      s.fragmentShader
    if (style === 'grass') {
      s.fragmentShader = s.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        T.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'),
      )
    }
    if (style === 'stone') {
      s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float stain = sin(fieldPos.x*1.05 + sin(fieldPos.z*.77)*2.4)
        * sin(fieldPos.z*1.31 + cos(fieldPos.y*2.76)) + .25*sin(fieldPos.x*6.2 - fieldPos.z*4.1);
      float fleck = smoothstep(.16, .76, stain);
      float up = dot(normalize(vNormal), mat3(viewMatrix)[1]);
      float moss = fleck * (.16 + .30 * smoothstep(.12, .84, up));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.64,.83,.49), moss);
      `)
    }
    const steelReflection = style === 'steel' ? `
      vec3 steelLuminance = vec3(.2126,.7152,.0722);
      float steelSky = dot(reflectedLight.indirectSpecular, steelLuminance);
      float steelSun = dot(reflectedLight.directSpecular, steelLuminance);
      reflectedLight.indirectSpecular = mix(vec3(steelSky), reflectedLight.indirectSpecular, .26);
      reflectedLight.directSpecular /= 1. + .26 * steelSun;` : ''
    s.fragmentShader = s.fragmentShader
      .replace('#include <shadowmap_pars_fragment>', shadowChunk)
      .replace(
        '#include <lights_fragment_begin>',
        'float sunAtPoint = cloudLight(fieldPos.xz - fieldPos.y * sunAxis.xz / sunAxis.y);\n' + directSun,
      )
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + steelReflection)
    const accent =
      style === 'grass'
        ? `
      #if NUM_DIR_LIGHTS > 0
        float leafSun = clamp(directLight.color.r / max(.01, directionalLights[0].color.r), 0., 1.);
        float back = pow(max(dot(normalize(cameraPosition-fieldPos), -sunAxis),0.), 2.0);
        outgoingLight += diffuseColor.rgb * vec3(1.06,.72,.30) * grassTip * back * leafSun;
      #endif`
        : style === 'actor'
          ? `
      vec3 keyView=normalize(mat3(viewMatrix)*sunAxis);
      float fresnel=pow(1.-max(dot(normal,normalize(vViewPosition)),0.),3.);
      float rim=fresnel*smoothstep(-.13,.67,dot(normal,keyView))*sunAtPoint;
      outgoingLight+=mix(vec3(.21,.126,.050),vec3(.78,.70,.52),metalnessFactor)*rim;`
          : ''
    s.fragmentShader = s.fragmentShader.replace(
      '#include <opaque_fragment>',
      accent +
        `
      float rayLength=max(0.,distance(cameraPosition,fieldPos)-22.);
      float meanHeight=max(0.,(fieldPos.y+cameraPosition.y)*.5);
      float low=exp(-meanHeight*.13);
      float fogAmount=1.-exp(-rayLength*(.0026+.0042*low));
      vec3 air=mix(vec3(.19,.31,.385), vec3(.35,.378,.30), low);
      outgoingLight=mix(outgoingLight,air,min(.83,fogAmount));
      #include <opaque_fragment>`,
    )
  }
  mat.customProgramCacheKey = () => 'meadow-afternoon-4-' + style + cacheKey
  mat.needsUpdate = true
}
