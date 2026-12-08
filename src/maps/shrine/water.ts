import * as T from 'three'
import { stream } from './terrain'

export function water(root: T.Group, time: { value: number }) {
  const positions: number[] = [], uv: number[] = [], faces: number[] = []
  const count = 57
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
    uniforms: { uTime: time, uRipples: { value: ripples } },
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
      void main() {
        vec2 at = world.xz;
        vec3 eye = normalize(cameraPosition - world);
        float flow = sin(river.y * 356. - uTime * 3.8 + sin(river.x * 13.) * 2.);
        float small = sin(at.x * 14. + at.y * 4.5 - uTime * 2.1) * sin(at.y * 12. + uTime * 3.1);
        float edge = smoothstep(.76, 1., abs(river.x));
        float wake = 0.;
        for (int i = 0; i < 8; i++) {
          float t = uTime - uRipples[i].z;
          float d = distance(at, uRipples[i].xy);
          float r = d - t * 1.6;
          if (t >= 0. && t < 2.) wake += exp(-abs(r) * 20.) * (1. - t * .5) * (.6 + sin(r * 24.)) * .55;
        }
        float grazing = pow(1. - abs(eye.y), 4.);
        float shine = smoothstep(.62, 1., flow * .7 + small * .27) * (.19 + grazing * .42);
        vec3 tint = mix(vec3(.045,.15,.139), vec3(.42,.51,.44), grazing * .73);
        tint += vec3(.65,.72,.64) * (shine + wake) + vec3(.12,.22,.18) * edge;
        gl_FragColor = vec4(tint, .58 + grazing * .29 - edge * .21);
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

