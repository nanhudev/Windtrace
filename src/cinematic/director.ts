import { CatmullRomCurve3, PerspectiveCamera, Vector3 } from 'three'
import { chapterVistaDistance } from '../world/chapter'
import { clamp } from '../core/config'

export type Point = readonly [number, number, number]
export type Key<T> = readonly [seconds: number, value: T]
export type CameraShot = {
  at: number
  position: readonly Key<Point>[]
  lookAt: readonly Key<Point>[]
  fov: readonly Key<number>[]
}
export type Caption = {
  from: number
  to: number
  text: string
  placement?: 'chapter'
  fade?: number
}
export type Timeline<Event> = {
  duration: number
  camera: readonly CameraShot[]
  letterbox: readonly Key<number>[]
  ink: readonly Key<number>[]
  captions: readonly Caption[]
  events: readonly Key<Event>[]
}

const skipHold = 0.6
const fadeOut = 0.23
const fadeIn = 0.26
const smooth = (n: number) => {
  const t = clamp(n, 0, 1)
  return t * t * (3 - 2 * t)
}

function segment<T>(keys: readonly Key<T>[], time: number) {
  const pos = keys.findIndex(([at]) => at > time)
  return pos === -1 ? keys.length - 1 : Math.max(0, pos - 1)
}

function progress<T>(keys: readonly Key<T>[], index: number, time: number) {
  const first = keys[index][0]
  const last = keys[index + 1]?.[0] ?? first
  return last > first ? clamp((time - first) / (last - first), 0, 1) : 0
}

export function sample(keys: readonly Key<number>[], time: number, eased = true) {
  const index = segment(keys, time)
  const start = keys[index][1]
  const end = keys[index + 1]?.[1] ?? start
  const t = progress(keys, index, time)
  return start + (end - start) * (eased ? smooth(t) : t)
}

class CameraPath {
  private curve: CatmullRomCurve3 | undefined
  private points: Vector3[]

  constructor(private keys: readonly Key<Point>[]) {
    this.points = keys.map(([, point]) => new Vector3(...point))
    if (keys.length > 2) this.curve = new CatmullRomCurve3(this.points)
  }

  sample(time: number, output: Vector3) {
    const index = segment(this.keys, time)
    const t = progress(this.keys, index, time)
    if (this.curve) this.curve.getPoint((index + t) / (this.keys.length - 1), output)
    else if (this.points.length === 2) output.lerpVectors(this.points[0], this.points[1], index + t)
    else output.copy(this.points[0])
  }
}

export type CinematicFrame = {
  shot: number
  letterbox: number
  ink: number
  hold: number
  caption?: { text: string; chapter: boolean; opacity: number }
  handoff: boolean
  done: boolean
}

export class CutsceneDirector<Event> {
  readonly camera = new PerspectiveCamera(50, 1, 0.09, chapterVistaDistance)
  time = 0
  private held = 0
  private exit: number | undefined
  private cue = 0
  private look = new Vector3()
  private paths: { position: CameraPath; look: CameraPath }[]

  constructor(
    readonly timeline: Timeline<Event>,
    private fire: (event: Event, at: number) => void,
    private fadeAtEnd = false,
  ) {
    this.paths = timeline.camera.map((shot) => ({
      position: new CameraPath(shot.position),
      look: new CameraPath(shot.lookAt),
    }))
  }

  resize(width: number, height: number) {
    this.camera.aspect = width / Math.max(1, height)
    this.camera.updateProjectionMatrix()
  }

  advance(dt: number, holding: boolean): CinematicFrame {
    dt = Math.max(0, dt)
    if (this.exit !== undefined) {
      this.exit += dt
    } else {
      const untilSkip = holding ? skipHold - this.held : Infinity
      const step = Math.min(dt, untilSkip, this.timeline.duration - this.time)
      this.time += step
      this.held = holding ? this.held + step : 0
      while (this.cue < this.timeline.events.length && this.timeline.events[this.cue][0] <= this.time) {
        const [at, event] = this.timeline.events[this.cue++]
        this.fire(event, at)
      }
      if (this.held >= skipHold || this.fadeAtEnd && this.time >= this.timeline.duration)
        this.exit = dt - step
    }

    let shot = this.timeline.camera.length - 1
    while (this.time < this.timeline.camera[shot].at) shot--
    const spec = this.timeline.camera[shot]
    const local = this.time - spec.at
    this.paths[shot].position.sample(local, this.camera.position)
    this.paths[shot].look.sample(local, this.look)
    this.camera.lookAt(this.look)
    this.camera.fov = sample(spec.fov, local)
    this.camera.updateProjectionMatrix()

    const handoff = this.exit !== undefined && this.exit >= fadeOut
    const done = this.exit === undefined
      ? this.time >= this.timeline.duration
      : this.exit >= fadeOut + fadeIn
    let ink = sample(this.timeline.ink, this.time)
    if (this.exit !== undefined)
      ink = handoff ? 1 - smooth((this.exit - fadeOut) / fadeIn) : Math.max(ink, smooth(this.exit / fadeOut))

    const subtitle = this.timeline.captions.find((line) => this.time >= line.from && this.time < line.to)
    const fade = subtitle?.fade ?? 0.44
    return {
      shot,
      ink,
      done,
      handoff,
      hold: clamp(this.held / skipHold, 0, 1),
      letterbox: handoff ? 0 : sample(this.timeline.letterbox, this.time),
      caption: subtitle && this.exit === undefined ? {
        text: subtitle.text,
        chapter: subtitle.placement === 'chapter',
        opacity: Math.min(smooth((this.time - subtitle.from) / fade), smooth((subtitle.to - this.time) / fade)),
      } : undefined,
    }
  }
}
