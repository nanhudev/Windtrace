export const WIND_SLASH_STAGE = 4
export const IAI_STAGE = 5
export const AIR_IAI_STAGE = 6
export const TUNE = {
  step: 1 / 120,
  maxFrame: 0.1,
  move: {
    speed: 9.4,
    combatSpeed: 6.7,
    groundAccel: 74,
    airAccel: 25,
    brake: 85,
    turn: 18,
    jump: 8.6,
    gravity: 25,
    coyote: 0.095,
    buffer: 0.14,
  },
  dodge: { duration: 0.26, invulnerable: 0.18, cooldown: 0.55, speed: 14.5, hitstunLock: 0.075 },
  camera: {
    fov: 72,
    distance: 5.3,
    pitch: 0.285,
    framingTilt: 0.105,
    sensitivity: 0.00235,
    minPitch: -0.25,
    maxPitch: 1.1,
    firstPerson: { eyeHeight: 1.62, minPitch: -1.22, maxPitch: 1.22 },
  },
  combat: {
    inputBuffer: 0.24,
    comboGrace: 0.28,
    skillBuffer: 0.21,
    assistStep: 0.34,
    assistSpeed: 3.2,
    guardWindow: 0.21,
    guardPose: 0.32,
    guardRaise: 0.12,
    blockDamage: 0.3,
    whiteLead: 0.24,
    apexHold: 0.09,
    cueReserve: 0.035,
    parryStop: 0.075,
    blockHalfAngle: (75 * Math.PI) / 180,
    guardRecovery: 0.48,
    slow: 0.27,
    slowDuration: 0.78,
    counterGrace: 0.88,
    stagger: 0.15,
    damageSpacing: 0.087,
    damagePairTime: 1.2,
    damageProtection: 0.55,
    counterRange: 4.8,
    counterSpeed: 25,
    assistRange: 3.5,
    assistHalfAngle: Math.PI / 4,
    assistTurn: 10,
    breakTime: 1.25,
    heavyBreakTime: 1.65,
    parryActorRate: 0.9,
    riposteHitRelease: 0.17,
    riposteEndRelease: 0.12,
    filmFadeIn: 31,
    filmFadeOut: 12,
    filmSlowThreshold: 0.02,
    cameraPush: 0.24,
    cameraShoulder: 0.12,
    cameraFovPulse: 2,
    attacks: [
      {
        duration: 0.34,
        open: 0.245,
        close: 0.56,
        chain: 0.54,
        guardCancel: 0.49,
        hitCancel: 0.425,
        damage: 23,
        push: 0.3,
      },
      {
        duration: 0.4,
        open: 0.245,
        close: 0.57,
        chain: 0.55,
        guardCancel: 0.51,
        hitCancel: 0.45,
        damage: 27,
        push: 0.48,
      },
      {
        duration: 0.54,
        open: 0.25,
        close: 0.61,
        chain: 0.69,
        guardCancel: 0.54,
        hitCancel: 0.49,
        damage: 38,
        push: 1.15,
      },
    ],
    iai: { duration: 0.36, open: 0.30, close: 0.62, chain: 0.54, guardCancel: 0.50, hitCancel: 0.45, damage: 24 },
    airIai: { duration: 0.33, open: 0.23, close: 0.75, guardCancel: 0.70, hitCancel: 0.59, damage: 24 },
    counter: { duration: 0.35, open: 0.11, close: 0.64, guardCancel: 0.69, hitCancel: 0.51, damage: 62 },
    windSlash: {
      duration: 0.53,
      open: 0.24,
      close: 0.70,
      damageByRank: { normal: 32, elite: 38, boss: 34 },
      executeRatio: { normal: 0.2, elite: 0.1, boss: 0 },
    },
  },
  carry: {
    attackDraw: 0.11,
    guardDraw: 0.12,
    alertDraw: 0.26,
    sheath: 0.92,
    sheathSlow: 0.53,
    idle: 7,
  },
  debris: {
    gravity: 9.81,
    friction: 0.84,
    bounce: 0.04,
    linearDamping: 0.21,
    angularDamping: 1.35,
    density: 78,
    armorDensity: 140,
    separation: 2.38,
    armorSeparation: 1.62,
    bladeSpeed: 1.55,
    motionCarry: 0.63,
    sleepRetention: 4.2,
    lifetime: 6.5,
  },
  map: { extent: 90, segments: 100 },
  health: 100,
} as const
export function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v))
}
export function approach(a: number, b: number, n: number) {
  return a < b ? Math.min(a + n, b) : Math.max(a - n, b)
}
export function deltaAngle(a: number, b: number) {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a))
}
export function damp(a: number, b: number, rate: number, dt: number) {
  return a + (b - a) * (1 - Math.exp(-rate * dt))
}
export function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}
