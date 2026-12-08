import * as T from 'three'
import { Fires, Hangings, affects } from '../shared/interactive'
import { skyline } from '../shared/light'
import { outdoor, type OutdoorContext, type OutdoorDetail } from '../shared/outdoor'
import { bridge } from '../shared/structures'
import { fractal, random, smooth } from '../shared/terrain'
import { architecture } from './architecture'
import { forest, height, main, paint, stream, waypoints } from './terrain'
import { water } from './water'

export function createMap() {
  return outdoor({
    id: 'shrine', title: '暮影千鸟居', subtitle: '鸟居参道 · 杉林溪涧 · 山顶拜殿', size: 224,
    tiles: 7, subdivisions: 24, height, paint, waypoints,
    ground: { surface: 'soil', tile: 3.7, stone: 'granite' },
    look: {
      sun: [-.78, .34, .50], sunlight: '#ffd1a3', power: 3.72, shadow: '#9ac2bc', bounce: '#627c66',
      sky: '#657d8e', horizon: '#ebbb8c', haze: '#647570', density: .0063, exposure: 1.08,
    },
    decorate,
  })
}

function decorate(ctx: OutdoorContext): OutdoorDetail {
  const { root, props, materials, particles, height } = ctx
  const rng = random(72201), cloth = new Hangings(root), fires = new Fires(root, particles, 57)
  const shrine = architecture(ctx, cloth), bark = materials.surface('bark')
  const needles = [
    materials.surface('soil', { color: '#435e4c', flatShading: true }),
    materials.surface('soil', { color: '#627347', flatShading: true }),
    materials.surface('soil', { color: '#5d7e61', flatShading: true }),
  ]
  const vermilion = materials.surface('soil', { color: '#de7845', flatShading: true })
  const frond = materials.surface('soil', { color: '#6c8652', side: T.DoubleSide, flatShading: true })
  const pebbles = materials.surface('granite', { color: '#a4b09a' })
  const moss = materials.surface('granite', { color: '#778c50' })
  const woodland: T.Vector3[] = []
  skyline(root, materials, 'granite', 112, .18, ['#6d8078', '#7e969d', '#b1bcbe'], 29, 0)
  function lantern(x: number, z: number, lit = false) {
    const v = shrine.lantern(x, z, height(x, z))
    fires.add(root, v.x, v.y, v.z, lit)
  }
  shrine.gate(new T.Vector3(0, height(0, 70), 70), .01, 1.78, true, true)
  const corridor = 37
  for (let i = 0; i <= corridor; i++) {
    const f = .22 + i / corridor * .632
    const p = main.curve.getPointAt(f), d = main.curve.getTangentAt(f)
    p.y = height(p.x, p.z)
    shrine.gate(p, Math.atan2(d.x, d.z), i % 8 === 0 ? 1.43 : 1.07 + rng() * .12, i % 8 === 0)
    if (i % 6 === 1) {
      const sign = i % 2 ? -1 : 1
      lantern(p.x + d.z * 3.65 * sign, p.z - d.x * 3.65 * sign, i % 12 === 7)
    }
  }
  for (const [x, z, lit] of [[-2.04, 74.6, 0], [3.7, 69, 1], [1.92, 35.8, 0],
    [19.2, 20.6, 0], [29.1, 7.5, 1], [-6.0, -54, 0], [3.3, -64, 1], [-3.5, -65.5, 0]]) lantern(x, z, !!lit)
  for (let i = 0; i < 183; i++) {
    const t = (i + .5) / 183, p = main.curve.getPointAt(t), d = main.curve.getTangentAt(t)
    const yaw = Math.atan2(d.x, d.z), y = height(p.x, p.z), width = t < .85 ? 4.24 : 6.5
    if (t > .955) break
    props.add(props.cube, shrine.stone, p.x, y - .075, p.z, width, .34, .94, yaw, 100)
    props.box(p.x, y - .09, p.z, width * .499, .156, .46, yaw)
    for (const s of [-1, 1]) {
      const x = p.x + d.z * width * .535 * s, z = p.z - d.x * width * .535 * s
      if (i % 2 === 0) props.add(props.stone, moss, x, height(x, z) + .055, z, .52, .30, .79, rng() * 6.28, 83)
    }
  }
  bridge(ctx, new T.Vector3(24.6, 10.67, 14.55), -.44, 9.4, 3.25, materials.surface('wood'), 'wood')
  for (const [x, z] of [[22.55, 18.45], [26.44, 10.10]]) {
    const y = height(x, z)
    props.add(props.stone, shrine.stone, x, y + .23, z, 3.8, .69, 2.1, -.44, 110)
  }
  const leafGeometry = new T.PlaneGeometry(1, 1)
  leafGeometry.rotateX(-Math.PI / 2)
  const leafGround = materials.surface('cloth', { color: '#b66d46', side: T.DoubleSide, alphaTest: .4 })
  for (let i = 0; i < 170; i++) {
    const p = (i % 3 ? forest : main).curve.getPointAt(rng())
    const x = p.x + (rng() - .5) * 11, z = p.z + (rng() - .5) * 11
    const y = height(x, z), scale = .07 + rng() * .13
    props.add(leafGeometry, leafGround, x, y + .033, z, scale, scale, scale * .64, rng() * 6.28, 35, false)
  }
  const redMaple = new Set([812, 815, 819, 825, 831, 837, 840])
  const fronds = groundFrond()
  for (let i = 0; i < 866; i++) {
    let x = 209 * (rng() - .5), z = 209 * (rng() - .5)
    if (i >= 800) {
      const p = forest.curve.getPointAt((i - 800) / 65), d = forest.curve.getTangentAt((i - 800) / 65)
      const sign = i % 2 === 0 ? -1 : 1
      x = p.x + d.z * sign * (4.4 + rng() * 10)
      z = p.z - d.x * sign * (4.4 + rng() * 10)
    }
    const route = main.at(x, z, 11).d, footpath = forest.at(x, z, 9).d
    if (route < 3.7 || footpath < 3.2 || stream.at(x, z, 7).d < 3.0 ||
      (Math.abs(x) < 19 && z < -58 && z > -97)) continue
    const y = height(x, z), angle = rng() * 6.28, appearance = i % 3
    const h = 7.5 + rng() ** .70 * 13.7, width = h * (.195 + rng() * .13), radius = h * (.028 + rng() * .015)
    const mat = redMaple.has(i) || (i > 485 && i % 19 === 0) ? vermilion : needles[appearance]
    props.add(props.trunk, bark, x, y + h * .41, z, radius * 2, h * .87, radius * 2, angle, 151)
    if (Math.min(route, footpath) < 8 || i > 798) {
      props.cylinder(x, y + h * .36, z, radius * .83, h * .42)
      woodland.push(new T.Vector3(x, y, z))
    }
    for (let b = 0; b < 4; b++) {
      const scale = 1.17 - b * .21, cy = y + h * (.50 + b * .12)
      props.add(props.cone, mat, x + Math.cos(angle + b) * width * .13, cy, z + Math.sin(angle + b) * width * .13,
        width * (scale + .15), h * .32, width * (scale + .15), angle + b * 1.1, 150, b > 0)
      if (b < 2 && (i > 700 || i % 4 === 0)) {
        const a = angle + b * 2.7, vx = Math.cos(a) * width * .36, vz = Math.sin(a) * width * .36
        props.beam(new T.Vector3(x, cy - h * .133, z), new T.Vector3(x + vx, cy, z + vz), radius * .45, radius * .39, bark, 95, props.trunk)
        props.add(props.stone, mat, x + vx, cy, z + vz, width * .71, h * .21, width * .62, a, 114)
      }
    }
  }
  for (let i = 0; i < 440; i++) {
    const nearby = (i % 2 ? main : forest).curve.getPointAt(rng())
    const x = nearby.x + (rng() - .5) * 28, z = nearby.z + (rng() - .5) * 28
    const d = Math.min(main.at(x, z, 9).d, forest.at(x, z, 9).d)
    if (Math.hypot(x - 19, z - 26) < 4.6 || d < 2.7 || (Math.abs(x) < 15 && z < -61) || stream.at(x, z, 5).d < 1.75) continue
    const y = height(x, z), s = .44 + rng() ** 2 * 2.8
    if (i % 5 === 0) {
      props.add(props.stone, pebbles, x, y + s * .21, z, s * 1.58, s, s, rng() * 6.28, 110)
      props.add(props.stone, moss, x - .08, y + s * .48, z, s * 1.42, s * .39, s, rng(), 110)
      if (s > 1.1) props.cylinder(x, y + s * .28, z, s * .45, s * .26)
    } else {
      props.add(fronds, frond, x, y + .04, z, s * .61, s * .51, s * .71, rng() * 6.28, 67, false)
    }
  }
  for (let i = 0; i < 52; i++) {
    const p = stream.curve.getPointAt(rng()), d = stream.curve.getTangentAt(rng()), sign = i % 2 === 0 ? -1 : 1
    const x = p.x + d.z * sign * (1.24 + rng() * 2), z = p.z - d.x * sign * (1.24 + rng() * 2)
    const y = height(x, z), s = .48 + rng() * 1.28
    props.add(props.stone, pebbles, x, y + .12, z, s, s * .6, s * 1.24, rng() * 6.28, 92)
  }
  shrine.hall()
  const clock = { value: 0 }, ripple = water(root, clock)
  shafts(root, new T.Vector3(...ctx.sky.sun).normalize())
  valleyHaze(root, clock)
  let count = 0, splashes = 0, waterIn = 0, leavesIn = 0, contact = false, inWater = false, name = '', last = -10
  const tmp = new T.Vector3()
  const announce = (message: string) => { name = message; last = clock.value }
  return {
    update(dt, time, p, v, cam, frame) {
      clock.value = time
      fires.update(dt, time, cam.position)
      const touching = cloth.update(dt, time, p, cam.position, .37)
      shrine.ropeStep(dt, p)
      waterIn -= dt
      leavesIn -= dt
      if (frame.mode === 'fly') return
      const creek = stream.at(p.x, p.z, 4)
      inWater = creek.d < 1.91 && p.y < creek.y + .19 && p.y > creek.y - .85
      if (inWater && waterIn <= 0 && Math.hypot(v.x, v.z) > .85) {
        tmp.set(p.x, creek.y + .07, p.z)
        ripple(tmp, time)
        particles.spray('water', tmp, 14, '#acf1d8', .24, 1.20, .61, .105, v.x * .11, v.z * .11, .61)
        ctx.play('water')
        waterIn = .24
        splashes++
        announce('溪水 · 涟漪')
      }
      if (fires.ignite(p, time)) { ctx.play('fire'); announce('石灯笼已点亮') }
      if (touching && !contact) { count++; announce('纸垂随步摇动') }
      contact = touching
      if (leavesIn <= 0 && Math.min(forest.at(p.x, p.z, 15).d, main.at(p.x, p.z, 15).d) < 12) {
        tmp.copy(p).add(new T.Vector3(2.0, 1.7 + rng() * 3.8, -4 + rng() * 7.8))
        particles.spray('leaf', tmp, 4, rng() > .43 ? '#df6a35' : '#b23c23', 2.45, .40, 4.1, .21, -.40, .41, -.30)
        leavesIn = .24
      }
    },
    slash(slash) {
      if (fires.ignite(slash.origin, clock.value, slash)) { ctx.play('fire'); announce('刀风点亮石灯笼') }
      const flutter = cloth.disturb(slash), bell = shrine.strike(slash)
      const creek = stream.at(slash.origin.x, slash.origin.z, 4)
      if (creek.d < 2.5 && slash.origin.y < creek.y + .34) ripple(slash.origin, clock.value)
      const nearby = woodland.some(t => affects(slash, t, 6.4)) || forest.at(slash.origin.x, slash.origin.z, 10).d < 6
      if (nearby || flutter || bell) {
        tmp.copy(slash.origin).addScaledVector(slash.forward, 1.46)
        tmp.y += .34
        particles.spray('leaf', tmp, 31, '#f07d42', 1.21, 2.7, 2.7, .27, slash.forward.x * 3.2, slash.forward.z * 3.2, .5)
        count += Math.max(1, flutter + +bell)
        ctx.play('leaf')
        announce(bell ? '铜铃与注连绳' : '刀风卷叶')
      }
    },
    activity() {
      return { name: clock.value - last < 3.1 ? name : inWater ? '浅溪' : '自由探索',
        surface: inWater ? '浅溪' : '参道', lit: fires.count, disturbed: count, prints: 0, splashes }
    },
  }
}

function groundFrond() {
  const vertices: number[] = [], uvs: number[] = []
  for (let strand = 0; strand < 7; strand++) {
    const a = strand * Math.PI * 2 / 7, dx = Math.cos(a), dz = Math.sin(a)
    for (let leaf = 1; leaf <= 4; leaf++) {
      const u = leaf / 5, x = u * dx, y = Math.sin(u * 1.8) * .56, z = u * dz
      for (const side of [-1, 1]) {
        vertices.push(x * .83, y * .85, z * .83, x + side * dz * .24, y - .10, z - side * dx * .24,
          x + dx * .21, y + .047, z + dz * .21)
        uvs.push(0, 0, 1, 0, .5, 1)
      }
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  g.computeVertexNormals()
  return g
}
function valleyHaze(root: T.Group, time: { value: number }) {
  const floor = new T.PlaneGeometry(176, 174)
  floor.rotateX(-Math.PI / 2)
  const material = new T.ShaderMaterial({
    side: T.DoubleSide, transparent: true, depthWrite: false,
    uniforms: { uTime: time },
    vertexShader: `
      varying vec2 tex;
      varying vec3 spot;
      void main() {
        tex = uv; spot = (modelMatrix * vec4(position,1.)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(spot,1.);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec2 tex;
      varying vec3 spot;
      float fogHash(vec2 p) { return fract(sin(dot(p, vec2(81.1, 176.8))) * 16492.69); }
      float fogTex(vec2 p) {
        vec2 i = floor(p), f = smoothstep(0., 1., fract(p));
        return mix(mix(fogHash(i),fogHash(i+vec2(1.,0.)),f.x),mix(fogHash(i+vec2(0.,1.)),fogHash(i+1.),f.x),f.y);
      }
      void main() {
        vec2 p = spot.xz * vec2(.067,.036) + vec2(uTime * .014, 0.);
        float field = fogTex(p) * .72 + fogTex(p * 2.1) * .28;
        float boundary = 1. - smoothstep(.30,.50,max(abs(tex.x-.5),abs(tex.y-.5)));
        float overlook = smoothstep(25., 37., cameraPosition.y) * smoothstep(17., 40., distance(cameraPosition, spot));
        gl_FragColor = vec4(.72, .76, .66, overlook * boundary * smoothstep(.26,.84,field) * .48);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  for (const [x, y, z] of [[-23, 18.5, 38], [27, 12.5, 66]]) {
    const mist = new T.Mesh(floor, material)
    mist.position.set(x, y, z)
    mist.renderOrder = 1
    root.add(mist)
  }
}
function shafts(root: T.Group, sun: T.Vector3) {
  const g = new T.CylinderGeometry(.35, 1.9, 23, 12, 1, true)
  const mat = new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
    vertexShader: `
      varying vec2 tex;
      void main() { tex = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }
    `,
    fragmentShader: `
      varying vec2 tex;
      void main() {
        float a = pow(sin(tex.y * 3.14159), 1.8) * (.41 + sin(tex.x * 23.) * .16);
        gl_FragColor = vec4(.92, .52, .24, a * .054);
      }
    `,
  })
  for (const [x, y, z] of [[-21, 12, 30], [-15, 18, 13], [-8, 20, -4], [18, 15, 26], [28, 17, 7]]) {
    const shaft = new T.Mesh(g, mat)
    shaft.setRotationFromQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), sun))
    shaft.position.set(x, y, z).addScaledVector(sun, 8)
    shaft.renderOrder = 2
    root.add(shaft)
  }
}

