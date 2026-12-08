import { Group, PerspectiveCamera, Scene, Vector3 } from 'three'
import { Rig } from '../actors/rig'
import { clamp } from '../core/config'
import { height, meadowSpawn, towerSite } from '../world/terrain'
import { camps } from '../game/field'
import { Sound } from '../game/audio'
import { GroundContacts } from '../render/ground-contacts'
import { CutsceneDirector } from './director'
import { storyboard, type OpeningEvent } from './storyboard'
import { CinematicScreen } from './screen'

const heroPosition = new Vector3(meadowSpawn.x, height(meadowSpawn.x, meadowSpawn.z) + .04, meadowSpawn.z)
const heroHeading = Math.atan2(towerSite.x - meadowSpawn.x, towerSite.z - meadowSpawn.z)

export class Opening {
  private screen = new CinematicScreen()
  private cast = new Group()
  private contacts = new GroundContacts(this.cast, 3)
  private traveler?: Rig
  private sentries: { rig: Rig; position: Vector3; yaw: number }[] = []
  private director?: CutsceneDirector<OpeningEvent>
  private exitCamera?: PerspectiveCamera
  private focus = new Vector3()
  private pulses: { at: number; strength: number; duration: number }[] = []
  private sheath = 0
  private reach = false

  constructor(private scene: Scene, private sound: Sound) {
    this.cast.name = 'OpeningCast'
  }

  start(chase: PerspectiveCamera, exit: PerspectiveCamera, replay: boolean) {
    this.stop()
    if (!this.traveler) {
      this.traveler = new Rig('traveler')
      this.cast.add(this.traveler.root)
      for (const [kind, x, z] of camps[3].posts) {
        if (kind !== 'roamer' && kind !== 'guardian') continue
        const rig = new Rig(kind)
        this.cast.add(rig.root)
        this.sentries.push({ rig, position: new Vector3(x, height(x, z) + .02, z), yaw: 0.28 })
      }
    }
    this.traveler.carry.reset()
    this.traveler.resetAction()
    this.sheath = 0
    this.reach = false
    this.pulses = []
    this.exitCamera = exit.clone()
    this.director = new CutsceneDirector(storyboard(chase), (event, when) => {
      if (event.kind === 'wind') {
        this.pulses.push({ at: when, strength: event.strength, duration: event.duration })
        this.sound.openingCue('wind', event.strength)
      } else if (event.kind === 'pose') {
        this.reach = event.sheath
      } else this.sound.openingCue(event.cue)
    }, replay)
    this.resize(innerWidth, innerHeight)
    this.sound.beginOpening()
    this.cast.visible = true
    this.scene.add(this.cast)
    this.screen.show()
    this.screen.draw(this.director.advance(0, false))
  }

  resize(width: number, height: number) {
    this.director?.resize(width, height)
    if (this.exitCamera) {
      this.exitCamera.aspect = width / Math.max(1, height)
      this.exitCamera.updateProjectionMatrix()
    }
  }

  advance(dt: number) {
    const director = this.director!
    const frame = director.advance(dt, this.screen.holding)
    const t = director.time
    const camera = frame.handoff ? this.exitCamera! : director.camera
    const traveler = this.traveler!
    this.cast.visible = !frame.handoff
    const turn = clamp((t - 11.95) / 2.1, 0, 1)
    const yaw = heroHeading + (Math.PI - heroHeading) * turn * turn * (3 - 2 * turn)
    traveler.root.visible = frame.shot >= 2
    if (traveler.root.visible && this.cast.visible) {
      this.contacts.set(0, heroPosition, heroPosition.y - .04, 1.31)
      traveler.update(dt, heroPosition, yaw, 0, true, 0)
      this.sheath += ((this.reach ? 1 : 0) - this.sheath) * (1 - Math.exp(-dt * 7))
      traveler.scabbard?.steadySheath(this.sheath * 0.88)
      traveler.traveler?.fabric.present()
    } else this.contacts.hide(0)
    traveler.batch?.sync()
    for (const [i, post] of this.sentries.entries()) {
      post.rig.root.visible = frame.shot === 1
      if (post.rig.root.visible && this.cast.visible) {
        this.contacts.set(i + 1, post.position, post.position.y - .02, post.rig.kind === 'guardian' ? 1.8 : 1.12)
        post.rig.update(dt, post.position, post.yaw, 0, true, 0)
      } else this.contacts.hide(i + 1)
      post.rig.batch?.sync()
    }
    this.contacts.update()
    let gust = 0
    if (!frame.handoff) {
      for (const pulse of this.pulses) {
        const age = clamp((t - pulse.at) / pulse.duration, 0, 1)
        gust += pulse.strength * Math.sin(Math.PI * age) ** 2
      }
    }
    if (frame.shot >= 2 || frame.handoff) this.focus.copy(heroPosition)
    else this.focus.set(camera.position.x, height(camera.position.x, camera.position.z), camera.position.z)
    this.screen.draw(frame)
    return { camera, position: this.focus, time: t, gust, handoff: frame.handoff, done: frame.done }
  }

  stop() {
    this.screen.hide()
    this.cast.removeFromParent()
    this.director = undefined
    this.exitCamera = undefined
    this.sound.endOpening()
  }
}
