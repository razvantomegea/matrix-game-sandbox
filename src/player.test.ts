import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { buildWorld } from './collision';
import { FLIGHT, LOOP, PLAYER } from './config';
import { createInput } from './input';
import { createPlayerState, type GameEvent, type Intent, updatePlayer } from './player';

function idleIntent(overrides: Partial<Intent> = {}): Intent {
  return {
    move: { x: 0, z: 0 },
    yawDelta: 0,
    pitchDelta: 0,
    sprint: false,
    jump: false,
    doubleTap: false,
    ascend: false,
    descend: false,
    ...overrides,
  };
}

describe('updatePlayer', () => {
  it('reaches jump apex ~3.27 m (+/-0.1 m) and lands back on ground', () => {
    const world = buildWorld([], 40);
    const s = createPlayerState();
    const events: GameEvent[] = [];

    updatePlayer(s, idleIntent({ jump: true }), world, LOOP.fixedDt, (e) =>
      events.push(e),
    );
    expect(s.mode).toBe('air');

    let maxY = s.pos.y;
    for (let i = 0; i < 150; i += 1) {
      updatePlayer(s, idleIntent(), world, LOOP.fixedDt, (e) => events.push(e));
      if (s.pos.y > maxY) {
        maxY = s.pos.y;
      }
    }

    expect(maxY).toBeGreaterThanOrEqual(3.17);
    expect(maxY).toBeLessThanOrEqual(3.37);
    expect(s.mode).toBe('ground');
    expect(s.pos.y).toBe(0);
    expect(events.some((e) => e.type === 'land')).toBe(true);
  });

  it('starts wall-run in the §2 north-sprint scenario, wall-jumps on Space (D-10), and times out at 1.6 s', () => {
    const tower = { minX: 1, maxX: 17, minZ: -60, maxZ: 60, height: 120 };
    const world = buildWorld([tower], 40);
    const s = createPlayerState(new Vector3(0.4, 0, 20));
    const events: GameEvent[] = [];

    updatePlayer(
      s,
      idleIntent({ move: { x: 0, z: 1 }, sprint: true }),
      world,
      LOOP.fixedDt,
      (e) => events.push(e),
    );
    updatePlayer(
      s,
      idleIntent({ move: { x: 0, z: 1 }, sprint: true, jump: true }),
      world,
      LOOP.fixedDt,
      (e) => events.push(e),
    );
    updatePlayer(
      s,
      idleIntent({ move: { x: 0, z: 1 }, sprint: true }),
      world,
      LOOP.fixedDt,
      (e) => events.push(e),
    );

    expect(s.mode).toBe('wallrun');
    expect(s.wallSide).toBe(1);
    expect(s.roll).toBeGreaterThan(0);

    // Space during wallrun wall-jumps away even if doubleTap were passed (D-10)
    const jumpTest = createPlayerState(s.pos.clone());
    jumpTest.vel.copy(s.vel);
    jumpTest.mode = 'wallrun';
    jumpTest.wallSide = 1;
    updatePlayer(
      jumpTest,
      idleIntent({ move: { x: 0, z: 1 }, sprint: true, jump: true, doubleTap: true }),
      world,
      LOOP.fixedDt,
      (e) => events.push(e),
    );
    expect(jumpTest.mode).toBe('air');
    expect(jumpTest.vel.x).toBeLessThan(0);

    // Original wallrun expires after wallRunMaxTime (1.6 s = 192 steps)
    for (let i = 0; i < 200; i += 1) {
      updatePlayer(
        s,
        idleIntent({ move: { x: 0, z: 1 }, sprint: true }),
        world,
        LOOP.fixedDt,
        (e) => events.push(e),
      );
    }
    expect(s.mode).toBe('air');
  });

  it('launches flight on doubleTap, emits boom once until re-armed below 80% boomSpeed, and banks on yawDelta', () => {
    const world = buildWorld([], 40);
    const s = createPlayerState(new Vector3(0, 20, 0));
    s.mode = 'air';
    const events: GameEvent[] = [];

    updatePlayer(s, idleIntent({ doubleTap: true }), world, LOOP.fixedDt, (e) =>
      events.push(e),
    );
    expect(s.mode).toBe('flying');
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe('launch');

    // Accelerate in supersonic flight above boomSpeed (150 m/s)
    for (let i = 0; i < 120; i += 1) {
      updatePlayer(
        s,
        idleIntent({ move: { x: 0, z: 1 }, sprint: true, yawDelta: -0.02 }),
        world,
        LOOP.fixedDt,
        (e) => events.push(e),
      );
    }
    expect(s.vel.length()).toBeGreaterThan(FLIGHT.boomSpeed);
    expect(events.filter((e) => e.type === 'boom')).toHaveLength(1);
    expect(s.roll).toBeLessThan(0);

    // Drop below boomSpeed but above 0.8 * boomSpeed (135 m/s) -> does NOT re-arm
    s.vel.set(0, 0, -135);
    updatePlayer(s, idleIntent(), world, LOOP.fixedDt, (e) => events.push(e));
    s.vel.set(0, 0, -160);
    updatePlayer(
      s,
      idleIntent({ move: { x: 0, z: 1 }, sprint: true }),
      world,
      LOOP.fixedDt,
      (e) => events.push(e),
    );
    expect(events.filter((e) => e.type === 'boom')).toHaveLength(1);

    // Drop below 0.8 * boomSpeed (110 m/s) -> re-arms and fires second boom on re-crossing
    s.vel.set(0, 0, -110);
    updatePlayer(s, idleIntent(), world, LOOP.fixedDt, (e) => events.push(e));
    expect(s.boomArmed).toBe(true);
    s.vel.set(0, 0, -170);
    updatePlayer(
      s,
      idleIntent({ move: { x: 0, z: 1 }, sprint: true }),
      world,
      LOOP.fixedDt,
      (e) => events.push(e),
    );
    expect(events.filter((e) => e.type === 'boom')).toHaveLength(2);
  });

  it('lands on rooftops with impact when diving at 80 m/s and 220 m/s, and slides at mid-speed (S1, R-09, D-12)', () => {
    const roof = { minX: -10, maxX: 10, minZ: -10, maxZ: 10, height: 50 };
    const world = buildWorld([roof], 40);

    for (const diveSpeed of [80, 220]) {
      const s = createPlayerState(new Vector3(0, 50.2, 0));
      s.mode = 'flying';
      s.vel.set(0, -diveSpeed, 0);
      const events: GameEvent[] = [];

      updatePlayer(s, idleIntent(), world, LOOP.fixedDt, (e) => events.push(e));

      expect(s.mode).toBe('ground');
      expect(s.pos.y).toBe(50);
      expect(events).toHaveLength(1);
      expect(events[0]?.type).toBe('impact');
      expect(events[0]?.strength).toBeGreaterThanOrEqual(1);
    }

    // Mid-speed contact (20 m/s downward: between landSpeed=6 and diveImpactSpeed=60) slides in flying
    const mid = createPlayerState(new Vector3(0, 50.05, 0));
    mid.mode = 'flying';
    mid.vel.set(0, -20, -25);
    const midEvents: GameEvent[] = [];
    updatePlayer(mid, idleIntent({ move: { x: 0, z: 1 } }), world, LOOP.fixedDt, (e) =>
      midEvents.push(e),
    );
    expect(mid.mode).toBe('flying');
    expect(mid.pos.y).toBe(50);
    expect(mid.vel.y).toBe(0);
    expect(midEvents).toHaveLength(0);
  });

  it('clamps x when walking into a wall', () => {
    const wallBox = { minX: 2, maxX: 18, minZ: -10, maxZ: 10, height: 40 };
    const world = buildWorld([wallBox], 40);
    const s = createPlayerState(new Vector3(0, 0, 0));

    for (let i = 0; i < 60; i += 1) {
      updatePlayer(
        s,
        idleIntent({ move: { x: 1, z: 0 } }),
        world,
        LOOP.fixedDt,
        () => {},
      );
    }

    expect(s.pos.x).toBeCloseTo(2 - PLAYER.radius, 4);
  });

  it('exits flight on two Space taps without jumping on a roof, and enters air in mid-air', () => {
    const roof = { minX: -10, maxX: 10, minZ: -10, maxZ: 10, height: 50 };
    const world = buildWorld([roof], 40);
    const onRoof = createPlayerState(new Vector3(0, 50, 0));
    onRoof.mode = 'flying';
    onRoof.vel.set(0, 0, -10);
    const roofInput = createInput({ getMode: () => onRoof.mode });
    const roofEvents: GameEvent[] = [];

    roofInput.onKeyDown({ code: 'Space', repeat: false }, 1000);
    roofInput.onKeyUp({ code: 'Space' });
    updatePlayer(onRoof, roofInput.consumeIntent(), world, LOOP.fixedDt, (e) =>
      roofEvents.push(e),
    );

    roofInput.onKeyDown({ code: 'Space', repeat: false }, 1120);
    roofInput.onKeyUp({ code: 'Space' });
    updatePlayer(onRoof, roofInput.consumeIntent(), world, LOOP.fixedDt, (e) =>
      roofEvents.push(e),
    );

    expect(onRoof.mode).toBe('ground');
    expect(onRoof.vel.y).toBe(0);
    expect(onRoof.pos.y).toBe(50);
    expect(roofEvents).toHaveLength(0);

    const midAir = createPlayerState(new Vector3(0, 80, 0));
    midAir.mode = 'flying';
    const airInput = createInput({ getMode: () => midAir.mode });

    airInput.onKeyDown({ code: 'Space', repeat: false }, 2000);
    airInput.onKeyUp({ code: 'Space' });
    updatePlayer(midAir, airInput.consumeIntent(), world, LOOP.fixedDt, () => {});

    airInput.onKeyDown({ code: 'Space', repeat: false }, 2120);
    airInput.onKeyUp({ code: 'Space' });
    updatePlayer(midAir, airInput.consumeIntent(), world, LOOP.fixedDt, () => {});

    expect(midAir.mode).toBe('air');
  });

  it('banks consistently at 30, 60 and 120 FPS and clamps peak roll at maxBank', () => {
    const world = buildWorld([], 40);

    for (const stride of [1, 2, 4]) {
      const s = createPlayerState(new Vector3(0, 100, 0));
      s.mode = 'flying';
      let sumLastSec = 0;

      for (let step = 0; step < 240; step += 1) {
        const yawDelta = step % stride === 0 ? 2 * LOOP.fixedDt * stride : 0;
        updatePlayer(s, idleIntent({ yawDelta }), world, LOOP.fixedDt, () => {});
        if (step >= 120) {
          sumLastSec += s.roll;
        }
      }

      const avgRoll = sumLastSec / 120;
      expect(avgRoll).toBeGreaterThanOrEqual(0.28);
      expect(avgRoll).toBeLessThanOrEqual(0.32);
    }

    const fastTurn = createPlayerState(new Vector3(0, 100, 0));
    fastTurn.mode = 'flying';
    let peakRoll = 0;
    for (let step = 0; step < 240; step += 1) {
      updatePlayer(
        fastTurn,
        idleIntent({ yawDelta: 4 * LOOP.fixedDt }),
        world,
        LOOP.fixedDt,
        () => {},
      );
      peakRoll = Math.max(peakRoll, fastTurn.roll);
    }

    expect(peakRoll).toBeGreaterThanOrEqual(0.49);
    expect(peakRoll).toBeLessThanOrEqual(0.5);
  });
});
