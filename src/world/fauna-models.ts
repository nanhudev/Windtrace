import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export type FaunaKind = 'birds' | 'insects' | 'deer'
type Point = readonly [number, number, number]
type Ring = readonly [z: number, width: number, depth: number, centerY: number]

function surface(geometry: T.BufferGeometry, tint: number, part = 0, side = 0) {
  const pos = geometry.getAttribute('position')
  const color = new T.Color(tint), colors = new Float32Array(pos.count * 3)
  const motion = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    const wash = .94 + .10 * Math.sin(pos.getX(i) * 17 + pos.getZ(i) * 9) + .12 * pos.getY(i)
    colors.set([color.r * wash, color.g * wash, color.b * wash], i * 3)
    motion.set([part, side], i * 2)
  }
  return geometry.setAttribute('color', new T.BufferAttribute(colors, 3))
    .setAttribute('faunaPart', new T.BufferAttribute(motion, 2))
}

function loft(rings: readonly Ring[], sides: number) {
  const points: number[] = [], uv: number[] = [], faces: number[] = []
  for (let row = 0; row < rings.length; row++) {
    const [z, width, depth, y] = rings[row]
    for (let i = 0; i <= sides; i++) {
      const u = i / sides, angle = u * Math.PI * 2
      points.push(width * Math.cos(angle), y + depth * Math.sin(angle), z)
      uv.push(u, row / (rings.length - 1))
      if (row && i) {
        const at = points.length / 3 - 1, back = at - sides - 1
        faces.push(back - 1, back, at, back - 1, at, at - 1)
      }
    }
  }
  const g = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(points, 3))
    .setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(faces)
  g.computeVertexNormals()
  const normal = g.getAttribute('normal'), average = new T.Vector3(), other = new T.Vector3()
  for (let row = 0; row < rings.length; row++) {
    const first = row * (sides + 1), last = first + sides
    average.fromBufferAttribute(normal, first).add(other.fromBufferAttribute(normal, last)).normalize()
    normal.setXYZ(first, average.x, average.y, average.z)
    normal.setXYZ(last, average.x, average.y, average.z)
  }
  return g
}

// A raised centre gives each thin flight feather a rounded vane and two softly shaded edges.
function vane(edge: readonly Point[], quill: Point) {
  const p = [...quill, ...edge.flat()], ix: number[] = [], uv = [.5, .5]
  for (let i = 0; i < edge.length; i++) {
    ix.push(0, i + 1, 1 + (i + 1) % edge.length)
    uv.push(edge[i][0], edge[i][2])
  }
  const g = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(p, 3))
    .setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(ix)
  g.computeVertexNormals()
  return g
}

function branch(from: Point, to: Point, base: number, tip: number, sides = 7) {
  const a = new T.Vector3(...from), b = new T.Vector3(...to), axis = b.clone().sub(a)
  const g = new T.CylinderGeometry(tip, base, axis.length(), sides)
  g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), axis.normalize()))
  const middle = a.lerp(b, .5)
  return g.translate(middle.x, middle.y, middle.z)
}

function birds() {
  const p = [
    surface(loft([[-.31,.001,.001,.015],[-.205,.11,.084,0],[-.03,.158,.131,.006],[.142,.129,.113,.022],
      [.227,.077,.075,.071],[.312,.083,.086,.101],[.371,.055,.064,.101],[.394,.017,.027,.097]], 16),0x967659),
    surface(loft([[.299,.04,.027,.078],[.389,.047,.032,.079],[.452,.005,.004,.06]], 10),0x524337,3),
    surface(loft([[-.161,.01,.006,-.08],[-.06,.099,.034,-.09],[.11,.088,.04,-.075],[.218,.008,.009,-.046]], 12),0xd8b894),
  ]
  for (const side of [-1, 1]) {
    const s = side, feather = (x:number,y:number,z:number): Point => [s*x,y,z]
    p.push(surface(vane([
      feather(.06,0,.15),feather(.29,.021,.155),feather(.52,-.01,.098),
      feather(.47,-.024,-.08),feather(.28,-.032,-.20),feather(.095,-.022,-.17),
    ],feather(.28,.039,.003)),0x98775c,1,s))
    for(let i=0;i<6;i++) {
      const x=.22+i*.057,z=.026-i*.027, span=.12+i*.044
      p.push(surface(vane([
        feather(x,.015,z),feather(x+span,.006,z-.10-i*.007),
        feather(x+span-.053,-.011,z-.171),feather(x-.032,-.018,z-.098),
      ],feather(x+span*.46,.025,z-.08)),i%2?0x806149:0x675245,1,s))
    }
    const eye = new T.SphereGeometry(.019,8,5).scale(.62,1,1).translate(s*.077,.139,.336)
    p.push(surface(eye,0x231d18,3))
    p.push(surface(branch([s*.052,-.076,.013],[s*.064,-.198,.049],.016,.01,5),0x7c5440,4))
  }
  for (let i = -2; i <= 2; i++) p.push(surface(vane([
    [i*.018-.023,.013,-.20],[i*.018+.023,.013,-.20],[i*.047+.023,-.008,-.50+Math.abs(i)*.027],
    [i*.047-.015,-.013,-.535+Math.abs(i)*.027],
  ],[i*.031,.025,-.359]),i===0?0x875f4b:0x614d43,2))
  return p
}

function insects() {
  const p = [
    surface(loft([[-.19,0,0,0],[-.12,.047,.033,0],[.09,.035,.031,0],[.172,.015,.015,.012],[.184,0,0,0]], 10),0x574e43),
    surface(loft([[-.20,0,0,0],[-.16,.073,.05,0],[-.015,.092,.066,0],[.039,.059,.045,0],[.06,0,0,0]], 12),0xffd069,5),
  ]
  for(const s of [-1,1]) {
    const pt=(x:number,y:number,z:number):Point=>[x*s,y,z]
    p.push(surface(vane([
      pt(.019,.006,.09),pt(.175,.018,.27),pt(.37,.028,.32),pt(.46,.018,.235),pt(.407,.004,.1),
      pt(.247,-.006,-.043),pt(.082,-.007,-.074),
    ],pt(.232,.041,.126)),0xf4b989,1,s))
    p.push(surface(vane([
      pt(.021,.006,.045),pt(.195,.016,.018),pt(.336,.014,-.04),pt(.365,-.005,-.143),pt(.278,-.014,-.247),
      pt(.134,-.006,-.24),pt(.037,-.006,-.122),
    ],pt(.182,.027,-.092)),0xe9a177,1,s))
    for(const [x,z] of [[.37,.274],[.394,.164],[.278,-.196]]) {
      p.push(surface(vane([pt(.034,.017,.041),pt(x,.024,z),pt(x-.025,.022,z-.027)],
        pt(x*.58,.035,z*.58)),0xa46a57,1,s))
    }
    p.push(surface(branch(pt(.008,.016,.126),pt(.052,.047,.227),.006,.0025,5),0x755749))
  }
  return p
}

function deer() {
  const p = [
    surface(loft([[-.52,.015,.015,.68],[-.463,.175,.21,.682],[-.28,.217,.245,.691],[-.02,.168,.193,.644],
      [.155,.174,.205,.663],[.31,.208,.244,.696],[.425,.126,.159,.731],[.472,.023,.03,.75]],20),0xa16e48),
    surface(loft([[-.423,.013,.026,.646],[-.353,.131,.11,.557],[-.1,.124,.09,.488],
      [.23,.144,.111,.542],[.382,.033,.049,.555]],14),0xd7ae80),
    surface(branch([0,.67,.27],[0,1.00,.49],.145,.101,14),0xaf7c54,2),
    surface(loft([[.363,.014,.03,1.04],[.432,.11,.127,1.056],[.54,.108,.111,1.07],
      [.638,.074,.073,1.032],[.731,.058,.055,1.008],[.766,.014,.02,1.011]],16),0xba8c63,2),
    surface(loft([[.693,.038,.024,1.023],[.738,.058,.038,1.021],[.764,.024,.021,1.019],[.773,0,0,1.019]],10),0x4e3830,2),
    surface(vane([[-.073,.759,-.485],[.075,.762,-.485],[.052,.767,-.57],[.004,.705,-.656],[-.065,.747,-.571]],
      [0,.793,-.565]),0xd3ac83),
  ]
  for(const s of [-1,1]) {
    p.push(surface(vane([[s*.055,1.116,.442],[s*.150,1.145,.422],[s*.231,1.25,.367],
      [s*.186,1.264,.350],[s*.069,1.174,.378]],[s*.134,1.177,.410]),0xc69571,2))
    p.push(surface(new T.SphereGeometry(.024,8,5).scale(.68,1,1).translate(s*.100,1.082,.593),0x3b3029,2))
    for (const [from,to,r,tip] of [
      [[.067,1.134,.447],[.18,1.395,.366],.032,.019],
      [[.18,1.395,.366],[.257,1.564,.258],.020,.005],
      [[.157,1.346,.38],[.19,1.486,.500],.018,.005],
      [[.207,1.444,.332],[.311,1.513,.342],.013,.003],
    ] as const) {
      p.push(surface(branch([from[0]*s,from[1],from[2]],[to[0]*s,to[1],to[2]],r,tip,6),0xc2aa87,3))
    }
    for(const front of [-1,1]) {
      const x=s*.144,z=front>0?.278:-.322, knee=z+(front>0?.008:.135), hock=z+(front>0?-.025:-.065)
      const tag=s*front
      p.push(surface(branch([x,.676,z],[x*1.04,.345,knee],front>0?.088:.108,.053),0x9d6c47,4,tag))
      p.push(surface(branch([x*1.04,.35,knee],[x,.094,hock],.048,.031),0x936440,4,tag))
      p.push(surface(loft([[hock-.049,.002,.01,.066],[hock-.032,.041,.066,.065],
        [hock+.042,.045,.064,.064],[hock+.062,.007,.022,.041]],10).translate(x,0,0),0x55453a,4,tag))
    }
  }
  return p
}

export function faunaGeometry(kind: FaunaKind) {
  const parts=kind==='birds'?birds():kind==='insects'?insects():deer()
  const geometry=mergeGeometries(parts)
  for(const part of parts) part.dispose()
  return geometry
}
