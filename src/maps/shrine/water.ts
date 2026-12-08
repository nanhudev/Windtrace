import * as T from 'three'
import type { OutdoorContext } from '../shared/outdoor'
import { stream } from './terrain'

export function water(ctx: OutdoorContext, time: { value: number }) {
  const {root,materials,sky}=ctx
  const detail=materials.surface('ice').normalMap
  const positions: number[] = [], uv: number[] = [], faces: number[] = []
  const count = 89
  for (let i = 0; i < count; i++) {
    const u = i / (count - 1), p = stream.curve.getPointAt(u), d = stream.curve.getTangentAt(u)
    const width = 2.0 + Math.sin(u * 18) * .33
    for (const side of [-1, 1]) {
      positions.push(p.x + d.z * width * side, p.y + .015, p.z - d.x * width * side)
      uv.push(side, u)
    }
    if (i < count - 1) faces.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3)
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setIndex(faces)
  geometry.computeVertexNormals()
  const ripples = Array.from({ length: 8 }, () => new T.Vector3(0, 0, -99))
  let slot = 0
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.DoubleSide,
    uniforms: { uTime: time, uRipples: { value: ripples }, uDetail: { value: detail },
      uSun: { value: materials.atmosphere.sun }, uSky: { value: new T.Color(sky.horizon) } },
    vertexShader: `
      varying vec3 world;
      varying vec2 river;
      void main() {
        river = uv;
        world = (modelMatrix * vec4(position, 1.)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
      }
    `,
    fragmentShader: `
      varying vec3 world;
      varying vec2 river;
      uniform float uTime;
      uniform vec3 uRipples[8];
      uniform vec3 uSun,uSky;
      uniform sampler2D uDetail;
      float hash(vec2 p) { return fract(sin(dot(p,vec2(71.1,197.3)))*43388.69); }
      float bottom(vec2 p) {
        vec2 cell=floor(p), f=fract(p);
        float d=1.,c=1.;
        for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
          vec2 id=vec2(float(i),float(j)), h=vec2(hash(cell+id),hash(cell+id+23.1));
          float near=length(id+h*.71+.14-f);
          if(near<d){d=near;c=h.y;}
        }
        return (.43+c*.57)*(1.-smoothstep(.18,.51,d));
      }
      void main() {
        vec2 at = world.xz;
        vec3 eye = normalize(cameraPosition - world);
        vec2 n1=texture2D(uDetail,at*.19+vec2(.013,.037)*uTime).rg*2.-1.;
        vec2 n2=texture2D(uDetail,vec2(-at.y,at.x)*.48+vec2(.077,-.041)*uTime).rg*2.-1.;
        vec2 flow=n1*.31+n2*.20;
        float edge=smoothstep(.73,1.,abs(river.x));
        float wake = 0.;
        for (int i = 0; i < 8; i++) {
          float t = uTime - uRipples[i].z;
          float d = distance(at, uRipples[i].xy);
          float r = d - t * 1.6;
          if (t >= 0. && t < 2.) wake += exp(-abs(r) * 20.) * (1. - t * .5) * (.6 + sin(r * 24.)) * .55;
        }
        vec3 norm=normalize(vec3(flow.x+wake*.13,1.,flow.y-wake*.05));
        vec3 reflection=reflect(-eye,norm);
        float fresnel=pow(1.-max(0.,dot(eye,norm)),4.1);
        float gleam=pow(max(0.,dot(reflection,uSun)),106.);
        vec2 bed=at+refract(-eye,norm,.752).xz*.28;
        float stones=bottom(bed*7.7);
        float caustic=pow(.5+.5*sin((bed.x+flow.x*.12)*26.+uTime*1.2)*sin((bed.y+flow.y*.17)*22.-uTime*1.9),7.);
        vec3 refracted=mix(vec3(.018,.055,.048),vec3(.13,.24,.177),stones)*(.48+.52*edge);
        refracted+=caustic*vec3(.18,.30,.19)*(.28+edge*.61);
        float foliage=bottom(normalize(reflection+vec3(.011)).xz*14.);
        vec3 reflected=mix(uSky*.54,vec3(.093,.126,.076),foliage*.77);
        reflected=mix(reflected,vec3(.41,.115,.045),smoothstep(.60,.80,foliage)*.62);
        float foam=edge*smoothstep(.25,.72,abs(n1.x-n2.y)*.85)*smoothstep(.62,.96,abs(sin(river.y*118.-uTime*2.44)));
        vec3 tint=mix(refracted,reflected,.18+fresnel*.72)+vec3(.97,.73,.46)*gleam*.91;
        tint+=vec3(.36,.53,.46)*(wake*.75+foam*.18);
        gl_FragColor=vec4(tint,.77+fresnel*.21-edge*.15);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.renderOrder = 3
  root.add(mesh)
  return (p: T.Vector3, t: number) => {
    ripples[slot++ % ripples.length].set(p.x, p.z, t)
  }
}

