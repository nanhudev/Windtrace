import * as T from 'three'
import type { OutdoorContext } from '../shared/outdoor'
import { stream } from './terrain'

export function water(ctx: OutdoorContext, time: { value: number }) {
  const {root,materials,sky}=ctx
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
    uniforms: { uTime: time, uRipples: { value: ripples },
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
      void main() {
        vec2 at = world.xz;
        vec3 eye = normalize(cameraPosition - world);
        float upstream = cos(dot(at,vec2(.78,1.43))-uTime*1.34);
        float crosswind = cos(dot(at,vec2(-2.42,.61))+uTime*.91);
        vec2 flow = vec2(.026,.045)*upstream + vec2(-.043,.011)*crosswind;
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
        float gleam=pow(max(0.,dot(reflection,uSun)),48.);
        float shallows=smoothstep(.21,.93,abs(river.x)+flow.x);
        vec3 refracted=mix(vec3(.033,.091,.085),vec3(.14,.22,.15),shallows);
        vec3 reflected=mix(vec3(.20,.34,.29),uSky*.72,smoothstep(.06,.72,reflection.y));
        vec3 tint=mix(refracted,reflected,.18+fresnel*.72)+vec3(.73,.59,.40)*gleam*.60;
        tint+=vec3(.36,.53,.46)*wake*.58;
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

