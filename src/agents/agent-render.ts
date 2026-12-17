import {
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  type Texture,
  Vector3,
} from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { LoadedCharacterAsset } from '../characters/asset-loader';
import { createHumanoidActor, type HumanoidActor } from '../characters/human-rig';
import type { CharacterMaterialLibrary } from '../characters/materials';
import { AGENT, CODE_VISION } from '../config';
import { createAgentAttachmentFactory } from './agent-attachments';
import type { AgentSystem } from './agent-system';
import type { AgentAiState, AgentEvent, AgentState } from './agent-types';

export interface AgentRenderer {
  group: Group;
  sync(sys: AgentSystem, worldDt: number, realDt: number): void;
  onAgentEvent(e: AgentEvent): void;
  reset(): void;
  applyLoadedAsset(
    asset: LoadedCharacterAsset,
    envMap: Texture | null,
    envIntensity: number,
  ): void;
}

interface Ghost {
  root: Object3D;
  material: MeshBasicMaterial;
  age: number;
}

interface Slot {
  carrier: Group;
  actor: HumanoidActor;
  pistol: Mesh;
  ghosts: Ghost[];
  ghostCursor: number;
  ghostTimer: number;
  dodgeWindow: number;
  downAmount: number;
  sinkOffset: number;
  defeatedElapsed: number;
  morphPhase: number;
  lastState: AgentAiState;
}

const GHOST_OPACITY = 0.45;
const GHOST_COLOR = 0x9fffcf;
const DEFEATED_SINK_DELAY = 1.5;
const SINK_SPEED = 0.5;
const SINK_HIDE_DEPTH = 0.5;
const MORPH_FLICKER_HZ = 30;
const MORPH_JITTER = 0.08;
const DOWN_EASE = 12;
const ZERO = new Vector3();

function enableCodeVisionLayer(root: Object3D): void {
  root.traverse((node) => {
    if (node instanceof Mesh) node.layers.enable(CODE_VISION.layer);
  });
}

function parallelCopy(src: Object3D, dst: Object3D): void {
  dst.position.copy(src.position);
  dst.quaternion.copy(src.quaternion);
  dst.scale.copy(src.scale);
  dst.visible = src.visible;
  const count = Math.min(src.children.length, dst.children.length);
  for (let i = 0; i < count; i += 1) {
    const s = src.children[i];
    const d = dst.children[i];
    if (s && d) parallelCopy(s, d);
  }
}

export function createAgentRenderer(
  sys: AgentSystem,
  library: CharacterMaterialLibrary,
): AgentRenderer {
  const group = new Group();
  const attachments = createAgentAttachmentFactory(library.agent.leather);
  const slots: Slot[] = [];
  const ghostInterval = AGENT.dodgeSec / AGENT.ghostCount;

  function buildSlot(
    index: number,
    loadedAsset?: LoadedCharacterAsset,
    envMap: Texture | null = null,
    envIntensity = 1,
  ): Slot {
    const { head, pistol } = attachments.create();
    const actor = createHumanoidActor({
      materials: library.agent,
      hasSunglasses: true,
      loadedAsset,
      envMap,
      envIntensity,
      attachments: { head, rightHand: [pistol] },
    });
    enableCodeVisionLayer(actor.root);
    const carrier = new Group();
    carrier.rotation.order = 'YXZ';
    carrier.add(actor.root);
    group.add(carrier);

    const ghosts: Ghost[] = [];
    for (let g = 0; g < AGENT.ghostCount; g += 1) {
      const root = clone(actor.root);
      const material = new MeshBasicMaterial({
        color: GHOST_COLOR,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      root.traverse((node) => {
        if (!(node instanceof Mesh)) return;
        node.material = material;
        node.castShadow = false;
        node.receiveShadow = false;
        node.layers.set(0);
      });
      root.visible = false;
      group.add(root);
      ghosts.push({ root, material, age: -1 });
    }
    const agent = sys.agents[index];
    return {
      carrier,
      actor,
      pistol,
      ghosts,
      ghostCursor: 0,
      ghostTimer: 0,
      dodgeWindow: 0,
      downAmount: 0,
      sinkOffset: 0,
      defeatedElapsed: 0,
      morphPhase: 0,
      lastState: agent?.state ?? 'pursue',
    };
  }

  function disposeSlot(slot: Slot): void {
    group.remove(slot.carrier);
    for (const ghost of slot.ghosts) {
      group.remove(ghost.root);
      ghost.material.dispose();
    }
  }

  function hideGhosts(slot: Slot): void {
    slot.dodgeWindow = 0;
    for (const ghost of slot.ghosts) {
      ghost.age = -1;
      ghost.material.opacity = 0;
      ghost.root.visible = false;
    }
  }

  function visualReset(slot: Slot): void {
    slot.downAmount = 0;
    slot.carrier.rotation.x = 0;
    slot.sinkOffset = 0;
    slot.defeatedElapsed = 0;
    slot.morphPhase = 0;
    slot.carrier.visible = true;
    hideGhosts(slot);
  }

  function snapshotGhost(slot: Slot): void {
    const ghost = slot.ghosts[slot.ghostCursor];
    if (!ghost) return;
    slot.ghostCursor = (slot.ghostCursor + 1) % slot.ghosts.length;
    parallelCopy(slot.actor.root, ghost.root);
    ghost.root.position.copy(slot.carrier.position).add(slot.actor.root.position);
    ghost.root.quaternion
      .copy(slot.carrier.quaternion)
      .multiply(slot.actor.root.quaternion);
    ghost.root.visible = true;
    ghost.age = 0;
    ghost.material.opacity = GHOST_OPACITY;
  }

  function placeCarrier(slot: Slot, agent: AgentState | undefined): void {
    if (!agent) return;
    slot.carrier.position.set(agent.pos.x, agent.pos.y - slot.sinkOffset, agent.pos.z);
    slot.carrier.rotation.y = agent.yaw;
  }

  function updateSlot(
    slot: Slot,
    agent: AgentState,
    worldDt: number,
    realDt: number,
  ): void {
    if (
      slot.lastState !== agent.state &&
      (slot.lastState === 'defeated' || slot.lastState === 'morphing')
    ) {
      visualReset(slot);
    }
    slot.lastState = agent.state;

    const lyingTarget =
      agent.state === 'downed' ||
      agent.state === 'defeated' ||
      (agent.state === 'knockback' && agent.grounded)
        ? 1
        : 0;
    slot.downAmount = MathUtils.damp(slot.downAmount, lyingTarget, DOWN_EASE, worldDt);
    // `0 -` avoids a -0 when upright.
    slot.carrier.rotation.x = 0 - (Math.PI / 2) * slot.downAmount;

    let visible = true;
    let jitterX = 0;
    let jitterZ = 0;
    if (agent.state === 'defeated') {
      slot.defeatedElapsed += worldDt;
      if (slot.defeatedElapsed > DEFEATED_SINK_DELAY) {
        slot.sinkOffset += SINK_SPEED * worldDt;
      }
      visible = slot.sinkOffset < SINK_HIDE_DEPTH;
    } else if (agent.state === 'morphing') {
      visible = Math.sin(slot.morphPhase * Math.PI * 2 * MORPH_FLICKER_HZ) >= 0;
      slot.morphPhase += realDt;
      jitterX = Math.sin(slot.morphPhase * 97) * MORPH_JITTER;
      jitterZ = Math.sin(slot.morphPhase * 131) * MORPH_JITTER;
    }
    slot.carrier.visible = visible;
    placeCarrier(slot, agent);
    slot.carrier.position.x += jitterX;
    slot.carrier.position.z += jitterZ;

    slot.pistol.visible = agent.aiming;
    if (!visible) return;
    slot.actor.update(worldDt, {
      pos: ZERO,
      yaw: 0,
      pitch: 0,
      horizontalSpeed: Math.hypot(agent.vel.x, agent.vel.z),
      verticalVel: agent.vel.y,
      mode: agent.grounded ? 'ground' : 'air',
      combat: agent.pose,
      aiming: agent.aiming,
      staggered: agent.state === 'staggered',
    });
  }

  function updateGhosts(slot: Slot, worldDt: number): void {
    if (slot.dodgeWindow > 0) {
      slot.dodgeWindow -= worldDt;
      slot.ghostTimer -= worldDt;
      while (slot.ghostTimer <= 0 && slot.dodgeWindow > 0) {
        snapshotGhost(slot);
        slot.ghostTimer += ghostInterval;
      }
    }
    for (const ghost of slot.ghosts) {
      if (ghost.age < 0) continue;
      ghost.age += worldDt;
      if (ghost.age >= AGENT.ghostFadeSec) {
        ghost.age = -1;
        ghost.material.opacity = 0;
        ghost.root.visible = false;
      } else {
        ghost.material.opacity = GHOST_OPACITY * (1 - ghost.age / AGENT.ghostFadeSec);
      }
    }
  }

  sys.agents.forEach((_, i) => {
    const slot = buildSlot(i);
    slots.push(slot);
    placeCarrier(slot, sys.agents[i]);
  });

  return {
    group,
    sync(current, worldDt, realDt) {
      slots.forEach((slot, i) => {
        const agent = current.agents[i];
        if (agent) updateSlot(slot, agent, worldDt, realDt);
        updateGhosts(slot, worldDt);
      });
    },
    onAgentEvent(e) {
      const i = sys.agents.findIndex((a) => a.id === e.agentId);
      const slot = slots[i];
      if (!slot) return;
      if (e.type === 'morph_start') {
        visualReset(slot);
        placeCarrier(slot, sys.agents[i]);
      } else if (e.type === 'dodge') {
        snapshotGhost(slot);
        slot.ghostTimer = ghostInterval;
        slot.dodgeWindow = AGENT.dodgeSec;
      }
    },
    reset() {
      slots.forEach((slot, i) => {
        visualReset(slot);
        slot.lastState = sys.agents[i]?.state ?? 'pursue';
        placeCarrier(slot, sys.agents[i]);
      });
    },
    applyLoadedAsset(asset, envMap, envIntensity) {
      attachments.setEnvironment(envMap, envIntensity);
      slots.forEach((previous, i) => {
        disposeSlot(previous);
        const slot = buildSlot(i, asset, envMap, envIntensity);
        slots[i] = slot;
        placeCarrier(slot, sys.agents[i]);
      });
    },
  };
}
