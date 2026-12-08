import * as T from 'three'
import { fractal, hash, mix } from './terrain'
import type { Materials, Surface } from './materials'

export interface Look {
  sun: readonly [number, number, number]
  sunlight: string
  power: number
  sky: string
  horizon: string
  haze: string
  shadow: string
  bounce: string
  density: number
  exposure: number
}

export function lighting(scene: T.Scene, parent: T.Group, renderer: T.WebGLRenderer, look: Look) {
  const sun = new T.Vector3(...look.sun).normalize()
  scene.fog = new T.FogExp2(look.haze, look.density)
  scene.environmentIntensity = 0.22
  renderer.toneMappingExposure = look.exposure
  const fill = new T.HemisphereLight(look.shadow, look.bounce, .46)
  const ambient = coloredSky(renderer, look)
  scene.environment = ambient.texture
  const directional = new T.DirectionalLight(look.sunlight, look.power)
  directional.castShadow = true
  directional.shadow.mapSize.set(2048, 2048)
  directional.shadow.camera.left = directional.shadow.camera.bottom = -50
  directional.shadow.camera.right = directional.shadow.camera.top = 50
  directional.shadow.camera.near = 0.5
  directional.shadow.camera.far = 228
  directional.shadow.radius = 2
  directional.shadow.normalBias = 0.095
  directional.shadow.bias = -0.00020
  const sky = new T.Mesh(new T.SphereGeometry(700, 36, 18), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uSun: { value: sun }, uTop: { value: new T.Color(look.sky) },
      uHorizon: { value: new T.Color(look.horizon) }, uSunColor: { value: new T.Color(look.sunlight) },
    },
    vertexShader: `
      varying vec3 skyDir;
      void main() {
        skyDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      uniform vec3 uSun, uTop, uHorizon, uSunColor;
      varying vec3 skyDir;
      float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
        return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y);
      }
      void main() {
        vec3 d = normalize(skyDir);
        float facing = max(dot(d, uSun), 0.);
        float altitude = max(d.y, 0.);
        vec3 sky = mix(uHorizon, uTop, pow(smoothstep(-.05,.85,altitude),.62));
        float glow = pow(facing, 12.) * exp(-abs(d.y - uSun.y) * 2.4);
        sky += uSunColor * (glow * .25 + pow(facing, 73.) * .4);
        float disc = smoothstep(.99936, .99957, facing);
        sky += uSunColor * disc * 4.;
        vec2 uv = d.xz / (.36 + altitude);
        float bands = noise(uv * vec2(8., 31.) + vec2(7., 1.)) * .62 +
          noise(uv * vec2(17., 63.)) * .38;
        float clouds = smoothstep(.55, .80, bands) * smoothstep(.018, .12, altitude) * (1. - smoothstep(.26, .68, altitude));
        sky = mix(sky, mix(uTop * .57, uSunColor * .7, glow + .26), clouds * .31);
        gl_FragColor = vec4(sky, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }))
  sky.renderOrder = -100
  sky.frustumCulled = false
  parent.add(fill, directional, directional.target, sky)
  const focus = new T.Vector3(), right = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), sun).normalize()
  const up = new T.Vector3().crossVectors(sun, right).normalize()
  return {
    sun,
    dispose() { scene.environment = null; ambient.dispose() },
    update(p: T.Vector3, camera: T.Camera) {
      camera.getWorldPosition(sky.position)
      const texel = 100 / directional.shadow.mapSize.x
      const x = p.dot(right), y = p.dot(up)
      focus.copy(p).addScaledVector(right, Math.round(x / texel) * texel - x)
        .addScaledVector(up, Math.round(y / texel) * texel - y)
      directional.target.position.copy(focus)
      directional.position.copy(focus).addScaledVector(sun, 119)
    },
  }
}

function coloredSky(renderer: T.WebGLRenderer, look: Look) {
  const w = 64, h = 32, data = new Uint16Array(w * h * 4)
  const zenith = new T.Color(look.shadow).multiplyScalar(.78)
  const horizon = new T.Color(look.horizon).multiplyScalar(.49)
  const bounce = new T.Color(look.bounce).multiplyScalar(.47)
  const color = new T.Color()
  for (let y = 0; y < h; y++) {
    const altitude = Math.sin(((y + .5) / h - .5) * Math.PI)
    for (let x = 0; x < w; x++) {
      const azimuth = (x + .5) / w * Math.PI * 2
      color.copy(horizon).lerp(altitude < 0 ? bounce : zenith, Math.sqrt(Math.abs(altitude)))
      color.multiplyScalar(.91 + Math.cos(azimuth - look.sun[0] * 3) * .09)
      const i = (y * w + x) * 4
      data[i] = T.DataUtils.toHalfFloat(color.r)
      data[i + 1] = T.DataUtils.toHalfFloat(color.g)
      data[i + 2] = T.DataUtils.toHalfFloat(color.b)
      data[i + 3] = T.DataUtils.toHalfFloat(1)
    }
  }
  const texture = new T.DataTexture(data, w, h, T.RGBAFormat, T.HalfFloatType)
  texture.mapping = T.EquirectangularReflectionMapping
  texture.magFilter = texture.minFilter = T.LinearFilter
  texture.needsUpdate = true
  const generator = new T.PMREMGenerator(renderer)
  const map = generator.fromEquirectangular(texture)
  generator.dispose()
  texture.dispose()
  return map
}

export function skyline(parent: T.Group, materials: Materials, kind: Surface, half: number, moisture: number,
  colors: [string, string, string], tall: number, frontHeight = 0) {
  // Interleaved serrated ridges run beyond the traversable terrain and catch the atmospheric haze.
  for (let layer = 0; layer < 3; layer++) {
    const count = 128, bands = 7, positions: number[] = [], indices: number[] = [], tint: number[] = [], uv: number[] = []
    const material = materials.surface(kind, { color: colors[layer], vertexColors: true, flatShading: true, normalScale: new T.Vector2(.32, .32) })
    const radius = half * (1.18 + layer * 0.49)
    const height = (a: number) => {
      const x = Math.cos(a), z = Math.sin(a)
      const lumps = fractal(7 + x * 4.1 + layer * 17, 9 + z * 4.1)
      const jagged = fractal(x * 14 + 4 * layer, z * 14 + 12)
      return frontHeight + (0.19 + Math.pow(lumps, 2) * 2.7 + jagged * 0.26) * tall * (0.84 + layer * 0.22) *
        (0.78 + 0.22 * Math.sin(a * 3 + moisture * 4))
    }
    for (let row = 0; row < bands; row++) {
      for (let i = 0; i <= count; i++) {
        const a = i * Math.PI * 2 / count, f = row / (bands - 1)
        const ridge = height(a), ragged = hash(i % count, row + layer * 8)
        const r = radius + (f - 0.45) * half * 0.74 + Math.sin(a * 9 + layer) * 8
        const y = f <= 0.5 ? mix(-22, ridge, Math.pow(f * 2, 1.38)) : mix(ridge, -24, (f - 0.5) * 2)
        uv.push(i * .32 + (ragged - .5) * .24, f * 5.1 + layer)
        positions.push(Math.cos(a) * r, y + (ragged - 0.5) * 2.1, Math.sin(a) * r)
        const v = 0.76 + ragged * 0.18 + f * 0.10
        tint.push(v, v, v)
        if (row === bands - 1 || i === count) continue
        const base = row * (count + 1) + i, next = base + count + 1
        indices.push(base, base + 1, next, base + 1, next + 1, next)
      }
    }
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new T.Float32BufferAttribute(tint, 3))
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    const mesh = new T.Mesh(geometry, material)
    mesh.receiveShadow = true
    parent.add(mesh)
  }
}

