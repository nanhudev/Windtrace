import * as T from 'three'
import { clamp } from '../core/config'
import { cloudShader, cloudSun, cloudUniforms } from '../world/clouds'

export const sunOffset = new T.Vector3(-36, 15.5, 19)
export const sunDirection = sunOffset.clone().normalize()
export const foregroundFade = {
  anchor: { value: new T.Vector3() },
  strength: { value: 0 },
}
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
  let sun = cloudSun(x, z)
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

type Style = 'surface' | 'grass' | 'actor' | 'distant' | 'steel' | 'scenery' | 'stone' | 'enemy' | 'enemy-stone'

const injected = new WeakSet<T.Material>()
export function daylight(mat: T.Material, style: Style = 'surface', hit = { value: 0 }) {
  if (injected.has(mat)) return
  injected.add(mat)
  const cacheKey = mat.customProgramCacheKey()
  const previous = mat.onBeforeCompile.bind(mat)
  const enemy = style === 'enemy' || style === 'enemy-stone'
  mat.onBeforeCompile = (s, renderer) => {
    previous(s, renderer)
    Object.assign(s.uniforms, cloudUniforms)
    s.uniforms.sunAxis = { value: sunDirection }
    const takesVeil = style === 'stone' || style === 'scenery'
    if (takesVeil) {
      s.uniforms.fadeAnchor = foregroundFade.anchor
      s.uniforms.fadeAmount = foregroundFade.strength
    }
    if (enemy) s.uniforms.enemyHit = hit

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
      'varying vec3 fieldPos; uniform vec3 sunAxis;\n' + cloudShader +
      (takesVeil ? 'uniform vec3 fadeAnchor; uniform float fadeAmount;\n' : '') +
      (style === 'grass' ? 'varying float grassTip;\n' : '') +
      (enemy ? 'uniform float enemyHit;\n' : '') +
      s.fragmentShader
    if (style === 'enemy-stone')
      s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 rockNormal = normalize((vec4(normal, 0.) * viewMatrix).xyz);
        float stoneGrowing = smoothstep(.34, .90, rockNormal.y) * smoothstep(.32,.84,cloudLight(fieldPos.xz*6.));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.58,.79,.39), stoneGrowing * .63);
        roughnessFactor = mix(roughnessFactor, .96, stoneGrowing);`)
    if (style === 'grass') {
      s.fragmentShader = s.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        T.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'),
      )
    }
    if (style === 'stone') {
      s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec3 worldNormal = inverseTransformDirection(normalize(vNormal), viewMatrix);
      float stain = sin(fieldPos.x*1.42 + sin(fieldPos.z*.83)*2.6)
        * sin(fieldPos.z*1.39 + cos(fieldPos.y*2.51)) + .22*sin(fieldPos.x*6.2 - fieldPos.z*4.1);
      float moss = smoothstep(.08,.76,stain) * smoothstep(.40,.94,worldNormal.y);
      float stoneBed = sin(fieldPos.y*17. + fieldPos.x*.62 + fieldPos.z*1.1 + stain*1.6);
      diffuseColor.rgb *= .94 + .06*stoneBed;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.105,.163,.061) * (1. + stain*.29), moss*.65);
      `).replace('#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.98,moss*.72);')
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
    const conceal = takesVeil ? `
      if (fadeAmount>.005) {
        vec3 relay=fadeAnchor-cameraPosition;
        vec3 ray=fieldPos-cameraPosition;
        float along=dot(ray,relay)/max(.01,dot(relay,relay));
        float distanceToRay=length(ray-relay*along);
        float curtain=(1.-smoothstep(.31,.91,distanceToRay)) *
            smoothstep(.04,.28,along)*(1.-smoothstep(.86,.995,along))*fadeAmount;
        float threshold=fract(dot(gl_FragCoord.xy,vec2(.75487766,.56984029)));
        if(curtain>threshold) discard;
      }
    ` : ''
    const accent =
      style === 'grass'
        ? `
      #if NUM_DIR_LIGHTS > 0
        float back = pow(max(dot(normalize(cameraPosition-fieldPos), -sunAxis),0.), 1.65);
        float leafSun = clamp(directLight.color.r / max(.01,directionalLights[0].color.r),0.,1.);
        float tip = smoothstep(.30,.95,grassTip);
        outgoingLight *= mix(.70,1.,smoothstep(0.,.48,grassTip));
        outgoingLight += diffuseColor.rgb * vec3(1.42,.91,.32) * tip * back * leafSun;
      #endif`
        : style === 'actor' || enemy
          ? `
      vec3 keyView=normalize(mat3(viewMatrix)*sunAxis);
      float fresnel=pow(1.-max(dot(normal,normalize(vViewPosition)),0.),3.);
      float rim=fresnel*smoothstep(-.13,.67,dot(normal,keyView))*sunAtPoint;
      outgoingLight+=mix(vec3(.21,.126,.050),vec3(.78,.70,.52),metalnessFactor)*rim;` +
        (enemy ? `
      float warmEdge = fresnel * smoothstep(-.43,.52,dot(normal,keyView));
      outgoingLight += vec3(.65,.35,.12)*warmEdge*.30;
      outgoingLight = mix(outgoingLight, vec3(1.55,1.43,1.20), .79*enemyHit);` : '')
          : ''
    s.fragmentShader = s.fragmentShader.replace(
      '#include <opaque_fragment>',
      accent +
        conceal + `
      float rayLength=max(0.,distance(cameraPosition,fieldPos)-15.);
      float eyeH=max(0.,cameraPosition.y-1.4);
      float farH=max(0.,fieldPos.y-1.4);
      float vertical=(farH-eyeH)*.16;
      float valley=abs(vertical)>.01
        ? (exp(-eyeH*.16)-exp(-farH*.16))/vertical
        : exp(-eyeH*.16);
      float basin=exp(-farH*.105)*smoothstep(23.,112.,rayLength);
      float heightMix=clamp(valley*.7+basin*.6,0.,1.);
      float fogAmount=1.-exp(-rayLength*(.00195+.0108*heightMix));
      vec3 air=mix(vec3(.171,.281,.354),vec3(.365,.432,.404),heightMix);
      outgoingLight=mix(outgoingLight,air,min(.88,fogAmount));
      #include <opaque_fragment>`,
    )
  }
  mat.customProgramCacheKey = () => 'meadow-cinema-' + style + cacheKey
  mat.needsUpdate = true
}
