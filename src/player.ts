import { MathUtils, Vector3 } from 'three';
import { groundHeightAt, nearestWall, resolveCollisions, type World } from './collision';
import { CAMERA, FLIGHT, PLAYER, STUNT } from './config';
import {
  copyStuntState,
  createStuntState,
  endStunt,
  isGroundStunt,
  type StuntState,
  startStunt,
  stuntProgress,
  stuntSpeed,
} from './stunts';

export type Mode = 'ground' | 'air' | 'wallrun' | 'flying';

export interface PlayerState {
  pos: Vector3;
  vel: Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  mode: Mode;
  wallSide: -1 | 0 | 1;
  wallTime: number;
  boomArmed: boolean;
  fov: number;
  stunt: StuntState;
}

export interface Intent {
  move: { x: number; z: number };
  yawDelta: number;
  pitchDelta: number;
  sprint: boolean;
  jump: boolean;
  doubleTap: boolean;
  ascend: boolean;
  descend: boolean;
  stunt?: boolean;
}

export type GameEvent =
  | { type: 'launch' | 'impact' | 'land'; pos: Vector3; strength: number }
  | { type: 'boom'; pos: Vector3; strength: number; dir: Vector3 };

const MAX_PITCH = 1.55;

interface PlanarMove {
  rightX: number;
  rightZ: number;
  wishVelX: number;
  wishVelZ: number;
  hasInput: boolean;
}

export function createPlayerState(spawnPos = new Vector3(0, 0, 0)): PlayerState {
  return {
    pos: spawnPos.clone(),
    vel: new Vector3(0, 0, 0),
    yaw: 0,
    pitch: 0,
    roll: 0,
    mode: 'ground',
    wallSide: 0,
    wallTime: 0,
    boomArmed: true,
    fov: CAMERA.fov,
    stunt: createStuntState(),
  };
}

export function copyPlayerState(dst: PlayerState, src: PlayerState): void {
  dst.pos.copy(src.pos);
  dst.vel.copy(src.vel);
  dst.yaw = src.yaw;
  dst.pitch = src.pitch;
  dst.roll = src.roll;
  dst.mode = src.mode;
  dst.wallSide = src.wallSide;
  dst.wallTime = src.wallTime;
  dst.boomArmed = src.boomArmed;
  dst.fov = src.fov;
  copyStuntState(dst.stunt, src.stunt);
}

export function flightBobOffset(timeSec: number, speed: number): number {
  const idleFactor = MathUtils.clamp(1 - speed / FLIGHT.landSpeed, 0, 1);
  return Math.sin(timeSec * 2.2) * FLIGHT.bobAmp * idleFactor;
}

function normalizeMove(move: { x: number; z: number }): { x: number; z: number } {
  const len = Math.hypot(move.x, move.z);
  if (len > 1) {
    return { x: move.x / len, z: move.z / len };
  }
  return move;
}

function computePlanarMove(
  yaw: number,
  move: { x: number; z: number },
  sprint: boolean,
): PlanarMove {
  const forwardX = -Math.sin(yaw);
  const forwardZ = -Math.cos(yaw);
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);
  const speed = sprint ? PLAYER.sprintSpeed : PLAYER.walkSpeed;
  return {
    rightX,
    rightZ,
    wishVelX: (forwardX * move.z + rightX * move.x) * speed,
    wishVelZ: (forwardZ * move.z + rightZ * move.x) * speed,
    hasInput: move.x !== 0 || move.z !== 0,
  };
}

function rearmBoom(s: PlayerState): void {
  if (s.vel.length() < FLIGHT.boomSpeed * FLIGHT.boomRearmRatio) {
    s.boomArmed = true;
  }
}

function clearAirStuntFlags(stunt: StuntState): void {
  stunt.twistUsed = false;
  stunt.landingArmed = false;
}

function startLandingRoll(s: PlayerState): void {
  const speed = Math.hypot(s.vel.x, s.vel.z);
  const moving = speed >= 0.5;
  startStunt(
    s.stunt,
    'landingRoll',
    moving ? s.vel.x / speed : -Math.sin(s.yaw),
    moving ? s.vel.z / speed : -Math.cos(s.yaw),
    1,
    speed,
  );
}

function completeLanding(
  s: PlayerState,
  ground: number,
  downSpeed: number,
  emit: (e: GameEvent) => void,
): void {
  s.pos.y = ground;
  s.vel.y = 0;
  s.mode = 'ground';
  s.wallSide = 0;
  s.wallTime = 0;
  emit({
    type: 'land',
    pos: s.pos.clone(),
    strength: Math.min(1, Math.max(0, downSpeed) / PLAYER.jumpVel),
  });

  const { kind, queued, landingArmed, blocked } = s.stunt;
  const roll = landingArmed || (kind !== null && !isGroundStunt(kind) && queued);
  endStunt(s.stunt);
  clearAirStuntFlags(s.stunt);
  if (roll && !blocked) {
    startLandingRoll(s);
  }
}

function landIfGrounded(
  s: PlayerState,
  w: World,
  prevFootY: number,
  emit: (e: GameEvent) => void,
): void {
  const ground = groundHeightAt(w, s.pos.x, s.pos.z, s.pos.y, prevFootY);
  if (s.pos.y <= ground && s.vel.y <= 0) {
    completeLanding(s, ground, -s.vel.y, emit);
  }
}

function updateFlying(
  s: PlayerState,
  i: Intent,
  w: World,
  dt: number,
  prevFootY: number,
  move: { x: number; z: number },
  emit: (e: GameEvent) => void,
): void {
  const cosPitch = Math.cos(s.pitch);
  const forwardX = -Math.sin(s.yaw) * cosPitch;
  const forwardY = Math.sin(s.pitch);
  const forwardZ = -Math.cos(s.yaw) * cosPitch;
  const rightX = Math.cos(s.yaw);
  const rightZ = -Math.sin(s.yaw);
  const vertInput = (i.ascend ? 1 : 0) - (i.descend ? 1 : 0);

  const wish = new Vector3(
    forwardX * move.z + rightX * move.x,
    forwardY * move.z + vertInput,
    forwardZ * move.z + rightZ * move.x,
  );
  if (wish.lengthSq() > 1) {
    wish.normalize();
  }

  const maxSpeed = i.sprint ? FLIGHT.superSpeed : FLIGHT.speed;
  const targetVel = wish.multiplyScalar(maxSpeed);
  s.vel.x = MathUtils.damp(s.vel.x, targetVel.x, FLIGHT.accel, dt);
  s.vel.y = MathUtils.damp(s.vel.y, targetVel.y, FLIGHT.accel, dt);
  s.vel.z = MathUtils.damp(s.vel.z, targetVel.z, FLIGHT.accel, dt);
  s.pos.addScaledVector(s.vel, dt);

  const speed = s.vel.length();
  const targetFov = i.sprint ? CAMERA.superFov : CAMERA.fov;
  s.fov = MathUtils.damp(s.fov, targetFov, CAMERA.superFovEase, dt);

  const yawRate = dt > 0 ? i.yawDelta / dt : 0;
  const targetBank = yawRate * FLIGHT.bankGain;
  s.roll = MathUtils.clamp(
    MathUtils.damp(s.roll, targetBank, FLIGHT.bankEase, dt),
    -FLIGHT.maxBank,
    FLIGHT.maxBank,
  );

  const ground = groundHeightAt(w, s.pos.x, s.pos.z, s.pos.y, prevFootY);
  if (s.pos.y <= ground) {
    const downSpeed = -s.vel.y;
    s.pos.y = ground;

    if (downSpeed > FLIGHT.diveImpactSpeed) {
      s.vel.set(0, 0, 0);
      s.mode = 'ground';
      s.wallTime = 0;
      s.roll = 0;
      const strength = Math.min(3, downSpeed / FLIGHT.diveImpactSpeed);
      emit({ type: 'impact', pos: s.pos.clone(), strength });
      resolveCollisions(w, s.pos, PLAYER.radius);
      return;
    }
    if (speed < FLIGHT.landSpeed) {
      completeLanding(s, ground, downSpeed, emit);
      resolveCollisions(w, s.pos, PLAYER.radius);
      return;
    }
    if (s.vel.y < 0) {
      s.vel.y = 0;
    }
  }

  const beforeX = s.pos.x;
  const beforeZ = s.pos.z;
  resolveCollisions(w, s.pos, PLAYER.radius);
  const pushX = s.pos.x - beforeX;
  const pushZ = s.pos.z - beforeZ;
  const pushLen = Math.hypot(pushX, pushZ);
  if (pushLen > 0) {
    const normalX = pushX / pushLen;
    const normalZ = pushZ / pushLen;
    const intoWall = s.vel.x * normalX + s.vel.z * normalZ;
    if (intoWall < 0) {
      s.vel.x -= normalX * intoWall;
      s.vel.z -= normalZ * intoWall;
    }
  }

  const postSpeed = s.vel.length();
  if (s.boomArmed && postSpeed >= FLIGHT.boomSpeed) {
    s.boomArmed = false;
    emit({
      type: 'boom',
      pos: s.pos.clone(),
      strength: 1,
      dir: s.vel.clone().divideScalar(postSpeed),
    });
  } else if (!s.boomArmed && postSpeed < FLIGHT.boomSpeed * FLIGHT.boomRearmRatio) {
    s.boomArmed = true;
  }
}

function tryEnterWallRun(
  s: PlayerState,
  i: Intent,
  w: World,
  rightX: number,
  rightZ: number,
): boolean {
  if (!i.sprint || s.wallTime >= PLAYER.wallRunMaxTime) {
    return false;
  }
  const horizSpeed = Math.hypot(s.vel.x, s.vel.z);
  if (horizSpeed <= PLAYER.wallRunMinSpeed) {
    return false;
  }
  const wall = nearestWall(w, s.pos, PLAYER.wallRunReach);
  if (!wall) {
    return false;
  }

  const velAwayFromWall = s.vel.x * wall.normal.x + s.vel.z * wall.normal.z;
  if (velAwayFromWall > 1.0) {
    return false;
  }

  const toWallDotRight = -wall.normal.x * rightX - wall.normal.z * rightZ;
  if (Math.abs(toWallDotRight) < 0.5) {
    return false;
  }

  s.mode = 'wallrun';
  clearAirStuntFlags(s.stunt);
  s.wallSide = toWallDotRight > 0 ? 1 : -1;
  return true;
}

function integrateAir(
  s: PlayerState,
  w: World,
  dt: number,
  prevFootY: number,
  wishVelX: number,
  wishVelZ: number,
  hasMoveInput: boolean,
  emit: (e: GameEvent) => void,
): void {
  if (hasMoveInput) {
    s.vel.x = MathUtils.damp(s.vel.x, wishVelX, PLAYER.airEase, dt);
    s.vel.z = MathUtils.damp(s.vel.z, wishVelZ, PLAYER.airEase, dt);
  }

  s.pos.x += s.vel.x * dt;
  s.pos.z += s.vel.z * dt;
  s.pos.y += s.vel.y * dt - 0.5 * PLAYER.gravity * dt * dt;
  s.vel.y -= PLAYER.gravity * dt;

  landIfGrounded(s, w, prevFootY, emit);
  s.roll = MathUtils.damp(s.roll, 0, PLAYER.rollEase, dt);
  resolveCollisions(w, s.pos, PLAYER.radius);
}

function integrateWallRun(
  s: PlayerState,
  w: World,
  dt: number,
  prevFootY: number,
  emit: (e: GameEvent) => void,
): void {
  const wallGravity = PLAYER.gravity * PLAYER.wallRunGravityScale;
  s.pos.x += s.vel.x * dt;
  s.pos.z += s.vel.z * dt;
  s.pos.y += s.vel.y * dt - 0.5 * wallGravity * dt * dt;
  s.vel.y -= wallGravity * dt;

  s.roll = MathUtils.damp(
    s.roll,
    s.wallSide * PLAYER.wallRunRoll,
    PLAYER.wallRunRollEase,
    dt,
  );
  landIfGrounded(s, w, prevFootY, emit);
  resolveCollisions(w, s.pos, PLAYER.radius);
}

function updateGround(
  s: PlayerState,
  jump: boolean,
  planar: PlanarMove,
  w: World,
  dt: number,
  prevFootY: number,
  emit: (e: GameEvent) => void,
): void {
  s.vel.x = planar.wishVelX;
  s.vel.z = planar.wishVelZ;

  if (jump) {
    s.vel.y = PLAYER.jumpVel;
    s.mode = 'air';
    integrateAir(
      s,
      w,
      dt,
      prevFootY,
      planar.wishVelX,
      planar.wishVelZ,
      planar.hasInput,
      emit,
    );
    return;
  }

  s.vel.y = 0;
  s.pos.x += s.vel.x * dt;
  s.pos.z += s.vel.z * dt;

  const ground = groundHeightAt(w, s.pos.x, s.pos.z, s.pos.y, prevFootY);
  if (s.pos.y > ground + 0.05) {
    s.mode = 'air';
  } else {
    s.pos.y = ground;
  }

  s.roll = MathUtils.damp(s.roll, 0, PLAYER.rollEase, dt);
  resolveCollisions(w, s.pos, PLAYER.radius);
}

function updateWallRun(
  s: PlayerState,
  i: Intent,
  planar: PlanarMove,
  w: World,
  dt: number,
  prevFootY: number,
  emit: (e: GameEvent) => void,
): void {
  const wall = nearestWall(w, s.pos, PLAYER.wallRunReach);

  if (i.jump) {
    const normalX = wall ? wall.normal.x : -planar.rightX * s.wallSide;
    const normalZ = wall ? wall.normal.z : -planar.rightZ * s.wallSide;
    s.vel.x += normalX * PLAYER.walkSpeed;
    s.vel.z += normalZ * PLAYER.walkSpeed;
    s.vel.y = PLAYER.jumpVel;
    s.mode = 'air';
    s.wallSide = 0;
    s.wallTime = 0;
    integrateAir(s, w, dt, prevFootY, planar.wishVelX, planar.wishVelZ, false, emit);
    return;
  }

  s.wallTime += dt;
  const horizSpeed = Math.hypot(s.vel.x, s.vel.z);
  if (
    !i.sprint ||
    !wall ||
    s.wallTime >= PLAYER.wallRunMaxTime ||
    horizSpeed < PLAYER.wallRunMinSpeed * 0.5
  ) {
    s.mode = 'air';
    s.wallSide = 0;
    integrateAir(
      s,
      w,
      dt,
      prevFootY,
      planar.wishVelX,
      planar.wishVelZ,
      planar.hasInput,
      emit,
    );
    return;
  }

  if (planar.hasInput) {
    const intoWall = planar.wishVelX * wall.normal.x + planar.wishVelZ * wall.normal.z;
    const clampedInto = Math.min(0, intoWall);
    s.vel.x = planar.wishVelX - wall.normal.x * clampedInto;
    s.vel.z = planar.wishVelZ - wall.normal.z * clampedInto;
  }

  integrateWallRun(s, w, dt, prevFootY, emit);
}

function updateAir(
  s: PlayerState,
  i: Intent,
  planar: PlanarMove,
  w: World,
  dt: number,
  prevFootY: number,
  emit: (e: GameEvent) => void,
): void {
  if (tryEnterWallRun(s, i, w, planar.rightX, planar.rightZ)) {
    integrateWallRun(s, w, dt, prevFootY, emit);
    return;
  }

  integrateAir(
    s,
    w,
    dt,
    prevFootY,
    planar.wishVelX,
    planar.wishVelZ,
    planar.hasInput,
    emit,
  );
}

interface StuntStep {
  intent: Intent;
  move: { x: number; z: number };
  planar: PlanarMove;
  world: World;
  dt: number;
  prevFootY: number;
  emit: (e: GameEvent) => void;
}

function startWallFlip(s: PlayerState, step: StuntStep): void {
  const wall = nearestWall(step.world, s.pos, PLAYER.wallRunReach);
  const dirX = wall ? wall.normal.x : -step.planar.rightX * s.wallSide;
  const dirZ = wall ? wall.normal.z : -step.planar.rightZ * s.wallSide;
  startStunt(s.stunt, 'wallFlip', dirX, dirZ, s.wallSide < 0 ? -1 : 1, 0);
  s.vel.set(dirX * STUNT.wallFlipOut, STUNT.wallFlipUp, dirZ * STUNT.wallFlipOut);
  s.mode = 'air';
  s.wallSide = 0;
  s.wallTime = 0;
}

function startAirStunt(s: PlayerState, step: StuntStep, fromQueue: boolean): boolean {
  const { stunt, pos, vel } = s;
  const ground = groundHeightAt(step.world, pos.x, pos.z, pos.y, step.prevFootY);
  if (vel.y <= -STUNT.landingArmFallSpeed && pos.y - ground <= STUNT.landingArmHeight) {
    stunt.landingArmed = true;
    return false;
  }
  if (!stunt.twistUsed) {
    const side = step.move.x < 0 ? -1 : 1;
    startStunt(stunt, 'aerialTwist', -Math.sin(s.yaw), -Math.cos(s.yaw), side, 0);
    stunt.twistUsed = true;
    return true;
  }
  if (fromQueue) {
    stunt.landingArmed = true;
  }
  return false;
}

function startGroundStunt(s: PlayerState, step: StuntStep): void {
  const { move, planar, intent } = step;
  if (intent.sprint && move.z > 0) {
    const speed = Math.hypot(planar.wishVelX, planar.wishVelZ);
    startStunt(
      s.stunt,
      'slide',
      planar.wishVelX / speed,
      planar.wishVelZ / speed,
      1,
      speed,
    );
  } else if (move.x !== 0) {
    const side = move.x > 0 ? 1 : -1;
    startStunt(s.stunt, 'sideRoll', planar.rightX * side, planar.rightZ * side, side, 0);
  } else {
    startStunt(s.stunt, 'sweep', -Math.sin(s.yaw), -Math.cos(s.yaw), 1, 0);
  }
}

function tryStartStunt(s: PlayerState, step: StuntStep, fromQueue: boolean): boolean {
  if (s.stunt.blocked) return false;
  switch (s.mode) {
    case 'flying':
      return false;
    case 'wallrun':
      startWallFlip(s, step);
      return true;
    case 'air':
      return startAirStunt(s, step, fromQueue);
    case 'ground':
      startGroundStunt(s, step);
      return true;
  }
}

function finishStunt(s: PlayerState, step: StuntStep): void {
  if (endStunt(s.stunt)) {
    tryStartStunt(s, step, true);
  }
}

function stepGroundStunt(s: PlayerState, step: StuntStep): void {
  const { world, dt, prevFootY } = step;
  const { stunt } = s;
  stunt.time += dt;
  const speed = stuntSpeed(stunt);
  s.vel.set(stunt.dirX * speed, 0, stunt.dirZ * speed);
  s.pos.x += s.vel.x * dt;
  s.pos.z += s.vel.z * dt;
  const ground = groundHeightAt(world, s.pos.x, s.pos.z, s.pos.y, prevFootY);
  s.roll = MathUtils.damp(s.roll, 0, PLAYER.rollEase, dt);

  if (s.pos.y > ground + 0.05) {
    s.mode = 'air';
    resolveCollisions(world, s.pos, PLAYER.radius);
    finishStunt(s, step);
    return;
  }

  s.pos.y = ground;
  resolveCollisions(world, s.pos, PLAYER.radius);
  if (stuntProgress(stunt) >= 1) {
    finishStunt(s, step);
  }
}

function stepAirStunt(s: PlayerState, step: StuntStep): void {
  const { planar, world, dt, prevFootY, emit } = step;
  s.stunt.time += dt;
  integrateAir(
    s,
    world,
    dt,
    prevFootY,
    planar.wishVelX,
    planar.wishVelZ,
    s.stunt.kind === 'aerialTwist' && planar.hasInput,
    emit,
  );
  if (s.mode === 'ground') return;
  if (stuntProgress(s.stunt) >= 1) {
    finishStunt(s, step);
  }
}

function stepStunt(s: PlayerState, step: StuntStep): void {
  if (isGroundStunt(s.stunt.kind)) {
    stepGroundStunt(s, step);
  } else {
    stepAirStunt(s, step);
  }
}

function tryMoveByStunt(s: PlayerState, step: StuntStep, jump: boolean): boolean {
  const { stunt } = s;
  const press = step.intent.stunt === true;
  if (stunt.kind === null) {
    if (!press || !tryStartStunt(s, step, false)) return false;
  } else {
    const progress = stuntProgress(stunt);
    if (press && progress >= STUNT.chainFrom) {
      stunt.queued = true;
    }
    if (isGroundStunt(stunt.kind) && jump && progress >= STUNT.jumpCancelFrom) {
      endStunt(stunt);
      return false;
    }
  }
  stepStunt(s, step);
  return true;
}

export function updatePlayer(
  s: PlayerState,
  i: Intent,
  w: World,
  dt: number,
  emit: (e: GameEvent) => void,
): void {
  s.yaw += i.yawDelta;
  s.pitch = MathUtils.clamp(s.pitch + i.pitchDelta, -MAX_PITCH, MAX_PITCH);

  const prevFootY = s.pos.y;
  const move = normalizeMove(i.move);
  let jump = i.jump;

  if (i.doubleTap && s.mode !== 'wallrun') {
    if (s.mode === 'flying') {
      const ground = groundHeightAt(w, s.pos.x, s.pos.z, s.pos.y, prevFootY);
      s.mode = s.pos.y <= ground + 1e-3 ? 'ground' : 'air';
      s.wallSide = 0;
      s.wallTime = 0;
      jump = false;
    } else {
      s.mode = 'flying';
      endStunt(s.stunt);
      clearAirStuntFlags(s.stunt);
      s.wallSide = 0;
      s.wallTime = 0;
      s.vel.y = Math.max(s.vel.y, PLAYER.jumpVel);
      emit({ type: 'launch', pos: s.pos.clone(), strength: 1 });
    }
  }

  if (s.mode === 'flying') {
    updateFlying(s, i, w, dt, prevFootY, move, emit);
    return;
  }

  s.fov = MathUtils.damp(s.fov, CAMERA.fov, CAMERA.fovEase, dt);
  const planar = computePlanarMove(s.yaw, move, i.sprint);
  const step = { intent: i, move, planar, world: w, dt, prevFootY, emit };
  if (tryMoveByStunt(s, step, jump)) {
    rearmBoom(s);
    return;
  }

  switch (s.mode) {
    case 'ground':
      updateGround(s, jump, planar, w, dt, prevFootY, emit);
      break;
    case 'wallrun':
      updateWallRun(s, i, planar, w, dt, prevFootY, emit);
      break;
    case 'air':
      updateAir(s, i, planar, w, dt, prevFootY, emit);
      break;
  }

  rearmBoom(s);
}
