import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { inspectTravelerPose } from './traveler-qa-clearance.ts'

const width = 390, height = 384
const angles = [0, Math.PI / 2, Math.PI, -Math.PI / 2, 3 * Math.PI / 4]
const gameCameras = {
  front: [.19, 1.3, 3.22, 1.02],
  rear: [2.62, 1.48, 4.0, 1.02],
  side: [1.54, 1.17, 4.0, .94],
  portrait: [-.13, 1.73, 1.48, 1.46],
  rearIdle: [Math.PI-.17, 1.31, 3.36, .98],
}
const round = n => Math.round(n * 1000) / 1000
const jpeg = canvas => canvas.toDataURL('image/jpeg', .95).split(',')[1]

// Compare fixed, neutral studio exposures so the former small gray back flap
// and the pale diagonal chest panel cannot pass as a wrapped ivory cloak.
function idlePalette(source) {
  const sample = document.createElement('canvas')
  sample.width = source.width; sample.height = source.height
  const context = sample.getContext('2d')
  context.drawImage(source, 0, 0)
  function panel(column) {
    const pixels = context.getImageData(column*width, 0, width, height).data
    const background = Array.from(pixels.slice(0,3))
    let count = 0, ivory = 0, crimson = 0, faceAmber = 0, top = height, bottom = 0
    const inside = i => Math.max(Math.abs(pixels[i]-background[0]),
      Math.abs(pixels[i+1]-background[1]), Math.abs(pixels[i+2]-background[2])) > 24
    for (let i = 0; i < pixels.length; i += 4) if (inside(i)) {
      const y = Math.floor(i / (4*width))
      top = Math.min(y,top); bottom = Math.max(y,bottom)
    }
    for (let i = 0; i < pixels.length; i += 4) {
      if (!inside(i)) continue
      const r = pixels[i], g = pixels[i+1], b = pixels[i+2]
      const low = Math.min(r,g,b), high = Math.max(r,g,b)
      count++
      if (low > 151 && high-low < 38) ivory++
      if (r > 65 && r > 1.42*g && r > 1.24*b) crimson++
      if (Math.floor(i/(4*width)) < top + .24*(bottom-top) && r > 150 && r > 1.05*g && g > 1.13*b) faceAmber++
    }
    return { foregroundPixels:count, ivoryFraction:ivory/count, crimsonFraction:crimson/count, faceAmberPixels:faceAmber }
  }
  return { front:panel(0), back:panel(2) }
}

export function openTravelerTurntable(review) {
  const { g, film } = review
  const { hero } = g
  const scene = new THREE.Scene()
  // Borrow the live rig for these renders, leaving its real parent and world transforms intact.
  scene.children.push(hero.root)
  scene.background = new THREE.Color(0x858785)
  const key = new THREE.DirectionalLight(0xffebcd, 2.55)
  const rim = new THREE.DirectionalLight(0xb7dfed, 2.25)
  scene.add(key, rim, key.target, rim.target, new THREE.HemisphereLight(0xe5ebf3, 0x927964, 2.2))
  const renderer = new THREE.WebGLRenderer({ antialias: true })
  const environment = new RoomEnvironment()
  const generator = new THREE.PMREMGenerator(renderer)
  const reflections = generator.fromScene(environment, .08)
  scene.environment = reflections.texture
  scene.environmentIntensity = .44
  environment.dispose()
  generator.dispose()
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.setSize(width * angles.length, height, false)
  renderer.setScissorTest(true)
  const camera = new THREE.OrthographicCamera(-1.15, 1.15, 1.13, -1.13, .04, 100)
  const target = new THREE.Vector3()

  function state() {
    const p = g.physics, nodes = hero.nodes
    const sayaHeel = nodes.SayaEnd.getWorldPosition(new THREE.Vector3())
    const ground = sayaHeel.clone(), normal = new THREE.Vector3()
    const floor = p.footGround(ground, normal, p.pos.y) ? ground.y : p.height(sayaHeel.x, sayaHeel.z)
    const sayaAxis = nodes.Mouth.getWorldPosition(new THREE.Vector3()).sub(sayaHeel)
    const hipAngle = THREE.MathUtils.radToDeg(Math.atan2(sayaAxis.y,Math.hypot(sayaAxis.x,sayaAxis.z)))
    const palm = nodes.LeftHandSocket.getWorldPosition(new THREE.Vector3())
    const gripGap = palm.distanceTo(nodes.TsukaRear.getWorldPosition(new THREE.Vector3()))
    return {
      weapon: hero.weaponModule.id, clip: hero.traveler.animator.actionId,
      gripWeight: hero.traveler.animator.twoHandGripWeight,
      heelClearance: sayaHeel.y - floor, hipAngle, gripGap,
      eyeOpen: nodes.Eyes.scale.y,
      leadingLeg: nodes.ThighL.quaternion.angleTo(nodes.ThighR.quaternion),
      mode: g.mode, pose: hero.lastPose, carry: hero.carry.state, carryPhase: round(hero.carry.phase),
      swordStage: g.sword.stage, move: g.sword.move, swordPhase: round(g.sword.phase), parries: g.parries, hp: g.hp,
      speed: round(Math.hypot(p.vel.x, p.vel.z)), heading: round(p.facing), grounded: p.grounded,
      verticalVelocity: round(p.vel.y), height: round(p.pos.y), land: round(p.land),
    }
  }

  function clearance() {
    hero.traveler.fabric.present()
    hero.batch.sync()
    hero.root.updateMatrixWorld(true)
    return inspectTravelerPose(hero)
  }

  function turntable(measurePalette = false) {
    const gaps = clearance()
    key.target.position.copy(hero.root.position)
    rim.target.position.copy(hero.root.position)
    hero.root.localToWorld(key.position.set(3, 4, 4))
    hero.root.localToWorld(rim.position.set(-3, 2, -4))
    hero.root.localToWorld(target.set(0, .98, 0))
    // Ignore collapsed triangles of hidden equipment when fitting the frame.
    const cloud = []
    const sideA = new THREE.Vector3(), sideB = new THREE.Vector3()
    hero.batch.display.traverseVisible(mesh => {
      if (!mesh.isMesh) return
      const geometry = mesh.geometry
      const points = Array.from({length: geometry.attributes.position.count}, (_, i) =>
        mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld))
      const used = new Set()
      for (let i = 0; i < geometry.index.count; i += 3) {
        const a = geometry.index.getX(i), b = geometry.index.getX(i + 1), c = geometry.index.getX(i + 2)
        sideA.subVectors(points[b], points[a])
        sideB.subVectors(points[c], points[a])
        if (sideA.cross(sideB).lengthSq() > 1e-18) {
          used.add(a)
          used.add(b)
          used.add(c)
        }
      }
      for (const i of used) cloud.push(points[i])
    })
    const extent = new THREE.Box3(), p = new THREE.Vector3()
    // Single isolated actor pass. info.render counts native GPU submissions, including extra material passes.
    const stats = []
    for (const [index, angle] of angles.entries()) {
      const distance = 5
      camera.position.set(Math.sin(angle) * distance, 1.13, Math.cos(angle) * distance)
      hero.root.localToWorld(camera.position)
      camera.lookAt(target)
      camera.updateMatrixWorld()
      extent.makeEmpty()
      for (const point of cloud) extent.expandByPoint(p.copy(point).applyMatrix4(camera.matrixWorldInverse))
      const halfHeight = Math.max(1.12, .55 * (extent.max.y - extent.min.y),
        .55 * (extent.max.x - extent.min.x) * height / width)
      const x = (extent.min.x + extent.max.x) / 2, y = (extent.min.y + extent.max.y) / 2
      camera.left = x - halfHeight * width / height
      camera.right = x + halfHeight * width / height
      camera.top = y + halfHeight
      camera.bottom = y - halfHeight
      camera.updateProjectionMatrix()
      renderer.setViewport(width * index, 0, width, height)
      renderer.setScissor(width * index, 0, width, height)
      renderer.render(scene, camera)
      const { calls, triangles } = renderer.info.render
      stats.push({ draws: calls, triangles })
    }
    return { clearance:gaps, stats, image: jpeg(renderer.domElement), glError: renderer.getContext().getError(),
      palette: measurePalette ? idlePalette(renderer.domElement) : undefined }
  }

  function field(view) {
    const [angle, y, distance, lookY] = gameCameras[view]
    const camera = new THREE.PerspectiveCamera(37, innerWidth / innerHeight, .08, 300)
    hero.root.localToWorld(camera.position.set(Math.sin(angle) * distance, y, Math.cos(angle) * distance))
    hero.root.localToWorld(target.set(0, lookY, 0))
    camera.lookAt(target)
    camera.updateMatrixWorld()
    review.render(camera)
    return { image: jpeg(film.canvas), glError: film.renderer.getContext().getError() }
  }

  function dispose() {
    reflections.dispose()
    renderer.dispose()
  }

  return { state, clearance, turntable, field, dispose }
}
