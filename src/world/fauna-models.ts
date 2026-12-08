import * as T from 'three'
import { Sculpture, type Point } from '../actors/sculpt-surface'

export type FaunaKind = 'birds' | 'insects' | 'deer'
type Paint = { tint: number; motion: number; side: number; flex: number }
const paint = (tint: number, motion = 0, side = 0, flex = 1): Paint => ({ tint, motion, side, flex })

type Wing = readonly [span: number, lift: number, z: number, chord: number, thickness: number, flex: number]
function wing(body: Sculpture<Paint>, port: number[], side: number, rows: readonly Wing[], tint: number, edge: number) {
  const rings = rows.map(([x,y,z,chord,height,flex]) => Array.from({ length: port.length }, (_, i) => {
    const angle = i * 2 * Math.PI / port.length
    const crest = -Math.sin(angle)*side
    return body.vertex([side*x,y+crest*height,z+Math.cos(angle)*chord],
      paint(Math.cos(angle) < -.35 ? edge : tint, 1, side, flex))
  }))
  body.graft(port,rings[0])
  for (let i = 1; i < rings.length; i++) body.band(rings[i-1],rings[i])
  const [x,y,z] = rows[rows.length-1]
  body.cap(rings.at(-1)!,[side*(x+.037),y-.012,z-.03],paint(edge,1,side))
}

function bird(body: Sculpture<Paint>) {
  const rows = [
    [-.496,.079,.007,.013],[-.423,.13,.015,.017],[-.289,.092,.047,.01],
    [-.179,.122,.082,0],[.103,.134,.119,.006],[.192,.095,.089,.04],
    [.259,.073,.073,.088],[.321,.069,.073,.115],[.371,.046,.047,.108],
    [.401,.026,.023,.089],
  ] as const
  const rings = rows.map(([z,w,d,y], i) => body.ring([0,y,z],w,d,12,'front', angle =>
    paint(i === 9 ? 0x564637 : Math.sin(angle)<-.22 ? 0xbda487 : 0x77665a,
      i > 4 ? 3 : 0,0,i > 6 ? 1 : (i-4)*.36),.77))
  const openings = [{start:10,span:4},{start:4,span:4}]
  for (let i = 1; i < rings.length; i++) body.band(rings[i-1],rings[i],i===4?openings:[])
  body.cap(rings[0],[0,.009,-.477],paint(0x715e52),true)
  body.cap(rings.at(-1)!,[0,.081,.455],paint(0x4b3f36,3))
  for (const side of [-1,1])
    wing(body,body.port(rings[3],rings[4],openings[side>0?0:1].start,4),side,[
      [.17,.020,.009,.155,.032,.12],[.28,.043,.01,.175,.036,.42],
      [.43,.051,-.017,.143,.025,.78],[.60,.037,-.078,.101,.012,1],
      [.75,.014,-.152,.052,.006,1],[.84,-.003,-.233,.014,.003,1],
    ],0x947a68,0x62554d)
}

function insect(body: Sculpture<Paint>) {
  const rows = [[-.165,.027,.024],[-.105,.04,.035],[.075,.035,.033],[.152,.022,.025]] as const
  const rings = rows.map(([z,w,d]) => body.ring([0,0,z],w,d,12,'front',() => paint(0x796447)))
  const openings = [{start:10,span:4},{start:4,span:4}]
  for (let i = 1; i < rings.length; i++) body.band(rings[i-1],rings[i],i===2?openings:[])
  body.cap(rings[0],[0,0,-.184],paint(0x796447),true)
  body.cap(rings.at(-1)!,[0,.012,.172],paint(0x796447))
  for (const side of [-1,1])
    wing(body,body.port(rings[1],rings[2],openings[side>0?0:1].start,4),side,[
      [.063,.006,.006,.124,.013,.20],[.137,.031,.037,.214,.022,.46],
      [.294,.044,.073,.217,.024,.91],
      [.456,.018,.17,.102,.013,1],[.49,.002,.229,.024,.006,1],
    ],0xe5ad84,0xc5856c)
  const lamp = [[-.219,.016,.018],[-.162,.055,.045],[-.054,.064,.051],[.022,.040,.033]] as const
  const glows = lamp.map(([z,x,y]) => body.ring([0,0,z],x,y,8,'front',() => paint(0xf7ce7f,5)))
  for (let i = 1; i < glows.length; i++) body.band(glows[i-1],glows[i])
  body.cap(glows[0],[0,0,-.224],paint(0xf7ce7f,5),true)
  body.cap(glows.at(-1)!,[0,0,.041],paint(0xf7ce7f,5))
}

function deer(body: Sculpture<Paint>) {
  const rows = [
    [-.637,.742,.014,.015],[-.552,.739,.059,.036],[-.453,.689,.16,.169],
    [-.267,.681,.209,.214],[-.064,.648,.167,.173],[.167,.674,.162,.192],
    [.356,.703,.187,.210],[.458,.797,.129,.207],[.514,.931,.102,.211],
    [.589,1.045,.095,.138],[.674,1.064,.079,.085],[.760,1.017,.052,.054],
    [.788,1.011,.039,.036],
  ] as const
  const rings = rows.map(([z,y,w,d],i) => {
    const ring = body.ring([0,y,z],w,d,16,'front',angle =>
      paint(i===12 ? 0x584538 : Math.sin(angle)<-.38 ? 0xbb926a : 0x9f7553,
        i > 5 ? 2 : 0,0,i>9?1:Math.max(0,(i-5)*.23)),.85)
    // Two lifted folds in the crown flow into the ears.
    if (i === 9 || i === 10) for (const vertex of [ring[2],ring[6]]) {
      const [x,h,depth] = body.points[vertex]
      body.points[vertex] = [x*(i===9?2.55:1.44),h+(i===9?.113:.043),depth-(i===9?.133:.039)]
    }
    return ring
  })
  const openings = [{start:8,span:3},{start:13,span:3}]
  for (let i = 1; i < rings.length; i++) body.band(rings[i-1],rings[i],i===3||i===6?openings:[])
  body.cap(rings[0],[0,.727,-.66],paint(0xc1a184),true)
  body.cap(rings.at(-1)!,[0,1.003,.805],paint(0x554135,2))
  for (const side of [-1,1]) {
    for (const front of [-1,1]) {
      const x = side*.139, z = front>0?.275:-.32, band = front>0?6:3
      const knee = z+(front>0?.01:.124), hock = z+(front>0?-.025:-.063)
      const port = body.port(rings[band-1],rings[band],openings[side<0?0:1].start,3)
      const leg = [
        [.558,.083,.097,z,.29],[.429,.064,.058,knee,.66],[.348,.049,.058,knee,1],
        [.239,.032,.037,hock,1],[.128,.027,.030,hock,1],[.072,.038,.055,hock+.016,1],
      ] as const
      const joints = leg.map(([y,w,d,c,weight],i) => body.ring([x,y,c],w,d,port.length,'down',() =>
        paint(i > 4 ? 0x5c4b3b : i > 2 ? 0x866849 : 0xa37b56,front>0?4:6,side*front,weight),.86))
      body.graft(port,joints[0])
      for (let i = 1; i < joints.length; i++) body.band(joints[i-1],joints[i])
      body.cap(joints.at(-1)!,[x,.064,hock+.019],paint(0x5c4b3b,front>0?4:6,side*front))
    }
    // Single fork profile per antler, flattened like a folded paper cut.
    const points: readonly Point[] = [
      [.052,1.066,.55],[.086,1.244,.46],[.097,1.396,.38],[.132,1.355,.36],
      [.168,1.461,.26],[.219,1.54,.206],[.203,1.426,.253],[.176,1.343,.302],
      [.214,1.409,.317],[.248,1.435,.335],[.229,1.355,.335],[.16,1.279,.372],[.082,1.067,.55],
    ]
    const polygon = points.map(([x,y,z]) => body.vertex([side*x,y,z],paint(0xc3ae8c,3)))
    const triangles = T.ShapeUtils.triangulateShape(points.map(([x,y])=>new T.Vector2(x,y)),[])
    for (const [a,b,c] of triangles) body.indices.push(polygon[a],polygon[b],polygon[c])
  }
}

export function faunaGeometry(kind: FaunaKind) {
  const body = new Sculpture<Paint>()
  if (kind === 'birds') bird(body)
  else if (kind === 'deer') deer(body)
  else insect(body)
  const color = new T.Color(), colors: number[] = [], motion: number[] = []
  for (const { tint, motion: part, side, flex } of body.styles) {
    color.set(tint)
    colors.push(color.r,color.g,color.b)
    motion.push(part,side,flex)
  }
  return body.geometry().setAttribute('color',new T.Float32BufferAttribute(colors,3))
    .setAttribute('faunaPart',new T.Float32BufferAttribute(motion,3))
}
