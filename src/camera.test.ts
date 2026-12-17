import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  type CameraFrameInput,
  computeCameraFrame,
  createCameraRigState,
  toggleCameraMode,
} from './camera';
import { type Box, buildWorld } from './collision';
import { CAMERA, FLIGHT, PLAYER } from './config';

function baseInput(overrides: Partial<CameraFrameInput> = {}): CameraFrameInput {
  const pos = overrides.interpolatedPos ?? new Vector3(0, 0, 0);
  const eye = overrides.eyePos ?? new Vector3(pos.x, pos.y + PLAYER.eyeHeight, pos.z);
  return {
    interpolatedPos: pos,
    eyePos: eye,
    yaw: 0,
    pitch: 0,
    roll: 0,
    baseFov: CAMERA.fov,
    mode: 'ground',
    speed: 0,
    shakeOffset: new Vector3(),
    punchOffset: new Vector3(),
    ...overrides,
  };
}

function stepToBlend(
  rig: ReturnType<typeof createCameraRigState>,
  input: CameraFrameInput,
  world: ReturnType<typeof buildWorld>,
  seconds: number,
): ReturnType<typeof computeCameraFrame> {
  let last = computeCameraFrame(rig, input, world, 0);
  const steps = Math.max(1, Math.ceil(seconds * 60));
  const dt = seconds / steps;
  for (let i = 0; i < steps; i += 1) {
    last = computeCameraFrame(rig, input, world, dt);
  }
  return last;
}

describe('camera rig', () => {
  it('starts in FP with shadow-only Neo and identity eye framing', () => {
    const world = buildWorld([], 20);
    const rig = createCameraRigState();
    expect(rig).toEqual({ targetMode: 'fp', blend: 0, currentFraction: 1 });
    const pose = computeCameraFrame(rig, baseInput(), world, 0);
    expect(pose.showFirstPersonRig).toBe(true);
    expect(pose.neoRenderMode).toBe('shadow-only');
    expect(pose.position.y).toBeCloseTo(PLAYER.eyeHeight, 5);
    expect(pose.fov).toBe(CAMERA.fov);
  });

  it('converges to TP over-shoulder (0.42, 1.78, 3.2) at origin', () => {
    const world = buildWorld([], 20);
    const rig = createCameraRigState();
    expect(toggleCameraMode(rig)).toBe('tp');
    const pose = stepToBlend(rig, baseInput(), world, 1);
    expect(rig.blend).toBeCloseTo(1, 2);
    expect(pose.position.x).toBeCloseTo(0.42, 2);
    expect(pose.position.y).toBeCloseTo(1.78, 2);
    expect(pose.position.z).toBeCloseTo(3.2, 2);
    expect(pose.showFirstPersonRig).toBe(false);
    expect(pose.neoRenderMode).toBe('visible');
  });

  it('avoids 360° yaw spin when |yaw| > π mid-transition', () => {
    const world = buildWorld([], 20);
    const rig = createCameraRigState();
    toggleCameraMode(rig);
    const input = baseInput({ yaw: 2 * Math.PI });
    const pose = stepToBlend(rig, input, world, 0.12);
    const forwardZ = -Math.cos(pose.yaw) * Math.cos(pose.pitch);
    expect(forwardZ).toBeLessThan(-0.95);
  });

  it('pulls in against a wall behind the player and clamps above the street', () => {
    const wall: Box = { minX: -5, maxX: 5, minZ: -40, maxZ: -32, height: 40 };
    const world = buildWorld([wall], 20);
    const rig = createCameraRigState();
    toggleCameraMode(rig);
    const input = baseInput({
      interpolatedPos: new Vector3(0, 0, -31.6),
      eyePos: new Vector3(0, PLAYER.eyeHeight, -31.6),
      yaw: 0,
      pitch: 0,
    });
    const pose = stepToBlend(rig, input, world, 1);
    expect(pose.position.z).toBeGreaterThanOrEqual(-32 + CAMERA.tpCollisionRadius - 1e-3);
    expect(pose.position.y).toBeGreaterThanOrEqual(CAMERA.tpCollisionRadius - 1e-3);
  });

  it('boosts FOV by +6° in supersonic flight TP', () => {
    const world = buildWorld([], 20);
    const rig = createCameraRigState();
    toggleCameraMode(rig);
    const pose = stepToBlend(
      rig,
      baseInput({
        mode: 'flying',
        speed: FLIGHT.superSpeed,
        baseFov: CAMERA.superFov,
      }),
      world,
      1,
    );
    expect(pose.fov).toBeCloseTo(CAMERA.superFov + CAMERA.tpSuperFovBoost, 1);
  });
});
