import { MathUtils, Vector3 } from 'three';
import { groundHeightAt, nearestWall, resolveCollisions, type World } from './collision';
import { CAMERA, FLIGHT, PLAYER } from './config';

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
}

export type GameEvent =
  | { type: 'launch' | 'impact' | 'land'; pos: Vector3; strength: number }
  | { type: 'boom'; pos: Vector3; strength: number; dir: Vector3 };

const MAX_PITCH = 1.55;
const BOOM_REARM_RATIO = 0.8;
const BANK_GAIN = 0.15;

function easeToward(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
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
  s.vel.lerp(targetVel, 1 - Math.exp(-FLIGHT.accel * dt));
  s.pos.addScaledVector(s.vel, dt);

  const speed = s.vel.length();
  const targetFov = i.sprint ? CAMERA.superFov : CAMERA.fov;
  s.fov = easeToward(s.fov, targetFov, 6, dt);

  const yawRate = dt > 0 ? i.yawDelta / dt : 0;
  const targetBank = yawRate * BANK_GAIN;
  s.roll = MathUtils.clamp(
    easeToward(s.roll, targetBank, 10, dt),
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
      s.vel.y = 0;
      s.mode = 'ground';
      s.wallTime = 0;
      const strength = Math.min(1, Math.max(0, downSpeed) / PLAYER.jumpVel);
      emit({ type: 'land', pos: s.pos.clone(), strength });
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
  } else if (!s.boomArmed && postSpeed < FLIGHT.boomSpeed * BOOM_REARM_RATIO) {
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
    const airBlend = 1 - Math.exp(-8 * dt);
    s.vel.x += (wishVelX - s.vel.x) * airBlend;
    s.vel.z += (wishVelZ - s.vel.z) * airBlend;
  }

  s.pos.x += s.vel.x * dt;
  s.pos.z += s.vel.z * dt;
  s.pos.y += s.vel.y * dt - 0.5 * PLAYER.gravity * dt * dt;
  s.vel.y -= PLAYER.gravity * dt;

  const ground = groundHeightAt(w, s.pos.x, s.pos.z, s.pos.y, prevFootY);
  if (s.pos.y <= ground && s.vel.y <= 0) {
    const downSpeed = -s.vel.y;
    s.pos.y = ground;
    s.vel.y = 0;
    s.mode = 'ground';
    s.wallTime = 0;
    emit({
      type: 'land',
      pos: s.pos.clone(),
      strength: Math.min(1, downSpeed / PLAYER.jumpVel),
    });
  }

  s.roll = easeToward(s.roll, 0, 12, dt);
  resolveCollisions(w, s.pos, PLAYER.radius);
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
  const hasMoveInput = move.x !== 0 || move.z !== 0;

  let jump = i.jump;
  // D-10: doubleTap toggles flight only outside wallrun (wall-jump wins in wallrun).
  if (i.doubleTap && s.mode !== 'wallrun') {
    if (s.mode === 'flying') {
      const ground = groundHeightAt(w, s.pos.x, s.pos.z, s.pos.y, prevFootY);
      s.mode = s.pos.y <= ground + 1e-3 ? 'ground' : 'air';
      s.wallSide = 0;
      s.wallTime = 0;
      jump = false;
    } else {
      s.mode = 'flying';
      s.wallSide = 0;
      s.wallTime = 0;
      s.vel.y = Math.max(s.vel.y, PLAYER.jumpVel);
      emit({ type: 'launch', pos: s.pos.clone(), strength: 1 });
      updateFlying(s, i, w, dt, prevFootY, move, emit);
      return;
    }
  }

  if (s.mode === 'flying') {
    updateFlying(s, i, w, dt, prevFootY, move, emit);
    return;
  }

  s.fov = easeToward(s.fov, CAMERA.fov, 8, dt);
  if (s.vel.length() < FLIGHT.boomSpeed * BOOM_REARM_RATIO) {
    s.boomArmed = true;
  }

  const forwardX = -Math.sin(s.yaw);
  const forwardZ = -Math.cos(s.yaw);
  const rightX = Math.cos(s.yaw);
  const rightZ = -Math.sin(s.yaw);
  const moveSpeed = i.sprint ? PLAYER.sprintSpeed : PLAYER.walkSpeed;
  const wishVelX = (forwardX * move.z + rightX * move.x) * moveSpeed;
  const wishVelZ = (forwardZ * move.z + rightZ * move.x) * moveSpeed;

  if (s.mode === 'ground') {
    s.vel.x = wishVelX;
    s.vel.z = wishVelZ;

    if (jump) {
      s.vel.y = PLAYER.jumpVel;
      s.mode = 'air';
      integrateAir(s, w, dt, prevFootY, wishVelX, wishVelZ, hasMoveInput, emit);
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

    s.roll = easeToward(s.roll, 0, 12, dt);
    resolveCollisions(w, s.pos, PLAYER.radius);
    return;
  }

  if (s.mode === 'wallrun') {
    const wall = nearestWall(w, s.pos, PLAYER.wallRunReach);

    if (i.jump) {
      const normalX = wall ? wall.normal.x : -rightX * s.wallSide;
      const normalZ = wall ? wall.normal.z : -rightZ * s.wallSide;
      s.vel.x += normalX * PLAYER.walkSpeed;
      s.vel.z += normalZ * PLAYER.walkSpeed;
      s.vel.y = PLAYER.jumpVel;
      s.mode = 'air';
      s.wallSide = 0;
      s.wallTime = 0;
      integrateAir(s, w, dt, prevFootY, wishVelX, wishVelZ, false, emit);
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
      integrateAir(s, w, dt, prevFootY, wishVelX, wishVelZ, hasMoveInput, emit);
      return;
    }

    if (hasMoveInput) {
      const intoWall = wishVelX * wall.normal.x + wishVelZ * wall.normal.z;
      const clampedInto = Math.min(0, intoWall);
      s.vel.x = wishVelX - wall.normal.x * clampedInto;
      s.vel.z = wishVelZ - wall.normal.z * clampedInto;
    }

    const wallGravity = PLAYER.gravity * PLAYER.wallRunGravityScale;
    s.pos.x += s.vel.x * dt;
    s.pos.z += s.vel.z * dt;
    s.pos.y += s.vel.y * dt - 0.5 * wallGravity * dt * dt;
    s.vel.y -= wallGravity * dt;

    s.roll = easeToward(s.roll, s.wallSide * PLAYER.wallRunRoll, 14, dt);

    const ground = groundHeightAt(w, s.pos.x, s.pos.z, s.pos.y, prevFootY);
    if (s.pos.y <= ground && s.vel.y <= 0) {
      const downSpeed = -s.vel.y;
      s.pos.y = ground;
      s.vel.y = 0;
      s.mode = 'ground';
      s.wallSide = 0;
      s.wallTime = 0;
      emit({
        type: 'land',
        pos: s.pos.clone(),
        strength: Math.min(1, downSpeed / PLAYER.jumpVel),
      });
    }

    resolveCollisions(w, s.pos, PLAYER.radius);
    return;
  }

  // s.mode === 'air'
  if (tryEnterWallRun(s, i, w, rightX, rightZ)) {
    const wallGravity = PLAYER.gravity * PLAYER.wallRunGravityScale;
    s.pos.x += s.vel.x * dt;
    s.pos.z += s.vel.z * dt;
    s.pos.y += s.vel.y * dt - 0.5 * wallGravity * dt * dt;
    s.vel.y -= wallGravity * dt;
    s.roll = easeToward(s.roll, s.wallSide * PLAYER.wallRunRoll, 14, dt);
    resolveCollisions(w, s.pos, PLAYER.radius);
    return;
  }

  integrateAir(s, w, dt, prevFootY, wishVelX, wishVelZ, hasMoveInput, emit);
}
