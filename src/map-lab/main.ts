import RAPIER from '@dimforge/rapier3d-compat'
import * as T from 'three'
import { ordinaryMotion, type Activity, type MapId, type PreviewMode, type Traversal, type Waypoint } from '../maps/types'
import { clamp } from '../maps/shared/terrain'
import { MapAudio } from './audio'
import { Explorer } from './motion'
import { Traveler } from './traveler'
import './style.css'
import { loadMapFactory, mapId } from '../maps/loader'
import { mountMap, type MapMount } from '../maps/mount'

type Target = string | Readonly<{ x: number; y?: number; z: number; look?: readonly [number, number] }>
interface LabState {
  readonly map: MapId | 'road'
  readonly mode: PreviewMode
  readonly size: number
  readonly waypoint: string | null
  readonly time: number
  readonly fps: number
  readonly drawCalls: number
  readonly triangles: number
  readonly position: Readonly<{ x: number; y: number; z: number }>
  readonly camera: Readonly<{ x: number; y: number; z: number }>
  readonly cameraClear: boolean
  readonly cameraArm: number
  readonly velocity: Readonly<{ x: number; y: number; z: number }>
  readonly grounded: boolean
  readonly traversal: Readonly<Traversal>
  readonly activity: Activity
  readonly waypoints: readonly Readonly<Waypoint>[]
}
declare global {
  interface Window {
    readonly __MAP_LAB__?: Readonly<{ readonly state: LabState | null; teleport(target: Target): boolean }>
  }
}
interface Mount extends MapMount {
  size: number
  player: Explorer
  traveler: Traveler
  waypoints: readonly Readonly<Waypoint>[]
}
const point = ({ x, y, z }: T.Vector3) => Object.freeze({ x, y, z })
const fixed = 1 / 60
const idleActivity: Activity = Object.freeze({ name: '', surface: '', lit: 0, disturbed: 0, prints: 0, splashes: 0 })
const get = <ElementType extends HTMLElement>(id: string) => document.getElementById(id) as ElementType

function run() {
  const canvas = get<HTMLCanvasElement>('world'), notice = get('notice')
  const query = new URLSearchParams(location.search)
  const requested = mapId(query.get('__map_lab') ?? query.get('map'))
  if (!requested) {
    get('inspection').hidden = true
    notice.textContent = '找不到指定地图。'
    return
  }
  const title = get('title'), subtitle = get('subtitle'), activity = get('activity'), metrics = get('metrics')
  const help = get('help'), waypoints = get('waypoints')
  const mapButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-map]'))
  const modeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-mode]'))
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.outputColorSpace = T.SRGBColorSpace
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.shadowMap.enabled = true
  // Three r187 implements filtered soft shadows in PCFShadowMap.
  renderer.shadowMap.type = T.PCFShadowMap
  const cam = new T.PerspectiveCamera(57, 1, .095, 1460)
  const keys = new Set<string>(), audio = new MapAudio()
  const forward = new T.Vector3(), right = new T.Vector3(), wish = new T.Vector3()
  const eye = new T.Vector3(), renderAt = new T.Vector3(), ideal = new T.Vector3(), aim = new T.Vector3()
  const shoulder = new T.Vector3(), alternative = new T.Vector3(), safe = new T.Vector3()
  const shoulderAngles = [.31, -.31, .62, -.62, .97, -.97]
  const input = new AbortController(), { signal } = input
  let active: Mount | undefined, serial = 0, running = true, destination: string | null = null
  let mode: PreviewMode = 'walk', yaw = 0, pitch = .18, arm = 6.3, targetArm = arm, cameraDistance = arm
  let time = 0, budget = 0, previousFrame = 0, fps = 0, nextUI = 0
  let attack = 1, swingPending = false, dragging: number | null = null
  let aspect = 0, scale = 1
  let physicsReady: Promise<void> | undefined

  function resize() {
    const width = canvas.clientWidth, height = Math.max(1, canvas.clientHeight)
    aspect = width / height
    cam.aspect = aspect
    cam.updateProjectionMatrix()
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.4) * scale)
    renderer.setSize(width, height, false)
  }
  function directions() {
    forward.set(Math.sin(yaw), 0, Math.cos(yaw))
    right.set(-forward.z, 0, forward.x)
  }
  function camera(dt: number, immediate = false) {
    if (!active) return
    directions()
    if (mode === 'fly') {
      aim.copy(forward).multiplyScalar(Math.cos(pitch))
      aim.y = Math.sin(pitch)
      cam.lookAt(ideal.copy(cam.position).add(aim))
      return
    }
    arm = T.MathUtils.lerp(arm, targetArm, immediate ? 1 : 1 - Math.exp(-9 * dt))
    const { player } = active
    ideal.copy(renderAt)
    ideal.y += 1.38
    if (!player.viewClear(ideal)) {
      ideal.copy(player.position)
      ideal.y += 1.2
    }
    shoulder.copy(ideal).addScaledVector(right, .29)
    if (player.viewClear(shoulder)) ideal.copy(shoulder)
    eye.lerp(ideal, immediate ? 1 : 1 - Math.exp(-17 * dt))
    if (!player.viewClear(eye)) eye.copy(ideal)
    const back = Math.cos(pitch) * arm, raise = Math.sin(pitch) * arm
    aim.copy(eye).addScaledVector(forward, -back)
    aim.y += raise
    let distance = player.obstruct(eye, aim)
    if (distance < 2.65) {
      for (const angle of shoulderAngles) {
        alternative.copy(eye).addScaledVector(forward, -back * Math.cos(angle))
          .addScaledVector(right, back * Math.sin(angle))
        alternative.y += raise + .43 + Math.abs(angle) * .39
        const clear = player.obstruct(eye, alternative)
        if (clear > distance + .21 && player.viewClear(alternative)) {
          distance = clear
          aim.copy(alternative)
        }
        if (distance > 4.4) break
      }
    }
    cameraDistance = distance < cameraDistance || immediate ? distance :
      T.MathUtils.lerp(cameraDistance, distance, 1 - Math.exp(-12 * dt))
    cam.position.copy(aim).sub(eye).setLength(cameraDistance).add(eye)
    cam.lookAt(ideal.copy(eye).addScaledVector(forward, .74))
  }

  function teleport(target: Target) {
    if (!active) return false
    const node = typeof target === 'string' ? active.waypoints.find(({ id }) => id === target) : undefined
    const where = node ? { x: node.at[0], y: node.at[1], z: node.at[2], look: node.look } : target
    if (!where || typeof where !== 'object' || !Number.isFinite(where.x) || !Number.isFinite(where.z) ||
      Math.max(Math.abs(where.x), Math.abs(where.z)) >= active.size / 2 - .65 ||
      (where.y !== undefined && (!Number.isFinite(where.y) || whichAltitude(where.y, active.map.height(where.x, where.z)))) ||
      (where.look && (!Number.isFinite(where.look[0]) || !Number.isFinite(where.look[1])))) return false
    destination = node?.id ?? null
    if (where.look) yaw = Math.atan2(where.look[0] - where.x, where.look[1] - where.z)
    pitch = mode === 'fly' ? -.19 : node?.camera?.pitch ?? .17
    if (node) targetArm = node.camera?.distance ?? 6.3
    directions()
    active.player.teleport(where.x, where.z, where.y, forward)
    renderAt.copy(active.player.position)
    if (mode === 'fly') {
      safe.copy(renderAt); safe.y += 1.28
      cam.position.copy(safe).addScaledVector(forward, -4.9); cam.position.y += 5.62
      active.player.obstruct(safe, cam.position)
    }
    attack = 1
    swingPending = false
    camera(0, true)
    markWaypoints()
    return true
  }
  function whichAltitude(y: number, ground: number) {
    return y < ground - 34 || y > ground + 39
  }
  function markWaypoints() {
    for (const button of waypoints.querySelectorAll('button')) button.setAttribute('aria-current', String(button.dataset.waypoint === destination))
  }
  function setMode(next: PreviewMode) {
    if (mode === next) return
    mode = next
    attack = 1
    swingPending = false
    if (active) {
      active.traveler.root.visible = next === 'walk'
      if (next === 'fly') pitch = -.19
      else { pitch = .19; renderAt.copy(active.player.position); camera(0, true) }
    }
    for (const b of modeButtons) b.setAttribute('aria-pressed', String(b.dataset.mode === mode))
    help.textContent = mode === 'walk' ? 'WASD 移动 · Shift 冲刺 · 空格跳跃 · 左键 / F 挥刀 · 右键拖动镜头' :
      'WASD 飞行 · Q / E 降低 / 抬升 · Shift 加速 · 右键拖动镜头'
  }

  function release(mount: Mount) {
    try { mount.traveler.dispose() } finally { mount.dispose() }
  }
  async function load(id: MapId) {
    const token = ++serial
    const report = active ? '正在切换场景…' : '正在生成地形与材质…'
    notice.hidden = false
    notice.textContent = report
    for (const b of mapButtons) b.disabled = b.dataset.map === id
    const exposure = renderer.toneMappingExposure
    let pending: MapMount | undefined, avatar: Traveler | undefined
    try {
      const [factory] = await Promise.all([loadMapFactory(id), physicsReady ??= RAPIER.init()])
      if (token !== serial || !running) return
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      if (token !== serial || !running) return
      pending = mountMap(factory, renderer)
      const { map, scene, physics } = pending
      const player = new Explorer(physics, map), traveler = avatar = new Traveler(scene)
      traveler.root.visible = mode === 'walk'
      const spawn = map.getSpawn()
      const points = map.getWaypoints()
      const waypointsWithSpawn = points.some(({ id }) => id === spawn.id) ? points : [spawn, ...points]
      const next = { ...pending, player, traveler, size: map.size ?? 256,
        waypoints: Object.freeze(waypointsWithSpawn.map((w) => Object.freeze({
          ...w, camera: w.camera && Object.freeze({ ...w.camera }), at: Object.freeze([...w.at] as [number, number, number]), look: Object.freeze([...w.look] as [number, number]),
        }))),
      }
      const old = active
      active = next
      pending = avatar = undefined
      if (old) release(old)
      time = budget = nextUI = 0
      title.textContent = map.name
      subtitle.textContent = [map.subtitle, map.size && `${map.size} × ${map.size} m`].filter(Boolean).join(' · ')
      waypoints.replaceChildren(...next.waypoints.map((w) => {
        const b = document.createElement('button')
        b.textContent = w.name
        b.dataset.waypoint = w.id
        return b
      }))
      for (const b of mapButtons) b.setAttribute('aria-pressed', String(b.dataset.map === id))
      const bookmark = !old && query.get('waypoint')
      if (!bookmark || !teleport(bookmark)) teleport(spawn.id)
      const url = new URL(location.href)
      url.searchParams.delete('map')
      if (old) url.searchParams.delete('waypoint')
      url.searchParams.set('__map_lab', id)
      history.replaceState(null, '', url)
      notice.hidden = true
    } catch (error) {
      if (pending) {
        try { avatar?.dispose() } finally { pending.dispose(); renderer.toneMappingExposure = exposure }
      }
      notice.textContent = '地图载入失败。请选择地图重试。'
      console.error(error)
    } finally {
      if (token === serial) for (const b of mapButtons) b.disabled = false
    }
  }

  function status(): LabState | null {
    if (!active) return null
    const { map, player } = active
    return Object.freeze({
      map: map.id, mode, size: active.size, waypoint: destination, time,
      fps: Math.round(fps), drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles, position: point(player.position), camera: point(cam.position),
      cameraClear: player.viewClear(cam.position), cameraArm: mode === 'walk' ? cameraDistance : 0,
      velocity: point(player.velocity), grounded: player.grounded, traversal: Object.freeze({ ...player.traversal }),
      activity: map.activity ? Object.freeze(map.activity()) : idleActivity, waypoints: active.waypoints,
    })
  }
  Object.defineProperty(window, '__MAP_LAB__', { value: Object.freeze({ get state() { return status() }, teleport }) })

  const relevant = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight', 'Space'])
  addEventListener('keydown', (e) => {
    if (!relevant.has(e.code) || (e.target instanceof HTMLButtonElement && e.code === 'Space')) return
    e.preventDefault()
    audio.unlock()
    keys.add(e.code)
    if (mode === 'walk' && !e.repeat && e.code === 'Space') active?.player.jump()
    if (mode === 'walk' && !e.repeat && e.code === 'KeyF') swing()
  }, { signal })
  addEventListener('keyup', (e) => keys.delete(e.code), { signal })
  addEventListener('blur', () => keys.clear(), { signal })
  addEventListener('resize', resize, { signal })
  canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal })
  canvas.addEventListener('pointerdown', (e) => {
    audio.unlock()
    canvas.focus({ preventScroll: true })
    if (e.button === 2 || e.button === 1 || e.pointerType === 'touch') {
      dragging = e.pointerId
      canvas.setPointerCapture(e.pointerId)
    } else if (e.button === 0 && mode === 'walk') swing()
  }, { signal })
  canvas.addEventListener('pointermove', (e) => {
    if (dragging !== e.pointerId) return
    yaw -= e.movementX * .0045
    pitch = clamp(pitch - e.movementY * .0038, mode === 'fly' ? -1.45 : -.18, 1.24)
  }, { signal })
  canvas.addEventListener('lostpointercapture', () => { dragging = null }, { signal })
  canvas.addEventListener('wheel', (e) => {
    if (mode !== 'walk') return
    e.preventDefault()
    targetArm = clamp(targetArm + e.deltaY * .0067, 3.1, 12.2)
  }, { passive: false, signal })
  get('maps').addEventListener('click', (e) => {
    const id = mapId((e.target as HTMLElement).closest('button')?.dataset.map)
    if (id && active?.map.id !== id) void load(id)
  }, { signal })
  get('modes').addEventListener('click', (e) => {
    const m = (e.target as HTMLElement).closest('button')?.dataset.mode
    if (m === 'walk' || m === 'fly') setMode(m)
  }, { signal })
  waypoints.addEventListener('click', (e) => {
    const id = (e.target as HTMLElement).closest('button')?.dataset.waypoint
    if (id) { teleport(id); canvas.focus({ preventScroll: true }) }
  }, { signal })
  addEventListener('pagehide', (e) => {
    if (e.persisted) return
    running = false
    input.abort()
    renderer.setAnimationLoop(null)
    if (active) release(active)
    audio.dispose()
    renderer.dispose()
  }, { signal })

  function swing() {
    if (!active || attack < .78) return
    attack = 0
    swingPending = true
    audio.sound('slash')
  }
  function loop(now: number) {
    const raw = previousFrame ? Math.max(.001, (now - previousFrame) / 1000) : 1 / 60
    previousFrame = now
    const dt = Math.min(raw, .10)
    if (!active) return
    const { map, player, traveler, scene, size } = active
    fps = T.MathUtils.lerp(fps || 1 / raw, Math.min(240, 1 / raw), .083)
    time += dt
    directions()
    wish.copy(forward).multiplyScalar(+keys.has('KeyW') - +keys.has('KeyS'))
      .addScaledVector(right, +keys.has('KeyD') - +keys.has('KeyA'))
    if (wish.lengthSq() > 1) wish.normalize()
    const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight')
    if (mode === 'walk') {
      budget = Math.min(budget + dt, .10)
      while (budget >= fixed) {
        player.step(fixed, time, wish, sprint)
        budget -= fixed
      }
      if (player.position.y < -44) teleport(destination ?? map.getSpawn().id)
      renderAt.lerpVectors(player.previous, player.position, budget / fixed)
      attack = Math.min(1, attack + dt / .58)
      if (swingPending && attack > .21) {
        map.slash?.({ origin: player.position, forward: player.orientation })
        swingPending = false
      }
      traveler.update(dt, time, player, renderAt, attack)
    } else {
      budget = 0
      const rate = (sprint ? 37 : 13) * dt
      safe.copy(cam.position).addScaledVector(wish, rate)
      safe.y = clamp(safe.y + (+keys.has('KeyE') - +keys.has('KeyQ')) * rate, -18, 230)
      safe.x = clamp(safe.x, -size * .77, size * .77)
      safe.z = clamp(safe.z, -size * .77, size * .77)
      player.obstruct(cam.position, safe)
      cam.position.copy(safe)
    }
    camera(dt)
    const motion = mode === 'walk' ? player.traversal : ordinaryMotion
    map.update(dt, time, player.position, player.velocity, cam, { grounded: player.grounded, motion, mode, footstep: mode === 'walk' && traveler.footstep })
    for (const sound of map.drainSounds?.() ?? []) audio.sound(sound)
    if (map.id!=='road') audio.update(map.id, motion.wind, motion.sliding || motion.quicksand, map.windHush?.() ?? 0)
    // Resizing clears the default framebuffer. Resize first so this very frame repaints it.
    if (time >= nextUI && time > 4 && time % 2 < .24 && fps < 33 && scale > .69 && aspect > 1.15) { scale -= .10; resize() }
    renderer.render(scene, cam)
    if (time < nextUI) return
    nextUI = time + .22
    const stats = status()!
    const { x, y, z } = mode === 'walk' ? stats.position : stats.camera
    metrics.textContent = stats.fps + ' FPS / ' + stats.drawCalls + ' DRAW / ' + stats.triangles.toLocaleString('en-US') +
      ' TRI\n' + x.toFixed(1) + ', ' + y.toFixed(1) + ', ' + z.toFixed(1) +
      (mode === 'walk' ? '  ·  ' + Math.hypot(stats.velocity.x, stats.velocity.z).toFixed(1) + ' m/s' : '')
    activity.textContent = stats.activity.name
  }
  help.textContent = 'WASD 移动 · Shift 冲刺 · 空格跳跃 · 左键 / F 挥刀 · 右键拖动镜头'
  resize()
  renderer.setAnimationLoop(loop)
  void load(requested)
}

try { run() } catch (error) {
  get('notice').textContent = '无法初始化 WebGL 2。'
  console.error(error)
}

