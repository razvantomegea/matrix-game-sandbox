import {
  AdditiveBlending,
  Color,
  DepthTexture,
  LineSegments,
  MathUtils,
  Matrix4,
  MeshBasicMaterial,
  NearestFilter,
  type Object3D,
  type PerspectiveCamera,
  Points,
  type Scene,
  ShaderMaterial,
  type Texture,
  Vector2,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { CODE_VISION } from './config';
import { collectGtaoExcludedObjects } from './postprocessing';

export interface CodeVisionState {
  active: boolean;
  blend: number;
}

const FULLSCREEN_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CODE_VISION_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform sampler2D tDepth;
  uniform sampler2D tSil;
  uniform float uBlend;
  uniform float uTime;
  uniform mat4 uProjInv;
  uniform mat4 uCamWorld;
  uniform float uGrid;
  uniform float uCols;
  uniform float uSpeed;
  uniform vec2 uDepthSize;
  uniform vec2 uSilSize;
  varying vec2 vUv;

  const float SKY = 0.9999;

  float hash(float n) {
    return fract(sin(n * 127.1) * 43758.5453);
  }

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  vec3 worldAt(vec2 uv, float depth) {
    vec4 ndc = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
    vec4 view = uProjInv * ndc;
    view /= view.w;
    return (uCamWorld * view).xyz;
  }

  // Picks the one-sided neighbour (-1 or +1) closest in depth; sky is infinitely far.
  float pickSide(float d, float dNeg, float dPos) {
    float costNeg = dNeg >= SKY ? 1e9 : abs(dNeg - d);
    float costPos = dPos >= SKY ? 1e9 : abs(dPos - d);
    return costPos < costNeg ? 1.0 : -1.0;
  }

  void main() {
    vec4 sceneSample = texture2D(tDiffuse, vUv);
    vec3 scene = sceneSample.rgb;
    float d = texture2D(tDepth, vUv).r;
    vec3 code = vec3(0.0, 0.015, 0.008);

    if (d < SKY) {
      vec2 texel = 1.0 / uDepthSize;
      vec3 wp = worldAt(vUv, d);
      vec3 camPos = uCamWorld[3].xyz;

      vec2 stepX = vec2(texel.x, 0.0);
      vec2 stepY = vec2(0.0, texel.y);
      float dxNeg = texture2D(tDepth, vUv - stepX).r;
      float dxPos = texture2D(tDepth, vUv + stepX).r;
      float dyNeg = texture2D(tDepth, vUv - stepY).r;
      float dyPos = texture2D(tDepth, vUv + stepY).r;
      float sx = pickSide(d, dxNeg, dxPos);
      float sy = pickSide(d, dyNeg, dyPos);
      float dx = sx > 0.0 ? dxPos : dxNeg;
      float dy = sy > 0.0 ? dyPos : dyNeg;

      vec3 toCam = camPos - wp;
      vec3 n = normalize(toCam);
      if (dx < SKY && dy < SKY) {
        vec3 ex = sx * (worldAt(vUv + sx * stepX, dx) - wp);
        vec3 ey = sy * (worldAt(vUv + sy * stepY, dy) - wp);
        vec3 c = cross(ex, ey);
        if (dot(c, c) > 1e-12) {
          n = normalize(c);
          if (dot(n, toCam) < 0.0) n = -n;
        }
      }

      float u;
      float v;
      if (abs(n.y) > 0.7) {
        u = wp.x;
        v = wp.z;
      } else {
        u = abs(n.x) > abs(n.z) ? wp.z : wp.x;
        v = wp.y;
      }

      float col = floor(u * uCols);
      float h = hash(col);
      float t = fract(v * 0.06 + uTime * uSpeed * 0.05 * (0.6 + h) + h * 7.0);
      float glyph = step(0.45, hash(vec2(col, floor(v * 3.0) + floor(uTime * 8.0))));
      float rain = pow(t, 6.0) * (0.35 + 0.65 * glyph);

      float dist = length(wp - camPos);
      float gu = fract(u / uGrid);
      float gv = fract(v / uGrid);
      float w = clamp(dist * 0.0015, 0.004, 0.06);
      float wire = max(
        1.0 - smoothstep(0.0, w, min(gu, 1.0 - gu)),
        1.0 - smoothstep(0.0, w, min(gv, 1.0 - gv))
      );
      float fog = exp(-dist * 0.004);
      float luma = dot(scene, vec3(0.2126, 0.7152, 0.0722));
      code = vec3(0.005, 0.012, 0.008)
        + luma * 0.05
        + vec3(0.1, 1.0, 0.45) * (rain * 0.9 + wire * 0.35) * fog;
    }

    vec2 silTexel = 1.0 / uSilSize;
    vec4 sil = texture2D(tSil, vUv);
    float neo = min(1.0, sil.g);
    float agent = min(1.0, sil.r) * (1.0 - neo);
    float neoMin = min(
      min(
        texture2D(tSil, vUv + vec2(silTexel.x, 0.0)).g,
        texture2D(tSil, vUv - vec2(silTexel.x, 0.0)).g
      ),
      min(
        texture2D(tSil, vUv + vec2(0.0, silTexel.y)).g,
        texture2D(tSil, vUv - vec2(0.0, silTexel.y)).g
      )
    );
    float rim = clamp(neo - neoMin, 0.0, 1.0);

    vec3 base = mix(mix(scene, code, uBlend), scene, neo);
    vec3 color = base
      + vec3(0.75, 1.0, 0.85) * agent * 1.4 * uBlend
      + vec3(0.2, 1.0, 0.5) * rim * 1.2 * uBlend;
    gl_FragColor = vec4(color, sceneSample.a);
  }
`;

export function createCodeVisionState(): CodeVisionState {
  return { active: false, blend: 0 };
}

export function toggleCodeVisionState(state: CodeVisionState): boolean {
  state.active = !state.active;
  return state.active;
}

export function stepCodeVisionState(state: CodeVisionState, realDt: number): void {
  const target = state.active ? 1 : 0;
  const next = MathUtils.damp(state.blend, target, CODE_VISION.ease, realDt);
  state.blend = Math.abs(next - target) < 1e-3 ? target : next;
}

function createMaskMaterial(color: number): MeshBasicMaterial {
  return new MeshBasicMaterial({
    color,
    depthTest: false,
    depthWrite: false,
    fog: false,
    transparent: true,
    blending: AdditiveBlending,
  });
}

export class CodeVisionPass extends Pass {
  blend = 0;
  timeSec = 0;
  readonly depthTarget: WebGLRenderTarget;
  readonly silTarget: WebGLRenderTarget;
  private readonly depthTexture: DepthTexture;
  private readonly scene: Scene;
  private readonly camera: PerspectiveCamera;
  private readonly getExcluded: () => Object3D[];
  private readonly isNeoVisible: () => boolean;
  private readonly depthOnly = new MeshBasicMaterial({ colorWrite: false });
  private readonly agentMask = createMaskMaterial(0xff0000);
  private readonly neoMask = createMaskMaterial(0x00ff00);
  private readonly uniforms = {
    tDiffuse: { value: null as Texture | null },
    tDepth: { value: null as Texture | null },
    tSil: { value: null as Texture | null },
    uBlend: { value: 0 },
    uTime: { value: 0 },
    uProjInv: { value: new Matrix4() },
    uCamWorld: { value: new Matrix4() },
    uGrid: { value: CODE_VISION.gridMeters },
    uCols: { value: CODE_VISION.rainColumnsPerMeter },
    uSpeed: { value: CODE_VISION.rainSpeed },
    uDepthSize: { value: new Vector2(1, 1) },
    uSilSize: { value: new Vector2(1, 1) },
  };
  private readonly material: ShaderMaterial;
  private readonly quad: FullScreenQuad;
  private readonly savedClearColor = new Color();

  constructor(
    scene: Scene,
    camera: PerspectiveCamera,
    getExcluded: () => Object3D[],
    isNeoVisible: () => boolean,
  ) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.getExcluded = getExcluded;
    this.isNeoVisible = isNeoVisible;
    this.depthTexture = new DepthTexture(1, 1);
    this.depthTexture.minFilter = NearestFilter;
    this.depthTexture.magFilter = NearestFilter;
    this.depthTarget = new WebGLRenderTarget(1, 1, {
      samples: 0,
      depthTexture: this.depthTexture,
    });
    this.silTarget = new WebGLRenderTarget(1, 1, { samples: 0, depthBuffer: false });
    this.material = new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: CODE_VISION_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  override setSize(width: number, height: number): void {
    const depthWidth = Math.max(1, Math.floor(width * CODE_VISION.depthScale));
    const depthHeight = Math.max(1, Math.floor(height * CODE_VISION.depthScale));
    const silWidth = Math.max(1, Math.floor(width));
    const silHeight = Math.max(1, Math.floor(height));
    this.depthTarget.setSize(depthWidth, depthHeight);
    this.silTarget.setSize(silWidth, silHeight);
    this.uniforms.uDepthSize.value.set(depthWidth, depthHeight);
    this.uniforms.uSilSize.value.set(silWidth, silHeight);
  }

  override render(
    renderer: WebGLRenderer,
    writeBuffer: WebGLRenderTarget,
    readBuffer: WebGLRenderTarget,
  ): void {
    const { scene, camera } = this;
    const previousTarget = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    const clearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(this.savedClearColor);
    const background = scene.background;
    const overrideMaterial = scene.overrideMaterial;
    const layersMask = camera.layers.mask;

    const hidden = collectGtaoExcludedObjects(scene, this.getExcluded());
    const hiddenSet = new Set<Object3D>(hidden);
    scene.traverseVisible((object) => {
      if (object instanceof Points || object instanceof LineSegments) {
        hiddenSet.add(object);
      }
    });

    try {
      renderer.autoClear = false;

      for (const object of hiddenSet) object.visible = false;
      scene.overrideMaterial = this.depthOnly;
      renderer.setRenderTarget(this.depthTarget);
      renderer.clear(true, true, false);
      renderer.render(scene, camera);
      for (const object of hiddenSet) object.visible = true;
      hiddenSet.clear();

      scene.background = null;
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(this.silTarget);
      renderer.clear(true, false, false);
      camera.layers.set(CODE_VISION.layer);
      scene.overrideMaterial = this.agentMask;
      renderer.render(scene, camera);
      if (this.isNeoVisible()) {
        camera.layers.set(CODE_VISION.neoLayer);
        scene.overrideMaterial = this.neoMask;
        renderer.render(scene, camera);
      }
    } finally {
      for (const object of hiddenSet) object.visible = true;
      camera.layers.mask = layersMask;
      scene.background = background;
      scene.overrideMaterial = overrideMaterial;
      renderer.setClearColor(this.savedClearColor, clearAlpha);
      renderer.autoClear = autoClear;
      renderer.setRenderTarget(previousTarget);
    }

    camera.updateMatrixWorld();
    this.uniforms.tDiffuse.value = readBuffer.texture;
    this.uniforms.tDepth.value = this.depthTexture;
    this.uniforms.tSil.value = this.silTarget.texture;
    this.uniforms.uBlend.value = this.blend;
    this.uniforms.uTime.value = this.timeSec;
    this.uniforms.uProjInv.value.copy(camera.projectionMatrixInverse);
    this.uniforms.uCamWorld.value.copy(camera.matrixWorld);
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.depthTarget.dispose();
    this.silTarget.dispose();
    this.depthOnly.dispose();
    this.agentMask.dispose();
    this.neoMask.dispose();
    this.material.dispose();
    this.quad.dispose();
  }
}
