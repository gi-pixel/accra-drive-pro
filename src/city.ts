import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONFIG } from './config';

// Seeded RNG (mulberry32)
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface City {
  group: THREE.Group;
  // world extent (half-size) used for camera bounds / minimap
  halfExtent: number;
  // exposed for minimap
  gridSize: number;
  cellSize: number;
  carSpawn: { x: number; y: number; z: number };
  update(dt: number): void;
}

export function createCity(world: RAPIER.World, seedOverride?: number): City {
  const gridSize = CONFIG.city.gridSize;
  const blockSize = CONFIG.city.blockSize;
  const roadWidth = CONFIG.city.roadWidth;
  const cellSize = blockSize + roadWidth;
  const halfExtent = (gridSize * cellSize + roadWidth) / 2;

  const seedParam = new URLSearchParams(window.location.search).get('seed');
  const seed = seedOverride ?? (seedParam ? parseInt(seedParam, 10) : CONFIG.city.seed);
  const rng = mulberry32(seed);

  const group = new THREE.Group();
  const bodyGroup = new THREE.Group(); // dynamic props get updated here

  // --- Ground plane (single big dark road plane) ---
  const groundGeo = new THREE.PlaneGeometry(halfExtent * 2 + 40, halfExtent * 2 + 40);
  const groundMat = new THREE.MeshStandardMaterial({ color: CONFIG.world.groundColor, roughness: 0.95 });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  // Ground static collider (thin cuboid)
  const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(halfExtent + 20, 0.5, halfExtent + 20),
    groundBody,
  );

  // --- Lane markings: thin light boxes along road center lines ---
  const laneMat = new THREE.MeshStandardMaterial({ color: CONFIG.world.laneMarkingColor, roughness: 0.8 });
  const laneGeo = new THREE.BoxGeometry(0.25, 0.02, roadWidth * 0.7);
  const laneGeoRot = new THREE.BoxGeometry(roadWidth * 0.7, 0.02, 0.25);
  const laneInstances: THREE.InstancedMesh[] = [];
  const laneCount = (gridSize + 1) * gridSize * 2;
  const laneMeshZ = new THREE.InstancedMesh(laneGeo, laneMat, laneCount);
  const laneMeshX = new THREE.InstancedMesh(laneGeoRot, laneMat, laneCount);
  laneMeshZ.receiveShadow = true;
  laneMeshX.receiveShadow = true;
  laneInstances.push(laneMeshZ, laneMeshX);

  const dummy = new THREE.Object3D();
  let zIdx = 0;
  let xIdx = 0;

  // For each road centerline (between blocks) lay dashed markings.
  for (let i = 0; i <= gridSize; i++) {
    const lineZ = (i - gridSize / 2) * cellSize;
    const lineX = (i - gridSize / 2) * cellSize;
    for (let j = 0; j < gridSize; j++) {
      const blockCenter = (j - gridSize / 2 + 0.5) * cellSize;
      // Horizontal road segment (marking oriented along X)
      dummy.position.set(blockCenter, 0.03, lineZ);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      laneMeshX.setMatrixAt(xIdx++, dummy.matrix);

      // Vertical road segment (marking oriented along Z)
      dummy.position.set(lineX, 0.03, blockCenter);
      dummy.updateMatrix();
      laneMeshZ.setMatrixAt(zIdx++, dummy.matrix);
    }
  }
  laneMeshZ.count = zIdx;
  laneMeshX.count = xIdx;
  laneMeshZ.instanceMatrix.needsUpdate = true;
  laneMeshX.instanceMatrix.needsUpdate = true;
  group.add(laneMeshX, laneMeshZ);

  // --- Buildings (instanced) ---
  // We generate footprints first, then build one InstancedMesh with per-instance
  // matrix scale/position and per-instance color, plus one static collider each.
  type Building = {
    x: number; z: number; w: number; d: number; h: number; color: THREE.Color;
  };
  const buildings: Building[] = [];

  // --- Parks ---
  type Park = { x: number; z: number; w: number; d: number };
  const parks: Park[] = [];

  const palette = [
    0x8a8f98, 0x9a8a7a, 0x7a8a92, 0x8f8f8f, 0x9c8f7a,
    0x7d7a8a, 0xa08f80, 0x6f7a7f, 0x8f8070, 0x7a7d85,
  ];

  // Sidewalk geometry (raised slightly). One per block, instanced.
  const sidewalkMat = new THREE.MeshStandardMaterial({ color: CONFIG.world.sidewalkColor, roughness: 0.9 });
  const sidewalkGeo = new THREE.BoxGeometry(blockSize, 0.15, blockSize);
  const sidewalkCount = gridSize * gridSize;
  const sidewalkMesh = new THREE.InstancedMesh(sidewalkGeo, sidewalkMat, sidewalkCount);
  sidewalkMesh.receiveShadow = true;
  sidewalkMesh.castShadow = false;
  group.add(sidewalkMesh);

  let sidewalkIdx = 0;

  for (let gx = 0; gx < gridSize; gx++) {
    for (let gz = 0; gz < gridSize; gz++) {
      const cx = (gx - gridSize / 2 + 0.5) * cellSize;
      const cz = (gz - gridSize / 2 + 0.5) * cellSize;

      // Sidewalk slab
      dummy.position.set(cx, 0.075, cz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      sidewalkMesh.setMatrixAt(sidewalkIdx++, dummy.matrix);

      const isPark = rng() < CONFIG.city.parkChance;
      if (isPark) {
        parks.push({ x: cx, z: cz, w: blockSize - 4, d: blockSize - 4 });
        continue;
      }

      // Partition block into 1-4 building footprints
      const inset = 3; // margin from block edge
      const usable = blockSize - inset * 2;
      const subdivide = 1 + Math.floor(rng() * 3); // 1..3 per axis
      const splitX = splitRange(usable, subdivide, rng);
      const splitZ = splitRange(usable, subdivide, rng);

      for (const sx of splitX) {
        for (const sz of splitZ) {
          // small gap between buildings
          const gap = 1.5;
          const w = Math.max(4, sx.size - gap);
          const d = Math.max(4, sz.size - gap);
          const bx = cx + sx.center;
          const bz = cz + sz.center;
          const h = CONFIG.city.buildingMinHeight +
            rng() * (CONFIG.city.buildingMaxHeight - CONFIG.city.buildingMinHeight);
          const color = new THREE.Color(palette[Math.floor(rng() * palette.length)]);
          // slight per-building tint variation
          color.offsetHSL(0, 0, (rng() - 0.5) * 0.06);
          buildings.push({ x: bx, z: bz, w, d, h, color });
        }
      }
    }
  }
  sidewalkMesh.count = sidewalkIdx;
  sidewalkMesh.instanceMatrix.needsUpdate = true;

  // Build instanced building mesh (unit box scaled per instance)
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  // Move origin to bottom-center so scaling by height grows upward.
  unitBox.translate(0, 0.5, 0);
  const buildingMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.0, vertexColors: false });
  const buildingMesh = new THREE.InstancedMesh(unitBox, buildingMat, buildings.length);
  buildingMesh.castShadow = true;
  buildingMesh.receiveShadow = true;
  buildingMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(buildings.length * 3), 3);

  buildings.forEach((b, i) => {
    dummy.position.set(b.x, 0.15, b.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(b.w, b.h, b.d);
    dummy.updateMatrix();
    buildingMesh.setMatrixAt(i, dummy.matrix);
    buildingMesh.setColorAt(i, b.color);

    // Static collider: cuboid matching building.
    const rb = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(b.x, 0.15 + b.h / 2, b.z),
    );
    world.createCollider(RAPIER.ColliderDesc.cuboid(b.w / 2, b.h / 2, b.d / 2).setFriction(0.6), rb);
  });
  buildingMesh.instanceMatrix.needsUpdate = true;
  if (buildingMesh.instanceColor) buildingMesh.instanceColor.needsUpdate = true;
  group.add(buildingMesh);

  // --- Parks: green plane + instanced trees (cylinder trunk + cone canopy) ---
  const parkMat = new THREE.MeshStandardMaterial({ color: 0x3f7a3a, roughness: 1 });
  const treeCount = parks.length * 4;
  const trunkGeo = new THREE.CylinderGeometry(0.25, 0.3, 1.6, 6);
  trunkGeo.translate(0, 0.8, 0);
  const canopyGeo = new THREE.ConeGeometry(1.4, 3.2, 7);
  canopyGeo.translate(0, 2.6, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a3d22, roughness: 1 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x2f6b2c, roughness: 1 });
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const canopyMesh = new THREE.InstancedMesh(canopyGeo, canopyMat, treeCount);
  trunkMesh.castShadow = true;
  canopyMesh.castShadow = true;
  let treeIdx = 0;
  for (const p of parks) {
    const park = new THREE.Mesh(new THREE.PlaneGeometry(p.w, p.d), parkMat);
    park.rotation.x = -Math.PI / 2;
    park.position.set(p.x, 0.16, p.z);
    park.receiveShadow = true;
    group.add(park);

    for (let t = 0; t < 4; t++) {
      const tx = p.x + (rng() - 0.5) * (p.w - 4);
      const tz = p.z + (rng() - 0.5) * (p.d - 4);
      const s = 0.8 + rng() * 0.6;
      dummy.position.set(tx, 0.16, tz);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunkMesh.setMatrixAt(treeIdx, dummy.matrix);
      canopyMesh.setMatrixAt(treeIdx, dummy.matrix);
      treeIdx++;

      // Tree collider: thin cylinder trunk only (cheap, avoids car snagging).
      const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(tx, 1.0, tz));
      world.createCollider(RAPIER.ColliderDesc.cylinder(1.0, 0.3 * s), rb);
    }
  }
  trunkMesh.count = treeIdx;
  canopyMesh.count = treeIdx;
  trunkMesh.instanceMatrix.needsUpdate = true;
  canopyMesh.instanceMatrix.needsUpdate = true;
  group.add(trunkMesh, canopyMesh);

  // --- Street lamps (instanced poles + heads) ---
  const lampPoleGeo = new THREE.CylinderGeometry(0.08, 0.1, 5, 6);
  lampPoleGeo.translate(0, 2.5, 0);
  const lampHeadGeo = new THREE.BoxGeometry(0.5, 0.2, 0.9);
  lampHeadGeo.translate(0, 5.0, 0.35);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x333338, roughness: 0.7 });
  const lampHeadMat = new THREE.MeshStandardMaterial({
    color: 0xfff0c0, emissive: 0xffe080, emissiveIntensity: 0.6, roughness: 0.4,
  });
  const lampCount = CONFIG.city.propLampCount;
  const poleMesh = new THREE.InstancedMesh(lampPoleGeo, lampMat, lampCount);
  const headMesh = new THREE.InstancedMesh(lampHeadGeo, lampHeadMat, lampCount);
  poleMesh.castShadow = true;
  let lampIdx = 0;
  for (let i = 0; i < lampCount; i++) {
    // Place on a sidewalk corner-ish position along a road.
    const gx = Math.floor(rng() * gridSize);
    const gz = Math.floor(rng() * gridSize);
    const cx = (gx - gridSize / 2 + 0.5) * cellSize;
    const cz = (gz - gridSize / 2 + 0.5) * cellSize;
    const edge = Math.floor(rng() * 4);
    let lx = cx, lz = cz;
    const off = blockSize / 2 - 0.6;
    if (edge === 0) lz = cz - off;
    else if (edge === 1) lz = cz + off;
    else if (edge === 2) lx = cx - off;
    else lx = cx + off;

    dummy.position.set(lx, 0.15, lz);
    dummy.rotation.set(0, rng() * Math.PI * 2, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleMesh.setMatrixAt(lampIdx, dummy.matrix);
    headMesh.setMatrixAt(lampIdx, dummy.matrix);
    lampIdx++;

    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(lx, 2.5, lz));
    world.createCollider(RAPIER.ColliderDesc.cylinder(2.5, 0.12), rb);
  }
  poleMesh.count = lampIdx;
  headMesh.count = lampIdx;
  poleMesh.instanceMatrix.needsUpdate = true;
  headMesh.instanceMatrix.needsUpdate = true;
  group.add(poleMesh, headMesh);

  // --- Traffic cones (dynamic) ---
  const coneGeo = new THREE.ConeGeometry(0.35, 0.9, 8);
  coneGeo.translate(0, 0.45, 0);
  const coneMat = new THREE.MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.7 });
  const coneCount = CONFIG.city.propConeCount;
  const coneMesh = new THREE.InstancedMesh(coneGeo, coneMat, coneCount);
  coneMesh.castShadow = true;
  const coneBodies: RAPIER.RigidBody[] = [];
  const conePositions: THREE.Vector3[] = [];
  for (let i = 0; i < coneCount; i++) {
    const gx = Math.floor(rng() * gridSize);
    const gz = Math.floor(rng() * gridSize);
    const cx = (gx - gridSize / 2 + 0.5) * cellSize;
    const cz = (gz - gridSize / 2 + 0.5) * cellSize;
    const px = cx + (rng() - 0.5) * blockSize * 0.9;
    const pz = cz + (rng() - 0.5) * blockSize * 0.9;

    const rb = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(px, 0.6, pz).setLinearDamping(0.4).setAngularDamping(0.6),
    );
    world.createCollider(RAPIER.ColliderDesc.cone(0.45, 0.35).setMass(2).setFriction(0.8), rb);
    coneBodies.push(rb);
    conePositions.push(new THREE.Vector3(px, 0.6, pz));
  }
  coneMesh.count = coneCount;
  group.add(coneMesh);

  // --- World boundary walls (invisible colliders + faint visible walls) ---
  const boundary = halfExtent + CONFIG.city.boundaryMargin;
  const wallThickness = 2;
  const wallHeight = 60;
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x3a6ea5, transparent: true, opacity: 0.08, side: THREE.DoubleSide,
  });
  const walls: { hx: number; hz: number; x: number; z: number }[] = [
    { hx: wallThickness, hz: boundary, x: -boundary, z: 0 },
    { hx: wallThickness, hz: boundary, x: boundary, z: 0 },
    { hx: boundary, hz: wallThickness, x: 0, z: -boundary },
    { hx: boundary, hz: wallThickness, x: 0, z: boundary },
  ];
  for (const wdef of walls) {
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(wdef.x, wallHeight / 2, wdef.z));
    world.createCollider(RAPIER.ColliderDesc.cuboid(wdef.hx, wallHeight / 2, wdef.hz), rb);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(wdef.hx * 2, wallHeight, wdef.hz * 2), wallMat);
    mesh.position.set(wdef.x, wallHeight / 2, wdef.z);
    group.add(mesh);
  }

  // --- Spawn point: at an intersection center ---
  const spawnX = -cellSize / 2 + roadWidth / 2;
  const carSpawn = { x: spawnX, y: CONFIG.car.spawn.y, z: 0 };

  const tmpM = new THREE.Matrix4();

  function update(_dt: number): void {
    // Sync dynamic cone instances from physics.
    for (let i = 0; i < coneBodies.length; i++) {
      const t = coneBodies[i].translation();
      const r = coneBodies[i].rotation();
      const q = new THREE.Quaternion(r.x, r.y, r.z, r.w);
      dummy.position.set(t.x, t.y, t.z);
      dummy.quaternion.copy(q);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      coneMesh.setMatrixAt(i, dummy.matrix);
    }
    coneMesh.instanceMatrix.needsUpdate = true;
    void tmpM;
  }

  return { group, halfExtent, gridSize, cellSize, carSpawn, update };
}

// Split a range into N segments with random-ish sizes, returning center offsets.
function splitRange(
  total: number,
  n: number,
  rng: () => number,
): { center: number; size: number }[] {
  const weights: number[] = [];
  for (let i = 0; i < n; i++) weights.push(0.6 + rng() * 0.8);
  const sum = weights.reduce((a, b) => a + b, 0);
  const out: { center: number; size: number }[] = [];
  let cursor = -total / 2;
  for (let i = 0; i < n; i++) {
    const size = (weights[i] / sum) * total;
    out.push({ center: cursor + size / 2, size });
    cursor += size;
  }
  return out;
}