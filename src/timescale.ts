import { TIME } from './config';

export interface TimeScale {
  world: number;
  player: number;
  active: boolean;
  focus: number;
}

const MIN_TOGGLE_FOCUS = 0.1;

export function createTimeScale(): TimeScale {
  return {
    world: 1,
    player: 1,
    active: false,
    focus: 1,
  };
}

export function toggle(t: TimeScale): boolean {
  if (t.active) {
    t.active = false;
    return true;
  }
  if (t.focus < MIN_TOGGLE_FOCUS) {
    return false;
  }
  t.active = true;
  return true;
}

export function tick(t: TimeScale, realDt: number): void {
  if (realDt <= 0) {
    return;
  }

  if (t.active) {
    t.focus = Math.max(0, t.focus - TIME.drainPerSec * realDt);
    if (t.focus === 0) {
      t.active = false;
    }
  } else {
    t.focus = Math.min(1, t.focus + TIME.refillPerSec * realDt);
  }

  const targetWorld = t.active ? TIME.worldSlow : 1;
  const targetPlayer = t.active ? TIME.playerSlow : 1;
  const k = 1 - Math.exp(-realDt / TIME.easeSec);

  t.world += (targetWorld - t.world) * k;
  t.player += (targetPlayer - t.player) * k;
}
