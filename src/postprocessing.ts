import {
  Color,
  HalfFloatType,
  MathUtils,
  Mesh,
  type Object3D,
  type PerspectiveCamera,
  type Scene,
  ShaderMaterial,
  type Texture,
  type TextureDataType,
  UnsignedByteType,
  Vector2,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { CodeVisionPass } from './code-vision';
import { POST } from './config';
import type { FirstPersonRig } from './rig';

export type ColorGradeMode = 'matrix' | 'natural';

export interface ComposerFormatCaps {
  maxSamples: number;
  hasColorBufferFloat: boolean;
  hasColorBufferHalfFloat: boolean;
}

export interface PostProcessingState {
  targetGrade: ColorGradeMode;
  gradeBlend: number;
  gtaoEnabled: boolean;
  gtaoAutoDisabled: boolean;
  rainScale: number;
  lastFallbackAtSec: number;
}

export interface PostProcessorOptions {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  rig: FirstPersonRig;
  getExcludedFromGtao: () => Object3D[];
  getExcludedFromCodeVision?: () => Object3D[];
  isNeoVisible?: () => boolean;
}

export interface PostProcessor {
  state: PostProcessingState;
  toggleColorGrade(): ColorGradeMode;
  setDayBlend(dayBlend: number): void;
  setOverlayEnabled(enabled: boolean): void;
  setCodeVision(blend: number, timeSec: number): void;
  reportMedianFps(medianFps: number, statsClockSec: number, sampleCount: number): number;
  resize(width: number, height: number, pixelRatio: number): void;
  render(dt: number): void;
  dispose(): void;
}

const FULLSCREEN_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const OVERLAY_FRAGMENT = /* glsl */ `
  uniform sampler2D tBase;
  uniform sampler2D tOverlay;
  varying vec2 vUv;
  void main() {
    vec4 base = texture2D(tBase, vUv);
    vec4 over = texture2D(tOverlay, vUv);
    gl_FragColor = vec4(base.rgb * (1.0 - over.a) + over.rgb, base.a);
  }
`;

const GRADE_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform float gradeBlend;
  uniform float dayBlend;
  uniform float vignette;
  varying vec2 vUv;
  void main() {
    vec3 color = texture2D(tDiffuse, vUv).rgb;
    float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
    vec3 jade = mix(vec3(0.62, 1.0, 0.72), vec3(0.85, 1.0, 0.9), dayBlend);
    vec3 emerald = (1.0 - smoothstep(0.0, 0.35, luma)) * vec3(0.0, 0.035, 0.018);
    vec3 matrix = vec3(luma) * jade + emerald;
    vec3 graded = mix(color, mix(color, matrix, 0.88), gradeBlend);
    float edge = length(vUv - 0.5) * 1.4142;
    graded *= 1.0 - vignette * smoothstep(0.35, 1.0, edge);
    gl_FragColor = vec4(graded, 1.0);
  }
`;

export function selectComposerTargetFormat(caps: ComposerFormatCaps): {
  type: TextureDataType;
  samples: number;
} {
  const type =
    caps.hasColorBufferFloat || caps.hasColorBufferHalfFloat
      ? HalfFloatType
      : UnsignedByteType;
  const multisampleOk = type === UnsignedByteType || caps.hasColorBufferFloat;
  return { type, samples: caps.maxSamples >= 4 && multisampleOk ? 4 : 0 };
}

export function collectGtaoExcludedObjects(
  scene: Object3D,
  explicitExclusions: readonly Object3D[],
): Object3D[] {
  const excluded = new Set<Object3D>();
  for (const object of explicitExclusions) {
    if (object.visible) excluded.add(object);
  }
  scene.traverseVisible((object) => {
    if (!(object instanceof Mesh)) return;
    const materials = Array.isArray(object.material)
      ? object.material
      : [object.material];
    if (materials.some((material) => material.transparent || !material.depthWrite)) {
      excluded.add(object);
    }
  });
  return [...excluded];
}

export function createPostProcessingState(): PostProcessingState {
  return {
    targetGrade: 'matrix',
    gradeBlend: 1,
    gtaoEnabled: true,
    gtaoAutoDisabled: false,
    rainScale: 1,
    lastFallbackAtSec: 0,
  };
}

export function toggleColorGradeState(state: PostProcessingState): ColorGradeMode {
  state.targetGrade = state.targetGrade === 'matrix' ? 'natural' : 'matrix';
  return state.targetGrade;
}

export function stepPostProcessingState(state: PostProcessingState, dt: number): void {
  const target = state.targetGrade === 'matrix' ? 1 : 0;
  const next = MathUtils.damp(state.gradeBlend, target, POST.gradeEase, dt);
  state.gradeBlend = Math.abs(next - target) < 1e-3 ? target : next;
}

export function evaluatePerformanceFallback(
  state: PostProcessingState,
  medianFps: number,
  statsClockSec: number,
  sampleCount: number,
): boolean {
  if (statsClockSec < state.lastFallbackAtSec) state.lastFallbackAtSec = 0;
  if (
    statsClockSec < POST.fpsWarmupSec ||
    sampleCount < POST.fpsMinSamples ||
    statsClockSec - state.lastFallbackAtSec < POST.fpsCooldownSec ||
    medianFps >= POST.fpsFallbackThreshold
  ) {
    return false;
  }

  if (!state.gtaoAutoDisabled) {
    state.gtaoEnabled = false;
    state.gtaoAutoDisabled = true;
    state.lastFallbackAtSec = statsClockSec;
    return true;
  }
  if (state.rainScale > 0.5) {
    state.rainScale = 0.5;
    state.lastFallbackAtSec = statsClockSec;
    return true;
  }
  return false;
}

export class GuardedGtaoPass extends GTAOPass {
  private readonly getExplicitExclusions: () => Object3D[];

  constructor(
    scene: Scene,
    camera: PerspectiveCamera,
    width: number,
    height: number,
    getExplicitExclusions: () => Object3D[],
  ) {
    super(scene, camera, width, height);
    this.getExplicitExclusions = getExplicitExclusions;
  }

  override setSize(width: number, height: number): void {
    super.setSize(
      Math.max(1, Math.floor(width * 0.5)),
      Math.max(1, Math.floor(height * 0.5)),
    );
  }

  override render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean,
  ): void {
    const hidden = collectGtaoExcludedObjects(this.scene, this.getExplicitExclusions());
    for (const object of hidden) object.visible = false;
    try {
      super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    } finally {
      for (const object of hidden) object.visible = true;
    }
  }
}

export class OverlayCompositePass extends Pass {
  readonly overlayTarget: WebGLRenderTarget;
  private readonly rig: FirstPersonRig;
  private readonly uniforms = {
    tBase: { value: null as Texture | null },
    tOverlay: { value: null as Texture | null },
  };
  private readonly material: ShaderMaterial;
  private readonly quad: FullScreenQuad;
  private readonly savedClearColor = new Color();

  constructor(rig: FirstPersonRig, format: { type: TextureDataType; samples: number }) {
    super();
    this.rig = rig;
    this.overlayTarget = new WebGLRenderTarget(1, 1, {
      type: format.type,
      samples: format.samples,
      depthBuffer: true,
    });
    this.material = new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: OVERLAY_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  override setSize(width: number, height: number): void {
    this.overlayTarget.setSize(width, height);
  }

  override render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
  ): void {
    const autoClear = renderer.autoClear;
    const clearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(this.savedClearColor);

    renderer.setRenderTarget(this.overlayTarget);
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    this.rig.renderScene(renderer);
    renderer.setClearColor(this.savedClearColor, clearAlpha);
    renderer.autoClear = autoClear;

    this.uniforms.tBase.value = readBuffer.texture;
    this.uniforms.tOverlay.value = this.overlayTarget.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.overlayTarget.dispose();
    this.material.dispose();
    this.quad.dispose();
  }
}

export function createPostProcessor(options: PostProcessorOptions): PostProcessor {
  const {
    renderer,
    scene,
    camera,
    rig,
    getExcludedFromGtao,
    getExcludedFromCodeVision = () => [],
    isNeoVisible = () => false,
  } = options;
  const state = createPostProcessingState();
  let codeVisionBlend = 0;

  const format = selectComposerTargetFormat({
    maxSamples: renderer.capabilities.maxSamples,
    hasColorBufferFloat: renderer.extensions.has('EXT_color_buffer_float'),
    hasColorBufferHalfFloat: renderer.extensions.has('EXT_color_buffer_half_float'),
  });
  const size = renderer.getSize(new Vector2());
  let pixelRatio = renderer.getPixelRatio();
  const physicalWidth = Math.max(1, Math.floor(size.x * pixelRatio));
  const physicalHeight = Math.max(1, Math.floor(size.y * pixelRatio));

  const baseTarget = new WebGLRenderTarget(physicalWidth, physicalHeight, {
    type: format.type,
    samples: format.samples,
  });
  const composer = new EffectComposer(renderer, baseTarget);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(size.x, size.y);

  const renderPass = new RenderPass(scene, camera);
  const gtaoPass = new GuardedGtaoPass(
    scene,
    camera,
    physicalWidth,
    physicalHeight,
    getExcludedFromGtao,
  );
  const codeVisionPass = new CodeVisionPass(
    scene,
    camera,
    getExcludedFromCodeVision,
    isNeoVisible,
  );
  codeVisionPass.enabled = false;
  const overlayPass = new OverlayCompositePass(rig, format);
  const bloomPass = new UnrealBloomPass(
    new Vector2(physicalWidth, physicalHeight),
    POST.bloomStrength,
    POST.bloomRadius,
    POST.bloomThreshold,
  );
  const outputPass = new OutputPass();
  const gradeUniforms = {
    tDiffuse: { value: null as Texture | null },
    gradeBlend: { value: state.gradeBlend },
    dayBlend: { value: 0 },
    vignette: { value: POST.vignetteIntensity },
  };
  const gradeMaterial = new ShaderMaterial({
    uniforms: gradeUniforms,
    vertexShader: FULLSCREEN_VERTEX,
    fragmentShader: GRADE_FRAGMENT,
  });
  const gradePass = new ShaderPass(gradeMaterial);

  const passes = [
    renderPass,
    gtaoPass,
    codeVisionPass,
    overlayPass,
    bloomPass,
    outputPass,
    gradePass,
  ];
  for (const pass of passes) composer.addPass(pass);

  function toggleColorGrade(): ColorGradeMode {
    return toggleColorGradeState(state);
  }

  function setDayBlend(dayBlend: number): void {
    gradeUniforms.dayBlend.value = dayBlend;
  }

  function setOverlayEnabled(enabled: boolean): void {
    overlayPass.enabled = enabled;
  }

  function setCodeVision(blend: number, timeSec: number): void {
    codeVisionBlend = blend;
    codeVisionPass.blend = blend;
    codeVisionPass.timeSec = timeSec;
    codeVisionPass.enabled = blend > 1e-3;
  }

  function reportMedianFps(
    medianFps: number,
    statsClockSec: number,
    sampleCount: number,
  ): number {
    evaluatePerformanceFallback(state, medianFps, statsClockSec, sampleCount);
    gtaoPass.enabled = state.gtaoEnabled && codeVisionBlend < 0.999;
    return state.rainScale;
  }

  function resize(width: number, height: number, nextPixelRatio: number): void {
    if (nextPixelRatio !== pixelRatio) {
      pixelRatio = nextPixelRatio;
      composer.setPixelRatio(pixelRatio);
    }
    composer.setSize(width, height);
  }

  function render(dt: number): void {
    stepPostProcessingState(state, dt);
    gradeUniforms.gradeBlend.value = state.gradeBlend;
    gtaoPass.enabled = state.gtaoEnabled && codeVisionBlend < 0.999;
    composer.render(dt);
  }

  function dispose(): void {
    for (const pass of passes) pass.dispose();
    composer.dispose();
  }

  return {
    state,
    toggleColorGrade,
    setDayBlend,
    setOverlayEnabled,
    setCodeVision,
    reportMedianFps,
    resize,
    render,
    dispose,
  };
}
