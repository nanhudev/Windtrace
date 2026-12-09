import { Group, Vector3, type Scene } from 'three'
import { Rig } from '../actors/rig'
import { withinWindow } from '../weapons/module'
import { BladeTrails } from '../render/blade-trails'
import { deltaAngle } from '../core/config'
import type { Explorer } from './motion'

// The map viewer supplies its own traversal and contact height, then poses the same
// avatar, sockets and blade trail as a combat encounter.
export class Traveler {
  readonly root = new Group()
  private readonly actor = new Rig('traveler')
  private readonly trails = new BladeTrails()
  private readonly position = new Vector3()
  private previousAttack = 1
  private sequence = 0
  private heading = 0
  footstep = false

  constructor(scene: Scene) {
    this.root.add(this.actor.root, this.trails.mesh)
    scene.add(this.root)
    this.trails.setWeaponStyle(this.actor.weaponModule.ribbonStyle)
    this.actor.scabbard?.setGround(() => this.position.y)
  }

  update(dt: number, _time: number, player: Explorer, renderAt: Vector3, attack: number) {
    const rig = this.actor, moving = player.traversal
    const striking = attack < 1
    if (attack < this.previousAttack) {
      this.sequence++
      rig.carry.draw('attack')
    } else if (!striking && this.previousAttack < 1) rig.carry.sheath(true)
    this.previousAttack = attack
    const pace = Math.hypot(player.velocity.x, player.velocity.z)
    const facing = Math.atan2(player.orientation.x, player.orientation.z)
    const turn = dt > 0 ? deltaAngle(this.heading, facing) * .08 / dt : 0
    this.heading = facing
    this.position.copy(renderAt)
    this.position.y -= moving.sink * .49
    rig.traveler!.fieldWind = moving.wind * (moving.sheltered ? .26 : 1)
    rig.update(dt, this.position, facing, pace, player.grounded, player.velocity.y,
      striking ? 'cut' : moving.sliding ? 'dodge' : pace > .3 ? 'walk' : 'idle',
      striking ? attack : moving.sliding ? .5 : 0, 0, turn, player.landing * .16, undefined, this.sequence)
    rig.traveler!.fabric.present()
    rig.batch.sync()
    this.footstep = player.grounded && rig.traveler!.footContacts.length > 0
    const clip = rig.weaponModule.combatActions[rig.weaponModule.stageActions[0]]
    if (striking && rig.exposed && withinWindow(clip.windows.trailActive, attack))
      this.trails.add(rig.base, rig.tip, this.sequence, 0)
    this.trails.update(dt)
  }

  dispose() {
    this.actor.dispose()
    this.trails.dispose()
    this.root.removeFromParent()
  }
}
