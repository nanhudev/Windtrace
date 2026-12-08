import * as T from 'three'
import type { OutdoorContext } from '../shared/outdoor'
import { Hangings, Spring } from '../shared/interactive'
import { local, meshAt } from '../shared/props'
import { clamp } from '../shared/terrain'
import type { Slash } from '../shared/interactive'
import { affects } from '../shared/interactive'

export function architecture(ctx: OutdoorContext, cloth: Hangings) {
  const { root, props, materials } = ctx
  const red = materials.surface('lacquer'), dark = materials.surface('wood', { color: '#c4ae9e' })
  const stone = materials.surface('granite'), tiled = materials.surface('basalt', { color: '#7d9287', side: T.DoubleSide })
  const iron = materials.surface('basalt', { color: '#78634e' })
  const brass = materials.surface('wood', { color: '#efc577', metalness: .49, roughness: .68 })
  const ropeMat = materials.surface('cloth', { color: '#cc9c67' })
  const paper = materials.surface('cloth', { color: '#f4dfb6', side: T.DoubleSide, vertexColors: true })
  const cap = curvedBeam()
  const lichen = materials.surface('granite', { color: '#9cac83' })
  const shaft = new T.CylinderGeometry(.43, .5, 1, 10)
  const knob = new T.SphereGeometry(.5, 8, 5)
  const knobFoot = new T.CylinderGeometry(.28, .50, 1, 7)
  function gate(p: T.Vector3, angle: number, s: number, large: boolean, mossy = false) {
    const timbers = mossy ? lichen : red
    const add = (g: T.BufferGeometry, m: T.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
      const v = local(p, angle, x * s, y * s, z * s)
      props.add(g, m, v.x, v.y, v.z, sx * s, sy * s, sz * s, angle, 172)
      return v
    }
    for (const sign of [-1, 1]) {
      const x = 1.75 * sign
      const v = add(shaft, timbers, x, 1.5, 0, .39, 3.64, .39)
      props.cylinder(v.x, v.y, v.z, .20 * s, 1.8 * s)
      add(knobFoot, stone, x, .05, 0, .65, .62, .65)
      add(shaft, iron, x, .51, 0, .43, .41, .43)
      add(props.cube, dark, x, 2.61, 0, .53, .15, .43)
    }
    add(props.cube, timbers, 0, 2.67, 0, 4.62, .23, .36)
    add(cap, timbers, 0, 3.34, 0, 1.02, .72, .52)
    add(cap, mossy ? lichen : tiled, 0, 3.53, 0, 1.11, .53, .65)
    add(props.cube, dark, 0, 3.00, .04, .36, .62, .22)
    if (large) {
      add(props.cube, brass, 0, 3.00, .17, .27, .51, .055)
      for (const x of [-.80, -.35, .35, .80]) cloth.add(paper, local(p, angle, x * s, 2.54 * s, .08), .26 * s, .51 * s, angle, true)
    }
  }
  function lantern(x: number, z: number, y: number) {
    props.add(knobFoot, stone, x, y + .10, z, 1.01, .32, .89)
    props.add(shaft, stone, x, y + .61, z, .35, 1.04, .35)
    props.add(props.cube, stone, x, y + 1.14, z, .74, .21, .73)
    for (const ox of [-.25, .25]) for (const oz of [-.23, .23]) {
      props.add(props.cube, stone, x + ox, y + 1.45, z + oz, .15, .58, .15)
    }
    props.add(knobFoot, stone, x, y + 1.80, z, 1.06, .31, 1.03)
    props.add(knob, stone, x, y + 1.99, z, .31, .37, .31)
    props.cylinder(x, y + .55, z, .32, .59)
    return new T.Vector3(x, y + 1.43, z)
  }
  const ropePivot = new T.Group(), spring = new Spring()
  const shrineP = new T.Vector3(0, 36.31, -78.5)
  function hall() {
    const { x, y, z } = shrineP
    props.add(props.cube, stone, x, y - .11, z, 26, .68, 17, 0, 230)
    props.add(props.cube, stone, x, y + .29, z, 24.8, .48, 15.5, 0, 230)
    props.box(x, y + .29, z, 12.4, .24, 7.75)
    for (let step = 0; step < 5; step++) {
      props.add(props.cube, stone, x, y + .02 * step, z + 9.7 - step * .45, 14.3 - step * .2, .20 + .095 * step, .55, 0, 180)
      props.box(x, y + .02 * step, z + 9.7 - step * .45, 7.1 - step * .10, .10 + .0475 * step, .28)
    }
    for (const zz of [-6.9, .3, 6.5]) for (const xx of [-10.6, -6.4, -2.1, 2.1, 6.4, 10.6]) {
      props.add(shaft, red, xx, y + 3.31, z + zz, .84, 5.64, .85, 0, 230)
      props.cylinder(xx, y + 3, z + zz, .41, 2.7)
      props.add(knobFoot, stone, xx, y + .75, z + zz, 1.20, .46, 1.13, 0, 230)
      props.add(props.cube, dark, xx, y + 5.46, z + zz, 1.47, .37, 1.28, 0, 230)
      props.add(props.cube, red, xx, y + 5.87, z + zz, 1.86, .44, 1.62, 0, 230)
      props.add(props.cube, brass, xx, y + 1.11, z + zz, .90, .19, .92)
    }
    // The monumental timber backdrop closes off the rear of the outdoor worship terrace.
    props.add(props.cube, dark, 0, y + 2.98, z - 3.4, 20.7, 4.8, 5.44, 0, 225)
    props.box(0, y + 2.98, z - 3.4, 10.35, 2.4, 2.72)
    for (let xx = -10; xx <= 10; xx += .49) {
      props.add(props.cube, Math.abs(xx) > 7 ? red : dark, xx, y + 2.98, z - .62, .44, 4.7, .17, 0, 225)
      props.add(props.cube, brass, xx, y + 4.85, z - .50, .14, .12, .10, 0, 225)
    }
    for (const zz of [-7.4, .3, 6.6]) {
      props.add(props.cube, red, 0, y + 5.82, z + zz, 23.3, .47, .84, 0, 230)
      props.add(props.cube, dark, 0, y + 6.23, z + zz, 24, .32, .57, 0, 230)
    }
    roof(28, 19, 6.2, 5.1, y + 6.25, z, x, false)
    roof(18.5, 11, 3.6, 3.2, y + 10.1, z - .5, x, true)
    const platformZ = z + 7.6
    const line = (offset: number, twist: number) => new T.CatmullRomCurve3(Array.from({ length: 49 }, (_, i) => {
      const t = i / 48, k = t * 2 - 1, spin = t * 82 + twist
      const strand = .15 * (1 - k * k) + .073
      return new T.Vector3(k * 7.5, .72 * k * k + offset + Math.sin(spin) * strand, Math.cos(spin) * strand)
    }))
    ropePivot.position.set(0, y + 4.15, platformZ)
    root.add(ropePivot)
    for (let i = 0; i < 5; i++) meshAt(ropePivot, new T.TubeGeometry(line(0, i * Math.PI * .4), 81, .109, 6, false), ropeMat, 0, 0, 0)
    for (let i = -5; i <= 5; i++) {
      const p = new T.Vector3(i * 1.22, y + 4.14 + (i / 6) ** 2 * .72, platformZ + .10)
      cloth.add(paper, p, .45, .83 + .13 * Math.abs(i % 3), 0, true)
      if (i % 2 === 0) {
        meshAt(ropePivot, props.cone, ropeMat, p.x, p.y - ropePivot.position.y - .32, .09, .26, .66, .26)
      }
    }
    const bell = new T.LatheGeometry([
      new T.Vector2(.35, 0), new T.Vector2(.40, .12), new T.Vector2(.34, .16), new T.Vector2(.28, .56),
      new T.Vector2(.14, .72), new T.Vector2(.078, .82),
    ], 17)
    meshAt(ropePivot, bell, brass, 0, -.97, 0, 1.7, 1.4, 1.7)
    meshAt(ropePivot, props.trunk, ropeMat, 0, -1.51, .11, .085, 1.14, .085)
    props.add(props.cube, stone, 0, y + .27, platformZ, 3.7, .60, 2.2, 0, 210)
    props.box(0, y + .28, platformZ, 1.85, .30, 1.10)
  }
  function roof(w: number, depth: number, raise: number, curvature: number, base: number, z: number, x: number, top: boolean) {
    const positions: number[] = [], uv: number[] = [], ids: number[] = [], side = 14, rows = 14
    const yAt = (u: number, v: number) => base + (1 - Math.pow(Math.abs(v), .58)) * raise +
      Math.pow(Math.abs(u), 5) * (curvature * .32 + Math.abs(v) * 1.08)
    for (let row = 0; row <= rows; row++) for (let column = 0; column <= side; column++) {
      const u = column / side * 2 - 1, v = row / rows * 2 - 1, n = row * (side + 1) + column
      positions.push(x + u * w * .5, yAt(u, v), z + v * depth * .5)
      uv.push(u * w * .27, v * depth * .25)
      if (row < rows && column < side) ids.push(n, n + side + 1, n + 1, n + 1, n + side + 1, n + side + 2)
    }
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    geometry.setIndex(ids)
    geometry.computeVertexNormals()
    meshAt(root, geometry, tiled, 0, 0, 0)
    for (const v of [-1, 0, 1]) {
      const line = new T.CatmullRomCurve3(Array.from({ length: 29 }, (_, j) => {
        const u = j / 14 - 1
        return new T.Vector3(x + u * w * .5, yAt(u, v) + .06, z + v * depth * .5)
      }))
      meshAt(root, new T.TubeGeometry(line, 32, v === 0 ? .16 : .22, 7, false), v === 0 ? brass : dark, 0, 0, 0)
    }
    for (let u = -.95; u <= .98; u += top ? .089 : .056) {
      for (const v of [-1, 1]) {
        const a = new T.Vector3(x + u * w * .5, yAt(u, v) + .01, z + v * depth * .5)
        const b = new T.Vector3(x + u * w * .5, yAt(u, v * .71) + .025, z + v * depth * .355)
        props.beam(a, b, .115, .13, tiled, 145)
      }
    }
    for (const s of [-1, 1]) {
      props.add(knobFoot, brass, x + s * (w * .51), yAt(s, 0) + .42, z, .77, 1.10, .63, 0, 225)
      props.add(cap, red, x + s * w * .37, base - .52, z + depth * .36, .84, 1.97, .63, s * Math.PI * .27, 180)
    }
  }
  function ropeStep(dt: number, p: T.Vector3) {
    if (Math.abs(p.x) < 2 && Math.abs(p.z - ropePivot.position.z) < 1.1 && p.y > shrineP.y - .3) spring.kick(dt * .9)
    ropePivot.rotation.x = clamp(spring.step(dt), -.28, .28)
  }
  function strike(slash: Slash) {
    const target = ropePivot.position.clone().add(new T.Vector3(0, -2.2, 0))
    if (!affects(slash, target, 5)) return false
    spring.kick(4.2)
    ctx.play('bell')
    return true
  }
  return { gate, lantern, hall, stone, ropeStep, strike }
}

function curvedBeam() {
  const outline = new T.Shape()
  outline.moveTo(-2.39, .34)
  outline.quadraticCurveTo(-1.59, .075, -1.0, .065)
  outline.lineTo(1, .065)
  outline.quadraticCurveTo(1.59, .075, 2.39, .34)
  outline.lineTo(2.46, .04)
  outline.quadraticCurveTo(1.83, -.224, 1, -.235)
  outline.lineTo(-1, -.235)
  outline.quadraticCurveTo(-1.83, -.224, -2.46, .04)
  const geometry = new T.ExtrudeGeometry(outline, { depth: 1, bevelEnabled: true, bevelThickness: .055, bevelSize: .055, bevelSegments: 1, curveSegments: 6 })
  geometry.translate(0, 0, -.5)
  return geometry
}

