import * as T from 'three'
import {rng,clamp} from '../core/config'
import {height,track} from './terrain'
import {surface} from './scenery'
type P=[number,number,number]
type GrassData={positions:number[];colors:number[];bend:number[];uv:number[]}
export class Meadow{
 time={value:0};player={value:new T.Vector3()};speed={value:0}
 constructor(scene:T.Scene){const random=rng(61209),tiles=new Map<number,GrassData>(),pal=['#72964e','#7da75a','#a5ac68','#a6bc72','#5d8d59','#669960'].map(c=>new T.Color(c)),blossoms=['#e9dda8','#fff0c3','#d38f49','#c85935'].map(c=>new T.Color(c))
  const mat=surface('grass',.95);mat.normalScale.set(.07,.07)
  mat.onBeforeCompile=sh=>{sh.fragmentShader=sh.fragmentShader.replace('#include <normal_fragment_begin>',T.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0','1.0'));sh.uniforms.windTime=this.time;sh.uniforms.traveler=this.player;sh.uniforms.runSpeed=this.speed
   sh.vertexShader='attribute float bend; uniform float windTime; uniform float runSpeed; uniform vec3 traveler;\n'+sh.vertexShader;sh.vertexShader=sh.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
   float gust=sin(position.x*.32+position.z*.19+windTime*1.79)+.52*sin(position.z*.57-windTime*2.22);vec2 away=position.xz-traveler.xz;float foot=1.-smoothstep(.08,1.5,length(away));
   transformed.xz+=bend*bend*(vec2(.082,.041)*gust+normalize(away+vec2(.001))*foot*(.12+.021*runSpeed)); transformed.y-=bend*bend*foot*.065;`)}
  const tri=(g:GrassData,p:P[],colors:T.Color[],b:number[])=>{for(let i=0;i<3;i++){g.positions.push(...p[i]);g.colors.push(colors[i].r,colors[i].g,colors[i].b);g.bend.push(b[i]);g.uv.push(p[i][0]*.4,p[i][2]*.4+p[i][1]*.14)}}
  const root=new T.Color(),tip=new T.Color(),middle=new T.Color(),petal=new T.Color()
  for(let i=0;i<29500;i++){const size=i<18000?69:169,x=(random()-.5)*size,z=(random()-.5)*size,t=track(x,z),edge=clamp((t-1.25)/1.7,0,1);if(random()>edge*.96+.018)continue
   const key=Math.floor((x+90)/22.5)+8*Math.floor((z+90)/22.5);if(!tiles.has(key))tiles.set(key,{positions:[],colors:[],bend:[],uv:[]});const g=tiles.get(key)!,y=height(x,z)-.03
   const c=pal[(Math.floor((Math.sin(z*.14+x*.11)+1)*1.0)+Math.floor(random()*5))%pal.length],h=(.16+random()*.26)*(.45+.55*edge),flowers=Math.sin(x*.79+z*.29)*Math.cos(z*.68)>.1&&random()<.19
   root.copy(c).multiplyScalar(.68);middle.copy(c).multiplyScalar(.99);tip.copy(c).lerp(new T.Color('#dbcc77'),.16+random()*.22)
   for(let j=0;j<4;j++){const a=random()*6.283,dx=Math.cos(a)*(.055+random()*.10),dz=Math.sin(a)*(.055+random()*.10),wid=.021+random()*.034,hh=h*(.62+random()*.64),ox=x+dx,oz=z+dz,bx=Math.sin(a)*wid,bz=-Math.cos(a)*wid
    const p0:P=[ox-bx,y,oz-bz],p1:P=[ox+bx,y,oz+bz],p2:P=[ox+dx*.57+bx*.36,y+hh*.58,oz+dz*.57+bz*.36],p3:P=[ox+dx*1.68+.074,y+hh,oz+dz*1.74+.023];tri(g,[p0,p1,p2],[root,root,middle],[0,0,.62]);tri(g,[p0,p2,p3],[root,middle,tip],[0,.62,1])}
   if(flowers){const chosen=blossoms[(random()<.73?(random()<.6?0:1):(random()<.70?2:3))];for(let n=0;n<2;n++){const xx=x+(random()-.5)*.26,zz=z+(random()-.5)*.24,hh=h*(1.1+random()*.6),size=.038+random()*.039
    tri(g,[[xx-.01,y,zz],[xx+.01,y,zz],[xx+.047,y+hh,zz]],[root,middle,middle],[0,0,1]);for(let j=0;j<4;j++){const a=j*1.57+.2,ax=Math.cos(a)*size,az=Math.sin(a)*size;petal.copy(chosen).multiplyScalar(j%2?.92:1.1);tri(g,[[xx+.047,y+hh,zz],[xx+.047+ax-az*.65,y+hh+.025,zz+az+ax*.65],[xx+.047+ax+az*.65,y+hh+.036,zz+az-ax*.65]],[chosen,petal,petal],[1,1,1])}}}
  }
  for(const g of tiles.values()){const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(g.positions,3));geo.setAttribute('color',new T.Float32BufferAttribute(g.colors,3));geo.setAttribute('uv',new T.Float32BufferAttribute(g.uv,2));geo.setAttribute('bend',new T.Float32BufferAttribute(g.bend,1))
   // Tilt blade normals toward the sky to mimic thin, translucent leaves while keeping cast ground shadows.
   const normals=new Float32Array(g.positions.length);for(let i=0;i<normals.length;i+=3){normals[i]=.12;normals[i+1]=.97;normals[i+2]=.18}geo.setAttribute('normal',new T.BufferAttribute(normals,3));geo.computeBoundingSphere();const m=new T.Mesh(geo,mat);m.receiveShadow=true;scene.add(m)}
 }
 update(time:number,p:T.Vector3,speed:number){this.time.value=time;this.player.value.copy(p);this.speed.value=speed}
}
