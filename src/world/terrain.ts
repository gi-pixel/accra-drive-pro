// Outer hills, mountain ring backdrop, boundary. All static.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { mulberry32, deriveSeed } from '../core/rng';
import type { CityData } from './types';

export interface TerrainHandle {
  group: THREE.Group;
}

export function buildTerrain(
  scene: THREE.Scene,
  world: RAPIER.World,
  city: CityData,
  seed: number,
): TerrainHandle {
  const group = new THREE.Group();
  scene.add(group);

  const coreHalf = city.size / 2;
  const outerHalf = coreHalf + 600;

  // ---- Rolling outer ground (a big plane with subtle bumps via vertex displacement) ----
  const segs = 64;
  const groundGeo = new THREE.PlaneGeometry(outerHalf * 2, outerHalf * 2, segs, segs);
  groundGeo.rotateX(-Math.PI / 2);
  const pos = groundGeo.attributes.position as THREE.BufferAttribute;
  const rng = mulberry32(deriveSeed(seed, 'terrain'));
  const phase = [rng() * 6.28, rng() * 6.28, rng() * 6.28];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    // Flatten inside the city core, roll outside
    const coreMask = Math.min(1, Math.max(0, (r - coreHalf) / 200));
    // Layered sines = cheap noise
    const h =
      (Math.sin(x * 0.006 + phase[0]) * 3 +
        Math.cos(z * 0.008 + phase[1]) * 4 +
        Math.sin((x + z) * 0.01 + phase[2]) * 2) * coreMask;
    pos.setY(i, h - 0.05);
  }
  groundGeo.computeVertexNormals();
  const groundMat = new THREE.MeshStandardMaterial({ color: 0x4a5a3a, roughness: 0.95 });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.receiveShadow = true;
  group.add(ground);

  // ---- Mountain ring backdrop ----
  // A cylinder of layered cones, tinted toward fog colour with distance.
  const mountainsGroup = new THREE.Group();
  const mRng = mulberry32(deriveSeed(seed, 'mountains'));
  const ringRadius = outerHalf * 0.92;
  const coneCount = 40;
  for (let i = 0; i < coneCount; i++) {
    const ang = (i / coneCount) * Math.PI * 2 + mRng() * 0.1;
    const r = ringRadius + (mRng() - 0.5) * 120;
    const h = 60 + mRng() * 120;
    const rad = 60 + mRng() * 90;
    const geo = new THREE.ConeGeometry(rad, h, 6);
    const tint = 0.35 + mRng() * 0.15;
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(tint * 0.6, tint * 0.7, tint * 0.85),
      roughness: 1,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(Math.cos(ang) * r, h / 2 - 10, Math.sin(ang) * r);
    mountainsGroup.add(m);
  }
  group.add(mountainsGroup);

  // ---- Boundary wall: invisible hard collider + visually present tree belt ----
  const boundary = coreHalf + 40;
  const wallHeight = 60;
  const walls = [
    { x: -boundary, z: 0, hx: 2, hz: boundary },
    { x: boundary, z: 0, hx: 2, hz: boundary },
    { x: 0, z: -boundary, hx: boundary, hz: 2 },
    { x: 0, z: boundary, hx: boundary, hz: 2 },
  ];
  for (const wdef of walls) {
    const rb = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(wdef.x, wallHeight / 2, wdef.z),
    );
    world.createCollider(RAPIER.ColliderDesc.cuboid(wdef.hx, wallHeight / 2, wdef.hz), rb);
  }

  // Dense tree belt just inside the boundary (visual only — collider already there)
  const treeGeo = new THREE.ConeGeometry(3, 10, 6);
  treeGeo.translate(0, 5, 0);
  const treeMat = new THREE.MeshStandardMaterial({ color: 0x2a4a20, roughness: 1 });
  const treeCount = 240;
  const treeMesh = new THREE.InstancedMesh(treeGeo, treeMat, treeCount);
  const dummy = new THREE.Object3D();
  const tRng = mulberry32(deriveSeed(seed, 'boundary-trees'));
  for (let i = 0; i < treeCount; i++) {
    const side = Math.floor(tRng() * 4);
    const along = (tRng() - 0.5) * boundary * 2;
    const inset = boundary - 6 - tRng() * 18;
    let x = 0;
    let z = 0;
    if (side === 0) { x = -inset; z = along; }
    else if (side === 1) { x = inset; z = along; }
    else if (side === 2) { x = along; z = -inset; }
    else { x = along; z = inset; }
    dummy.position.set(x, 0, z);
    dummy.rotation.set(0, tRng() * Math.PI * 2, 0);
    dummy.scale.setScalar(0.8 + tRng() * 0.6);
    dummy.updateMatrix();
    treeMesh.setMatrixAt(i, dummy.matrix);
  }
  treeMesh.instanceMatrix.needsUpdate = true;
  group.add(treeMesh);

  // Static colliders for the tree belt — a single ring collider wall so cars
  // can't drive through them (approximate).
  // Skipped: the boundary wall above already blocks cars; the tree belt is
  // purely visual.

  return { group };
}