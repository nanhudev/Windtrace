import * as T from 'three'
import {random,noise} from '../maps/shared/terrain'
import {roadHeight,roadX,stride} from './road-profile'

const palette=[
  [0x688339,0xd8e97a,0xfff5b5],[0x923219,0xea8d39,0xfabe54],
  [0xa97242,0xffcc72,0xf2ce94],[0x7195b4,0xe9fcff,0xfefeff],[0x352932,0x935446,0xf98137],
]

// A strip of wind-combed seed heads follows the path. On the high pass and
// in the ruins it thins into clusters of frost and burnt stalks.
export function roadside(stage:number,time:{value:number}) {
  const rng=random(4401+stage),[base,tip,bloom]=palette[stage].map(n=>new T.Color(n))
  const count=[13500,8500,1450,2300,2800][stage]
  const geometry=new T.BufferGeometry(),n=count*9
  const positions=new Float32Array(n*3),colors=new Float32Array(n*3),bend=new Float32Array(n)
  const low=new T.Color(),high=new T.Color()
  let index=0
  function point(x:number,y:number,z:number,c:T.Color,w:number) {
    positions[3*index]=x;positions[3*index+1]=y;positions[3*index+2]=z
    c.toArray(colors,3*index)
    bend[index++]=w
  }
  for(let i=0;i<count;i++) {
    const z=-stage*stride-rng()*(stride+(stage===0?22:0))+(stage===0?22:0)
    const x=roadX(z)+(i%2?1:-1)*(1.8+noise(z*.25,stage)+24*rng()**1.75)
    const y=roadHeight(x,z)-.036
    const patch=noise(x*.4,z*.25),flower=patch>.6 && rng()<.15
    const h=(.09+patch*.26)*(.6+rng()*.95)*(stage===3?.66:1)
    low.copy(base).multiplyScalar(.65+.42*patch)
    high.copy(flower?bloom:tip).multiplyScalar(.62+.68*rng())
    for(let k=0;k<3;k++) {
      const a=2.1*k+z,dx=Math.cos(a),dz=Math.sin(a)
      const width=.024+.024*patch,rise=h*(.65+.6*rng())
      point(x+.046*dx-dz*width,y,z+.046*dz+dx*width,low,0)
      point(x+.046*dx+dz*width,y,z+.046*dz-dx*width,low,0)
      point(x+dx*.12+rise*.2,y+rise,z+dz*.12,high,rise)
    }
  }
  geometry.setAttribute('position',new T.BufferAttribute(positions,3))
  geometry.setAttribute('color',new T.BufferAttribute(colors,3))
  geometry.setAttribute('bend',new T.BufferAttribute(bend,1))
  const mat=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide})
  mat.onBeforeCompile=shader=>{
    shader.uniforms.windTime=time
    shader.vertexShader='attribute float bend;uniform float windTime;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`#include <begin_vertex>
      transformed.x+=bend*(.20*sin(windTime*2.6+position.z*.63+position.x*.27)+.09*sin(windTime*4.3+position.z*1.8));`)
  }
  return new T.Mesh(geometry,mat)
}
