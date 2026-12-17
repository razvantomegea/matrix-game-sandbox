import { MathUtils, Vector3 } from 'three';
import { raycastWorld, type World } from './collision';
import { CAMERA, FLIGHT, PLAYER } from './config';
import type { Mode } from './player';

export type CameraViewMode = 'fp' | 'tp';
export type NeoRenderMode = 'shadow-only' | 'visible';

export interface CameraRigState {
  targetMode: CameraViewMode;
  blend: number;
  currentFraction: number;
}

export interface CameraFrameInput {
  interpolatedPos: Vector3;
  eyePos: Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  baseFov: number;
  mode: Mode;
  speed: number;
  shakeOffset: Vector3;
  punchOffset: Vector3;
}

export interface CameraFramePose {
  position: Vector3;
  pitch: number;
  yaw: number;
  roll: number;
  fov: number;
  showFirstPersonRig: boolean;
  neoRenderMode: NeoRenderMode;
}

export function createCameraRigState(): CameraRigState {
  return { targetMode: 'fp', blend: 0, currentFraction: 1 };
}

export function toggleCameraMode(rig: CameraRigState): CameraViewMode {
  rig.targetMode = rig.targetMode === 'fp' ? 'tp' : 'fp';
  return rig.targetMode;
}

export function computeCameraFrame(
  rig: CameraRigState,
  input: CameraFrameInput,
  world: World,
  dt: number,
): CameraFramePose {
  const targetBlend = rig.targetMode === 'tp' ? 1 : 0;
  rig.blend = MathUtils.damp(rig.blend, targetBlend, CAMERA.transitionEase, dt);
  if (Math.abs(rig.blend - targetBlend) < 1e-3) {
    rig.blend = targetBlend;
  }

  const superRatio =
    input.mode === 'flying'
      ? MathUtils.clamp(
          (input.speed - FLIGHT.speed) / (FLIGHT.superSpeed - FLIGHT.speed),
          0,
          1,
        )
      : 0;

  const desiredDist = MathUtils.lerp(
    CAMERA.tpDistance,
    CAMERA.tpSuperDistance,
    superRatio,
  );
  const shoulder = CAMERA.tpShoulderOffset * (1 - superRatio * 0.85);

  const pivot = new Vector3(
    input.interpolatedPos.x,
    input.eyePos.y - (PLAYER.eyeHeight - CAMERA.tpPivotHeight),
    input.interpolatedPos.z,
  );

  const cosPitch = Math.cos(input.pitch);
  const forward = new Vector3(
    -Math.sin(input.yaw) * cosPitch,
    Math.sin(input.pitch),
    -Math.cos(input.yaw) * cosPitch,
  );
  const right = new Vector3(Math.cos(input.yaw), 0, -Math.sin(input.yaw));

  const desiredTpPos = pivot
    .clone()
    .addScaledVector(forward, -desiredDist)
    .add(new Vector3(0, CAMERA.tpHeightOffset, 0))
    .addScaledVector(right, shoulder);

  const hit = raycastWorld(world, pivot, desiredTpPos, CAMERA.tpCollisionRadius);
  if (hit) {
    rig.currentFraction = Math.min(
      hit.t,
      MathUtils.damp(rig.currentFraction, hit.t, CAMERA.tpPullInEase, dt),
    );
  } else {
    rig.currentFraction = MathUtils.damp(
      rig.currentFraction,
      1,
      CAMERA.tpRecoverEase,
      dt,
    );
  }

  const collidedTpPos = pivot.clone().lerp(desiredTpPos, rig.currentFraction);
  const w = rig.blend * rig.blend * (3 - 2 * rig.blend);

  const position = new Vector3()
    .lerpVectors(input.eyePos, collidedTpPos, w)
    .add(input.shakeOffset)
    .add(input.punchOffset);
  if (w > 0) {
    position.y = Math.max(position.y, CAMERA.tpCollisionRadius);
  }

  const lookPoint = pivot.clone().addScaledVector(forward, CAMERA.tpLookDistance);
  const tpAimDir = lookPoint.sub(collidedTpPos).normalize();
  const tpPitch = Math.asin(MathUtils.clamp(tpAimDir.y, -1, 1));
  const rawTpYaw = Math.atan2(-tpAimDir.x, -tpAimDir.z);
  const yawDiff = Math.atan2(
    Math.sin(rawTpYaw - input.yaw),
    Math.cos(rawTpYaw - input.yaw),
  );

  const showFirstPersonRig = rig.blend < CAMERA.fpHideThreshold;
  return {
    position,
    pitch: MathUtils.lerp(input.pitch, tpPitch, w),
    yaw: input.yaw + yawDiff * w,
    roll: input.roll,
    fov: input.baseFov + w * superRatio * CAMERA.tpSuperFovBoost,
    showFirstPersonRig,
    neoRenderMode: showFirstPersonRig ? 'shadow-only' : 'visible',
  };
}
