import { katanaModule } from './katana'
import { arsenal } from './arsenal'
import type { WeaponModuleSpec } from './module'

const modules = new Map<string, WeaponModuleSpec>()
const normalized = (value: number) => Number.isFinite(value) && value >= 0 && value <= 1

export function registerWeaponModule(module:WeaponModuleSpec) {
  if (modules.has(module.id)) throw new Error('Duplicate weapon module: '+module.id)
  if (module.stageActions.length < 7 || module.stageActions.some(id=>!module.combatActions[id]))
    throw new Error('Weapon module requires attack, finisher, charged, ground and air stage mappings: '+module.id)
  for (const [name, clip] of Object.entries({...module.locomotionSet, ...module.combatActions})) {
    const keys = clip.keyframes
    const track = module.id + '/' + name
    if (!Number.isFinite(clip.duration) || clip.duration <= 0 || keys.length < 2 ||
      keys[0].t !== 0 || keys[keys.length - 1].t !== 1 ||
      keys.some((k, i) => !normalized(k.t) || !normalized(k.twoHandGripWeight) || (i > 0 && k.t <= keys[i - 1].t)))
      throw new Error('Invalid animation keys in ' + track)
    for (const [windowName, span] of Object.entries(clip.windows)) {
      if (span && (!normalized(span[0]) || !normalized(span[1]) || span[0] > span[1]))
        throw new Error('Invalid ' + windowName + ' window in ' + track)
    }
    if (clip.events.some(event => !normalized(event.t)))
      throw new Error('Invalid event time in ' + track)
    if (clip.rootMotionCurve.some(([t, distance, slope], i, curve) =>
      !normalized(t) || !Number.isFinite(distance) || !Number.isFinite(slope) || (i > 0 && t <= curve[i - 1][0])))
      throw new Error('Invalid root motion in ' + track)
  }
  modules.set(module.id,module)
  return module
}

export function getWeaponModule(id='katana') {
  const result=modules.get(id)
  if (!result) throw new Error('Unknown weapon module: '+id)
  return result
}
registerWeaponModule(katanaModule)
for (const module of arsenal) registerWeaponModule(module)
