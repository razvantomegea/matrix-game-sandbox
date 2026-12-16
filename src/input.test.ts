import { describe, expect, it } from 'vitest';
import { INPUT } from './config';
import { createInput, isDoubleTap } from './input';
import type { Mode } from './player';

describe('isDoubleTap', () => {
  it('returns true for 200 ms, false for 300 ms, and false for null prev', () => {
    expect(isDoubleTap(1000, 1200, INPUT.doubleTapMs)).toBe(true);
    expect(isDoubleTap(1000, 1300, INPUT.doubleTapMs)).toBe(false);
    expect(isDoubleTap(null, 1200, INPUT.doubleTapMs)).toBe(false);
  });
});

describe('createInput', () => {
  it('ignores event.repeat for Space double-tap and Q/H toggles while keeping held ascend', () => {
    let bulletToggles = 0;
    let helpToggles = 0;
    const mode: Mode = 'flying';
    const input = createInput({
      getMode: () => mode,
      onToggleBulletTime: () => {
        bulletToggles += 1;
      },
      onToggleHelp: () => {
        helpToggles += 1;
      },
    });

    input.onKeyDown({ code: 'Space', repeat: false }, 1000);
    expect(input.consumeIntent().doubleTap).toBe(false);

    input.onKeyDown({ code: 'Space', repeat: true }, 1030);
    input.onKeyDown({ code: 'Space', repeat: true }, 1060);
    const heldIntent = input.consumeIntent();
    expect(heldIntent.doubleTap).toBe(false);
    expect(heldIntent.ascend).toBe(true);

    input.onKeyDown({ code: 'KeyQ', repeat: false }, 1100);
    input.onKeyDown({ code: 'KeyQ', repeat: true }, 1130);
    input.onKeyDown({ code: 'KeyH', repeat: false }, 1150);
    input.onKeyDown({ code: 'KeyH', repeat: true }, 1180);
    expect(bulletToggles).toBe(1);
    expect(helpToggles).toBe(1);
  });

  it('gives wall-jump priority in wallrun and resets the double-tap timer (D-10)', () => {
    let mode: Mode = 'ground';
    const input = createInput({ getMode: () => mode });

    input.onKeyDown({ code: 'Space', repeat: false }, 1000);
    input.onKeyUp({ code: 'Space' });
    expect(input.consumeIntent()).toMatchObject({ jump: true, doubleTap: false });

    mode = 'wallrun';
    input.onKeyDown({ code: 'Space', repeat: false }, 1200);
    input.onKeyUp({ code: 'Space' });
    expect(input.consumeIntent()).toMatchObject({ jump: true, doubleTap: false });

    mode = 'air';
    input.onKeyDown({ code: 'Space', repeat: false }, 1350);
    input.onKeyUp({ code: 'Space' });
    expect(input.consumeIntent().doubleTap).toBe(false);

    input.onKeyDown({ code: 'Space', repeat: false }, 1500);
    expect(input.consumeIntent().doubleTap).toBe(true);
  });

  it('maps KeyC to descend, WASD + Shift to move/sprint, and mouse movement to yaw/pitch deltas (D-11, S6)', () => {
    const input = createInput({ getMode: () => 'flying' });
    input.onKeyDown({ code: 'KeyW', repeat: false }, 0);
    input.onKeyDown({ code: 'KeyD', repeat: false }, 0);
    input.onKeyDown({ code: 'KeyC', repeat: false }, 0);
    input.onKeyDown({ code: 'ShiftLeft', repeat: false }, 0);
    input.onMouseMove({ movementX: 100, movementY: 50 });

    const step1 = input.consumeIntent();
    expect(step1.move).toEqual({ x: 1, z: 1 });
    expect(step1.descend).toBe(true);
    expect(step1.sprint).toBe(true);
    expect(step1.yawDelta).toBeCloseTo(-100 * INPUT.mouseSens, 6);
    expect(step1.pitchDelta).toBeCloseTo(-50 * INPUT.mouseSens, 6);

    const step2 = input.consumeIntent();
    expect(step2.yawDelta).toBe(0);
    expect(step2.pitchDelta).toBe(0);
    expect(step2.descend).toBe(true);
  });
});
