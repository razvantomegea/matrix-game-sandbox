import { MathUtils } from 'three';
import { PLAYER, STUNT } from './config';

type GroundStuntKind = 'sideRoll' | 'slide' | 'landingRoll' | 'sweep';

export type StuntKind = GroundStuntKind | 'wallFlip' | 'aerialTwist';

export interface StuntState {
  kind: StuntKind | null;
  time: number;
  dirX: number;
  dirZ: number;
  side: -1 | 1;
  entrySpeed: number;
  queued: boolean;
  blocked: boolean;
  landingArmed: boolean;
  twistUsed: boolean;
  sweepHitDone: boolean;
}

export function createStuntState(): StuntState {
  return {
    kind: null,
    time: 0,
    dirX: 0,
    dirZ: 0,
    side: 1,
    entrySpeed: 0,
    queued: false,
    blocked: false,
    landingArmed: false,
    twistUsed: false,
    sweepHitDone: false,
  };
}

export function copyStuntState(dst: StuntState, src: StuntState): void {
  Object.assign(dst, src);
}

export function startStunt(
  s: StuntState,
  kind: StuntKind,
  dirX: number,
  dirZ: number,
  side: -1 | 1,
  entrySpeed: number,
): void {
  s.kind = kind;
  s.time = 0;
  s.dirX = dirX;
  s.dirZ = dirZ;
  s.side = side;
  s.entrySpeed = entrySpeed;
  s.queued = false;
  s.landingArmed = false;
  s.sweepHitDone = false;
}

export function endStunt(s: StuntState): boolean {
  const { queued } = s;
  s.kind = null;
  s.time = 0;
  s.queued = false;
  return queued;
}

export function stuntProgress(s: StuntState): number {
  if (s.kind === null) return 0;
  return MathUtils.clamp(s.time / STUNT.durationSec[s.kind], 0, 1);
}

export function isGroundStunt(kind: StuntKind | null): kind is GroundStuntKind {
  return kind !== null && kind !== 'wallFlip' && kind !== 'aerialTwist';
}

export function stuntSpeed(s: StuntState): number {
  const p = stuntProgress(s);
  switch (s.kind) {
    case 'sideRoll':
      return (
        (STUNT.sideRollDist / STUNT.durationSec.sideRoll) *
        (Math.PI / 2) *
        Math.sin(Math.PI * p)
      );
    case 'slide':
      return MathUtils.lerp(s.entrySpeed, STUNT.exitSpeed, p);
    case 'landingRoll':
      return MathUtils.lerp(
        Math.max(s.entrySpeed, STUNT.landingRollMinSpeed),
        STUNT.exitSpeed,
        p,
      );
    default:
      return 0;
  }
}

export function stuntHitHeight(s: StuntState): number {
  const p = stuntProgress(s);
  if (!isGroundStunt(s.kind) || p < STUNT.lowFrom || p > STUNT.lowTo) {
    return PLAYER.bodyHeight;
  }
  return STUNT.hitHeight[s.kind];
}

export function stuntEyeDrop(s: StuntState): number {
  if (!isGroundStunt(s.kind)) return 0;
  return STUNT.eyeDrop[s.kind] * Math.sin(Math.PI * stuntProgress(s));
}
