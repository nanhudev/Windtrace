import { Group, PerspectiveCamera, Scene, Vector3 } from 'three'
import { Rig } from '../actors/rig'
import { clamp } from '../core/config'
import { height } from '../world/terrain'
import { Sound } from '../game/audio'
import { CutsceneDirector } from './director'
import { CinematicScreen } from './screen'
import { camps } from '../game/field'
import { spawnSite, towerSite } from '../world/chapter'
import { openingFeet, storyboard, type OpeningEvent } from './prairie-flight'

const heroHeading = Math.atan2(towerSite.x - spawnSite.x, towerSite.z - spawnSite.z)

export class Opening {
  private screen = new CinematicScreen()
  private cast = new Group()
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
      const posts = camps[3].posts.filter(([kind]) => kind === 'roamer' || kind === 'guardian')
      for (const [kind, x, z] of posts) {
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
    const yaw = heroHeading + (Math.PI - heroHeading) * clamp((t - 11.95) / 2.1, 0, 1)
    traveler.root.visible = t > 8
    if (traveler.root.visible && this.cast.visible) {
      traveler.update(dt, openingFeet, yaw, 0, true, 0)
      this.sheath += ((this.reach ? 1 : 0) - this.sheath) * (1 - Math.exp(-dt * 7))
      traveler.scabbard?.steadySheath(this.sheath * 0.88)
      traveler.traveler?.fabric.present()
    }
    traveler.batch?.sync()
    for (const post of this.sentries) {
      post.rig.root.visible = t < 9
      if (post.rig.root.visible && this.cast.visible)
        post.rig.update(dt, post.position, post.yaw, 0, true, 0)
      post.rig.batch?.sync()
    }
    let gust = 0
    if (!frame.handoff) {
      for (const pulse of this.pulses) {
        const age = clamp((t - pulse.at) / pulse.duration, 0, 1)
        gust += pulse.strength * Math.sin(Math.PI * age) ** 2
      }
    }
    this.focus.set(camera.position.x, height(camera.position.x, camera.position.z), camera.position.z)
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
