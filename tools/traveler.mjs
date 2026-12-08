import { Vector3 } from 'three'
const tau = Math.PI*2, clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
function profile(rows,t) {
  const pos=clamp(t,0,1)*(rows.length-1), i=Math.min(rows.length-2,Math.floor(pos)), f=pos-i
  const a=rows[Math.max(0,i-1)], b=rows[i], c=rows[i+1], d=rows[Math.min(rows.length-1,i+2)]
  return b.map((q,j)=>q+.5*f*(c[j]-a[j]+f*(2*a[j]-5*q+4*c[j]-d[j]+f*(3*q-a[j]-3*c[j]+d[j]))))
}
// Indexed patch with continuous parametric normals at UV seams.
function surface(m,node,mat,cols,rows,point,flip=false,wrap=false) {
  const g={node,mat,p:[],n:[],uv:[],col:[],indices:[]}
  const eps=.00025
  for(let j=0;j<=rows;j++) for(let i=0;i<=cols;i++) {
    const u=i/cols,v=j/rows,p=point(u,v)
    const nv=clamp(v,eps,1-eps)
    const du=new Vector3().fromArray(point(wrap?u+eps:Math.min(1,u+eps),nv)).sub(new Vector3().fromArray(point(wrap?u-eps:Math.max(0,u-eps),nv)))
    const dv=new Vector3().fromArray(point(u,Math.min(nv+eps,1))).sub(new Vector3().fromArray(point(u,Math.max(0,nv-eps))))
    const n=dv.cross(du).normalize().multiplyScalar(flip?-1:1)
    g.p.push(...p);g.n.push(n.x,n.y,n.z);g.uv.push(u,v);g.col.push(1,1,1)
    if(i<cols && j<rows) {
      const a=j*(cols+1)+i,b=a+1,c=a+cols+1,d=c+1
      g.indices.push(...(flip?[a,b,c,b,d,c]:[a,c,b,b,c,d]))
    }
  }
  const key = node+'/'+mat
  const existing = m.geo.get(key)
  if (!existing) {
    m.geo.set(key,g)
    return g
  }
  const start = existing.p.length/3
  existing.indices ??= Array.from({ length:start }, (_,i)=>i)
  for (const attr of ['p','n','uv','col']) existing[attr].push(...g[attr])
  existing.indices.push(...g.indices.map(i=>i+start))
  return existing
}
// Closed smooth surfaces preserve their rigid bone ownership for the severing system.
export function roundActorLoft(m,node,mat,rings,sides,warp) {
  const cols=Math.max(16,sides*2), rows=Math.max(7,rings.length*2)
  const point=(u,v)=>{
    const a=tau*u
    const row=rings.map(([y,rx,rz,ox=0,oz=0],j)=>{
      const p=[ox+rx*Math.sin(a),y,oz+rz*Math.cos(a)]
      return warp ? warp(p,Math.round(u*sides),j,a) : p
    })
    return profile(row,v)
  }
  const asc=rings[0][0]<rings.at(-1)[0]
  surface(m,node,mat,cols,rows,point,asc,true)
  for(const v of [0,1]) {
    const cap=Array.from({length:cols},(_,i)=>point(i/cols,v))
    const center=[0,1,2].map(i=>cap.reduce((sum,p)=>sum+p[i]/cols,0))
    const reverse=asc!==Boolean(v)
    for(let i=0;i<cols;i++) {
      const a=cap[i],b=cap[(i+1)%cols]
      m.tri(node,mat,center,reverse?b:a,reverse?a:b)
    }
  }
}

export function roundMask(m,node,shell,trim,outline) {
  function rim(u) {
    const wrapped=((u%1)+1)%1*outline.length
    const i=Math.floor(wrapped), p=wrapped-i
    return profile([-1,0,1,2].map(k=>outline[(i+k+outline.length)%outline.length]),(1+p)/3)
  }
  surface(m,node,shell,40,8,(u,v)=>{
    const [x,y,z]=rim(u), r=1-v
    return [x*r,.159+(y-.159)*r,z+(.181-z)*Math.sin(v*Math.PI*.5)]
  },false,true)
  surface(m,node,trim,40,4,(u,v)=>{
    const [x,y,z]=rim(u), r=1+.097*v
    return [x*r,.159+(y-.159)*r,z+.005*Math.sin(v*Math.PI)-.003*v]
  },true,true)
}

export function softenActor(m,kind) {
  // Join normals across cloth and organic seams while the carved plates and steel keep their creases.
  const hard=kind==='guardian' ? .16 : .64
  for(const g of m.geo.values()) {
    const mat=m.doc.materials[g.mat].name
    if(g.indices || /steel|edge|brass/i.test(mat)) continue
    const groups=new Map()
    for(let i=0;i<g.p.length;i+=3) {
      const key=Math.round(g.p[i]*1e5)+','+Math.round(g.p[i+1]*1e5)+','+Math.round(g.p[i+2]*1e5)
      if(!groups.has(key))groups.set(key,[])
      groups.get(key).push(i)
    }
    const source=g.n.slice()
    for(const indices of groups.values()) for(const i of indices) {
      const a=new Vector3().fromArray(source,i), b=new Vector3()
      for(const j of indices) {
        const n=new Vector3().fromArray(source,j)
        if(a.dot(n)>.30)b.add(n)
      }
      a.lerp(b.normalize(),hard).normalize().toArray(g.n,i)
    }
  }
}
