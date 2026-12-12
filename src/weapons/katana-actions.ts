import { TUNE } from '../core/config'
import { katanaRootCurve, strokes } from './katana-curves'
import type { ActionClipSpec, ActionEvent, ActionKeyframe, ActionWindows, CombatActionId, Easing,
  LocomotionId, LocomotionPoseSet, Triple, WeaponHandMode } from './module'

const zero: Triple = [0, 0, 0]
const lowGrip: Triple = [-.23, .988, .31]
const lowBlade: Triple = [-1.08, -.50, -.31]
const chudanGrip: Triple = [-.078, 1.194, .379]
const chudanBlade: Triple = [-1.46, .38, .48]
const noWindows: ActionWindows = { activeHit:null, comboCancel:null, dodgeParryCancel:null, trailActive:null }

function key(t: number, bones: ActionKeyframe['bones'], hilt: Triple, bladeAngles: Triple,
  twoHandGripWeight: number, easing: Easing = 'smooth', pelvisOffset: Triple = zero,
  weaponHandMode: WeaponHandMode = 'right_hand'): ActionKeyframe {
  return { t, bones, hilt, bladeAngles, twoHandGripWeight, easing, pelvisOffset, weaponHandMode }
}

function clip(duration: number, keyframes: readonly ActionKeyframe[], events: readonly ActionEvent[] = [],
  layer: ActionClipSpec['layer'] = 'upper', crossFade = .095): ActionClipSpec {
  return { duration, keyframes, events, layer, crossFade, rootMotionCurve: [], windows:noWindows }
}

const tuning = [ ...TUNE.combat.attacks, TUNE.combat.counter, TUNE.combat.charged, TUNE.combat.iai, TUNE.combat.airIai ]
export const katanaStages = ['cut1','cut2','cut3','counter','charged','iai','airIai'] as const
// The key poses describe the body, the authored signed edge curve describes its full
// swept path, and the independent displacement curve only moves the physical root.
function stroke(stage: number, wind: Triple, release: Triple, sink: number, impact: number): ActionClipSpec {
  const spec = tuning[stage], path = strokes[stage], chainable = stage < 2 || stage === 5
  const incoming = Math.sign(path.span), weight = stage === 5 ? 0 : 1
  const frames = [
    key(0, { Chest:[0,-.025*incoming,0] }, lowGrip, lowBlade, weight),
    // The hips load before the shoulders turn. Give the return its own
    // beat so cancelling into the next action never needs a trip to idle.
    key(spec.open*.39, { Pelvis:[-.041,.078*incoming,0], Spine:[.029,wind[1]*.28,0],
      Chest:[wind[0]*.2,wind[1]*.28,wind[2]*.26], Head:[.013,-wind[1]*.18,0] },
      lowGrip, lowBlade, weight, 'smooth',[-sink*.38*incoming,-sink*.54,-.006]),
    key(spec.open*.89, { Chest:wind, ClavR:[-.055,0,.074*incoming], ClavL:[.035,0,-.051*incoming],
      Pelvis:[-.029, .046*incoming,.023*incoming], Head:[.025,-wind[1]*.40,0] },
      lowGrip, lowBlade, weight, 'anticipate', [-sink*incoming,-sink,.007]),
    key(spec.open+.135, { Chest:release, Spine:[.044,release[1]*.33,0], Head:[-.038,-release[1]*.38,0],
      Pelvis:[.03,-.055*incoming,-.022*incoming] }, chudanGrip, chudanBlade, weight, 'snapOut', [sink*incoming,-sink*.35,.016]),
    key(spec.close, { Chest:[release[0]*.78,release[1]*.85,release[2]*.75],
      Spine:[.015,0,-.026*incoming], ClavR:[.024,.069*incoming,0], Head:[-.023,-release[1]*.28,0] },
      chudanGrip, chudanBlade, stage === 5 ? .26 : 1, 'overshoot'),
    key(spec.close+(.82-spec.close)*.42, {
      Chest:[release[0]*.48,release[1]*.46,release[2]*.53],
      ClavR:[.038,.053*incoming,-.026*incoming], Pelvis:[0,.035*incoming,0],
      Head:[-.01,-release[1]*.15,0] },chudanGrip,chudanBlade,stage===5?.38:1,'smooth',
      [sink*.36*incoming,-sink*.18,.008]),
    key(.82, { Chest:[.014,-.024*incoming,-.011*incoming], ClavR:[0,.021*incoming,0] },
      chudanGrip, chudanBlade, stage === 5 ? .54 : 1, 'smooth'),
    key(1, { Chest:[.014,0,0] }, lowGrip, lowBlade, .84, 'smooth'),
  ]
  const events: ActionEvent[] = [
    { t:spec.open*.72, kind:'footfall', magnitude:stage === 6 ? 0 : .48 },
    { t:Math.max(0,spec.open-.035/spec.duration), kind:'swish', magnitude:stage === 2 ? 1 : .78 },
    { t:spec.open, kind:'hitstop', on:'contact', magnitude:impact },
    { t:spec.open, kind:'cameraImpulse', on:'contact', direction:[incoming,.18,.24], magnitude:stage === 2 ? .16 : .08 },
  ]
  events.sort((a,b)=>a.t-b.t)
  const heavy=stage===2, leftLead=stage===1
  return { ...clip(spec.duration,frames,events,'full',.060), damage:spec.damage,
    drive:{ hip:heavy ? .55 : .42, shoulder:heavy ? .66 : .49, load:heavy ? 1 : .7, wrist:stage>=2 ? 10.5 : 7.6 },
    footwork:[{foot:leftLead?'L':'R',swing:[heavy?.24:.10,.48],extension:.39},
      {foot:leftLead?'R':'L',swing:heavy?[.018,.29]:[.46,.95],extension:heavy?-.24:-.10}],
    rootMotionCurve:katanaRootCurve(stage),
    sweep:{ ...path, rollSign:stage===1 || stage===5 ? -1 : 1, hiltOrigin:[0,1.138,.31], hiltRadius:[.17,.27,.13], hiltLift:stage===4 ? .095 : 0, delay:.012 },
    windows:{ activeHit:[spec.open,spec.close], trailActive:[spec.open, Math.min(1,spec.close+.1)],
      comboCancel:chainable ? [spec.close,1] : null,
      comboCancelOnHit:chainable && 'chain' in spec ? [spec.chain,1] : null,
      dodgeParryCancel:[spec.guardCancel,1], dodgeParryCancelOnHit:[spec.hitCancel,1] },
  }
}

const counter = stroke(3,[-.074,-.162,.074],[.095,.167,-.098],.027,.072)
const sheathFrames = [
  key(0,{ Chest:[.015,-.06,.015] },lowGrip,lowBlade,.68),
  key(.14,{ Chest:[.03,-.09,0], ForeL:[-.045,0,0] },[-.22,1.04,.31],[-1.6,-.21,-.52],.26,'snapOut'),
  key(.48,{ Chest:[.04,.13,.012], Head:[.064,-.06,0] },[.005,1.11,.40],[-1.02,-.39,-.3],0,'smooth'),
  key(.80,{ Chest:[.03,.086,0], Head:[.043,-.025,0] },[.12,1.015,.29],[-.91,-.29,-.21],0),
  key(.86,{ Chest:[.018,.069,0] },[.14,1.005,.28],[-.9,-.27,-.20],0,'snapOut',zero,'sheathed'),
  key(1,{},lowGrip,lowBlade,0,'smooth',zero,'sheathed'),
]

export const katanaActions: Record<CombatActionId, ActionClipSpec> = {
  cut1:stroke(0,[-.065,-.156,.074],[.086,.14,-.081],.017,.029),
  cut2:stroke(1,[.084,.132,-.071],[-.080,-.148,.088],.022,.033),
  cut3:stroke(2,[-.044,-.167,.096],[.097,.175,-.092],.034,.059),
  counter,
  execution:{ ...counter, keyframes:counter.keyframes.map((frame,i) => i === 2 ? {
    ...frame, bones:{ ...frame.bones, Chest:[.10,.13,-.07], Head:[.02,-.05,0] }, pelvisOffset:[0,-.019,.018] } : frame),
    events:counter.events.map(e=>e.kind==='hitstop' ? {...e,magnitude:.103} : e) },
  charged:stroke(4,[-.12,-.10,.08],[.108,.125,-.084],.025,.053),
  iai:stroke(5,[.036,.11,-.046],[.045,-.119,.029],.017,.062),
  airIai:stroke(6,[-.10,-.047,.011],[.106,.046,-.022],0,.062),
  guard:clip(TUNE.combat.guardRaise,[
    key(0,{},[-.12,1.08,.356],[-1.09,.035,.12],1),
    key(.66,{ Chest:[.04,-.06,-.024], Head:[-.032,.03,0],ClavR:[-.035,0,-.022] },
      [-.085,1.213,.40],[-1.39,.455,.53],1,'snapOut'),
    key(1,{ Chest:[.019,-.029,0], Head:[-.018,.014,0],ClavL:[.015,0,-.025] },chudanGrip,chudanBlade,1),
  ],[],'upper',.06),
  parry:{ ...clip(.22,[
    key(0,{},chudanGrip,chudanBlade,1),
    key(.24,{ Chest:[-.058,.09,-.055], Spine:[-.026,.03,.014], Head:[.037,-.055,0],
      ClavR:[-.028,-.066,.034] },[-.036,1.253,.392],[-1.04,.75,.155],1,'snapOut'),
    key(.59,{ Chest:[.021,.035,-.018],ClavL:[0,.027,-.028] },[-.068,1.207,.385],[-1.32,.475,.37],1,'overshoot'),
    key(1,{},chudanGrip,chudanBlade,1),
  ],[],'upper',.06),
    // On release, bring both hands around the crossed left lapel before the
    // hilt settles at the hip. Contact and the follow-up cut keep their edge.
    hiltRecovery:{ offset:[.055,0,.005], seconds:[[.153,0,0],[.203,1,0],[.210,1,0],[.273,0,0]] },
  },
  draw:clip(TUNE.carry.alertDraw,[
    key(0,{ Chest:[0,.022,0] },[.16,.985,.22],[-.92,-.45,-.35],0,'smooth',zero,'sheathed'),
    key(.27,{ Chest:[.018,.074,0],Head:[.018,-.022,0] },[.07,1.04,.30],[-1.03,-.34,-.32],0,'anticipate'),
    key(.72,{ Chest:[-.015,-.036,.014] },[-.12,1.11,.38],[-1.12,-.27,-.29],.25,'snapOut'),
    key(1,{},lowGrip,lowBlade,.74),
  ],[{ t:0,kind:'draw' }]),
  sheath:clip(TUNE.carry.sheath,sheathFrames,[{t:.14,kind:'flick'},{t:.52,kind:'scrape'},{t:.86,kind:'seat'}]),
  dodge:clip(TUNE.dodge.duration,[
    key(0,{},lowGrip,lowBlade,.3),
    key(.21,{ Chest:[.084,-.084,-.035], Pelvis:[.025,.038,0], Head:[-.055,.044,0] },
      [-.35,.73,.17],[-2.10,-.15,-2.28],0,'snapOut',[0,-.013,0],'reverse_grip'),
    key(.68,{ Chest:[.056,-.06,-.021] },[-.35,.765,.17],[-2.10,-.15,-2.28],0,'smooth',zero,'reverse_grip'),
    key(1,{},lowGrip,lowBlade,.3,'smooth'),
  ],[],'full',.065),
}

function locomotion(armed: boolean, name: string): ActionClipSpec {
  const weight = armed ? .74 : 0, hand = armed ? 'right_hand' : 'sheathed'
  const speed = name==='Walk' ? .45 : name==='Run' ? .8 : name==='Sprint' ? 1 : 0
  const air = name==='Jump', landing = name==='Land'
  const low = landing ? -.022 : 0, grip: Triple = [-.23-.043*speed,.988+low-.052*speed,.31-.08*speed]
  const orient: Triple = [-1.08-.44*speed,-.50+.17*speed,-.31-.18*speed]
  const frame = (t: number, step: number) => key(t,{
    Chest:[.024*speed+.051*Number(landing),.033*step*speed,.019*step*speed],
    Spine:[.018*Number(air),0,0], Head:[-.02*speed,0,0],
    ThighL:[.034*step*speed,0,-.018], ThighR:[-.034*step*speed,0,.018],
    ForeL:[-.028*speed,0,0], ForeR:[-.028*speed,0,0],
  },grip,orient,weight,'smooth',[0,low,0],hand)
  return clip(speed>0 ? .98-.46*speed : 1, [frame(0,0),frame(.25,1),frame(.75,-1),frame(1,0)], [],'full',.105)
}
export const katanaLocomotion = {} as LocomotionPoseSet
for (const stance of ['sheathed','drawn']) for (const gait of ['Idle','Walk','Run','Sprint','Jump','Land'])
  katanaLocomotion[(stance+gait) as LocomotionId] = locomotion(stance==='drawn',gait)
