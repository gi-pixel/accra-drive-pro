// Road meshes, lane markings, crosswalks, sidewalks. Built per-edge (called
// from chunks.ts), not as one giant mesh, so streaming can cull individual
// chunks. Uses a small set of shared materials to keep draw calls low.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { tagCollider } from '../systems/physics-events';
import type { RoadEdge, RoadNode, RoadGraph } from './types';

const sharedMaterials = {
  asphaltStreet: new THREE.MeshStandardMaterial({ color: 0x2a2a2e, roughness: 0.95 }),
  asphaltAvenue: new THREE.MeshStandardMaterial({ color: 0x26262a, roughness: 0.95 }),
  asphaltHighway: new THREE.MeshStandardMaterial({ color: 0x222226, roughness: 0.95 }),
  laneWhite: new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.8 }),
  laneYellow: new THREE.MeshStandardMaterial({ color: 0xd4c040, roughness: 0.8 }),
  sidewalk: new THREE.MeshStandardMaterial({ color: 0x606066, roughness: 0.9 }),
  curb: new THREE.MeshStandardMaterial({ color: 0x8a8a90, roughness: 0.7 }),
};

export interface RoadBuildResult {
  group: THREE.Group;
  colliders: RAPIER.Collider[];
}

/**
 * Build the visual + collider geometry for one road edge. Called by chunks.ts
 * with the two endpoint nodes and the edge spec.
 */
export function buildRoadEdge(
  world: RAPIER.World,
  a: RoadNode,
  b: RoadNode,
  edge: RoadEdge,
  // How far to pull each end of the sidewalk back from the node centre, so the
  // strips stop at the edge of the cross street instead of running through the
  // junction (they used to form a raised kerb across the road at every crossing).
  trim?: { a: number; b: number },
): RoadBuildResult {
  const group = new THREE.Group();
  const colliders: RAPIER.Collider[] = [];

  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  const cx = (a.x + b.x) / 2;
  const cz = (a.z + b.z) / 2;
  const yaw = Math.atan2(dx, dz);

  const mat =
    edge.kind === 'highway' ? sharedMaterials.asphaltHighway
      : edge.kind === 'avenue' ? sharedMaterials.asphaltAvenue
        : sharedMaterials.asphaltStreet;

  // --- Asphalt plane ---
  const asphalt = new THREE.Mesh(
    new THREE.PlaneGeometry(edge.width, len + edge.width * 0.5),
    mat,
  );
  asphalt.rotation.x = -Math.PI / 2;
  asphalt.rotation.z = -yaw;
  asphalt.position.set(cx, 0.01, cz);
  asphalt.receiveShadow = true;
  group.add(asphalt);

  // --- Ground collider under the road (thin cuboid) ---
  // Note: chunks.ts creates the big ground plane; this collider is only
  // needed if roads sit above y=0 (ramps, elevated). For flat roads, skip
  // to avoid duplicate colliders. We include it here so elevated roads in
  // Phase 5 can reuse this function.
  if (edge.elevated) {
    const rb = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(cx, 0.0, cz),
    );
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0));
    const col = world.createCollider(
      RAPIER.ColliderDesc.cuboid(edge.width / 2, 0.1, len / 2)
        .setRotation(q)
        .setFriction(0.9),
      rb,
    );
    tagCollider(col.handle, 'ground');
    colliders.push(col);
  }

  // --- Lane markings ---
  const laneY = 0.02;
  const laneCount = edge.lanes;

  // Double yellow centre line (avenues + streets); single for alleys
  if (edge.kind !== 'alley') {
    if (edge.kind === 'highway' || edge.kind === 'avenue') {
      for (const off of [-0.15, 0.15]) {
        const centre = new THREE.Mesh(
          new THREE.PlaneGeometry(0.12, len * 0.95),
          sharedMaterials.laneYellow,
        );
        centre.rotation.x = -Math.PI / 2;
        centre.rotation.z = -yaw;
        centre.position.set(
          cx + Math.cos(yaw) * off,
          laneY,
          cz - Math.sin(yaw) * off,
        );
        group.add(centre);
      }
    } else {
      const centre = new THREE.Mesh(
        new THREE.PlaneGeometry(0.15, len * 0.95),
        sharedMaterials.laneYellow,
      );
      centre.rotation.x = -Math.PI / 2;
      centre.rotation.z = -yaw;
      centre.position.set(cx, laneY, cz);
      group.add(centre);
    }
  }

  // Dashed white lines between lanes (in each direction)
  const dashLen = 3;
  const gapLen = 6;
  const dashCount = Math.floor(len / (dashLen + gapLen));
  const laneSpacing = edge.width / (laneCount * 2);

  for (let i = 0; i < dashCount; i++) {
    const t0 = (i * (dashLen + gapLen) + dashLen * 0.5) / len;
    const t = t0 - 0.5;
    // Lane divider offsets (skipping the centre line itself)
    for (let lane = 1; lane < laneCount; lane++) {
      for (const side of [-1, 1]) {
        const off = lane * laneSpacing * side;
        const dash = new THREE.Mesh(
          new THREE.PlaneGeometry(0.12, dashLen),
          sharedMaterials.laneWhite,
        );
        dash.rotation.x = -Math.PI / 2;
        dash.rotation.z = -yaw;
        dash.position.set(
          cx + Math.cos(yaw) * off + Math.sin(yaw) * t * len,
          laneY,
          cz - Math.sin(yaw) * off + Math.cos(yaw) * t * len,
        );
        group.add(dash);
      }
    }
  }

  // Solid edge lines
  for (const side of [-1, 1]) {
    const off = (edge.width / 2 - 0.3) * side;
    const edgeLine = new THREE.Mesh(
      new THREE.PlaneGeometry(0.15, len * 0.95),
      sharedMaterials.laneWhite,
    );
    edgeLine.rotation.x = -Math.PI / 2;
    edgeLine.rotation.z = -yaw;
    edgeLine.position.set(
      cx + Math.cos(yaw) * off,
      laneY,
      cz - Math.sin(yaw) * off,
    );
    group.add(edgeLine);
  }

  // --- Sidewalks + curbs on each side (skip for highways, they use guardrails) ---
  if (edge.kind !== 'highway') {
    const swWidth = 2.0;
    const swHeight = 0.15;
    const swOffset = edge.width / 2 + swWidth / 2;
    const tA = trim?.a ?? 0;
    const tB = trim?.b ?? 0;
    const swLen = Math.max(0.5, len - tA - tB);
    const along = (tA - tB) / 2; // shift of the strip centre along a -> b
    const alongX = Math.sin(yaw) * along;
    const alongZ = Math.cos(yaw) * along;

    for (const side of [-1, 1]) {
      const sidewalk = new THREE.Mesh(
        new THREE.BoxGeometry(swWidth, swHeight, swLen),
        sharedMaterials.sidewalk,
      );
      const off = swOffset * side;
      sidewalk.position.set(
        cx + Math.cos(yaw) * off + alongX,
        swHeight / 2,
        cz - Math.sin(yaw) * off + alongZ,
      );
      sidewalk.rotation.y = yaw;
      sidewalk.receiveShadow = true;
      group.add(sidewalk);

      // Curb strip
      const curb = new THREE.Mesh(
        new THREE.BoxGeometry(0.15, swHeight + 0.05, swLen),
        sharedMaterials.curb,
      );
      const curbOff = (edge.width / 2 + 0.075) * side;
      curb.position.set(
        cx + Math.cos(yaw) * curbOff + alongX,
        (swHeight + 0.05) / 2,
        cz - Math.sin(yaw) * curbOff + alongZ,
      );
      curb.rotation.y = yaw;
      group.add(curb);

      // Sidewalk collider — a thin cuboid so cars hit curbs
      const rb = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(
          sidewalk.position.x,
          swHeight / 2,
          sidewalk.position.z,
        ),
      );
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0));
      const col = world.createCollider(
        RAPIER.ColliderDesc.cuboid(swWidth / 2, swHeight / 2, swLen / 2)
          .setRotation(q)
          .setFriction(0.7),
        rb,
      );
      tagCollider(col.handle, 'ground');
      colliders.push(col);
    }
  }

  return { group, colliders };
}

/**
 * Build crosswalks at an intersection. Called once per node, not per edge.
 * Lays 4 zebra planes on the approaches.
 */
export function buildCrosswalks(
  roads: RoadGraph,
  nodeId: number,
): THREE.Group | null {
  const node = roads.nodes[nodeId];
  if (!node.signalized) return null;

  const group = new THREE.Group();
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.8 });
  const stripeW = 0.5;
  const stripeLen = 3;
  const gap = 0.7;

  // For each connected edge, lay a crosswalk at the near end of that edge
  for (const edgeId of node.edges) {
    const edge = roads.edges[edgeId];
    const other = roads.nodes[edge.a === nodeId ? edge.b : edge.a];
    const dx = other.x - node.x;
    const dz = other.z - node.z;
    const len = Math.hypot(dx, dz);
    if (len === 0) continue;
    const nx = dx / len;
    const nz = dz / len;
    const yaw = Math.atan2(nx, nz);

    // Crosswalk sits ~edge.width/2 + 2 from the node centre along the edge
    const offset = edge.width / 2 + 2;
    const cx = node.x + nx * offset;
    const cz = node.z + nz * offset;
    const sideWidth = edge.width - 1;

    const stripeCount = Math.floor(sideWidth / (stripeW + gap));
    for (let i = 0; i < stripeCount; i++) {
      const t = (i - (stripeCount - 1) / 2) * (stripeW + gap);
      const stripe = new THREE.Mesh(
        new THREE.PlaneGeometry(stripeW, stripeLen),
        stripeMat,
      );
      // Rotate perpendicular to the road: stripes run across the road, so
      // they're rotated 90° from the road yaw.
      stripe.rotation.x = -Math.PI / 2;
      stripe.rotation.z = -yaw + Math.PI / 2;
      // Position: offset perpendicular to the road direction
      const perpX = Math.cos(yaw);
      const perpZ = -Math.sin(yaw);
      stripe.position.set(cx + perpX * t, 0.025, cz + perpZ * t);
      group.add(stripe);
    }
  }

  return group;
}