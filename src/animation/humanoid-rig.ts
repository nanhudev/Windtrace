import type { Object3D } from 'three'

const jointNames = {
  root: 'Root', pelvis: 'Pelvis', spine: 'Spine', chest: 'Chest', neck: 'Neck', head: 'Head',
  clavicleL: 'ClavL', upperArmL: 'ArmL', forearmL: 'ForeL', handL: 'HandL',
  clavicleR: 'ClavR', upperArmR: 'ArmR', forearmR: 'ForeR', handR: 'HandR',
  thighL: 'ThighL', shinL: 'ShinL', footL: 'FootL',
  thighR: 'ThighR', shinR: 'ShinR', footR: 'FootR',
} as const

const mountNames = {
  rightHandSocket: 'RightHandSocket', leftHandSocket: 'LeftHandSocket',
  leftHipScabbardSocket: 'LeftHipScabbardSocket', backWeaponSocket: 'BackWeaponSocket',
} as const

function resolve<K extends string>(names: Record<K, string>, nodes: Record<string, Object3D>) {
  const result = {} as Record<K, Object3D>
  for (const key of Object.keys(names) as K[]) {
    const node = nodes[names[key]]
    if (!node) throw new Error('Humanoid rig is missing ' + names[key])
    result[key] = node
  }
  return result
}

export type HumanoidJoint = keyof typeof jointNames
export type HumanoidSocket = keyof typeof mountNames

/** Stable weapon-independent names. All mounts are real transforms in the posed rig. */
export class HumanoidRig {
  readonly bones: Record<HumanoidJoint, Object3D>
  readonly sockets: Record<HumanoidSocket, Object3D>
  constructor(readonly frame: Object3D, nodes: Record<string, Object3D>) {
    this.bones = resolve(jointNames, nodes)
    this.sockets = resolve(mountNames, nodes)
  }
}
