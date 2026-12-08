import * as T from 'three'
import type { Materials, Surface } from './materials'
import type { Tracks } from './tracks'

export interface GroundLook {
  surface: Surface
  tile: number
  stone?: Surface
  sparkle?: 'sand' | 'snow'
  tracks?: Tracks
  vortex?: T.Vector3
}

export function groundMaterial(materials: Materials, look: GroundLook, sun: T.Vector3, clock: { value: number }) {
  const m = materials.surface(look.surface, { vertexColors: true })
  const stone = look.stone && materials.surface(look.stone)
  m.customProgramCacheKey = () => [look.surface, look.tile, look.stone, look.sparkle, !!look.tracks, !!look.vortex].join('/')
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uLabSun = { value: sun }
    shader.uniforms.uLabClock = clock
    if (stone) {
      shader.uniforms.uStone = { value: stone.map }
      shader.uniforms.uStoneNormal = { value: stone.normalMap }
      shader.uniforms.uStoneRough = { value: stone.roughnessMap }
    }
    if (look.vortex) shader.uniforms.uVortex = { value: look.vortex }
    look.tracks?.apply(shader)
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `
      #include <common>
      varying vec3 vLabWorld;
      varying vec3 vLabGroundNormal;
    `).replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vLabWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      vLabGroundNormal = normalize(mat3(modelMatrix) * normal);
    `)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      varying vec3 vLabWorld;
      varying vec3 vLabGroundNormal;
      uniform vec3 uLabSun;
      uniform float uLabClock;
      float labHash(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }
      ${stone ? 'uniform sampler2D uStone, uStoneNormal, uStoneRough;' : ''}
      ${look.vortex ? 'uniform vec3 uVortex;' : ''}
      ${look.tracks ? `
        uniform sampler2D uTrackTex;
        uniform vec2 uTrackOrigin;
        uniform vec3 uTrackInfo;
        uniform float uTrackTime;
        vec2 sampleTrail(vec2 uv) {
          if(max(abs(uv.x - .5), abs(uv.y - .5)) >= .499) return vec2(0.);
          vec4 value = texture2D(uTrackTex, uv);
          if(max(value.r, value.a) < .004) return vec2(0.);
          vec2 exact = (floor(uv / uTrackInfo.y) + .5) * uTrackInfo.y;
          vec2 when = floor(texture2D(uTrackTex, exact).gb * 255. + .5);
          float age = mod(uTrackTime * 4. - dot(when, vec2(1., 256.)) + 65536.5, 65536.) * .25;
          return value.ra * (1. - smoothstep(uTrackInfo.z * .36, uTrackInfo.z, age));
        }
      ` : ''}
    `).replace('#include <map_fragment>', `
      vec2 xy = vLabWorld.xz;
      vec2 labUv = vec2(xy.x - xy.y * .26, -xy.y - xy.x * .26) / ${look.tile.toFixed(2)};
      float mineral = sin(xy.x * .37 + sin(xy.y * .143)) * cos(xy.y * .24) * .08;
      float rockBlend = ${stone ? '1. - smoothstep(.55 + mineral, .82 + mineral, normalize(vLabGroundNormal).y)' : '0.'};
      vec2 slopeUv = (abs(vLabGroundNormal.x) > abs(vLabGroundNormal.z) ?
        vec2(vLabWorld.z, vLabWorld.y) : vec2(vLabWorld.x, vLabWorld.y)) / 3.8;
      vec3 pigment = texture2D(map, labUv).rgb;
      ${stone ? 'pigment = mix(pigment, texture2D(uStone, slopeUv).rgb * .94, rockBlend);' : ''}
      pigment *= .90 + mineral + .12 * sin(xy.x * .112 + xy.y * .087);
      ${look.vortex ? `
        vec2 toCenter = (xy - uVortex.xy) / uVortex.z;
        float radius = length(toCenter);
        float phase = atan(toCenter.y, toCenter.x) * 4. + radius * 19. + uLabClock * 1.6;
        float vortexMix = (1. - smoothstep(.61, 1.04, radius)) * (.39 + .075 * sin(phase));
        pigment = mix(pigment, pigment * vec3(.53, .29, .22) + vec3(.12, .038, .021), vortexMix * 1.9);
      ` : ''}
      ${look.tracks ? `
        vec2 trailUv = (xy - uTrackOrigin) / uTrackInfo.x;
        vec2 trail = sampleTrail(trailUv) * (1. - rockBlend);
        pigment *= (1. - trail.x * ${look.sparkle === 'snow' ? 'vec3(.40, .24, .09)' : 'vec3(.36, .40, .48)'}) + trail.y * .34;
      ` : ''}
      diffuseColor.rgb *= pigment;
    `).replace('#include <roughnessmap_fragment>', `
      float roughnessFactor = roughness * texture2D(roughnessMap, labUv).g;
      ${stone ? 'roughnessFactor = mix(roughnessFactor, texture2D(uStoneRough, slopeUv).g, rockBlend);' : ''}
    `).replace('#include <normal_fragment_maps>', `
      vec3 surfNormal = texture2D(normalMap, labUv).xyz * 2. - 1.;
      mat3 labBasis = getTangentFrame(-vViewPosition, nonPerturbedNormal, labUv);
      normal = normalize(labBasis * surfNormal);
      ${stone ? `
        vec3 erodedNormal = texture2D(uStoneNormal, slopeUv).xyz * 2. - 1.;
        mat3 rockBasis = getTangentFrame(-vViewPosition, nonPerturbedNormal, slopeUv);
        normal = normalize(mix(normal, normalize(rockBasis * erodedNormal), rockBlend * .76));
      ` : ''}
      ${look.tracks ? `
        float ds = uTrackInfo.y;
        vec2 leftTrail = sampleTrail(trailUv - vec2(ds, 0.));
        vec2 rightTrail = sampleTrail(trailUv + vec2(ds, 0.));
        vec2 backTrail = sampleTrail(trailUv - vec2(0., ds));
        vec2 frontTrail = sampleTrail(trailUv + vec2(0., ds));
        vec2 groove = vec2(dot(rightTrail - leftTrail, vec2(1., -.4)), dot(frontTrail - backTrail, vec2(1., -.4)));
        normal = normalize(normal + mat3(viewMatrix) * vec3(groove.x, 0., groove.y) * (1. - rockBlend) * .78);
      ` : ''}
    `).replace('#include <opaque_fragment>', `
      ${look.sparkle ? `
        vec3 eye = normalize(cameraPosition - vLabWorld);
        vec3 worldN = transformDirectionByInverseViewMatrix(normal, viewMatrix);
        vec3 halfAngle = normalize(uLabSun + eye);
        vec2 cell = floor(xy * ${look.sparkle === 'sand' ? '77.' : '51.'});
        float seed = labHash(cell);
        vec2 spread = vec2(labHash(cell + 18.7), labHash(cell + 53.1)) - .5;
        vec3 facet = normalize(worldN + vec3(spread.x, 0., spread.y) * .73);
        float crystal = pow(max(0., dot(facet, halfAngle)), 62.) * step(.961, seed);
        float crisp = 1. - smoothstep(.022, .095, max(length(dFdx(xy)), length(dFdy(xy))));
        float direct = min(1., length(reflectedLight.directDiffuse) * 5.);
        outgoingLight += ${look.sparkle === 'snow' ? 'vec3(.67, .92, 1.32)' : 'vec3(1.5, 1., .40)'} *
          crystal * direct * crisp * (1. - rockBlend) * 1.5;
      ` : ''}
      #include <opaque_fragment>
    `)
  }
  return m
}

