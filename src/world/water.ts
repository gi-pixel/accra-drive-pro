// River + bridges + shoreline. Water plane shader uses two scrolling
// normal-map layers via onBeforeCompile, fresnel tint, and sun glint.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { mulberry32, deriveSeed } from '../core/rng';
import { tagCollider } from '../systems/physics-events';
import type { CityData } from './types';
import { waterNormal } from './textures';

export interface WaterHandle {
  group: THREE.Group;
  waterRects: { x: number; z: number; w: number; d: number }[];
  update(dt: number): void;
}

export function buildWater(
  scene: THREE.Scene,
  world: RAPIER.World,
  city: CityData,
  seed: number,
): WaterHandle {
  const group = new THREE.Group();
  scene.add(group);

  const rng = mulberry32(deriveSeed(seed, 'water'));
  const size = city.size;
  const half = size / 2;

  // ---- River path (a simple L-shaped water body along one edge) ----
  const riverWidth = 80;
  const waterRects = [
    // North river strip
    { x: 0, z: -half + riverWidth / 2, w: size, d: riverWidth },
    // East bay bulge
    { x: half - riverWidth / 2, z: half / 3, w: riverWidth, d: size * 0.5 },
  ];

  const waterMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColorDeep: { value: new THREE.Color(0x1a3a5a) },
      uColorShallow: { value: new THREE.Color(0x3d7a9a) },
      uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.3).normalize() },
      uNormal: { value: waterNormal() },
      uFogColor: { value: new THREE.Color(0x9fc2dd) },
      uFogNear: { value: 60 },
      uFogFar: { value: 300 },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */`
      uniform float uTime;
      uniform vec3 uColorDeep;
      uniform vec3 uColorShallow;
      uniform vec3 uSunDir;
      uniform sampler2D uNormal;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        // Two scrolling normal samples
        vec2 n1 = texture2D(uNormal, vUv * 4.0 + vec2(uTime * 0.02, uTime * 0.015)).xy * 2.0 - 1.0;
        vec2 n2 = texture2D(uNormal, vUv * 7.0 + vec2(-uTime * 0.03, uTime * 0.01)).xy * 2.0 - 1.0;
        vec2 n = normalize(n1 + n2);
        // Approximate view-dependent fresnel (using world up facing us)
        vec3 viewDir = normalize(cameraPosition - vWorld);
        float fresnel = pow(1.0 - max(0.0, viewDir.y), 3.0);
        vec3 base = mix(uColorShallow, uColorDeep, 0.5 + 0.5 * n.x);
        vec3 color = mix(base, vec3(0.75, 0.85, 0.95), fresnel * 0.6);
        // Sun glint
        float glint = pow(max(0.0, dot(n.xz * 2.0 - 1.0, uSunDir.xz)), 32.0) * 0.6;
        color += vec3(glint);
        // Fog
        float d = length(cameraPosition - vWorld);
        float f = smoothstep(uFogNear, uFogFar, d);
        color = mix(color, uFogColor, f);
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });

  for (const r of waterRects) {
    const geo = new THREE.PlaneGeometry(r.w, r.d, 1, 1);
    const mesh = new THREE.Mesh(geo, waterMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(r.x, -0.5, r.z);
    group.add(mesh);

    // Water collider: a very low box that car triggers via contact force events
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(r.x, -0.6, r.z));
    const col = world.createCollider(RAPIER.ColliderDesc.cuboid(r.w / 2, 0.1, r.d / 2), rb);
    tagCollider(col.handle, 'ground');
  }

  // ---- Shoreline strip ----
  const shoreMat = new THREE.MeshStandardMaterial({ color: 0xc2b090, roughness: 1 });
  for (const r of waterRects) {
    const shore = new THREE.Mesh(new THREE.PlaneGeometry(r.w + 8, 6), shoreMat);
    shore.rotation.x = -Math.PI / 2;
    shore.position.set(r.x, 0.02, r.z + r.d / 2 + 3);
    group.add(shore);
  }

  // ---- Bridges ----
  // Girder bridge crossing the north river, suspension bridge at the east bay.
  const girder = buildGirderBridge(world, { x: -200, z: -half + riverWidth / 2, yaw: 0, length: riverWidth + 20 });
  group.add(girder);
  const susp = buildSuspensionBridge(world, { x: half - riverWidth / 2, z: half / 3 + 20, yaw: Math.PI / 2, length: riverWidth + 40 });
  group.add(susp);

  // ---- Piers & boats ----
  const pierMat = new THREE.MeshStandardMaterial({ color: 0x5a4030, roughness: 0.9 });
  for (let i = 0; i < 3; i++) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(4, 0.4, 12), pierMat);
    pier.position.set(half - riverWidth / 2 + 40 + i * 20, 0.2, -half + riverWidth / 2 + 30);
    pier.castShadow = true;
    group.add(pier);
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(pier.position.x, 0.2, pier.position.z));
    world.createCollider(RAPIER.ColliderDesc.cuboid(2, 0.2, 6), rb);
  }

  // Boats (static)
  const boatMat = new THREE.MeshStandardMaterial({ color: 0xe0e0e0, roughness: 0.5 });
  for (let i = 0; i < 4; i++) {
    const hull = new THREE.Mesh(new THREE.ConeGeometry(2, 8, 4), boatMat);
    hull.rotation.x = Math.PI / 2;
    hull.rotation.z = Math.PI / 4;
    hull.position.set(half - riverWidth / 2 + 30 + rng() * 40, 0.8, -half + riverWidth / 2 + 20 + rng() * 30);
    group.add(hull);
  }

  // ---- Update ----
  let t = 0;
  function update(dt: number): void {
    t += dt;
    waterMat.uniforms.uTime.value = t;
  }

  return { group, waterRects, update };
}

function buildGirderBridge(world: RAPIER.World, spec: { x: number; z: number; yaw: number; length: number }): THREE.Group {
  const g = new THREE.Group();
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x3a3a40, roughness: 0.7 });
  const guardMat = new THREE.MeshStandardMaterial({ color: 0xaaaaaa, roughness: 0.4, metalness: 0.6 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(12, 0.6, spec.length), deckMat);
  deck.position.set(spec.x, 2, spec.z);
  deck.rotation.y = spec.yaw;
  g.add(deck);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, spec.yaw, 0));
  const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(spec.x, 2, spec.z).setRotation(q));
  world.createCollider(RAPIER.ColliderDesc.cuboid(6, 0.3, spec.length / 2), rb);
  // Guardrails
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.15, 1, spec.length), guardMat);
    const lv = new THREE.Vector3(side * 5.8, 3, 0).applyEuler(new THREE.Euler(0, spec.yaw, 0));
    rail.position.set(spec.x + lv.x, 2 + lv.y, spec.z + lv.z);
    rail.rotation.y = spec.yaw;
    g.add(rail);
    const rbR = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(rail.position.x, rail.position.y, rail.position.z).setRotation(q));
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.075, 0.5, spec.length / 2), rbR);
  }
  return g;
}

function buildSuspensionBridge(world: RAPIER.World, spec: { x: number; z: number; yaw: number; length: number }): THREE.Group {
  const g = new THREE.Group();
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x4a4a52, roughness: 0.7 });
  const towerMat = new THREE.MeshStandardMaterial({ color: 0x8a8a92, roughness: 0.6, metalness: 0.4 });
  const cableMat = new THREE.LineBasicMaterial({ color: 0xaaaaaa });

  const deck = new THREE.Mesh(new THREE.BoxGeometry(14, 0.6, spec.length), deckMat);
  deck.position.set(spec.x, 4, spec.z);
  deck.rotation.y = spec.yaw;
  deck.castShadow = true;
  g.add(deck);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, spec.yaw, 0));
  const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(spec.x, 4, spec.z).setRotation(q));
  world.createCollider(RAPIER.ColliderDesc.cuboid(7, 0.3, spec.length / 2), rb);

  // Two towers at ±length/4
  for (const tPos of [-1, 1]) {
    for (const side of [-1, 1]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(1.5, 25, 1.5), towerMat);
      const lv = new THREE.Vector3(side * 6, 12, tPos * spec.length / 4).applyEuler(new THREE.Euler(0, spec.yaw, 0));
      tower.position.set(spec.x + lv.x, 4 + lv.y, spec.z + lv.z);
      tower.castShadow = true;
      g.add(tower);
      const rbT = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(tower.position.x, tower.position.y, tower.position.z));
      world.createCollider(RAPIER.ColliderDesc.cuboid(0.75, 12.5, 0.75), rbT);
    }
    // Cross beam
    const beam = new THREE.Mesh(new THREE.BoxGeometry(14, 0.6, 1), towerMat);
    const lv = new THREE.Vector3(0, 23, tPos * spec.length / 4).applyEuler(new THREE.Euler(0, spec.yaw, 0));
    beam.position.set(spec.x + lv.x, 4 + lv.y, spec.z + lv.z);
    beam.rotation.y = spec.yaw;
    g.add(beam);
  }

  // Cables (2 catenary curves per side)
  for (const side of [-1, 1]) {
    for (const tPos of [-1, 1]) {
      const points: THREE.Vector3[] = [];
      for (let i = 0; i <= 20; i++) {
        const u = i / 20;
        const z = tPos * spec.length / 4 + u * (spec.length / 4);
        const sag = Math.sin(u * Math.PI) * 4;
        const lv = new THREE.Vector3(side * 6, 23 - sag, z).applyEuler(new THREE.Euler(0, spec.yaw, 0));
        points.push(new THREE.Vector3(spec.x + lv.x, 4 + lv.y, spec.z + lv.z));
      }
      const geo = new THREE.BufferGeometry().setFromPoints(points);
      g.add(new THREE.Line(geo, cableMat));
    }
  }

  return g;
}