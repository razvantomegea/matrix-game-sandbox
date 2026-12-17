import { Color, DirectionalLight, FogExp2, LineSegments, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  createAtmosphere,
  createAtmosphereState,
  stepAtmosphereState,
  toggleDayNightState,
  toggleRainState,
} from './atmosphere';
import { ATMOSPHERE, FOG, RAIN } from './config';

function setup() {
  const scene = new Scene();
  const atmosphere = createAtmosphere(scene);
  const rain = scene.children.find((c): c is LineSegments => c instanceof LineSegments);
  const sun = scene.children.find(
    (c): c is DirectionalLight => c instanceof DirectionalLight,
  );
  if (!rain || !sun) throw new Error('atmosphere objects missing');
  const fog = scene.fog;
  if (!(fog instanceof FogExp2)) throw new Error('fog missing');
  const background = scene.background;
  if (!(background instanceof Color)) throw new Error('background missing');
  return { scene, atmosphere, rain, sun, fog, background };
}

function settle(atmosphere: ReturnType<typeof createAtmosphere>, seconds: number): void {
  const focus = new Vector3();
  for (let i = 0; i < seconds * 60; i += 1) atmosphere.update(focus, 1 / 60);
}

describe('atmosphere state', () => {
  it('starts night and wet, toggles targets, and eases without overshoot', () => {
    const state = createAtmosphereState();
    expect(state).toEqual({
      targetDay: 0,
      dayBlend: 0,
      targetWet: 1,
      wetness: 1,
      rainScale: 1,
    });

    expect(toggleDayNightState(state)).toBe(true);
    expect(toggleRainState(state)).toBe(false);
    stepAtmosphereState(state, 0.1);
    expect(state.dayBlend).toBeGreaterThan(0);
    expect(state.dayBlend).toBeLessThan(1);
    expect(state.wetness).toBeLessThan(1);
    expect(state.wetness).toBeGreaterThan(0);

    for (let i = 0; i < 600; i += 1) stepAtmosphereState(state, 0.1);
    expect(state.dayBlend).toBe(1);
    expect(state.wetness).toBe(0);

    expect(toggleDayNightState(state)).toBe(false);
    expect(toggleRainState(state)).toBe(true);
  });
});

describe('createAtmosphere', () => {
  it('boots nocturnal and rainy with fog-matched background and no environment map', () => {
    const { scene, atmosphere, rain, fog, background } = setup();

    expect(atmosphere.sky.visible).toBe(false);
    expect(background.getHex()).toBe(FOG.color);
    expect(fog.color.getHex()).toBe(FOG.color);
    expect(fog.density).toBe(FOG.density);
    expect(rain.visible).toBe(true);
    expect(scene.environment).toBeNull();
    expect(atmosphere.getEnvironmentTexture()).toBeNull();
    expect(atmosphere.getEnvironmentIntensity()).toBe(ATMOSPHERE.nightEnvIntensity);
  });

  it('eases to daytime: sky visible, fog and background haze, brighter sun and IBL', () => {
    const { atmosphere, fog, background, sun } = setup();
    const nightIntensity = sun.intensity;

    expect(atmosphere.toggleDayNight()).toBe(true);
    settle(atmosphere, 8);

    expect(atmosphere.state.dayBlend).toBe(1);
    expect(atmosphere.sky.visible).toBe(true);
    expect(fog.color.getHex()).toBe(ATMOSPHERE.dayFogColor);
    expect(background.getHex()).toBe(ATMOSPHERE.dayFogColor);
    expect(fog.density).toBeCloseTo(ATMOSPHERE.dayFogDensity, 10);
    expect(sun.intensity).toBeCloseTo(3.4, 10);
    expect(sun.intensity).toBeGreaterThan(nightIntensity);
    expect(atmosphere.getEnvironmentIntensity()).toBeCloseTo(
      ATMOSPHERE.dayEnvIntensity,
      10,
    );

    expect(atmosphere.toggleDayNight()).toBe(false);
    settle(atmosphere, 8);
    expect(atmosphere.sky.visible).toBe(false);
    expect(background.getHex()).toBe(FOG.color);
  });

  it('fades and hides rain when dry and halves the draw range on setRainScale(0.5)', () => {
    const { atmosphere, rain } = setup();
    expect(rain.geometry.drawRange.count).toBe(Number.POSITIVE_INFINITY);

    atmosphere.setRainScale(0.5);
    expect(rain.geometry.drawRange.start).toBe(0);
    expect(rain.geometry.drawRange.count).toBe(RAIN.count);

    expect(atmosphere.toggleRain()).toBe(false);
    settle(atmosphere, 6);
    expect(atmosphere.state.wetness).toBe(0);
    expect(rain.visible).toBe(false);

    atmosphere.setRainScale(5);
    expect(atmosphere.state.rainScale).toBe(1);
  });

  it('snaps the shadow target to 2 m increments around the focus position', () => {
    const { atmosphere, sun } = setup();
    atmosphere.update(new Vector3(3.1, 0, 5.2), 1 / 60);

    expect(sun.target.position.x).toBe(4);
    expect(sun.target.position.z).toBe(6);
  });

  it('removes its objects on dispose', () => {
    const { scene, atmosphere } = setup();
    atmosphere.dispose();
    expect(scene.children.some((c) => c instanceof LineSegments)).toBe(false);
    expect(scene.children.some((c) => c instanceof DirectionalLight)).toBe(false);
  });
});
