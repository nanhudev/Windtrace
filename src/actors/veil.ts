import { Bone, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three'
import type { EnemyKind } from './enemy'
import type { Point } from './sculpt-surface'

// Each mask is one indexed mesh. Creased strips carry the face relief,
// silhouette and rim colour without image maps or separately drawn trim.
export function veil(head:Bone,kind:EnemyKind,province:number,metal:number,base:number) {
  const position:number[]=[], color:number[]=[], indices:number[]=[]
  const c=new Color()
  function sheet(cols:number, rows:number, sample:(u:number,v:number)=>Point, dye:(u:number,v:number)=>number) {
    const start=position.length/3
    for(let j=0;j<=rows;j++) for(let i=0;i<=cols;i++){
      const u=i/cols,v=j/rows
      position.push(...sample(u,v))
      c.setHex(dye(u,v)).multiplyScalar(.75+.25*v)
      color.push(c.r,c.g,c.b)
      if(i && j) {
        const d=start+j*(cols+1)+i,a=d-cols-2
        indices.push(a,a+1,d,a,d,d-1)
      }
    }
  }
  const tau=2*Math.PI
  if(kind==='beast'){
    // Swept ears, high orbital arches and a split ivory muzzle.
    for(const side of [-1,1]){
      sheet(12,8,(u,v)=>{
        const a=u*tau,s=(1-v)**.72
        return [side*(.116+.157*v+.08*s*Math.cos(a)),.147+.295*v+.05*Math.sin(v*Math.PI),
          .194-.27*v+.078*s*Math.sin(a)]
      },u=>u>.19 && u<.36 ? 0x345b65:metal)
      sheet(8,12,(u,v)=>[side*(.012+(.195-.12*v)*u),.21-.201*v-.113*u+.052*Math.sin(v*Math.PI),
        .22+.381*v-.053*u],(u,v)=>v>.92?base:u<.14?0xb3d7cd:metal)
      // A fan of individually swept mane locks turning down the neck.
      for(let j=0;j<5;j++) sheet(7,7,(u,v)=>{
        const k=j/4
        return [side*(.105+.099*k+.117*v+.054*Math.sin(Math.PI*u)),.215-.284*k+.105*v-.13*v*v+.162*u*(1-v),
          .10-(.61-.27*k)*v-.12*k-.066*u]
      },(u,v)=>v>.84?0x65a89c:u<.4?0x235460:base)
    }
  }else{
    const stone=kind==='guardian',wander=kind==='roamer',spirit=kind==='wisp'
    const breadth=stone?.198:wander?.142:spirit?.128:.157
    const eye=stone?.119:kind==='duelist'?.161:.132
    const front=stone?.171:spirit?.177:wander?.184:.201
    for(const side of [-1,1]){
      // Two ceramic planes under a folded brow, parted along a narrow sight line.
      for(const top of [false,true]) sheet(10,7,(u,v)=>{
        const drop=top ? .112*v : -.126*v*(1-.34*u)
        return [side*breadth*u*(1-.24*v),eye+.014-.018*u+(top?.022:-.011)+drop+.044*u*u*v,
          front+.017-.108*u*u+.024*(1-u)**4-.056*v]
      },(u,v)=>u<.1 || v>.94 ? 0xcba970 : stone && u>.68 ? base:metal)
      if(stone || kind==='duelist' && province!==1){
        const height=stone?.205:[.18,.285,.146,.33,.373][province]??.18
        sheet(14,10,(u,v)=>{
          const a=u*tau
          const taper=stone?1-.38*v:1-v**1.42
          return [side*(breadth*.79+(.075+.018*province)*Math.sin(1.96*v)+.057*taper*Math.cos(a)),
            eye+.041+height*v,.085-.163*v**2+.078*taper*Math.sin(a)]
        },(u,v)=>v>.84||u<.13 ? 0xd7b479:stone?0x475958:metal)
      }
    }
    if(wander || spirit || province===1){
      const width=wander?.422:spirit?.31:.396
      sheet(48,12,(u,v)=>{
        const a=tau*u,r=.011+width*v
        return [r*Math.cos(a),.436-.191*v**.76+.045*Math.sin(a)*v+.011*Math.cos(3*a)*v*v,r*Math.sin(a)-.016]
      },(u,v)=>v>.914?0xd9b576:v>.831?base:spirit?0x4b928b:
        province===1?0x9c302c:Math.round(u*48)%4===0?0xb99358:0x826545)
    }else if(province===4){
      sheet(56,4,(u,v)=>{
        const a=tau*u,r=.321+.036*v+.024*Math.cos(8*a)*v
        return [r*Math.cos(a),.212+r*Math.sin(a),-.12-.025*Math.sin(v*Math.PI)]
      },(_,v)=>v>.6?0xd5aa6c:base)
    }
  }
  const geo=new BufferGeometry()
  geo.setAttribute('position',new Float32BufferAttribute(position,3))
  geo.setAttribute('color',new Float32BufferAttribute(color,3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  const mask=new Mesh(geo,new MeshStandardMaterial({side:DoubleSide,vertexColors:true,
    roughness:kind==='guardian'?.88:.53,metalness:kind==='duelist'?.46:.09}))
  mask.name='Veil'
  head.add(mask)
}
