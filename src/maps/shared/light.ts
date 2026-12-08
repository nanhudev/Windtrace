import * as T from 'three'
import { fractal, mix, noise, MAP_SHADOW_LAYER } from './terrain'
import type { OutdoorId } from './surface-shader'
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

export function lighting(scene: T.Scene, parent: T.Group, renderer: T.WebGLRenderer, look: Look, id: OutdoorId, clock: { value: number }) {
  const sun = new T.Vector3(...look.sun).normalize()
  scene.fog = new T.FogExp2(look.haze, look.density)
  scene.environmentIntensity = { shrine: .20, desert: .22, snow: .24 }[id]
  renderer.toneMappingExposure = look.exposure
  const fill = new T.HemisphereLight(look.shadow, look.bounce, id === 'snow' ? .32 : .26)
  const ambient = coloredSky(renderer, look)
  scene.environment = ambient.texture
  const directional = new T.DirectionalLight(look.sunlight, look.power)
  directional.castShadow = true
  directional.shadow.mapSize.set(2048, 2048)
  const extent = id === 'snow' ? 53 : 45
  directional.shadow.camera.left = directional.shadow.camera.bottom = -extent
  directional.shadow.camera.right = directional.shadow.camera.top = extent
  directional.shadow.camera.layers.enable(MAP_SHADOW_LAYER)
  directional.shadow.camera.near = 0.5
  directional.shadow.camera.far = 228
  directional.shadow.radius = 2.1
  directional.shadow.normalBias = .071
  directional.shadow.bias = -.000092
  directional.shadow.autoUpdate = false
  const sky = new T.Mesh(new T.SphereGeometry(700, 36, 18), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uClock: clock, uSun: { value: sun }, uTop: { value: new T.Color(look.sky) },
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
      uniform float uClock;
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
        sky += uSunColor * (glow * .42 + pow(facing, 73.) * .62 + pow(facing, 3.) * exp(-altitude*10.)*.18);
        float disc = smoothstep(.99936, .99957, facing);
        sky += uSunColor * disc * 4.;
        vec2 uv = d.xz / (.36 + altitude) + vec2(-.0017,.001)*uClock;
        float bands = noise(uv * vec2(8., 31.) + vec2(7., 1.)) * .62 +
          noise(uv * vec2(17., 63.)) * .38;
        float clouds = smoothstep(.55, .80, bands) * smoothstep(.018, .12, altitude) * (1. - smoothstep(.26, .68, altitude));
        sky = mix(sky, mix(uTop * .56, uSunColor * .94, glow + .18), clouds * .54);
        gl_FragColor = vec4(sky, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }))
  sky.renderOrder = -100
  sky.frustumCulled = false
  parent.add(fill, directional, directional.target, sky)
  const lastShadow = new T.Vector3(Infinity,0,0)
  const focus = new T.Vector3(), right = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), sun).normalize()
  const up = new T.Vector3().crossVectors(sun, right).normalize()
  return {
    sun,
    dispose() { scene.environment = null; ambient.dispose() },
    update(p: T.Vector3, camera: T.Camera) {
      camera.getWorldPosition(sky.position)
      if (lastShadow.distanceToSquared(p) < .75 ** 2) return
      lastShadow.copy(p)
      directional.shadow.needsUpdate = true
      const texel = extent * 2 / directional.shadow.mapSize.x
      const x = p.dot(right), y = p.dot(up)
      focus.copy(p).addScaledVector(right, Math.round(x / texel) * texel - x)
        .addScaledVector(up, Math.round(y / texel) * texel - y)
      directional.target.position.copy(focus)
      directional.position.copy(focus).addScaledVector(sun, 119)
    },
  }
}

function coloredSky(renderer: T.WebGLRenderer, look: Look) {
  const w = 128, h = 64, data = new Uint16Array(w * h * 4)
  const zenith = new T.Color(look.shadow).multiplyScalar(.78)
  const horizon = new T.Color(look.horizon).multiplyScalar(.49)
  const bounce = new T.Color(look.bounce).multiplyScalar(.47)
  const color = new T.Color(), direction = new T.Vector3()
  const sun = new T.Vector3(...look.sun).normalize(), energy = new T.Color(look.sunlight)
  for (let y = 0; y < h; y++) {
    const altitude = Math.sin(((y + .5) / h - .5) * Math.PI)
    for (let x = 0; x < w; x++) {
      const azimuth = (x + .5) / w * Math.PI * 2
      color.copy(horizon).lerp(altitude < 0 ? bounce : zenith, Math.sqrt(Math.abs(altitude)))
      const lateral = Math.sqrt(Math.max(0, 1 - altitude ** 2))
      direction.set(-Math.cos(azimuth) * lateral, altitude, Math.sin(azimuth) * lateral)
      const forward = Math.max(0, direction.dot(sun))
      color.multiplyScalar(.58 + forward * .32)
      color.r += energy.r * (forward ** 15 * .54 + forward ** 156 * 5.4)
      color.g += energy.g * (forward ** 15 * .54 + forward ** 156 * 5.4)
      color.b += energy.b * (forward ** 15 * .54 + forward ** 156 * 5.4)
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
  const desert = materials.atmosphere.zone === 'desert', snow = materials.atmosphere.zone === 'snow'
  const color = new T.Color(), shade = new T.Color()
  const positions: number[] = [], faces: number[] = [], pigment: number[] = [], uv: number[] = []
  const count = desert || snow ? 196 : 150, bands = 11
  for (let layer = 0; layer < 3; layer++) {
    const base = positions.length / 3
    const radius = half * (1.33 + layer * .57)
    color.set(colors[layer])
    // Subtract successively finer drainage lines from the ridge profile.
    const ridges = (x: number, z: number) => {
      let amplitude = .55, signal = 0, weight = 1
      for (let octave = 0; octave < 4; octave++) {
        const v = 1 - Math.abs(noise(x, z) * 2 - 1)
        signal += amplitude * v ** 2.5 * weight
        weight = v
        x = x * 2.13 + 11.4; z = z * 2.13 - 3.2; amplitude *= .53
      }
      return signal
    }
    for (let row = 0; row < bands; row++) {
      const f = row / (bands - 1)
      for (let i = 0; i <= count; i++) {
        const a = i * Math.PI * 2 / count, x = Math.cos(a), z = Math.sin(a)
        const n = fractal(x * 5 + 23 * layer, z * 5 + 3 + 11 * layer)
        const taper = .6 + .4 * Math.sin(a * 2 + moisture * 3) ** 2
        const mesa = T.MathUtils.smoothstep(n, .39, .55) * .64 + n * .38
        const relief = desert ? .14 + mesa : snow ? n * .54 + ridges(x * 7 + layer * 21, z * 7 + 19) * .95 : n ** 1.72 * 1.62
        const shape = desert ? [0, .09, .24, .31, .59, .66, .97, 1, .89, .49, 0][row]
          : Math.sin(Math.PI * f) ** (snow ? 1.43 : 2.7)
        const h = frontHeight + relief * tall * taper * (1 + layer * .21)
        const r = radius + (f - .48) * half * (desert ? .61 : 1.09) + Math.sin(a * 7 + layer) * 11 * f
        const fluting = fractal(x * 39 + f * 7, z * 39 + f * 6 + layer * 17)
        const y = mix(-22, h, shape) + (fluting - .48) * shape * (desert ? 2.4 : 5.1)
        positions.push(x * r, y, z * r)
        shade.copy(color).multiplyScalar(.63 + .30 * fluting + shape * .23)
        pigment.push(shade.r, shade.g, shade.b)
        uv.push(i * .29, f * 7.1)
        if (row === bands - 1 || i === count) continue
        const k = base + row * (count + 1) + i, next = k + count + 1
        faces.push(k, k + 1, next, k + 1, next + 1, next)
      }
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(pigment, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setIndex(faces)
  geometry.computeVertexNormals()
  const surface = materials.surface(kind, { vertexColors: true, side: T.DoubleSide })
  const mesh = new T.Mesh(geometry, surface)
  parent.add(mesh)
}

export function bankClouds(parent: T.Group, materials: Materials, size: number, levels: readonly number[], pigment: string) {
  const geometry = new T.PlaneGeometry(size, size).rotateX(-Math.PI/2)
  const material = new T.ShaderMaterial({
    side: T.DoubleSide, depthWrite: false, transparent: true,
    uniforms: { uTime: materials.atmosphere.clock, uColor: { value: new T.Color(pigment) } },
    vertexShader: `
      varying vec3 cloudPoint;
      varying vec2 cloudUV;
      void main(){
        cloudUV=uv;
        cloudPoint=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(cloudPoint,1.);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec3 cloudPoint;
      varying vec2 cloudUV;
      float seed(vec2 p){return fract(sin(dot(p,vec2(127.1,187.8)))*43758.5);}
      float billow(vec2 p){
        vec2 i=floor(p),f=smoothstep(0.,1.,fract(p));
        return mix(mix(seed(i),seed(i+vec2(1.,0.)),f.x),mix(seed(i+vec2(0.,1.)),seed(i+1.),f.x),f.y);
      }
      void main(){
        vec2 p=cloudPoint.xz*vec2(.025,.046)+vec2(-.035,.016)*uTime+cloudPoint.y*.038;
        float mass=billow(p)*.51+billow(p*2.21)*.32+billow(p*5.32)*.17;
        float distanceFade=smoothstep(19.,78.,distance(cloudPoint,cameraPosition));
        float edge=1.-smoothstep(.31,.50,max(abs(cloudUV.x-.5),abs(cloudUV.y-.5)));
        float visibleDepth=smoothstep(.016,.12,abs(normalize(cameraPosition-cloudPoint).y));
        gl_FragColor=vec4(uColor*(.79+mass*.44),edge*distanceFade*visibleDepth*smoothstep(.41,.79,mass)*.48);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  for (const height of levels) {
    const layer = new T.Mesh(geometry, material)
    layer.position.y = height
    layer.renderOrder = 1
    parent.add(layer)
  }
}
