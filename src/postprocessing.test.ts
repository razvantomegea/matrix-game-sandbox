import {
  BoxGeometry,
  HalfFloatType,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  Scene,
  UnsignedByteType,
} from 'three';
import { describe, expect, it } from 'vitest';
import { POST } from './config';
import {
  collectGtaoExcludedObjects,
  createPostProcessingState,
  evaluatePerformanceFallback,
  GuardedGtaoPass,
  OverlayCompositePass,
  selectComposerTargetFormat,
  stepPostProcessingState,
  toggleColorGradeState,
} from './postprocessing';
import { createFirstPersonRig } from './rig';

describe('selectComposerTargetFormat', () => {
  it('uses 4x MSAA half float when EXT_color_buffer_float is present', () => {
    expect(
      selectComposerTargetFormat({
        maxSamples: 8,
        hasColorBufferFloat: true,
        hasColorBufferHalfFloat: true,
      }),
    ).toEqual({ type: HalfFloatType, samples: 4 });
  });

  it('drops MSAA for half float without float color buffers', () => {
    expect(
      selectComposerTargetFormat({
        maxSamples: 8,
        hasColorBufferFloat: false,
        hasColorBufferHalfFloat: true,
      }),
    ).toEqual({ type: HalfFloatType, samples: 0 });
  });

  it('falls back to unsigned byte without float extensions', () => {
    expect(
      selectComposerTargetFormat({
        maxSamples: 0,
        hasColorBufferFloat: false,
        hasColorBufferHalfFloat: false,
      }),
    ).toEqual({ type: UnsignedByteType, samples: 0 });
    expect(
      selectComposerTargetFormat({
        maxSamples: 4,
        hasColorBufferFloat: false,
        hasColorBufferHalfFloat: false,
      }),
    ).toEqual({ type: UnsignedByteType, samples: 4 });
  });
});

describe('collectGtaoExcludedObjects', () => {
  it('collects visible transparent and depthWrite:false meshes plus visible explicit objects', () => {
    const scene = new Scene();
    const geometry = new BoxGeometry();
    const opaque = new Mesh(geometry, new MeshStandardMaterial());
    const transparent = new Mesh(geometry, new MeshBasicMaterial({ transparent: true }));
    const noDepth = new InstancedMesh(
      geometry,
      new MeshBasicMaterial({ depthWrite: false }),
      2,
    );
    const mixed = new Mesh(geometry, [
      new MeshStandardMaterial(),
      new MeshBasicMaterial({ transparent: true }),
    ]);
    const hiddenFx = new Mesh(geometry, new MeshBasicMaterial({ transparent: true }));
    hiddenFx.visible = false;
    const explicit = new Object3D();
    const hiddenExplicit = new Object3D();
    hiddenExplicit.visible = false;
    scene.add(opaque, transparent, noDepth, mixed, hiddenFx, explicit, hiddenExplicit);

    const excluded = collectGtaoExcludedObjects(scene, [
      explicit,
      hiddenExplicit,
      transparent,
    ]);

    expect(excluded).toHaveLength(4);
    expect(excluded).toEqual(
      expect.arrayContaining([explicit, transparent, noDepth, mixed]),
    );
    expect(excluded).not.toContain(opaque);
    expect(excluded).not.toContain(hiddenFx);
    expect(excluded).not.toContain(hiddenExplicit);
  });
});

describe('GuardedGtaoPass', () => {
  it('halves the pass size so composer sizing never inflates AO cost', () => {
    const pass = new GuardedGtaoPass(
      new Scene(),
      new PerspectiveCamera(),
      1920,
      1080,
      () => [],
    );
    pass.setSize(1920, 1080);

    expect(pass.width).toBe(960);
    expect(pass.height).toBe(540);
    expect(pass.gtaoRenderTarget.width).toBe(960);
    expect(pass.pdRenderTarget.height).toBe(540);

    pass.setSize(1, 1);
    expect(pass.width).toBe(1);
    expect(pass.height).toBe(1);
  });
});

describe('OverlayCompositePass', () => {
  it('sizes its overlay target and keeps the composer sample count', () => {
    const pass = new OverlayCompositePass(createFirstPersonRig(16 / 9), {
      type: HalfFloatType,
      samples: 4,
    });
    pass.setSize(1920, 1080);

    expect(pass.overlayTarget.width).toBe(1920);
    expect(pass.overlayTarget.height).toBe(1080);
    expect(pass.overlayTarget.samples).toBe(4);
    pass.dispose();
  });
});

describe('post-processing state', () => {
  it('starts Matrix Green and eases to Natural on KeyG, and back', () => {
    const state = createPostProcessingState();
    expect(state).toEqual({
      targetGrade: 'matrix',
      gradeBlend: 1,
      gtaoEnabled: true,
      gtaoAutoDisabled: false,
      rainScale: 1,
      lastFallbackAtSec: 0,
    });

    expect(toggleColorGradeState(state)).toBe('natural');
    stepPostProcessingState(state, 0.1);
    expect(state.gradeBlend).toBeGreaterThan(0);
    expect(state.gradeBlend).toBeLessThan(1);
    for (let i = 0; i < 200; i += 1) stepPostProcessingState(state, 0.1);
    expect(state.gradeBlend).toBe(0);

    expect(toggleColorGradeState(state)).toBe('matrix');
    for (let i = 0; i < 200; i += 1) stepPostProcessingState(state, 0.1);
    expect(state.gradeBlend).toBe(1);
  });
});

describe('evaluatePerformanceFallback', () => {
  const slow = POST.fpsFallbackThreshold - 10;

  it('ignores slow frames during warmup, with too few samples, or at healthy FPS', () => {
    const state = createPostProcessingState();

    expect(evaluatePerformanceFallback(state, slow, POST.fpsWarmupSec - 0.1, 600)).toBe(
      false,
    );
    expect(evaluatePerformanceFallback(state, slow, 30, POST.fpsMinSamples - 1)).toBe(
      false,
    );
    expect(evaluatePerformanceFallback(state, 60, 30, 600)).toBe(false);
    expect(evaluatePerformanceFallback(state, POST.fpsFallbackThreshold, 30, 600)).toBe(
      false,
    );
    expect(state).toEqual(createPostProcessingState());
  });

  it('disables GTAO first, then halves rain after the cooldown', () => {
    const state = createPostProcessingState();

    expect(evaluatePerformanceFallback(state, slow, 10, 200)).toBe(true);
    expect(state.gtaoEnabled).toBe(false);
    expect(state.gtaoAutoDisabled).toBe(true);
    expect(state.rainScale).toBe(1);
    expect(state.lastFallbackAtSec).toBe(10);

    expect(
      evaluatePerformanceFallback(state, slow, 10 + POST.fpsCooldownSec - 0.1, 200),
    ).toBe(false);
    expect(state.rainScale).toBe(1);

    expect(evaluatePerformanceFallback(state, slow, 10 + POST.fpsCooldownSec, 200)).toBe(
      true,
    );
    expect(state.rainScale).toBe(0.5);

    expect(evaluatePerformanceFallback(state, slow, 60, 200)).toBe(false);
    expect(state.rainScale).toBe(0.5);
  });

  it('resets the cooldown clock after a pointer-lock pause/resume and still reaches stage 2', () => {
    const state = createPostProcessingState();

    expect(evaluatePerformanceFallback(state, slow, 120, 7200)).toBe(true);
    expect(state.lastFallbackAtSec).toBe(120);

    expect(evaluatePerformanceFallback(state, 45, 6, 180)).toBe(true);
    expect(state.rainScale).toBe(0.5);
    expect(state.lastFallbackAtSec).toBe(6);
    expect(state.gtaoEnabled).toBe(false);
  });
});
