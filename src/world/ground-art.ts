import * as T from 'three'
import { TUNE } from '../core/config'
import { groundGrid, height, roadCenter, type GroundContact } from './terrain'
import { surface } from './scenery'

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
  varying vec2 terrainShape;
  uniform sampler2D groundContacts;
  uniform sampler2D groundStone;
  uniform float groundExtent;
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
  float grain=groundNoise(worldXZ*7.2);
  float footprint=max(length(dFdx(worldXZ)),length(dFdy(worldXZ)));
  float detail=1.-smoothstep(.08,.40,footprint);
  float bristles=groundNoise(worldXZ*vec2(15.4,9.2)+grain*2.);
  float slope=1.-clamp(inverseTransformDirection(normalize(vNormal), viewMatrix).y,0.,1.);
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
  float roadDist=abs(terrainShape.x)+(weather-.5)*1.23+(broad-.5)*.85;
  float roadCore=1.-smoothstep(.72,1.54,roadDist);
  float shoulder=(1.-smoothstep(1.17,2.73,roadDist))*(.47+.53*weather);
  vec3 earth=mix(${linear('#826548')},${linear('#b59a73')},.24+.62*weather);
  float chips=smoothstep(.72,.95,groundNoise(worldXZ*6.7+vec2(5.6,1.4)));
  earth=mix(earth,${linear('#bdb198')},chips*.45);
  float cliff=smoothstep(.038,.127,slope+(weather-.5)*.047+max(0.,curvature)*.016);
  float seams=groundFbm(vec2(worldXZ.x*.31+worldXZ.y*.13,fieldPos.y*3.75+worldXZ.y*.16));
  vec3 exposed=mix(${linear('#776354')},${linear('#a59a81')},smoothstep(.21,.78,seams));
  exposed*=mix(vec3(.89),texture2D(groundStone,worldXZ*.24).rgb,.6);
  float contact=texture2D(groundContacts,worldXZ/(groundExtent*2.)+.5).r;
  float contactCore=smoothstep(.32,.87,contact)*(.7+.3*weather);
  float margin=smoothstep(.03,.29,contact*(.66+.72*weather));
  float fallen=smoothstep(.57,.76,groundNoise(worldXZ*vec2(9.1,5.4)+grain));
  vec3 litter=mix(${linear('#545244')},${linear('#9f7b49')},fallen*.63 + .28*weather);
  vec3 moss=mix(${linear('#4e6240')},${linear('#748059')},thatch);
  litter=mix(litter,moss,smoothstep(.49,.77,weather)*(1.-contactCore)*.69);
  vec3 earthAndGrass=mix(meadow,earth,max(roadCore,shoulder*.62));
  vec3 base=mix(earthAndGrass,exposed,cliff*(1.-roadCore*.87));
  base=mix(base,litter,margin*(.59+.21*fallen));
  base=mix(base,${linear('#413d30')},.70*contactCore);
  diffuseColor.rgb*=base*(.91+.19*weather+detail*(.10*grain-.045));
`

export function painterlyGround(contacts: readonly GroundContact[]) {
  const { p, ix } = groundGrid()
  const geometry = new T.BufferGeometry()
  const shape = new Float32Array(p.length / 3 * 2)
  const uv = new Float32Array(shape.length)
  for (let i = 0, j = 0; i < p.length; i += 3, j += 2) {
    const x = p[i], y = p[i + 1], z = p[i + 2], d = 1.5
    shape[j] = x - roadCenter(z)
    shape[j + 1] = (y * 4 - height(x-d,z) - height(x+d,z) - height(x,z-d) - height(x,z+d)) * 2.4
    uv.set([x * 0.68, z * 0.68], j)
  }
  geometry.setAttribute('position', new T.BufferAttribute(p, 3))
  geometry.setAttribute('terrainRelief', new T.BufferAttribute(shape, 2))
  geometry.setAttribute('uv', new T.BufferAttribute(uv, 2))
  geometry.setIndex(new T.BufferAttribute(ix, 1))
  geometry.computeVertexNormals()

  const material = surface('grass', 0.98)
  material.vertexColors = false
  material.side = T.FrontSide
  material.normalScale.set(0.31, 0.31)
  const stone = new T.TextureLoader().load(import.meta.env.BASE_URL + 'assets/stone-base.png')
  stone.colorSpace = T.SRGBColorSpace
  stone.wrapS = stone.wrapT = T.RepeatWrapping
  const stamps = contactMap(contacts)
  material.onBeforeCompile = shader => {
    shader.uniforms.groundContacts = { value: stamps }
    shader.uniforms.groundStone = { value: stone }
    shader.uniforms.groundExtent = { value: TUNE.map.extent }
    shader.vertexShader = 'attribute vec2 terrainRelief; varying vec2 terrainShape;\n' + shader.vertexShader
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nterrainShape=terrainRelief;')
    shader.fragmentShader = pigment + shader.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + layers)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float dry=mix(.85,.98,clamp(thatch+margin*.25,0.,1.));
        roughnessFactor=mix(roughnessFactor,dry,.62)+detail*.03*(grain-.5);`)
  }
  const ground = new T.Mesh(geometry, material)
  ground.name = 'PaintedGround'
  ground.receiveShadow = true
  return ground
}
