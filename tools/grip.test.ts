import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Bone, Group, Object3D, Quaternion, Vector3 } from 'three'
import { TwoHandGripIK } from '../src/animation/grip-ik'
import { HumanoidRig } from '../src/animation/humanoid-rig'
import { buildTravelerWeapon } from '../src/actors/weapon-model'
import { loadActors, Rig } from '../src/actors/rig'
import { katanaModule } from '../src/weapons/katana'
import { katanaSocketLayout } from '../src/weapons/katana-layout'
import type { WeaponModuleSpec } from '../src/weapons/module'

test('the secondary palm reaches an offset, rotated grip on another weapon and preserves a zero-weight pose', () => {
  const frame = new Group(), nodes: Record<string,Object3D> = {}
  function joint(parent: Object3D, name: string, x=0, y=0, z=0) {
    const b = new Bone()
    b.name = name
    b.position.set(x,y,z)
    parent.add(b)
    nodes[name] = b
    return b
  }
  frame.position.set(1.2,.6,-.9)
  frame.rotation.set(.13,.69,-.12)
  frame.scale.setScalar(1.13)
  const root = joint(frame,'Root'), pelvis = joint(root,'Pelvis',0,.88)
  const chest = joint(joint(pelvis,'Spine',0,.16),'Chest',0,.15)
  joint(joint(chest,'Neck',0,.23),'Head',0,.12)
  for (const side of ['L','R']) {
    const sign=side==='L' ? 1 : -1
    const clav = joint(chest,'Clav'+side,sign*.11,.17)
    const arm = joint(clav,'Arm'+side,sign*.12,.02)
    const fore = joint(arm,'Fore'+side,sign*.025,-.31,.012)
    const hand = joint(fore,'Hand'+side,0,-.28,.013)
    joint(hand,side==='L'?'LeftHandSocket':'RightHandSocket',0,side==='L'?-.024:0,.005)
    const thigh = joint(pelvis,'Thigh'+side,sign*.1)
    joint(joint(thigh,'Shin'+side,0,-.4),'Foot'+side,0,-.38)
  }
  joint(pelvis,'LeftHipScabbardSocket',.22,.07)
  joint(chest,'BackWeaponSocket',0,.17,-.12)
  const tool=joint(frame,'custom',.03,1.22,.20)
  const head=joint(tool,'staff',.01,0,-.01)
  const anchor=joint(head,'offhand',.07,-.016,-.13)
  anchor.rotation.set(.2,.65,-.18)
  nodes.LeftHandSocket.rotation.set(.25,-.1,.2)
  const armBind=nodes.ArmL.quaternion.clone(), foreBind=nodes.ForeL.quaternion.clone()
  const ik = new TwoHandGripIK(new HumanoidRig(frame,nodes),tool,anchor)
  ik.apply(0)
  assert.equal(armBind.angleTo(nodes.ArmL.quaternion),0)
  ik.apply(.45)
  const partial = anchor.getWorldPosition(new Vector3()).distanceTo(nodes.LeftHandSocket.getWorldPosition(new Vector3()))
  nodes.ArmL.quaternion.copy(armBind)
  nodes.ForeL.quaternion.copy(foreBind)
  ik.apply(1)
  const full = anchor.getWorldPosition(new Vector3()).distanceTo(nodes.LeftHandSocket.getWorldPosition(new Vector3()))
  assert.ok(partial > .02 && full < .00001, String([partial, full]))
  assert.ok(nodes.LeftHandSocket.getWorldQuaternion(new Quaternion()).angleTo(anchor.getWorldQuaternion(new Quaternion())) < 1e-6)
})

test('scabbard heel stays a fifth of a metre above level and rising terrain in a moving stance', async t => {
  await loadActors()
  const rig = new Rig('traveler')
  let min=Infinity
  try {
    const pos = new Vector3(), heel = new Vector3(), dir = new Vector3()
    const ground = (p:Vector3) => .09*p.z - .06*p.x
    rig.scabbard!.setGround(ground)
    for(const pose of ['idle','walk','dodge','stagger'] as const) {
      for(let tick=0;tick<75;tick++) {
        const travel=pose==='walk'||pose==='dodge'
        pos.z -= travel ? .014 : 0
        pos.y=ground(pos)
        rig.update(1/120,pos,.018*tick,travel?7:0,true,0,pose,tick/75)
        rig.nodes.SayaEnd.getWorldPosition(heel)
        min=Math.min(min,heel.y-ground(heel))
      }
    }
    assert.ok(min>=.20, 'heel clearance: '+min)
    t.diagnostic('minimum heel clearance (m): '+min.toFixed(4))
    rig.resetAction()
    rig.carry.draw('manual')
    rig.carry.advance(1)
    for (let tick=0;tick<55;tick++) rig.update(1/120,pos,.42,2.1,true,0,'guard',1)
    rig.nodes.LeftHandSocket.getWorldPosition(heel)
    rig.nodes.TsukaRear.getWorldPosition(dir)
    assert.ok(heel.distanceTo(dir)<.006)
  } finally { rig.dispose() }
})

test('model carries a pierced tsuba, diamond hilt and a tied lacquer scabbard', () => {
  const { katana, saya } = buildTravelerWeapon(katanaSocketLayout.bladeTip[2])
  for (const name of ['ChippedSteel','Guard','TsukaIto','Menuki']) assert.ok(katana.getObjectByName(name))
  for (const name of ['SayaShell','SayaLiner','SayaBands','SayaSageo','SayaEnd']) assert.ok(saya.getObjectByName(name))
})

test('a replacement carry timeline seats at its own marker and a canceled return stays silent', async () => {
  await loadActors()
  const clips=katanaModule.combatActions
  const module: WeaponModuleSpec={...katanaModule, id:'timed-scabbard', combatActions:{...clips,
    draw:{...clips.draw,events:[{t:.31,kind:'draw'}]},
    sheath:{...clips.sheath,events:[{t:.66,kind:'scrape'},{t:.94,kind:'seat'}]},
  }}
  const hero=new Rig('traveler',module), origin=new Vector3(), beats:{name:string;phase:number;slide:number}[]=[]
  try {
    hero.scabbard!.setGround(()=>0)
    hero.scabbard!.onBeat=name=>beats.push({name,phase:hero.carry.phase,slide:hero.scabbard!.sliding})
    const base = new Vector3(), tip = new Vector3(), seat = new Vector3(), mouth = new Vector3()
    const span = new Vector3(...katanaSocketLayout.bladeBase).distanceTo(new Vector3(...katanaSocketLayout.bladeTip))
    const step=()=>{
      hero.update(1/120,origin,0,1.7,true,0,'walk')
      hero.nodes.BladeBase.getWorldPosition(base)
      hero.nodes.BladeTip.getWorldPosition(tip)
      assert.ok(Math.abs(base.distanceTo(tip) - span*hero.root.scale.x) < 1e-6)
      if (hero.carry.state === 'sheathed')
        assert.ok(hero.nodes.HabakiSeat.getWorldPosition(seat).distanceTo(hero.nodes.Mouth.getWorldPosition(mouth)) < 1e-6)
    }
    step()
    hero.carry.draw('manual')
    while(hero.carry.state==='drawing') step()
    hero.carry.sheath(true)
    while(hero.carry.phase<.8) step()
    assert.deepEqual(beats.map(b=>b.name),['draw','slide'])
    hero.carry.draw('guard')
    while(hero.carry.state==='drawing') step()
    hero.carry.sheath(true)
    while(hero.carry.state==='sheathing') step()
    assert.deepEqual(beats.map(b=>b.name),['draw','slide','draw','slide','seat'])
    assert.ok(beats[0].phase>=.31 && beats[0].phase<.35)
    assert.ok(beats[1].phase>=.66 && beats[1].phase<.68)
    assert.ok(beats[4].phase>=.94 && beats[4].phase<.96 && beats[4].slide<.0001)
  } finally { hero.dispose() }
})
