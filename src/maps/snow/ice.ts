import * as T from 'three'
import { carved, indexed, turned } from '../shared/sculpt'
import { fractal, hash } from '../shared/terrain'

export function iceSpire(seed: number, hanging = false) {
  const geometry=turned([[.006,-.50],[.067,-.39],[.178,-.17],[.265,.06],[.352,.28],[.427,.447],[.413,.50]],11)
  const vertices=geometry.attributes.position
  for(let i=0;i<vertices.count;i++){
    const x=vertices.getX(i), y=vertices.getY(i), z=vertices.getZ(i)
    const a=Math.atan2(z,x), r=.80+.13*Math.sin(a*5)+.10*hash(i%12,seed)+(y+.5)*.09
    vertices.setXYZ(i,x*r-(.49-y)**2*.25,y,z*r+(y+.50)*.09)
  }
  if(!hanging)geometry.rotateZ(Math.PI+.19)
  geometry.computeVertexNormals()
  return carved(geometry,(_x,y)=>.07+Math.max(0,y)*.34)
}

export function splitBasalt(seed: number, coarse = false) {
  const profile = [[.80,-.48],[.94,-.34],[1.0,-.22],[.91,-.06],[.83,.035],[.80,.142],
    [.66,.233],[.54,.291],[.45,.371],[.29,.428],[.16,.481],[0,.485]]
  const corners=coarse?11:22, points:number[]=[], tex:number[]=[], faces:number[]=[]
  for(let row=0;row<profile.length;row++){
    const [width,y]=profile[row]
    for(let i=0;i<=corners;i++){
      const turn=i/corners*Math.PI*2, x=Math.cos(turn),z=Math.sin(turn)
      const erosion=fractal(x*5.7+seed+y*2.43,z*5.3-seed+y*.69)
      const fracture=Math.abs(Math.sin(turn*3+seed*.3+y*1.42))*.19
      const plate=1+fracture+(erosion-.49)*.23
      const radius=width*.465*plate
      points.push(x*radius+(y+.2)*.193,
        y+(erosion-.46)*(.063+.035*width)+Math.sin(turn*3+seed)*width*.051,
        z*radius-(y+.2)*.105)
      tex.push(i/corners,row/(profile.length-1))
      if(row>=profile.length-1||i>=corners)continue
      const k=row*(corners+1)+i,l=k+corners+1
      faces.push(k,l,k+1,k+1,l,l+1)
    }
  }
  return carved(indexed(points,tex,faces),(_x,y)=>.11+.31*(.47-y))
}

export function brazierBasket() {
  const bowl=turned([[.18,-.22],[.33,-.21],[.476,-.085],[.496,-.036],[.475,-.020],[.410,-.068],[.284,-.174],[.15,-.175]],16)
  return carved(bowl,(_x,y)=>Math.max(0,-y)*1.48+.21)
}
