import * as T from 'three'
import { clamp } from '../core/config'
import { cloudShader, cloudSun, cloudUniforms } from '../world/clouds'

export const sunOffset = new T.Vector3(-36, 29, 19)
export const sunDirection = sunOffset.clone().normalize()
export const foregroundFade = {
  anchor: { value: new T.Vector3() },
  strength: { value: 0 },
}
const crowns: { x: number; z: number; rx: number; rz: number }[] = []
export function resetCanopies() {
  crowns.length = 0
}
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
    if (d < 1.4) sun *= 0.49 + 0.51 * smooth(0.45, 1.4, d)
  }
  return sun
}

// Stable hardware PCF taps keep penumbras smooth while the camera moves.
const pcfTaps = /shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0, 5,[\s\S]*?\) \* 0\.2;/
function shadowFilter(receiverPlane: boolean) {
  const taps = Array.from({ length: 8 }, (_, i) => {
    const offset = `vogelDiskSample(${i},8,.23)*radius`
    const depth = receiverPlane ? `shadowCoord.z+dot(depthSlope,${offset})` : 'shadowCoord.z'
    return `texture(shadowMap,vec3(shadowCoord.xy+${offset},${depth}))`
  })
  const slope = receiverPlane ? `
    // Keep each tap on the receiver's plane. Hardware PCF then needs bias
    // only for interpolation within one texel, even on a glancing wall.
    vec3 dx=dFdx(shadowCoord.xyz), dy=dFdy(shadowCoord.xyz);
    float area=dx.x*dy.y-dx.y*dy.x;
    vec2 depthSlope=vec2(0.);
    if (abs(area)>1.e-12) {
      depthSlope=clamp(vec2(dy.y*dx.z-dx.y*dy.z,dx.x*dy.z-dy.x*dx.z)/area,-2.,2.);
    }
    float interpolationBias=.86*dot(texelSize,abs(depthSlope));
    #ifdef USE_REVERSED_DEPTH_BUFFER
      shadowCoord.z+=interpolationBias;
    #else
      shadowCoord.z-=interpolationBias;
    #endif
  ` : ''
  return T.ShaderChunk.shadowmap_pars_fragment.replace(pcfTaps,
    slope + 'shadow = (' + taps.join(' + ') + `) * 0.125;
      // Let local occlusion join the unshadowed distant valley gradually.
      vec2 margin = min(shadowCoord.xy, vec2(1.) - shadowCoord.xy);
      shadow = mix(1., shadow, smoothstep(.008,.13,min(margin.x,margin.y)));`)
}
const shadowChunk = shadowFilter(false)
const landscapeShadows = shadowFilter(true)
const directSun = T.ShaderChunk.lights_fragment_begin.replace(
  'getDirectionalLightInfo( directionalLight, directLight );',
  'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= sunAtPoint;',
)
const skyGradient = `
vec3 meadowSkyBase(vec3 direction, vec3 sun) {
  float altitude = pow(max(0., direction.y), .52);
  vec3 sky = mix(vec3(.58,.735,.839), vec3(.085,.270,.51), altitude);
  float facing = pow(max(0.,dot(direction,sun)), 22.);
  return sky + vec3(.23,.116,.047) * facing;
}
`

type Style = 'surface' | 'terrain' | 'grass' | 'actor' | 'distant' | 'steel' | 'scenery' | 'canopy' | 'enemy' | 'enemy-stone'

const injected = new WeakSet<T.Material>()
export function daylight(mat: T.Material, style: Style = 'surface', hit = { value: 0 }, stance = { value: 0 }) {
  if (injected.has(mat)) return
  injected.add(mat)
  const cacheKey = mat.customProgramCacheKey()
  const previous = mat.onBeforeCompile.bind(mat)
  const enemy = style === 'enemy' || style === 'enemy-stone'
  const finishAtlas = enemy && mat.userData.enemyFinishAtlas === true
  mat.onBeforeCompile = (s, renderer) => {
    previous(s, renderer)
    Object.assign(s.uniforms, cloudUniforms)
    s.uniforms.sunAxis = { value: sunDirection }
    const takesVeil = style === 'terrain' || style === 'scenery' || style === 'canopy'
    if (takesVeil) {
      s.uniforms.fadeAnchor = foregroundFade.anchor
      s.uniforms.fadeAmount = foregroundFade.strength
    }
    if (enemy) {
      s.uniforms.enemyHit = hit
      s.uniforms.enemyStance = stance
    }

    s.vertexShader =
      'varying vec3 fieldPos;\n' +
      (style === 'grass' ? 'varying float grassTip;\n' : '') +
      s.vertexShader
    // project_vertex follows skinning_vertex and displacementmap_vertex in Three.
    // The world-space light field must follow the posed surface in every pass.
    s.vertexShader = s.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec4 fieldVertex = vec4(transformed, 1.);
      #ifdef USE_BATCHING
        fieldVertex = batchingMatrix * fieldVertex;
      #endif
      #ifdef USE_INSTANCING
        fieldVertex = instanceMatrix * fieldVertex;
      #endif
      fieldPos = (modelMatrix * fieldVertex).xyz;` +
        (style === 'grass' ? 'grassTip=bend;' : ''),
    )
    s.fragmentShader =
      'varying vec3 fieldPos; uniform vec3 sunAxis;\n' + cloudShader +
      (style === 'terrain' ? skyGradient : '') +
      (takesVeil ? 'uniform vec3 fadeAnchor; uniform float fadeAmount;\n' : '') +
      (style === 'grass' ? 'varying float grassTip;\n' : '') +
      (enemy ? 'uniform float enemyHit; uniform float enemyStance;\n' : '') +
      s.fragmentShader
    if (finishAtlas)
      s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef USE_ROUGHNESSMAP
          vec3 worldRockNormal = transformNormalByInverseViewMatrix(vNormal,viewMatrix);
          float growth = texelRoughness.a * smoothstep(.04,.71,worldRockNormal.y);
          diffuseColor.rgb = mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.51,.72,.27),growth*.83);
          roughnessFactor = mix(roughnessFactor,.98,growth*.62);
        #endif`)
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
    const steelReflection = style === 'steel' ? `
      vec3 steelLuminance = vec3(.2126,.7152,.0722);
      float steelSky = dot(reflectedLight.indirectSpecular, steelLuminance);
      float steelSun = dot(reflectedLight.directSpecular, steelLuminance);
      reflectedLight.indirectSpecular = mix(vec3(steelSky), reflectedLight.indirectSpecular, .26);
      reflectedLight.directSpecular /= 1. + .26 * steelSun;` : ''
    s.fragmentShader = s.fragmentShader
      .replace('#include <shadowmap_pars_fragment>', style === 'terrain' ? landscapeShadows : shadowChunk)
      .replace(
        '#include <lights_fragment_begin>',
        'float sunAtPoint = cloudLight(fieldPos.xz - fieldPos.y * sunAxis.xz / sunAxis.y);\n' + directSun,
      )
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + steelReflection)
    const conceal = takesVeil ? `
      {
        vec3 relay=fadeAnchor-cameraPosition;
        vec3 ray=fieldPos-cameraPosition;
        float along=dot(ray,relay)/max(.01,dot(relay,relay));
        float distanceToRay=length(ray-relay*along);
        float curtain=(1.-smoothstep(.31,.91,distanceToRay)) *
            smoothstep(.04,.28,along)*(1.-smoothstep(.86,.995,along))*fadeAmount;
        ${style === 'canopy' ? 'curtain=max(curtain,1.-smoothstep(1.05,2.8,length(ray)));' : ''}
        float threshold=fract(dot(gl_FragCoord.xy,vec2(.75487766,.56984029)));
        if(curtain>threshold) discard;
      }
    ` : ''
    const accent =
      style === 'grass'
        ? `
      #if NUM_DIR_LIGHTS > 0
        float back = smoothstep(.10,.90,dot(normalize(fieldPos-cameraPosition),sunAxis));
        float leafSun = clamp(directLight.color.r / max(.01,directionalLights[0].color.r),0.,1.);
        float tip = smoothstep(.30,.95,grassTip);
        outgoingLight *= mix(.88,1.,smoothstep(0.,.52,grassTip));
        outgoingLight += diffuseColor.rgb * vec3(.61,.41,.18) * tip * back * leafSun;
      #endif`
        : style === 'canopy'
          ? `
      vec3 toEye=normalize(cameraPosition-fieldPos);
      float back=smoothstep(.12,.94,dot(toEye,-sunAxis));
      float edge=pow(1.-max(dot(normal,normalize(vViewPosition)),0.),2.);
      outgoingLight+=diffuseColor.rgb*vec3(.29,.20,.085)*back*edge*sunAtPoint;`
        : style === 'actor' || enemy
          ? `
      vec3 keyView=normalize(mat3(viewMatrix)*sunAxis);
      float fresnel=pow(1.-max(dot(normal,normalize(vViewPosition)),0.),3.);
      float rim=fresnel*smoothstep(-.13,.67,dot(normal,keyView))*sunAtPoint;
      outgoingLight+=mix(${enemy ? 'vec3(.21,.126,.050)' : 'vec3(.058,.077,.089)'},vec3(.78,.70,.52),metalnessFactor)*rim;` +
        (enemy ? `
      float warmEdge = fresnel * smoothstep(-.43,.52,dot(normal,keyView));
      // Keep a broad local-colour midtone in shadow and separate it from the
      // cool terminator. Bright grazing light is confined to the outer edge.
      float band=smoothstep(-.22,.08,dot(normal,keyView));
      vec3 clothLight=diffuseColor.rgb*mix(vec3(.45,.52,.69),vec3(1.30,1.17,1.02),band);
      outgoingLight=mix(outgoingLight,clothLight,.36*(1.-metalnessFactor));
      outgoingLight += vec3(.67,.46,.20)*warmEdge*warmEdge*.32;
      outgoingLight += vec3(.61,.16,.03)*fresnel*enemyStance;
      outgoingLight += (vec3(.32,.22,.11)+outgoingLight*.63)*enemyHit;` : '')
          : ''
    s.fragmentShader = s.fragmentShader.replace(
      '#include <opaque_fragment>',
      accent +
        conceal + `
      float distanceToEye = distance(cameraPosition,fieldPos);
      float rayLength = max(0., distanceToEye - 50.) * smoothstep(50.,96.,distanceToEye);
      float eyeH = max(0.,cameraPosition.y - 1.5);
      float farH = max(0.,fieldPos.y - 1.5);
      float vertical = (farH-eyeH)*.067;
      float valley = abs(vertical)>.01
        ? (exp(-eyeH*.067)-exp(-farH*.067))/vertical
        : exp(-eyeH*.067);
      float basin = exp(-farH*.067) * smoothstep(48.,165.,rayLength);
      float lowAir = clamp(valley*.54 + basin*.55, 0., 1.);
      float fogAmount = 1. - exp(-rayLength*(.00155 + .00225*lowAir));
      vec3 air = mix(vec3(.30,.495,.689), vec3(.59,.727,.813), lowAir);
      outgoingLight = mix(outgoingLight,air,fogAmount);
      ${style === 'terrain' ? `
        vec3 sight=normalize(fieldPos-cameraPosition);
        vec3 horizon=meadowSkyBase(sight,sunAxis);
        float rimMist=smoothstep(192.,305.,length(fieldPos.xz))*
          smoothstep(150.,318.,rayLength)*(1.-step(.5,terrainShape.z));
        outgoingLight=mix(outgoingLight,horizon,rimMist);
      ` : ''}
      #include <opaque_fragment>`,
    )
  }
  mat.customProgramCacheKey = () => 'meadow-cinema-' + style + (finishAtlas ? '/finish-atlas/' : '/') + cacheKey
  mat.needsUpdate = true
}
