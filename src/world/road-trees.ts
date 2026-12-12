import * as T from 'three'
import { random } from '../maps/shared/terrain'

type Point = [number,number,number]
type Stem = [number,number,number,number]
type Species = 'elm'|'maple'|'fir'
export interface TreeSite { x:number; y:number; z:number; scale:number }
const circle = Math.PI*2

// Paint a small cluster of leaves into a cutout. Overlapping sprays use the same
// alpha in the sun pass, so the flecks of sunlight line up with the foliage.
function sprayTexture(fir:boolean) {
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=512
  const ctx=canvas.getContext('2d')!, rng=random(fir?5411:4023)
  const pigment=(value:number)=>`rgb(${value},${value},${value})`
  function leaf(x:number,y:number,a:number,length:number,breadth:number,shade:number) {
    ctx.setTransform(Math.cos(a),Math.sin(a),-Math.sin(a),Math.cos(a),x,y)
    ctx.fillStyle=pigment(Math.round(shade))
    ctx.beginPath()
    ctx.moveTo(0,0)
    ctx.quadraticCurveTo(length*.48,-breadth,length,0)
    ctx.quadraticCurveTo(length*.45,breadth*1.38,0,0)
    ctx.fill()
  }
  // Broken, overlapping scallops. Group the light by twig, not by pixel.
  for(let i=0;i<46;i++){
    const a=i*2.4, radius=Math.sqrt(rng())
    const x=256+Math.cos(a)*radius*170,y=260+Math.sin(a)*radius*153
    const light=182+52*rng()
    const size=26+27*rng()
    leaf(x-size,y,-.11,size*2,size*1.34,light*.91)
    for(let j=0;j<84;j++) {
      const t=rng()*circle,d=Math.sqrt(rng())*size
      const px=x+d*Math.cos(t),py=y+d*Math.sin(t)*.85
      leaf(px,py,t*.88+.4*rng(),(fir?13:9)+rng()*19,(fir?3:7)+rng()*8,
        light+27*rng()-16*Math.sin(t))
    }
  }
  // Bark samples an opaque white patch, safely inset from mip bleed.
  ctx.resetTransform()
  ctx.fillStyle='#fff'
  ctx.fillRect(0,0,17,17)
  const texture=new T.CanvasTexture(canvas)
  texture.anisotropy=2
  return texture
}

const dyes={
  elm:[0x255344,0x609447,0xbcce64],
  maple:[0x721e22,0xd13b17,0xff9e38],
  fir:[0x1c3541,0x467181,0xe4f1f2],
}

// Geometry is generated once per growth habit. Every branch starts on a real
// trunk vertex and tapers through its fork to the heart of a leaf cluster.
export function treePattern(species:Species,variant:number) {
  const fir=species==='fir', red=species==='maple'
  const rng=random(5711+variant*283+(red?17:fir?37:0))
  const pos:number[]=[], normal:number[]=[], rgb:number[]=[], uv:number[]=[], flex:number[]=[], tris:number[]=[]
  const [shade,mid,light]=dyes[species].map(c=>new T.Color(c))
  const bark=new T.Color(fir?0x433939:red?0x53312b:0x5f4836)
  const v=new T.Vector3(), q=new T.Quaternion(), up=new T.Vector3(0,1,0),color=new T.Color()
  function vertex(x:number,y:number,z:number,n:T.Vector3,c:T.Color,u:number,w:number,bend:number) {
    pos.push(x,y,z);normal.push(n.x,n.y,n.z);rgb.push(c.r,c.g,c.b);uv.push(u,w);flex.push(bend)
  }
  function branch(points:Stem[],sides:number) {
    for(let i=0;i<points.length;i++) {
      const [x,y,z,r]=points[i],before=points[Math.max(0,i-1)],after=points[Math.min(points.length-1,i+1)]
      q.setFromUnitVectors(up,v.set(after[0]-before[0],after[1]-before[1],after[2]-before[2]).normalize())
      const first=pos.length/3
      for(let j=0;j<sides;j++) {
        const a=circle*j/sides
        v.set(Math.sin(a),0,Math.cos(a)).applyQuaternion(q)
        color.copy(bark).multiplyScalar((.70+.36*rng())*(y<.1?.66:1))
        vertex(x+v.x*r,y+v.y*r,z+v.z*r,v,color,.015,.985,0)
        if(i){
          const l=first+j,m=first+(j+1)%sides
          tris.push(l-sides,m-sides,m,l-sides,m,l)
        }
      }
    }
  }
  function crown(center:Point,r:number,h:number,angle:number,tone:number) {
    // Two draping fans, dark below and softer above, with eccentric tips.
    // Their radial normals do not change when the camera moves underneath.
    const [x,y,z]=center
    const spokes=7, slant=(rng()-.5)*.55
    for(let k=0;k<2;k++){
      const scale=k===0?1.16:1.04
      const first=pos.length/3
      const depth=fir?.78:.86
      const lift=k===0?.12:.61+.23*rng()
      const sx=Math.cos(angle),sz=Math.sin(angle)
      color.copy(mid).lerp(light,k===0?.04:fir?1:.48+.51*tone)
      vertex(x+r*slant*.53,y+h*lift,z,v.set(0,1,0),color,.5,.5,r*.062)
      const raised=k===1 && (!fir || r>.6)
      for(let j=0;j<spokes;j++){
        const a=(j+k*.5)*circle/spokes
        const u=Math.cos(a),w=Math.sin(a)
        const dx=sx*u-sz*w*depth, dz=sz*u+sx*w*depth
        const l=scale*r*(.81+.38*rng())
        const dy=(k===0?-.82:-.49)+.50*rng()+slant*dx-(fir?.65*u:0)
        const next=(j+1)%spokes
        if(raised){
          const m=.49+.17*rng()
          v.set(dx*.4,1,dz*.4).normalize()
          color.copy(mid).lerp(light,fir?.97:(.35+.51*tone)*(.68+.32*rng()))
          vertex(x+dx*l*m,y+h*(lift*.79+dy*.27+.14*rng()),z+dz*l*m,v,color,.5+.48*m*u,.5+.48*m*w,r*.082)
          const a=first+1+j*2,b=first+1+next*2
          tris.push(first,b,a,a,b,b+1,a,b+1,a+1)
        } else tris.push(first,first+1+next,first+1+j)
        v.set(dx*.67,k===0?.37:.8,dz*.67).normalize()
        color.copy(shade).lerp(mid,k===0?.23+.26*tone:.52+.41*tone)
        if(k===1)color.lerp(light,fir?.83:.10+.11*rng())
        vertex(x+dx*l,y+h*dy,z+dz*l,v,color,.50+.498*u,.50+.498*w,r*(.092+.026*u))
      }
    }
  }
  const height=(fir?4.55:red?4.15:3.45)*(.93+.05*variant)
  const lean=fir?.05:variant===1?-.52:variant===2?.38:.68
  const spine:Stem[]=[ [0,-.44,0,.206],[0,.08,0,.15],[.022,.24*height,-.02,.119],
    [lean*.26,.42*height,.07,.104],[lean*.36-.10,.56*height,.15,.082],
    [lean*.69,.74*height,.09,.058],[lean,height*.96,.04,.019] ]
  if(fir)for(const p of spine){p[0]*=.46;p[2]*=.27}
  branch(spine,8)
  for(let j=0;j<4;j++){
    const a=j*1.57+.49*rng(),x=Math.cos(a),z=Math.sin(a)
    branch([[0,.39,0,.097],[x*.21,.076,z*.21,.077],[x*.48,-.14,z*.47,.012]],4)
  }
  if(fir) {
    for(let i=0;i<18;i++){
      const t=i/18, a=i*2.4, dx=Math.cos(a),dz=Math.sin(a)
      const y=height*(.28+.68*t), reach=(1.11-.91*t)*(.8+.34*rng())
      const x=dx*reach,z=dz*reach
      branch([[0,y+.12,0,.042],[x*.57,y-.13,z*.57,.026],[x,y-.23,z,.007]],3)
      crown([x*.73,y-.072,z*.73],reach*.90,.43-.14*t,a,.54+.46*rng())
    }
    crown([0,height*.96,0],.29,.53,.0,.99)
  } else {
    for(let j=0;j<7;j++){
      const a=j*2.40+variant, t=j/7
      const dx=Math.cos(a),dz=Math.sin(a), start=spine[2+Math.floor(t*4)]
      const reach=(2.00-.93*t)*(.81+.31*rng())
      const x=dx*reach+lean*.42,z=dz*reach
      const y=height*(.48+.51*t)+.43*rng()
      const fork:Stem=[x*.63+start[0]*.37,y-.38,z*.63,.044]
      branch([[start[0],start[1],start[2],.076],[x*.28+start[0]*.72,y-.69,z*.27,.063],
        fork,[x-.09*dx,y-.17,z-.09*dz,.026],[x,y,z,.008]],5)
      const spread=.87+.37*rng()
      crown([x,y,z],spread,(red?.68:.58)*spread,a,.31+.68*t)
      const forkX=fork[0]+dx*.22+dz*.64, forkZ=fork[2]+dz*.22-dx*.64
      branch([fork,[forkX,y-.19,forkZ,.015],[forkX+.08*dx,y+.02,forkZ,.003]],3)
      crown([forkX,y-.07,forkZ],.72,.48,a+.6,.25+.56*t)
    }
    crown([lean,height,.04],1.02,.66,.3,.96)
  }
  const geometry=new T.BufferGeometry()
  for(const [name,data,dim] of [['position',pos,3],['color',rgb,3],['normal',normal,3],['uv',uv,2],['flex',flex,1]] as const)
    geometry.setAttribute(name,new T.Float32BufferAttribute(data,dim))
  geometry.setIndex(tris)
  return geometry
}

export class RoadTrees {
  private sheets=[sprayTexture(false),sprayTexture(true)]
  private materials=this.sheets.map(map=>new T.MeshLambertMaterial({
    map,vertexColors:true,alphaTest:.43,side:T.DoubleSide,
  }))
  private depths=this.sheets.map(map=>new T.MeshDepthMaterial({
    map,alphaTest:.43,side:T.DoubleSide,depthPacking:T.RGBADepthPacking,
  }))
  private batches:T.InstancedMesh[]=[]
  constructor(wind:{value:number}) {
    for(const mat of [...this.materials,...this.depths]){
      mat.onBeforeCompile=shader=>{
        shader.uniforms.breeze=wind
        shader.vertexShader='uniform float breeze; attribute float flex;\n'+shader.vertexShader.replace(
          '#include <begin_vertex>',`#include <begin_vertex>
          vec3 point = (instanceMatrix*vec4(position,1.)).xyz;
          float gust = sin(breeze*1.48 + point.z*.48 + point.x*.34);
          float flutter = sin(breeze*3.21 + point.y*2.6 + point.x*1.2);
          transformed.x += flex*(gust*.63+flutter*.18);
          transformed.y += flex*.19*flutter;`)
        shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_begin>',
          '#include <normal_fragment_begin>\nnormal *= faceDirection;')
      }
    }
  }
  grow(group:T.Group,stage:number,sites:TreeSite[]){
    const type:Species=stage===3?'fir':stage===1?'maple':'elm', sheet=Number(type==='fir')
    const rng=random(417+stage),transform=new T.Object3D(),tint=new T.Color()
    for(let variant=0;variant<3;variant++){
      const stand=sites.filter((_,i)=>i%3===variant)
      if(!stand.length)continue
      const trees=new T.InstancedMesh(treePattern(type,variant),this.materials[sheet],stand.length)
      trees.name=type+'-'+variant
      trees.customDepthMaterial=this.depths[sheet]
      stand.forEach(({x,y,z,scale},i)=>{
        transform.position.set(x,y,z)
        transform.rotation.y=rng()*circle
        transform.scale.set(scale,scale*(.83+rng()*.29),scale)
        transform.updateMatrix()
        trees.setMatrixAt(i,transform.matrix)
        tint.setRGB(.75+.53*rng(),.76+.35*rng(),.8+.25*rng())
        if(type==='fir')tint.setRGB(.84,.95,1)
        trees.setColorAt(i,tint)
      })
      trees.castShadow=true
      group.add(trees)
      this.batches.push(trees)
    }
  }
  dispose(){
    for(const mesh of this.batches){mesh.geometry.dispose();mesh.dispose()}
    for(const asset of [...this.sheets,...this.materials,...this.depths])asset.dispose()
  }
}
