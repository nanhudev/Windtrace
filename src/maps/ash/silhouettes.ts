// The original contours are drawn in profile. Small cut-outs separate sleeves, hems
// and hands; keeping those spaces in the distance field matters at walking distance.
const returning = `
 M76 12 C70 10 64 12 61 17 Q58 22 61 28 L58 33 L63 34 Q63 40 69 39
 L68 44 Q61 46 55 53 Q51 61 48 74 L44 94 Q44 98 48 100 L53 96
 L59 78 Q61 87 57 103 L51 121 Q58 125 66 125 L64 146 L62 166
 Q58 170 53 171 L52 174 Q61 177 70 172 L74 149 L78 130
 Q78 145 82 155 L85 168 L82 172 Q81 175 89 175 L98 175 Q99 172 93 170
 L90 161 L88 144 L88 122 L95 119 Q90 102 88 87 L90 75 Q92 61 86 51
 L78 45 L76 38 Q81 33 81 25 Q83 19 79 16 Z
 M84 59 Q91 62 94 73 L99 82 L106 78 Q110 74 113 76
 Q114 78 110 80 L108 84 L97 90 Q93 91 88 84 L82 75 Z`
const gazing = `
 M62 28 Q57 28 54 23 C50 17 54 9 61 7 Q69 5 74 9
 L78 11 L79 13 L75 15 Q77 20 72 23 L68 25 L69 31
 Q77 34 79 43 L83 62 Q84 69 78 75 L73 79 Q73 93 80 109
 L86 123 L77 127 L73 158 L77 167 Q83 168 85 172 Q77 174 69 171
 L65 159 L65 134 L61 130 Q57 150 51 161 L46 167 Q47 172 40 174
 L31 173 Q31 170 37 168 L43 157 L49 136 L53 125 L44 123
 Q48 105 49 93 L50 70 L43 85 L37 91 Q34 93 33 90 Q34 85 37 81
 L42 66 L47 46 Q50 36 59 33 Z
 M67 38 Q70 31 73 24 L81 12 Q81 8 84 7 L85 13 Q86 8 88 10
 L87 17 L83 20 L79 32 L74 47 Z`
const runner = `
 M86 20 Q82 18 81 13 C80 6 87 2 94 5 Q99 6 101 13
 L104 17 L101 19 Q99 25 94 26 L92 31 Q93 37 92 44 L97 56
 L112 47 L115 40 Q118 35 119 39 L118 43 Q122 39 123 42 L120 48
 L117 51 L102 67 Q96 72 91 64 L83 54 L77 70 L70 83 Q76 90 85 101
 L94 111 Q95 116 89 120 L72 128 L54 140 Q53 147 49 149 L43 155
 Q40 156 40 152 L45 138 L49 134 L72 117 L77 113 L61 102
 L51 113 L37 128 L20 145 L18 155 Q16 158 15 154 L15 146
 Q10 151 10 147 L14 137 L22 134 L32 121 L45 102 L51 92
 L39 87 Q48 82 54 74 L61 60 L67 46 L58 54 L43 60 L33 61
 Q29 60 34 57 L39 56 L35 54 L44 53 L56 47 L68 34 Q73 29 82 29 Z`
const sitting = `
 M62 45 C56 40 57 33 61 29 Q66 24 74 28 Q79 31 78 37
 L81 43 L77 44 Q77 48 70 49 L69 54 Q77 58 78 70
 L80 86 L94 91 L101 88 Q106 85 107 89 L103 93 Q109 91 108 94
 L99 98 L78 95 Q73 95 69 89 L65 80 L64 92 Q64 99 70 106
 L89 103 Q101 101 105 110 L112 129 L124 151 L129 155
 Q126 158 117 156 L111 148 L99 132 L91 119 L78 125
 L92 127 Q97 129 94 138 L88 154 L87 163 Q89 165 95 165
 L98 168 Q91 171 80 169 L78 164 L79 151 L81 137 L56 139
 Q45 140 39 134 L30 132 Q35 126 34 116 L35 95 Q37 79 43 65
 Q48 55 60 55 L63 51 Z
 M43 78 L37 94 L28 113 L24 120 Q24 124 27 123 L30 119
 L33 119 L38 113 L48 94 Z`
const turning = `
 M74 14 Q67 11 61 16 Q56 20 58 28 L55 31 L59 33 Q59 39 65 38
 L64 44 Q53 46 48 54 L41 74 L34 89 L27 94 Q24 96 27 98 L35 95
 L40 95 L49 80 L56 66 L56 81 Q57 91 52 105 L43 127
 Q49 125 57 128 L64 130 L61 150 L55 166 L49 170 Q48 173 53 173
 L62 171 L65 165 L70 151 L76 132 L80 146 L90 163 L91 169
 L97 173 L104 174 Q106 171 100 167 L95 158 L89 142 L86 126
 L96 122 Q89 106 86 91 L86 74 L96 68 L103 69 Q111 71 111 68
 L106 65 L113 64 Q115 61 109 62 L101 62 L94 61 L83 66
 Q84 54 75 48 L71 43 L71 37 Q77 32 77 27 Q82 24 80 19 Q79 16 74 14 Z`
const woman = `
 M83 29 Q80 25 81 20 Q82 14 88 14 Q94 13 96 20 Q101 22 97 26
 L94 26 L92 30 L93 34 Q99 36 101 47 L107 66 L116 79 L119 82
 Q120 86 116 85 L110 80 L100 70 L96 63 Q96 78 99 94
 L107 115 Q98 120 87 120 L85 138 L84 155 Q88 157 89 160
 L80 160 L78 157 L78 137 L79 123 L73 136 L65 152 L65 158
 L58 160 L53 159 Q54 156 59 154 L63 143 L69 122 L65 120
 Q63 111 68 99 L74 77 L77 62 L72 70 L60 80 Q55 83 51 79
 L53 76 L58 75 L67 65 L74 46 Q76 38 84 35 Z`
const partner = `
 M30 35 C25 32 25 24 29 20 Q35 16 41 20 L44 24 L43 28
 L46 31 L43 32 L42 36 L37 37 L37 40 Q45 44 46 52
 L49 67 L58 76 L62 77 L63 81 Q60 83 55 81 L44 74 L39 68
 L41 84 L46 104 L41 108 L43 135 L46 152 L52 157 Q52 160 45 159
 L39 157 L36 150 L32 123 L27 138 L22 157 L15 160 L8 160
 Q8 157 15 154 L17 145 L21 125 L23 106 L16 104 Q19 92 18 76
 L14 86 L10 88 L12 80 L12 65 L16 48 Q19 42 28 40 Z`
const umbrella = `
 M12 49 Q23 23 67 16 L67 12 Q67 9 69 11 L70 16
 Q103 16 127 38 Q112 36 103 43 Q91 37 79 44
 Q69 41 59 49 Q48 44 37 52 Q26 49 12 56 Z
 M66 24 L69 23 L78 99 Q79 106 74 108 Q68 110 67 104 L69 103
 Q74 108 75 102 Z
 M65 67 C58 61 60 53 65 50 Q73 46 78 52 Q82 56 79 63
 L76 66 L76 71 Q85 75 85 88 L83 111 L87 129 L94 147
 L82 150 L83 162 L89 169 Q87 172 78 169 L73 160 L70 149
 L65 166 L65 172 Q60 175 52 174 Q52 171 58 168 L62 149 L49 147
 Q55 130 56 117 L55 99 L51 89 L47 87 Q43 86 44 83 L49 82
 L55 83 L61 89 L63 77 L68 72 Z`
const leaning = `
 M83 36 Q76 32 77 23 Q78 17 86 16 Q92 17 94 23 L93 28 L96 32
 L93 33 Q91 39 85 38 L82 43 Q86 49 84 57 L86 68 L102 74
 L113 73 Q120 72 119 75 L114 76 L119 78 Q118 81 111 79
 L102 81 L82 78 Q77 77 74 71 L71 66 L67 81 Q62 92 61 101
 L64 123 L59 124 L54 144 L50 163 L53 168 L58 171
 Q53 174 44 170 L41 166 L45 142 L46 125 L41 137 L29 155
 L28 162 L20 165 Q11 166 13 162 L21 158 L24 149 L31 133
 L37 112 L31 110 Q42 95 46 82 L55 58 Q60 48 74 44 L80 41 Z
 M59 66 L65 57 L69 75 L88 76 L95 75 L98 78 L91 81
 L68 83 Q64 83 61 78 Z`
const stooping = `
 M79 72 Q76 67 78 63 Q81 54 88 56 Q96 56 98 64
 L96 71 L99 75 L95 77 L94 81 Q88 83 83 78 L79 78
 Q77 84 72 87 L70 104 L80 117 L84 119 L88 121 L86 124
 L82 123 L84 126 L79 125 L74 119 L61 108 L61 95
 L49 107 L54 121 L64 135 L70 156 L78 162 Q76 165 69 162
 L65 159 L57 140 L45 127 L38 118 L36 134 L31 153 L30 162
 L34 165 Q31 167 22 166 L16 164 L21 160 L23 147 L25 126
 L26 109 L22 107 Q26 98 31 88 L37 78 Q41 71 49 66
 Q61 58 72 61 L77 65 Z
 M66 77 L76 80 L80 93 L89 105 L88 108 L84 107 L74 98 L68 92 Z`
const falling = `
 M77 52 Q70 44 73 37 Q76 29 84 32 Q91 33 91 41 L90 48
 L92 51 L87 52 L82 55 L81 59 Q85 62 89 69 L101 70
 L114 59 L119 49 Q122 46 122 51 L120 57 Q124 54 125 57
 L122 62 L116 66 L103 79 L89 79 L84 78 L79 87 Q74 93 67 97
 L56 108 L44 118 L39 135 L38 148 L35 154 Q32 152 32 146
 L31 137 L33 118 L36 112 L50 96 L36 100 L19 101 L12 96
 Q11 93 15 94 L20 95 L35 92 L51 83 L47 80 Q60 77 66 66
 L65 60 L54 55 L48 44 L39 34 L39 29 L43 30 L47 37 L48 33
 L51 41 L59 49 L70 51 L76 55 Z`
const carrying = `
 M61 25 Q55 21 56 15 C57 8 62 6 68 8 Q74 10 74 17 L77 21 L74 22
 Q73 28 68 28 L68 33 Q75 36 80 44 L86 62 L94 70 L100 69
 Q103 69 102 73 L95 76 Q91 77 87 73 L77 66 L74 59 L75 79
 Q77 93 82 110 L75 112 L77 137 L82 156 L86 161 L90 164
 Q86 167 78 164 L73 160 L68 142 L63 121 L60 139 L52 157
 L52 164 L43 167 L36 167 Q35 164 44 160 L48 149 L51 128
 L51 111 L42 107 Q48 91 47 79 L45 69 L42 74 L43 86
 L47 90 L46 94 L42 93 L40 88 L38 92 L35 87 L36 80 L34 69
 L38 51 Q42 38 57 34 Z
 M31 94 Q32 86 39 86 Q47 86 49 95 L51 96 L54 111
 Q42 115 25 110 L27 96 Z
 M35 96 L45 96 Q43 89 40 89 Q36 89 35 96 Z`

// The thinner ironwork has negative spaces cut into its silhouette.
const bicycleWheels = [
 'M48 111 A21 21 0 1 1 6 111 A21 21 0 1 1 48 111 Z M44.8 111 A17.8 17.8 0 1 1 9.2 111 A17.8 17.8 0 1 1 44.8 111 Z',
 'M124 111 A21 21 0 1 1 82 111 A21 21 0 1 1 124 111 Z M120.8 111 A17.8 17.8 0 1 1 85.2 111 A17.8 17.8 0 1 1 120.8 111 Z',
]
const bicycleFrame = `
 M26 109 L48 84 L45 76 L37 75 Q32 73 35 71 Q39 69 53 72
 L55 75 L49 76 L51 82 L85 78 L83 67 L80 62 Q79 59 82 59
 L96 59 Q100 60 99 64 L96 68 L94 67 L96 63 L85 63 L89 78
 L92 91 L105 110 L102 113 L89 96 L85 84 L61 115 L27 113 Z
 M32 109 L54 110 L49 89 Z M54 86 L59 107 L80 83 Z
 M54 114 Q54 109 58 108 Q64 108 65 114 Q65 118 61 119 L63 124
 L69 124 L69 126 L60 126 L57 119 Q54 118 54 114 Z
 M12 91 L13 88 L41 88 L42 91 Z M17 90 L28 109 L27 111 L14 91 Z`
const railing = `
 M9 59 L7 56 Q8 53 12 52 Q17 53 17 56 L15 59 L15 144 L17 146 L17 149
 L7 149 L7 146 L9 143 Z M55 65 L54 62 Q56 58 59 59 Q64 60 64 63
 L62 65 L62 145 L65 147 L65 150 L54 150 L54 147 L56 145 Z
 M103 72 L101 69 Q101 66 105 65 Q110 65 110 69 L108 72 L108 146
 L111 148 L111 151 L100 151 L100 148 L103 146 Z
 M14 64 L58 70 L105 77 L124 78 L127 81 L121 82 L105 81 L59 74 L14 68 Z
 M13 90 L59 96 L106 102 L121 104 L119 106 L105 105 L59 99 L13 93 Z`
const pole = `
 M61 159 L64 27 L61 27 L61 24 L65 24 L65 13 Q66 10 68 12 L69 24
 L73 24 L74 27 L69 28 L68 40 L90 37 L90 34 Q88 33 90 31 L90 25
 L92 25 L93 30 Q95 32 93 34 L93 37 L100 36 L100 40 L68 44
 L65 158 Z M66 35 L41 38 L42 35 L48 34 L47 31 Q46 30 48 29 L48 22
 L50 22 L51 28 Q53 30 51 31 L52 33 L67 31 Z`

const bicycleSpokes = `
 M10 106 L43 116 L43 117 L10 107 Z M19 96 L36 126 L35 127 L18 96 Z
 M25 94 L29 129 L28 129 L24 94 Z M12 121 L41 101 L42 102 L12 122 Z
 M86 105 L120 117 L120 118 L86 106 Z M96 95 L112 127 L111 127 L95 95 Z
 M103 93 L104 129 L103 129 L102 93 Z M89 122 L118 101 L118 102 L89 123 Z`

const contours = {
  returning: [returning], gazing: [gazing], runner: [runner], sitting: [sitting],
  turning: [turning], couple: [woman, partner], umbrella: [umbrella], leaning: [leaning],
  bicycle: [...bicycleWheels, bicycleFrame, bicycleSpokes], railing: [railing], stooping: [stooping],
  falling: [falling], pole: [pole], carrying: [carrying],
}
export type AshPose = keyof typeof contours
export const ashPoses = Object.keys(contours) as AshPose[]
export const glyphSize = 320
export const glyphColumns = 4
export const glyphGuard = 14
export const distanceRange = 14

// Squared Euclidean distance transform. The envelope of parabolas is linear
// in scanline length; two separable passes preserve the bicycle's fine rim.
function squaredDistance(mask: Uint8ClampedArray, inside: boolean, n: number) {
  const grid = new Float32Array(n * n)
  for (let i = 0; i < grid.length; i++) grid[i] = (mask[i * 4 + 3] >= 128) === inside ? 0 : 1e7
  const f = new Float32Array(n), sites = new Int32Array(n), cut = new Float32Array(n + 1)
  function line(start: number, stride: number) {
    for (let i = 0; i < n; i++) f[i] = grid[start + i * stride]
    let k = 0
    sites[0] = 0; cut[0] = -Infinity; cut[1] = Infinity
    for (let q = 1; q < n; q++) {
      let p = sites[k]
      let boundary = (f[q] + q*q - f[p] - p*p) / (2*(q-p))
      while (boundary <= cut[k]) {
        p = sites[--k]
        boundary = (f[q] + q*q - f[p] - p*p) / (2*(q-p))
      }
      sites[++k] = q; cut[k] = boundary; cut[k + 1] = Infinity
    }
    k = 0
    for (let q = 0; q < n; q++) {
      while (cut[k+1] < q) k++
      const p = sites[k]
      grid[start+q*stride] = (q-p)*(q-p) + f[p]
    }
  }
  for (let i = 0; i < n; i++) line(i*n, 1)
  for (let i = 0; i < n; i++) line(i, n)
  return grid
}

export function drawDistanceAtlas() {
  const tile = document.createElement('canvas')
  tile.width = tile.height = glyphSize
  const ctx = tile.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('留影图集需要 Canvas 2D')
  const size = glyphSize * glyphColumns
  const pixels = new Uint8Array(size * size)
  for (const [index, key] of ashPoses.entries()) {
    // Separate overlapping pieces of fabric and iron. A crossing sleeve or the
    // shaft of an umbrella should add pigment instead of punching a slit.
    const paths = contours[key].flatMap(outline => {
      if (key === 'bicycle' || key === 'carrying') return [new Path2D(outline)]
      return outline.trim().split(/(?=\bM\s*[-\d])/).filter(Boolean).map(path => new Path2D(path))
    })
    ctx.resetTransform(); ctx.clearRect(0, 0, glyphSize, glyphSize)
    for (const path of paths) ctx.fill(path, 'evenodd')
    const draft = ctx.getImageData(0, 0, 140, 180).data
    let left = 140, right = 0, top = 180, bottom = 0
    for (let y = 0; y < 180; y++) for (let x = 0; x < 140; x++) {
      if (draft[(y*140+x)*4+3] < 30) continue
      left = Math.min(left,x); right = Math.max(right,x+1)
      top = Math.min(top,y); bottom = Math.max(bottom,y+1)
    }
    ctx.clearRect(0, 0, glyphSize, glyphSize)
    const sx = (glyphSize - glyphGuard*2)/(right-left), sy = (glyphSize - glyphGuard*2)/(bottom-top)
    ctx.setTransform(sx,0,0,sy,glyphGuard-left*sx,glyphGuard-top*sy)
    for (const path of paths) ctx.fill(path, 'evenodd')
    const alpha = ctx.getImageData(0, 0, glyphSize, glyphSize).data
    const toInk = squaredDistance(alpha,true,glyphSize), toPaper = squaredDistance(alpha,false,glyphSize)
    const tx = (index % glyphColumns)*glyphSize, ty = Math.floor(index/glyphColumns)*glyphSize
    for (let y = 0; y < glyphSize; y++) for (let x = 0; x < glyphSize; x++) {
      const i = y*glyphSize+x, coverage = alpha[i*4+3] / 255
      let signed = Math.sqrt(toPaper[i]) - Math.sqrt(toInk[i])
      if (coverage > 0 && coverage < 1) signed = coverage - .5
      else signed -= .5 * Math.sign(signed)
      pixels[(ty+y)*size+tx+x] = Math.round(255 * Math.max(0, Math.min(1, .5 + signed/(2*distanceRange))))
    }
  }
  return { size, pixels }
}
