import type { Vector3 } from 'three';
import type { AgentRenderer } from './agents/agent-render';
import { threatAngle } from './agents/agent-system';
import type { AgentEvent } from './agents/agent-types';
import type { SoundEngine } from './audio';
import type { IncomingHit, ParryResult } from './combat';
import { AGENT } from './config';
import type { FxSystem } from './fx';
import type { Hud } from './hud';
import type { ProjectileFx } from './projectile-fx';
import type { Simulation, SimulationSinks } from './simulation';

const DAMAGE_REFERENCE = 0.14;
const HIT_FLASH_SEC = 0.14;

export interface FeedbackDeps {
  sim: Simulation;
  fx: FxSystem;
  projectileFx: ProjectileFx;
  hud: Hud;
  agentRenderer: AgentRenderer;
  getSound: () => SoundEngine | null;
  /** Called when Neo lands a hit; the caller owns the crosshair flash timer. */
  onHitFlash: (seconds: number) => void;
}

/** Routes simulation events to fx, sound and HUD (C-12). */
export function createFeedbackSinks(deps: FeedbackDeps): SimulationSinks {
  const { sim, fx, projectileFx, hud, agentRenderer } = deps;
  const sound = (): SoundEngine | null => deps.getSound();
  const angleFrom = (source: Vector3): number =>
    threatAngle(sim.player.yaw, sim.player.pos, source);

  function onAgentEvent(e: AgentEvent): void {
    agentRenderer.onAgentEvent(e);
    if (e.type === 'fire') {
      fx.spawnMuzzleFlash(e.muzzle, e.dir);
      sound()?.playGunshot();
      hud.showHitArc(angleFrom(e.muzzle));
    } else if (e.type === 'telegraph') {
      sound()?.playTelegraph();
    } else if (e.type === 'wall_slam') {
      const strength = e.speed / AGENT.slamSpeed;
      fx.spawnWallImpact(e.pos, e.normal, strength);
      sound()?.playSlam(strength);
    } else if (e.type === 'morph_start') {
      fx.spawnSparks(e.pos, 'parry');
      sound()?.playGlitch();
    }
  }

  function onIncomingResolved(
    incoming: IncomingHit,
    result: ParryResult,
    hitPos: Vector3,
  ): void {
    if (result.outcome === 'parried') {
      sound()?.playParry();
      fx.spawnSparks(hitPos, 'parry');
      fx.addCameraPunch(sim.playerForward.clone().multiplyScalar(0.12));
    } else if (result.outcome === 'blocked') {
      sound()?.playImpact('body', false);
      fx.spawnSparks(hitPos, 'impact');
      fx.addCameraPunch(incoming.dir.clone().multiplyScalar(0.045));
    } else {
      sound()?.playImpact('body', false);
      fx.addCameraPunch(incoming.dir.clone().multiplyScalar(0.085));
      hud.flashDamage(angleFrom(incoming.origin), result.damageTaken / DAMAGE_REFERENCE);
    }
  }

  return {
    onGameEvent: (e) => {
      fx.onEvent(e);
      sound()?.onGameEvent(e);
    },
    onAgentEvent,
    onSwing: (kind, comboStep) => {
      sound()?.playWhoosh(kind, comboStep);
      fx.addCameraPunch(sim.playerForward.clone().multiplyScalar(0.022));
    },
    onPlayerHitLanded: (hit) => {
      sound()?.playImpact(hit.attack, hit.counter);
      fx.spawnSparks(hit.hitPos, 'impact');
      const punchMag =
        hit.attack === 'kick' ? 0.11 : hit.attack === 'finisher' ? 0.085 : 0.05;
      fx.addCameraPunch(sim.playerForward.clone().multiplyScalar(punchMag));
      deps.onHitFlash(HIT_FLASH_SEC);
    },
    onIncomingResolved,
    onRipple: (pos, dir, slowFactor) => projectileFx.spawnRipple(pos, dir, slowFactor),
    onWorldImpact: (pos) => fx.spawnSparks(pos, 'impact'),
    onWhiz: () => sound()?.playWhiz(),
    onDropFrozen: () => sound()?.playBulletDrop(),
    onDeath: () => {
      hud.showDeathScreen(true);
      document.exitPointerLock();
    },
  };
}
