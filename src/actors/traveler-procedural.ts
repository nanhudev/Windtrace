import { AnimationClip, Bone, Euler, Group, Quaternion, QuaternionKeyframeTrack, Skeleton, type Object3D } from 'three'
import { buildDrapery } from './fabric'
import { sculptTraveler } from './traveler-sculpt'

export { travelerPanels } from './fabric'

export const travelerBladeTip = [0.064, 0, 1.7] as const

type Point = [number, number, number]

export function buildTraveler() {
  const scene = new Group()
  scene.name = 'Scene'
  const byName: Record<string, Bone> = {}
  const bones: Bone[] = []
  const joint = (parent: Object3D, name: string, point: Point = [0,0,0]) => {
    const bone = new Bone()
    bone.name = name
    bone.position.fromArray(point)
    parent.add(bone)
    byName[name] = bone
    bones.push(bone)
    return bone
  }
  const root = joint(scene, 'Root')
  const pelvis = joint(root, 'Pelvis', [0,.865,0])
  const spine = joint(pelvis, 'Spine', [0,.075,0])
  const chest = joint(spine, 'Chest', [0,.12,0])
  const head = joint(chest, 'Head', [0,.455,.008])
  // Legacy portrait controllers can still blink/scale this socket. The mask
  // itself is part of the head surface and never emits light.
  const eyes = new Group()
  eyes.name = 'Eyes'
  eyes.position.set(0, .190, .094)
  head.add(eyes)
  const eyeGlow = { value: 0 }
  const limbs: { bone: Bone; amount: number; direction: number }[] = []
  const neutral: Bone[] = []

  for (const [side, sign] of [['R', -1], ['L', 1]] as const) {
    const thigh = joint(pelvis, 'Thigh' + side, [sign * .124,-.003,0])
    const shin = joint(thigh, 'Shin' + side, [0,-.407,0])
    joint(shin, 'Foot' + side, [0,-.371,0])
    const clav = joint(chest, 'Clav' + side, [sign * .105,.31,0])
    const arm = joint(clav, 'Arm' + side, [sign * .145,.025,0])
    const fore = joint(arm, 'Fore' + side, [0,-.318,0])
    joint(fore, 'Hand' + side, [0,-.295,0])
    // Bind the carved surface in an A-stance with open armpits and then restore
    // the original neutral transforms for the animation and weapon solver.
    arm.rotation.z = sign * .32
    thigh.rotation.z = sign * .066
    neutral.push(arm, thigh)
    for (const [bone, amount] of [[arm,.78],[thigh,-1],[fore,.23]] as const)
      limbs.push({ bone, amount, direction: -sign })
  }

  scene.updateMatrixWorld(true)
  const skeleton = new Skeleton(bones.slice())
  const body = sculptTraveler(byName, skeleton.bones)
  scene.add(body)
  scene.updateMatrixWorld(true)
  body.bind(skeleton, body.matrixWorld.clone())
  for (const bone of neutral) bone.rotation.z = 0

  const sheath = joint(pelvis, 'Sheath', [.246,.082,.012])
  joint(sheath, 'Mouth', [0,.104,0])
  const weapon = joint(byName.HandR, 'Weapon')
  joint(weapon, 'BladeBase', [0,0,.16])
  joint(weapon, 'BladeTip', [...travelerBladeTip])
  joint(weapon, 'TsukaRear', [0,0,-.165])

  const cape = joint(chest, 'Cape', [0,.340,-.101])
  const mantle = buildDrapery(cape, false)
  const seam = mantle.skeleton.bones[0]
  // Both leading edges share the same sewn rib. The first scarf strip follows
  // the back direction from this edge to the free ribbon, even under setback.
  const scarf = joint(seam, 'Scarf', [-.039, mantle.userData.selvedgeY, -.035])
  const ribbon = buildDrapery(scarf, true, seam)
  joint(ribbon.skeleton.bones.at(-2)!, 'ScarfTip', [0,0,-.051])
  scene.updateMatrixWorld(true)

  const cycles = [
    { name: 'Idle', duration: 3.6, amplitude: .012 },
    { name: 'Run', duration: .47, amplitude: .82 },
    { name: 'BattleStep', duration: .54, amplitude: .44 },
  ]
  const animations = cycles.map(({ name, duration, amplitude }) => {
    const tracks = limbs.map(({ bone, amount, direction }) => {
      const r = new Quaternion(), e = new Euler()
      const ticks = Array.from({ length: 9 }, (_, i) => i * duration / 8)
      const values = ticks.flatMap((_, i) => r.setFromEuler(e.set(Math.sin(i*Math.PI/4)*amount*amplitude*direction,0,0)).toArray())
      return new QuaternionKeyframeTrack(bone.name + '.quaternion', ticks, values)
    })
    return new AnimationClip(name, duration, tracks)
  })
  return { scene, animations, eyes, eyeGlow }
}
