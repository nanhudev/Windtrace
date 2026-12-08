import * as T from 'three'
import type { EnemyKind } from './enemy'

type Point = [number, number, number]
type Finish = 'cloth' | 'slate' | 'hide' | 'steel'
type Ring = [number, number, number, number?, number?]
const tones: Finish[] = ['cloth', 'slate', 'hide', 'steel']
const templates = new Map<EnemyKind, T.Group>()

const tileSize = 256, gutter = 8, pitch = tileSize + 2 * gutter, atlasSize = 2 * pitch
const tau = Math.PI * 2

function makeFinish() {
  const normals = new Uint8Array(atlasSize * atlasSize * 4), orm = new Uint8Array(normals.length)
  const field = new Float32Array(tileSize * tileSize)
  const moss = new Float32Array(field.length)
  const wrap = (x: number) => x & (tileSize - 1)
  const heightAt = (x: number, y: number) => field[wrap(y) * tileSize + wrap(x)]
  const grain = (u: number, v: number) => Math.sin(61 * u + 48 * v) * Math.cos(57 * v - 29 * u)
  for (let kind = 0; kind < tones.length; kind++) {
    for (let y = 0; y < tileSize; y++) for (let x = 0; x < tileSize; x++) {
      const u = x * tau / tileSize, v = y * tau / tileSize, i = y * tileSize + x
      const fine = grain(u,v)
      if (kind === 0) {
        const folds = Math.sin(3 * u + .41 * Math.sin(2 * v) + .24 * Math.sin(7 * v))
        const warp = Math.cos(49 * u + .38 * Math.sin(5 * v)), weft = Math.sin(55 * v + .28 * Math.sin(6 * u))
        field[i] = .84 * warp * weft + .32 * fine + 1.15 * folds
      } else if (kind === 1) {
        const crack = Math.exp(-42 * Math.abs(Math.sin(4 * u + 3 * v + .39 * Math.sin(9 * v - 3 * u))))
        const hairline = Math.exp(-29 * Math.abs(Math.sin(7 * u - v + .31 * Math.cos(4 * u + 11 * v))))
        const stipple = Math.sin(17 * u - 7 * v) * Math.cos(13 * v + 9 * u)
        const growth = T.MathUtils.smoothstep(Math.sin(2*u+v)*Math.cos(2*v) + .27*stipple,.17,.86)
        moss[i] = growth * (1 - crack * .50)
        field[i] = .83 * stipple + (.24 + .46 * growth) * fine - 2.9 * crack - .65 * hairline
      } else if (kind === 2) {
        field[i] = .60 * Math.cos(40*u+3*Math.sin(9*v)) * Math.sin(48*v) + .29 * fine + .35*Math.sin(4*u+6*v)
      } else {
        const hammering = Math.sin(11*u + 13*v) * Math.cos(17*u - 8*v)
        const brushing = Math.sin(73 * u + 3 * v + .5*Math.sin(6*v))
        field[i] = .27 * brushing + .31 * hammering + .14 * fine
      }
    }
    const left = (kind % 2) * pitch, top = Math.floor(kind / 2) * pitch
    for (let sy = 0; sy < pitch; sy++) for (let sx = 0; sx < pitch; sx++) {
      const x = sx - gutter, y = sy - gutter, h = heightAt(x,y)
      const dx = 3 * (heightAt(x+1,y-1) - heightAt(x-1,y-1)) + 10 * (heightAt(x+1,y) - heightAt(x-1,y)) + 3 * (heightAt(x+1,y+1) - heightAt(x-1,y+1))
      const dy = 3 * (heightAt(x-1,y+1) - heightAt(x-1,y-1)) + 10 * (heightAt(x,y+1) - heightAt(x,y-1)) + 3 * (heightAt(x+1,y+1) - heightAt(x+1,y-1))
      const norm = Math.hypot(dx,dy,33), index = 4 * ((top+sy)*atlasSize+left+sx)
      const mossMask = kind === 1 ? moss[wrap(y) * tileSize + wrap(x)] : 0
      normals.set([128-127*dx/norm,128-127*dy/norm,128+127*33/norm,255],index)
      const roughness = kind===3 ? 75+40*h : kind===1 ? 197+23*h+43*mossMask : kind===0 ? 221+10*h : 184+20*h
      orm.set([T.MathUtils.clamp(235 + 20*h,144,255),T.MathUtils.clamp(roughness,57,250),kind===3?216:2,255*mossMask],index)
    }
  }
  function texture(data: Uint8Array) {
    const t = new T.DataTexture(data,atlasSize,atlasSize)
    t.generateMipmaps = true
    t.minFilter = T.LinearMipmapLinearFilter
    t.magFilter = T.LinearFilter
    t.anisotropy = 4
    t.needsUpdate = true
    return t
  }
  const finish = texture(orm)
  const material = new T.MeshStandardMaterial({
    color:0xffffff, vertexColors:true, normalMap:texture(normals), normalScale:new T.Vector2(.80,.80),
    aoMap:finish, roughnessMap:finish, metalnessMap:finish, roughness:1, metalness:1, side:T.DoubleSide,
  })
  material.userData.enemyFinishAtlas = true
  return material
}

let skin: T.MeshStandardMaterial | undefined
const lamps = new Map<number,T.MeshStandardMaterial>()
function joint(parent:T.Object3D, name:string, at:Point=[0,0,0]) {
  const g = new T.Group()
  g.name=name; g.position.set(...at); parent.add(g)
  return g
}

function sculpt(parent:T.Object3D, geometry:T.BufferGeometry, tint:number, finish:Finish, light=false) {
  const a=geometry.getAttribute('position'), uv=geometry.getAttribute('uv'), colors=new Float32Array(a.count*3)
  const base=new T.Color(tint), tile=tones.indexOf(finish)
  for(let i=0;i<a.count;i++) {
    const shade=light ? 1 : .86+.12*Math.sin(a.getY(i)*16+a.getX(i)*11)*Math.cos(a.getZ(i)*9)+.11*Math.cos(a.getY(i)*25+a.getZ(i)*21)
    colors.set([base.r*shade,base.g*shade,base.b*shade],i*3)
    if (uv) uv.setXY(i,((tile%2)*pitch+gutter+.5+(tileSize-1)*uv.getX(i))/atlasSize,
      (Math.floor(tile/2)*pitch+gutter+.5+(tileSize-1)*uv.getY(i))/atlasSize)
  }
  geometry.setAttribute('color',new T.BufferAttribute(colors,3))
  let material: T.MeshStandardMaterial
  if(light) {
    if(!lamps.has(tint)) lamps.set(tint,new T.MeshStandardMaterial({color:tint,emissive:tint,emissiveIntensity:1.1,roughness:.58}))
    material=lamps.get(tint)!
  } else material=skin ??= makeFinish()
  const mesh=new T.Mesh(geometry,material)
  parent.add(mesh)
  return mesh
}

function oval(parent:T.Object3D, at:Point, scale:Point, tint:number, finish:Finish, tilt=0, light=false) {
  const g=new T.SphereGeometry(1,16,11).scale(...scale)
  const m=sculpt(parent,g,tint,finish,light)
  m.position.set(...at); m.rotation.z=tilt
  return m
}

function profile(rings:Ring[], segments=18, zAxis=false) {
  const p:number[]=[], uv:number[]=[], indices:number[]=[]
  const y0=rings[0][0], length=rings.at(-1)![0]-y0
  for(const [y,rx,rz,ox=0,oz=0] of rings)
    for(let i=0;i<=segments;i++) {
      const c=Math.cos(i*Math.PI*2/segments), s=Math.sin(i*Math.PI*2/segments)
      const x=ox+rx*c, z=oz+rz*s
      p.push(x,zAxis?-z:y,zAxis?y:z)
      uv.push(i/segments,(y-y0)/length)
    }
  for(let j=1;j<rings.length;j++) for(let i=0;i<segments;i++) {
    const a=(j-1)*(segments+1)+i,b=a+segments+1
    indices.push(a,b,a+1,a+1,b,b+1)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(p,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setIndex(indices); g.computeVertexNormals()
  const normal=g.getAttribute('normal')
  for(let j=0;j<rings.length;j++) {
    const a=j*(segments+1), b=a+segments
    const n=new T.Vector3().fromBufferAttribute(normal,a).add(new T.Vector3().fromBufferAttribute(normal,b)).normalize()
    normal.setXYZ(a,n.x,n.y,n.z);normal.setXYZ(b,n.x,n.y,n.z)
  }
  return g
}

function form(parent:T.Object3D,r:Ring[],color:number,finish:Finish,n=18,z=false) {
  return sculpt(parent,profile(r,n,z),color,finish)
}

function strip(parent:T.Object3D,start:Point,end:Point,radius:number,tint:number,finish:Finish) {
  const a=new T.Vector3(...start), b=new T.Vector3(...end), direction=b.sub(a)
  const rod=sculpt(parent,new T.CylinderGeometry(radius,radius*1.15,direction.length(),9),tint,finish)
  rod.position.copy(a).addScaledVector(direction,.5)
  rod.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),direction.normalize())
  return rod
}

function plate(parent:T.Object3D, at:Point, size:Point, tint:number, finish:Finish) {
  const [x,y,z]=size
  const edge=Math.min(x,y)*.18
  const outline=new T.Shape()
  outline.moveTo(-x+edge,-y);outline.lineTo(x-edge,-y);outline.lineTo(x,-y+edge)
  outline.lineTo(x*.91,y-edge);outline.lineTo(x*.72,y);outline.lineTo(-x*.72,y)
  outline.lineTo(-x*.91,y-edge);outline.lineTo(-x,-y+edge);outline.closePath()
  const geometry=new T.ExtrudeGeometry(outline,{depth:z,bevelEnabled:true,bevelSize:edge*.58,bevelThickness:edge*.52,bevelSegments:2,steps:1,curveSegments:1})
  const uv=geometry.getAttribute('uv'), pos=geometry.getAttribute('position')
  for(let i=0;i<uv.count;i++) uv.setXY(i, .5+pos.getX(i)/(x*2.48),.5+pos.getY(i)/(y*2.48))
  const mesh=sculpt(parent,geometry,tint,finish)
  mesh.position.set(...at)
  return mesh
}

function cloak(parent:T.Object3D,length:number,tint:number,gold:number,spread:number,start=.19,end=.36) {
  const rows=10, cols=26,p:number[]=[],uv:number[]=[], indices:number[]=[]
  for(let y=0;y<=rows;y++) for(let x=0;x<=cols;x++) {
    const f=y/rows,u=x/cols, angle=(u-.5)*spread
    const pleat=(.014+.023*f)*Math.cos(u*34)
    p.push(Math.sin(angle)*(start+.23*f+pleat),-length*f+.035*f*Math.cos(17*u),-Math.cos(angle)*(end+.13*f+pleat)-.047*f*f)
    uv.push(u,f)
    if(y && x) { const i=p.length/3-1; indices.push(i-cols-2,i-cols-1,i,i-cols-2,i,i-1) }
  }
  const g=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(p,3)).setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setIndex(indices);g.computeVertexNormals()
  const mesh=sculpt(parent,g,tint,'cloth'), a=g.getAttribute('color'), seam=new T.Color(gold)
  for(let y=0;y<=rows;y++) for(let x=0;x<=cols;x++) {
    if(y!==rows && x!==0 && x!==cols) continue
    const i=y*(cols+1)+x
    a.setXYZ(i,seam.r,seam.g,seam.b)
  }
  return mesh
}

function weapon(hand:T.Group,kind:EnemyKind) {
  const w=joint(hand,'Weapon')
  joint(w,'BladeBase',[0,0,.14])
  if(kind==='guardian') {
    strip(w,[0,0,-.32],[0,0,1.23],.034,0x543d28,'hide')
    for(const z of [-.25,-.08,.32,.9,1.13]) strip(w,[0,0,z],[0,0,z+.065],.044,0xa77a3e,'steel')
    const head=joint(w,'HammerHead',[0,0,1.27])
    head.rotation.z=Math.PI/2
    form(head,[[-.37,0,0],[-.36,.13,.15],[-.28,.185,.19],[.28,.184,.188],[.36,.121,.145],[.37,0,0]],0x68796e,'slate',12)
    for(const y of [-.25,.18]) form(head,[[y,.185,.191],[y+.061,.198,.201],[y+.083,.181,.182]],0x665038,'steel',12)
    for(const y of [-.12,.02,.16]) {
      strip(head,[-.047,y-.04,.185],[.032,y,.19],.008,0xc8a358,'steel')
      strip(head,[.032,y,.19],[-.015,y+.035,.189],.008,0xc8a358,'steel')
    }
    joint(w,'BladeTip',[.02,0,1.54])
    return
  }
  if(kind==='wisp') {
    strip(w,[0,0,-.38],[0,0,1.03],.028,0x58482f,'hide')
    for(const z of [-.22,.10,.73]) strip(w,[0,0,z],[0,0,z+.071],.04,0xc09b54,'steel')
    const tip=joint(w,'WindCrown',[0,0,1.02])
    for(let i=0;i<3;i++) {
      const arc=sculpt(tip,new T.TorusGeometry(.116,.012,6,24,4.5),0x609983,'steel')
      arc.rotation.set(i*.7,i*Math.PI/3,i*Math.PI*2/3)
    }
    oval(tip,[0,0,0],[.043,.055,.052],0x87e5bb,'steel',0,true)
    joint(w,'BladeTip',[0,0,1.19])
    return
  }
  const short=kind==='roamer', length=short?1.10:1.43
  strip(w,[0,0,-.23],[0,0,.144],.032,0x312b2b,'hide')
  for(let i=0;i<9;i++) strip(w,[0,0,-.203+i*.035],[0,0,-.188+i*.035],.034,i%2?0x78613c:0x4c4035,'cloth')
  oval(w,[0,0,.126],[.111,.06,.028],0x957341,'steel')
  const bend=short?.045:.072
  form(w,[[.14,.071,.017],[.22,.068,.018],[length*.64,.048,.014,bend*.2],[length*.91,.035,.009,bend*.68],[length,0,0,bend]],0x91adb2,'steel',8,true)
  for(const side of [-1,1]) {
    const rail=strip(w,[side*.006,side*.015,.26],[bend*.35,side*.015,length*.81],.006,0x354b51,'steel')
    rail.name='Fuller'+side
  }
  joint(w,'BladeTip',[bend,0,length])
}

function hood(head:T.Group, tint:number, trim:number, eye:number, horn:number) {
  // Sweep an open elliptical rim back into the pointed fabric crown.
  const p:number[]=[], uv:number[]=[], index:number[]=[], rows=8, segments=32
  for(let row=0;row<=rows;row++) for(let i=0;i<=segments;i++) {
    const u=i/segments,a=u*Math.PI*2,t=row/rows, r=Math.cos(Math.PI*t*.497)
    p.push(.229*r*Math.cos(a),.108+.265*r*Math.sin(a)+.29*t*t,.176-.38*t+.023*Math.sin(a))
    uv.push(u,t)
    if(row&&i) {const n=p.length/3-1; index.push(n-1,n,n-segments-1,n-1,n-segments-1,n-segments-2)}
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setIndex(index);g.computeVertexNormals()
  sculpt(head,g,tint,'cloth')
  const rim=sculpt(head,new T.TorusGeometry(1,.022,7,32).scale(.225,.263,.45),trim,'cloth')
  rim.position.set(0,.109,.174);rim.rotation.x=.094
  oval(head,[0,.102,.117],[.199,.226,.061],0x1b241e,'hide')
  oval(head,[0,.067,.160],[.126,.153,.031],0x292e28,'hide')
  for(const s of [-1,1]) {
    oval(head,[s*.072,.137,.182],[.051,.010,.015],eye,'steel',s*.106,true)
    form(head,[[.168,.076,.073,s*.17,-.017],[.26,.065,.064,s*.216,-.065],
      [.355,.046,.048,s*.272,-.104],[.43,.022,.023,s*.304,-.084],
      [.469,.004,.006,s*.31,-.035]],horn,'hide',15)
  }
}

const palettes = {
  roamer:[0x59663d,0x373e32,0xae6a31,0xad9360,0x6c7859,0xf7c074,0x5a3f2e],
  guardian:[0x58695e,0x343e38,0x564736,0xb08a53,0x778779,0xffb153,0x957e54],
  duelist:[0x262a28,0x292928,0xa02e2d,0xba975a,0x414747,0x67dfd3,0xd2bf91],
  wisp:[0x286053,0x203a34,0x99ae67,0xa49b57,0x527e6c,0x9cf0bd,0xa4a26b],
} as const

function humanoid(scene:T.Group,kind:Exclude<EnemyKind,'beast'>) {
  const [base,dark,trim,brass,armor,eye,horn]=palettes[kind]
  const heavy=kind==='guardian', boss=kind==='duelist'
  const p=joint(scene,'Pelvis',[0,.84,0]), chest=joint(p,'Chest',[0,.04,0])
  const head=joint(chest,'Head',[0,.60,.025])
  form(chest,[[-.19,0,0],[-.17,.203,.135],[.03,.248,.18],[.28,.274,.181],
    [.45,.29,.163],[.53,.217,.137],[.59,.097,.081],[.60,0,0]],dark,'cloth')
  form(chest,[[-.04,.245,.166],[.034,.271,.193],[.063,.253,.178]],0x503e2e,'hide')
  form(chest,[[.015,.273,.194],[.054,.273,.198],[.063,.258,.186]],trim,'cloth')
  plate(chest,[0,.022,.19],[.046,.036,.013],brass,'steel')
  const mantle=joint(chest,'Cape',[0,.45,-.034])
  const len=heavy?.63:boss?.64:.48
  cloak(mantle,len,base,brass,3.65,.13,.187)
  cloak(joint(mantle,'CapeHem',[0,-len*.68,-.071]),heavy?.39:boss?.44:.32,base,brass,3.26,.27,.228)
  cloak(joint(chest,'FrontSkirt',[0,.025,.023]),boss?.52:.34,dark,brass,2.2,.18,.158).rotation.y=Math.PI
  form(chest,[[.408,.245,.154],[.454,.262,.168],[.51,.213,.137],[.548,.166,.117],[.575,.132,.092]],trim,'cloth')
  const scarf=joint(chest,'Scarf',[.095,.49,-.129])
  form(scarf,[[-.23,.073,.012,.045,-.26],[-.09,.095,.013,.015,-.14],[0,.080,.013]],trim,'cloth')
  form(joint(scarf,'ScarfTip',[.046,-.202,-.236]),[[-.32,.017,.009,.04,-.17],[-.23,.044,.012,.03,-.12],[-.09,.065,.012,.015,-.05],[.015,.072,.014]],trim,'cloth')
  for(const s of [-1,1]) {
    const side=s<0?'R':'L'
    const thigh=joint(p,'Thigh'+side,[s*.128,-.015,0]), shin=joint(thigh,'Shin'+side,[0,-.37,0])
    const foot=joint(shin,'Foot'+side,[0,-.35,0])
    form(thigh,[[-.393,.07,.082],[-.27,.113,.102],[-.10,.12,.118],[.026,.119,.10],[.052,0,0]],dark,'cloth')
    form(shin,[[-.348,.060,.065],[-.24,.08,.091],[-.093,.090,.082],[.022,.085,.086]],0x4f4233,'hide')
    oval(foot,[0,-.022,.062],[.092,.086,.151],0x454238,'hide')
    for(const y of [-.23,-.16,-.09]) form(shin,[[y,.083,.094],[y+.02,.086,.097],[y+.038,.084,.089]],armor,heavy?'slate':'cloth')
    const arm=joint(chest,'Arm'+side,[s*(heavy?.293:.261),.43,0])
    const fore=joint(arm,'Fore'+side,[0,-.285,0]), hand=joint(fore,'Hand'+side,[0,-.26,0])
    form(arm,[[-.304,.065,.072],[-.231,.098,.099],[-.078,.121,.113],[.038,.111,.107],[.075,0,0]],base,'cloth')
    form(fore,[[-.249,.064,.069],[-.19,.079,.082],[-.066,.091,.092],[.015,.083,.085]],dark,'cloth')
    oval(hand,[0,-.009,.015],[.065,.088,.07],0x564237,'hide')
    for(let i=0;i<5;i++) form(fore,[[-.234+i*.037,.071+i*.003,.078],[-.217+i*.037,.076+i*.003,.083]],heavy?brass:0x8e7960,heavy?'steel':'cloth')
    if(heavy||boss) {
      for(let i=0;i<3;i++) {
        const y=.03-i*.061
        form(arm,[[y-.09,.119,.12],[y-.074,.171,.157],[y-.011,.176,.165],[y+.038,.113,.101],[y+.059,0,0]],armor,'slate',16)
      }
      oval(arm,[s*.055,.016,.149],[.029,.024,.013],brass,'steel')
    }
    if(side==='R')weapon(hand,kind)
  }
  if(heavy) {
    oval(head,[0,.106,.002],[.218,.225,.188],dark,'hide')
    plate(head,[0,.09,.10],[.207,.214,.083],armor,'slate')
    for(const i of [-1,0,1]) form(head,[[.239,.074,.065,i*.142,-.006],[.324,.077,.073,i*.151,-.034],
      [.433+(i===0?.04:0),.038,.044,i*.17,-.066],[.501+(i===0?.04:0),.005,.008,i*.186,-.045]],armor,'slate',13)
    for(const s of [-1,1]) {
      oval(head,[s*.086,.135,.181],[.069,.012,.026],eye,'steel',s*.17,true)
      for(let i=0;i<4;i++) {
        const y=.072+i*.085
        plate(chest,[s*.128,y,.133],[.151,.059,.076],armor,'slate').rotation.y=s*.07
        oval(chest,[s*.21,y+.02,.202],[.014,.013,.012],brass,'steel')
      }
      strip(chest,[s*.112,.381,.225],[0,.29,.263],.013,brass,'steel')
    }
    plate(chest,[0,.39,.144],[.214,.113,.071],armor,'slate')
    oval(chest,[0,.329,.238],[.026,.033,.013],eye,'steel',0,true)
  } else {
    hood(head,base,brass,eye,horn)
    if(boss) {
      plate(head,[.087,.021,.171],[.092,.062,.022],brass,'steel').rotation.z=.21
      for(const side of [-1,1]) for(let j=0;j<3;j++)
        plate(chest,[side*.147,.306-j*.074,.141],[.128,.051,.055],armor,'slate').rotation.z=side*.25
    } else if(kind==='roamer') {
      plate(chest,[-.235,-.044,.119],[.076,.082,.043],0x594229,'hide')
      plate(chest,[-.235,.019,.165],[.083,.034,.021],0x80603c,'hide')
      oval(chest,[-.235,.002,.188],[.020,.020,.011],brass,'steel')
    }
  }
  if(kind==='roamer'||boss) {
    const saya=joint(p,'Sheath',[.307,.082,.06]), length=kind==='roamer'?1.10:1.43
    joint(saya,'Mouth',[0,.104,0])
    form(saya,[[-length+.035,.011,.009,.060],[-length+.08,.037,.023,.059],[-length*.70,.062,.029,.035],[-.39,.079,.034,.024],[.10,.084,.035]],0x322d25,'hide')
    for(const y of [-length+.069,-.23,.075]) form(saya,[[y,.064,.037],[y+.022,.078,.039],[y+.031,.074,.036]],brass,'steel')
  }
}

function beast(scene:T.Group) {
  const blue=0x46696b, shade=0x304a4c, bone=0xa99a77, ember=0xb06942
  const chest=joint(scene,'Chest',[0,.82,0])
  form(chest,[[-.61,0,0],[-.52,.179,.157,0,.052],[-.35,.233,.242,0,.026],
    [-.12,.191,.205,0,.031],[.13,.254,.264,0,.027],[.37,.292,.301,0,.016],
    [.52,.221,.229,0,.022],[.60,.134,.147,0,.04],[.63,0,0]],blue,'hide',24,true)
  const head=joint(chest,'Head',[0,.15,.449])
  oval(head,[0,.01,.10],[.211,.205,.257],shade,'hide')
  form(head,[[.02,0,0],[.065,.182,.187,0,-.02],[.175,.204,.154,0,-.015],
    [.273,.173,.115,0,.005],[.386,.127,.078,0,.038],[.480,.092,.057,0,.066],[.501,.069,.043,0,.072],[.512,0,0,0,.069]],bone,'slate',20,true)
  oval(head,[0,-.145,.293],[.142,.067,.210],shade,'hide')
  oval(head,[0,-.070,.493],[.092,.047,.051],0x384044,'hide')
  for(const s of [-1,1]) {
    oval(head,[s*.167,.058,.275],[.040,.033,.053],0x3b3026,'hide',s*.35)
    oval(head,[s*.179,.059,.289],[.024,.013,.030],0xffa845,'steel',s*.40,true)
    form(head,[[.084,.091,.085,s*.137,-.054],[.191,.093,.067,s*.197,-.07],
      [.307,.051,.043,s*.245,-.122],[.426,.004,.006,s*.269,-.192]],shade,'hide',13)
    for(let i=0;i<4;i++) {
      const z=.37-i*.198
      form(chest,[[.17,.065,.103,s*.158,z],[.257,.069,.089,s*.184,z-.038],
        [.362,.041,.066,s*.216,z-.083],[.442+i*.014,.010,.023,s*.245,z-.132],
        [.465+i*.014,.003,.004,s*.25,z-.18]],i%2?shade:ember,'hide',13)
    }
  }
  joint(head,'BladeBase',[0,-.023,.20]);joint(head,'BladeTip',[0,-.101,.59])
  const tail=joint(chest,'Tail',[0,.048,-.50])
  form(tail,[[-.64,0,0,0,-.20],[-.59,.023,.04,0,-.173],[-.399,.072,.078,0,-.061],
    [-.195,.091,.096,0,.013],[.032,.103,.093]],shade,'hide',15,true)
  const end=joint(tail,'TailTip',[0,.12,-.91])
  form(end,[[0,0,0], [.12,.025,.028,0,-.015],[.31,.071,.081,0,-.03],[.40,.063,.051]],blue,'hide',13,true)
  for(const [id,x,z] of [['FR',-.206,.358],['FL',.206,.358],['BR',-.206,-.366],['BL',.206,-.366]] as const) {
    const leg=joint(chest,'Leg'+id,[x,-.063,z]), front=id[0]==='F'
    const knee=joint(leg,'Knee'+id,[0,-.306,front?-.022:-.065])
    const paw=joint(knee,'Paw'+id,[0,-.332,front?.045:.078])
    form(leg,[[-.334,.063,.072],[-.228,.081,.101],[-.081,.129,.157],[.045,.124,.142],[.079,0,0]],blue,'hide',16)
    form(knee,[[-.35,.050,.055,0,.044],[-.26,.057,.064],[-.128,.055,.087,0,-.033],[.045,.070,.077],[.063,0,0]],shade,'hide',14)
    oval(paw,[0,-.025,.063],[.080,.065,.122],shade,'hide')
    for(const x of [-.052,0,.052]) oval(paw,[x,-.040,.138],[.021,.021,.057],bone,'hide')
  }
}

export function buildEnemy(kind:EnemyKind) {
  let original=templates.get(kind)
  if(!original) {
    original=new T.Group()
    if(kind==='beast')beast(original)
    else humanoid(original,kind)
    templates.set(kind,original)
  }
  return original.clone(true)
}
