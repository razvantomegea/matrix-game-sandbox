import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { buildWorld } from './collision';
import { FLIGHT, LOOP, PLAYER } from './config';
import { createInput } from './input';
import {
  createPlayerState,
  type GameEvent,
  type Intent,
  type PlayerState,
  updatePlayer,
} from './player';
import { stuntProgress } from './stunts';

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

  it('starts wall-run when sprinting past a wall, wall-jumps on Space, and ends on timeout, Shift release, or losing the wall', () => {
    const tower = { minX: 1, maxX: 17, minZ: -200, maxZ: 60, height: 120 };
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

    const releaseTest = createPlayerState(s.pos.clone());
    releaseTest.vel.copy(s.vel);
    releaseTest.mode = 'wallrun';
    releaseTest.wallSide = 1;
    updatePlayer(
      releaseTest,
      idleIntent({ move: { x: 0, z: 1 }, sprint: false }),
      world,
      LOOP.fixedDt,
      () => {},
    );
    expect(releaseTest.mode).toBe('air');

    const shortWallWorld = buildWorld(
      [{ minX: 1, maxX: 17, minZ: 18, maxZ: 60, height: 120 }],
      40,
    );
    const lostWall = createPlayerState(new Vector3(0.4, 2, 22));
    lostWall.vel.set(0, 2, -PLAYER.sprintSpeed);
    lostWall.mode = 'wallrun';
    lostWall.wallSide = 1;
    for (let i = 0; i < 60; i += 1) {
      updatePlayer(
        lostWall,
        idleIntent({ move: { x: 0, z: 1 }, sprint: true }),
        shortWallWorld,
        LOOP.fixedDt,
        () => {},
      );
    }
    expect(lostWall.mode).toBe('air');

    // Still running at 1.5 s (180 steps), ended by 1.65 s (198 steps)
    for (let i = 0; i < 180; i += 1) {
      updatePlayer(
        s,
        idleIntent({ move: { x: 0, z: 1 }, sprint: true }),
        world,
        LOOP.fixedDt,
        (e) => events.push(e),
      );
    }
    expect(s.mode).toBe('wallrun');

    for (let i = 0; i < 18; i += 1) {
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
    const booms = events.filter((e) => e.type === 'boom');
    expect(booms).toHaveLength(1);
    expect(booms[0]?.dir.length()).toBeCloseTo(1, 5);
    expect(booms[0]?.dir.z).toBeLessThan(0);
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

  it('lands on rooftops with impact when diving at 80 m/s and 220 m/s, lands gently below landSpeed, and slides at mid-speed', () => {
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

    const gentle = createPlayerState(new Vector3(0, 50.02, 0));
    gentle.mode = 'flying';
    gentle.vel.set(0, -3, -2);
    const gentleEvents: GameEvent[] = [];
    updatePlayer(gentle, idleIntent(), world, LOOP.fixedDt, (e) => gentleEvents.push(e));
    expect(gentle.mode).toBe('ground');
    expect(gentle.pos.y).toBe(50);
    expect(gentle.vel.y).toBe(0);
    expect(gentleEvents.map((e) => e.type)).toEqual(['land']);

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

  it('stops velocity into walls in flight without firing boom, preserves sideways speed, and keeps boom disarmed across high-speed relaunch', () => {
    const northWall = { minX: -20, maxX: 20, minZ: -22, maxZ: -2, height: 100 };
    const wallWorld = buildWorld([northWall], 40);

    const pinned = createPlayerState(new Vector3(0, 30, -2 + PLAYER.radius + 0.1));
    pinned.mode = 'flying';
    const pinnedEvents: GameEvent[] = [];
    for (let step = 0; step < 120; step += 1) {
      updatePlayer(
        pinned,
        idleIntent({ move: { x: 0, z: 1 }, sprint: true }),
        wallWorld,
        LOOP.fixedDt,
        (e) => pinnedEvents.push(e),
      );
    }
    expect(pinnedEvents.filter((e) => e.type === 'boom')).toHaveLength(0);
    expect(Math.max(0, -pinned.vel.z)).toBeLessThan(0.01);

    const angledSpeed = FLIGHT.speed * Math.SQRT1_2;
    const angled = createPlayerState(new Vector3(0, 30, -2 + PLAYER.radius + 0.05));
    angled.mode = 'flying';
    angled.yaw = -Math.PI / 4;
    angled.vel.set(angledSpeed, 0, -angledSpeed);
    updatePlayer(
      angled,
      idleIntent({ move: { x: 0, z: 1 } }),
      wallWorld,
      LOOP.fixedDt,
      () => {},
    );
    expect(angled.vel.z).toBeCloseTo(0, 5);
    expect(angled.vel.x).toBeCloseTo(angledSpeed, 5);

    const openWorld = buildWorld([], 40);
    const flyer = createPlayerState(new Vector3(0, 100, 0));
    flyer.mode = 'flying';
    const flightEvents: GameEvent[] = [];
    while (flyer.vel.length() < 216) {
      updatePlayer(
        flyer,
        idleIntent({ move: { x: 0, z: 1 }, sprint: true }),
        openWorld,
        LOOP.fixedDt,
        (e) => flightEvents.push(e),
      );
    }
    expect(flightEvents.filter((e) => e.type === 'boom')).toHaveLength(1);

    updatePlayer(flyer, idleIntent({ doubleTap: true }), openWorld, LOOP.fixedDt, (e) =>
      flightEvents.push(e),
    );
    expect(flyer.mode).toBe('air');

    updatePlayer(
      flyer,
      idleIntent({ doubleTap: true, move: { x: 0, z: 1 }, sprint: true }),
      openWorld,
      LOOP.fixedDt,
      (e) => flightEvents.push(e),
    );
    expect(flyer.mode).toBe('flying');
    expect(flightEvents.filter((e) => e.type === 'boom')).toHaveLength(1);
  });

  it('lands on the ground when entering a wall-run just above a surface', () => {
    const tower = { minX: 1, maxX: 17, minZ: -60, maxZ: 60, height: 120 };
    const world = buildWorld([tower], 40);
    const s = createPlayerState(new Vector3(0.4, 0.01, 20));
    s.mode = 'air';
    s.vel.set(0, -4, -16);
    const events: GameEvent[] = [];

    updatePlayer(
      s,
      idleIntent({ move: { x: 0, z: 1 }, sprint: true }),
      world,
      LOOP.fixedDt,
      (e) => events.push(e),
    );

    expect(s.mode).toBe('ground');
    expect(s.pos.y).toBe(0);
    expect(s.vel.y).toBe(0);
    expect(s.wallSide).toBe(0);
    expect(events.map((e) => e.type)).toEqual(['land']);
  });
});

describe('stunts', () => {
  const flat = () => buildWorld([], 40);

  function step(
    s: PlayerState,
    world: ReturnType<typeof buildWorld>,
    overrides: Partial<Intent> = {},
    dt = LOOP.fixedDt,
  ): void {
    updatePlayer(s, idleIntent(overrides), world, dt, () => {});
  }

  function stepUntil(
    s: PlayerState,
    world: ReturnType<typeof buildWorld>,
    done: () => boolean,
    overrides: Partial<Intent> = {},
  ): void {
    for (let n = 0; n < 600 && !done(); n += 1) step(s, world, overrides);
    expect(done()).toBe(true);
  }

  const forward = { move: { x: 0, z: 1 }, sprint: true };

  function sliding(world = flat(), spawn = new Vector3()): PlayerState {
    const s = createPlayerState(spawn);
    step(s, world, { ...forward, stunt: true });
    expect(s.stunt.kind).toBe('slide');
    return s;
  }

  function jumping(world: ReturnType<typeof buildWorld>, steps: number): PlayerState {
    const s = createPlayerState();
    step(s, world, { jump: true });
    for (let n = 0; n < steps; n += 1) step(s, world);
    expect(s.mode).toBe('air');
    return s;
  }

  it('starts the stunt the situation calls for', () => {
    const world = flat();
    const sweep = createPlayerState();
    step(sweep, world, { stunt: true });
    expect(sweep.stunt.kind).toBe('sweep');

    const roll = createPlayerState();
    step(roll, world, { move: { x: -1, z: 0 }, stunt: true });
    expect(roll.stunt).toMatchObject({ kind: 'sideRoll', side: -1 });

    expect(sliding().stunt.entrySpeed).toBe(PLAYER.sprintSpeed);

    const twist = jumping(world, 10);
    step(twist, world, { stunt: true });
    expect(twist.stunt).toMatchObject({ kind: 'aerialTwist', twistUsed: true });

    const flip = createPlayerState(new Vector3(0, 5, 0));
    flip.mode = 'wallrun';
    flip.wallSide = 1;
    step(flip, world, { stunt: true });
    expect(flip.stunt.kind).toBe('wallFlip');
    expect(flip.mode).toBe('air');
    expect(flip.vel.y).toBeGreaterThan(10);
    expect(Math.hypot(flip.stunt.dirX, flip.stunt.dirZ)).toBeCloseTo(1);
  });

  it('flips off the wall it was running on', () => {
    const world = buildWorld(
      [{ minX: 1, maxX: 17, minZ: -200, maxZ: 60, height: 120 }],
      40,
    );
    const s = createPlayerState(new Vector3(0.4, 5, 0));
    s.mode = 'wallrun';
    s.wallSide = 1;
    step(s, world, { stunt: true });
    expect(s.stunt).toMatchObject({ kind: 'wallFlip', dirX: -1 });
    expect(s.vel.x).toBeLessThan(0);
  });

  it('starts nothing while flying or blocked', () => {
    const world = flat();
    const flying = createPlayerState(new Vector3(0, 20, 0));
    flying.mode = 'flying';
    step(flying, world, { stunt: true });
    expect(flying.stunt.kind).toBeNull();

    const blocked = createPlayerState();
    blocked.stunt.blocked = true;
    step(blocked, world, { stunt: true });
    expect(blocked.stunt.kind).toBeNull();
  });

  it('rolls 3.6 m to the right', () => {
    const world = flat();
    const s = createPlayerState();
    step(s, world, { move: { x: 1, z: 0 }, stunt: true });
    stepUntil(s, world, () => s.stunt.kind === null);
    expect(Math.abs(s.pos.x - 3.6)).toBeLessThan(0.1);
  });

  it('stops a slide outside a wall', () => {
    const world = buildWorld(
      [{ minX: -10, maxX: 10, minZ: -20, maxZ: -2, height: 40 }],
      40,
    );
    const s = sliding(world);
    stepUntil(s, world, () => s.stunt.kind === null, forward);
    expect(s.pos.z).toBeGreaterThanOrEqual(-2 + PLAYER.radius - 1e-3);
  });

  it('keeps speed off a roof and turns a queued press into a twist', () => {
    const world = buildWorld([{ minX: -5, maxX: 5, minZ: -7, maxZ: 5, height: 10 }], 40);
    const plain = sliding(world, new Vector3(0, 10, 0));
    stepUntil(plain, world, () => plain.mode === 'air', forward);
    expect(plain.stunt.kind).toBeNull();
    expect(Math.hypot(plain.vel.x, plain.vel.z)).toBeGreaterThan(6);

    const queued = sliding(world, new Vector3(0, 10, 0));
    stepUntil(queued, world, () => stuntProgress(queued.stunt) >= 0.7, forward);
    step(queued, world, { ...forward, stunt: true });
    stepUntil(queued, world, () => queued.mode === 'air', forward);
    expect(queued.stunt.kind).toBe('aerialTwist');
  });

  it('chains from a late press, choosing by the speed asked for', () => {
    const chain = (overrides: Partial<Intent>, pressAt: number): PlayerState => {
      const world = flat();
      const s = sliding(world);
      stepUntil(s, world, () => stuntProgress(s.stunt) >= pressAt, forward);
      step(s, world, { ...overrides, stunt: true });
      stepUntil(s, world, () => s.stunt.time === 0, overrides);
      return s;
    };
    expect(chain(forward, 0.7).stunt.kind).toBe('slide');
    expect(chain({ move: { x: 0, z: 1 } }, 0.7).stunt.kind).toBe('sweep');
    expect(chain(forward, 0.3).stunt.kind).toBeNull();
  });

  it.each([60, 6])('turns a late twist press into a landing roll (%i steps)', (at) => {
    const world = flat();
    const s = jumping(world, at);
    step(s, world, { stunt: true });
    stepUntil(s, world, () => stuntProgress(s.stunt) >= 0.7);
    step(s, world, { stunt: true });
    stepUntil(s, world, () => s.mode === 'ground');
    expect(s.stunt.kind).toBe('landingRoll');
  });

  it('discards an armed roll when blocked at touchdown', () => {
    const world = flat();
    const s = jumping(world, 0);
    stepUntil(s, world, () => s.vel.y <= -8);
    step(s, world, { stunt: true });
    expect(s.stunt).toMatchObject({ kind: null, landingArmed: true });
    s.stunt.blocked = true;
    stepUntil(s, world, () => s.mode === 'ground');
    expect(s.stunt).toMatchObject({ kind: null, landingArmed: false });
  });

  it('allows one twist per jump', () => {
    const world = flat();
    const s = jumping(world, 1);
    step(s, world, { stunt: true });
    stepUntil(s, world, () => s.stunt.kind === null);
    expect(s.mode).toBe('air');
    step(s, world, { stunt: true });
    expect(s.stunt).toMatchObject({ kind: null, landingArmed: false });
  });

  it('lets jump cancel a ground stunt only late', () => {
    const world = flat();
    const s = sliding(world);
    stepUntil(s, world, () => stuntProgress(s.stunt) >= 0.3, forward);
    step(s, world, { ...forward, jump: true });
    expect(s.stunt.kind).toBe('slide');
    stepUntil(s, world, () => stuntProgress(s.stunt) >= 0.7, forward);
    step(s, world, { ...forward, jump: true });
    expect(s.stunt.kind).toBeNull();
    expect(s.vel.y).toBeGreaterThan(0);
  });

  it('drops the stunt when flight starts', () => {
    const world = flat();
    const s = sliding(world);
    step(s, world, { ...forward, jump: true, doubleTap: true });
    expect(s.mode).toBe('flying');
    expect(s.stunt.kind).toBeNull();
  });
});
