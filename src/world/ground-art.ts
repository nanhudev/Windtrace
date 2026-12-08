import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { TUNE } from '../core/config'
import { vistaGrid, height, roadCenter, type GroundContact } from './terrain'
import { altarClearing, grassWaveShader, grassWindTime, meadowColors, meadowFinish, meadowWarmth, roadEnds, roadHalfWidth } from './materials'
import { distantRidges } from './ridges'
import { meadowWind } from './clouds'

function contactMap(contacts: readonly GroundContact[]) {
  const size = 512, extent = TUNE.map.extent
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
  texture.magFilter = T.LinearFilter
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

const linear = (hex: string) => 'vec3(' + new T.Color(hex).toArray().map(n => n.toFixed(5)).join(',') + ')'
const landscapeColor = `
  vec3 slopeNormal = transformNormalByInverseViewMatrix(normalize(vNormal), viewMatrix);
  float up = clamp(slopeNormal.y, 0., 1.);
  float road = 0., rock = 0.;
  vec3 tint = landscapeTint;
  if (terrainShape.z < .5) {
    float z = fieldPos.z;
    float side = sign(terrainShape.x);
    float bites = .51*sin(z*.31 + side*1.7) + .23*cos(z*.72 - side*.91) + .21*sin(z*.105-side);
    float across = abs(terrainShape.x) - bites;
    float shoulder = across - interpolatedWidth;
    float feather = .28 + min(.85, fwidth(across));
    road = (1. - smoothstep(-feather, feather, shoulder))
      * smoothstep(${roadEnds.north.toFixed(1)}, ${(roadEnds.north + roadEnds.fade).toFixed(1)}, z)
      * (1. - smoothstep(${(roadEnds.south - roadEnds.fade).toFixed(1)}, ${roadEnds.south.toFixed(1)}, z));

    vec3 earth = tint;
    if (road > 0.) {
      float clay = .43 + .21*sin(z*.091 + fieldPos.x*.15) + .17*cos(fieldPos.x*.6 - z*.22);
      earth = mix(${linear('#ae9167')}, ${linear('#d4b985')}, clay);
      // Fleeting patches of old flagstones survive in the dirt. A broken edge gives way to ochre turf.
      float surviving = smoothstep(.26,.81, sin(z*.154+.4) + .51*cos(z*.237-.8));
      float course = z*.74 + .20*terrainShape.x + .24*sin(z*.35);
      float row = floor(course);
      vec2 block = abs(fract(vec2(terrainShape.x*.69 + mod(row,2.)*.44 + .19*sin(row*1.51),course))-.5);
      float joint = max(max(block.x*.98,block.y), (block.x+block.y)*.58);
      float stone = (1.-smoothstep(.394,.489,joint)) * surviving
        * (1.-smoothstep(.23,1.65,abs(terrainShape.x+.79*sin(z*.267))));
      // Suppress subpixel mortar as the road recedes toward the horizon.
      stone *= 1. - smoothstep(.28,.64,max(fwidth(course),fwidth(terrainShape.x*.69)));
      earth = mix(earth, ${linear('#a99f87')}*(.95+.07*sin(row*1.51)), stone*.81);
      float verge = smoothstep(-.80,.17,shoulder);
      earth = mix(earth, mix(tint, ${linear('#ab9e66')}, .53), verge*.84);
    }
    rock = 1. - smoothstep(.61, .87, up + .055 * terrainShape.y);
    vec3 ledge = mix(${linear('#858779')}, ${linear('#b1a189')}, up);
    tint = mix(mix(tint, ledge, rock * .87), earth, road);
    float contact = texture2D(groundContacts, fieldPos.xz / (groundExtent * 2.) + .5).r;
    tint *= mix(vec3(1.), vec3(.59,.67,.68), contact * .68);
  } else if (terrainShape.z > 2.5) {
    // Let the bevels and real shadows contour the sandstone.
    tint *= mix(vec3(.73,.86,.99), vec3(1.10,1.055,.93), up);
  } else if (terrainShape.z > 1.5) {
    tint *= mix(vec3(.92,.94,1.0), vec3(1.06,1.035,.94), up);
  }
  diffuseColor.rgb *= tint;
`

const skyColor = `
vec3 skyColor(vec3 direction, vec3 sun) {
  float elevation = clamp(direction.y, 0., 1.);
  vec3 sky = meadowSkyBase(direction, sun);
  float facing = max(0., dot(direction, sun));
  float cloudHeight = 54.;
  vec2 cloudPoint = cameraPosition.xz + direction.xz *
    (cloudHeight - cameraPosition.y) / max(direction.y, .14);
  float cover = cloudCover(cloudPoint - cloudHeight * sun.xz / sun.y);
  float cloud = smoothstep(.39, .67, cover) * smoothstep(.045, .18, elevation);
  vec3 vapor = mix(vec3(.58,.71,.82), vec3(.94,.94,.91), smoothstep(.39,.69,cover));
  sky = mix(sky, vapor, cloud * .58);
  return sky + vec3(1.04,.78,.47) * smoothstep(.9990,.9998,facing) * (1.-cloud*.68);
}
`

function landscapePart(g: T.BufferGeometry, part: number, colors?: T.BufferAttribute | T.InterleavedBufferAttribute) {
  const count = g.attributes.position.count
  const shape = new Float32Array(count * 3)
  for (let i = 2; i < shape.length; i += 3) shape[i] = part
  g.setAttribute('roadWidth', new T.BufferAttribute(new Float32Array(count), 1))
  g.setAttribute('terrainRelief', new T.BufferAttribute(shape, 3))
  g.setAttribute('landscapeColor', colors ?? new T.BufferAttribute(new Float32Array(count * 3), 3))
  g.deleteAttribute('uv')
  g.deleteAttribute('color')
  return g
}

function hillside() {
  const { p, ix } = vistaGrid()
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(p, 3))
  geometry.setIndex(new T.BufferAttribute(ix, 1))
  geometry.computeVertexNormals()
  const normals = geometry.attributes.normal
  const widths = new Float32Array(p.length/3)
  const shape = new Float32Array(p.length)
  const colors = new Float32Array(p.length)
  const hollow = new T.Color(meadowColors.hollow), crest = new T.Color(meadowColors.sunlit)
  const glade = new T.Color('#315f48'), ripe = new T.Color('#abac55')
  const color = new T.Color(), wornTurf = new T.Color('#aa9d78')
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2], d = 2.8
    const curvature = T.MathUtils.clamp(
      (y * 4 - height(x-d,z) - height(x+d,z) - height(x,z-d) - height(x,z+d)) * .82, -1, 1)
    const aspect = normals.getX(i / 3) * -.12 + normals.getZ(i / 3) * .07
    const light = T.MathUtils.clamp(meadowWarmth(x,y,z) + .13 * curvature + aspect, 0, 1)
    shape[i] = x - roadCenter(z)
    widths[i/3] = roadHalfWidth(z)
    shape[i + 1] = curvature
    const nx = normals.getX(i / 3), nz = normals.getZ(i / 3)
    const contour = y*.155 + x*.063 + z*.041
    const drift = .66*Math.sin(contour + .77*Math.sin(z*.087)) + .36*Math.cos(x*.12-z*.038)
    const lee = T.MathUtils.smoothstep(-drift - nx*.70, -.12, .59)
    const dry = T.MathUtils.smoothstep(drift + nx*.43 - nz*.38, .13, .68)
    color.copy(hollow).lerp(crest, light).multiplyScalar(.98 + .09 * curvature)
      .lerp(glade, lee*.44).lerp(ripe, dry*.48).lerp(wornTurf, .55 * altarClearing(x,z)).toArray(colors, i)
  }
  geometry.setAttribute('terrainRelief', new T.BufferAttribute(shape, 3))
  geometry.setAttribute('roadWidth', new T.BufferAttribute(widths, 1))
  geometry.setAttribute('landscapeColor', new T.BufferAttribute(colors, 3))
  return geometry
}

export function painterlyGround(
  contacts: readonly GroundContact[],
  solids: readonly { kind: string; geometry: T.BufferGeometry }[],
) {
  const ridge = distantRidges()
  landscapePart(ridge, 1, ridge.attributes.color)
  const stonework = solids.map(({ kind, geometry }) => {
    const g = geometry.clone()
    const count = g.attributes.position.count
    g.setIndex(new T.BufferAttribute(Uint32Array.from({ length: count }, (_, i) => i), 1))
    return landscapePart(g, kind === 'bark' ? 2 : 3, g.attributes.color)
  })
  // Keep the sky in the opaque landscape batch, behind all world geometry.
  const dome = landscapePart(new T.SphereGeometry(270, 28, 16), 4)
  const domeIndices = dome.index!
  for (let i = 0; i < domeIndices.count; i += 3) {
    const second = domeIndices.getX(i + 1)
    domeIndices.setX(i + 1, domeIndices.getX(i + 2))
    domeIndices.setX(i + 2, second)
  }
  const pieces = [hillside(), ridge, ...stonework, dome]
  const landscape = mergeGeometries(pieces)!
  landscape.userData.skyFirst = landscape.index!.count - domeIndices.count
  for (const piece of pieces) piece.dispose()

  const material = new T.MeshStandardMaterial({ roughness: meadowFinish.grass, side: T.DoubleSide })
  const stamps = contactMap(contacts)
  material.addEventListener('dispose', () => stamps.dispose())
  material.onBeforeCompile = shader => {
    shader.uniforms.groundContacts = { value: stamps }
    shader.uniforms.windTime = grassWindTime
    shader.uniforms.windAxis = { value: meadowWind }
    shader.uniforms.groundExtent = { value: TUNE.map.extent }
    shader.vertexShader = `${grassWaveShader}
      attribute vec3 terrainRelief, landscapeColor; attribute float roadWidth; varying float interpolatedWidth;
      varying vec3 terrainShape, landscapeTint;\n` + shader.vertexShader
    shader.vertexShader = shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        terrainShape=terrainRelief; landscapeTint=landscapeColor; interpolatedWidth=roadWidth;
        if (terrainRelief.z < .5) {
          float phase, weave;
          float crest=meadowCrest(position.xz, phase, weave);
          float across=dot(position.xz,vec2(-windAxis.y,windAxis.x));
          float downwind=dot(position.xz,windAxis);
          float rows=downwind*.47 + position.y*.31 + sin(across*.117) - windTime*.58;
          float group=.56*sin(across*.127 + .57*sin(downwind*.086)) + .47*cos(downwind*.162-across*.051);
          float sheaves=smoothstep(.09,.64,group)*smoothstep(.23,.89,cos(rows));
          float distanceFade = 1. - smoothstep(145.,250.,distance(cameraPosition,position));
          landscapeTint *= mix(vec3(1.),vec3(1.17,1.075,.96),crest*distanceFade);
          landscapeTint=mix(landscapeTint,landscapeTint*vec3(1.39,1.20,.87),sheaves*.57*distanceFade);
        }`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        if (terrainShape.z > 3.5) {
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
          gl_Position.z = gl_Position.w * .99999;
        }`)
    shader.fragmentShader = `varying vec3 terrainShape, landscapeTint; varying float interpolatedWidth;
      uniform sampler2D groundContacts;
      uniform float groundExtent;\n` + shader.fragmentShader
      .replace('void main() {', skyColor + `void main() {
        if (terrainShape.z > 3.5) {
          gl_FragColor=vec4(skyColor(normalize(fieldPos),sunAxis),1.);
          return;
        }`)
      .replace('#include <map_fragment>', landscapeColor)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = roughness;
        if (terrainShape.z < .5)
          roughnessFactor = mix(mix(roughness,${meadowFinish.stone},rock),${meadowFinish.earth},road);
        else if (terrainShape.z > 1.5)
          roughnessFactor = terrainShape.z < 2.5 ? ${meadowFinish.bark} : ${meadowFinish.stone};`)
  }
  const ground = new T.Mesh(landscape, material)
  ground.name = 'PaintedGround'
  ground.receiveShadow = true
  return ground
}
