import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Mesh as ThreeMesh, Object3D, Quaternion, Vector3 } from 'three'
import { behind, faces } from './traveler-qa-clearance'
import { Sword } from '../src/game/combat'
import { ProceduralAnimator } from '../src/animation/procedural-animator'
import { getWeaponModule, registerWeaponModule } from '../src/weapons/registry'
import { humanoidTracks, rootDistanceAt, withinWindow, type ActionClipSpec, type WeaponModuleSpec } from '../src/weapons/module'
import { katanaModule } from '../src/weapons/katana'

const nodes = () => Object.fromEntries(humanoidTracks.map(joint=>[joint,new Object3D()]))
const identity = new Quaternion()

test('invalid clip data identifies the failing module and track before it reaches simulation', () => {
  const cut = katanaModule.combatActions.cut1
  const register = (override: Partial<ActionClipSpec>) => registerWeaponModule({
    ...katanaModule, id: 'broken-track',
    combatActions: { ...katanaModule.combatActions, cut1: { ...cut, ...override } },
  })
  assert.throws(() => register({ keyframes: cut.keyframes.map(k => ({ ...k, twoHandGripWeight: NaN })) }),
    /animation keys in broken-track\/cut1/)
  assert.throws(() => register({ windows: { ...cut.windows, comboCancel: [.8, .5] } }),
    /comboCancel window in broken-track\/cut1/)
  assert.throws(() => register({ rootMotionCurve: [[0, 0, 0], [0, 1, 0]] }),
    /root motion in broken-track\/cut1/)
  assert.throws(() => register({ events: [{ kind: 'weapon', tag: 'release', t: 1.01 }] }),
    /event time in broken-track\/cut1/)
  assert.throws(() => getWeaponModule('broken-track'), /Unknown weapon module/)
  const lateStep: ActionClipSpec = { ...cut, rootMotionCurve: [[.25, 0, 1], [.75, .5, 1]] }
  assert.equal(rootDistanceAt(lateStep, 0), 0)
  assert.equal(rootDistanceAt(lateStep, .5), .25)
  assert.equal(rootDistanceAt(lateStep, 1), .5)
})

test('katana carries all seven combat stages and interrupt windows in interchangeable module data',()=>{
  assert.equal(getWeaponModule(),katanaModule)
  assert.equal(katanaModule.stageActions.length,7)
  for(const id of katanaModule.stageActions) {
    const clip = katanaModule.combatActions[id]
    assert.ok(clip.damage!>0)
    assert.ok(clip.duration>0)
    const [start,end] = clip.windows.activeHit!
    assert.ok(start<end && withinWindow(clip.windows.trailActive,start))
    assert.equal(clip.events.filter(e=>e.kind==='swish').length,1)
    assert.ok(clip.events.find(e=>e.kind==='hitstop')?.on==='contact')
    assert.ok(rootDistanceAt(clip,1)>0)
  }
  assert.ok(katanaModule.combatActions.guard.layer==='upper' && katanaModule.combatActions.sheath.layer==='upper')
  assert.equal(katanaModule.ribbonStyle.lifetimes.length,7)
})

test('live weapon timeline delivers skipped-frame markers exactly once and drops cancelled events',()=>{
  const rig=nodes(), animator=new ProceduralAnimator(katanaModule,rig)
  animator.apply(.008,'sheathedIdle',0,'draw',0)
  assert.deepEqual(animator.events.map(e=>e.kind),['draw'])
  animator.apply(.008,'sheathedIdle',0,'draw',0)
  assert.equal(animator.events.length,0)
  animator.apply(.008,'drawnIdle',0,'sheath',0,0,0,1)
  animator.apply(.008,'drawnIdle',0,'sheath',.81,0,0,1)
  assert.deepEqual(animator.events.map(e=>e.kind),['flick','scrape'])
  animator.apply(.008,'drawnIdle',0,'cut1',.42,0,0,2)
  assert.deepEqual(animator.events.map(e=>e.kind).sort(),['footfall','swish'])
  animator.apply(.008,'drawnIdle',0,'cut1',.99,0,0,2)
  assert.equal(animator.events.length,0)
  animator.apply(.008,'drawnIdle',0,'cut1',.42,0,0,3)
  assert.ok(animator.events.some(e=>e.kind==='swish'))
})

test('upper-body shield/carry overlays leave the lower gait running and crossfade from the actual last pose',()=>{
  const source=katanaModule.combatActions.guard, pitch=(r:number):readonly [number,number,number]=>[r,0,0]
  // This fixture interpolates exactly two gait keys, independent of guard timing.
  const gait:ActionClipSpec={ ...source, layer:'full', keyframes:[0,1].map(t=>({
    ...source.keyframes[0],t,easing:'smooth',bones:{ ThighL:pitch(t*.9) }, pelvisOffset:[0,t*.2,0] })),
  }
  const guard:ActionClipSpec={ ...source, crossFade:.1, keyframes:source.keyframes.map(k=>({...k,
    bones:{ Chest:pitch(.8), ThighL:pitch(-1.8) }, pelvisOffset:[0,5,0] })) }
  const module:WeaponModuleSpec={ ...katanaModule, id:'training-polearm', combatActions:{ ...katanaModule.combatActions, guard },
    locomotionSet:{ ...katanaModule.locomotionSet,drawnWalk:gait } }
  registerWeaponModule(module)
  const rig=nodes(), sample=new ProceduralAnimator(getWeaponModule('training-polearm'),rig)
  const step=(dt:number,gaitPhase:number,guarding:boolean)=>{
    for(const b of Object.values(rig)){ b.quaternion.identity(); b.position.set(0,0,0) }
    sample.apply(dt,'drawnWalk',gaitPhase,guarding?'guard':null,1)
  }
  step(.010,0,false)
  step(.015,.5,true)
  assert.ok(rig.Chest.quaternion.angleTo(identity)>0 && rig.Chest.quaternion.angleTo(identity)<.10)
  assert.ok(Math.abs(rig.ThighL.quaternion.angleTo(identity)-.45)<.0001)
  assert.ok(Math.abs(rig.Pelvis.position.y-.1)<.0001)
  const previous=rig.Chest.quaternion.clone()
  step(.001,.6,false)
  assert.ok(rig.Chest.quaternion.angleTo(previous)<.001)
  step(.14,1,true)
  assert.ok(Math.abs(rig.Chest.quaternion.angleTo(identity)-.8)<.0001)
  assert.ok(Math.abs(rig.ThighL.quaternion.angleTo(identity)-.9)<.0001)
  assert.equal(sample.twoHandGripWeight,1)
  assert.ok(sample.hilt.distanceTo(new Vector3(...guard.keyframes.at(-1)!.hilt))<1e-6)
  assert.throws(()=>registerWeaponModule(module),/Duplicate/)
})

test('sweeping blade travels the signed authored arc, finite and independent from pose sampling rate',()=>{
  const run=(hz:number)=>{
    const rig=nodes(), sample=new ProceduralAnimator(katanaModule,rig), out:Vector3[]=[]
    const duration=katanaModule.combatActions.cut3.duration
    for(let tick=0;tick<=hz;tick++){
      sample.apply(duration/hz,'drawnIdle',0,'cut3',tick/hz)
      assert.ok(Number.isFinite(sample.aim.w) && Math.abs(sample.aim.length()-1)<1e-6)
      if(tick*4%hz===0) out.push(new Vector3(0,0,1).applyQuaternion(sample.aim))
    }
    return out
  }
  const fast=run(120), slow=run(60)
  fast.forEach((v,i)=>assert.ok(v.distanceTo(slow[i])<1e-9))
  assert.ok(fast[0].angleTo(fast[2])>2.2)
})


test('the combat state machine reads replacement timing, contact windows and cumulative root motion',()=>{
  const stage=katanaModule.combatActions.cut1
  const clip:ActionClipSpec={ ...stage,duration:.8,rootMotionCurve:[[0,0,0],[1,2,0]],
    windows:{ activeHit:[.60,.62],trailActive:[.55,.65],comboCancel:null,dodgeParryCancel:[.85,1] } }
  const weapon={ ...katanaModule, combatActions:{...katanaModule.combatActions,cut1:clip} }
  const attack=new Sword(weapon)
  attack.cut(0)
  let distance=0
  for(let tick=1;tick<=100;tick++) {
    attack.tick(.008,.008,false,false)
    distance+=attack.drive*.008
    if(tick===40) { assert.equal(attack.active,false); assert.equal(attack.canDefend,false) }
    if(tick===58) { assert.equal(attack.active,false); assert.equal(attack.trailActive,true) }
    if(tick===61) assert.equal(attack.active,true)
    if(tick===90) assert.equal(attack.canDefend,true)
  }
  assert.ok(Math.abs(distance-2)<1e-8)
})

test('second registered weapon uses the stock traveler, off-axis grip, back carry, live sweeps and trail settings', async()=>{
  const { Rig }=await import('../src/actors/rig')
  const { BladeTrails }=await import('../src/render/blade-trails')
  const { Group, Mesh, MeshStandardMaterial, BoxGeometry, ShaderMaterial }=await import('three')
  const material=new MeshStandardMaterial({ color:0x74766c })
  const geometry=new BoxGeometry(.022,.022,1.32).translate(.026,.012,.56)
  const effect={ ...katanaModule.ribbonStyle, edgeColor:0x8f9ca1, width:.66, decay:2.8,
    lifetimes:katanaModule.ribbonStyle.lifetimes.map(()=>.09) }
  const sockets={ bladeBase:new Vector3(.026,.012,.16), bladeTip:new Vector3(.18,.06,1.32),
    offhandGripAnchor:new Vector3(.052,.014,-.158) }
  const k=katanaModule.combatActions.guard
  const cut:ActionClipSpec={ ...k, duration:.48, windows:{ ...k.windows, activeHit:[.45,.61], trailActive:[.35,.67] },
    keyframes:k.keyframes.map(key=>({...key,twoHandGripWeight:1,hilt:[.015,1.12,.33],bladeAngles:[.45,.4,-.05]})),
    rootMotionCurve:[[0,0,0],[1,.53,0]] }
  const module=registerWeaponModule({ ...katanaModule,id:'offset-staff-fixture',ribbonStyle:effect,
    quickDraw:{attack:.08,guard:.07},
    combatActions:{ ...katanaModule.combatActions,cut1:cut,draw:{...katanaModule.combatActions.draw,duration:.31},
      sheath:{...katanaModule.combatActions.sheath,duration:.66} }, buildVisuals:()=>{
      const weaponMesh=new Group(), shaft=new Mesh(geometry,material)
      weaponMesh.name='OffsetStaff'
      shaft.name='StaffShaft'
      weaponMesh.add(shaft)
      return {weaponMesh,sockets}
    } })
  const game=new Sword(module), hero=new Rig('traveler',getWeaponModule(module.id)), trails=new BladeTrails()
  const pos=new Vector3(1,0,2), tip=new Vector3(), base=new Vector3()
  const dt=1/120
  try {
    hero.update(dt,pos,.4,0,true,0)
    assert.equal(hero.scabbard,undefined)
    assert.equal(hero.nodes.Weapon.parent,hero.nodes.BackWeaponSocket)
    assert.ok(hero.nodes.OffsetStaff)
    const sampleFrame=hero.root.matrixWorld.clone().invert()
    const obstacles=['TravelerBody','CapeOuter','ScarfSilk'].flatMap(name=>faces(hero.nodes[name] as ThreeMesh,sampleFrame))
    const stowedSteel=faces(hero.nodes.StaffShaft as ThreeMesh,sampleFrame)
    const gap=behind(stowedSteel,obstacles,true)
    assert.ok(gap.gap>.014, 'diagonal parked staff clears the wearer and both fabrics: '+gap.gap)
    const lift=hero.tip.clone().sub(hero.base).normalize()
    assert.ok(lift.y>.62 && Math.abs(lift.x)>.2,'the parked weapon follows an upright diagonal')

    hero.carry.draw('manual')
    assert.equal(hero.carry.duration,.31)
    for(let i=0;i<42;i++) hero.update(dt,pos,.4,0,true,0)
    assert.equal(hero.nodes.Weapon.parent,hero.nodes.RightHandSocket)
    game.cut(0)
    for(let tick=0;tick<30;tick++){
      game.tick(dt,dt,false,false)
      hero.update(dt,pos,.4,0,true,0,'cut',game.phase,0,0,0,game.actionId,game.seq)
    }
    assert.equal(game.active,true)
    const animator=hero.traveler!.animator
    assert.equal(animator.current.clip,cut)
    assert.ok(Math.abs(animator.current.phase-game.phase)<1e-9)
    assert.ok(Math.abs(animator.rootMotionDelta-game.drive*dt)<1e-9)
    hero.nodes.Weapon.localToWorld(tip.copy(sockets.bladeTip))
    hero.nodes.Weapon.localToWorld(base.copy(sockets.bladeBase))
    assert.ok(hero.tip.distanceTo(tip)<1e-6 && hero.base.distanceTo(base)<1e-6)
    const palmGap=hero.nodes.LeftHandSocket.getWorldPosition(base).distanceTo(hero.nodes.TsukaRear.getWorldPosition(tip))
    assert.ok(palmGap<.003, 'secondary hand missed the off-axis staff anchor by '+palmGap)
    trails.setWeaponStyle(module.ribbonStyle)
    const shader=trails.mesh.material as InstanceType<typeof ShaderMaterial>
    assert.equal(shader.uniforms.playerWidth.value,effect.width)
    assert.equal(shader.uniforms.playerEdge.value.getHex(),effect.edgeColor)
    assert.equal(shader.uniforms.playerDecay.value,effect.decay)
    for(let i=0;i<16;i++) hero.update(dt,pos,.4,0,true,0,'dodge',.50)
    assert.ok(hero.nodes.Weapon.quaternion.angleTo(identity)>3.10,'reverse grip rotates the actual palm attachment')
    hero.carry.sheath(true)
    assert.equal(hero.carry.duration,.66)
    hero.carry.draw('guard')
    assert.equal(hero.carry.duration,.07)
  } finally {
    hero.dispose(); trails.mesh.geometry.dispose()
    ;(trails.mesh.material as InstanceType<typeof ShaderMaterial>).dispose()
    geometry.dispose(); material.dispose()
  }
})

test('upper-body overlays preserve gait cues and gameplay can distinguish custom weapon hooks at loop boundaries',()=>{
  const walk:ActionClipSpec={...katanaModule.locomotionSet.drawnWalk,
    events:[{t:.05,kind:'footfall'},{t:.95,kind:'footfall'}]}
  const guard:ActionClipSpec={...katanaModule.combatActions.guard, events:[{t:.6,kind:'weapon',tag:'nock'}]}
  const module={...katanaModule,locomotionSet:{...katanaModule.locomotionSet,drawnWalk:walk},
    combatActions:{...katanaModule.combatActions,guard}}
  const animator=new ProceduralAnimator(module,nodes())
  animator.apply(.008,'drawnWalk',.9,'guard',.5)
  assert.equal(animator.events.length,0)
  animator.apply(.016,'drawnWalk',.08,'guard',.61)
  assert.deepEqual(animator.eventActions,['drawnWalk','drawnWalk','guard'])
  assert.deepEqual(animator.events.map(e=>e.tag ?? e.t),[.95,.05,'nock'])
  animator.apply(0,'drawnWalk',.08,'guard',.61)
  assert.equal(animator.events.length,0)
})

test('dual module moves the secondary blade between sockets and samples its independent swept segment', async () => {
  const { Rig } = await import('../src/actors/rig')
  const { Group } = await import('three')
  const offhandBlade = { base: new Vector3(0,.015,.04), tip: new Vector3(.06,.03,.71) }
  const dual: WeaponModuleSpec = {
    ...katanaModule, id:'dual-socket-fixture', gripMode:'dual',
    buildVisuals: () => ({ weaponMesh:new Group(), offhandMesh:new Group(),
      sockets:{ bladeBase:new Vector3(), bladeTip:new Vector3(0,0,.8), offhandGripAnchor:new Vector3(), offhandBlade } }),
    combatActions:{ ...katanaModule.combatActions, cut2:{...katanaModule.combatActions.cut2, trailHand:'offhand'} },
  }
  const rig = new Rig('traveler', dual), frame = 1/120, position = new Vector3()
  try {
    rig.update(frame, position, 0, 0, true, 0)
    const mount = rig.nodes.OffhandWeapon, sweep = rig.offhandSweep!
    assert.equal(mount.parent,rig.traveler!.humanoid.sockets.leftHipScabbardSocket)
    assert.equal(rig.exposed,false)
    rig.carry.draw('manual')
    for (let i=0; i<90; i++) rig.update(frame, position, 0, 0, true, 0)
    assert.equal(mount.parent,rig.traveler!.humanoid.sockets.leftHandSocket)
    assert.ok(mount.localToWorld(offhandBlade.tip.clone()).distanceTo(sweep.b1)<1e-6)
    const last = sweep.b1.clone()
    rig.update(frame, position.set(.13,0,.12), .6, 2, true, 0, 'cut', .3, 1)
    assert.ok(sweep.b0.distanceTo(last)<1e-6)
    assert.ok(mount.localToWorld(offhandBlade.base.clone()).distanceTo(sweep.a1)<1e-6)
    assert.ok(rig.tip.distanceTo(sweep.b1)>.10)
    assert.equal(rig.traveler!.animator.current.clip.trailHand,'offhand')
  } finally { rig.dispose() }
})
