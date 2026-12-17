import {
  BackSide,
  BufferGeometry,
  Color,
  DirectionalLight,
  DynamicDrawUsage,
  Float32BufferAttribute,
  FogExp2,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PMREMGenerator,
  Scene,
  SphereGeometry,
  type Texture,
  Vector3,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { mulberry32 } from './city-layout';
import { ATMOSPHERE, CITY, FOG, RAIN } from './config';

export interface AtmosphereState {
  targetDay: 0 | 1;
  dayBlend: number;
  targetWet: 0 | 1;
  wetness: number;
  rainScale: number;
}

export interface Atmosphere {
  state: AtmosphereState;
  sky: Mesh;
  toggleDayNight(): boolean;
  toggleRain(): boolean;
  setRainScale(scale: number): void;
  getEnvironmentTexture(): Texture | null;
  getEnvironmentIntensity(): number;
  update(focusPos: Vector3, worldDt: number, realDt?: number): void;
  dispose(): void;
}

const NIGHT_LIGHT_OFFSET = new Vector3(80, 180, 60);
const DAY_LIGHT_DISTANCE = 260;
const NIGHT_LIGHT_COLOR = new Color(0xb2ffd6);
const DAY_LIGHT_COLOR = new Color(0xfff4e0);
const NIGHT_LIGHT_INTENSITY = 1.85;
const DAY_LIGHT_INTENSITY = 3.4;
const NIGHT_FOG_COLOR = new Color(FOG.color);
const DAY_FOG_COLOR = new Color(ATMOSPHERE.dayFogColor);
const NIGHT_HEMI = {
  sky: new Color(0x3f7553),
  ground: new Color(0x070d09),
  intensity: 0.72,
};
const DAY_HEMI = {
  sky: new Color(0xcfe6ff),
  ground: new Color(0x6f6a5c),
  intensity: 0.6,
};
const NIGHT_RAIN_COLOR = new Color(0x6dffaa);
const DAY_RAIN_COLOR = new Color(0xcfe6f0);
const RAIN_OPACITY = 0.34;
const RAIN_FALL_SPEED = 32;
const RAIN_STREAK_LEN = 1.35;
const RAIN_SLANT_X = 0.12;
const RAIN_SLANT_Z = 0.08;
const SKY_SCALE = 450000;
const SKY_NIGHT_ELEVATION_DEG = -6;
const SNAP_EPSILON = 1e-3;

export function createAtmosphereState(): AtmosphereState {
  return { targetDay: 0, dayBlend: 0, targetWet: 1, wetness: 1, rainScale: 1 };
}

export function toggleDayNightState(state: AtmosphereState): boolean {
  state.targetDay = state.targetDay === 0 ? 1 : 0;
  return state.targetDay === 1;
}

export function toggleRainState(state: AtmosphereState): boolean {
  state.targetWet = state.targetWet === 0 ? 1 : 0;
  return state.targetWet === 1;
}

function ease(value: number, target: number, lambda: number, dt: number): number {
  const next = MathUtils.damp(value, target, lambda, dt);
  return Math.abs(next - target) < SNAP_EPSILON ? target : next;
}

export function stepAtmosphereState(state: AtmosphereState, realDt: number): void {
  state.dayBlend = ease(
    state.dayBlend,
    state.targetDay,
    ATMOSPHERE.dayTransitionEase,
    realDt,
  );
  state.wetness = ease(
    state.wetness,
    state.targetWet,
    ATMOSPHERE.wetTransitionEase,
    realDt,
  );
}

function setSkyUniform(sky: Sky, key: string, value: number | Vector3): void {
  const uniform = sky.material.uniforms[key];
  if (uniform) uniform.value = value;
}

function sunDirection(elevationDeg: number, out: Vector3): Vector3 {
  return out.setFromSphericalCoords(
    1,
    MathUtils.degToRad(90 - elevationDeg),
    MathUtils.degToRad(ATMOSPHERE.sunAzimuthDeg),
  );
}

function configureSky(sky: Sky, sunDir: Vector3, showSunDisc: number): void {
  sky.scale.setScalar(SKY_SCALE);
  setSkyUniform(sky, 'turbidity', 4);
  setSkyUniform(sky, 'rayleigh', 1.2);
  setSkyUniform(sky, 'mieCoefficient', 0.005);
  setSkyUniform(sky, 'mieDirectionalG', 0.8);
  setSkyUniform(sky, 'showSunDisc', showSunDisc);
  setSkyUniform(sky, 'sunPosition', sunDir);
}

function createNightDome(): Mesh<SphereGeometry, MeshBasicMaterial> {
  const geometry = new SphereGeometry(100, 16, 8);
  const horizon = new Color(0x1f4a33);
  const zenith = new Color(0x040a06);
  const ground = new Color(0x0a140c);
  const color = new Color();
  const positions = geometry.getAttribute('position');
  const colors: number[] = [];
  for (let i = 0; i < positions.count; i += 1) {
    const up = positions.getY(i) / 100;
    color.copy(ground);
    if (up > 0) color.copy(horizon).lerp(zenith, Math.sqrt(up));
    colors.push(color.r, color.g, color.b);
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return new Mesh(
    geometry,
    new MeshBasicMaterial({ vertexColors: true, side: BackSide }),
  );
}

interface BakedEnvironments {
  night: WebGLRenderTarget;
  day: WebGLRenderTarget;
}

function bakeEnvironments(renderer: WebGLRenderer, daySun: Vector3): BakedEnvironments {
  const pmrem = new PMREMGenerator(renderer);
  const nightScene = new Scene();
  const nightDome = createNightDome();
  nightScene.add(nightDome);
  const daySky = new Sky();
  configureSky(daySky, daySun, 0);
  const dayScene = new Scene();
  dayScene.add(daySky);

  const baked = {
    night: pmrem.fromScene(nightScene, 0.02, 0.1, 5000),
    day: pmrem.fromScene(dayScene, 0.02, 0.1, 5000),
  };

  pmrem.dispose();
  nightDome.geometry.dispose();
  nightDome.material.dispose();
  daySky.geometry.dispose();
  daySky.material.dispose();
  return baked;
}

export function createAtmosphere(scene: Scene, renderer?: WebGLRenderer): Atmosphere {
  const state = createAtmosphereState();
  const background = new Color(FOG.color);
  const fog = new FogExp2(FOG.color, FOG.density);
  scene.background = background;
  scene.fog = fog;

  const hemi = new HemisphereLight(
    NIGHT_HEMI.sky,
    NIGHT_HEMI.ground,
    NIGHT_HEMI.intensity,
  );
  scene.add(hemi);

  const sunLight = new DirectionalLight(NIGHT_LIGHT_COLOR, NIGHT_LIGHT_INTENSITY);
  sunLight.position.copy(NIGHT_LIGHT_OFFSET);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.left = -100;
  sunLight.shadow.camera.right = 100;
  sunLight.shadow.camera.top = 100;
  sunLight.shadow.camera.bottom = -100;
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 450;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const daySun = sunDirection(ATMOSPHERE.sunElevationDeg, new Vector3());
  const dayLightOffset = daySun.clone().multiplyScalar(DAY_LIGHT_DISTANCE);
  const lightOffset = new Vector3();
  const skySun = new Vector3();

  const sky = new Sky();
  configureSky(sky, skySun, 1);
  sky.visible = false;
  scene.add(sky);

  const baked = renderer ? bakeEnvironments(renderer, daySun) : null;
  const environmentTexture = (): Texture | null =>
    baked ? (state.dayBlend >= 0.5 ? baked.day : baked.night).texture : null;
  const environmentIntensity = (): number =>
    MathUtils.lerp(
      ATMOSPHERE.nightEnvIntensity,
      ATMOSPHERE.dayEnvIntensity,
      state.dayBlend,
    );
  if (baked) {
    scene.environment = environmentTexture();
    scene.environmentIntensity = environmentIntensity();
  }

  const rng = mulberry32(CITY.seed ^ 0x51f2);
  const positions = new Float32Array(RAIN.count * 6);
  const half = RAIN.area / 2;

  for (let i = 0; i < RAIN.count; i += 1) {
    const x = (rng() - 0.5) * RAIN.area;
    const y = (rng() - 0.5) * RAIN.area + 20;
    const z = (rng() - 0.5) * RAIN.area;
    const base = i * 6;
    positions[base] = x;
    positions[base + 1] = y;
    positions[base + 2] = z;
    positions[base + 3] = x + RAIN_SLANT_X;
    positions[base + 4] = y - RAIN_STREAK_LEN;
    positions[base + 5] = z + RAIN_SLANT_Z;
  }

  const rainGeom = new BufferGeometry();
  const posAttr = new Float32BufferAttribute(positions, 3);
  posAttr.setUsage(DynamicDrawUsage);
  rainGeom.setAttribute('position', posAttr);
  rainGeom.boundingSphere = null;

  const rainMat = new LineBasicMaterial({
    color: NIGHT_RAIN_COLOR,
    transparent: true,
    opacity: RAIN_OPACITY,
  });
  const rain = new LineSegments(rainGeom, rainMat);
  rain.frustumCulled = false;
  scene.add(rain);

  const activeRainCount = (): number => Math.floor(RAIN.count * state.rainScale);

  function setRainScale(scale: number): void {
    state.rainScale = MathUtils.clamp(scale, 0, 1);
    rainGeom.setDrawRange(0, activeRainCount() * 2);
  }

  function updateLook(): void {
    const { dayBlend, wetness } = state;
    fog.color.copy(NIGHT_FOG_COLOR).lerp(DAY_FOG_COLOR, dayBlend);
    fog.density = MathUtils.lerp(FOG.density, ATMOSPHERE.dayFogDensity, dayBlend);
    background.copy(fog.color);

    hemi.color.copy(NIGHT_HEMI.sky).lerp(DAY_HEMI.sky, dayBlend);
    hemi.groundColor.copy(NIGHT_HEMI.ground).lerp(DAY_HEMI.ground, dayBlend);
    hemi.intensity = MathUtils.lerp(NIGHT_HEMI.intensity, DAY_HEMI.intensity, dayBlend);
    sunLight.color.copy(NIGHT_LIGHT_COLOR).lerp(DAY_LIGHT_COLOR, dayBlend);
    sunLight.intensity = MathUtils.lerp(
      NIGHT_LIGHT_INTENSITY,
      DAY_LIGHT_INTENSITY,
      dayBlend,
    );
    lightOffset.lerpVectors(NIGHT_LIGHT_OFFSET, dayLightOffset, dayBlend);

    sky.visible = dayBlend > 0.01;
    sunDirection(
      MathUtils.lerp(SKY_NIGHT_ELEVATION_DEG, ATMOSPHERE.sunElevationDeg, dayBlend),
      skySun,
    );

    rain.visible = wetness > 0.01;
    rainMat.opacity = RAIN_OPACITY * wetness;
    rainMat.color.copy(NIGHT_RAIN_COLOR).lerp(DAY_RAIN_COLOR, dayBlend);

    if (baked) {
      scene.environment = environmentTexture();
      scene.environmentIntensity = environmentIntensity();
    }
  }

  function update(focusPos: Vector3, worldDt: number, realDt = worldDt): void {
    stepAtmosphereState(state, realDt);
    updateLook();

    // Snap shadow camera target to 2 m increments to avoid sub-texel shadow shimmer
    const snapX = Math.round(focusPos.x * 0.5) * 2;
    const snapZ = Math.round(focusPos.z * 0.5) * 2;
    sunLight.target.position.set(snapX, focusPos.y, snapZ);
    sunLight.position.set(
      snapX + lightOffset.x,
      focusPos.y + lightOffset.y,
      snapZ + lightOffset.z,
    );
    sunLight.target.updateMatrixWorld();

    const fall = RAIN_FALL_SPEED * worldDt;
    const minX = focusPos.x - half;
    const maxX = focusPos.x + half;
    const minY = focusPos.y - half * 0.4;
    const maxY = focusPos.y + half * 0.6;
    const minZ = focusPos.z - half;
    const maxZ = focusPos.z + half;
    const spanY = maxY - minY;

    for (let i = 0; i < activeRainCount(); i += 1) {
      const base = i * 6;
      let x = positions[base] ?? 0;
      let y = (positions[base + 1] ?? 0) - fall;
      let z = positions[base + 2] ?? 0;

      if (y < minY) {
        y += spanY;
      } else if (y > maxY) {
        y -= spanY;
      }

      if (x < minX) {
        x += RAIN.area;
      } else if (x > maxX) {
        x -= RAIN.area;
      }

      if (z < minZ) {
        z += RAIN.area;
      } else if (z > maxZ) {
        z -= RAIN.area;
      }

      positions[base] = x;
      positions[base + 1] = y;
      positions[base + 2] = z;
      positions[base + 3] = x + RAIN_SLANT_X;
      positions[base + 4] = y - RAIN_STREAK_LEN;
      positions[base + 5] = z + RAIN_SLANT_Z;
    }

    posAttr.needsUpdate = true;
  }

  function dispose(): void {
    scene.remove(hemi, sunLight, sunLight.target, sky, rain);
    rainGeom.dispose();
    rainMat.dispose();
    sky.geometry.dispose();
    sky.material.dispose();
    if (baked) {
      if (scene.environment === environmentTexture()) scene.environment = null;
      baked.night.dispose();
      baked.day.dispose();
    }
  }

  updateLook();

  return {
    state,
    sky,
    toggleDayNight: () => toggleDayNightState(state),
    toggleRain: () => toggleRainState(state),
    setRainScale,
    getEnvironmentTexture: environmentTexture,
    getEnvironmentIntensity: environmentIntensity,
    update,
    dispose,
  };
}
