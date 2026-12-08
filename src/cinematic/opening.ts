import { Group, PerspectiveCamera, Scene, Vector3 } from 'three'
import { Rig } from '../actors/rig'
import { clamp } from '../core/config'
import { height } from '../world/terrain'
import { Sound, type OpeningCue } from '../game/audio'
import { CutsceneDirector, type Point, type Timeline } from './director'
import { CinematicScreen } from './screen'

type OpeningEvent =
  | { kind: 'wind'; strength: number; duration: number }
  | { kind: 'sound'; cue: OpeningCue }
  | { kind: 'pose'; sheath: boolean }

const at = (x: number, z: number, lift: number): Point => [x, height(x, z) + lift, z]
const point = (v: Vector3): Point => [v.x, v.y, v.z]
const heroPosition = new Vector3(...at(0, 5, 0.04))
const heroHeading = Math.atan2(26, -47)
const archBase = height(9, -27) - 0.08
const portraitEnd = at(-2.5, 7.44, 1.49)
const portraitLook: Point = [0.18, heroPosition.y + 1.33, 4.67]
const smooth = (v: number) => {
  const t = clamp(v, 0, 1)
  return t * t * (3 - 2 * t)
}

function storyboard(handoff: PerspectiveCamera): Timeline<OpeningEvent> {
  const end = handoff.position
  const endLook = handoff.getWorldDirection(new Vector3()).multiplyScalar(6).add(end)
  return {
    duration: 14.5,
    camera: [
      {
        at: 0,
        position: [
          [0, at(39, -56, 29)], [1.55, at(29, -44, 18)],
          [2.65, at(21.2, -33.8, 8.2)], [3.38, [19.74, archBase + 4.52, -28.8]],
          [4, [19.98, archBase + 3.99, -22.9]],
        ],
        lookAt: [[0, at(-20, -37, 20)], [1.75, at(10.7, -27, 5.2)], [3.15, at(19.8, -20, 2.72)], [4, at(16, -12, 1.9)]],
        fov: [[0, 62], [4, 51]],
      },
      {
        at: 4,
        position: [
          [0, at(-6.07, -3.5, 0.76)], [1.35, at(-6.15, -7.75, 0.99)],
          [2.6, at(-5.68, -12.14, 1.28)], [4, at(-3.8, -15.9, 1.72)],
        ],
        lookAt: [[0, at(-9.1, -10.1, 2.15)], [1.8, at(-7.9, -15.25, 3.36)], [4, at(0.1, -25, 1.24)]],
        fov: [[0, 48], [4, 43]],
      },
      {
        at: 8,
        position: [
          [0, at(-2.77, 7.34, 1.18)], [1.85, at(-2.65, 7.33, 1.34)],
          [4, portraitEnd],
        ],
        lookAt: [[0, [0.18, heroPosition.y + 1.29, 4.7]], [4, portraitLook]],
        fov: [[0, 43], [4, 45]],
      },
      {
        at: 12,
        position: [
          [0, portraitEnd],
          [1.04, at(-1.37, 8.37, 1.93)],
          [1.88, at(end.x * 0.62, end.z - 0.64, end.y - height(end.x, end.z) - 0.36)],
          [2.5, point(end)],
        ],
        lookAt: [[0, portraitLook], [1.05, [0.04, heroPosition.y + 1.33, 4.85]], [2.5, point(endLook)]],
        fov: [[0, 45], [2.5, handoff.fov]],
      },
    ],
    letterbox: [[0, 0], [0.84, 1], [11.95, 1], [14.32, 0]],
    ink: [[0, 1], [0.68, 0], [3.66, 0], [4, 1], [4.24, 0], [7.72, 0], [8, 1], [8.27, 0], [14.5, 0]],
    captions: [
      { from: 0.78, to: 3.68, text: '故乡从地图上消失之后，风还记得那条路。' },
      { from: 4.48, to: 7.75, text: '旧道的红幡还在。守着它的，已是别的人。' },
      { from: 8.68, to: 11.73, text: '残塔在北。他把手按在刀鞘上。' },
      { from: 12.53, to: 14.46, text: '第一章 · 风息草原', placement: 'chapter' },
    ],
    events: [
      [0.13, { kind: 'wind', strength: 0.72, duration: 3.9 }],
      [2.58, { kind: 'sound', cue: 'bell' }],
      [4.39, { kind: 'wind', strength: 0.92, duration: 3.25 }],
      [8.74, { kind: 'pose', sheath: true }],
      [9.61, { kind: 'sound', cue: 'sheath' }],
      [10.7, { kind: 'wind', strength: 0.31, duration: 2.8 }],
      [11.83, { kind: 'pose', sheath: false }],
    ],
  }
}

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
      const posts = [[-2.6, -24.9, 'roamer'], [4.6, -25.5, 'guardian']] as const
      for (const [x, z, kind] of posts) {
        const rig = new Rig(kind)
        this.cast.add(rig.root)
        this.sentries.push({ rig, position: new Vector3(...at(x, z, 0.02)), yaw: 0.28 })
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
    const yaw = heroHeading + (Math.PI - heroHeading) * smooth((t - 11.95) / 2.1)
    traveler.root.visible = frame.shot >= 2
    if (traveler.root.visible && this.cast.visible) {
      traveler.update(dt, heroPosition, yaw, 0, true, 0)
      this.sheath += ((this.reach ? 1 : 0) - this.sheath) * (1 - Math.exp(-dt * 7))
      traveler.scabbard?.steadySheath(this.sheath * 0.88)
      traveler.traveler?.fabric.present()
    }
    traveler.batch?.sync()
    for (const post of this.sentries) {
      post.rig.root.visible = frame.shot === 1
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
