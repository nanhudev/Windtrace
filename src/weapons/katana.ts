import { Vector3 } from 'three'
import { TUNE } from '../core/config'
import { buildTravelerWeapon, katanaSocketLayout } from '../actors/weapon-model'
import { katanaActions, katanaLocomotion, katanaStages } from './katana-actions'
import type { WeaponModuleSpec } from './module'

export const katanaModule: WeaponModuleSpec = {
  id:'katana', name:'打刀', gripMode:'two_hand',
  quickDraw:{ attack:TUNE.carry.attackDraw, guard:TUNE.carry.guardDraw },
  buildVisuals() {
    const layout=katanaSocketLayout
    const model=buildTravelerWeapon(layout.bladeTip[2])
    return { weaponMesh:model.katana, scabbardMesh:model.saya, sockets:{
      bladeBase:new Vector3(...layout.bladeBase), bladeTip:new Vector3(...layout.bladeTip),
      offhandGripAnchor:new Vector3(...layout.offhandGripAnchor), scabbardMouth:new Vector3(...layout.scabbardMouth),
    } }
  },
  stageActions:katanaStages, combatActions:katanaActions, locomotionSet:katanaLocomotion,
  ribbonStyle:{ edgeColor:0xdce1e2, smokeColor:0x606b70, hotColor:0xcab18a, width:1,
    decay:3.2, lifetimes:[.108,.119,.158,.137,.155,.129,.142] },
}
