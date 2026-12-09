import * as T from 'three'
import { facadeRunoff } from './ruins'
import { layeredAir, sunlight } from './air'

// The thin layer in the riverbed is sampled along the sight line. It can lie in
// front of a high, distant wall even when neither end of the ray sits inside it.
const lowMist = /* glsl */`
  float ashRiverAir(vec3 p) {
    float crossRiver = p.z - 46.0 - p.x * .23;
    float hollow = exp(-crossRiver * crossRiver * .0013);
    float breeze = sin(p.x * .052 - uAshWeatherTime * .078 +
                       .9 * sin(p.z * .09 + uAshWeatherTime * .032));
    float crown = 1.9 + 1.05 * breeze;
    return hollow * exp(-max(0.0, p.y - crown) * .69) * (.83 + .15 * breeze);
  }
  float ashMistColumn(vec3 eye, vec3 surface) {
    vec3 segment = surface - eye;
    float path = length(segment);
    if (min(eye.y, surface.y) > 13.0 || path < 1.0) return 0.0;
    float start = clamp((eye.z - .23 * eye.x - 46.) /
      (abs(segment.z - .23 * segment.x) < .01 ? .01 : .23 * segment.x - segment.z), 0., 1.);
    // Bound the sampling interval around the crossing, not the whole horizon.
    float halfSpan = min(1., 49. / max(.1, abs(segment.z - .23 * segment.x)));
    float a = max(0., start - halfSpan), b = min(1., start + halfSpan);
    vec3 first = eye + segment * a, delta = segment * (b-a);
    float depth = ashRiverAir(first + delta * .1127) * .2778
                + ashRiverAir(first + delta * .5) * .4444
                + ashRiverAir(first + delta * .8873) * .2778;
    return min(.43, 1.0 - exp(-depth * (b-a) * path * .0108));
  }
`

// Periodic height fields over a two-metre tile. Only relief uses the microscopic
// pores: no random grit is multiplied into the surface colour.
function reliefTile() {
  const size = 512, data = new Uint8Array(size*size*4)
  const tau = 2*Math.PI
  const hash = (x:number,y:number) => {
    let n = Math.imul(x+37, 73856093)^Math.imul(y+117,19349663)
    n = Math.imul(n^(n>>>16),0x45d9f3b)
    return ((n^(n>>>16))>>>0)/4294967296
  }
  const sites = Array.from({length:64},(_,i)=>[.18+.64*hash(i,1),.18+.64*hash(i,2)])
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const u=x/size,v=y/size
    const px=u*8+.14*Math.sin(tau*(v*2+u)), py=v*8+.19*Math.sin(tau*(u*2-v))
    const ix=Math.floor(px), iy=Math.floor(py)
    let first=8, second=8
    for(let j=-1;j<=1;j++) for(let i=-1;i<=1;i++) {
      const site=sites[((iy+j+8)%8)*8+(ix+i+8)%8]
      const dx=px-ix-i-site[0], dy=py-iy-j-site[1], d=dx*dx+dy*dy
      if(d<first){ second=first; first=d } else second=Math.min(second,d)
    }
    const crack=T.MathUtils.smoothstep(Math.sqrt(second)-Math.sqrt(first),.008,.095)
    const pore=Math.exp(-first*115)
    const grain=.5+.5*Math.cos(tau*(4*u+v)+.62*Math.sin(tau*v*2))
    const k=(y*size+x)*4
    data[k]=Math.round(170-125*pore+14*grain)
    data[k+1]=Math.round(36+154*crack+21*grain)
    data[k+2]=Math.round(100+70*grain-45*pore)
    data[k+3]=Math.round(255*facadeRunoff(u,v))
  }
  const tex=new T.DataTexture(data,size,size)
  tex.wrapS=tex.wrapT=T.RepeatWrapping
  tex.generateMipmaps=true
  tex.minFilter=T.LinearMipmapLinearFilter
  tex.magFilter=T.LinearFilter
  tex.needsUpdate=true
  return tex
}

function quarryFinish(name: string, color: string, roughness: number, metalness: number,
  wear: number, kind: number, relief: T.DataTexture, clock: { value: number }) {
  const mat = new T.MeshStandardMaterial({ name, color, roughness, metalness, vertexColors: true })
  mat.customProgramCacheKey = () => 'ash-cut-stone-v3-'+kind
  mat.onBeforeCompile = shader => {
    shader.uniforms.uAshRelief = { value: relief }
    shader.uniforms.uAshSun = { value: sunlight }
    shader.uniforms.uAshWeatherTime = clock
    shader.uniforms.uAshCutWear = { value: wear }
    shader.vertexShader = 'attribute vec3 ashPatina; attribute vec3 ashWallUV; varying vec3 vAshWallUV; varying vec3 vAshStonePos,vAshWorldNormal,vAshPatina;\n' + shader.vertexShader
      .replace('#include <project_vertex>', `
        #include <project_vertex>
        vec4 ashStonePos = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          ashStonePos = instanceMatrix * ashStonePos;
        #endif
        vAshWorldNormal = inverseTransformDirection(transformedNormal,viewMatrix);
        vAshPatina = ashPatina; vAshWallUV = ashWallUV;
        vAshStonePos = (modelMatrix * ashStonePos).xyz;
      `)
    shader.fragmentShader = 'varying vec3 vAshWallUV; varying vec3 vAshStonePos,vAshWorldNormal,vAshPatina; uniform sampler2D uAshRelief; uniform vec3 uAshSun;\nuniform float uAshWeatherTime,uAshCutWear;\n' + layeredAir + lowMist + shader.fragmentShader
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        vec3 ashStone = vAshStonePos;
        // Wavelengths of several metres keep even the closest view clean.
        float ashMeasuredBed = ashStone.y + .084*ashStone.x + .043*ashStone.z
          + .71*sin(ashStone.x*.057 + ashStone.z*.034);
        float ashMineral = smoothstep(-.83,.81,sin(ashMeasuredBed*.48 + sin(ashMeasuredBed*.213)*1.13));
        float ashStain = .5 + .5*sin(ashStone.x*.079 - ashStone.z*.109 + ashStone.y*.034
                         + .76*sin(ashStone.x*.18 + ashStone.z*.047));
        float ashErosion = (.54*ashMineral+.46*ashStain-.48)*uAshCutWear;
        diffuseColor.rgb *= 1.+vec3(.34,.29,.21)*ashErosion;
        vec3 n = normalize(vAshWorldNormal);
        vec3 w = pow(abs(n),vec3(4.)); w /= max(.001,dot(w,vec3(1.)));
        vec3 p = ashStone;
        vec2 warp = .13*vec2(sin(p.z*.72+p.x*.38),sin(p.x*.64-p.z*.41));
        vec3 relief = texture2D(uAshRelief,p.yz*.52).rgb*w.x
          +texture2D(uAshRelief,p.xz*.52+warp).rgb*w.y+texture2D(uAshRelief,p.xy*.52).rgb*w.z;
        float valley = 1.-smoothstep(16.,38.,abs(p.z-46.-p.x*.23));
        float waterLevel = p.y+.14*sin(p.x*.49+p.z*.37)+.08*sin(p.z*1.73);
        float wet = valley*(1.-smoothstep(.4,5.5,waterLevel));
        float salt = valley*exp(-abs(waterLevel-3.65)*3.4);
        float vertical = 1.-abs(n.y);
        float form = .5-.5*cos(6.283*(p.y/.91+.012*sin(p.x+p.z)));
        float ashLiftSeam = exp(-form*36.)*vertical;
        float runoff = vAshPatina.z*vertical*pow(.5+.5*sin((p.x+p.z)*2.8+.32*sin(p.y*.43)),6.);
        if(vAshWallUV.z>.5) runoff += texture2D(uAshRelief,vAshWallUV.xy).a;
        float ashSilt = valley*smoothstep(.68,.95,n.y)*(1.-smoothstep(2.,5.,p.y));
        float polished = clamp(vAshPatina.y+.86*smoothstep(.65,.96,n.y)*
          (1.-smoothstep(3.,16.,abs(p.x-2.+1.8*sin(p.z*.13)))),0.,1.);
        float bare = smoothstep(.44,.74,.55*ashStain+.33*vAshPatina.y+.23*ashMineral-.34*wet);
        float heightField = mix(.0035*relief.r-.0028*ashLiftSeam, .0065*relief.g,ashSilt);
        ${kind === 1 ? 'heightField = .003*relief.b*(1.-.65*polished);' : ''}
        ${kind === 3 ? 'heightField = .004*relief.b*(1.-bare);' : ''}
        diffuseColor.rgb *= mix(vec3(1.),vec3(.49,.48,.43),wet*(.62+.32*vertical));
        diffuseColor.rgb += vec3(.052,.050,.043)*salt;
        diffuseColor.rgb *= 1.-.17*runoff-.082*ashLiftSeam-.12*vAshPatina.x+.025*vAshPatina.y;
        ${kind === 3 ? 'diffuseColor.rgb=mix(vec3(.10,.071,.052),vec3(.34,.39,.43),bare);' : ''}
        // The high courtyard loses colour in broad, horizontal bleaching fields.
        float ashWash = smoothstep(17.,34.,ashStone.y) * (.64 + .36*ashMineral);
        diffuseColor.rgb *= mix(vec3(1.),vec3(1.045,1.039,1.022),ashWash);
      `)
      .replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        roughnessFactor = ${kind === 1 ? 'mix(.92,.50,polished)' : kind === 3 ? 'mix(.88,.34,bare)' : 'mix(.89-.28*wet,.94-.26*wet*relief.g,ashSilt)-.14*vAshPatina.y'};
      `)
      .replace('#include <metalnessmap_fragment>', `
        #include <metalnessmap_fragment>
        ${kind === 3 ? 'metalnessFactor=mix(.08,.78,bare);' : ''}
      `)
      .replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        vec3 sx=dFdx(-vViewPosition), sy=dFdy(-vViewPosition);
        vec3 rx=cross(sy,normal), ry=cross(normal,sx);
        float det=dot(sx,rx);
        normal=normalize(max(abs(det),1.e-9)*normal-sign(det)*(dFdx(heightField)*rx+dFdy(heightField)*ry));
      `)
      .replace('#include <opaque_fragment>', `
        float ashMist = ashMistColumn(cameraPosition, vAshStonePos);
        outgoingLight = ashAerial(mix(outgoingLight,vec3(.56,.63,.67),ashMist*smoothstep(22.,54.,distance(cameraPosition,vAshStonePos))),vAshStonePos,cameraPosition,uAshSun);
        #include <opaque_fragment>
      `)
  }
  return mat
}

export function createStoneMaterials(clock = { value: 0 }) {
  const relief = reliefTile()
  const materials = {
    stone: quarryFinish('谷石 · 铅灰', '#b6b5af', .82, .015, 1., 0, relief, clock),
    limestone: quarryFinish('日蚀面 · 漂白石灰岩', '#dedcd1', .86, .008, .78, 1, relief, clock),
    shadow: quarryFinish('沟缝 · 页板', '#888a89', .9, .016, 1.18, 2, relief, clock),
    iron: quarryFinish('折铁 · 冷铸', '#51595a', .64, .36, .67, 3, relief, clock),
  }
  materials.stone.addEventListener('dispose', () => relief.dispose())
  return materials
}
