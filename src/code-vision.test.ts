import { describe, expect, it } from 'vitest';
import {
  createCodeVisionState,
  stepCodeVisionState,
  toggleCodeVisionState,
} from './code-vision';

describe('code vision state', () => {
  it('starts inactive with zero blend', () => {
    expect(createCodeVisionState()).toEqual({ active: false, blend: 0 });
  });

  it('toggle activates and returns the new active flag', () => {
    const state = createCodeVisionState();
    expect(toggleCodeVisionState(state)).toBe(true);
    expect(state.active).toBe(true);
  });

  it('snaps blend to 1 after 2 s of stepping while active', () => {
    const state = createCodeVisionState();
    toggleCodeVisionState(state);
    for (let i = 0; i < 120; i += 1) stepCodeVisionState(state, 1 / 60);
    expect(state.blend).toBe(1);
  });

  it('eases back to exactly 0 after toggling off for 2 s', () => {
    const state = createCodeVisionState();
    toggleCodeVisionState(state);
    for (let i = 0; i < 120; i += 1) stepCodeVisionState(state, 1 / 60);
    expect(toggleCodeVisionState(state)).toBe(false);
    for (let i = 0; i < 120; i += 1) stepCodeVisionState(state, 1 / 60);
    expect(state.blend).toBe(0);
  });

  it('leaves blend unchanged when realDt is 0', () => {
    const state = createCodeVisionState();
    toggleCodeVisionState(state);
    stepCodeVisionState(state, 0.1);
    const before = state.blend;
    expect(before).toBeGreaterThan(0);
    expect(before).toBeLessThan(1);
    stepCodeVisionState(state, 0);
    expect(state.blend).toBe(before);
  });
});
