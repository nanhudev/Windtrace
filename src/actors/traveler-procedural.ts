import { AnimationClip, Bone, Euler, Group, Quaternion, QuaternionKeyframeTrack, Skeleton, Vector3, type Object3D } from 'three'
import { buildDrapery } from './fabric'
import { sculptTraveler } from './traveler-sculpt'
import { setTravelerEyes } from './traveler-material'

export { travelerPanels } from './fabric'

import { katanaSocketLayout } from '../weapons/katana-layout'

export const travelerBladeTip = katanaSocketLayout.bladeTip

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
  const neck = joint(chest, 'Neck', [0,.37,0])
  const head = joint(neck, 'Head', [0,.085,.008])
  // A portrait can override the eye opening using the same named socket.
  // The luminous pigment is drawn directly on the recessed facial surface.
  const eyes = new Group()
  eyes.name = 'Eyes'
  eyes.position.set(0, .135, .057)
  head.add(eyes)
  const eyeGlow = { value: 0 }
  // Deterministic blink pairs with uneven spacing, evaluated on animation time
  // so a paused title portrait and a slowed parry remain in their own clocks.
  const updateEyes = (time: number, focus: number, parry: number) => {
    const cycle = time % 9.31
    const since = cycle < 5 ? cycle - 3.27 : cycle - 8.11
    const lid = since < 0 || since > .169 ? 1
      : Math.abs(Math.cos(Math.PI * .5 * (since < .057 ? since/.057 : 1+(since-.057)/.112)))
    eyes.scale.y = lid
    eyeGlow.value = Math.min(1,Math.max(0,focus*.55+parry))
  }
  const limbs: { bone: Bone; amount: number; direction: number }[] = []
  const neutral: Bone[] = []

  for (const [side, sign] of [['R', -1], ['L', 1]] as const) {
    const thigh = joint(pelvis, 'Thigh' + side, [sign * .124,-.003,0])
    const shin = joint(thigh, 'Shin' + side, [0,-.407,0])
    joint(shin, 'Foot' + side, [0,-.371,0])
    const clav = joint(chest, 'Clav' + side, [sign * .105,.31,0])
    const arm = joint(clav, 'Arm' + side, [sign * .133,.012,0])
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
  body.onBeforeRender = () => setTravelerEyes(eyes.scale.y,eyeGlow.value)
  scene.add(body)
  scene.updateMatrixWorld(true)
  body.bind(skeleton, body.matrixWorld.clone())
  for (const bone of neutral) bone.rotation.z = 0

  const hipMount = joint(pelvis, 'LeftHipScabbardSocket', [.266,.082,.012])
  // A +Z weapon parked behind the shoulder points up and clears the raised cape seam.
  const backMount = joint(chest, 'BackWeaponSocket', [-.192,.245,-.378])
  backMount.quaternion.setFromUnitVectors(new Vector3(0,0,1),new Vector3(-.51,.81,-.285).normalize())
  joint(byName.HandL, 'LeftHandSocket')
  const rightMount = joint(byName.HandR, 'RightHandSocket')
  const sheath = joint(hipMount, 'Sheath')
  joint(sheath, 'Mouth', [...katanaSocketLayout.scabbardMouth])
  const weapon = joint(rightMount, 'Weapon')
  joint(weapon, 'BladeBase', [...katanaSocketLayout.bladeBase])
  joint(weapon, 'BladeTip', [...travelerBladeTip])
  joint(weapon, 'TsukaRear', [...katanaSocketLayout.offhandGripAnchor])

  const cape = joint(chest, 'Cape', [0,.340,-.101])
  buildDrapery(cape, false)
  const scarf = joint(cape, 'Scarf', [-.045,.075,-.040])
  const ribbon = buildDrapery(scarf, true)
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
  return { scene, animations, eyes, eyeGlow, updateEyes }
}
