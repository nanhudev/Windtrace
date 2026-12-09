import test from 'node:test'
import assert from 'node:assert/strict'
import { Carry } from '../src/actors/carry'
import { sheathExtension, sheathPhases } from '../src/actors/scabbard'
import { Sword } from '../src/game/combat'
import { rootDistance } from '../src/actors/strokes'
import { IAI_STAGE, TUNE } from '../src/core/config'

test('aggro, a hit and a kill never unsheathe an exploring traveler',()=>{
  const c=new Carry()
  for(let i=0;i<1200;i++) {
    if(i===100)c.hurt()
    if(i===800)c.kill()
    c.intent(TUNE.step,true,false,false,false,false)
    c.advance(TUNE.step)
  }
  assert.equal(c.state,'sheathed')
})
test('a full quiet interval starts again after combat and after a hit',()=>{
  const c=new Carry()
  c.draw('manual')
  c.advance(1)
  const ticks=(count:number,engaged=false)=>{
    for(let i=0;i<count;i++)c.intent(TUNE.step,engaged,false,false,false,false)
  }
  ticks(601)
  ticks(36,true)
  ticks(501)
  c.hurt()
  ticks(839)
  assert.equal(c.state,'drawn')
  ticks(1)
  assert.equal(c.state,'sheathing')
  c.advance(TUNE.carry.sheath-.001)
  assert.equal(c.state,'sheathing')
  c.advance(.001)
  assert.equal(c.state,'sheathed')
})
test('every fixed tick of sheathing accepts a new iai or an available guard',()=>{
  for(let tick=0;tick<Math.ceil(TUNE.carry.sheath/TUNE.step);tick++)for(const guard of [false,true]){
    const c=new Carry(),s=new Sword()
    c.draw('manual');c.advance(1);c.sheath(true);c.advance(tick*TUNE.step)
    assert.equal(c.state,'sheathing')
    s.tick(TUNE.step,TUNE.step,!guard,guard,{sheathed:true})
    c.intent(TUNE.step,false,!guard,guard,false,false)
    assert.equal(c.state,'drawing')
    if(guard)assert.ok(s.guardLeft>0)
    else assert.ok(s.started&&s.move===IAI_STAGE)
  }
})
test('sword drive integrates to each authored step across fixed step rates',()=>{
  for(let stage=0;stage<=IAI_STAGE;stage++)for(const hz of [60,120,240]){
    const s=new Sword()
    s.cut(stage)
    let meters=0
    while(s.stage>=0){
      s.tick(1/hz,1/hz,false,false)
      meters+=s.drive/hz
    }
    assert.ok(Math.abs(meters-rootDistance(stage,1))<1e-6)
  }
})


test('manual walking return retains its phase while jumps interrupt at every tick', () => {
  const c = new Carry()
  for (let tick = 0; tick < Math.ceil(TUNE.carry.sheath / TUNE.step); tick++) {
    c.reset()
    c.intent(TUNE.step, false, false, false, false, false, true)
    assert.equal(c.state, 'sheathed')
    c.draw('manual')
    c.advance(1)
    c.sheath(true)
    c.advance(tick * TUNE.step)
    c.intent(TUNE.step, false, false, false, false, false, true)
    assert.equal(c.state, 'sheathing')
    assert.equal(c.age, tick*TUNE.step)
    c.intent(TUNE.step, false, false, false, false, false, true, true)
    assert.equal(c.state, 'drawing')
    assert.equal(c.age, 0)
  }
})

test('the aligned blade slows, holds outside the mouth and seats on the latch beat', () => {
  const { align, slide, slow, pause, latch, seat } = sheathPhases
  assert.equal(sheathExtension(align), 1)
  assert.equal(sheathExtension(slide), 1)
  assert.ok(sheathExtension(slow) < .35)
  assert.ok(Math.abs(sheathExtension(pause) - .012) < 1e-8)
  assert.equal(sheathExtension(pause), sheathExtension(latch))
  assert.ok(sheathExtension((latch + seat) / 2) > 0)
  assert.equal(sheathExtension(seat), 0)
  for (let i = 1; i <= 120; i++)
    assert.ok(sheathExtension(i / 120) <= sheathExtension((i - 1) / 120) + 1e-8)
})
