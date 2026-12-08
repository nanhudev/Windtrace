import {
  AnimationClip, BufferGeometry, Euler, Float32BufferAttribute, Group, Mesh,
  PlaneGeometry, Quaternion, QuaternionKeyframeTrack, ShaderMaterial, Vector3, type Material,
} from 'three'
import { clamp } from '../core/config'
import { tailorUV, travelerScarf, travelerSurface, type TravelerFinish } from './traveler-material'

type Point = [number, number, number]
type Ring = [number, number, number, number?, number?]
type Patch = (u: number, v: number) => Point
const tau = Math.PI * 2
export const travelerBladeTip = [0.064, 0, 1.7] as const
export const travelerPanels = { cape: [44, 17], mantle: [32, 9], scarf: [8, 27] } as const

function spline<T extends number[]>(rows: T[], t: number) {
  const p=clamp(t,0,1)*(rows.length-1), i=Math.min(rows.length-2,Math.floor(p)), f=p-i
  const a=rows[Math.max(0,i-1)], b=rows[i], c=rows[i+1], d=rows[Math.min(rows.length-1,i+2)]
  return b.map((value,j)=>value+.5*f*(c[j]-a[j]+f*(2*a[j]-5*value+4*c[j]-d[j]+f*(3*value-a[j]-3*c[j]+d[j]))))
}

function joint(parent: Group, name: string, p: Point = [0,0,0]) {
  const object=new Group()
  object.position.fromArray(p)
  object.name=name
  parent.add(object)
  return object
}

function patch(parent: Group, material: Material, finish: TravelerFinish,
  cols: number, rows: number, point: Patch, flip=false, name='', wrap=false) {
  const position=[], uv=[], indices=[]
  for(let j=0;j<=rows;j++) for(let i=0;i<=cols;i++) {
    const u=i/cols, v=j/rows
    position.push(...point(u,v))
    uv.push(...tailorUV(finish,u,v))
    if (i===cols || j===rows) continue
    const a=j*(cols+1)+i, b=a+1, c=a+cols+1, d=c+1
    if(flip) indices.push(a,b,c,b,d,c)
    else indices.push(a,c,b,b,c,d)
  }
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(position,3))
  geometry.setAttribute('uv',new Float32BufferAttribute(uv,2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  if(wrap) {
    const n=geometry.attributes.normal
    const average=new Vector3()
    for(let row=0;row<=rows;row++) {
      const a=row*(cols+1), b=a+cols
      average.set(n.getX(a)+n.getX(b),n.getY(a)+n.getY(b),n.getZ(a)+n.getZ(b)).normalize()
      n.setXYZ(a,average.x,average.y,average.z); n.setXYZ(b,average.x,average.y,average.z)
    }
  }
  const mesh=new Mesh(geometry,material)
  mesh.name=name||parent.name + '-' + finish + '-' + parent.children.length
  parent.add(mesh)
  return mesh
}

function eyeMaterial() {
  const glow={value:.69}
  const mat=new ShaderMaterial({
    name:'Amber eyes', transparent:true, depthWrite:false, uniforms:{glow},
    vertexShader:'varying vec2 q; void main(){q=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:[
      'varying vec2 q; uniform float glow;',
      'void main(){',
      'float d=length(vec2(q.x,q.y+.22*q.x));',
      'float halo=exp(-5.8*d*d)*(1.-smoothstep(.76,1.,d));',
      'float iris=1.-smoothstep(.39,.58,length(q*vec2(1.,1.8)));',
      'gl_FragColor=vec4(vec3(1.25,.66,.20)*glow*(.35+iris),max(iris*.97,halo*.29));',
      '#include <colorspace_fragment>',
      '}',
    ].join('\n'),
  })
  return {mat,glow}
}

export function buildTraveler() {
  const scene=new Group()
  scene.name='Scene'
  const root=joint(scene,'Root')
  const p=joint(root,'Pelvis',[0,.865,0]), spine=joint(p,'Spine',[0,.075,0])
  const chest=joint(spine,'Chest',[0,.12,0]), head=joint(chest,'Head',[0,.455,.008])
  head.scale.setScalar(.865)
  const material=travelerSurface(), silk=travelerScarf()
  const cloth=(node: Group, finish: TravelerFinish, cols: number, rows: number, sample: Patch, flip=false, name='')=>
    patch(node,material,finish,cols,rows,sample,flip,name)
  const loft=(node: Group, finish: TravelerFinish, rings: Ring[], cols=18, rows=8, folds=0) => {
    const profile=rings.map(([a,b,c,d=0,e=0])=>[a,b,c,d,e])
    return patch(node,material,finish,cols,rows,(u,v)=>{
      const [y,rx,rz,x,z]=spline(profile,v)
      const a=tau*u
      const crease=1+folds*Math.sin(5*a+12*v)*Math.sin(Math.PI*v)
      return [x+rx*Math.sin(a)*crease,y,z+rz*Math.cos(a)*crease]
    },false,'',true)
  }
  const oval=(node:Group, finish:TravelerFinish, rad:Point, at:Point=[0,0,0], cols=14, rows=7) =>
    patch(node,material,finish,cols,rows,(u,v)=>{
      const a=tau*u, b=.001+(Math.PI-.002)*v
      return [at[0]+Math.sin(a)*Math.sin(b)*rad[0],at[1]+Math.cos(b)*rad[1],at[2]+Math.cos(a)*Math.sin(b)*rad[2]]
    },false,'',true)

  loft(chest,'tunic',[[.411,.147,.116],[.313,.221,.146],[.151,.195,.129,0,.006],
    [-.054,.150,.114,0,.015],[-.165,.163,.125]],22,8,.041)
  loft(chest,'hood',[[.500,.084,.076,0,-.010],[.456,.107,.091,0,-.011],[.411,.131,.108,0,-.01],
    [.365,.170,.129,0,-.009],[.313,.215,.156]],18,7,.023)
  loft(p,'tunic',[[.187,.164,.132],[.072,.189,.148],[-.087,.218,.149],[-.262,.228,.154,0,-.014]],22,9,.047)
  loft(p,'hide',[[.106,.177,.144],[.079,.205,.156],[.020,.204,.155],[.017,.190,.145]],20,4)
  oval(p,'gold',[.040,.027,.010],[0,.056,.160],10,5)
  oval(p,'hide',[.027,.064,.029],[.224,.057,.010],10,5)

  const limbs:{ name:string; amount:number; direction:number }[]=[]
  for(const [side,sign] of [['R',-1],['L',1]] as const) {
    const thigh=joint(p,'Thigh'+side,[sign*.124,-.003,0]), shin=joint(thigh,'Shin'+side,[0,-.407,0])
    const foot=joint(shin,'Foot'+side,[0,-.371,0]), clavicle=joint(chest,'Clav'+side,[sign*.105,.31,0])
    const arm=joint(clavicle,'Arm'+side,[sign*.145,.025,0]), fore=joint(arm,'Fore'+side,[0,-.318,0])
    const hand=joint(fore,'Hand'+side,[0,-.295,0])
    for (const [object,amount] of [[arm,.78],[thigh,-1],[fore,.23]] as const)
      limbs.push({name:object.name,amount,direction:-sign})

    loft(thigh,'tunic',[[.024,.101,.096],[-.066,.108,.104],[-.211,.090,.092],[-.39,.071,.066,0,.011],
      [-.426,.060,.061]],14,6,.033)
    loft(shin,'hide',[[.039,.074,.074],[-.052,.078,.078,0,-.006],[-.163,.064,.070,0,-.011],
      [-.292,.049,.052],[-.384,.053,.062,0,.008]],16,7,.030)
    oval(shin,'lining',[.067,.075,.025],[0,.001,.071],10,5)
    loft(shin,'tunic',[[.016,.079,.080],[-.004,.084,.083],[-.039,.084,.084],[-.064,.081,.081]],12,4,.017)
    const boot: Ring[]=[[.057,.049,.060,0,.018],[.010,.056,.093,0,.036],
      [-.040,.066,.144,0,.068],[-.061,.071,.158,0,.073],[-.071,.067,.147,0,.071]]
    loft(foot,'boot',boot,18,7,.021)
    cloth(foot,'sole',18,3,(u,v)=>{
      const a=tau*u, z=.071+.150*Math.cos(a), arch=.017*Math.exp(-(((z-.011)/.049)**2))
      const t=1-.07*v
      return [.071*t*Math.sin(a)*(1+.12*Math.cos(a)), -.061-.020*v+arch*v, z*v*.04+z*.96]
    })
    loft(arm,'hood',[[.059,.022,.026,-sign*.018],[.047,.070,.074,-sign*.014],[.011,.090,.091],
      [-.038,.098,.093,sign*.006],[-.13,.087,.091],[-.23,.079,.083,0,.008],[-.313,.061,.062]],16,7,.039)
    loft(fore,'hide',[[.024,.063,.062],[-.060,.071,.070],[-.180,.054,.055,0,.005],[-.283,.047,.047]],14,7,.040)
    oval(fore,'hide',[.063,.067,.061],[0,-.003,0],10,6)
    loft(fore,'lining',[[-.211,.053,.054],[-.229,.058,.057],[-.255,.052,.053]],14,4)
    oval(fore,'gold',[.018,.016,.009],[sign*.006,-.235,.057],10,5)
    oval(hand,'hide',[.048,.063,.042],[0,-.018,0],12,6)
    for(let digit=0;digit<4;digit++)
      oval(hand,'hide',[.022,.030-.002*digit,.013],[sign*.021,-.044+.003*digit,.026-.016*digit],7,4)
    oval(hand,'hide',[.021,.034,.021],[-sign*.034,-.008,.023],10,5)
  }

  const hoodRows=[[.187,.210,.153,.190],[.218,.238,.166,.144],[.223,.256,.183,.040],
    [.202,.239,.195,-.066],[.147,.180,.231,-.144],[.067,.096,.313,-.219],[.004,.004,.389,-.287]]
  const hoodPoint: Patch=(u,v)=>{
    const a=tau*u,[rx,ry,cy,z]=spline(hoodRows,v), s=Math.sin(a), c=Math.cos(a)
    const brow=Math.max(0,c), chin=Math.max(0,-c)
    const fold=.014*Math.sin(Math.PI*v)*Math.sin(6*a+2.6*v)
    const bill=.026*Math.sin(3*a+.24)*(1-v)**2*brow
    return [(.016*v+(rx+fold)*s)*(1-.13*brow**4-.16*chin**2),
      cy+(ry+fold)*c+.044*chin**2*(1-v)-bill,
      z+.042*c*(1-v)+bill-.018*Math.cos(2*a)*Math.sin(Math.PI*v)]
  }
  patch(head,material,'hood',38,18,hoodPoint,true,'Hood',true)
  patch(head,material,'gold',38,3,(u,v)=>{
    const a=tau*u, b=hoodPoint(u,0)
    return [b[0]-.011*v*Math.sin(a),b[1]-.011*v*Math.cos(a),b[2]+.002*Math.sin(Math.PI*v)-.017*v]
  },false,'HoodBinding',true)
  patch(head,material,'mask',32,8,(u,v)=>{
    const r=1-v, point=hoodPoint(u,0), at=point[2]-.015
    return [point[0]*r,.153+(point[1]-.153)*r,at+(.035-at)*Math.sin(v*Math.PI*.5)]
  },false,'FaceRecess',true)
  const eyes=joint(head,'Eyes',[0,.183,.099])
  const eye=eyeMaterial()
  for(const side of [-1,1]) {
    const mesh=new Mesh(new PlaneGeometry(.051,.025),eye.mat)
    mesh.position.set(side*.055,0,-Math.abs(side)*.002)
    mesh.rotation.z=side*.080
    mesh.name=side===1?'EyeL':'EyeR'
    mesh.castShadow=false
    eyes.add(mesh)
  }

  const neck=joint(chest,'NeckWrap',[0,.264,0])
  for(const side of [-1,1]) patch(neck,silk,'scarf',34,5,(u,v)=>{
    const a=tau*u, sn=Math.sin(a), cs=Math.cos(a)
    const cross=.039*side*sn-.031*Math.max(0,cs)**2
    const oval=Math.sin(Math.PI*v)**.75
    const overlap=side===1?.010:0
    const fold=.0017*Math.sin(14*v+3*a)+.0016*Math.cos(tau*v-2*a)
    return [(.214+.013*oval+fold+overlap)*sn,
      .044-.051*v+cross+.010*side,
      (.161+.011*oval+fold+overlap)*cs-.003]
  },false,side===-1?'NeckFoldLower':'NeckFoldUpper',true)
  oval(chest,'scarf',[.043,.020,.026],[.061,.309,-.191],12,6)

  const cape=joint(chest,'Cape',[0,.354,-.004])
  const smooth=(a:number,b:number,t:number)=>{ const q=clamp((t-a)/(b-a),0,1);return q*q*(3-2*q) }
  const mantle=(u:number,v:number,inside:boolean):Point=>{
    if(inside){
      const inset=.026*(1-smooth(0,.23,v))
      u=inset+(1-2*inset)*u
      v+=.077*(1-smooth(0,.23,v))
    }
    const opening=.49+.44*v
    const left=opening+1.28*smooth(.25,.53,v)*(1-.34*smooth(.73,1,v))
    const a=left+(tau-opening-left)*u, ca=Math.cos(a),sa=Math.sin(a)
    const spread=v**.63, fold=(.008+.044*v*v)*(Math.sin(9*a+.95*v)+.46*Math.sin(5*a-1.8*v))
    const inset=inside?.011:0
    const rx=.174+.36*spread+.060*Math.sin(v*Math.PI*1.56)+fold-inset
    const rz=.142+.219*spread+fold*.69-inset
    const back=(1-ca)*.5
    return [rx*sa,.015-(.86+.25*back)*v+.038*v*v*Math.sin(7*a+.27)-.019*back*Math.sin(v*Math.PI),
      rz*ca-.105*v*v-.044*back*spread]
  }
  cloth(cape,'cape',...travelerPanels.cape,(u,v)=>mantle(u,v,false),false,'CapeOuter')
  const lining=cloth(cape,'tunic',...travelerPanels.cape,(u,v)=>mantle(u,v,true),true,'CapeLining')
  // The outer wool is double-sided. Model the lining at the openings and hem,
  // where its inset silhouette is visible through the folded cloth.
  const [columns,rows]=travelerPanels.cape
  const liningIndex=Array.from(lining.geometry.index!.array)
  lining.geometry.setIndex(liningIndex.filter((_,i)=>{
    const cell=Math.floor(i/6), row=Math.floor(cell/columns), x=cell%columns
    return row<2||row>=rows-6||x<4||x>=columns-4
  }))
  cloth(cape,'hood',...travelerPanels.mantle,(u,v)=>{
    const a=.52+(tau-1.04)*u, s=Math.sin(a),c=Math.cos(a)
    const stretch=Math.sin(v*Math.PI*.54), broad=s*s
    return [(.160+.231*stretch+.009*v*Math.sin(8*a))*s,
      .044+.100*broad*Math.sin(v*Math.PI*.96)-(.141+.036*broad+.034*(1-c))*v+.009*Math.sin(5*a)*v,
      (.131+.111*stretch-.012*broad)*c-.028*v]
  },false,'ShoulderMantle')
  const scarf=joint(chest,'Scarf',[.061,.334,-.158])
  patch(scarf,silk,'scarf',...travelerPanels.scarf,(u,v)=>{
    const width=(.053+.019*Math.sin(Math.PI*v))*(1-.64*v**4)
    const fray=(.006*Math.sin(27*u)+.014*Math.sin(17*u+.7)+.004*Math.sin(61*u))*v**12
    return [(u-.5)*2*width+.126*Math.sin(v*2.1),-.027-.49*v+.032*Math.sin(6.1*v)+.018*(u-.5)+fray,
      -.030-.723*v+.019*Math.sin(7*v)*(2*u-1)+fray*.50]
  },true,'ScarfSilk')
  joint(scarf,'ScarfTip',[.10,-.52,-.739])

  const sheath=joint(p,'Sheath',[.246,.082,.012])
  joint(sheath,'Mouth',[0,.104,0])
  const weapon=joint(scene.getObjectByName('HandR') as Group,'Weapon')
  joint(weapon,'BladeBase',[0,0,.16])
  joint(weapon,'BladeTip',[...travelerBladeTip])
  joint(weapon,'TsukaRear',[0,0,-.165])
  const animations=[['Idle',2.4,.036],['Run',.47,.82],['BattleStep',.54,.44]].map(([name,length,strength])=>{
    const duration=Number(length), amp=Number(strength)
    const tracks=limbs.map(({name,amount,direction})=>{
      const r=new Quaternion(), e=new Euler()
      const ticks=Array.from({length:9},(_,i)=>i*duration/8)
      const values=ticks.flatMap((_,i)=>r.setFromEuler(e.set(Math.sin(i*Math.PI/4)*amount*amp*direction,0,0)).toArray())
      return new QuaternionKeyframeTrack(name+'.quaternion',ticks,values)
    })
    return new AnimationClip(String(name),duration,tracks)
  })
  return {scene,animations,eyes,eyeGlow:eye.glow}
}

