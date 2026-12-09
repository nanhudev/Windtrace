import {
  ClampToEdgeWrapping, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat,
} from 'three'

const tau = Math.PI * 2
const clamp = (x: number) => Math.min(1, Math.max(0, x))
const byte = (x: number) => Math.round(255 * clamp(x))

function texture(data: Uint8Array, width: number, height: number, repeat: boolean) {
  const map = new DataTexture(data, width, height, RGBAFormat)
  map.wrapS = map.wrapT = repeat ? RepeatWrapping : ClampToEdgeWrapping
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return map
}

// A normalized Scharr derivative preserves thread directions at diagonal crossings.
// Wrap both neighbours for yarn tiles; the border of a tailored panel is clamped.
export function scharrNormals(height: Float32Array, width: number, rows: number, strength: number, repeat = true) {
  const normal = new Uint8Array(width * rows * 4)
  for (let y = 0; y < rows; y++) {
    const up = (y > 0 ? y - 1 : repeat ? rows - 1 : 0) * width
    const down = (y + 1 < rows ? y + 1 : repeat ? 0 : rows - 1) * width
    const mid = y * width
    for (let x = 0; x < width; x++) {
      const l = x > 0 ? x - 1 : repeat ? width - 1 : 0
      const r = x + 1 < width ? x + 1 : repeat ? 0 : width - 1
      const nx = -strength / 32 * (3 * (height[up+r]-height[up+l]) + 10 * (height[mid+r]-height[mid+l]) + 3 * (height[down+r]-height[down+l]))
      const ny = -strength / 32 * (3 * (height[down+l]-height[up+l]) + 10 * (height[down+x]-height[up+x]) + 3 * (height[down+r]-height[up+r]))
      const inv = 1 / Math.hypot(nx, ny, 1), i = (mid + x) * 4
      normal[i] = byte(.5 + .5 * nx * inv)
      normal[i+1] = byte(.5 + .5 * ny * inv)
      normal[i+2] = byte(.5 + .5 * inv)
      normal[i+3] = 255
    }
  }
  return normal
}

type Fiber = 'wool' | 'linen' | 'leather'
export function fiberMaps(kind: Fiber) {
  const n = 128, height = new Float32Array(n*n), orm = new Uint8Array(n*n*4)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x/n, v = y/n, i = y*n+x
    if (kind === 'leather') {
      // Irregular shallow grain channels run across the curved hide.
      const pores = Math.cos(tau*(9*u+2*v) + .90*Math.sin(tau*(2*u-3*v))) *
        Math.cos(tau*(u-7*v) + .72*Math.sin(tau*(4*u+v)))
      const valleys = Math.exp(-7*Math.abs(pores))
      height[i] = .74-.53*valleys+.04*Math.sin(tau*(7*u+10*v))
    } else {
      const yarns = kind === 'wool' ? 16 : 24
      const warp = (.5+.5*Math.cos(tau*yarns*u + .13*Math.sin(tau*3*v))) ** .72
      const weft = (.5+.5*Math.cos(tau*yarns*v + .16*Math.sin(tau*2*u))) ** .72
      // Two over, two under. The crossing advances by one thread per row.
      const cross = .5+.5*Math.sin(tau*yarns*(u-v)/4)
      const raised = weft*(1-cross) + warp*cross
      height[i] = .14+.71*raised+.045*Math.sin(tau*(yarns*u+2*v))
    }
    const h = height[i], roughness = kind === 'leather' ? .64+.16*(1-h) : kind === 'wool' ? .78+.13*(1-h) : .54+.13*(1-h)
    orm[i*4] = byte(.84+.16*h)
    orm[i*4+1] = byte(roughness)
    orm[i*4+2] = 0
    orm[i*4+3] = 255
  }
  return {
    normal: texture(scharrNormals(height,n,n,kind === 'wool' ? 1.45 : 1.18),n,n,true),
    orm: texture(orm,n,n,true),
  }
}

// Draw the actual sewing pattern once in panel UV space. R is the gold coverage,
// GB the tangent-space normal of its raised stitches, A their alternating lustre.
export function embroideryMap() {
  const w=512, h=384, coverage=new Float32Array(w*h)
  function line(ax:number, ay:number, bx:number, by:number, radius:number) {
    const dx=bx-ax, dy=by-ay, length2=dx*dx+dy*dy
    for(let y=Math.max(0,Math.floor(Math.min(ay,by)-radius-1)); y<=Math.min(h-1,Math.ceil(Math.max(ay,by)+radius+1)); y++) {
      for(let x=Math.max(0,Math.floor(Math.min(ax,bx)-radius-1)); x<=Math.min(w-1,Math.ceil(Math.max(ax,bx)+radius+1)); x++) {
        const t=clamp(((x-ax)*dx+(y-ay)*dy)/length2)
        const edge=radius+.5-Math.hypot(x-ax-t*dx,y-ay-t*dy)
        coverage[y*w+x]=Math.max(coverage[y*w+x],clamp(edge))
      }
    }
  }
  const hem=h-8
  line(0,hem,w,hem,1.55)
  line(0,hem-6,w,hem-6,.92)
  for (let center=0;center<=w;center+=64) {
    const tall = center%128===0
    const peak = tall ? 42 : 24
    for (const side of [-1,1]) {
      const points=[[1,10],[9,peak-5],[13,peak],[25,13],[30,13]]
      for (let i=1;i<points.length;i++) {
        const [x0,y0]=points[i-1], [x1,y1]=points[i]
        line(center+side*x0,hem-y0,center+side*x1,hem-y1,tall ? 1.40 : 1.03)
      }
      line(center+side*11,hem-14,center+side*13,hem-(peak-13),.95)
      line(center+side*13,hem-(peak-13),center+side*20,hem-14,.95)
    }
  }
  // A signed curl and three currents. The emblem occupies the upper back to the
  // wearer's left, clear of the silk's fall at the centre of the neck.
  const cx=w*.66, cy=h*.24, scale=1.9
  function stitch(ax:number,ay:number,bx:number,by:number,radius:number) {
    line(cx+scale*ax, cy+scale*ay, cx+scale*bx, cy+scale*by, radius*scale)
  }
  function flourish(x:number,y:number,r:number,start:number,sweep:number,radius:number) {
    let px=x+r*Math.cos(start), py=y+r*Math.sin(start)
    for(let i=1;i<=24;i++) {
      const a=start+sweep*i/24, nx=x+r*Math.cos(a), ny=y+r*Math.sin(a)
      stitch(px,py,nx,ny,radius); px=nx; py=ny
    }
  }
  stitch(-18,0,8,0,1.14); flourish(8,-5,5,Math.PI/2,-Math.PI*1.74,1.14)
  stitch(-12,-5,-3,-5,.82); flourish(-3,-8,3,Math.PI/2,-Math.PI*1.58,.82)
  stitch(-10,5,1,5,.91); flourish(1,8.5,3.5,-Math.PI/2,Math.PI*1.58,.91)
  const normal=scharrNormals(coverage,w,h,.9,false), data=new Uint8Array(w*h*4)
  for(let i=0;i<coverage.length;i++) {
    data[4*i]=byte(coverage[i]); data[4*i+1]=normal[4*i]; data[4*i+2]=normal[4*i+1]
    data[4*i+3]=byte(.5+.5*Math.sin((i%w+2*Math.floor(i/w))*2.25))
  }
  return texture(data,w,h,false)
}
