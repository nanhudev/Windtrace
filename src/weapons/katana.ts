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
  ribbonStyle:{ edgeColor:0xd7f2ff, smokeColor:0x234052, hotColor:0xffcd79, width:1.12,
    decay:2.55, lifetimes:[.125,.138,.18,.156,.174,.151,.162] },
}
