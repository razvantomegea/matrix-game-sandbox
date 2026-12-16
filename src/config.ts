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
