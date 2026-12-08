import * as T from 'three'
import { rng, clamp } from '../core/config'
import { height, track } from './terrain'
import { daylight } from '../render/daylight'
import { surface } from './scenery'
type P = [number, number, number]
type GrassData = {
  positions: number[]
  colors: number[]
  bend: number[]
  uv: number[]
}
export class Meadow {
  time = { value: 0 }
  player = { value: new T.Vector3() }
  speed = { value: 0 }
  constructor(scene: T.Scene) {
    const random = rng(61209),
      tiles = new Map<number, GrassData>(),
      pal = [
        '#72964e',
        '#7da75a',
        '#a5ac68',
        '#a6bc72',
        '#5d8d59',
        '#669960',
      ].map((c) => new T.Color(c)),
      blossoms = ['#e9dda8', '#fff0c3', '#d38f49', '#c85935'].map(
        (c) => new T.Color(c),
      )
    const mat = surface('grass', 0.95)
    mat.normalScale.set(0.07, 0.07)
    mat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        T.ShaderChunk.normal_fragment_begin.replace(
          'gl_FrontFacing ? 1.0 : - 1.0',
          '1.0',
        ),
      )
      sh.uniforms.windTime = this.time
      sh.uniforms.traveler = this.player
      sh.uniforms.runSpeed = this.speed
      sh.vertexShader =
        'attribute float bend; uniform float windTime; uniform float runSpeed; uniform vec3 traveler;\n' +
        sh.vertexShader
      sh.vertexShader = sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
   float gust=sin(position.x*.32+position.z*.19+windTime*1.79)+.52*sin(position.z*.57-windTime*2.22);vec2 away=position.xz-traveler.xz;float foot=1.-smoothstep(.08,1.5,length(away));
   transformed.xz+=bend*bend*(vec2(.082,.041)*gust+normalize(away+vec2(.001))*foot*(.12+.021*runSpeed)); transformed.y-=bend*bend*foot*.065;`,
      )
    }
    daylight(mat, 'grass')
    const tri = (g: GrassData, p: P[], colors: T.Color[], b: number[]) => {
      for (let i = 0; i < 3; i++) {
        g.positions.push(...p[i])
        g.colors.push(colors[i].r, colors[i].g, colors[i].b)
        g.bend.push(b[i])
        g.uv.push(p[i][0] * 0.4, p[i][2] * 0.4 + p[i][1] * 0.14)
      }
    }
    const root = new T.Color(),
      tip = new T.Color(),
      middle = new T.Color(),
      petal = new T.Color()
    for (let i = 0; i < 29500; i++) {
      const size = i < 18000 ? 69 : 169,
        x = (random() - 0.5) * size,
        z = (random() - 0.5) * size,
        t = track(x, z),
        edge = clamp((t - 1.25) / 1.7, 0, 1)
      if (random() > edge * 0.96 + 0.018) continue
      const key = Math.floor((x + 90) / 22.5) + 8 * Math.floor((z + 90) / 22.5)
      if (!tiles.has(key))
        tiles.set(key, { positions: [], colors: [], bend: [], uv: [] })
      const g = tiles.get(key)!,
        y = height(x, z) - 0.03
      const c =
          pal[
            (Math.floor((Math.sin(z * 0.14 + x * 0.11) + 1) * 1.0) +
              Math.floor(random() * 5)) %
              pal.length
          ],
        h = (0.16 + random() * 0.26) * (0.45 + 0.55 * edge),
        flowers =
          Math.sin(x * 0.79 + z * 0.29) * Math.cos(z * 0.68) > 0.1 &&
          random() < 0.19
      root.copy(c).multiplyScalar(0.68)
      middle.copy(c).multiplyScalar(0.99)
      tip.copy(c).lerp(new T.Color('#dbcc77'), 0.16 + random() * 0.22)
      for (let j = 0; j < 4; j++) {
        const a = random() * 6.283,
          dx = Math.cos(a) * (0.055 + random() * 0.1),
          dz = Math.sin(a) * (0.055 + random() * 0.1),
          wid = 0.021 + random() * 0.034,
          hh = h * (0.62 + random() * 0.64),
          ox = x + dx,
          oz = z + dz,
          bx = Math.sin(a) * wid,
          bz = -Math.cos(a) * wid
        const p0: P = [ox - bx, y, oz - bz],
          p1: P = [ox + bx, y, oz + bz],
          p2: P = [
            ox + dx * 0.57 + bx * 0.36,
            y + hh * 0.58,
            oz + dz * 0.57 + bz * 0.36,
          ],
          p3: P = [ox + dx * 1.68 + 0.074, y + hh, oz + dz * 1.74 + 0.023]
        tri(g, [p0, p1, p2], [root, root, middle], [0, 0, 0.62])
        tri(g, [p0, p2, p3], [root, middle, tip], [0, 0.62, 1])
      }
      if (flowers) {
        const chosen =
          blossoms[
            random() < 0.73 ? (random() < 0.6 ? 0 : 1) : random() < 0.7 ? 2 : 3
          ]
        for (let n = 0; n < 2; n++) {
          const xx = x + (random() - 0.5) * 0.26,
            zz = z + (random() - 0.5) * 0.24,
            hh = h * (1.1 + random() * 0.6),
            size = 0.038 + random() * 0.039
          tri(
            g,
            [
              [xx - 0.01, y, zz],
              [xx + 0.01, y, zz],
              [xx + 0.047, y + hh, zz],
            ],
            [root, middle, middle],
            [0, 0, 1],
          )
          for (let j = 0; j < 4; j++) {
            const a = j * 1.57 + 0.2,
              ax = Math.cos(a) * size,
              az = Math.sin(a) * size
            petal.copy(chosen).multiplyScalar(j % 2 ? 0.92 : 1.1)
            tri(
              g,
              [
                [xx + 0.047, y + hh, zz],
                [
                  xx + 0.047 + ax - az * 0.65,
                  y + hh + 0.025,
                  zz + az + ax * 0.65,
                ],
                [
                  xx + 0.047 + ax + az * 0.65,
                  y + hh + 0.036,
                  zz + az - ax * 0.65,
                ],
              ],
              [chosen, petal, petal],
              [1, 1, 1],
            )
          }
        }
      }
    }
    // Slender seed-bearing stems and poppy patches give the grassland a finer middle scale.
    const straw = new T.Color('#c4b679'),
      husk = new T.Color('#d7c58b'),
      stem = new T.Color('#7d9357'),
      poppy = new T.Color('#c96a46'),
      heart = new T.Color('#815430')
    for (let j = 0; j < 205; j++) {
      const cx = (random() - 0.5) * 96,
        cz = (random() - 0.5) * 94,
        flower = j % 4 === 0
      for (let k = 0; k < (flower ? 12 : 24); k++) {
        const x = cx + (random() - 0.5) * 4.6,
          z = cz + (random() - 0.5) * 3.4
        if (track(x, z) < 2.25) continue
        const g = tiles.get(
          Math.floor((x + 90) / 22.5) + 8 * Math.floor((z + 90) / 22.5),
        )
        if (!g) continue
        const y = height(x, z),
          h = 0.31 + random() * 0.32,
          tip: P = [x + 0.1, y + h, z + 0.035]
        tri(
          g,
          [[x - 0.009, y, z], [x + 0.009, y, z], tip],
          [stem, stem, straw],
          [0, 0, 1],
        )
        if (flower) {
          for (let b = 0; b < 5; b++) {
            const a = b * 1.256 + random() * 0.2,
              dx = Math.cos(a) * 0.065,
              dz = Math.sin(a) * 0.065
            tri(
              g,
              [
                tip,
                [
                  tip[0] + dx - dz * 0.76,
                  tip[1] + 0.039,
                  tip[2] + dz + dx * 0.76,
                ],
                [
                  tip[0] + dx + dz * 0.76,
                  tip[1] + 0.054,
                  tip[2] + dz - dx * 0.76,
                ],
              ],
              [heart, poppy, poppy],
              [1, 1, 1],
            )
          }
        } else {
          for (let b = 0; b < 4; b++) {
            const v = b / 4,
              side = b % 2 ? 1 : -1,
              xx = tip[0] + v * 0.115,
              yy = tip[1] + v * 0.117
            tri(
              g,
              [
                [xx, yy, tip[2]],
                [xx + 0.041 * side, yy + 0.059, tip[2] + 0.02],
                [xx + 0.028, yy + 0.033, tip[2] - 0.011],
              ],
              [straw, husk, husk],
              [1, 1.08, 1.06],
            )
          }
        }
      }
    }
    for (const g of tiles.values()) {
      const geo = new T.BufferGeometry()
      geo.setAttribute('position', new T.Float32BufferAttribute(g.positions, 3))
      geo.setAttribute('color', new T.Float32BufferAttribute(g.colors, 3))
      geo.setAttribute('uv', new T.Float32BufferAttribute(g.uv, 2))
      geo.setAttribute('bend', new T.Float32BufferAttribute(g.bend, 1))
      // Tilt blade normals toward the sky to mimic thin, translucent leaves while keeping cast ground shadows.
      const normals = new Float32Array(g.positions.length)
      for (let i = 0; i < normals.length; i += 3) {
        normals[i] = 0.12
        normals[i + 1] = 0.97
        normals[i + 2] = 0.18
      }
      geo.setAttribute('normal', new T.BufferAttribute(normals, 3))
      geo.computeBoundingSphere()
      const m = new T.Mesh(geo, mat)
      m.receiveShadow = true
      scene.add(m)
    }
  }
  update(time: number, p: T.Vector3, speed: number) {
    this.time.value = time
    this.player.value.copy(p)
    this.speed.value = speed
  }
}
