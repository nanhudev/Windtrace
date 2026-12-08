import * as T from 'three'
import { ASH_WALLS } from './ruins'

// A site plan in metres. Only the heavy masonry leaves a settlement stain in
// the old river mud. The loose diagonal scours are metres-long former channels.
export function groundMarks() {
  const width = 1120, span = 280
  const sheet = document.createElement('canvas')
  sheet.width = sheet.height = width
  const c = sheet.getContext('2d')!
  c.scale(width / span, width / span)
  c.translate(span / 2, span / 2)
  c.fillStyle = 'white'
  c.fillRect(-140, -140, span, span)
  function deposit(x: number, z: number, rx: number, rz: number, yaw: number, strength: number) {
    c.save()
    c.translate(x, z)
    c.rotate(-yaw)
    c.scale(rx, rz)
    const shade = c.createRadialGradient(0, 0, .10, 0, 0, 1)
    shade.addColorStop(0, `rgba(0,0,0,${strength})`)
    shade.addColorStop(.58, `rgba(0,0,0,${strength*.76})`)
    shade.addColorStop(.82, `rgba(0,0,0,${strength*.28})`)
    shade.addColorStop(1, 'rgba(0,0,0,0)')
    c.fillStyle = shade
    c.fillRect(-1,-1,2,2)
    c.restore()
  }
  for (let i=-3; i<=3; i++) {
    const x=i*16, z=47+x*.31
    deposit(x,z,6.8,10,0,.80)
    deposit(x-1.0,z+2.4,8,12.5,.43,.20)
  }
  for (const [x,z,w,,yaw] of ASH_WALLS) {
    deposit(x,z, w*.65,3.25,yaw,.84)
    deposit(x+.6,z+1.2,w*.71,4.75,yaw,.20)
  }
  // Pairs of dark lips and exposed chalk give each cut a direction. Open ends
  // run into existing paving joins or silt. There is no repeating crack tile.
  type Line = readonly (readonly [number,number])[]
  function fracture(line: Line, weight: number) {
    function stroke(dx:number, dz:number, lineWidth:number, color:string) {
      c.beginPath()
      line.forEach(([x,z], i) => i ? c.lineTo(x+dx,z+dz) : c.moveTo(x+dx,z+dz))
      c.strokeStyle=color
      c.lineWidth=lineWidth
      c.lineCap='butt'
      c.lineJoin='bevel'
      c.stroke()
    }
    stroke(.15,.10,weight*2.1,'rgba(96,96,96,.23)')
    stroke(0,0,weight,'rgba(42,42,42,.75)')
  }
  fracture([[-27.8,111],[-23.8,107.3],[-23.2,106.4],[-20.9,104.8],[-21.1,103.9],
    [-18.5,101.8],[-18.3,101.1],[-14.1,97.8],[-11.6,97.1],[-9.8,95.7]],.13)
  fracture([[-21,104.7],[-20.4,106.1],[-17.8,106.5],[-16.4,107.9]],.075)
  fracture([[10,41],[7.2,38.8],[6.4,37.2],[4.6,36.7],[2.9,34.1],[.4,32.9]],.09)
  fracture([[-14.1,2.7],[-12.3,3.6],[-11,3.4],[-8,4.9],[-6.8,4.9],[-4.3,7.1]],.10)
  fracture([[16.8,-59.6],[14.3,-60.4],[12.6,-62.1],[9.7,-62.9],[8.8,-64.1],[6,-64.7]],.12)
  fracture([[6.4,-75.1],[5.4,-73.7],[3.7,-73],[3.2,-71.4],[1.1,-70.1]],.10)
  const tex=new T.CanvasTexture(sheet)
  tex.name='Quarried ground / foundation settlement and shear'
  tex.flipY=false
  tex.anisotropy=4
  return tex
}
