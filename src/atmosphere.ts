import {
  BufferGeometry,
  Color,
  DirectionalLight,
  DynamicDrawUsage,
  Float32BufferAttribute,
  FogExp2,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  type Scene,
  type Vector3,
} from 'three';
import { mulberry32 } from './city-layout';
import { CITY, FOG, RAIN } from './config';

export interface Atmosphere {
  update(focusPos: Vector3, worldDt: number): void;
}

const MOON_OFFSET_X = 80;
const MOON_OFFSET_Y = 180;
const MOON_OFFSET_Z = 60;
const RAIN_FALL_SPEED = 32;
const RAIN_STREAK_LEN = 1.35;
const RAIN_SLANT_X = 0.12;
const RAIN_SLANT_Z = 0.08;

export function createAtmosphere(scene: Scene): Atmosphere {
  scene.background = new Color(FOG.color);
  scene.fog = new FogExp2(FOG.color, FOG.density);

  const hemi = new HemisphereLight(0x3f7553, 0x070d09, 0.72);
  scene.add(hemi);

  const moonLight = new DirectionalLight(0xb2ffd6, 1.85);
  moonLight.position.set(MOON_OFFSET_X, MOON_OFFSET_Y, MOON_OFFSET_Z);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(2048, 2048);
  moonLight.shadow.camera.left = -100;
  moonLight.shadow.camera.right = 100;
  moonLight.shadow.camera.top = 100;
  moonLight.shadow.camera.bottom = -100;
  moonLight.shadow.camera.near = 10;
  moonLight.shadow.camera.far = 450;
  moonLight.shadow.bias = -0.0005;
  scene.add(moonLight);
  scene.add(moonLight.target);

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
    color: 0x6dffaa,
    transparent: true,
    opacity: 0.34,
  });
  const rain = new LineSegments(rainGeom, rainMat);
  rain.frustumCulled = false;
  scene.add(rain);

  function update(focusPos: Vector3, worldDt: number): void {
    // Snap shadow camera target to 2 m increments to avoid sub-texel shadow shimmer
    const snapX = Math.round(focusPos.x * 0.5) * 2;
    const snapZ = Math.round(focusPos.z * 0.5) * 2;
    moonLight.target.position.set(snapX, focusPos.y, snapZ);
    moonLight.position.set(
      snapX + MOON_OFFSET_X,
      focusPos.y + MOON_OFFSET_Y,
      snapZ + MOON_OFFSET_Z,
    );
    moonLight.target.updateMatrixWorld();

    const fall = RAIN_FALL_SPEED * worldDt;
    const minX = focusPos.x - half;
    const maxX = focusPos.x + half;
    const minY = focusPos.y - half * 0.4;
    const maxY = focusPos.y + half * 0.6;
    const minZ = focusPos.z - half;
    const maxZ = focusPos.z + half;
    const spanY = maxY - minY;

    for (let i = 0; i < RAIN.count; i += 1) {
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

  return { update };
}
