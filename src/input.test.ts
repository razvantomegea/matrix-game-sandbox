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

  it('gives wall-jump priority in wallrun and resets the double-tap timer', () => {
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

  it('maps KeyC to descend, WASD + Shift to move/sprint, and mouse movement to yaw/pitch deltas', () => {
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

  it('fires V/N/R/G toggles once on non-repeat while locked and never on repeat or unlocked', () => {
    let camera = 0;
    let dayNight = 0;
    let rain = 0;
    let grade = 0;
    let locked = true;
    const input = createInput({
      getMode: () => 'ground',
      isLocked: () => locked,
      onToggleCamera: () => {
        camera += 1;
      },
      onToggleDayNight: () => {
        dayNight += 1;
      },
      onToggleRain: () => {
        rain += 1;
      },
      onToggleColorGrade: () => {
        grade += 1;
      },
    });

    input.onKeyDown({ code: 'KeyV', repeat: false }, 1);
    input.onKeyDown({ code: 'KeyV', repeat: true }, 2);
    input.onKeyDown({ code: 'KeyN', repeat: false }, 3);
    input.onKeyDown({ code: 'KeyN', repeat: true }, 4);
    input.onKeyDown({ code: 'KeyR', repeat: false }, 5);
    input.onKeyDown({ code: 'KeyR', repeat: true }, 6);
    input.onKeyDown({ code: 'KeyG', repeat: false }, 7);
    input.onKeyDown({ code: 'KeyG', repeat: true }, 8);
    expect({ camera, dayNight, rain, grade }).toEqual({
      camera: 1,
      dayNight: 1,
      rain: 1,
      grade: 1,
    });

    locked = false;
    input.onKeyDown({ code: 'KeyV', repeat: false }, 9);
    input.onKeyDown({ code: 'KeyN', repeat: false }, 10);
    input.onKeyDown({ code: 'KeyR', repeat: false }, 11);
    input.onKeyDown({ code: 'KeyG', repeat: false }, 12);
    expect({ camera, dayNight, rain, grade }).toEqual({
      camera: 1,
      dayNight: 1,
      rain: 1,
      grade: 1,
    });
  });

  it('fires KeyX Code Vision once on non-repeat while locked, never on repeat or unlocked, and KeyV still toggles camera', () => {
    let codeVision = 0;
    let camera = 0;
    let locked = true;
    const input = createInput({
      getMode: () => 'ground',
      isLocked: () => locked,
      onToggleCodeVision: () => {
        codeVision += 1;
      },
      onToggleCamera: () => {
        camera += 1;
      },
    });

    input.onKeyDown({ code: 'KeyX', repeat: false }, 1);
    input.onKeyDown({ code: 'KeyX', repeat: true }, 2);
    input.onKeyDown({ code: 'KeyV', repeat: false }, 3);
    expect({ codeVision, camera }).toEqual({ codeVision: 1, camera: 1 });

    locked = false;
    input.onKeyDown({ code: 'KeyX', repeat: false }, 4);
    input.onKeyDown({ code: 'KeyV', repeat: false }, 5);
    expect({ codeVision, camera }).toEqual({ codeVision: 1, camera: 1 });
  });

  it('fires KeyB guns toggle once on non-repeat while locked, never on repeat or unlocked', () => {
    let guns = 0;
    let locked = true;
    const input = createInput({
      getMode: () => 'ground',
      isLocked: () => locked,
      onToggleGuns: () => {
        guns += 1;
      },
    });

    input.onKeyDown({ code: 'KeyB', repeat: false }, 1);
    input.onKeyDown({ code: 'KeyB', repeat: true }, 2);
    expect(guns).toBe(1);

    locked = false;
    input.onKeyDown({ code: 'KeyB', repeat: false }, 3);
    expect(guns).toBe(1);
  });

  it('captures LMB punch, MMB/KeyF kick, RMB guard hold, KeyE hold, non-repeat KeyT, and clears on resetHeld', () => {
    let locked = true;
    const input = createInput({
      getMode: () => 'ground',
      isLocked: () => locked,
    });

    let mmbPrevented = false;
    input.onMouseDown({
      button: 0,
    });
    input.onMouseDown({
      button: 1,
      preventDefault: () => {
        mmbPrevented = true;
      },
    });
    input.onMouseDown({ button: 2 });
    input.onKeyDown({ code: 'KeyE', repeat: false }, 100);
    input.onKeyDown({ code: 'KeyT', repeat: false }, 100);

    expect(mmbPrevented).toBe(true);
    expect(input.consumeCombatInput()).toEqual({
      punch: true,
      kick: true,
      guard: true,
      stopBullets: true,
      debugBurst: true,
    });

    input.onKeyDown({ code: 'KeyF', repeat: true }, 120);
    input.onKeyDown({ code: 'KeyT', repeat: true }, 120);
    expect(input.consumeCombatInput()).toEqual({
      punch: false,
      kick: false,
      guard: true,
      stopBullets: true,
      debugBurst: false,
    });

    input.onKeyDown({ code: 'KeyF', repeat: false }, 150);
    input.onMouseUp({ button: 2 });
    input.onKeyUp({ code: 'KeyE' });
    expect(input.consumeCombatInput()).toEqual({
      punch: false,
      kick: true,
      guard: false,
      stopBullets: false,
      debugBurst: false,
    });

    input.onMouseDown({ button: 0 });
    input.onMouseDown({ button: 2 });
    input.onKeyDown({ code: 'KeyE', repeat: false }, 200);
    input.onKeyDown({ code: 'KeyT', repeat: false }, 200);
    input.resetHeld();
    locked = false;
    input.onMouseDown({ button: 0 });
    input.onKeyDown({ code: 'KeyF', repeat: false }, 250);

    expect(input.consumeCombatInput()).toEqual({
      punch: false,
      kick: false,
      guard: false,
      stopBullets: false,
      debugBurst: false,
    });
  });
});

describe('stunt input', () => {
  it('queues one stunt per KeyC press, ignores repeat and clears on reset', () => {
    const input = createInput({ getMode: () => 'ground' });
    input.onKeyDown({ code: 'KeyC', repeat: false }, 0);
    expect(input.consumeIntent()).toMatchObject({ stunt: true, descend: true });
    expect(input.consumeIntent()).toMatchObject({ stunt: false, descend: true });

    input.onKeyDown({ code: 'KeyC', repeat: true }, 30);
    expect(input.consumeIntent().stunt).toBe(false);

    input.onKeyUp({ code: 'KeyC' });
    input.onKeyDown({ code: 'KeyC', repeat: false }, 60);
    input.resetHeld();
    expect(input.consumeIntent().stunt).toBe(false);
  });
});

describe('hero toggle', () => {
  it('fires KeyK once on non-repeat while locked, never on repeat or unlocked', () => {
    let toggles = 0;
    let locked = true;
    const input = createInput({
      getMode: () => 'ground',
      isLocked: () => locked,
      onToggleHero: () => {
        toggles += 1;
      },
    });

    input.onKeyDown({ code: 'KeyK', repeat: false }, 1);
    input.onKeyDown({ code: 'KeyK', repeat: true }, 2);
    expect(toggles).toBe(1);

    locked = false;
    input.onKeyDown({ code: 'KeyK', repeat: false }, 3);
    expect(toggles).toBe(1);
  });
});
