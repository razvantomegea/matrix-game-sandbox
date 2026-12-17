import {
  BoxGeometry,
  CapsuleGeometry,
  CatmullRomCurve3,
  type Material,
  Mesh,
  MeshPhysicalMaterial,
  type Texture,
  TubeGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface AgentAttachments {
  head: Mesh[];
  pistol: Mesh;
}

export interface AgentAttachmentFactory {
  create(): AgentAttachments;
  setEnvironment(envMap: Texture | null, envIntensity: number): void;
}

export function createAgentAttachmentFactory(
  earMaterial: Material,
): AgentAttachmentFactory {
  const pistolGeometry = mergeGeometries([
    new BoxGeometry(0.026, 0.2, 0.032).translate(0, -0.37, -0.02),
    new BoxGeometry(0.012, 0.07, 0.012).translate(0, -0.505, -0.02),
    new BoxGeometry(0.028, 0.035, 0.07).translate(0, -0.31, 0.025),
  ]);
  const earGeometry = new CapsuleGeometry(0.008, 0.02, 3, 6);
  const wireGeometry = new TubeGeometry(
    new CatmullRomCurve3([
      new Vector3(0.094, 0.08, 0.012),
      new Vector3(0.092, 0.05, 0.05),
      new Vector3(0.075, 0.0, 0.07),
      new Vector3(0.05, -0.06, 0.06),
    ]),
    12,
    0.003,
    5,
    false,
  );
  const pistolMaterial = new MeshPhysicalMaterial({
    color: 0x3a3d42,
    metalness: 0.8,
    roughness: 0.35,
  });

  return {
    create() {
      const earpiece = new Mesh(earGeometry, earMaterial);
      earpiece.position.set(0.1, 0.085, 0.005);
      const wire = new Mesh(wireGeometry, earMaterial);
      const pistol = new Mesh(pistolGeometry, pistolMaterial);
      pistol.visible = false;
      return { head: [earpiece, wire], pistol };
    },
    setEnvironment(envMap, envIntensity) {
      pistolMaterial.envMap = envMap;
      pistolMaterial.envMapIntensity = envIntensity;
    },
  };
}
