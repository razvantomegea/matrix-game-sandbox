import type { Vector3 } from 'three';
import type { World } from '../collision';
import type { AttackPhase, CombatState, IncomingHit } from '../combat';
import type { Mode } from '../player';

export type AgentAiState =
  | 'patrol'
  | 'pursue'
  | 'leap'
  | 'ranged_fire'
  | 'melee_combo'
  | 'dodge'
  | 'staggered'
  | 'knockback'
  | 'downed'
  | 'recover'
  | 'defeated'
  | 'morphing';

export interface AgentState {
  id: string;
  state: AgentAiState;
  stateTimer: number;
  pos: Vector3;
  vel: Vector3;
  yaw: number;
  health: number;
  grounded: boolean;
  comboRemaining: number;
  pose: CombatState;
  aiming: boolean;
  fireCooldown: number;
  burstRemaining: number;
  burstTimer: number;
  dodgeCooldown: number;
  dodgeDir: Vector3;
  lastDodgeRollSerial: number;
  leapReplanTimer: number;
  lostTimer: number;
  claimedCivilianId: string | null;
}

export interface NeoSnapshot {
  pos: Vector3;
  forward: Vector3;
  mode: Mode;
  attackPhase: AttackPhase;
  attackSerial: number;
  roofHeight: number;
}

export interface AgentAiContext {
  world: World;
  neo: NeoSnapshot;
  rng: () => number;
  gunsEnabled: boolean;
}

export type AgentEvent =
  | {
      type: 'telegraph' | 'dodge' | 'downed' | 'kip_up' | 'defeated' | 'leap';
      agentId: string;
      pos: Vector3;
    }
  | { type: 'fire'; agentId: string; muzzle: Vector3; dir: Vector3 }
  | { type: 'melee_strike'; agentId: string; hit: IncomingHit }
  | {
      type: 'wall_slam';
      agentId: string;
      pos: Vector3;
      normal: Vector3;
      speed: number;
    }
  | {
      type: 'morph_start';
      agentId: string;
      pos: Vector3;
      civilianId: string | null;
    };
