import { type Mesh, type Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createCharacterMaterialLibrary } from '../characters/materials';
import { generateCityLayout, mulberry32 } from '../city-layout';
import { buildWorld } from '../collision';
import { AGENT, CITY, CODE_VISION } from '../config';
import { collectGtaoExcludedObjects } from '../postprocessing';
import { type AgentRenderer, createAgentRenderer } from './agent-render';
import { type AgentSystem, createAgentSystem } from './agent-system';

const STRIDE = 1 + AGENT.ghostCount;
const STEP = 1 / 60;

function setup(): { sys: AgentSystem; renderer: AgentRenderer } {
  const world = buildWorld(generateCityLayout(mulberry32(CITY.seed)).boxes, 40);
  const sys = createAgentSystem(world, 1, new Vector3(), new Vector3(0, 0, -1));
  return { sys, renderer: createAgentRenderer(sys, createCharacterMaterialLibrary()) };
}

// Per slot the renderer adds the carrier first, then its ghosts.
function carriers(renderer: AgentRenderer): Object3D[] {
  return renderer.group.children.filter((_, i) => i % STRIDE === 0);
}

function ghosts(renderer: AgentRenderer, slot: number): Object3D[] {
  return renderer.group.children.slice(slot * STRIDE + 1, (slot + 1) * STRIDE);
}

function ghostOpacity(ghost: Object3D): number {
  let opacity = 0;
  ghost.traverse((node) => {
    const material = (node as Mesh).material;
    if (material && !Array.isArray(material)) opacity = material.opacity;
  });
  return opacity;
}

function advance(
  renderer: AgentRenderer,
  sys: AgentSystem,
  seconds: number,
  dt = STEP,
): void {
  for (let t = 0; t < seconds - 1e-9; t += dt) renderer.sync(sys, dt, dt);
}

describe('agent-render', () => {
  it('builds one carrier per slot with Code Vision layers on every actor mesh', () => {
    const { sys, renderer } = setup();
    const roots = carriers(renderer);
    expect(roots).toHaveLength(4);
    sys.agents.forEach((agent, i) => {
      roots[i]?.position.set(agent.pos.x, agent.pos.y, agent.pos.z);
    });
    for (const carrier of roots) {
      let meshes = 0;
      carrier.traverse((node) => {
        if (!(node as Mesh).isMesh) return;
        meshes += 1;
        expect(node.layers.isEnabled(CODE_VISION.layer)).toBe(true);
      });
      expect(meshes).toBeGreaterThan(10);
    }
  });

  it('shows the pistol only while aiming', () => {
    const { sys, renderer } = setup();
    const agent = sys.agents[0];
    if (!agent) throw new Error('missing agent');
    // Procedural hands keep a hidden fist mesh per side (grip < 0.5); pistol is the extra hide.
    const FIST_MESHES = 2;
    const hiddenMeshes = (): number => {
      let count = 0;
      carriers(renderer)[0]?.traverse((node) => {
        if ((node as Mesh).isMesh && !node.visible) count += 1;
      });
      return count;
    };
    renderer.sync(sys, STEP, STEP);
    expect(hiddenMeshes()).toBe(FIST_MESHES + 1);
    agent.aiming = true;
    renderer.sync(sys, STEP, STEP);
    expect(hiddenMeshes()).toBe(FIST_MESHES);
  });

  it('builds transparent, shadowless, layer-0 ghosts hidden at rest', () => {
    const { sys, renderer } = setup();
    for (let slot = 0; slot < 4; slot += 1) {
      const list = ghosts(renderer, slot);
      expect(list).toHaveLength(AGENT.ghostCount);
      for (const ghost of list) {
        expect(ghost.visible).toBe(false);
        let meshes = 0;
        ghost.traverse((node) => {
          if (!(node as Mesh).isMesh) return;
          const mesh = node as Mesh;
          meshes += 1;
          expect(mesh.castShadow).toBe(false);
          expect(mesh.layers.isEnabled(CODE_VISION.layer)).toBe(false);
          expect(mesh.layers.isEnabled(0)).toBe(true);
          expect(
            (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material)
              ?.transparent,
          ).toBe(true);
        });
        expect(meshes).toBeGreaterThan(10);
      }
    }
    renderer.sync(sys, STEP, STEP);
    expect(collectGtaoExcludedObjects(renderer.group, []).length).toBe(0);
  });

  it('spawns fading dodge ghosts that are all hidden after 0.5 s', () => {
    const { sys, renderer } = setup();
    const agent = sys.agents[1];
    if (!agent) throw new Error('missing agent');
    renderer.onAgentEvent({ type: 'dodge', agentId: agent.id, pos: agent.pos.clone() });
    renderer.sync(sys, 0.1, 0.1);
    const visible = ghosts(renderer, 1).filter((g) => g.visible);
    expect(visible.length).toBeGreaterThanOrEqual(1);
    for (const ghost of visible) {
      expect(ghostOpacity(ghost)).toBeGreaterThan(0);
      expect(ghostOpacity(ghost)).toBeLessThanOrEqual(0.45);
    }
    expect(collectGtaoExcludedObjects(renderer.group, []).length).toBeGreaterThan(0);
    advance(renderer, sys, 0.4);
    expect(ghosts(renderer, 1).some((g) => g.visible)).toBe(false);
  });

  it('sinks and hides a defeated slot, then fully resets on morph_start', () => {
    const { sys, renderer } = setup();
    const agent = sys.agents[2];
    if (!agent) throw new Error('missing agent');
    agent.pos.y = 3;
    agent.state = 'defeated';
    const carrier = carriers(renderer)[2];
    if (!carrier) throw new Error('missing carrier');

    advance(renderer, sys, 1);
    expect(carrier.visible).toBe(true);
    expect(carrier.rotation.x).toBeCloseTo(-Math.PI / 2, 2);
    advance(renderer, sys, 0.5 + 1.2);
    expect(carrier.visible).toBe(false);
    expect(carrier.position.y).toBeLessThan(agent.pos.y);

    agent.state = 'morphing';
    renderer.onAgentEvent({
      type: 'morph_start',
      agentId: agent.id,
      pos: agent.pos.clone(),
      civilianId: null,
    });
    renderer.sync(sys, STEP, STEP);
    expect(carrier.visible).toBe(true);
    expect(carrier.rotation.x).toBe(0);
    expect(carrier.position.y).toBe(agent.pos.y);
  });

  it('resets a tilted slot written directly to pursue', () => {
    const { sys, renderer } = setup();
    const agent = sys.agents[3];
    if (!agent) throw new Error('missing agent');
    const carrier = carriers(renderer)[3];
    if (!carrier) throw new Error('missing carrier');
    agent.state = 'downed';
    advance(renderer, sys, 0.5);
    expect(carrier.rotation.x).toBeLessThan(-1);
    renderer.onAgentEvent({ type: 'dodge', agentId: agent.id, pos: agent.pos.clone() });
    expect(ghosts(renderer, 3).some((g) => g.visible)).toBe(true);

    agent.state = 'pursue';
    renderer.reset();
    expect(carrier.rotation.x).toBe(0);
    expect(carrier.visible).toBe(true);
    expect(ghosts(renderer, 3).some((g) => g.visible)).toBe(false);
    expect(carrier.position.y).toBe(agent.pos.y);
  });
});
