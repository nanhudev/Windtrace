import { Model } from './sculpt.mjs'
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
    const du=new Vector3().fromArray(point(wrap?u+eps:Math.min(1,u+eps),v)).sub(new Vector3().fromArray(point(wrap?u-eps:Math.max(0,u-eps),v)))
    const dv=new Vector3().fromArray(point(u,Math.min(v+eps,1))).sub(new Vector3().fromArray(point(u,Math.max(0,v-eps))))
    const n=dv.cross(du).normalize().multiplyScalar(flip?-1:1)
    g.p.push(...p);g.n.push(n.x,n.y,n.z);g.uv.push(u,v);g.col.push(1,1,1)
    if(i<cols && j<rows) {
      const a=j*(cols+1)+i,b=a+1,c=a+cols+1,d=c+1
      g.indices.push(...(flip?[a,b,c,b,d,c]:[a,c,b,b,c,d]))
    }
  }
  m.geo.set(node+'/'+mat,g)
}
function garment(m,node,mat,rows,cols=32,rings=16) {
  surface(m,node,mat,cols,rings,(u,v)=>{
    const [y,x,z,cx=0,cz=0]=profile(rows,v)
    const a=tau*u
    return [cx+x*Math.sin(a),y,cz+z*Math.cos(a)]
  },false,true)
}
function oval(m,node,mat,rx,ry,rz,offset=[0,0,0]) {
  surface(m,node,mat,24,12,(u,v)=>{
    const a=tau*u,t=.004+(Math.PI-.008)*v, r=Math.sin(t)
    return [offset[0]+rx*r*Math.sin(a),offset[1]+ry*Math.cos(t),offset[2]+rz*r*Math.cos(a)]
  },false,true)
}
export function makeTraveler(katana,saya,maps) {
  const m=new Model()
  const atlas={}
  for(const [key,bytes] of Object.entries(maps)) {
    const i=m.doc.images.length
    m.doc.images.push({bufferView:m.buffer(bytes),mimeType:'image/png',name:'Wind brocade '+key})
    m.doc.textures.push({sampler:0,source:i})
    atlas[key]=i
  }
  m.tex.brocade=atlas
  const cloth=m.material('Wayfarer Brocade','ffffff','brocade',1,1),
    lining=m.material('Mulberry lining','503340','linen',.90),
    hood=m.material('Twilight velvet','245151','linen',.91),
    seam=m.material('Dull gold binding','af8241','linen',.70,.22),
    under=m.material('Travel coat','192f36','linen',.84), boots=m.material('Oiled boots','48342c','leather',.63),
    wrap=m.material('Bound sleeves','546563','linen',.79), scarf=m.material('Wind silk','b54533','linen',.70),
    mask=m.material('Hood well','101925','linen',1),eye=m.material('Lamplight','d5bd84','iron',.62),
    dark=m.material('Indigo','283a3c','linen',.78),gold=m.material('Old brass','c29b58','iron',.4,.65),
    steel=m.material('Spine steel','92a6ae','iron',.38,.89), light=m.material('Honed edge','e9f2e5','iron',.21,.94)
  for(const id of [cloth,lining,hood,scarf]) {
    m.doc.materials[id].extensions={KHR_materials_sheen:{sheenColorFactor:[.36,.24,.15],sheenRoughnessFactor:.74}}
  }
  m.doc.extensionsUsed=['KHR_materials_sheen']
  m.doc.materials[cloth].emissiveTexture={index:atlas.glow}
  m.doc.materials[cloth].emissiveFactor=[.08,.054,.026]
  m.doc.materials[cloth].normalTexture.scale=.55
  m.doc.materials[eye].emissiveFactor=[.30,.20,.085]
  m.doc.materials[hood].normalTexture.scale=.27
  const p=m.node('Pelvis',0,[0,.865,0]),sp=m.node('Spine',p,[0,.075,0]),
    ch=m.node('Chest',sp,[0,.12,0]), h=m.node('Head',ch,[0,.455,.008])
  garment(m,p,under,[[.20,.16,.13,0,0],[.07,.199,.15,0,0],[-.09,.226,.154,0,-.004],[-.27,.24,.156,0,-.014]],32,18)
  garment(m,ch,under,[[.40,.148,.115,0,0],[.32,.232,.15,0,0],[.15,.206,.134,0,.006],[-.055,.16,.12,0,.015],[-.15,.168,.129,0,0]],32,16)
  garment(m,p,boots,[[.105,.183,.144,0,0],[.08,.205,.157,0,0],[.021,.204,.156,0,0],[.016,.193,.15,0,0]],36,8)
  const pairs={}
  for(const [key,s] of [['R',-1],['L',1]]) {
    const thigh=m.node('Thigh'+key,p,[s*.124,-.003,0]),shin=m.node('Shin'+key,thigh,[0,-.407,0]),
      foot=m.node('Foot'+key,shin,[0,-.371,0]),cl=m.node('Clav'+key,ch,[s*.105,.31,0]),
      arm=m.node('Arm'+key,cl,[s*.145,.025,0]),fore=m.node('Fore'+key,arm,[0,-.318,0]),hand=m.node('Hand'+key,fore,[0,-.295,0])
    pairs[key]={arm,fore,hand,thigh,shin,foot}
    garment(m,thigh,under,[[.024,.102,.099,0,0],[-.07,.112,.108,0,0],[-.21,.094,.097,0,.003],[-.39,.074,.067,0,.013],[-.424,.063,.065,0,0]],24)
    garment(m,shin,boots,[[.035,.079,.078,0,0],[-.045,.085,.081,0,-.006],[-.15,.071,.078,0,-.012],[-.29,.052,.06,0,0],[-.382,.053,.062,0,.008]],28)
    garment(m,shin,wrap,[[-.019,.084,.082,0,-.003],[-.035,.087,.083,0,-.005],[-.059,.084,.082,0,-.005]],28,6)
    garment(m,foot,boots,[[.056,.049,.061,0,.014],[.007,.063,.095,0,.036],[-.042,.071,.145,0,.065],[-.071,.069,.157,0,.073],[-.081,.056,.137,0,.075]],32,12)
    garment(m,arm,hood,[[.083,.009,.012,-s*.018,0],[.062,.071,.077,-s*.013,0],[.032,.102,.098,0,0],[-.016,.107,.102,s*.006,0],[-.127,.090,.093,s*.008,.003],[-.213,.080,.086,0,.011],[-.247,.088,.087,-s*.006,.012],[-.268,.075,.079,0,.004],[-.307,.065,.067,0,0]],32,20)
    oval(m,m.node('ElbowFold'+key,fore),wrap,.069,.081,.070,[0,-.003,.002])
    garment(m,fore,wrap,[[.026,.066,.066,0,0],[-.06,.074,.073,0,0],[-.19,.056,.057,0,.005],[-.287,.047,.050,0,0]],24)
    garment(m,fore,seam,[[-.225,.056,.057,0,0],[-.239,.057,.057,0,0],[-.251,.053,.055,0,0]],24,5)
    oval(m,hand,boots,.048,.073,.048,[0,-.020,0])
    for(let digit=0;digit<4;digit++) {
      const finger=m.node('Finger'+key+digit,hand,[s*.019,-.044+.003*digit,.029-.019*digit])
      oval(m,finger,boots,.027,.034-.0015*digit,.014)
    }
    oval(m,m.node('Thumb'+key,hand,[-s*.036,-.004,.027]),boots,.022,.044,.024)
  }
  // The traveling hood is an open shell, running from the brows across the crown into a swept peak.
  const hoodRows=[[.194,.224,.145,.194],[.224,.264,.16,.144],[.238,.284,.181,.034],[.225,.267,.218,-.065],[.165,.21,.26,-.163],[.084,.125,.347,-.261],[.003,.003,.442,-.398]]
  const hoodPoint=(u,v)=>{
    const a=tau*u,[rx,ry,cy,z]=profile(hoodRows,v), s=Math.sin(a),c=Math.cos(a)
    return [rx*s*(1+.035*Math.cos(3*a)),cy+ry*c-.036*Math.max(0,-c)*(1-v),z+.053*c*(1-v)-.022*Math.cos(2*a)*Math.sin(Math.PI*v)]
  }
  surface(m,h,hood,56,24,hoodPoint,true,true)
  const lip=m.node('HoodBinding',h)
  surface(m,lip,seam,56,5,(u,v)=>{
    const a=tau*u, b=hoodPoint(u,0)
    return [b[0]-.009*v*Math.sin(a),b[1]-.010*v*Math.cos(a),b[2]+.002*Math.sin(Math.PI*v)-.014*v]
  },false,true)
  const well=m.node('FaceRecess',h)
  surface(m,well,mask,48,12,(u,v)=>{
    const a=tau*u,r=1-.99*v, p=hoodPoint(u,0)
    return [p[0]*r,.145+(p[1]-.145)*r,p[2]-.016-.112*Math.sin(v*Math.PI*.53)]
  },true,true)
  for(const side of [-1,1]) oval(m,m.node(side<0?'EyeR':'EyeL',h,[side*.057,.184,.128]),eye,.017,.011,.006)
  const neck=m.node('NeckWrap',ch,[0,.375,0])
  garment(m,neck,scarf,[[.099,.157,.129,0,0],[.069,.182,.157,0,.003],[.025,.205,.159,0,0],[-.035,.192,.151,0,-.005],[-.049,.151,.135,0,0]],48,16)
  const cape=m.node('Cape',ch,[0,.354,-.004])
  // A short bias-cut overmantle follows the collar and drapes over the armholes.
  const yoke=m.node('ShoulderMantle',cape)
  surface(m,yoke,cloth,52,14,(u,v)=>{
    const a=.52+(tau-1.04)*u, sn=Math.sin(a),cs=Math.cos(a),slope=Math.sin(v*Math.PI*.54)
    const broad=Math.pow(Math.abs(sn),2)
    return [( .16+.24*slope+.023*v*Math.sin(8*a))*sn,
      .031-(.126+.103*broad+.043*(1-cs))*v+.013*Math.sin(5*a)*v,
      (.13+.089*slope-.01*broad)*cs-.037*v]
  })
  const yokeUV=m.geo.get(yoke+'/'+cloth).uv
  for(let i=1;i<yokeUV.length;i+=2)yokeUV[i]=.964+yokeUV[i]*.034
  function mantle(u,v,inside) {
    const opening=.49+.44*v, a=opening+(tau-2*opening)*u, ca=Math.cos(a),sa=Math.sin(a)
    const spread=Math.pow(v,.63), fold=(.008+.046*v*v)*(Math.sin(9*a+.95*v)+.46*Math.sin(5*a-1.8*v))
    const inset=inside?.011:0
    const rx=.174+.36*spread+.060*Math.sin(v*Math.PI*1.56)+fold-inset
    const rz=.142+.219*spread+fold*.69-inset
    const back=(1-ca)*.5
    return [rx*sa, .015-(.86+.25*back)*v+.038*v*v*Math.sin(7*a+.27)-.019*back*Math.sin(v*Math.PI),
      rz*ca-.105*v*v-.044*back*spread]
  }
  surface(m,m.node('CapeOuter',cape),cloth,64,28,(u,v)=>mantle(u,v,false))
  surface(m,m.node('CapeLining',cape),lining,64,28,(u,v)=>mantle(u,v,true),true)
  const scarfBone=m.node('Scarf',ch,[.06,.397,-.131])
  surface(m,m.node('ScarfSilk',scarfBone),scarf,8,36,(u,v)=>{
    const w=(.050+.018*Math.sin(Math.PI*v))*(1-.70*Math.pow(v,4))
    return [(u-.5)*2*w+.118*Math.sin(v*2.1),-.03-.45*v+.034*Math.sin(v*6.1)+.016*(u-.5),-.022-.69*v+.019*Math.sin(7*v)*(2*u-1)]
  },true)
  m.node('ScarfTip',scarfBone,[.10,-.50,-.71])
  saya(m,p,dark,gold,'traveler')
  katana(m,pairs.R.hand,{steel,light,gold,dark,wood:boots,red:scarf,stone:wrap},'traveler')
  // Local clips remain usable in a GLB viewer. The game blends locomotion with foot planting and arm IK.
  for(const [name,duration,amp] of [['Idle',2.4,.036],['Run',.47,.82],['BattleStep',.54,.44]]) {
    const tracks=[]
    for(const [key,dir] of [['R',1],['L',-1]]) for(const [joint,amount] of [[pairs[key].arm,amp*.78],[pairs[key].thigh,-amp],[pairs[key].fore,amp*.23]]) {
      tracks.push([joint,Array.from({length:9},(_,i)=>[i/8,dir*amount*Math.sin(i*Math.PI/4),0,0])])
    }
    m.clip(name,duration,tracks)
  }
  m.save('public/assets/traveler.glb')
}
export function softenActor(m,kind) {
  // Join normals across cloth and organic seams while the carved plates and steel keep their creases.
  const hard=kind==='guardian' ? .16 : .64
  for(const g of m.geo.values()) {
    const mat=m.doc.materials[g.mat].name
    if(/steel|edge|brass/i.test(mat)) continue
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
