// City entry point. Replaces the old single-file city generator.
//   worldgen.ts -> districts, road graph, blocks, lots (pure data)
//   chunks.ts   -> streams 128 m chunks of roads/buildings/parks/lamps
//   roads.ts / buildings.ts / facades.ts -> the actual geometry
//
// The returned object is a superset of the old City interface (group,
// halfExtent, gridSize, cellSize, carSpawn, update) so main.ts and the minimap
// keep working, plus `cityData` for the systems that need the road graph.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONFIG } from './config';
import { mulberry32 } from './core/rng';
import { generateWorld, type CityDataEx } from './world/worldgen';
import { createChunkManager } from './world/chunks';

export interface City {
  group: THREE.Group;
  halfExtent: number;
  gridSize: number;
  cellSize: number;
  carSpawn: { x: number; y: number; z: number };
  cityData: CityDataEx;
  /** Call every frame. Pass the car position so chunks stream around it. */
  update(dt: number, focus?: { x: number; z: number }): void;
}

const VIEW_CHUNKS = 3;          // streaming radius in 128 m chunks
const STREAM_BUDGET_MS = 4;     // per-frame budget for building extra chunks

export function createCity(world: RAPIER.World, seedOverride?: number): City {
  const seedParam = new URLSearchParams(window.location.search).get('seed');
  const seed = seedOverride ?? (seedParam ? parseInt(seedParam, 10) : CONFIG.city.seed);

  const data = generateWorld(seed);
  const { G, cell, half } = data.grid;
  const group = new THREE.Group();

  // --- Ground: one big grass plane + one thin collider (top at y = 0) ---
  const groundSize = half * 2 + 120;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(groundSize, groundSize),
    new THREE.MeshStandardMaterial({ color: 0x4e6b3f, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(groundSize / 2, 0.5, groundSize / 2).setFriction(0.9),
    groundBody,
  );

  // --- World boundary walls (invisible colliders + faint visible walls) ---
  const boundary = half + CONFIG.city.boundaryMargin;
  const wallThickness = 2;
  const wallHeight = 60;
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x3a6ea5, transparent: true, opacity: 0.08, side: THREE.DoubleSide,
  });
  const walls = [
    { hx: wallThickness, hz: boundary, x: -boundary, z: 0 },
    { hx: wallThickness, hz: boundary, x: boundary, z: 0 },
    { hx: boundary, hz: wallThickness, x: 0, z: -boundary },
    { hx: boundary, hz: wallThickness, x: 0, z: boundary },
  ];
  for (const w of walls) {
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(w.x, wallHeight / 2, w.z));
    world.createCollider(RAPIER.ColliderDesc.cuboid(w.hx, wallHeight / 2, w.hz), rb);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w.hx * 2, wallHeight, w.hz * 2), wallMat);
    mesh.position.set(w.x, wallHeight / 2, w.z);
    group.add(mesh);
  }

  // --- Dynamic traffic cones on road shoulders (not streamed: only a few) ---
  const rng = mulberry32(seed ^ 0x9e3779b9);

  const coneGeo = new THREE.ConeGeometry(0.35, 0.9, 8).translate(0, 0.45, 0);
  const coneMat = new THREE.MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.7 });
  const coneCount = CONFIG.city.propConeCount;
  const coneMesh = new THREE.InstancedMesh(coneGeo, coneMat, coneCount);
  coneMesh.castShadow = true;
  coneMesh.frustumCulled = false; // instances are spread over the whole city
  const coneBodies: RAPIER.RigidBody[] = [];
  const roadEdges = data.roads.edges.filter((e) => e.kind !== 'highway');
  for (let i = 0; i < coneCount; i++) {
    const e = roadEdges[Math.floor(rng() * roadEdges.length)];
    const a = data.roads.nodes[e.a];
    const b = data.roads.nodes[e.b];
    const t = 0.2 + rng() * 0.6;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const lateral = (e.width / 2 - 1.2) * (rng() < 0.5 ? -1 : 1);
    const px = a.x + dx * t + (dz / len) * lateral;
    const pz = a.z + dz * t - (dx / len) * lateral;
    const rb = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(px, 0.6, pz).setLinearDamping(0.4).setAngularDamping(0.6),
    );
    world.createCollider(RAPIER.ColliderDesc.cone(0.45, 0.35).setMass(2).setFriction(0.8), rb);
    coneBodies.push(rb);
  }
  group.add(coneMesh);

  // --- Chunks: build the area around the spawn right away, stream the rest ---
  const spawn = data.spawnPoints[0];
  const carSpawn = { x: spawn.x, y: spawn.y, z: spawn.z };
  const chunks = createChunkManager(world, group, data, VIEW_CHUNKS);
  chunks.buildAround(carSpawn.x, carSpawn.z, 1);

  const dummy = new THREE.Object3D();

  function update(_dt: number, focus?: { x: number; z: number }): void {
    const f = focus ?? carSpawn;
    chunks.update(f.x, f.z, STREAM_BUDGET_MS);

    // Sync dynamic cone instances from physics.
    for (let i = 0; i < coneBodies.length; i++) {
      const t = coneBodies[i].translation();
      const r = coneBodies[i].rotation();
      dummy.position.set(t.x, t.y, t.z);
      dummy.quaternion.set(r.x, r.y, r.z, r.w);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      coneMesh.setMatrixAt(i, dummy.matrix);
    }
    coneMesh.instanceMatrix.needsUpdate = true;
  }

  return { group, halfExtent: half, gridSize: G, cellSize: cell, carSpawn, cityData: data, update };
}