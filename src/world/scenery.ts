import * as T from 'three'
import {rng} from '../core/config'
import type {Physics} from '../core/physics'
import {height} from './terrain'
type P=[number,number,number]
type Batch={p:number[];uv:number[];col:number[]}
export function surface(kind:string,roughness:number,metalness=0){const load=(s:string)=>{const t=new T.TextureLoader().load(import.meta.env.BASE_URL+'assets/'+kind+'-'+s+'.png');t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=4;return t},map=load('base'),orm=load('orm');map.colorSpace=T.SRGBColorSpace
 return new T.MeshStandardMaterial({map,normalMap:load('normal'),normalScale:new T.Vector2(.44,.44),roughnessMap:orm,metalnessMap:orm,aoMap:orm,roughness,metalness,vertexColors:true,side:T.DoubleSide})}
const A=new T.Vector3(),B=new T.Vector3(),C=new T.Vector3(),N=new T.Vector3()
export class Sculpt{
 b=new Map<string,Batch>();rand=rng(5160031);mats:Record<string,T.Material>;cloth: {m:T.Mesh;phase:number}[]=[]
 constructor(public scene:T.Scene,public physics:Physics){this.mats={stone:surface('stone',.92),bark:surface('bark',.96),leaves:surface('grass',.93),distant:new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}),metal:surface('iron',.51,.55)}}
 tri(k:string,a:P,b:P,c:P,hex:string|T.Color,shade=1){let q=this.b.get(k);if(!q){q={p:[],uv:[],col:[]};this.b.set(k,q)}const color=(typeof hex==='string'?new T.Color(hex):hex);A.fromArray(a);B.fromArray(b);C.fromArray(c);N.subVectors(B,A).cross(C.sub(A)).normalize()
  for(const v of [a,b,c]){q.p.push(...v);q.col.push(color.r*shade,color.g*shade,color.b*shade);if(Math.abs(N.y)>.65)q.uv.push(v[0]*.48,v[2]*.48);else q.uv.push((Math.abs(N.x)>Math.abs(N.z)?v[2]:v[0])*.62,v[1]*.62)}}
 quad(k:string,a:P,b:P,c:P,d:P,col:string|T.Color,v=1){this.tri(k,a,b,c,col,v);this.tri(k,a,c,d,col,v)}
 flush(){for(const [k,b] of this.b){const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(b.p,3));g.setAttribute('uv',new T.Float32BufferAttribute(b.uv,2));g.setAttribute('color',new T.Float32BufferAttribute(b.col,3));g.computeVertexNormals();g.computeBoundingSphere();const mesh=new T.Mesh(g,this.mats[k]);mesh.name=k;mesh.castShadow=k!=='distant';mesh.receiveShadow=k!=='distant';this.scene.add(mesh)}this.b.clear()}
 // Variable-radius, crooked polygonal branches. The ring orientation tracks the local branch tangent.
 branch(points:P[],radii:number[],col:string,mat='bark',n=7){let last:P[]=[];const rand=this.rand
  for(let j=0;j<points.length;j++){const p=points[j],d=new T.Vector3().fromArray(points[Math.min(j+1,points.length-1)]).sub(new T.Vector3().fromArray(points[Math.max(0,j-1)])).normalize();const u=new T.Vector3().crossVectors(d,Math.abs(d.z)>.93?new T.Vector3(1,0,0):new T.Vector3(0,0,1)).normalize(),v=new T.Vector3().crossVectors(d,u);const ring:P[]=[]
   for(let i=0;i<n;i++){const a=i/n*Math.PI*2+.12,r=radii[j]*(.94+.12*rand());ring.push([p[0]+r*(u.x*Math.cos(a)+v.x*Math.sin(a)),p[1]+r*(u.y*Math.cos(a)+v.y*Math.sin(a)),p[2]+r*(u.z*Math.cos(a)+v.z*Math.sin(a))])}
   if(j)for(let i=0;i<n;i++)this.quad(mat,last[i],last[(i+1)%n],ring[(i+1)%n],ring[i],col,.83+rand()*.2);last=ring
  }for(let i=1;i<n-1;i++)this.tri(mat,last[0],last[i],last[i+1],col)}
 block(x:number,y:number,z:number,w:number,h:number,d:number,yaw:number,col:string,chip=.13){const bevel=Math.min(w,d,h)*chip,cs=Math.cos(yaw),sn=Math.sin(yaw)
  const cv=(a:number,b:number,c:number):P=>[x+a*cs+c*sn,y+b,z-a*sn+c*cs],pts=(mul:number,yy:number)=>[[-w/2+bevel,-d/2],[w/2-bevel,-d/2],[w/2,-d/2+bevel],[w/2,d/2-bevel],[w/2-bevel,d/2],[-w/2+bevel,d/2],[-w/2,d/2-bevel],[-w/2,-d/2+bevel]].map(([a,b])=>cv(a*mul,yy,b*mul))
  const rings=[pts(.93,0),pts(1,bevel),pts(1,h-bevel),pts(.90,h)];for(let j=0;j<3;j++)for(let i=0;i<8;i++)this.quad('stone',rings[j][i],rings[j+1][i],rings[j+1][(i+1)%8],rings[j][(i+1)%8],col,.88+this.rand()*.13);for(let i=1;i<7;i++)this.tri('stone',rings[3][0],rings[3][i+1],rings[3][i],col)}
 rock(x:number,z:number,s:number,col:string,collide:boolean){const y=height(x,z)-.19*s,n=6+Math.floor(this.rand()*3),rr=Array.from({length:n},()=>.7+this.rand()*.42),yaw=this.rand()*6,all:P[][]=[]
  for(let j=0;j<4;j++){const m=[.70,1,.75,.27][j],hh=[0,.37,.84,1.02][j];all.push(rr.map((r,i)=>{const a=i/n*6.283+yaw;return[x+Math.sin(a)*r*s*m+j*.057*s,y+(hh+(j===2?this.rand()*.18:0))*s*.90,z+Math.cos(a)*r*s*m*.78]}))}
  for(let j=0;j<3;j++)for(let i=0;i<n;i++)this.quad('stone',all[j][i],all[j][(i+1)%n],all[j+1][(i+1)%n],all[j+1][i],col,.83+.22*this.rand());for(let i=1;i<n-1;i++)this.tri('stone',all[3][0],all[3][i],all[3][i+1],col);if(collide)this.physics.rock(x,z,.67*s,.8*s)}
 crown(x:number,y:number,z:number,rx:number,ry:number,rz:number,palette:string[]){const n=8+Math.floor(this.rand()*4),rnd=Array.from({length:n},()=>.75+this.rand()*.40),rings:P[][]=[];const rot=this.rand()*6.28
  for(let j=0;j<3;j++){const rad=[.54,1,.70][j];rings.push(rnd.map((r,i)=>{const a=rot+6.283*i/n;return[x+Math.sin(a)*r*rx*rad+j*.09*rx,y+[-.37,0,.55][j]*ry+(.22*this.rand()-.11)*ry,z+Math.cos(a)*r*rz*rad]}))}
  for(let i=0;i<n;i++){const k=(i+1)%n,c=palette[(this.rand()*palette.length)|0];this.quad('leaves',rings[0][i],rings[0][k],rings[1][k],rings[1][i],c,.73);this.quad('leaves',rings[1][i],rings[1][k],rings[2][k],rings[2][i],c,.94);this.tri('leaves',rings[2][i],rings[2][k],[x+.13*rx,y+ry*.82,z+.06*rz],c,1.08);this.tri('leaves',rings[0][k],rings[0][i],[x,y-ry*.47,z],c,.78)}
 }
 tree(x:number,z:number,s:number,ancient=false){const y=height(x,z),p=(a:number,b:number,c:number):P=>[x+s*a,y+s*b,z+s*c],wood=ancient?'#675d46':'#615842',rr=this.rand
  this.branch([p(0,-.24,0),p(-.28,1.35,.03),p(-.40,2.82,-.06),p(.13,4,.04),p(.8,5.23,-.2),p(1.80,5.94,-.28)],[.73,.59,.43,.29,.17,.05].map(n=>n*s),wood)
  for(let i=0;i<6;i++){const a=i*1.04+.4;this.branch([p(-.11,.76,0),p(Math.sin(a)*.86,.21,Math.cos(a)*.74),p(Math.sin(a)*1.54,-.04,Math.cos(a)*1.34)],[.34*s,.24*s,.025*s],wood)}
  const greens=ancient?['#59774a','#728b4e','#84994f','#64864e','#91a151']:['#527449','#67844d','#77914e','#658b53']
  const branches=[[-2.45,4.38,.10],[2.75,4.85,.36],[-1.96,4.33,-1.59],[1.38,5.51,-1.28],[1.42,4.15,1.57],[.45,5.92,-.2]]
  for(const [a,b,c] of branches){this.branch([p(-.32,2.4,0),p(a*.28,b-.98,c*.41),p(a*.76,b-.44,c*.79),p(a,b,c)],[.31*s,.22*s,.13*s,.035*s],wood)
   this.crown(...p(a+.13,b+.18,c),s*(1.67+rr()*.46),s*(.90+rr()*.22),s*(1.21+rr()*.5),greens)
   for(let k=0;k<(ancient?7:3);k++){const q=rr()*6.28;this.crown(...p(a+Math.cos(q)*1.28,b-.10+rr()*.51,c+Math.sin(q)*1.03),(.68+rr()*.64)*s,(.32+rr()*.37)*s,(.45+rr()*.51)*s,greens)}}
  if(ancient){for(let i=0;i<72;i++){const b=branches[i%branches.length],a=rr()*6.283,dist=1.28+rr()*.67,xx=b[0]+Math.cos(a)*dist,zz=b[2]+Math.sin(a)*dist,yy=b[1]+.04+rr()*.40;const v=p(xx,yy,zz),v2=p(xx+.14+rr()*.20,yy+.07+rr()*.16,zz+.03),v3=p(xx+.28+rr()*.32,yy+.10,zz+.13);this.tri('leaves',v,v2,v3,greens[i%greens.length])}
   for(let i=0;i<4;i++){const a=(i-1.4)*.47,b=.33*Math.sin(i*2);this.branch([p(a,4.15,b),p(a+.03,3.49-.08*i,b+.1)],[s*.013,s*.009],'#93784e','bark',4);this.banner(x+(a+.03)*s,y+(3.49-.08*i)*s,z+(b+.1)*s,s*.21,i*.35)}
  }this.physics.rock(x-.16*s,z,.50*s,3.2*s)
 }
 arch(cx:number,z:number,base:number,r:number,leg:number,depth:number,partial=false){const outer=r+.69,stones=['#a9ab93','#b6b59c','#a0a48d','#bcb8a1','#aaa991'],pick=()=>stones[(this.rand()*stones.length)|0]
  for(const side of [-1,1]){const x=cx+side*(r+.34);for(let j=0;j<4;j++)this.block(x,base+j*leg/4,z,1.10+(j===0?.42:0),leg/4-.032,depth+(j===0?.38:0),0,pick(),.07);this.block(x,base+leg-.21,z,1.38,.24,depth+.24,0,'#989a84');const foot=height(x,z)-.25;if(foot<base){this.block(x,foot,z,1.41,base-foot+.04,depth+.26,0,'#818a79');this.physics.block(x,(foot+base)*.5,z,.60,(base-foot)*.5,.78)}this.physics.block(x,base+leg*.5,z,.51,leg*.5,depth*.47)}
  for(let j=0;j<13;j++){if(partial&&j>=5&&j<11)continue;const a=j/13*Math.PI+.006,b=(j+1)/13*Math.PI-.006;const point=(angle:number,rad:number,d:number):P=>[cx+Math.cos(angle)*rad,base+leg+Math.sin(angle)*rad,z+d];const front=[point(a,r,depth/2),point(a,outer,depth/2),point(b,outer,depth/2),point(b,r,depth/2)],back=[point(a,r,-depth/2),point(a,outer,-depth/2),point(b,outer,-depth/2),point(b,r,-depth/2)],color=pick()
   this.quad('stone',front[0],front[1],front[2],front[3],color);this.quad('stone',back[3],back[2],back[1],back[0],color);for(let k=0;k<4;k++)this.quad('stone',front[k],back[k],back[(k+1)%4],front[(k+1)%4],color,.88)
   if(!partial||j<4||j>10){const top=base+leg+outer+.17;const fa=point(a,outer,depth*.47),fb=point(b,outer,depth*.47),ba=point(a,outer,-depth*.47),bb=point(b,outer,-depth*.47),cap=(p:P):P=>[p[0],top,p[2]]
    this.quad('stone',fa,cap(fa),cap(fb),fb,'#a1a48f',.87+.13*this.rand());this.quad('stone',bb,cap(bb),cap(ba),ba,'#999e87');this.quad('stone',cap(fa),cap(ba),cap(bb),cap(fb),'#adb194')}
   const m=(a+b)/2;this.physics.block(cx+Math.cos(m)*(r+.335),base+leg+Math.sin(m)*(r+.335),z,.40,.33,depth*.47)}
 }
 banner(x:number,y:number,z:number,s:number,angle:number){const w=.71*s,h=2.37*s,pos:number[]=[],uv:number[]=[],colors:number[]=[],indices:number[]=[];for(let j=0;j<12;j++)for(let i=0;i<4;i++){pos.push((i/3-.5)*w,-j/11*h+(j===11?Math.abs(i/3-.5)*.35*s:0),0);uv.push(i/3,j/11);const color=new T.Color(i===0||i===3?'#b9975b':'#ad4c31');colors.push(color.r,color.g,color.b);if(j<11&&i<3){let a=j*4+i;indices.push(a,a+4,a+1,a+1,a+4,a+5)}}
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.setIndex(indices);g.computeVertexNormals();const m=new T.Mesh(g,new T.MeshStandardMaterial({color:0xffffff,vertexColors:true,side:T.DoubleSide,roughness:.95}));m.position.set(x,y,z);m.rotation.y=angle;m.castShadow=true;this.scene.add(m);this.cloth.push({m,phase:this.rand()*6})
  this.branch([[x-w*.73,y+.03,z],[x+w*.73,y+.027,z]],[.035*s,.035*s],'#776548','bark',5)}
 build(){const rr=this.rand
  this.tree(-11,-12,1.62,true);this.tree(17,-22,1.30,true);this.tree(27,13,1.18);this.tree(-28,13,1.08);this.tree(-29,-27,1.31);this.tree(34,-38,1.5)
  for(let i=0;i<39;i++){const a=i*2.399+rr()*.27,d=39+rr()*42;this.tree(Math.cos(a)*d,Math.sin(a)*d,.57+rr()*.64)}
  const z=-27,base=height(9,z)-.08;for(const [j,cx] of [-2.8,4.62,12.04,19.46].entries())this.arch(cx,z,base,3.35,3.17,1.46,j===3)
  for(let j=0;j<13;j++){const x=-6.6+j*1.86;if(j===2||j===12)continue;this.block(x,base+7.34,z,1.80,.54+(j%3)*.08,1.73,0,'#a5a58c',.11)}
  this.banner(4.03,base+6.62,z+.84,1.08,0);this.banner(11.46,base+6.56,z+.85,1.28,0)
  for(const [x,zz,s] of [[-8,-2,1],[9,-9,.91],[-17,2,.75],[18,-15,1.05],[-5,-36,.97],[25,-3,.73]]){
   let y=height(x,zz);this.block(x,y-.1,zz,1.27*s,.32*s,1.04*s,.12,'#aba78d');this.block(x,y+.18*s,zz,.84*s,1.4*s,.76*s,.12,'#9c9e88');this.block(x,y+1.55*s,zz,.98*s,.20*s,.86*s,.12,'#beb79d')
   if(s>.89){this.block(x,y+1.73*s,zz,.59*s,.60*s,.62*s,.12,'#a5a38b');this.block(x,y+2.3*s,zz,.65*s,.24*s,.66*s,.12,'#c2b99f')}
   this.physics.block(x,y+1.1*s,zz,.42*s,1.1*s,.42*s,.12)}
  for(let i=0;i<170;i++){const a=rr()*6.283,d=11+rr()*75,x=Math.cos(a)*d,z=Math.sin(a)*d,s=(rr()<.18?1.65: .35)+rr()*1.05;this.rock(x,z,s,['#9d9c87','#8b9481','#b7b29b','#889181'][i%4],s>.9)}
  for(let i=0;i<170;i++){const z=(rr()-.5)*138,x=1.8+.14*z+3.2*Math.sin(z*.077)+(rr()-.5)*4.6;if(rr()<.52){this.block(x,height(x,z)-.065,z,.26+rr()*.80,.08+rr()*.06,.22+rr()*.54,rr()*4,'#b1a88c',.18)}}
  // The distant beacon has a broken circular stair, carved crown and hanging pennants.
  const tx=26,tz=-43,ty=height(tx,tz);for(let i=0;i<11;i++){const a=i/11*Math.PI*2;const xx=tx+Math.sin(a)*2.82,zz=tz+Math.cos(a)*2.82,n=3+(i%4);for(let j=0;j<n;j++)this.block(xx+Math.sin(a)*j*.025,ty+j*.92,zz,1.52,.905,1.14,a,'#a6a890');this.physics.block(xx,ty+n*.45,zz,.70,n*.45,.54,a)}
  for(const [dx,dz,h] of [[0,0,11],[-1.6,.3,7.2],[1.3,-.6,8.9]]){for(let j=0;j<6;j++)this.block(tx+dx,ty+j*h/6,tz+dz,1.35-j*.1,h/6-.025,1.45-j*.1,.12,'#a4a891');this.banner(tx+dx+.55,ty+h-.52,tz+dz+.44,.93,0)}
  // Fallen carved masonry and a traversable broken stair at the eastern arch.
  for(let j=0;j<7;j++){const xx=13+j*.17,zz=-20-j*.76,yy=height(13,-20)-.1,hh=.26+j*.27;this.block(xx,yy,zz,3.35-j*.13,hh,.90,.04,'#a4a08a',.09);this.physics.block(xx,yy+hh*.5,zz,(3.35-j*.13)*.47,hh*.50,.43,.04)}
  for(let k=0;k<8;k++){const xx=-8.5+Math.sin(k*.83)*1.24,zz=-22+k*.43;this.block(xx,height(xx,zz)-.06,zz,.65+rr()*.65,.27+rr()*.49,.50+rr()*.53,rr()*.9,'#969881')}
  this.flush()
 }
 update(t:number){for(const {m,phase} of this.cloth){const a=m.geometry.attributes.position;for(let j=0;j<12;j++)for(let i=0;i<4;i++){const f=j/11;a.setZ(j*4+i,f*(.33+.25*Math.sin(t*2.2+phase-f*5+i*.42)))}a.needsUpdate=true}}
}
