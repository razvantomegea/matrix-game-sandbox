import {
  type AnimationAction,
  AnimationMixer,
  LoopOnce,
  LoopRepeat,
  MathUtils,
  type Object3D,
} from 'three';
import type { CombatState } from '../combat';
import { COMBAT, FLIGHT } from '../config';
import type { StrikeKinematics } from '../strike-motion';
import type { NeoClipName, NeoClips } from './asset-loader';
import type { HumanoidPoseInput } from './pose';

export const FALLBACK: Record<NeoClipName, NeoClipName[]> = {
  idle: ['combat_idle'],
  combat_idle: ['idle'],
  walk: ['run', 'idle', 'combat_idle'],
  run: ['walk', 'idle', 'combat_idle'],
  jab: ['cross', 'combat_idle', 'idle'],
  cross: ['jab', 'combat_idle', 'idle'],
  elbow: ['hook', 'cross', 'jab', 'combat_idle', 'idle'],
  hook: ['cross', 'jab', 'combat_idle', 'idle'],
  kick_push: ['kick_roundhouse', 'combat_idle', 'idle'],
  kick_roundhouse: ['kick_push', 'combat_idle', 'idle'],
  guard: ['combat_idle', 'idle'],
  parry: ['guard', 'combat_idle', 'idle'],
  fly_hover: ['idle', 'combat_idle'],
  fly_fast: ['fly_hover', 'idle', 'combat_idle'],
};

const STRIKE_CLIPS: ReadonlySet<NeoClipName> = new Set([
  'jab',
  'cross',
  'elbow',
  'hook',
  'kick_push',
  'kick_roundhouse',
]);
const COMBAT_CLIPS: ReadonlySet<NeoClipName> = new Set([
  ...STRIKE_CLIPS,
  'guard',
  'parry',
]);
const COMBAT_FADE_SEC = 0.08;
const LOCOMOTION_FADE_SEC = 0.2;
/** Authored ground speed (m/s) of the locomotion clips. */
const NOMINAL_SPEED: Partial<Record<NeoClipName, number>> = { walk: 1.5, run: 4 };
const MOVING_SPEED = 0.2;
const RUN_SPEED = 2.75;
const FAST_FLIGHT_SPEED = FLIGHT.landSpeed + FLIGHT.speed * 0.25;

const COMBO_CLIPS: readonly NeoClipName[] = ['jab', 'cross', 'elbow'];

export function selectNeoClip(
  input: HumanoidPoseInput,
  combat: CombatState | undefined,
  kin: StrikeKinematics,
  stanceActive: boolean,
): NeoClipName {
  if (combat && kin.stage !== 'none') {
    if (combat.action === 'kick') {
      return combat.kickVariant === 'push' ? 'kick_push' : 'kick_roundhouse';
    }
    if (combat.comboStep >= COMBAT.comboSteps) return 'hook';
    return COMBO_CLIPS[combat.comboStep - 1] ?? 'jab';
  }
  if (combat && combat.parryFlashTimer > 0) return 'parry';
  if (combat?.guarding) return 'guard';
  if (input.mode === 'flying') {
    const speed = Math.hypot(input.horizontalSpeed, input.verticalVel);
    return speed > FAST_FLIGHT_SPEED ? 'fly_fast' : 'fly_hover';
  }
  if (input.mode !== 'air') {
    if (input.horizontalSpeed > RUN_SPEED) return 'run';
    if (input.horizontalSpeed > MOVING_SPEED) return 'walk';
  }
  return stanceActive ? 'combat_idle' : 'idle';
}

export interface NeoClipPlayer {
  mixer: AnimationMixer;
  /** False when neither `name` nor its fallbacks have a clip; bones are then left to the caller. */
  update(name: NeoClipName, kin: StrikeKinematics, speed: number, dt: number): boolean;
  reset(): void;
}

export function createNeoClipPlayer(root: Object3D, clips: NeoClips): NeoClipPlayer {
  const mixer = new AnimationMixer(root);
  const live = new Set<AnimationAction>();
  let current: AnimationAction | null = null;

  function reset(): void {
    mixer.stopAllAction();
    live.clear();
    current = null;
  }

  function enter(next: AnimationAction, strike: boolean): void {
    if (!live.has(next)) {
      next.reset().setEffectiveWeight(live.size > 0 ? 0 : 1);
      live.add(next);
    }
    next.setLoop(strike ? LoopOnce : LoopRepeat, Number.POSITIVE_INFINITY);
    next.clampWhenFinished = strike;
    next.paused = strike;
    next.play();
    current = next;
  }

  /** `crossFadeTo` restarts from full weight and pops when interrupted, so weights are stepped here. */
  function fade(to: AnimationAction, step: number): void {
    const from = to.getEffectiveWeight();
    const weight = Math.min(1, from + step);
    const rest = from < 1 ? (1 - weight) / (1 - from) : 0;
    to.setEffectiveWeight(weight);
    for (const action of live) {
      if (action === to) continue;
      action.setEffectiveWeight(action.getEffectiveWeight() * rest);
      if (rest === 0) {
        action.stop();
        live.delete(action);
      }
    }
  }

  return {
    mixer,
    reset,
    update(name, kin, speed, dt) {
      const resolved = [name, ...FALLBACK[name]].find((candidate) => clips[candidate]);
      const clip = resolved && clips[resolved];
      if (!resolved || !clip) {
        reset();
        return false;
      }

      const next = mixer.clipAction(clip);
      const strike = STRIKE_CLIPS.has(resolved);
      if (next !== current) enter(next, strike);
      fade(
        next,
        dt / (COMBAT_CLIPS.has(resolved) ? COMBAT_FADE_SEC : LOCOMOTION_FADE_SEC),
      );

      const nominal = NOMINAL_SPEED[resolved];
      next.timeScale = nominal ? MathUtils.clamp(speed / nominal, 0.5, 2.5) : 1;
      // Scrubbed, not played: a paused action has no time scale, so `update` leaves it in place.
      if (strike) next.time = Math.min(kin.progress, 0.999) * clip.duration;
      mixer.update(dt);
      return true;
    },
  };
}
