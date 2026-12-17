export const LOOP = {
  fixedDt: 1 / 120,
  maxFrameSec: 0.25,
} as const;

export const INPUT = {
  doubleTapMs: 280,
  mouseSens: 0.002,
} as const;

export const PLAYER = {
  walkSpeed: 7,
  sprintSpeed: 16,
  jumpVel: 14,
  gravity: 30,
  eyeHeight: 1.7,
  radius: 0.4,
  wallRunMinSpeed: 9,
  wallRunReach: 0.8,
  wallRunGravityScale: 0.15,
  wallRunRoll: 0.12,
  wallRunMaxTime: 1.6,
  airEase: 8,
  rollEase: 12,
  wallRunRollEase: 14,
} as const;

export const FLIGHT = {
  speed: 40,
  superSpeed: 220,
  boomSpeed: 150,
  boomRearmRatio: 0.8,
  accel: 4,
  landSpeed: 6,
  diveImpactSpeed: 60,
  maxBank: 0.5,
  bankGain: 0.15,
  bankEase: 10,
  bobAmp: 0.15,
} as const;

export const CAMERA = {
  fov: 75,
  superFov: 100,
  fovEase: 8,
  superFovEase: 6,
  tpDistance: 3.2,
  tpSuperDistance: 4.6,
  tpShoulderOffset: 0.42,
  tpPivotHeight: 1.52,
  tpHeightOffset: 0.26,
  tpLookDistance: 16,
  tpCollisionRadius: 0.22,
  transitionEase: 10,
  tpPullInEase: 28,
  tpRecoverEase: 8,
  tpSuperFovBoost: 6,
  fpHideThreshold: 0.35,
} as const;

export const CIVILIAN = {
  count: 20,
  radius: 0.36,
  walkSpeedMin: 1.15,
  walkSpeedMax: 1.75,
  fleeSpeed: 4.8,
  activeRadius: 95,
  spawnMinRadius: 18,
  lookUpRadius: 45,
  panicRadius: 55,
  lookUpSec: 2.2,
  fleeSec: 4.5,
} as const;

export const ATMOSPHERE = {
  dayTransitionEase: 2.2,
  wetTransitionEase: 1.8,
  sunElevationDeg: 38,
  sunAzimuthDeg: 145,
  dayFogColor: 0x9ab8cc,
  dayFogDensity: 0.00085,
  nightEnvIntensity: 0.55,
  dayEnvIntensity: 1.15,
} as const;

export const POST = {
  bloomStrength: 0.28,
  bloomRadius: 0.35,
  bloomThreshold: 0.92,
  gradeEase: 4,
  vignetteIntensity: 0.22,
  fpsFallbackThreshold: 55,
  fpsWarmupSec: 5,
  fpsMinSamples: 120,
  fpsCooldownSec: 5,
} as const;

export const TIME = {
  worldSlow: 0.15,
  playerSlow: 0.45,
  easeSec: 0.35,
  drainPerSec: 0.12,
  refillPerSec: 0.06,
  minFocus: 0.1,
} as const;

export const CITY = {
  blocksX: 20,
  blocksZ: 20,
  blockSize: 60,
  streetWidth: 20,
  minFootprint: 16,
  minH: 30,
  maxH: 260,
  seed: 1999,
} as const;

export const RAIN = {
  count: 10000,
  area: 120,
} as const;

export const FOG = {
  color: 0x0a140c,
  density: 0.0045,
} as const;

export const FX = {
  launchShake: 0.6,
  boomShake: 0.3,
  impactShake: 0.9,
  landShake: 0.15,
  maxDecals: 16,
} as const;

export const COMBAT = {
  comboSteps: 4,
  strikeWindupSec: 0.05,
  strikeActiveSec: 0.07,
  strikeRecoverySec: 0.1,
  finisherRecoverySec: 0.2,
  comboWindowSec: 0.32,
  bufferWindowSec: 0.18,
  kickWindupSec: 0.08,
  kickActiveSec: 0.1,
  kickRecoverySec: 0.22,
  meleeRange: 2.6,
  kickRange: 3.1,
  meleeCosHalfAngle: 0.55,
  punchDamage: 0.18,
  finisherDamage: 0.32,
  kickDamage: 0.35,
  counterDamageMultiplier: 1.5,
  punchKnockback: 3.5,
  finisherKnockback: 7.5,
  kickKnockback: 11,
  parryWindowSec: 0.18,
  guardCooldownSec: 0.12,
  hitStopSec: 0.06,
  strikePeakFraction: 1 / 1.35,
  lungeStopGapM: 0.4,
  lungeMaxM: { punch: 0.35, elbow: 0.6, finisher: 0.45, kick: 0.4 },
  stanceHoldSec: 2.5,
  recoverySettleSec: 0.18,
  counterWindowSec: 0.65,
  bulletDamage: 0.1,
  guardedDamageFactor: 0.2,
  regenDelaySec: 3,
  regenPerSec: 0.35,
} as const;

export const PROJECTILE = {
  maxCount: 48,
  speed: 38,
  maxLifetimeSec: 4,
  hitRadius: 0.45,
  burstCount: 3,
  burstIntervalSec: 0.12,
  freezeRange: 14,
  freezeCosHalfAngle: 0.5,
  freezeJitter: 0.035,
  rippleIntervalSec: 0.06,
} as const;

export const AGENT = {
  count: 4,
  radius: 0.42,
  height: 1.86,
  maxHealth: 1,
  detectRange: 150,
  patrolSpeed: 1.6,
  closeSpeed: 6,
  sprintSpeed: 18,
  sprintMinDist: 8,
  meleeEngageRange: 2.2,
  meleeReach: 2.6,
  meleeCosHalfAngle: 0.5,
  meleeWindupSec: 0.26,
  meleeActiveSec: 0.08,
  meleeRecoverySec: 0.22,
  meleeComboMin: 2,
  meleeComboMax: 3,
  meleeDamage: 0.12,
  guardPushbackDist: 0.6,
  rangedMinDist: 8,
  rangedMaxDist: 60,
  drawSec: 0.25,
  fireHoldSec: 0.6,
  fireIntervalSec: 0.9,
  fireIntervalJitterSec: 0.3,
  aimSpread: 0.025,
  bulletDamage: 0.14,
  leapTriggerRise: 1.5,
  leapMaxRise: 45,
  leapMaxRun: 35,
  leapApexClearance: 4,
  leapApexMaxClearance: 12,
  leapReplanSec: 0.5,
  leapMinGain: 5,
  dodgeChance: 0.35,
  dodgeCooldownSec: 1.6,
  dodgeDistance: 3.5,
  dodgeSec: 0.18,
  ghostCount: 4,
  ghostFadeSec: 0.35,
  staggerSec: 0.9,
  knockbackScale: 1.6,
  kickLaunchUp: 6,
  finisherLaunchUp: 3,
  groundDrag: 6,
  slamSpeed: 11,
  slamDamage: 0.15,
  impactRadius: 12,
  impactPush: 8,
  impactLaunchUp: 5,
  downedSec: 1.2,
  recoverSec: 0.5,
  respawnDelaySec: 3,
  morphSec: 0.6,
  takeoverRadius: 60,
  lostDistance: 120,
  lostSec: 6,
  spawnMinDist: 35,
  spawnMaxDist: 70,
  spawnSamples: 24,
  threatFlankDist: 15,
  threatArcThrottleSec: 0.8,
} as const;

export const CODE_VISION = {
  ease: 5,
  layer: 1,
  neoLayer: 2,
  depthScale: 0.5,
  rainColumnsPerMeter: 1.5,
  rainSpeed: 6,
  gridMeters: 4,
  humGain: 0.04,
} as const;

export const DEATH = {
  dyingSec: 1.2,
  timeScale: 0.25,
  eyeDrop: 1.3,
  roll: 0.6,
} as const;
