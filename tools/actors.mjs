import fs from 'node:fs'
import {Model,maps,texKinds} from './sculpt.mjs'
fs.mkdirSync('public/assets',{recursive:true})
for(const k of texKinds){for(const [label,buf] of Object.entries(maps(k)))fs.writeFileSync('public/assets/'+k+'-'+label+'.png',buf)}
function katana(m,hand,mats,kind){
 const {steel,light,gold,dark,wood,red,stone}=mats;const n=m.node('Weapon',hand)
 // Thin, individually edged steel cross sections run along the blade.
 function slices(rows,mat){const rr=rows.map(([z,w,t,ox=0,oy=0])=>[[ox-w,oy,z],[ox,oy+t,z],[ox+w,oy,z],[ox,oy-t,z]]);for(let j=0;j<rr.length-1;j++)for(let i=0;i<4;i++)m.quad(n,mat,rr[j][i],rr[j+1][i],rr[j+1][(i+1)%4],rr[j][(i+1)%4]);}
 slices([[-.26,.034,.030],[-.23,.042,.036],[.10,.039,.035],[.14,.033,.029]],dark)
 for(let i=0;i<5;i++)slices([[-.23+i*.067,.044,.036],[-.205+i*.067,.044,.036]],gold)
 slices([[.105,.105,.078],[.132,.11,.076],[.15,.09,.065]],gold)
 let length=1.58
 if(kind==='guardian'){slices([[.14,.061,.057],[.88,.063,.055],[1.02,.05,.046]],wood);slices([[.80,.08,.09],[.92,.31,.25],[1.25,.37,.22,.02],[1.48,.22,.13,.08],[1.58,.10,.07,.09]],stone);slices([[1.01,.35,.25],[1.075,.36,.24]],gold)}
 else if(kind==='roamer'){slices([[.14,.048,.026],[.75,.058,.03,.03],[1.08,.19,.05,.09],[1.34,.12,.04,.13],[1.5,.003,.002,.22]],steel);length=1.5}
 else{const rows=[[.14,.051,0],[.32,.055,.002],[.85,.052,.023],[1.26,.047,.066],[1.49,.038,.111],[1.60,.001,.163]];for(let j=0;j<rows.length-1;j++){const make=([z,w,c])=>[[c-w,.009,z],[c-w*.34,.020,z],[c+w,.000,z],[c-w*.34,-.017,z]];const a=make(rows[j]),b=make(rows[j+1]);for(let i=0;i<4;i++)m.quad(n,i===1||i===2?light:steel,a[i],b[i],b[(i+1)%4],a[(i+1)%4])}slices([[.14,.053,.016],[.22,.050,.019]],gold)}
 m.node('BladeBase',n,[0,0,.16]);m.node('BladeTip',n,[kind==='guardian'?.1:.15,0,length]);return n
}
const palettes={traveler:['263f43','17282f','d85134','b69a58','6b7e77'],roamer:['788456','364b40','cc8742','a6945d','8c9f83'],guardian:['858d81','414c4b','bc6536','b39458','aab4a6'],duelist:['334b51','252d36','b54532','ddbb79','7e8b8c']}
function humanoid(kind){
 const m=new Model(),[base,deep,accent,brass,mid]=palettes[kind],mat=(n,c,k,r,me)=>m.material(n,c,k,r,me)
 const cloak=mat('Mantle',base,kind==='guardian'?'stone':'linen',.88),dark=mat('Indigo',deep,'linen',.9),red=mat('Vermilion',accent,'linen',.82),gold=mat('Old brass',brass,'iron',.49,.56),stone=mat('Carved plates',mid,'stone',.9),wood=mat('Leather','503e32','leather',.87),steel=mat('Spine steel','788d91','iron',.4,.87),light=mat('Honed edge','e0ebdd','iron',.22,.91),mask=mat('Hood interior','1b2727','leather',.85)
 const pelvis=m.node('Pelvis',0,[0,.84,0]),chest=m.node('Chest',pelvis,[0,.04,0]),head=m.node('Head',chest,[0,.60,.025])
 m.loft(chest,dark,[[-.16,.22,.15],[.10,.28,.19],[.43,.31,.17],[.55,.23,.15]],10)
 const pairs={}
 for(const s of [-1,1]){const k=s<0?'R':'L',leg=m.node('Thigh'+k,pelvis,[s*.125,-.015,0]),shin=m.node('Shin'+k,leg,[0,-.37,0]),foot=m.node('Foot'+k,shin,[0,-.35,0])
  m.loft(leg,dark,[[-.40,.087,.09],[-.22,.12,.12],[.02,.135,.12]],7);m.loft(shin,wood,[[-.33,.071,.070],[-.23,.081,.093],[-.09,.104,.086],[.018,.096,.09]],7)
  for(const y of [-.20,-.09])m.loft(shin,stone,[[y,.088,.094],[y+.034,.096,.098]],7)
  m.loft(foot,wood,[[-.093,.097,.159,0,.047],[-.052,.105,.17,0,.057],[.030,.082,.12,0,.018],[.071,.075,.076]],7)
  const arm=m.node('Arm'+k,chest,[s*.26,.43,0]),fore=m.node('Fore'+k,arm,[0,-.285,0]),hand=m.node('Hand'+k,fore,[0,-.26,0]);pairs[k]={leg,shin,foot,arm,fore,hand}
  m.loft(arm,cloak,[[-.28,.095,.106],[-.18,.12,.12],[-.045,.152,.14],[.045,.102,.101]],7);m.loft(fore,dark,[[-.255,.069,.071],[-.14,.084,.083],[0,.098,.10]],7)
  m.loft(fore,gold,[[-.21,.075,.078],[-.177,.083,.083]],7);m.loft(hand,wood,[[-.087,.065,.060],[-.035,.078,.068],[.044,.061,.065]],7)
 }
 m.loft(chest,wood,[[-.025,.281,.20],[.053,.288,.20]],10);m.loft(chest,red,[[.018,.29,.202],[.049,.286,.207]],10)
 // Draped, pleated, open-front cape. Separate collar, hems and secondary panels move under inertia.
 const cape=m.node('Cape',chest,[0,.46,-.02]),N=18, rows=[]
 const capeRing=(j,i)=>{const a=.73+(Math.PI*2-1.46)*i/N, widths=[.20,.37,.405,.49,.54],depths=[.13,.217,.255,.29,.35],ys=[.085,-.025,-.22,-.50,-.76];const fold=(i%2===0?1.045:.958),back=(1-Math.cos(a))*.5
  return [Math.sin(a)*widths[j]*fold,ys[j]-(j>2?(.09*back+.04*Math.sin(i*1.8)):0),Math.cos(a)*depths[j]*fold-({0:0,1:0,2:.025,3:.06,4:.105}[j])]}
 for(let j=0;j<5;j++)rows.push(Array.from({length:N+1},(_,i)=>capeRing(j,i)))
 for(let j=0;j<4;j++)for(let i=0;i<N;i++){const v=.87+.12*((i%3)/2);m.quad(cape,cloak,rows[j][i],rows[j+1][i],rows[j+1][i+1],rows[j][i+1],v)
  if(j===3){const mix=(a,b,t)=>a.map((x,k)=>x+(b[k]-x)*t);m.quad(cape,gold,mix(rows[j][i],rows[j+1][i],.83),mix(rows[j][i],rows[j+1][i],.88),mix(rows[j][i+1],rows[j+1][i+1],.88),mix(rows[j][i+1],rows[j+1][i+1],.83))}}
 // Heraldic stitching on the back of the mantle: nested split chevrons.
 for(const s of [-1,1]){for(const y of [-.32,-.42])m.quad(cape,gold,[0,y-.09,-.335],[s*.175,y+.035,-.285],[s*.175,y+.060,-.285],[0,y-.052,-.338])}
 m.loft(chest,red,[[.41,.29,.22],[.48,.32,.215],[.55,.24,.178]],11)
 const scarf=m.node('Scarf',chest,[.13,.49,-.15]);m.quad(scarf,red,[-.06,0,0],[.06,.015,0],[.21,-.14,-.38],[.064,-.20,-.39]);const tail=m.node('ScarfTip',scarf,[.11,-.165,-.37]);m.quad(tail,red,[-.04,-.034,0],[.095,.024,0],[.26,-.10,-.39],[.12,-.132,-.31])
 if(kind==='guardian'){m.loft(head,stone,[[-.15,.19,.18],[.01,.28,.21],[.27,.23,.18],[.38,.10,.11]],7);m.loft(chest,stone,[[.23,.33,.22],[.38,.43,.28],[.54,.32,.22]],8)
  for(const s of [-1,1])m.loft(pairs[s<0?'R':'L'].arm,stone,[[-.17,.17,.17],[-.05,.23,.22],[.17,.11,.15,s*.05,0]],6)}
 else {
  const hood=m.node('Hood',head);const shape=[[0,.250,.213,0,-.008],[.20,.28,.245,0,-.027],[.36,.212,.202,.018,-.059],[.48,.103,.128,.04,-.116],[.49,.025,.064,.075,-.32]]
  m.loft(hood,cloak,shape,11,(p,i,j,a)=>[p[0],p[1]+(j===0?.115*Math.cos(a):0),p[2]+(j===1?.035*Math.cos(a):0)])
  // Angular inset with ochre piping and a forward brow.
  const outline=[[-.191,.194,.234],[-.121,.294,.259],[.038,.32,.283],[.166,.244,.242],[.166,.111,.212],[.05,-.003,.189],[-.093,.043,.2],[-.17,.117,.218]]
  for(let i=0;i<outline.length;i++){const a=outline[i],b=outline[(i+1)%outline.length];m.tri(hood,mask,[0,.16,.264],b,a);const outer=v=>[v[0]*1.082,.15+(v[1]-.15)*1.10,v[2]-.002];m.quad(hood,gold,a,b,outer(b),outer(a))}
  if(kind==='duelist'){for(const s of [-1,1])m.loft(head,gold,[[.24,.052,.055,s*.19,0],[.43,.047,.04,s*.28,-.03],[.57,.008,.009,s*.31,-.065]],6)}
  if(kind==='roamer'){for(const s of [-1,1])m.loft(head,wood,[[.25,.058,.05,s*.15,-.07],[.44,.043,.04,s*.21,-.14],[.64,.009,.01,s*.29,-.18]],5)}
 }
 // A short shoulder capelet overlaps the long mantle; its irregular hem casts a separate shadow.
 const short=m.node('Yoke',chest,[0,.455,-.018]);for(let i=0;i<N;i++){const a=.78+(Math.PI*2-1.56)*i/N,b=.78+(Math.PI*2-1.56)*(i+1)/N;
  const v=(ang,outer,hem=0)=>[Math.sin(ang)*(outer?.395:.19),outer?-.205+.055*Math.cos(ang)+hem:.075,Math.cos(ang)*(outer?.268:.156)-(outer?.03:0)];
  m.quad(short,dark,v(a,false),v(a,true),v(b,true),v(b,false));m.quad(short,gold,v(a,true,.018),v(a,true,.037),v(b,true,.037),v(b,true,.018))}
 const pouch=m.node('TravelPouch',pelvis,[-.31,-.045,-.155]);m.loft(pouch,wood,[[-.16,.104,.069],[-.11,.124,.085],[.052,.108,.089],[.082,.084,.066]],7);m.loft(pouch,gold,[[-.046,.126,.086],[-.023,.124,.087]],7)
 const seam=m.node('ScarfKnot',chest,[.14,.465,-.198]);m.loft(seam,red,[[-.055,.065,.046],[.015,.085,.055],[.070,.048,.042]],7)
 const sheath=m.node('Sheath',pelvis,[.233,-.02,-.04]);m.doc.nodes[sheath].rotation= [Math.sin(.53),0,.07,Math.sqrt(1-Math.sin(.53)**2-.07**2)]
 m.loft(sheath,wood,[[-.98,.021,.03,.065,0],[-.84,.040,.051,.042,0],[-.09,.05,.06],[.09,.049,.058]],6);m.loft(sheath,gold,[[.045,.05,.061],[.101,.05,.06]],6)
 katana(m,pairs.R.hand,{steel,light,gold,dark,wood,red,stone},kind)
 const loop=(v)=>[[0,...v[0]],[.25,...v[1]],[.5,...v[2]],[.75,...v[3]],[1,...v[0]]]
 const channels=[];for(const [key,sign] of [['R',1],['L',-1]]){const b=pairs[key],ph=sign===1?0:2,shift=v=>loop([0,1,2,3].map(i=>[v[(i+ph)%4],0,0]))
 channels.push([b.leg,shift([-.79,-.18,.69,.08])],[b.shin,shift([.16,.11,.46,1.05])],[b.foot,shift([.15,-.04,-.16,-.22])],[b.arm,shift([.47,.06,-.55,-.04])],[b.fore,shift([-.44,-.52,-.64,-.48])])}
 channels.push([chest,loop([[-.07,-.10,-.05],[-.10,0,0],[-.07,.10,.05],[-.10,0,0]])])
 m.clip('Run',.50,channels);m.clip('Idle',2.5,[[chest,loop([[.02,0,0],[.006,.021,.008],[-.013,0,0],[.005,-.016,-.008]])],[head,loop([[0,0,0],[.018,-.012,0],[0,.012,0],[-.012,.01,0]])]])
 m.clip('Leap',.45,[[pairs.R.leg,[[0,0,0,0],[.4,-.71,0,.1],[1,-.52,0,.1]]],[pairs.L.leg,[[0,0,0,0],[.4,.34,0,-.1],[1,.4,0,-.1]]],[pairs.R.shin,[[0,0,0,0],[1,.83,0,0]]]])
 m.save('public/assets/'+kind+'.glb')
}
for(const k of Object.keys(palettes))humanoid(k)
function beast(){const m=new Model(),coat=m.material('Windswept hide','637e72','leather',.91),mane=m.material('Layered crest','304f50','linen',.92),bone=m.material('Ossified mask','c3bd98','stone',.86),rust=m.material('Ochre fins','b5683b','leather',.77)
 const trunk=m.node('Chest',0,[0,.83,0]);m.loft(trunk,coat,[[-.22,.22,.51],[-.08,.34,.64],[.12,.30,.61],[.22,.18,.47]],9)
 const head=m.node('Head',trunk,[0,.13,.43]);m.loft(head,bone,[[-.17,.14,.22,0,.17],[-.07,.21,.27,0,.16],[.08,.215,.25,0,.105],[.19,.14,.16]],7)
 m.node('BladeBase',head,[0,0,.22]);m.node('BladeTip',head,[0,-.06,.64]);const tail=m.node('Tail',trunk,[0,.03,-.52]);m.loft(tail,mane,[[-.11,.11,.17],[0,.135,.29,0,-.16],[.14,.11,.30,0,-.32],[.25,.018,.13,0,-.56]],6)
 for(const s of [-1,1]){m.loft(head,mane,[[.10,.092,.069,s*.13,-.04],[.34,.07,.07,s*.21,-.1],[.46,.007,.014,s*.245,-.15]],6)
 for(let i=0;i<4;i++)m.loft(trunk,i%2?mane:rust,[[.05,.07,.12,s*.17,.34-i*.19],[.22,.073,.116,s*.24,.28-i*.19],[.35+i*.023,.004,.012,s*.32,.12-i*.205]],5)}
 const legs=[];for(const [i,x,z] of [['FR',-.22,.37],['FL',.22,.37],['BR',-.22,-.36],['BL',.22,-.36]]){const a=m.node('Leg'+i,trunk,[x,-.055,z]),b=m.node('Knee'+i,a,[0,-.33,-.04])
 m.loft(a,coat,[[-.37,.067,.082],[-.19,.105,.13],[.04,.15,.166]],7);m.loft(b,mane,[[-.36,.063,.115,0,.063],[-.28,.055,.066,0,0],[-.04,.065,.085]],6);legs.push(a)}
 m.clip('Run',.39,legs.map((n,i)=>[n,[[0,(i===0||i===3?1:-1)*.72,0,0],[.5,(i===0||i===3?-1:1)*.72,0,0],[1,(i===0||i===3?1:-1)*.72,0,0]]]))
 m.clip('Idle',1.45,[[head,[[0,.02,0,0],[.5,-.085,.06,0],[1,.02,0,0]]]])
 m.save('public/assets/beast.glb')}
beast()
