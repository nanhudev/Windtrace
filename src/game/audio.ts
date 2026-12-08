import {clamp} from '../core/config'
export class Sound{
 ctx?:AudioContext;mix?:GainNode;bus?:BiquadFilterNode;wind?:GainNode;noise?:AudioBuffer; volume=.72;muted=false
 init(){if(!this.ctx){const c=this.ctx=new AudioContext();this.mix=c.createGain();this.bus=c.createBiquadFilter();this.bus.type='lowpass';this.bus.frequency.value=14500;this.bus.connect(this.mix);this.mix.connect(c.destination)
  const buffer=c.createBuffer(1,c.sampleRate*3,c.sampleRate),d=buffer.getChannelData(0);let v=0;for(let i=0;i<d.length;i++){v=(v+.11*(Math.random()*2-1))/.99;v=clamp(v,-1,1);d[i]=Math.random()*1.65-.825}
  this.noise=buffer;const n=c.createBufferSource(),lp=c.createBiquadFilter();lp.type='bandpass';lp.frequency.value=470;lp.Q.value=.45;n.buffer=buffer;n.loop=true;this.wind=c.createGain();this.wind.gain.value=.035;n.connect(lp).connect(this.wind).connect(this.bus);n.start();this.level()}
  if(this.ctx.state==='suspended')void this.ctx.resume().catch(()=>{})
 }
 level(){if(this.ctx&&this.mix)this.mix.gain.setTargetAtTime(this.muted?0:this.volume*.57,this.ctx.currentTime,.07)}
 private path(t:number,duration:number,level:number,pan=0){const c=this.ctx!,g=c.createGain(),p=c.createStereoPanner();g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(Math.max(.0002,level),t+.005);g.gain.exponentialRampToValueAtTime(.0001,t+duration);p.pan.value=clamp(pan,-1,1);g.connect(p).connect(this.bus!);return g}
 private tone(freq:number,end:number,dur:number,volume:number,type:OscillatorType='sine',delay=0,pan=0){if(!this.ctx)return;const c=this.ctx,t=c.currentTime+delay,o=c.createOscillator(),g=this.path(t,dur,volume,pan);o.type=type;o.frequency.setValueAtTime(freq,t);o.frequency.exponentialRampToValueAtTime(end,t+dur);o.connect(g);o.start(t);o.stop(t+dur+.012);o.onended=()=>{o.disconnect();g.disconnect()}}
 private air(f:number,end:number,dur:number,amp:number,q=.8,pan=0){if(!this.ctx||!this.noise)return;const c=this.ctx,t=c.currentTime,n=c.createBufferSource(),b=c.createBiquadFilter(),g=this.path(t,dur,amp,pan);n.buffer=this.noise;n.loop=true;b.type='bandpass';b.Q.value=q;b.frequency.setValueAtTime(f,t);b.frequency.exponentialRampToValueAtTime(end,t+dur);n.connect(b).connect(g);n.start(t,Math.random());n.stop(t+dur+.01);n.onended=()=>{n.disconnect();b.disconnect();g.disconnect()}}
 swing(stage:number){this.air(650+Math.random()*160,stage===3?7000:4400,.11+stage*.012,.49,.83);this.tone(235+stage*21,58,.09,.14,'triangle')}
 hit(heavy=false){this.air(2500,370,.12,.54);this.tone(117,37,heavy?.21:.13,.54);this.tone(910,465,.08,.13,'triangle')}
 cue(k:string,pan:number){const f=k==='beast'?970:k==='guardian'?490:k==='duelist'?1170:790;this.tone(f,f*1.34,.105,.18,'sine',0,pan);this.tone(f*2.65,f*2.14,.077,.09,'triangle',.017,pan)}
 parry(){this.air(7400,1800,.095,.81,.6);this.tone(141,39,.24,.73);[830,1364,2153,3179,4829].forEach((f,i)=>this.tone(f,f*.98,.52-i*.069,.32/(1+i*.59),'sine',i*.002));this.tone(1650,2420,.27,.11,'sine',.065)}
 step(stone:boolean){this.air(stone?2350:1800,stone?600:340,stone?.059:.12,stone?.24:.18);this.tone(stone?155:98,54,.065,.19)}
 cloak(){this.air(1280,2000,.13,.085,1)}
 hurt(){this.tone(141,45,.25,.50,'triangle');this.air(1100,250,.16,.33)}
 choose(){[440,660,880].forEach((f,i)=>this.tone(f,f*.997,.40,.12,'sine',i*.055))}
 cinema(amount:number){if(this.ctx&&this.bus){this.bus.frequency.setTargetAtTime(14500-amount*10400,this.ctx.currentTime,.045);this.wind?.gain.setTargetAtTime(.036+amount*.045,this.ctx.currentTime,.13)}}
}
