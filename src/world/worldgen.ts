// World generation: district map, road graph, block/lot layout.
// Pure data, no THREE/RAPIER, so it is cheap to run and easy to test.
//
// Layout: the same grid the old city.ts used (gridSize x gridSize blocks of
// blockSize, separated by roads of roadWidth), so the minimap that reads
// gridSize / cellSize / halfExtent keeps working. On top of that grid:
//   - outer ring of lines  = highway (3 lanes each way, no sidewalks, flat)
//   - every 4th inner line = avenue (2 lanes each way, wider)
//   - all other lines      = street (1 lane each way)
//   - districts by distance from the centre (+ noise), an industrial corner
//     and a waterfront strip on the north edge
import { CONFIG } from '../config';
import { mulberry32 } from '../core/rng';
import type {
  CityData, District, Lot, RoadEdge, RoadGraph, RoadNode, SidewalkPath,
} from './types';

export interface Block {
  gx: number; gz: number;
  cx: number; cz: number;                                // block centre (world)
  district: District;                                    // 'park' for park blocks
  pad: { x: number; z: number; w: number; d: number };   // walkable slab (centre + size)
  lots: Lot[];
}

export interface GridInfo {
  G: number;      // blocks per side
  cell: number;   // blockSize + roadWidth
  block: number;
  road: number;
  half: number;   // half extent of the whole city
}

export interface CityDataEx extends CityData {
  grid: GridInfo;
  blocks: Block[];
}

// Extra road width beyond CONFIG.city.roadWidth, lanes per direction, speed (m/s).
const KIND: Record<'highway' | 'avenue' | 'street', { lanes: number; extra: number; speed: number }> = {
  highway: { lanes: 3, extra: 10, speed: 40 },
  avenue: { lanes: 2, extra: 4, speed: 20 },
  street: { lanes: 1, extra: 0, speed: 14 },
};

// ---- Small deterministic noise for organic district borders ----
function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function valueNoise(x: number, z: number, seed: number): number {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const fx = x - x0;
  const fz = z - z0;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const a = hash2(x0, z0, seed);
  const b = hash2(x0 + 1, z0, seed);
  const c = hash2(x0, z0 + 1, seed);
  const d = hash2(x0 + 1, z0 + 1, seed);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

function splitRange(
  total: number, n: number, rng: () => number,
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

export function generateWorld(seed: number): CityDataEx {
  const G = CONFIG.city.gridSize;
  const blockSize = CONFIG.city.blockSize;
  const road = CONFIG.city.roadWidth;
  const cell = blockSize + road;
  const half = (G * cell + road) / 2;
  const rng = mulberry32(seed);
  const N = G + 1;

  const lineAt = (i: number) => (i - G / 2) * cell;
  const lineKind = (i: number): 'highway' | 'avenue' | 'street' =>
    i === 0 || i === G ? 'highway' : i % 4 === 0 ? 'avenue' : 'street';

  // ---------------- Districts ----------------
  function districtAt(x: number, z: number): District {
    const noise = (valueNoise(x / 140, z / 140, seed) - 0.5) * 0.3;
    const r = Math.hypot(x, z) / half + noise;
    if (z < -half * 0.68 + noise * half) return 'waterfront';
    if (x > half * 0.3 + noise * half && z > half * 0.3 + noise * half) return 'industrial';
    if (r < 0.22) return 'downtown';
    if (r < 0.48) return 'commercial';
    return 'residential';
  }

  // ---------------- Road graph ----------------
  const nodes: RoadNode[] = [];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      nodes.push({
        id: i * N + j, x: lineAt(i), z: lineAt(j),
        signalized: i > 0 && i < G && j > 0 && j < G,
        edges: [],
      });
    }
  }
  const edges: RoadEdge[] = [];
  const addEdge = (a: number, b: number, kind: 'highway' | 'avenue' | 'street'): void => {
    const spec = KIND[kind];
    const id = edges.length;
    edges.push({
      id, a, b, kind, lanes: spec.lanes, width: road + spec.extra,
      speedLimit: spec.speed, elevated: false,
    });
    nodes[a].edges.push(id);
    nodes[b].edges.push(id);
  };
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      if (i < G) addEdge(i * N + j, (i + 1) * N + j, lineKind(j)); // runs along +X on z-line j
      if (j < G) addEdge(i * N + j, i * N + j + 1, lineKind(i));   // runs along +Z on x-line i
    }
  }

  const roads: RoadGraph = {
    nodes,
    edges,
    nearestNode(x: number, z: number): number {
      const i = Math.max(0, Math.min(G, Math.round(x / cell + G / 2)));
      const j = Math.max(0, Math.min(G, Math.round(z / cell + G / 2)));
      return i * N + j;
    },
    findPath(a: number, b: number): number[] {
      const n = nodes.length;
      const dist: number[] = new Array(n).fill(Infinity);
      const prev: number[] = new Array(n).fill(-1);
      const done: boolean[] = new Array(n).fill(false);
      dist[a] = 0;
      for (;;) {
        let u = -1;
        let best = Infinity;
        for (let i = 0; i < n; i++) {
          if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
        }
        if (u < 0 || u === b) break;
        done[u] = true;
        for (const eid of nodes[u].edges) {
          const e = edges[eid];
          const v = e.a === u ? e.b : e.a;
          const w = Math.hypot(nodes[u].x - nodes[v].x, nodes[u].z - nodes[v].z) / e.speedLimit;
          if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = u; }
        }
      }
      if (a !== b && prev[b] < 0) return [];
      const path: number[] = [];
      for (let c = b; c !== -1; c = prev[c]) path.push(c);
      return path.reverse();
    },
  };

  // ---------------- Blocks and lots ----------------
  const blocks: Block[] = [];
  const lots: Lot[] = [];
  const sidewalks: SidewalkPath[] = [];
  const INSET = 3; // clearance between slab edge and lot edge (sidewalk is 2 m wide)

  for (let gx = 0; gx < G; gx++) {
    for (let gz = 0; gz < G; gz++) {
      const cx = lineAt(gx) + cell / 2;
      const cz = lineAt(gz) + cell / 2;
      const base = districtAt(cx, cz);
      const parkRoll = rng();
      const isPark = parkRoll < CONFIG.city.parkChance && base !== 'downtown' && base !== 'industrial';
      const district: District = isPark ? 'park' : base;

      // Wide roads (avenue/highway) eat into the block: shrink the slab to match.
      const exW = KIND[lineKind(gx)].extra / 2;
      const exE = KIND[lineKind(gx + 1)].extra / 2;
      const exN = KIND[lineKind(gz)].extra / 2;
      const exS = KIND[lineKind(gz + 1)].extra / 2;
      const x0 = cx - blockSize / 2 + exW;
      const x1 = cx + blockSize / 2 - exE;
      const z0 = cz - blockSize / 2 + exN;
      const z1 = cz + blockSize / 2 - exS;
      const pad = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0 };

      // Region where buildings may stand.
      const rx = (x0 + x1) / 2;
      const rz = (z0 + z1) / 2;
      const rw = x1 - x0 - INSET * 2;
      const rd = z1 - z0 - INSET * 2;

      const blockLots: Lot[] = [];
      if (isPark) {
        blockLots.push({ x: rx, z: rz, w: rw, d: rd, district: 'park', rot: 0 });
      } else {
        const pick = (lo: number, hi: number) => lo + Math.floor(rng() * (hi - lo + 1));
        let nx = 1;
        let nz = 1;
        switch (district) {
          case 'downtown': nx = pick(1, 2); nz = pick(1, 2); break;
          case 'commercial': nx = pick(1, 2); nz = pick(1, 2); break;
          case 'residential': nx = pick(2, 3); nz = pick(2, 3); break;
          case 'industrial': nx = 1; nz = pick(1, 2); break;
          case 'waterfront': nx = pick(1, 2); nz = 1; break;
          default: break;
        }
        const gap = 1.5;
        for (const sx of splitRange(rw, nx, rng)) {
          for (const sz of splitRange(rd, nz, rng)) {
            blockLots.push({
              x: rx + sx.center, z: rz + sz.center,
              w: Math.max(4, sx.size - gap), d: Math.max(4, sz.size - gap),
              district, rot: 0,
            });
          }
        }
      }
      lots.push(...blockLots);
      blocks.push({ gx, gz, cx, cz, district, pad, lots: blockLots });

      // Sidewalk loop around the slab (1 m in from the kerb) for pedestrians later.
      const px0 = x0 + 1, px1 = x1 - 1, pz0 = z0 + 1, pz1 = z1 - 1;
      sidewalks.push({
        points: [
          { x: px0, z: pz0 }, { x: px1, z: pz0 }, { x: px1, z: pz1 }, { x: px0, z: pz1 }, { x: px0, z: pz0 },
        ],
        crossings: [
          { x: px0, z: pz0, nodeId: gx * N + gz },
          { x: px1, z: pz0, nodeId: (gx + 1) * N + gz },
          { x: px1, z: pz1, nodeId: (gx + 1) * N + gz + 1 },
          { x: px0, z: pz1, nodeId: gx * N + gz + 1 },
        ],
      });
    }
  }

  // ---------------- Spawn points ----------------
  // Mid-segment on a street, right-hand lane, facing -Z (the car's forward).
  const spawnY = CONFIG.car.spawn.y;
  const mid = Math.floor(G / 2);
  const spawnPoints: CityData['spawnPoints'] = [
    { x: lineAt(mid) + road / 4, y: spawnY, z: lineAt(mid) + cell / 2, yaw: 0 },
  ];
  for (let i = 1; i < G; i += 2) {
    for (let j = 1; j < G; j += 3) {
      spawnPoints.push({ x: lineAt(i) + road / 4, y: spawnY, z: lineAt(j) + cell / 2, yaw: 0 });
    }
  }

  return {
    seed,
    size: half * 2,
    districtAt,
    roads,
    sidewalks,
    lots,
    spawnPoints,
    landmarks: [],   // wired up once landmarks.ts exposes a builder
    waterRects: [],  // wired up once water.ts exposes a builder
    heightAt: () => 0,
    grid: { G, cell, block: blockSize, road, half },
    blocks,
  };
}