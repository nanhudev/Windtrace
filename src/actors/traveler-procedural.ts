import {
  AnimationClip, BufferGeometry, Euler, Float32BufferAttribute, Group, Mesh,
  Quaternion, QuaternionKeyframeTrack, ShaderMaterial, Vector3, type Material,
} from 'three'
import { clamp } from '../core/config'
import { bindJointFlex } from './traveler-skin'
import { tailorUV, travelerScarf, travelerSurface, type TravelerFinish } from './traveler-material'

type Point = [number, number, number]
type Ring = [number, number, number, number?, number?]
type Patch = (u: number, v: number) => Point
const tau = Math.PI * 2
const smooth = (a: number, b: number, t: number) => {
  const q = clamp((t - a) / (b - a), 0, 1)
  return q * q * (3 - 2 * q)
}

function profilePoint(rings: Ring[], folds: number): Patch {
  const profile = rings.map(([y,rx,rz,x=0,z=0]) => [y,rx,rz,x,z])
  return (u, v) => {
    const [y,rx,rz,x,z] = spline(profile,v)
    const a = tau * u
    const crease = 1 + folds * Math.sin(5*a + 12*v) * Math.sin(Math.PI*v)
    return [x + rx*Math.sin(a)*crease, y, z + rz*Math.cos(a)*crease]
  }
}

function articulatedSleeve(
  upper: Group, lower: Group, material: Material, finishes: [TravelerFinish, TravelerFinish],
  rings: Ring[], seam: number, cols: number, rows: [number, number], folds: number, radius: number,
) {
  const sample = profilePoint(rings, folds)
  const drop = -lower.position.y
  const transition = (y: number) => 1 - smooth(-radius, radius, y)
  const tangent = new Vector3(), across = new Vector3(), normal = new Vector3(), origin = new Vector3()
  for (const half of [0,1] as const) {
    const bone = half ? lower : upper
    const parameter = (v: number) => half ? seam + (1 - seam) * v : seam * v
    const mesh = patch(bone, material, finishes[half], cols, rows[half], (u,v) => {
      const vertex = sample(u, parameter(v))
      vertex[1] += half * drop
      return vertex
    }, false, bone.name + 'Tailoring', true)
    const normals = mesh.geometry.attributes.normal, span = cols + 1
    for (let i = 0; i < normals.count; i++) {
      const u = (i % span) / cols, t = parameter(Math.floor(i / span) / rows[half])
      tangent.fromArray(sample(u + .001, t)).sub(origin.fromArray(sample(u - .001, t)))
      across.fromArray(sample(u, t + .001)).sub(origin.fromArray(sample(u, t - .001)))
      normal.crossVectors(across, tangent).normalize()
      normals.setXYZ(i, normal.x, normal.y, normal.z)
    }
    bindJointFlex(mesh, half ? upper : lower, y => half ? 1 - transition(y) : transition(y + drop))
  }
}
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
    uv.push(...(material instanceof ShaderMaterial ? [u,v] : tailorUV(finish,u,v)))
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
  const material=travelerSurface(), silk=travelerScarf()
  const cloth=(node: Group, finish: TravelerFinish, cols: number, rows: number, sample: Patch, flip=false, name='')=>
    patch(node,material,finish,cols,rows,sample,flip,name)
  const loft=(node: Group, finish: TravelerFinish, rings: Ring[], cols=18, rows=8, folds=0) =>
    patch(node,material,finish,cols,rows,profilePoint(rings,folds),false,'',true)

  loft(chest,'tunic',[[.424,.125,.103,0,-.022],[.327,.229,.139,0,-.008],
    [.241,.213,.135],[.101,.173,.113,0,.007],[-.057,.138,.107,0,.011],[-.164,.162,.121]],22,11,.054)
  loft(chest,'hood',[[.477,.079,.077,0,-.013],[.441,.103,.088,0,-.015],
    [.387,.147,.114,0,-.01],[.323,.212,.146]],18,6,.040)
  for (const side of [-1, 1]) cloth(chest,'lining',7,8,(u,v)=>{
    const a=.38+1.02*u
    const width=.132+.100*Math.sin(v*Math.PI*.86)
    return [side*width*Math.sin(a),.386-.261*v-.039*u,
      .143*Math.cos(a)+.016+ .006*Math.sin(Math.PI*v)*Math.sin(Math.PI*u)]
  },side<0)
  loft(p,'tunic',[[.195,.153,.121],[.080,.171,.132],[-.080,.195,.143],
    [-.244,.214,.142,0,-.010]],22,9,.074)
  loft(p,'hide',[[.109,.162,.132],[.080,.183,.143],[.023,.189,.146],[.015,.177,.138]],20,5)
  for (const side of [-1, 1]) cloth(p,'hide',10,6,(u,v)=>{
    const a=2.5*u-1.25, width=.17+.035*v
    return [side*(width*Math.sin(a)+.037),.108-.306*v-.025*Math.cos(a)*v,
      .139*Math.cos(a)+.014+.012*Math.sin(v*Math.PI)*Math.sin(4*a)]
  },side<0)
  const octagon = [[-.031,.028],[.031,.028],[.043,.016],[.043,-.016],
    [.031,-.028],[-.031,-.028],[-.043,-.016],[-.043,.016]]
  cloth(p,'gold',8,3,(u,v)=>{
    const q=u*8, i=Math.floor(q)%8, t=q-Math.floor(q), inner=1-.34*v
    const [x,y]=octagon[i], [a,b]=octagon[(i+1)%8]
    return [(x+(a-x)*t)*inner,.061+(y+(b-y)*t)*inner,.150+.010*Math.sin(Math.PI*v)]
  },true,'WaistBuckle')
  cloth(p,'gold',4,2,(u,v)=>[-.026+.058*u,.057+.007*v-.006*u,.159+.002*Math.sin(u*Math.PI)],
    true,'BuckleTongue')
  loft(p,'hide',[[.109,.026,.026,.210,-.003],[.064,.027,.029,.225,.007],
    [.010,.019,.023,.246,.015],[-.014,.014,.016,.249,.017]],10,5)
  loft(p,'gold',[[.068,.031,.031,.225,.006],[.060,.032,.031,.229,.007],
    [.045,.028,.027,.235,.010]],12,3)

  const limbs:{ name:string; amount:number; direction:number }[]=[]
  for(const [side,sign] of [['R',-1],['L',1]] as const) {
    const thigh=joint(p,'Thigh'+side,[sign*.124,-.003,0]), shin=joint(thigh,'Shin'+side,[0,-.407,0])
    const foot=joint(shin,'Foot'+side,[0,-.371,0]), clavicle=joint(chest,'Clav'+side,[sign*.105,.31,0])
    const arm=joint(clavicle,'Arm'+side,[sign*.145,.025,0]), fore=joint(arm,'Fore'+side,[0,-.318,0])
    const hand=joint(fore,'Hand'+side,[0,-.295,0])
    for (const [object,amount] of [[arm,.78],[thigh,-1],[fore,.23]] as const)
      limbs.push({name:object.name,amount,direction:-sign})

    articulatedSleeve(thigh,shin,material,['tunic','hide'],[
      [.027,.101,.096],[-.087,.104,.101],[-.250,.085,.091],[-.407,.069,.068,0,.006],
      [-.496,.076,.076,0,-.004],[-.640,.053,.060,0,-.012],[-.785,.057,.065,0,.009],
    ],.5,16,[5,6],.041,.085)
    const knee=cloth(shin,'lining',10,5,(u,v)=>{
      const a=(u-.5)*(1.88-.56*v), s=Math.sin(a), c=Math.cos(a)
      const ridge=.008*Math.sin(Math.PI*v)*Math.cos(Math.PI*(u-.5))
      return [(.081-.019*v)*s,.035-.127*v+.011*Math.abs(s),(.079+ridge)*c+.004]
    },false,'KneeGuard'+side)
    bindJointFlex(knee,thigh,y=>.32*smooth(-.09,.04,y))
    for (const height of [-.119,-.187,-.255]) loft(shin,'braid',[
      [height+.007,.083+height*.090,.086+height*.076,0,-.010],
      [height-.012,.082+height*.090,.085+height*.076,0,-.010]],14,2,.025)
    const boot: Ring[]=[[.059,.052,.069,0,.009],[.013,.056,.086,0,.024],
      [-.018,.057,.112,sign*.004,.048],[-.047,.067,.148,sign*.005,.066],
      [-.061,.071,.154,sign*.006,.070],[-.075,.068,.148,sign*.006,.069]]
    loft(foot,'boot',boot,18,6,.027)
    cloth(foot,'sole',18,2,(u,v)=>{
      const a=tau*u, z=.069+.151*Math.cos(a), arch=.017*Math.exp(-(((z+.012)/.047)**2))
      const t=1-.065*v
      return [sign*.006+.070*t*Math.sin(a)*(1+.09*Math.cos(a)), -.062-.022*v+arch*v, z*(1-.025*v)]
    })
    cloth(foot,'boot',10,3,(u,v)=>{
      const a=Math.PI*.56+Math.PI*.88*u
      return [Math.sin(a)*(.053-.006*v),-.068-.018*v, .002+(.074-.009*v)*Math.cos(a)]
    },true,'BootHeel'+side)

    articulatedSleeve(arm,fore,material,['hood','hide'],[
      [.058,.030,.033,-sign*.032],[.043,.080,.076,-sign*.019],[-.045,.092,.091,sign*.005],
      [-.168,.080,.081],[-.318,.060,.063,0,.005],[-.395,.066,.065,0,.005],
      [-.478,.058,.055,0,.006],[-.551,.047,.048,0,.003],[-.613,.043,.043],
    ],.5,16,[6,6],.055,.082)
    cloth(fore,'lining',10,5,(u,v)=>{
      const a=(u-.5)*(2.29-.42*v)
      const cap=.006*Math.sin(Math.PI*v)*Math.cos(3*a)
      return [(.071-.020*v+cap)*Math.sin(a),-.081-.150*v+.023*Math.abs(Math.sin(a)),
        (.070-.017*v+cap)*Math.cos(a)+.006]
    },false,'Vambrace'+side)
    for (const height of [-.142,-.233]) loft(fore,'braid',[
      [height+.007,.061,.063,0,.005],[height-.004,.064,.065,0,.005],
      [height-.014,.057,.060,0,.005]],14,3)
    cloth(fore,'gold',7,5,(u,v)=>{
      const a=tau*u, shape=1-.55*v
      return [sign*.014 + .015*shape*Math.sin(a),-.232+.011*shape*Math.cos(a),.065+.006*v]
    },true,'BracerRivet'+side)

    // One closed glove silhouette with sculpted thumb and articulated knuckle relief.
    const glove = [[.015,.033,.032,0,-.004],[-.007,.044,.047,0,.002],[-.038,.049,.053,sign*.002,.004],
      [-.061,.043,.049,sign*.006,.004],[-.078,.025,.034,sign*.011,.002],[-.083,.001,.001,sign*.013,0]]
    patch(hand,material,'hide',20,10,(u,v)=>{
      const [y,rx,rz,x,z]=spline(glove,v), a=tau*u
      const s=Math.sin(a), c=Math.cos(a)
      const thumb=Math.exp(-((s+sign*.87)**2/.10+(c-.50)**2/.27+((v-.39)/.23)**2))*.019
      const knuckles=.004*Math.cos((c+.65)*16.2)*Math.max(0,sign*s)**4*Math.sin(Math.PI*v)**4
      return [x+(rx+thumb+knuckles)*s,y-thumb*.34,z+(rz+thumb*.8)*c]
    },false,'Glove'+side,true)
  }

  const hoodRows=[[.176,.186,.171,.179],[.199,.212,.178,.139],[.206,.232,.196,.042],
    [.184,.213,.210,-.063],[.133,.153,.236,-.136],[.052,.072,.299,-.201],[.001,.001,.358,-.244]]
  const hoodPoint: Patch=(u,v)=>{
    const a=tau*u,[rx,ry,cy,z]=spline(hoodRows,v), s=Math.sin(a), c=Math.cos(a)
    const brow=Math.max(0,c), chin=Math.max(0,-c)
    const fold=(.008+.012*brow)*Math.sin(Math.PI*v)*Math.sin(5*a+2.6*v)
    const bill=.026*Math.sin(3*a+.24)*(1-v)**2*brow
    return [(.016*v+(rx+fold)*s)*(1-.13*brow**4-.16*chin**2),
      cy+(ry+fold)*c+.040*chin**2*(1-v)-bill,
      z+.042*c*(1-v)+bill-.018*Math.cos(2*a)*Math.sin(Math.PI*v)]
  }
  patch(head,material,'hood',32,14,hoodPoint,true,'Hood',true)
  patch(head,material,'gold',32,3,(u,v)=>{
    const a=tau*u, b=hoodPoint(u,0)
    return [b[0]-.011*v*Math.sin(a),b[1]-.011*v*Math.cos(a),b[2]+.002*Math.sin(Math.PI*v)-.017*v]
  },false,'HoodBinding',true)
  patch(head,material,'mask',24,6,(u,v)=>{
    const r=1-v, point=hoodPoint(u,0), at=point[2]-.015
    return [point[0]*r,.153+(point[1]-.153)*r,at+(.035-at)*Math.sin(v*Math.PI*.5)]
  },false,'FaceRecess',true)
  const eyes=joint(head,'Eyes',[0,.190,.094])
  const eye=eyeMaterial()
  for(const side of [-1,1]) {
    const mesh=patch(eyes,eye.mat,'mask',4,3,(u,v)=>{
      const x = .050 * (u - .5), y = .024 * (v - .5)
      return [x,y,-.004*(u-.5)**2+.002*Math.sin(v*Math.PI)]
    },true,side===1?'EyeL':'EyeR')
    mesh.position.set(side*.054,0,-.002)
    mesh.rotation.z=side*.080
    mesh.castShadow=false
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
  const knot=joint(chest,'ScarfKnot',[.067,.310,-.184])
  for (const side of [-1,1]) patch(knot,silk,'scarf',12,6,(u,v)=>{
    const a=tau*u, r=Math.sin(Math.PI*v)**.68
    const tuck=.007*Math.cos(2*a+4*v)*r
    return [side*(.006+.051*v)+(.013+tuck)*r*Math.sin(a),
      .019*side*v+(.023+tuck)*r*Math.cos(a),
      -.023*Math.sin(v*Math.PI)-.010*side*v-.018*r*Math.sin(a+.53)]
  },side<0,'ScarfTuck'+side,true)

  const cape=joint(chest,'Cape',[0,.354,-.004])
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
    const rx=.174+.350*spread+.078*Math.sin(v*Math.PI*1.58)+fold-inset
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
    return row<2||row>=rows-5||x<3||x>=columns-3
  }))
  cloth(cape,'mantle',...travelerPanels.mantle,(u,v)=>{
    const a=.52+(tau-1.04)*u, s=Math.sin(a),c=Math.cos(a)
    const stretch=Math.sin(v*Math.PI*.54), broad=s*s
    return [(.165+.225*stretch+.012*v*Math.sin(8*a))*s,
      .044+.100*broad*Math.sin(v*Math.PI*.96)-(.132+.061*broad+.030*(1-c))*v+.009*Math.sin(5*a)*v,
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

