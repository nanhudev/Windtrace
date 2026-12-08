import { launch } from './browser.mjs'

// All maps share this atlas. U follows the open circumference and V runs from collar to hem.
function paintSilk() {
  const n = 1024
  const canvas = () => {
    const c = document.createElement('canvas')
    c.width = c.height = n
    return c
  }
  const mask = canvas().getContext('2d', { willReadFrequently: true })
  mask.strokeStyle = mask.fillStyle = '#fff'
  mask.lineJoin = 'round'
  const line = (pts, width = 2, closed = false) => {
    mask.lineWidth = width
    mask.beginPath()
    pts.forEach(([x,y],i) => i ? mask.lineTo(x,y) : mask.moveTo(x,y))
    if (closed) mask.closePath()
    mask.stroke()
  }
  function diamond(x,y,w,h,width) {
    line([[x-w,y],[x,y-h],[x+w,y],[x,y+h]], width, true)
  }
  for (const y of [43,54,907,918,987,996]) line([[0,y],[n,y]], y === 918 ? 4 : 2)
  for (const x of [10,17,n-10,n-17]) line([[x,0],[x,n]],2)
  for (let x=0; x<n+63; x+=64) {
    diamond(x,953,29,25,3)
    diamond(x,953,14,12,2)
    line([[x-28,953],[x,936],[x+10,946]],1.7)
    diamond(x+32,953,4,5,2.2)
    diamond(x,49,8,5,1.8)
    line([[x+20,982],[x+32,974],[x+44,982]],2)
  }
  // Broken wind feathers woven along the two openings and in the centre of the back.
  for (const side of [-1,1]) for(let j=0;j<8;j++) {
    const x=side<0?23:n-23, y=260+j*73
    line([[x,y+27],[x-side*14,y+6],[x-side*5,y+13]],2)
  }
  for (let j=0;j<3;j++) {
    const y=350+j*37
    line([[457+j*7,y-24],[500,y],[512,y+23],[524,y],[567-j*7,y-24]],3.2-j*.45)
    diamond(512,y-3,5,9,2)
  }
  const m=mask.getImageData(0,0,n,n).data
  const surfaces=Array.from({length:4},()=>canvas().getContext('2d'))
  const images=surfaces.map(ctx=>ctx.createImageData(n,n))
  const data=images.map(im=>im.data)
  const height=new Float32Array(n*n)
  const rgb=(im,i,r,g,b)=>{ const p=i*4; im[p]=r;im[p+1]=g;im[p+2]=b;im[p+3]=255 }
  const tau=Math.PI*2
  for(let y=0;y<n;y++) for(let x=0;x<n;x++) {
    const i=y*n+x, thread=m[4*i+3]/255
    const warp=Math.sin(tau*x/5.2+.35*Math.sin(tau*y/9))
    const weft=Math.cos(tau*y/4.1+.45*warp)
    const weave=(warp+weft)*.5
    const fold=Math.sin(tau*x/n*9.1+.6*Math.sin(3*y/n))
    const band=Math.max(0,1-Math.abs(y-954)/43)
    const dye=weave*3+fold*(2+5*y/n)
    const base=[34+dye-4*band,72+dye-22*band,73+dye-19*band]
    const stitch=12*Math.sin(.92*x+.77*y)+5*weave
    const gold=[197+stitch,156+stitch,83+stitch]
    rgb(data[0],i,...base.map((v,j)=>v+(gold[j]-v)*thread))
    height[i]=.14*warp+.12*weft+.9*thread
    rgb(data[2],i,245+6*weave,211+8*weave-thread*61,thread*(164+17*weave))
    rgb(data[3],i,thread*211,thread*150,thread*67)
  }
  for(let y=0;y<n;y++) for(let x=0;x<n;x++) {
    const i=y*n+x
    const dx=(height[y*n+Math.max(x-1,0)]-height[y*n+Math.min(x+1,n-1)])*.56
    const dy=(height[Math.max(y-1,0)*n+x]-height[Math.min(y+1,n-1)*n+x])*.56
    const l=Math.hypot(dx,dy,1)
    rgb(data[1],i,128+127*dx/l,128+127*dy/l,128+127/l)
  }
  return surfaces.map((ctx,i)=>{
    ctx.putImageData(images[i],0,0)
    return ctx.canvas.toDataURL('image/png').split(',')[1]
  })
}
export async function brocadeMaps() {
  const { browser,page }=await launch({width:16,height:16})
  try {
    const encoded=await page.evaluate(paintSilk)
    return Object.fromEntries(['base','normal','orm','glow'].map((k,i)=>[k,Buffer.from(encoded[i],'base64')]))
  } finally { await browser.close() }
}
