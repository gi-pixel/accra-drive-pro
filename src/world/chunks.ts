// Chunk streaming. The city is cut into 128 m chunks. Each chunk builds its
// roads, slabs, buildings, parks and lamps, then MERGES all static meshes that
// share a material into one mesh (so a chunk costs ~10-20 draw calls instead of
// hundreds) and keeps the list of Rapier colliders so it can be unloaded again.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng';
import { tagCollider } from '../systems/physics-events';
import { buildRoadEdge, buildCrosswalks } from './roads';
import { buildBuildingOnLot } from './buildings';
import type { Block, CityDataEx } from './worldgen';
import type { RoadEdge } from './types';

export const CHUNK_SIZE = 128;

// ---------- Shared geometry / materials (never disposed, reused by every chunk) ----------
const padMat = new THREE.MeshStandardMaterial({ color: 0x606066, roughness: 0.9 });
const grassMat = new THREE.MeshStandardMaterial({ color: 0x3f7a3a, roughness: 1 });
const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a3d22, roughness: 1 });
const canopyMat = new THREE.MeshStandardMaterial({ color: 0x2f6b2c, roughness: 1 });
const lampMat = new THREE.MeshStandardMaterial({ color: 0x333338, roughness: 0.7 });
const lampHeadMat = new THREE.MeshStandardMaterial({
  color: 0xfff0c0, emissive: 0xffe080, emissiveIntensity: 0.6, roughness: 0.4,
});

const trunkGeo = new THREE.CylinderGeometry(0.25, 0.3, 1.6, 6).translate(0, 0.8, 0);
const canopyGeo = new THREE.ConeGeometry(1.4, 3.2, 7).translate(0, 2.6, 0);
const lampPoleGeo = new THREE.CylinderGeometry(0.08, 0.1, 5, 6).translate(0, 2.5, 0);
const lampHeadGeo = new THREE.BoxGeometry(0.5, 0.2, 0.9).translate(0, 5.0, 0.35);

interface Chunk {
  key: string;
  group: THREE.Group;
  colliders: RAPIER.Collider[];
}

interface ChunkIndex {
  blocks: Block[];
  edges: number[];   // road edge ids
  nodes: number[];   // node ids (crosswalks)
}

const chunkCoord = (v: number) => Math.floor(v / CHUNK_SIZE);
const chunkKey = (cx: number, cz: number) => `${cx},${cz}`;

// ============================================================================
// Per-chunk content builders
// ============================================================================
function buildBlock(
  world: RAPIER.World, data: CityDataEx, block: Block,
  root: THREE.Group, colliders: RAPIER.Collider[],
): void {
  // Walkable slab (top at y = 0.14; sidewalk strips from roads.ts sit at 0.15).
  const { pad } = block;
  const slab = new THREE.Mesh(new THREE.BoxGeometry(pad.w, 0.14, pad.d), padMat);
  slab.position.set(pad.x, 0.07, pad.z);
  slab.receiveShadow = true;
  root.add(slab);

  const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(pad.x, 0.07, pad.z));
  const col = world.createCollider(
    RAPIER.ColliderDesc.cuboid(pad.w / 2, 0.07, pad.d / 2).setFriction(0.7), rb,
  );
  tagCollider(col.handle, 'ground');
  colliders.push(col);

  if (block.district === 'park') {
    const lot = block.lots[0];
    const lawn = new THREE.Mesh(new THREE.PlaneGeometry(lot.w + 4, lot.d + 4), grassMat);
    lawn.rotation.x = -Math.PI / 2;
    lawn.position.set(lot.x, 0.15, lot.z);
    lawn.receiveShadow = true;
    root.add(lawn);

    const rng = mulberry32(data.seed + block.gx * 7919 + block.gz * 104729);
    const trees = 4 + Math.floor(rng() * 5);
    for (let t = 0; t < trees; t++) {
      const tx = lot.x + (rng() - 0.5) * (lot.w - 3);
      const tz = lot.z + (rng() - 0.5) * (lot.d - 3);
      const s = 0.8 + rng() * 0.7;
      const yaw = rng() * Math.PI * 2;
      for (const [geo, mat] of [[trunkGeo, trunkMat], [canopyGeo, canopyMat]] as const) {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(tx, 0.15, tz);
        m.rotation.y = yaw;
        m.scale.set(s, s, s);
        m.castShadow = true;
        root.add(m);
      }
      const trb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(tx, 1.15, tz));
      colliders.push(world.createCollider(RAPIER.ColliderDesc.cylinder(1.0, 0.3 * s), trb));
    }
    return;
  }

  for (const lot of block.lots) {
    const res = buildBuildingOnLot(world, lot, data.seed);
    root.add(res.group);
    colliders.push(...res.colliders);
  }
}

/**
 * Half the width of the widest road that crosses `edge` at `nodeId` (0 at a dead
 * end). Sidewalks are trimmed by this much so they never run across a junction.
 */
function crossHalfWidth(data: CityDataEx, nodeId: number, edge: RoadEdge): number {
  const { nodes, edges } = data.roads;
  const n = nodes[nodeId];
  const o = nodes[edge.a === nodeId ? edge.b : edge.a];
  const ex = o.x - n.x;
  const ez = o.z - n.z;
  const el = Math.hypot(ex, ez) || 1;
  let widest = 0;
  for (const id of n.edges) {
    if (id === edge.id) continue;
    const e2 = edges[id];
    const m = nodes[e2.a === nodeId ? e2.b : e2.a];
    const dx = m.x - n.x;
    const dz = m.z - n.z;
    const dl = Math.hypot(dx, dz) || 1;
    const dot = (ex * dx + ez * dz) / (el * dl);
    if (Math.abs(dot) < 0.5) widest = Math.max(widest, e2.width); // roughly perpendicular
  }
  return widest / 2;
}

function buildEdge(
  world: RAPIER.World, data: CityDataEx, edgeId: number,
  root: THREE.Group, colliders: RAPIER.Collider[],
): void {
  const edge = data.roads.edges[edgeId];
  const a = data.roads.nodes[edge.a];
  const b = data.roads.nodes[edge.b];
  const res = buildRoadEdge(world, a, b, edge, {
    a: crossHalfWidth(data, edge.a, edge),
    b: crossHalfWidth(data, edge.b, edge),
  });

  // Overlapping road planes at intersections would z-fight if they were at the
  // exact same height with different colours, so lift wider roads a hair.
  const asphalt = res.group.children[0];
  if (asphalt) asphalt.position.y += edge.kind === 'highway' ? 0.004 : edge.kind === 'avenue' ? 0.002 : 0;

  root.add(res.group);
  colliders.push(...res.colliders);

  // Street lamps on the sidewalk, alternating sides (not on highways).
  if (edge.kind === 'highway') return;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  const ux = dx / len;
  const uz = dz / len;
  const perpX = uz;   // perpendicular to the road direction, in the ground plane
  const perpZ = -ux;
  const count = Math.max(1, Math.floor(len / 36));
  const off = edge.width / 2 + 1.0;
  for (let k = 0; k < count; k++) {
    const t = (k + 0.5) / count;
    const side = (edge.id + k) % 2 === 0 ? 1 : -1;
    const lx = a.x + dx * t + perpX * off * side;
    const lz = a.z + dz * t + perpZ * off * side;
    const yaw = Math.atan2(-perpX * side, -perpZ * side); // lamp head points at the road

    for (const [geo, mat] of [[lampPoleGeo, lampMat], [lampHeadGeo, lampHeadMat]] as const) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(lx, 0.15, lz);
      m.rotation.y = yaw;
      m.castShadow = geo === lampPoleGeo;
      root.add(m);
    }
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(lx, 2.65, lz));
    colliders.push(world.createCollider(RAPIER.ColliderDesc.cylinder(2.5, 0.12), rb));
  }
}

// ============================================================================
// Static mesh merging: one mesh per (material, shadow flags) per chunk
// ============================================================================
function materialKey(m: THREE.Material): string {
  const s = m as THREE.MeshStandardMaterial;
  return [
    s.type, s.color?.getHexString(), s.emissive?.getHexString(), s.emissiveIntensity,
    s.roughness, s.metalness, s.map?.uuid ?? '', s.vertexColors ? 1 : 0,
    s.transparent ? 1 : 0, s.opacity, s.side,
  ].join('/');
}

function mergeStatic(raw: THREE.Group): THREE.Group {
  raw.updateMatrixWorld(true);
  const buckets = new Map<string, {
    material: THREE.Material; cast: boolean; receive: boolean; geos: THREE.BufferGeometry[];
  }>();

  const push = (geo: THREE.BufferGeometry, mat: THREE.Material, mesh: THREE.Mesh): void => {
    geo.applyMatrix4(mesh.matrixWorld);
    const key = `${materialKey(mat)}|${mesh.castShadow ? 1 : 0}${mesh.receiveShadow ? 1 : 0}|${geo.attributes.color ? 1 : 0}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { material: mat, cast: mesh.castShadow, receive: mesh.receiveShadow, geos: [] };
      buckets.set(key, bucket);
    }
    bucket.geos.push(geo);
  };

  raw.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geo = mesh.geometry as THREE.BufferGeometry;
    if (Array.isArray(mesh.material)) {
      // Multi-material mesh (facade boxes): split by group into single-material parts.
      const index = geo.index;
      if (!index) return;
      const src = index.array as Uint16Array | Uint32Array;
      for (const g of geo.groups) {
        const part = geo.clone();
        part.clearGroups();
        part.setIndex(new THREE.BufferAttribute(src.slice(g.start, g.start + g.count), 1));
        push(part, mesh.material[g.materialIndex ?? 0], mesh);
      }
    } else {
      push(geo.clone(), mesh.material, mesh);
    }
  });

  const out = new THREE.Group();
  for (const bucket of buckets.values()) {
    const merged = mergeGeometries(bucket.geos, false);
    bucket.geos.forEach((g) => g.dispose());
    if (!merged) {
      console.warn('[chunks] mergeGeometries failed for a bucket; skipping it');
      continue;
    }
    const mesh = new THREE.Mesh(merged, bucket.material);
    mesh.castShadow = bucket.cast;
    mesh.receiveShadow = bucket.receive;
    out.add(mesh);
  }
  return out;
}

// ============================================================================
// Chunk manager
// ============================================================================
export interface ChunkManager {
  /** Build missing chunks near (x,z) within a time budget, unload far ones. */
  update(x: number, z: number, budgetMs: number): void;
  /** Synchronously build every chunk within `radius` chunks of (x,z). */
  buildAround(x: number, z: number, radius: number): void;
  readonly builtCount: number;
}

export function createChunkManager(
  world: RAPIER.World,
  parent: THREE.Group,
  data: CityDataEx,
  viewChunks = 3,
): ChunkManager {
  // ---- Index everything by chunk ----
  const index = new Map<string, ChunkIndex>();
  const get = (cx: number, cz: number): ChunkIndex => {
    const key = chunkKey(cx, cz);
    let c = index.get(key);
    if (!c) { c = { blocks: [], edges: [], nodes: [] }; index.set(key, c); }
    return c;
  };
  for (const b of data.blocks) get(chunkCoord(b.cx), chunkCoord(b.cz)).blocks.push(b);
  for (const e of data.roads.edges) {
    const a = data.roads.nodes[e.a];
    const bn = data.roads.nodes[e.b];
    get(chunkCoord((a.x + bn.x) / 2), chunkCoord((a.z + bn.z) / 2)).edges.push(e.id);
  }
  for (const n of data.roads.nodes) {
    if (n.signalized) get(chunkCoord(n.x), chunkCoord(n.z)).nodes.push(n.id);
  }

  const built = new Map<string, Chunk>();

  function build(key: string): void {
    const content = index.get(key);
    if (!content || built.has(key)) return;
    const raw = new THREE.Group();
    const colliders: RAPIER.Collider[] = [];
    for (const b of content.blocks) buildBlock(world, data, b, raw, colliders);
    for (const id of content.edges) buildEdge(world, data, id, raw, colliders);
    for (const id of content.nodes) {
      const g = buildCrosswalks(data.roads, id);
      if (g) raw.add(g);
    }
    const group = mergeStatic(raw);
    parent.add(group);
    built.set(key, { key, group, colliders });
  }

  function unload(key: string): void {
    const chunk = built.get(key);
    if (!chunk) return;
    parent.remove(chunk.group);
    chunk.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
    const removed = new Set<number>();
    for (const c of chunk.colliders) {
      const rb = c.parent();
      if (rb && !removed.has(rb.handle)) {
        removed.add(rb.handle);
        world.removeRigidBody(rb);
      }
    }
    built.delete(key);
  }

  function within(key: string, ccx: number, ccz: number, r: number): boolean {
    const [cx, cz] = key.split(',').map(Number);
    return Math.max(Math.abs(cx - ccx), Math.abs(cz - ccz)) <= r;
  }

  return {
    update(x, z, budgetMs) {
      const ccx = chunkCoord(x);
      const ccz = chunkCoord(z);

      // Unload with 1 chunk of hysteresis so edges don't thrash.
      for (const key of [...built.keys()]) {
        if (!within(key, ccx, ccz, viewChunks + 1)) unload(key);
      }

      // Pending chunks, nearest first.
      const pending: { key: string; d: number }[] = [];
      for (const key of index.keys()) {
        if (built.has(key) || !within(key, ccx, ccz, viewChunks)) continue;
        const [cx, cz] = key.split(',').map(Number);
        pending.push({ key, d: Math.hypot(cx - ccx, cz - ccz) });
      }
      pending.sort((p, q) => p.d - q.d);

      const t0 = performance.now();
      for (const p of pending) {
        build(p.key); // always builds at least one per call so loading always progresses
        if (performance.now() - t0 > budgetMs) break;
      }
    },

    buildAround(x, z, radius) {
      const ccx = chunkCoord(x);
      const ccz = chunkCoord(z);
      for (const key of index.keys()) {
        if (within(key, ccx, ccz, radius)) build(key);
      }
    },

    get builtCount() { return built.size; },
  };
}