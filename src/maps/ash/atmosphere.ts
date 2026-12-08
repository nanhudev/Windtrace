import * as T from 'three'
import { ashHeight } from './terrain'

// Measured from the ground toward the present-day sun. Its shadows travel
// northeast, across (and often through) the southward archival projections.
const sunlight = new T.Vector3(-.855, .348, .383).normalize()
const paleSky = new T.Color('#b5c2c7')

function horizonEnvelope() {
  const geometry = new T.BufferGeometry()
  const positions: number[] = [], colors: number[] = [], indices: number[] = []
  const half = 140, sideSegments = 112, perimeter = sideSegments * 4
  const rims = [0, 5, 16, 30, 49, 69, 83, 94, 109, 125, 153, 181, 204, 228, 267, 319]
  const edgeColor = new T.Color('#9c9d95'), firstColor = new T.Color('#8f9694')
  const farColor = new T.Color('#818f98'), tint = new T.Color()
  const ridge = (angle: number, layer: number) => {
    const a = angle + layer * 1.17
    // Long backs separated by scooped saddles, with just enough asymmetry to
    // read as two receding ridges rather than a repeating ring of peaks.
    const backbone = .46 + .21*Math.sin(3*a + .4) + .16*Math.cos(5*a - .8)
      + .11*Math.sin(8*a + .7*Math.sin(a)) + .055*Math.cos(13*a + .4)
    return Math.pow(Math.max(.09, backbone), .78)
  }
  for (let j = 0; j < rims.length; j++) {
    for (let i = 0; i < perimeter; i++) {
      const side = Math.floor(i / sideSegments), u = (i % sideSegments) * 2.5 - half
      const x = side === 0 ? u : side === 1 ? half : side === 2 ? -u : -half
      const z = side === 0 ? -half : side === 1 ? u : side === 2 ? half : -u
      const angle = Math.atan2(z,x)
      const delta = rims[j]
      const boundary = ashHeight(x,z)
      const sx = Math.cos(angle), sz = Math.sin(angle)
      const d = delta * (1.+.11 * Math.cos(3.*angle-.4))
      const h1 = 12 + 35*ridge(angle, 1), h2 = 21 + 52*ridge(angle, 2)
      const cut = Math.sin(9*angle+.8*Math.cos(3*angle))
      const ledge = Math.max(0, Math.sin(15*angle+1.3))**3
      const shoulder = 88 + 13*Math.cos(4*angle) + 6*cut - 3*ledge
      const firstSlope = (d - shoulder) / (22 + 4*cut)
      const first = Math.exp(-1.1 * firstSlope * firstSlope)
      const farSlope = (d - 211 + 19*Math.cos(3*angle) - 9*Math.sin(8*angle+.9)) / 47
      const second = Math.exp(-farSlope * farSlope)
      const f = T.MathUtils.smoothstep(d, 0, 49)
      const floor = T.MathUtils.lerp(boundary, 1.5+5*Math.sin(3*angle+.53), f)
      const bench = Math.exp(-(((d - shoulder + 22) / 9)**2))
      const accent = bench * (3.6 + 2.4*cut)
      const y = floor + first*(h1 - 3.4*ledge) + second*h2 + accent
      positions.push(x + sx*d, y, z + sz*d)
      tint.copy(edgeColor).lerp(firstColor, f).lerp(farColor, T.MathUtils.smoothstep(d, 75, 209))
        .multiplyScalar(.94 + .06*ridge(angle,3) - .08*bench + .045*cut*first)
      colors.push(tint.r,tint.g,tint.b)
      if (!j) continue
      const a = (j-1)*perimeter+i, b = (j-1)*perimeter+(i+1)%perimeter
      const c = a+perimeter, e = b+perimeter
      indices.push(a, b, c, b, e, c)
    }
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors,3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const material = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
  material.onBeforeCompile = shader => {
    // Distant slopes must also exist behind the 320 m formal-game camera.
    // Give the farthest layer its proper atmospheric depth before clipping Z.
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
      #include <project_vertex>
      gl_Position.z = min(gl_Position.z,gl_Position.w*.99992);
    `)
  }
  const mesh = new T.Mesh(geometry, material)
  mesh.name = '旧町以外 · 双层远岸'
  mesh.frustumCulled = false
  return mesh
}

function makeSky(clock: { value: number }) {
  const geometry = new T.SphereGeometry(1, 36, 14)
  const material = new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, fog: false,
    uniforms: { uSun: { value: sunlight }, uTime: clock },
    vertexShader: /* glsl */`
      varying vec3 vSkyDirection;
      void main() {
        vSkyDirection = position;
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(position,1.);
        gl_Position = clip.xyww;
      }
    `,
    fragmentShader: /* glsl */`
      varying vec3 vSkyDirection;
      uniform vec3 uSun;
      uniform float uTime;
      float ashGauss(float offset) { return exp(-offset*offset); }
      float ashValue(vec2 v) {
        vec3 q = fract(vec3(v.xyx)*vec3(.1031,.11369,.13787));
        q += dot(q,q.yzx+19.19);
        return fract((q.x+q.y)*q.z);
      }
      float ashVapor(vec2 p) {
        vec2 k=floor(p), f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(ashValue(k),ashValue(k+vec2(1.,0.)),f.x),
                   mix(ashValue(k+vec2(0.,1.)),ashValue(k+1.),f.x),f.y);
      }
      void main() {
        vec3 d = normalize(vSkyDirection);
        float h = max(d.y,0.);
        float angle = atan(d.z,d.x);
        // At a standing eye the top of the frame only reaches ~24 degrees.
        // Put the celadon/slate ceiling there, leaving the haze at eye level.
        float zenith = 1.-exp(-5.5*h);
        vec3 light = mix(vec3(1.20,1.25,1.24),vec3(.114,.168,.231),zenith);
        float aspect = dot(d.xz,vec2(-.91,.41));
        light *= .92+.085*aspect;
        // Cirrostratus layers with long silver lower lips and broader, leaden
        // bellies. Each silhouette stretches and tapers independently.
        float t = uTime*.00092;
        float longWave = .066*sin(2.*angle+.43+t) + .031*cos(4.*angle-.72+t)
                       + .013*sin(7.*angle+sin(3.*angle)+t);
        vec2 deck=d.xz/(h+.21);
        vec2 wind=vec2(deck.x+.43*deck.y,deck.y-.43*deck.x);
        // A flowing density field breaks the long banks into separate,
        // brushed-out pieces. The smallest eddies span several visual degrees.
        vec2 flow=wind*vec2(1.35,2.65)+vec2(t*1.4,3.18);
        float plume=ashVapor(flow+vec2(.77*ashVapor(flow*.64+9.3),.28));
        float feather=.58*plume+.27*ashVapor(flow*vec2(2.12,2.65)+12.7)
                            +.15*ashVapor(flow*vec2(4.1,4.52)+6.2);
        float wafer = h - (.179+longWave+.040*(plume-.5));
        float gate = (.31+.60*smoothstep(-.9,.64,cos(angle*2.-.51+t))) * smoothstep(.20,.61,feather);
        float scarp = .047+.021*cos(3.*angle+.34);
        float roof = ashGauss((wafer-.043)/scarp);
        light = mix(light,vec3(.18,.240,.293),roof*gate*.84);
        float lip = ashGauss((wafer+.010)/(.012+.007*(1.+sin(4.*angle))));
        light = mix(light,vec3(1.05,1.10,1.12),lip*gate*.71);
        float hairline = ashGauss((wafer+.035+.008*sin(3.*angle))/.0068);
        light = mix(light,vec3(.83,.90,.93),hairline*gate*.39);
        float highWave = .052*sin(2.*angle-1.37+t)+.018*sin(6.*angle+1.2);
        float wisp = ashGauss((h-.355-highWave-.077*(feather-.50))/(.030+.011*cos(5.*angle)));
        float stream = clamp(.52+.48*cos(2.*angle+1.13),0.,1.);
        light = mix(light,vec3(.66,.76,.80),wisp*stream*.53*smoothstep(.18,.60,feather));
        // Very high translucent ice streaks weave over the darker ceiling.
        float filaments = smoothstep(.40,.78,feather);
        light = mix(light,vec3(.62,.70,.76),
          filaments * .28 * smoothstep(.16,.40,h) * (1.-smoothstep(.64,.96,h)));
        // At the bottom of the sky the dense optical path hides the stratus.
        float horizon = ashGauss((h-.009)*14.);
        light += vec3(.099,.082,.062)*horizon;
        float forward = clamp(dot(d,uSun),0.,1.);
        float theta = length(d-uSun);
        // A narrow, cold solar disc framed by broader forward scattering.
        float disc = 1.-smoothstep(.0095,.0095+max(fwidth(theta)*1.25,.00038),theta);
        float aerosol = .24*pow(forward,13.) + .20*exp(-theta*12.);
        light += vec3(1.07,1.025,.95)*(aerosol + disc*4.8);
        gl_FragColor=vec4(light,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const sky = new T.Mesh(geometry,material)
  sky.name = '铅白天幕'
  sky.frustumCulled = false
  sky.renderOrder = -100
  return sky
}

function skyProbe(renderer: T.WebGLRenderer) {
  const width = 128, height = 64
  const pixels = new Uint16Array(width*height*4)
  for (let y=0; y<height; y++) {
    const altitude = ((y+.5)/height-.5)*Math.PI
    const dy=Math.sin(altitude), radial=Math.cos(altitude)
    for (let x=0; x<width; x++) {
      const azimuth=((x+.5)/width-.5)*Math.PI*2.
      const align=Math.max(0, Math.cos(azimuth)*radial*sunlight.x + dy*sunlight.y + Math.sin(azimuth)*radial*sunlight.z)
      const nearHorizon=Math.exp(-Math.abs(dy)*4.)
      const sky=Math.max(0,dy), lobe=align**48*.85 + align**420*4.
      const base=.12+.54*sky+.29*nearHorizon
      const i=(y*width+x)*4
      pixels[i]=T.DataUtils.toHalfFloat(base*.91+lobe)
      pixels[i+1]=T.DataUtils.toHalfFloat(base+lobe*.99)
      pixels[i+2]=T.DataUtils.toHalfFloat(base*1.13+lobe*.96)
      pixels[i+3]=T.DataUtils.toHalfFloat(1)
    }
  }
  const source = new T.DataTexture(pixels,width,height,T.RGBAFormat,T.HalfFloatType)
  source.mapping = T.EquirectangularReflectionMapping
  source.needsUpdate = true
  const generator = new T.PMREMGenerator(renderer)
  try { return generator.fromEquirectangular(source) }
  finally { source.dispose(); generator.dispose() }
}

function ashDrift(clock: { value: number }) {
  const count = 110, geometry = new T.InstancedBufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute([-.32,-.72,0, .42,-.24,0, -.12,.92,0],3))
  const seeds = new Float32Array(count*4)
  let state = 0x4e24cff1
  for (let i=0; i<seeds.length; i++) {
    state = (Math.imul(1664525,state)+1013904223) >>> 0
    seeds[i] = state / 4294967296
  }
  geometry.setAttribute('ashSeed', new T.InstancedBufferAttribute(seeds,4))
  geometry.instanceCount = count
  const uniforms = { uTime: clock, uWalker: { value:new T.Vector3() }, uNear: { value:0 }, uSun: { value:sunlight } }
  const material = new T.ShaderMaterial({
    side: T.DoubleSide, transparent:true, forceSinglePass:true, depthWrite:false, uniforms,
    vertexShader: /* glsl */`
      attribute vec4 ashSeed;
      uniform vec3 uWalker, uSun;
      uniform float uTime, uNear;
      varying float opacity;
      void main() {
        vec2 drift = vec2(uTime*.19,-uTime*.073) + 18.*ashSeed.xy;
        vec2 delta = mod(drift-uWalker.xz+9.,18.)-9.;
        float height = .1+pow(ashSeed.z,1.55)*5.9 + .14*sin(uTime*.36+ashSeed.w*32.);
        float r = length(delta);
        float turn = uNear*(1.-smoothstep(.5,4.7,r));
        float phase = turn*(.28+sin(uTime*.71 + ashSeed.w*3.)*.30);
        delta = mat2(cos(phase),sin(phase),-sin(phase),cos(phase))*delta;
        vec3 center = uWalker+vec3(delta.x, height + turn*(.2+.18*sin(uTime*.82+ashSeed.x*5.)), delta.y);
        vec4 mv = viewMatrix*vec4(center,1.);
        float twist = uTime*(.18+.12*ashSeed.w)+ashSeed.x*38.;
        float radius = .006 + .007*ashSeed.w + max(0.,-mv.z)*.00032;
        mv.xy += mat2(cos(twist),sin(twist),-sin(twist),cos(twist))*position.xy*radius;
        vec3 sight = normalize(center-cameraPosition);
        float grazing = smoothstep(-.31,.89,dot(sight,uSun));
        opacity = (1.-smoothstep(6.3,8.85,max(abs(delta.x),abs(delta.y))))
                * smoothstep(.5,1.8,-mv.z) * (.026+.49*grazing+.24*turn);
        gl_Position=projectionMatrix*mv;
      }
    `,
    fragmentShader: /* glsl */`
      varying float opacity;
      void main() {
        gl_FragColor=vec4(.72,.76,.76,opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const mesh = new T.Mesh(geometry,material)
  mesh.name = '受风白灰'
  mesh.renderOrder = 2
  mesh.frustumCulled = false
  return { mesh, uniforms }
}

export function createAtmosphere(scene: T.Scene, renderer: T.WebGLRenderer, clock = { value:0 }) {
  const previous = { background:scene.background, environment:scene.environment, fog:scene.fog,
    intensity:scene.environmentIntensity }
  const scenery = new T.Group(), sky = makeSky(clock), horizon = horizonEnvelope()
  const dust = ashDrift(clock), env = skyProbe(renderer)
  const fog = new T.FogExp2('#c7d0d2', .0051)
  const sun = new T.DirectionalLight('#fff6e7', 4.28)
  const fill = new T.HemisphereLight('#a8bdd1', '#495964', .43)
  const half = 62, distance = 144
  sun.userData.minimumShadowSize = 2048
  sun.castShadow = true
  sun.shadow.mapSize.set(2048,2048)
  const lens = sun.shadow.camera
  lens.left = lens.bottom = -half
  lens.right = lens.top = half
  lens.near = .6
  lens.far = 273
  lens.updateProjectionMatrix()
  sun.shadow.bias = -.00012
  sun.shadow.normalBias = .041
  sun.shadow.radius = 1.4
  scenery.name = '留影残墟 · 天光'
  scenery.add(sun,sun.target,fill,sky,horizon,dust.mesh)
  scene.add(scenery)
  scene.fog = fog
  scene.background = paleSky
  scene.environment = env.texture
  scene.environmentIntensity = .24
  // Both render paths own their own tone mapping; this works before ACES
  // in the full game's HDR film pass as well as the preview renderer.
  renderer.toneMappingExposure = 1.
  const lightRight = new T.Vector3().crossVectors(new T.Vector3(0,1,0), sunlight).normalize()
  const lightUp = new T.Vector3().crossVectors(sunlight,lightRight).normalize()
  const focus = new T.Vector3()
  const positionSun = (target: T.Vector3) => {
    const texel = 2*half / sun.shadow.mapSize.x
    const x = target.dot(lightRight), y = target.dot(lightUp)
    focus.copy(target).addScaledVector(lightRight,Math.round(x/texel)*texel-x)
      .addScaledVector(lightUp,Math.round(y/texel)*texel-y)
    sun.target.position.copy(focus)
    sun.position.copy(focus).addScaledVector(sunlight,distance)
  }
  positionSun(new T.Vector3(-17,8,109))
  let disposed = false
  return {
    update(_dt:number,time:number,player:T.Vector3,camera:T.PerspectiveCamera,proximity:number) {
      clock.value = time
      sky.position.copy(camera.position)
      dust.uniforms.uWalker.value.copy(player)
      dust.uniforms.uNear.value = proximity
      positionSun(player)
    },
    dispose() {
      if (disposed) return
      disposed = true
      scenery.removeFromParent()
      for (const mesh of [sky,horizon,dust.mesh]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
      sun.dispose()
      if (scene.environment === env.texture) {
        scene.environment = previous.environment
        scene.environmentIntensity = previous.intensity
      }
      if (scene.background === paleSky) scene.background = previous.background
      if (scene.fog === fog) scene.fog = previous.fog
      env.dispose()
    },
  }
}
