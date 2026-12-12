import * as T from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { TUNE } from '../core/config'
import { mountMap } from '../maps/mount'
import type { WorldMapModule, Waypoint } from '../maps/types'
import { hash, noise, random, smooth } from '../maps/shared/terrain'
import { stride, roadX, blendAt, roadHeight } from './road-profile'
import { roadside } from './roadside'

// Meadow, red forest, sand sea, ice pass and the town below the ash cloud.
const sky = [0x82b7ca,0xdf9a68,0xffc887,0xb6d1e3,0x9d8785].map(c=>new T.Color(c))
const grass=[0x8cb455,0xa3592c,0xd79d57,0xcee3e9,0x514850].map(c=>new T.Color(c))
const path=[0xc7ac73,0x9d7656,0xe6b36a,0x91b4c9,0x867369].map(c=>new T.Color(c))
const crown=[0x344f30,0xa6240d,0xb57343,0x294550,0x403a40]
const tint=(colors:T.Color[],f:number,out:T.Color)=>out.copy(colors[Math.floor(f)]).lerp(colors[Math.ceil(f)],f%1)
const origin:Waypoint={id:'road',name:'风息草原',at:[0,roadHeight(0,0),0],look:[-2,-25]}

function landscape(scene:T.Scene,world:RAPIER.World) {
  // Keep one shared height function for the scene, the solver and AI. Tiles
  // share the exact outer rows, including normals and their ground colours.
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.93})
  // Sample in world space so trails, striations and drifts continue across tiles.
  material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 contour;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\ncontour=position;')
    shader.fragmentShader='varying vec3 contour;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec2 st=contour.xz;
      float band=sin(st.x*2.+st.y*.7+sin(st.y*1.5));
      float dune=1.-smoothstep(54.,103.,abs(contour.z+430.));
      float drift=.5+.5*sin(st.x*6.+st.y*14.+2.8*band+1.6*sin(st.y*.8));
      float gravel=sin(st.x*17.-st.y)*cos(st.y*14.+st.x*5.);
      float nearby=1.-smoothstep(9.,36.,length(cameraPosition-contour));
      diffuseColor.rgb*=1.+.031*band+nearby*(.038*gravel+(.022+.119*dune)*(drift-.52));`)
  }
  const c=new T.Color(), sand=new T.Color()
  const n=new T.Vector3()
  for (let k=-1;k<11;k++) {
    const mesh=new T.PlaneGeometry(168,86,140,86).rotateX(-Math.PI/2).translate(0,0,-k*86-43)
    const {position,normal}=mesh.attributes
    const colors=new Float32Array(position.count*3)
    for (let i=0;i<position.count;i++) {
      const x=position.getX(i),z=position.getZ(i),y=roadHeight(x,z),f=blendAt(z)
      const d=Math.abs(x-roadX(z))
      position.setY(i,y)
      n.set(roadHeight(x-.5,z)-roadHeight(x+.5,z),1,roadHeight(x,z-.5)-roadHeight(x,z+.5)).normalize()
      normal.setXYZ(i,n.x,n.y,n.z)
      const fleck=noise(x*.48,z*.48), tone=noise(x*.09,z*.09)
      const lane=1-smooth(1.3+tone,3.2+1.4*fleck,d)
      tint(grass,f,c).lerp(tint(path,f,sand),lane).multiplyScalar(.66+.36*tone+.17*fleck)
      c.multiplyScalar(1-.3*smooth(11,40,d))
      c.toArray(colors,i*3)
    }
    mesh.setAttribute('color',new T.BufferAttribute(colors,3))
    const sheet=new T.Mesh(mesh,material)
    sheet.receiveShadow=true
    scene.add(sheet)
    world.createCollider(RAPIER.ColliderDesc.trimesh(position.array as Float32Array,new Uint32Array(mesh.index!.array)))
  }
  for(const x of [-71,71])world.createCollider(RAPIER.ColliderDesc.cuboid(1,180,500).setTranslation(x,0,-428))
  for(const z of [47,-912])world.createCollider(RAPIER.ColliderDesc.cuboid(85,180,1).setTranslation(0,0,z))
}

// Each biome is built in its own group to cull distant scenery as a unit.
function province(stage:number,world:RAPIER.World) {
  const root=new T.Group(), rng=random(9517+stage*123)
  const clay=new T.MeshStandardMaterial({roughness:.89,flatShading:true})
  const brush=new T.Object3D()
  const chunks=new Map<T.BufferGeometry,Array<[T.Matrix4,T.Color]>>()
  const box=new T.BoxGeometry(),rock=new T.DodecahedronGeometry(1,0), trunk=new T.CylinderGeometry(.29,.55,1,7)
  const spire=new T.ConeGeometry(1,1,8), slab=new T.CylinderGeometry(.86,1,1,7)
  function add(g:T.BufferGeometry,x:number,y:number,z:number,w:number,h:number,d:number,c:number,yaw=0,tilt=0) {
    brush.position.set(x,y,z);brush.rotation.set(0,yaw,tilt);brush.scale.set(w,h,d);brush.updateMatrix()
    if(!chunks.has(g))chunks.set(g,[])
    chunks.get(g)!.push([brush.matrix.clone(),new T.Color(c).multiplyScalar(.78+.32*rng())])
  }
  const south=-stage*stride
  const solid=(x:number,y:number,z:number,r:number,h:number)=>
    world.createCollider(RAPIER.ColliderDesc.cylinder(h/2,r).setTranslation(x,y+h/2,z))
  for(let i=0;i<185;i++) {
    const z=south-rng()*stride,side=i%2?1:-1
    const x=roadX(z)+side*(13+rng()*49),y=roadHeight(x,z)
    const scale=1+rng()*2.3
    if (i%7===0) {
      add(rock,x,y-.42,z,scale*1.35,scale,scale,stage===3?0xb6cbcf:0x645d51,i)
      solid(x,y,z,scale*.86,scale*.6)
    } else if (stage===2) {
      const h=scale*(2+4*rng())
      if (i%3===0) for(let j=0;j<4;j++)
        add(slab,x,y+h*(j*.23+.05),z,scale*(1.5-.12*j),.27*h,scale*1.7,j%2?0xa65728:0xbd7036,i*.37)
      else continue
      solid(x,y,z,scale*1.27,h*.75)
    } else if(stage===4) {
      const h=2+scale*1.9
      add(box,x,y+h*.32,z,scale*1.13,h,scale,0x42373b,i,.12*rng())
      add(box,x,y+h*.83,z,scale*1.31,.24,scale*1.17,0x29232a,i)
      solid(x,y,z,scale*.57,h*.81)
    } else {
      const h=scale*(stage===1?4.4:3.15)
      add(trunk,x,y+.4*h,z,.24*scale,h,.24*scale,0x43342b,i)
      solid(x,y,z,.14*scale,h*.81)
      for(let j=0;j<4;j++) {
        if(stage===3) {
          const r=scale*(1.07-.178*j),snow=0.035+.074*hash(i,j)
          add(spire,x,y+h*(.42+.17*j),z,r,h*.52,r,crown[stage],i)
          add(spire,x,y+h*(.42+.17*j+snow),z,r*.95,h*.45,r*.95,0xd9e8ee,i)
        } else {
          const leaf=stage===1?(j===2?0xef6413:i%3?0xbe2b0f:0x66441b):(i%3?0x4f752c:0x6b8b44)
          const phase=j*2.2+i, spread=scale*(1.48-j*.31)
          const px=x+spread*Math.sin(phase),pz=z+spread*Math.cos(phase)
          const py=y+h*(.64+.104*j)
          add(trunk,(px+x)/2,py-.55*scale,(pz+z)/2,.12*scale,Math.hypot(spread,1.1*scale),.14*scale,
            0x4c352b,phase-Math.PI/2,-Math.atan2(spread,1.1*scale))
          add(rock,px,py,pz,1.49*scale,.57*scale,1.26*scale,leaf,j)
          add(rock,px,py+.32*scale,pz,1.22*scale,.36*scale,1.08*scale,stage===1?0xdb5822:0x91ac4b,j+.12)
        }
      }
    }
  }
  for(let i=0;i<38;i++){
    const z=south-rng()*stride, x=(i%2?1:-1)*(52+rng()*33),y=roadHeight(x,z)
    add(rock,x,y,z,12+rng()*18,18+rng()*49,16+rng()*11,stage===3?0x9cb2c0:0x514f4b,i)
  }
  // Each province has a different landmark visible on approach to its arena.
  if(stage===1||stage===4) {
    const z=south-158,x=roadX(z)+(stage===1?19:-19),y=roadHeight(x,z)
    const tiers=stage===1 ? 4:6, ink=stage===1 ? 0x442832:0x292636
    const tile=stage===1 ? 0x913424:0x61404b
    for(let k=0;k<tiers;k++){
      const r=8-.7*k, floor=y+4.6*k
      add(box,x,floor+1.6,z,1.38*r,5.6,1.38*r,tile)
      add(box,x,floor+3.35,z,r*2,.32,r*2,ink)
      add(spire,x,floor+4.95,z,r*1.48,3.26,r*1.48,ink,Math.PI/8)
      for(const sign of [-1,1]) {
        add(box,x+sign*r,floor+3.53,z,r*.32,.38,r*2.13,ink,0,.24*sign)
        for(let j=-2;j<=2;j++)add(box,x+j*r*.24,floor+2.08,z+sign*r*.696,.9,1.53,.22,
          stage===1?0xefad63:0xc85429)
      }
    }
    add(spire,x,y+tiers*4.6+3.15,z,.56,7,.56,0xa7763f)
    world.createCollider(RAPIER.ColliderDesc.cuboid(5.53,15,5.53).setTranslation(x,y+14,z))
  }
  if(stage===0) for(let k=0;k<3;k++) {
    const z=south-147-k*3,x=roadX(z)+(k%2?-1:1)*(14+k*7),y=roadHeight(x,z)
    const h=19-k*3
    add(slab,x,y+h*.42,z,3,h,3,0x776e5c,k)
    for(const t of [.24,.60,.85,.93])add(slab,x,y+h*t,z,3.32,.71,3.32,0xbfae87,k)
    add(rock,x-1.13,y+h*.93,z,2.1,2.45,2.4,0x796f5f,k)
    solid(x,y,z,2.74,h)
  }
  // The road passes through the structures. Keep at least ten metres open at the centre.
  for(let j=0;j<5;j++) {
    const z=south-13-j*33,x=roadX(z),y=roadHeight(x,z)
    if(stage===1) {
      for(const side of [-1,1]) {
        const px=x+side*6,py=roadHeight(px,z)
        add(box,px,py+3.64,z,.6,8.6,.6,0xad210d)
        solid(px,py,z,.36,8)
        add(box,px,py+.84,z,.76,1.8,.76,0x252930)
        add(box,x+side*7.75,y+8.41,z,2.8,.42,1.44,0x2d2629,0,side*.16)
      }
      add(box,x,y+6.62,z,14,.32,.37,0xa0250d)
      add(box,x,y+7.8,z,16,.65,.91,0xa0250d)
      add(box,x,y+8.18,z,13.4,.47,1.46,0x33252a)
      add(box,x,y+7.19,z,1.08,1.56,.52,0x64421e)
    }
    if(stage===2||stage===4) {
      const color=stage===2?0xd49255:0x645962
      const h=stage===2?10:14
      for(const side of [-1,1]) {
        const px=x+side*8
        solid(px,roadHeight(px,z),z,1.5,h)
        add(box,px,y+h*.38,z,3,h*1.26,3.4,color)
        for(let k=0;k<6;k++) {
          const a=side*(5.5-k)*Math.PI/12
          // Broken arches stop at the first missing stone on either side.
          if(stage===4 && k>=2+(j+(side>0?2:0))%4) break
          add(box,x+7.35*Math.sin(a),y+h+7.35*Math.cos(a),z,1.96,1.7,3.2,color,0,-a)
        }
      }
    }
    if(stage===3) for(const side of [-1,1]) {
      for(let q=0;q<4;q++) {
        const px=x+side*(18+q*3),pz=z+q*2.5
        const h=12+22*hash(q,j)
        add(spire,px,roadHeight(px,pz)+h*.29,pz,3.4,h,4.2,0x93c3d7,j,side*(.07+.11*q))
      }
    }
    if(stage===0) for(const side of [-1,1]) {
      const px=x+side*15,py=roadHeight(px,z)
      add(slab,px,py+2,z,1.24,5,1.24,0x857c67,j)
      add(box,px,py+4.63,z,2.66,.48,2.66,0x625948,j)
      solid(px,py,z,1.14,4.8)
    }
  }
  for(const [geo,batch] of chunks) {
    const mesh=new T.InstancedMesh(geo,clay,batch.length)
    batch.forEach(([matrix,color],i)=>{mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,color)})
    mesh.receiveShadow=true;mesh.castShadow=true
    root.add(mesh)
  }
  return root
}

function createRoad():WorldMapModule {
  const bands:T.Group[]=[]
  const skyColor=new T.Color(),haze=new T.Color(0xffeaca),wind={value:0}
  const fog=new T.FogExp2(0xd7dbc5,.009)
  const sun=new T.DirectionalLight(0xffe8c1,2.65),hemi=new T.HemisphereLight(0xd8eeff,0xd4a883,1.26)
  const disk=new T.Mesh(new T.SphereGeometry(243,40,22),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,
    uniforms:{zenith:{value:skyColor}},
    vertexShader:`varying vec3 ray;void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 ray; uniform vec3 zenith;
    void main(){
      vec3 d=normalize(ray);
      float spec=dot(d,normalize(vec3(-.48,.32,-1.)));
      float veil=.5+.5*sin(21.*d.y+2.*sin(d.x*7.)+1.7*sin(d.z*9.));
      vec3 rgb=mix(zenith*1.36+vec3(.39,.29,.18),zenith*.56,smoothstep(-.1,.63,d.y));
      rgb+=vec3(.15,.115,.102)*pow(veil,6.)*smoothstep(.02,.25,d.y);
      rgb+=vec3(1.,.69,.36)*(.73*pow(max(0.,spec),23.)+4.*smoothstep(.9978,.9981,spec));
      gl_FragColor=vec4(rgb,1.);
    }`,
  }))
  const particles=new T.BufferGeometry()
  const speeds=new Float32Array(480)
  const pos=new T.Float32BufferAttribute(new Float32Array(speeds.length*3),3)
  particles.setAttribute('position',pos)
  const dust=new T.Points(particles,new T.PointsMaterial({size:.049,color:0xffe5a6,transparent:true,opacity:.72,depthWrite:false}))
  dust.frustumCulled=false
  for(let i=0;i<speeds.length;i++)speeds[i]=hash(i,7)
  return {
    id:'road',name:'五境古道',size:1960,height:roadHeight,getSpawn:()=>origin,getWaypoints:()=>[origin],
    build(scene,renderer,world){
      landscape(scene,world)
      scene.fog=fog
      sun.castShadow=true
      sun.shadow.mapSize.set(1536,1536)
      Object.assign(sun.shadow.camera,{left:-26,right:26,top:26,bottom:-26,near:1,far:140})
      sun.shadow.normalBias=.038
      sun.shadow.bias=-.00015
      sun.shadow.camera.updateProjectionMatrix()
      renderer.shadowMap.enabled=true
      scene.add(sun,sun.target,hemi,disk,dust)
      for(let s=0;s<5;s++){
        const biome=province(s,world)
        biome.add(roadside(s,wind))
        bands.push(biome)
        scene.add(biome)
      }
    },
    update(_,t,p){
      const f=blendAt(p.z)
      tint(sky,f,skyColor)
      wind.value=t
      fog.color.copy(skyColor).lerp(haze,.34)
      disk.position.copy(p)
      sun.position.set(p.x-40,p.y+48,p.z+19)
      sun.target.position.copy(p)
      for(let j=0;j<bands.length;j++) bands[j].visible=Math.abs(p.z+(j+.5)*stride)<stride*1.46
      const snowy=Math.max(0,1-Math.abs(f-3)), ash=smooth(3,4,f)
      sun.intensity=2.54-.62*snowy-1.11*ash
      hemi.intensity=1.16+.24*snowy-.31*ash
      dust.material.color.setHex(snowy>.55?0xe8f6ff:f>3.6?0xff9d55:f>.7&&f<1.6?0xff9d34:0xffe9ae)
      dust.material.size=.041+.042*snowy
      const fall=1.4+2.25*snowy
      for(let i=0;i<speeds.length;i++) {
        const h=speeds[i]
        const x=p.x+((i*4.139+t*(.63+h))%38)-19,z=p.z+(h-.65)*36
        const y=p.y+((i*7.3+15000-t*(fall*.37+h))%15)-3
        pos.setXYZ(i,x,y,z)
      }
      pos.needsUpdate=true
    },
    dispose(){particles.dispose();sun.shadow.dispose()},
  }
}
export function buildRoad(renderer:T.WebGLRenderer,scene:T.Scene) {
  return mountMap(createRoad,renderer,scene,TUNE.move.gravity)
}
