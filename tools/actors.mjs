import { brocadeMaps } from './brocade.mjs'
import { makeTraveler, softenActor } from './traveler.mjs'
import fs from 'node:fs'
import { Model, maps, texKinds } from './sculpt.mjs'
fs.mkdirSync('public/assets', { recursive: true })
for (const k of texKinds) {
  for (const [label, buf] of Object.entries(maps(k)))
    fs.writeFileSync('public/assets/' + k + '-' + label + '.png', buf)
}
function katana(m, hand, mats, kind) {
  const { steel, light, gold, dark, wood, red, stone } = mats
  const n = m.node('Weapon', hand)
  // Thin, individually edged steel cross sections run along the blade.
  function slices(rows, mat) {
    const rr = rows.map(([z, w, t, ox = 0, oy = 0]) => [
      [ox - w, oy, z],
      [ox, oy + t, z],
      [ox + w, oy, z],
      [ox, oy - t, z],
    ])
    for (let j = 0; j < rr.length - 1; j++)
      for (let i = 0; i < 4; i++)
        m.quad(
          n,
          mat,
          rr[j][i],
          rr[j + 1][i],
          rr[j + 1][(i + 1) % 4],
          rr[j][(i + 1) % 4],
        )
  }
  slices(
    [
      [-0.26, 0.034, 0.03],
      [-0.23, 0.042, 0.036],
      [0.1, 0.039, 0.035],
      [0.14, 0.033, 0.029],
    ],
    dark,
  )
  for (let i = 0; i < 5; i++)
    slices(
      [
        [-0.23 + i * 0.067, 0.044, 0.036],
        [-0.205 + i * 0.067, 0.044, 0.036],
      ],
      gold,
    )
  slices(
    [
      [0.105, 0.105, 0.078],
      [0.132, 0.11, 0.076],
      [0.15, 0.09, 0.065],
    ],
    gold,
  )
  let length = 1.6
  if (kind === 'guardian') {
    slices(
      [
        [0.14, 0.061, 0.057],
        [0.88, 0.063, 0.055],
        [1.02, 0.05, 0.046],
      ],
      wood,
    )
    slices(
      [
        [0.8, 0.08, 0.09],
        [0.92, 0.31, 0.25],
        [1.25, 0.37, 0.22, 0.02],
        [1.48, 0.22, 0.13, 0.08],
        [1.58, 0.1, 0.07, 0.09],
      ],
      stone,
    )
    slices(
      [
        [1.01, 0.35, 0.25],
        [1.075, 0.36, 0.24],
      ],
      gold,
    )
  } else if (kind === 'roamer') {
    slices(
      [
        [0.14, 0.048, 0.026],
        [0.75, 0.058, 0.03, 0.03],
        [1.08, 0.19, 0.05, 0.09],
        [1.34, 0.12, 0.04, 0.13],
        [1.5, 0.003, 0.002, 0.22],
      ],
      steel,
    )
    length = 1.5
  } else {
    const rows = [
      [0.14, 0.051, 0],
      [0.32, 0.055, 0.002],
      [0.85, 0.052, 0.023],
      [1.26, 0.047, 0.042],
      [1.49, 0.038, 0.056],
      [1.6, 0.001, 0.064],
    ]
    for (let j = 0; j < rows.length - 1; j++) {
      const make = ([z, halfWidth, c]) => {
        const w = halfWidth * 0.80, thickness = Math.min(1,halfWidth/.035)
        return [
        [c - w, 0.009*thickness, z],
        [c - w * 0.34, 0.02*thickness, z],
        [c + w, 0.0, z],
        [c - w * 0.34, -0.017*thickness, z],
        ]
      }
      const a = make(rows[j]),
        b = make(rows[j + 1])
      for (let i = 0; i < 4; i++)
        m.quad(
          n,
          i === 1 || i === 2 ? light : steel,
          a[i],
          b[i],
          b[(i + 1) % 4],
          a[(i + 1) % 4],
        )
    }
    slices(
      [
        [0.14, 0.044, 0.016],
        [0.22, 0.043, 0.019],
      ],
      gold,
    )
  }
  if(kind==='traveler') {
    for (const g of m.geo.values()) if(g.node===n) for(let i=0;i<g.p.length;i+=3) {
      g.p[i]*=.84;g.p[i+1]*=.88
      if(g.p[i+2]>.129) g.p[i+2]=.129+(g.p[i+2]-.129)*.79
    }
    length=.129+(length-.129)*.79
    m.node('TsukaRear',n,[0,0,-.157])
  }
  m.node('BladeBase', n, [0, 0, 0.16])
  m.node('BladeTip', n, [kind === 'guardian' ? .09 : kind === 'roamer' ? .22 : kind==='traveler' ? .064*.84 : .064, 0, kind === 'guardian' ? 1.58 : length])
  return n
}
function saya(m,pelvis,dark,gold,kind) {
    const sheath = m.node('Sheath', pelvis, [.246,.082,.012])
    m.node('Mouth',sheath,[0,.104,0])
    // The steel can slide parallel to the socket through every section of the saya.
    // The center follows its curve so the last handspan can taper to the point.
    const roamer = kind === 'roamer'
    const sections = roamer ? [
      [-1.301,.060,.031,.21], [-1.22,.114,.045,.166],
      [-.86,.213,.064,.096], [-.45,.212,.065,.090], [.098,.211,.064,.090]
    ] : [
      [-1.387,.018,.015,.064], [-1.347,.035,.021,.064],
      [-1.235,.049,.028,.054], [-.85,.060,.030,.037],
      [-.35,.070,.032,.022], [.095,.074,.033,.018]
    ]
    if (kind==='traveler') for(const row of sections) {
      row[0]=.104+(row[0]-.104)*.79;row[1]*=.84;row[2]*=.88;row[3]*=.84
    }
    const lining = [...sections].reverse().map(([y,rx,rz,x], i) => [
      y+(i === sections.length-1 ? .004 : 0), rx*.96, rz*.94, x
    ])
    m.loft(sheath,dark,[...sections,...lining],12)
    const bands = roamer ? [[-1.25,.009],[-.37,.018],[.077,.027]] : [[-1.364,.012],[-.28,.014],[.079,.025]]
    for (const [originalY, h] of bands) {
      const y=kind==='traveler' ? .104+(originalY-.104)*.79 : originalY, bandHeight=kind==='traveler'? h*.79:h
      const j = sections.findIndex(r => r[0] >= y)
      const left = sections[Math.max(0,j-1)], right = sections[j]
      const f = (y-left[0])/(right[0]-left[0] || 1)
      const radius = (axis) => left[axis]+(right[axis]-left[axis])*f
      const band = [y,radius(1)+.004,radius(2)+.003,radius(3)]
      const lip = [y+bandHeight,...band.slice(1)]
      const bore = [lip[0],radius(1)*.96,radius(2)*.94,radius(3)]
      m.loft(sheath,gold,[band,lip,bore,[y,...bore.slice(1)],band],12,null,false)
    }
}
const palettes = {
  traveler: ['263f43', '17282f', 'd85134', 'b69a58', '6b7e77'],
  roamer: ['788456', '364b40', 'cc8742', 'a6945d', '8c9f83'],
  guardian: ['858d81', '414c4b', 'bc6536', 'b39458', 'aab4a6'],
  duelist: ['334b51', '252d36', 'b54532', 'ddbb79', '7e8b8c'],
}
function humanoid(kind) {
  const m = new Model(),
    [base, deep, accent, brass, mid] = palettes[kind],
    mat = (n, c, k, r, me) => m.material(n, c, k, r, me)
  const cloak = mat(
      'Mantle',
      base,
      kind === 'guardian' ? 'stone' : 'linen',
      0.88,
    ),
    dark = mat('Indigo', deep, 'linen', 0.9),
    red = mat('Vermilion', accent, 'linen', 0.82),
    gold = mat('Old brass', brass, 'iron', 0.49, 0.56),
    stone = mat('Carved plates', mid, 'stone', 0.9),
    wood = mat('Leather', '503e32', 'leather', 0.87),
    steel = mat('Spine steel', '788d91', 'iron', 0.4, 0.87),
    light = mat('Honed edge', 'e0ebdd', 'iron', 0.22, 0.91),
    mask = mat('Hood interior', '1b2727', 'leather', 0.85)
  const pelvis = m.node('Pelvis', 0, [0, 0.84, 0]),
    chest = m.node('Chest', pelvis, [0, 0.04, 0]),
    head = m.node('Head', chest, [0, 0.6, 0.025])
  m.loft(
    chest,
    dark,
    [
      [-0.16, 0.22, 0.15],
      [0.1, 0.28, 0.19],
      [0.43, 0.31, 0.17],
      [0.55, 0.23, 0.15],
    ],
    10,
  )
  const pairs = {}
  for (const s of [-1, 1]) {
    const k = s < 0 ? 'R' : 'L',
      leg = m.node('Thigh' + k, pelvis, [s * 0.125, -0.015, 0]),
      shin = m.node('Shin' + k, leg, [0, -0.37, 0]),
      foot = m.node('Foot' + k, shin, [0, -0.35, 0])
    m.loft(
      leg,
      dark,
      [
        [-0.4, 0.087, 0.09],
        [-0.22, 0.12, 0.12],
        [0.02, 0.135, 0.12],
      ],
      7,
    )
    m.loft(
      shin,
      wood,
      [
        [-0.33, 0.071, 0.07],
        [-0.23, 0.081, 0.093],
        [-0.09, 0.104, 0.086],
        [0.018, 0.096, 0.09],
      ],
      7,
    )
    for (const y of [-0.2, -0.09])
      m.loft(
        shin,
        stone,
        [
          [y, 0.088, 0.094],
          [y + 0.034, 0.096, 0.098],
        ],
        7,
      )
    m.loft(
      foot,
      wood,
      [
        [-0.093, 0.097, 0.159, 0, 0.047],
        [-0.052, 0.105, 0.17, 0, 0.057],
        [0.03, 0.082, 0.12, 0, 0.018],
        [0.071, 0.075, 0.076],
      ],
      7,
    )
    const arm = m.node('Arm' + k, chest, [s * 0.26, 0.43, 0]),
      fore = m.node('Fore' + k, arm, [0, -0.285, 0]),
      hand = m.node('Hand' + k, fore, [0, -0.26, 0])
    pairs[k] = { leg, shin, foot, arm, fore, hand }
    m.loft(
      arm,
      cloak,
      [
        [-0.28, 0.095, 0.106],
        [-0.18, 0.12, 0.12],
        [-0.045, 0.152, 0.14],
        [0.045, 0.102, 0.101],
      ],
      7,
    )
    m.loft(
      fore,
      dark,
      [
        [-0.255, 0.069, 0.071],
        [-0.14, 0.084, 0.083],
        [0, 0.098, 0.1],
      ],
      7,
    )
    m.loft(
      fore,
      gold,
      [
        [-0.21, 0.075, 0.078],
        [-0.177, 0.083, 0.083],
      ],
      7,
    )
    m.loft(
      hand,
      wood,
      [
        [-0.087, 0.065, 0.06],
        [-0.035, 0.078, 0.068],
        [0.044, 0.061, 0.065],
      ],
      7,
    )
  }
  m.loft(
    chest,
    wood,
    [
      [-0.025, 0.281, 0.2],
      [0.053, 0.288, 0.2],
    ],
    10,
  )
  m.loft(
    chest,
    red,
    [
      [0.018, 0.29, 0.202],
      [0.049, 0.286, 0.207],
    ],
    10,
  )
  // Draped, pleated, open-front cape. Separate collar, hems and secondary panels move under inertia.
  const cape = m.node('Cape', chest, [0, 0.46, -0.02]),
    N = 18,
    rows = []
  const capeRing = (j, i) => {
    const a = 0.73 + ((Math.PI * 2 - 1.46) * i) / N,
      widths = [0.2, 0.37, 0.405, 0.49, 0.54],
      depths = [0.13, 0.217, 0.255, 0.29, 0.35],
      ys = [0.085, -0.025, -0.22, -0.5, -0.76]
    const fold = i % 2 === 0 ? 1.045 : 0.958,
      back = (1 - Math.cos(a)) * 0.5
    return [
      Math.sin(a) * widths[j] * fold,
      ys[j] - (j > 2 ? 0.09 * back + 0.04 * Math.sin(i * 1.8) : 0),
      Math.cos(a) * depths[j] * fold -
        { 0: 0, 1: 0, 2: 0.025, 3: 0.06, 4: 0.105 }[j],
    ]
  }
  for (let j = 0; j < 5; j++)
    rows.push(Array.from({ length: N + 1 }, (_, i) => capeRing(j, i)))
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < N; i++) {
      const v = 0.87 + 0.12 * ((i % 3) / 2)
      m.quad(
        cape,
        cloak,
        rows[j][i],
        rows[j + 1][i],
        rows[j + 1][i + 1],
        rows[j][i + 1],
        v,
      )
      if (j === 3) {
        const mix = (a, b, t) => a.map((x, k) => x + (b[k] - x) * t)
        m.quad(
          cape,
          gold,
          mix(rows[j][i], rows[j + 1][i], 0.83),
          mix(rows[j][i], rows[j + 1][i], 0.88),
          mix(rows[j][i + 1], rows[j + 1][i + 1], 0.88),
          mix(rows[j][i + 1], rows[j + 1][i + 1], 0.83),
        )
      }
    }
  // Heraldic stitching on the back of the mantle: nested split chevrons.
  for (const s of [-1, 1]) {
    for (const y of [-0.32, -0.42])
      m.quad(
        cape,
        gold,
        [0, y - 0.09, -0.335],
        [s * 0.175, y + 0.035, -0.285],
        [s * 0.175, y + 0.06, -0.285],
        [0, y - 0.052, -0.338],
      )
  }
  m.loft(
    chest,
    red,
    [
      [0.41, 0.29, 0.22],
      [0.48, 0.32, 0.215],
      [0.55, 0.24, 0.178],
    ],
    11,
  )
  const scarf = m.node('Scarf', chest, [0.13, 0.49, -0.15])
  m.quad(
    scarf,
    red,
    [-0.06, 0, 0],
    [0.06, 0.015, 0],
    [0.21, -0.14, -0.38],
    [0.064, -0.2, -0.39],
  )
  const tail = m.node('ScarfTip', scarf, [0.11, -0.165, -0.37])
  m.quad(
    tail,
    red,
    [-0.04, -0.034, 0],
    [0.095, 0.024, 0],
    [0.26, -0.1, -0.39],
    [0.12, -0.132, -0.31],
  )
  if (kind === 'guardian') {
    m.loft(
      head,
      stone,
      [
        [-0.15, 0.19, 0.18],
        [0.01, 0.28, 0.21],
        [0.27, 0.23, 0.18],
        [0.38, 0.1, 0.11],
      ],
      7,
    )
    m.loft(
      chest,
      stone,
      [
        [0.23, 0.33, 0.22],
        [0.38, 0.43, 0.28],
        [0.54, 0.32, 0.22],
      ],
      8,
    )
    for (const s of [-1, 1])
      m.loft(
        pairs[s < 0 ? 'R' : 'L'].arm,
        stone,
        [
          [-0.17, 0.17, 0.17],
          [-0.05, 0.23, 0.22],
          [0.17, 0.11, 0.15, s * 0.05, 0],
        ],
        6,
      )
  } else {
    const hood = m.node('Hood', head)
    const shape = [
      [0, 0.25, 0.213, 0, -0.008],
      [0.2, 0.28, 0.245, 0, -0.027],
      [0.36, 0.212, 0.202, 0.018, -0.059],
      [0.48, 0.103, 0.128, 0.04, -0.116],
      [0.49, 0.025, 0.064, 0.075, -0.32],
    ]
    m.loft(hood, cloak, shape, 11, (p, i, j, a) => [
      p[0],
      p[1] + (j === 0 ? 0.115 * Math.cos(a) : 0),
      p[2] + (j === 1 ? 0.035 * Math.cos(a) : 0),
    ])
    // Angular inset with ochre piping and a forward brow.
    const outline = [
      [-0.191, 0.194, 0.234],
      [-0.121, 0.294, 0.259],
      [0.038, 0.32, 0.283],
      [0.166, 0.244, 0.242],
      [0.166, 0.111, 0.212],
      [0.05, -0.003, 0.189],
      [-0.093, 0.043, 0.2],
      [-0.17, 0.117, 0.218],
    ]
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i],
        b = outline[(i + 1) % outline.length]
      m.tri(hood, mask, [0, 0.16, 0.264], b, a)
      const outer = (v) => [
        v[0] * 1.082,
        0.15 + (v[1] - 0.15) * 1.1,
        v[2] - 0.002,
      ]
      m.quad(hood, gold, a, b, outer(b), outer(a))
    }
    for (const side of [-1, 1]) {
      const xx = side * 0.085
      m.quad(
        hood,
        stone,
        [xx - 0.041, 0.185, 0.27],
        [xx + 0.042, 0.188 + side * 0.012, 0.27],
        [xx + 0.033, 0.202 + side * 0.012, 0.271],
        [xx - 0.038, 0.197, 0.271],
      )
    }
    if (kind === 'duelist') {
      for (const s of [-1, 1])
        m.loft(
          head,
          gold,
          [
            [0.24, 0.052, 0.055, s * 0.19, 0],
            [0.43, 0.047, 0.04, s * 0.28, -0.03],
            [0.57, 0.008, 0.009, s * 0.31, -0.065],
          ],
          6,
        )
    }
    if (kind === 'roamer') {
      for (const s of [-1, 1])
        m.loft(
          head,
          wood,
          [
            [0.25, 0.058, 0.05, s * 0.15, -0.07],
            [0.44, 0.043, 0.04, s * 0.21, -0.14],
            [0.64, 0.009, 0.01, s * 0.29, -0.18],
          ],
          5,
        )
    }
  }
  // A short shoulder capelet overlaps the long mantle; its irregular hem casts a separate shadow.
  const short = m.node('Yoke', chest, [0, 0.455, -0.018])
  for (let i = 0; i < N; i++) {
    const a = 0.78 + ((Math.PI * 2 - 1.56) * i) / N,
      b = 0.78 + ((Math.PI * 2 - 1.56) * (i + 1)) / N
    const v = (ang, outer, hem = 0) => [
      Math.sin(ang) * (outer ? 0.395 : 0.19),
      outer ? -0.205 + 0.055 * Math.cos(ang) + hem : 0.075,
      Math.cos(ang) * (outer ? 0.268 : 0.156) - (outer ? 0.03 : 0),
    ]
    m.quad(short, dark, v(a, false), v(a, true), v(b, true), v(b, false))
    m.quad(
      short,
      gold,
      v(a, true, 0.018),
      v(a, true, 0.037),
      v(b, true, 0.037),
      v(b, true, 0.018),
    )
  }
  const pouch = m.node('TravelPouch', pelvis, [-0.31, -0.045, -0.155])
  m.loft(
    pouch,
    wood,
    [
      [-0.16, 0.104, 0.069],
      [-0.11, 0.124, 0.085],
      [0.052, 0.108, 0.089],
      [0.082, 0.084, 0.066],
    ],
    7,
  )
  m.loft(
    pouch,
    gold,
    [
      [-0.046, 0.126, 0.086],
      [-0.023, 0.124, 0.087],
    ],
    7,
  )
  const seam = m.node('ScarfKnot', chest, [0.14, 0.465, -0.198])
  m.loft(
    seam,
    red,
    [
      [-0.055, 0.065, 0.046],
      [0.015, 0.085, 0.055],
      [0.07, 0.048, 0.042],
    ],
    7,
  )
  if (kind === 'guardian') {
    for (let j = 0; j < 3; j++) {
      const y = 0.28 + j * 0.085,
        w = 0.26 - j * 0.022
      m.quad(
        chest,
        stone,
        [-w, y, 0.193],
        [-0.01, y - 0.065, 0.286],
        [w, y, 0.196],
        [0.01, y + 0.065, 0.304],
      )
      m.tri(
        chest,
        gold,
        [-0.036, y + 0.01, 0.306],
        [0, y - 0.052, 0.307],
        [0.036, y + 0.01, 0.307],
      )
    }
    for (let j = 0; j < 3; j++)
      m.loft(
        head,
        stone,
        [
          [0.18, 0.082, 0.075, -0.17 + j * 0.14, -0.04],
          [0.36 + j * 0.033, 0.07, 0.071, -0.18 + j * 0.14, -0.075],
          [0.51 + j * 0.049, 0.01, 0.015, -0.21 + j * 0.14, -0.1],
        ],
        5,
      )
    for (const side of [-1, 1])
      m.quad(
        head,
        gold,
        [side * 0.04, 0.125, 0.205],
        [side * 0.18, 0.146, 0.181],
        [side * 0.17, 0.164, 0.182],
        [side * 0.04, 0.15, 0.208],
      )
  }
  if (kind === 'roamer') {
    m.tri(
      head,
      wood,
      [-0.122, 0.121, 0.26],
      [0.11, 0.118, 0.262],
      [0, -0.076, 0.383],
    )
    for (let j = 0; j < 6; j++) {
      const dx = 0.12 + (j % 3) * 0.05
      m.loft(
        pairs.L.arm,
        cloak,
        [
          [0, 0.045, 0.036, dx - 0.11, 0],
          [0.12, 0.045, 0.026, dx - 0.063, -0.022],
          [0.2 + j * 0.035, 0.005, 0.008, dx + 0.008, -0.1],
        ],
        5,
      )
    }
  }
  if (kind === 'duelist') {
    for (const side of [-1, 1]) {
      const part = pairs[side < 0 ? 'R' : 'L'].arm
      for (let j = 0; j < 2; j++)
        m.loft(
          part,
          stone,
          [
            [-0.125 + j * 0.082, 0.157, 0.13],
            [-0.075 + j * 0.082, 0.164, 0.143],
            [0.01 + j * 0.082, 0.112, 0.107],
          ],
          7,
        )
    }
    m.loft(
      chest,
      red,
      [
        [0.005, 0.291, 0.204],
        [0.082, 0.28, 0.205],
      ],
      11,
    )
  }
  if (kind !== 'guardian') {
    saya(m,pelvis,dark,gold,kind)
  }
  katana(m, pairs.R.hand, { steel, light, gold, dark, wood, red, stone }, kind)
  const loop = (v) => [
    [0, ...v[0]],
    [0.25, ...v[1]],
    [0.5, ...v[2]],
    [0.75, ...v[3]],
    [1, ...v[0]],
  ]
  const channels = []
  for (const [key, sign] of [
    ['R', 1],
    ['L', -1],
  ]) {
    const b = pairs[key],
      ph = sign === 1 ? 0 : 2,
      shift = (v) => loop([0, 1, 2, 3].map((i) => [v[(i + ph) % 4], 0, 0]))
    channels.push(
      [b.leg, shift([-0.79, -0.18, 0.69, 0.08])],
      [b.shin, shift([0.16, 0.11, 0.46, 1.05])],
      [b.foot, shift([0.15, -0.04, -0.16, -0.22])],
      [b.arm, shift([0.47, 0.06, -0.55, -0.04])],
      [b.fore, shift([-0.44, -0.52, -0.64, -0.48])],
    )
  }
  channels.push([
    chest,
    loop([
      [-0.07, -0.1, -0.05],
      [-0.1, 0, 0],
      [-0.07, 0.1, 0.05],
      [-0.1, 0, 0],
    ]),
  ])
  m.clip('Run', 0.5, channels)
  m.clip('Idle', 2.5, [
    [
      chest,
      loop([
        [0.02, 0, 0],
        [0.006, 0.021, 0.008],
        [-0.013, 0, 0],
        [0.005, -0.016, -0.008],
      ]),
    ],
    [
      head,
      loop([
        [0, 0, 0],
        [0.018, -0.012, 0],
        [0, 0.012, 0],
        [-0.012, 0.01, 0],
      ]),
    ],
  ])
  m.clip('Leap', 0.45, [
    [
      pairs.R.leg,
      [
        [0, 0, 0, 0],
        [0.4, -0.71, 0, 0.1],
        [1, -0.52, 0, 0.1],
      ],
    ],
    [
      pairs.L.leg,
      [
        [0, 0, 0, 0],
        [0.4, 0.34, 0, -0.1],
        [1, 0.4, 0, -0.1],
      ],
    ],
    [
      pairs.R.shin,
      [
        [0, 0, 0, 0],
        [1, 0.83, 0, 0],
      ],
    ],
  ])
  softenActor(m,kind)
  m.save('public/assets/' + kind + '.glb')
}
for (const k of ['roamer','guardian','duelist']) humanoid(k)
makeTraveler(katana,saya,await brocadeMaps())
function beast() {
  const m = new Model(),
    coat = m.material('Windswept hide', '637e72', 'leather', 0.91),
    mane = m.material('Layered crest', '304f50', 'linen', 0.92),
    bone = m.material('Ossified mask', 'c3bd98', 'stone', 0.86),
    rust = m.material('Ochre fins', 'b5683b', 'leather', 0.77)
  const trunk = m.node('Chest', 0, [0, 0.83, 0])
  m.loft(
    trunk,
    coat,
    [
      [-0.22, 0.22, 0.51],
      [-0.08, 0.34, 0.64],
      [0.12, 0.3, 0.61],
      [0.22, 0.18, 0.47],
    ],
    9,
  )
  const head = m.node('Head', trunk, [0, 0.13, 0.43])
  m.loft(
    head,
    bone,
    [
      [-0.17, 0.14, 0.22, 0, 0.17],
      [-0.07, 0.21, 0.27, 0, 0.16],
      [0.08, 0.215, 0.25, 0, 0.105],
      [0.19, 0.14, 0.16],
    ],
    7,
  )
  m.node('BladeBase', head, [0, 0, 0.22])
  m.node('BladeTip', head, [0, -0.06, 0.64])
  const tail = m.node('Tail', trunk, [0, 0.03, -0.52])
  m.loft(
    tail,
    mane,
    [
      [-0.11, 0.11, 0.17],
      [0, 0.135, 0.29, 0, -0.16],
      [0.14, 0.11, 0.3, 0, -0.32],
      [0.25, 0.018, 0.13, 0, -0.56],
    ],
    6,
  )
  for (const s of [-1, 1]) {
    m.loft(
      head,
      mane,
      [
        [0.1, 0.092, 0.069, s * 0.13, -0.04],
        [0.34, 0.07, 0.07, s * 0.21, -0.1],
        [0.46, 0.007, 0.014, s * 0.245, -0.15],
      ],
      6,
    )
    for (let i = 0; i < 4; i++)
      m.loft(
        trunk,
        i % 2 ? mane : rust,
        [
          [0.05, 0.07, 0.12, s * 0.17, 0.34 - i * 0.19],
          [0.22, 0.073, 0.116, s * 0.24, 0.28 - i * 0.19],
          [0.35 + i * 0.023, 0.004, 0.012, s * 0.32, 0.12 - i * 0.205],
        ],
        5,
      )
  }
  const legs = []
  for (const [i, x, z] of [
    ['FR', -0.22, 0.37],
    ['FL', 0.22, 0.37],
    ['BR', -0.22, -0.36],
    ['BL', 0.22, -0.36],
  ]) {
    const a = m.node('Leg' + i, trunk, [x, -0.055, z]),
      b = m.node('Knee' + i, a, [0, -0.33, -0.04])
    m.loft(
      a,
      coat,
      [
        [-0.37, 0.067, 0.082],
        [-0.19, 0.105, 0.13],
        [0.04, 0.15, 0.166],
      ],
      7,
    )
    m.loft(
      b,
      mane,
      [
        [-0.36, 0.063, 0.115, 0, 0.063],
        [-0.28, 0.055, 0.066, 0, 0],
        [-0.04, 0.065, 0.085],
      ],
      6,
    )
    legs.push(a)
  }
  m.clip(
    'Run',
    0.39,
    legs.map((n, i) => [
      n,
      [
        [0, (i === 0 || i === 3 ? 1 : -1) * 0.72, 0, 0],
        [0.5, (i === 0 || i === 3 ? -1 : 1) * 0.72, 0, 0],
        [1, (i === 0 || i === 3 ? 1 : -1) * 0.72, 0, 0],
      ],
    ]),
  )
  m.clip('Idle', 1.45, [
    [
      head,
      [
        [0, 0.02, 0, 0],
        [0.5, -0.085, 0.06, 0],
        [1, 0.02, 0, 0],
      ],
    ],
  ])
  softenActor(m,'beast')
  m.save('public/assets/beast.glb')
}
beast()
