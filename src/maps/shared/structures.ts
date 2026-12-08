import * as T from 'three'
import type { OutdoorContext } from './outdoor'
import { local } from './props'
import { mix } from './terrain'

export function bridge(ctx: OutdoorContext, center: T.Vector3, yaw: number, length: number, width: number,
  material: T.Material, style: 'wood' | 'stone', missing: readonly number[] = []) {
  const { props } = ctx
  const count = Math.ceil(length / (style === 'wood' ? .50 : .93)), span = length / count, deck = .17
  const side = style === 'wood' ? .13 : .22
  for (let i = 0; i < count; i++) {
    if (missing.includes(i)) continue
    const t = (i + .5) / count
    const p = local(center, yaw, 0, -deck * .5 - (2 * t - 1) ** 2 * .29, (t - .5) * length)
    props.add(props.cube, material, p.x, p.y, p.z, width, deck, span + .035, yaw)
    props.box(p.x, p.y, p.z, width * .5, deck * .5, span * .52, yaw)
    if (i % (style === 'wood' ? 4 : 2) !== 0) continue
    for (const s of [-1, 1]) {
      const foot = local(p, yaw, width * .48 * s, .39, 0)
      props.add(props.cube, material, foot.x, foot.y, foot.z, side, .91, side, yaw)
    }
  }
  if (!missing.length) {
    for (const s of [-1, 1]) {
      const a = local(center, yaw, s * width * .48, .57, -length * .49)
      const b = local(center, yaw, s * width * .48, .57, length * .49)
      props.beam(a, b, side, side, material, 180, props.cube, true)
    }
  }
}

export function archGeometry(span: number, height: number, thickness: number, depth: number) {
  const shape = new T.Shape()
  const curve = (x: number, lift: number) => height * Math.sqrt(Math.max(0, 1 - (x / (span * .5)) ** 2)) + lift
  shape.moveTo(-span / 2 - thickness, -.35)
  for (let i = 0; i <= 28; i++) {
    const u = i / 28, angle = Math.PI * (1 - u)
    shape.lineTo(Math.cos(angle) * (span * .5 + thickness), Math.sin(angle) * (height + thickness))
  }
  shape.lineTo(span / 2 + thickness, -.35)
  shape.lineTo(span / 2, -.35)
  for (let i = 28; i >= 0; i--) {
    const x = mix(-span / 2, span / 2, i / 28)
    shape.lineTo(x, curve(x, 0))
  }
  shape.lineTo(-span / 2, -.35)
  shape.closePath()
  const geometry = new T.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: .075, bevelSize: .10, bevelSegments: 1 })
  geometry.translate(0, 0, -depth * .5)
  const uv = geometry.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * .29, uv.getY(i) * .29)
  return geometry
}

