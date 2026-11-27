// Per-district building generators. Each returns a THREE.Group + colliders.
// Uses flat-colour materials with per-building hue variation (facadeAtlas
// wiring comes in Phase 3 with day/night). One collider per building cuboid.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { mulberry32, rngRange } from '../core/rng';
import { tagCollider } from '../systems/physics-events';
import type { Lot } from './types';
import { facadeBox } from './facades';

export interface BuildingResult {
  group: THREE.Group;
  colliders: RAPIER.Collider[];
}

/**
 * Build a building on the given lot. District determines the generator.
 * Deterministic per-lot: the same lot produces the same building every call.
 */
export function buildBuildingOnLot(
  world: RAPIER.World,
  lot: Lot,
  seedBase: number,
): BuildingResult {
  const rng = mulberry32(seedBase + Math.floor(lot.x * 31 + lot.z * 17));
  switch (lot.district) {
    case 'downtown': return downtownTower(world, lot, rng);
    case 'commercial': return commercialMidRise(world, lot, rng);
    case 'residential': return residentialHouse(world, lot, rng);
    case 'industrial': return industrialWarehouse(world, lot, rng);
    case 'waterfront': return waterfrontLoft(world, lot, rng);
    case 'park': return { group: new THREE.Group(), colliders: [] };
  }
}

// ============================================================================
// Downtown: glass towers with 1–3 setbacks, spires, beacon lights
// ============================================================================
function downtownTower(world: RAPIER.World, lot: Lot, rng: () => number): BuildingResult {
  const group = new THREE.Group();
  const colliders: RAPIER.Collider[] = [];
  const h = rngRange(rng, 50, 160);
  const w = lot.w * 0.85;
  const d = lot.d * 0.85;

  // Glass-ish blue-grey with hue variation
  const hue = 0.55 + rng() * 0.1;
  const color = new THREE.Color().setHSL(hue, 0.3, 0.62 + rng() * 0.18);
  const bandMat = new THREE.MeshStandardMaterial({
    color: 0x2a2a30,
    roughness: 0.5,
    metalness: 0.5,
  });

  // 2 or 3 tiers
  const tiers = rng() < 0.35 ? 2 : 3;
  let y = 0.15;
  let curW = w;
  let curD = d;
  for (let t = 0; t < tiers; t++) {
    const tierH = (h * (t === 0 ? 0.55 : 0.45 / (tiers - 1))) / 1;
    const box = facadeBox('glass', curW, tierH, curD, color);
    box.position.set(lot.x, y + tierH / 2, lot.z);
    box.castShadow = true;
    box.receiveShadow = true;
    group.add(box);

    // Steel banding every ~12 m
    const bands = Math.floor(tierH / 12);
    for (let i = 1; i <= bands; i++) {
      const band = new THREE.Mesh(
        new THREE.BoxGeometry(curW + 0.15, 0.4, curD + 0.15),
        bandMat,
      );
      band.position.set(lot.x, y + i * 12, lot.z);
      group.add(band);
    }

    // Collider per tier
    const rb = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(lot.x, y + tierH / 2, lot.z),
    );
    const col = world.createCollider(
      RAPIER.ColliderDesc.cuboid(curW / 2, tierH / 2, curD / 2).setFriction(0.6),
      rb,
    );
    tagCollider(col.handle, 'building');
    colliders.push(col);

    y += tierH;
    curW *= 0.75;
    curD *= 0.75;
  }

  // Spire + beacon on tall buildings
  if (h > 100) {
    const spire = new THREE.Mesh(
      new THREE.ConeGeometry(1.5, 20, 4),
      new THREE.MeshStandardMaterial({ color: 0x8a8a92, metalness: 0.7, roughness: 0.4 }),
    );
    spire.position.set(lot.x, y + 10, lot.z);
    spire.castShadow = true;
    group.add(spire);

    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xff2222,
      emissive: 0xff2222,
      emissiveIntensity: 2.5,
    });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 8), beaconMat);
    beacon.position.set(lot.x, y + 21, lot.z);
    group.add(beacon);
  }

  return { group, colliders };
}

// ============================================================================
// Commercial: brick / concrete mid-rises, 15–50 m, occasional rooftop box
// ============================================================================
function commercialMidRise(world: RAPIER.World, lot: Lot, rng: () => number): BuildingResult {
  const group = new THREE.Group();
  const colliders: RAPIER.Collider[] = [];
  const h = rngRange(rng, 15, 50);
  const w = lot.w * 0.9;
  const d = lot.d * 0.9;

  const palette = [0x8a5a3a, 0x9a7a5a, 0x7a6a5a, 0x8a8a8a, 0xa09070];
  const baseCol = palette[Math.floor(rng() * palette.length)];
  const kind = rng() < 0.5 ? 'brick' : 'office';

  const box = facadeBox(kind, w, h, d, new THREE.Color(baseCol));
  box.position.set(lot.x, 0.15 + h / 2, lot.z);
  box.castShadow = true;
  box.receiveShadow = true;
  group.add(box);

  // Rooftop AC box
  if (rng() < 0.6) {
    const ac = new THREE.Mesh(
      new THREE.BoxGeometry(2, 1.5, 2),
      new THREE.MeshStandardMaterial({ color: 0x4a4a4a, roughness: 0.7 }),
    );
    ac.position.set(lot.x + w * 0.2, 0.15 + h + 0.75, lot.z - d * 0.2);
    group.add(ac);
  }

  const rb = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(lot.x, 0.15 + h / 2, lot.z),
  );
  const col = world.createCollider(
    RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setFriction(0.6),
    rb,
  );
  tagCollider(col.handle, 'building');
  colliders.push(col);

  return { group, colliders };
}

// ============================================================================
// Residential: 1–2 houses per lot, each with a gabled roof, chimney, porch
// ============================================================================
function residentialHouse(world: RAPIER.World, lot: Lot, rng: () => number): BuildingResult {
  const group = new THREE.Group();
  const colliders: RAPIER.Collider[] = [];

  // 1-2 houses per lot
  const houseCount = rng() < 0.6 ? 1 : 2;
  const palette = [0xd8c8b0, 0xc8b8a0, 0xb8a890, 0xa8b8a0, 0xc8b8b8, 0xa8a8b8];
  const roofPalette = [0x5a3a2a, 0x3a3a3a, 0x6a3a3a, 0x4a4a2a];

  for (let i = 0; i < houseCount; i++) {
    const localX = houseCount === 1 ? 0 : (i - 0.5) * lot.w * 0.55;
    const hx = lot.x + localX;
    const hz = lot.z;
    const w = lot.w * (houseCount === 1 ? 0.7 : 0.45);
    const d = lot.d * 0.6;
    const h = rngRange(rng, 5, 8);
    const rot = (rng() - 0.5) * 0.15;

    const col = palette[Math.floor(rng() * palette.length)];

    const box = facadeBox('house', w, h, d, new THREE.Color(col));
    box.position.set(hx, 0.15 + h / 2, hz);
    box.rotation.y = rot;
    box.castShadow = true;
    box.receiveShadow = true;
    group.add(box);

    // Gabled roof (a triangular prism made from a box rotated 45° + trim)
    const roofH = 2.5;
    const roofCol = roofPalette[Math.floor(rng() * roofPalette.length)];
    const roofMat = new THREE.MeshStandardMaterial({ color: roofCol, roughness: 0.85 });
    const roofGeo = new THREE.CylinderGeometry(0.01, w * 0.75, roofH, 4);
    roofGeo.rotateY(Math.PI / 4);
    roofGeo.scale(1, 1, d / w);
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.position.set(hx, 0.15 + h + roofH / 2 - 0.2, hz);
    roof.rotation.y = rot;
    roof.castShadow = true;
    group.add(roof);

    // Chimney
    if (rng() < 0.7) {
      const chimney = new THREE.Mesh(
        new THREE.BoxGeometry(0.6, 1.4, 0.6),
        new THREE.MeshStandardMaterial({ color: 0x6a3a2a, roughness: 0.9 }),
      );
      chimney.position.set(hx + w * 0.25, 0.15 + h + 1.8, hz + d * 0.2);
      group.add(chimney);
    }

    // Porch / door
    const door = new THREE.Mesh(
      new THREE.BoxGeometry(1.2, 2.0, 0.1),
      new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 0.7 }),
    );
    door.position.set(hx, 1.15, hz + d / 2 + 0.06);
    group.add(door);

    // Collider
    const rb = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(hx, 0.15 + h / 2, hz),
    );
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rot, 0));
    const c = world.createCollider(
      RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setRotation(q).setFriction(0.6),
      rb,
    );
    tagCollider(c.handle, 'building');
    colliders.push(c);
  }

  return { group, colliders };
}

// ============================================================================
// Industrial: warehouses, container stacks, silos, smokestacks
// ============================================================================
function industrialWarehouse(world: RAPIER.World, lot: Lot, rng: () => number): BuildingResult {
  const group = new THREE.Group();
  const colliders: RAPIER.Collider[] = [];

  // Main warehouse
  const w = lot.w * 0.85;
  const d = lot.d * 0.7;
  const h = rngRange(rng, 8, 16);
  const box = facadeBox('industrial', w, h, d, new THREE.Color(0xc8ccd2));
  box.position.set(lot.x, 0.15 + h / 2, lot.z - d * 0.1);
  box.castShadow = true;
  box.receiveShadow = true;
  group.add(box);

  // Warehouse collider
  const rb = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(lot.x, 0.15 + h / 2, lot.z - d * 0.1),
  );
  const c = world.createCollider(
    RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setFriction(0.6),
    rb,
  );
  tagCollider(c.handle, 'building');
  colliders.push(c);

  // Container stacks in the corner
  const containerColors = [0xc23a3a, 0x3a6ac2, 0x3ac26a, 0xc28a3a, 0x8a8a3a];
  for (let stack = 0; stack < 2; stack++) {
    const sx = lot.x + w * 0.35 + stack * 4;
    const sz = lot.z + d * 0.35;
    const stackH = 2 + Math.floor(rng() * 2);
    for (let level = 0; level < stackH; level++) {
      const cCol = containerColors[Math.floor(rng() * containerColors.length)];
      const cMat = new THREE.MeshStandardMaterial({ color: cCol, roughness: 0.7, metalness: 0.3 });
      const cont = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.4, 6), cMat);
      cont.position.set(sx, 0.15 + 1.2 + level * 2.45, sz);
      cont.castShadow = true;
      group.add(cont);
    }
    // Stack collider (single cuboid for the whole stack)
    const rbC = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(sx, 0.15 + stackH * 1.2, sz),
    );
    const cC = world.createCollider(
      RAPIER.ColliderDesc.cuboid(1.2, stackH * 1.2, 3).setFriction(0.7),
      rbC,
    );
    tagCollider(cC.handle, 'building');
    colliders.push(cC);
  }

  // Silo or smokestack (one per lot)
  if (rng() < 0.7) {
    const sx = lot.x - w * 0.35;
    const sz = lot.z + d * 0.4;
    const isSilo = rng() < 0.6;
    const siloH = isSilo ? rngRange(rng, 12, 22) : rngRange(rng, 25, 40);
    const siloGeo = isSilo
      ? new THREE.CylinderGeometry(2, 2, siloH, 12)
      : new THREE.CylinderGeometry(1, 1.2, siloH, 8);
    const siloMat = new THREE.MeshStandardMaterial({
      color: isSilo ? 0xb0b0b0 : 0x5a5a5a,
      roughness: 0.8,
      metalness: isSilo ? 0.3 : 0.5,
    });
    const silo = new THREE.Mesh(siloGeo, siloMat);
    silo.position.set(sx, 0.15 + siloH / 2, sz);
    silo.castShadow = true;
    group.add(silo);

    // Dome on silos
    if (isSilo) {
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(2, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
        siloMat,
      );
      dome.position.set(sx, 0.15 + siloH, sz);
      group.add(dome);
    }

    const rbS = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(sx, 0.15 + siloH / 2, sz),
    );
    const cS = world.createCollider(
      RAPIER.ColliderDesc.cylinder(siloH / 2, isSilo ? 2 : 1.2),
      rbS,
    );
    tagCollider(cS.handle, 'building');
    colliders.push(cS);
  }

  return { group, colliders };
}

// ============================================================================
// Waterfront: warehouse-converted lofts, restaurants with awnings, boardwalk
// ============================================================================
function waterfrontLoft(world: RAPIER.World, lot: Lot, rng: () => number): BuildingResult {
  const group = new THREE.Group();
  const colliders: RAPIER.Collider[] = [];
  const w = lot.w * 0.85;
  const d = lot.d * 0.75;
  const h = rngRange(rng, 10, 25);
  const palette = [0xb8a890, 0x9a8a7a, 0xc8b8a0, 0x8a8a90];
  const col = palette[Math.floor(rng() * palette.length)];

  // Free space between the building face and the lot edge (front/back).
  const margin = (lot.d - d) / 2;
  const frontZ = lot.z + d / 2; // +Z face = "street/boardwalk" side

  // ---- Main loft block ----
  const box = facadeBox('loft', w, h, d, new THREE.Color(col));
  box.position.set(lot.x, 0.15 + h / 2, lot.z);
  box.castShadow = true;
  box.receiveShadow = true;
  group.add(box);

  // ---- Dark steel corner columns (industrial-conversion look) ----
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x2c2c32, roughness: 0.6, metalness: 0.5 });
  const colGeo = new THREE.BoxGeometry(0.5, h, 0.3);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const pilaster = new THREE.Mesh(colGeo, steelMat);
      pilaster.position.set(lot.x + sx * (w / 2 - 0.25), 0.15 + h / 2, lot.z + sz * (d / 2 + 0.1));
      group.add(pilaster);
    }
  }

  // ---- Roof slab (slight overhang) + optional rooftop water tank ----
  const roofSlab = new THREE.Mesh(
    new THREE.BoxGeometry(w + 0.4, 0.4, d + 0.4),
    new THREE.MeshStandardMaterial({ color: 0x4a4a50, roughness: 0.8 }),
  );
  roofSlab.position.set(lot.x, 0.15 + h + 0.2, lot.z);
  roofSlab.castShadow = true;
  group.add(roofSlab);

  if (rng() < 0.55) {
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x6a4a2a, roughness: 0.9 });
    const stand = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.2, 1.6), steelMat);
    stand.position.set(lot.x - w * 0.2, 0.15 + h + 0.4 + 0.6, lot.z + d * 0.15);
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 2.4, 12), woodMat);
    tank.position.set(stand.position.x, stand.position.y + 0.6 + 1.2, stand.position.z);
    tank.castShadow = true;
    group.add(stand, tank);
  }

  // ---- Ground-floor restaurant: door, awning, neon sign ----
  const door = new THREE.Mesh(
    new THREE.BoxGeometry(1.4, 2.4, 0.1),
    new THREE.MeshStandardMaterial({ color: 0x2a1c14, roughness: 0.7 }),
  );
  door.position.set(lot.x, 0.15 + 1.2, frontZ + 0.06);
  group.add(door);

  const awningColors = [0xb03030, 0x2a7a7a, 0xc8a030, 0x3a5a9a];
  const awning = new THREE.Mesh(
    new THREE.BoxGeometry(w * 0.6, 0.1, 1.8),
    new THREE.MeshStandardMaterial({ color: awningColors[Math.floor(rng() * awningColors.length)], roughness: 0.9 }),
  );
  awning.position.set(lot.x, 3.4, frontZ + 0.8);
  awning.rotation.x = 0.35; // outer edge dips down
  awning.castShadow = true;
  group.add(awning);

  const neonColors = [0xff4080, 0x40d0ff, 0xffd040, 0x60ff90];
  const neonColor = neonColors[Math.floor(rng() * neonColors.length)];
  const sign = new THREE.Mesh(
    new THREE.BoxGeometry(w * 0.35, 0.7, 0.1),
    new THREE.MeshStandardMaterial({ color: 0x111111, emissive: neonColor, emissiveIntensity: 1.2 }),
  );
  sign.position.set(lot.x, 4.5, frontZ + 0.08);
  group.add(sign);

  // ---- Boardwalk in front (visual only: no collider, 4 cm above the sidewalk) ----
  const boardDepth = Math.min(2.5, margin - 0.2);
  if (boardDepth > 1.0) {
    const boardwalk = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.9, 0.04, boardDepth),
      new THREE.MeshStandardMaterial({ color: 0x7a5a38, roughness: 0.95 }),
    );
    boardwalk.position.set(lot.x, 0.17, frontZ + boardDepth / 2 + 0.05);
    boardwalk.receiveShadow = true;
    group.add(boardwalk);
  }

  // ---- Outdoor seating with umbrellas (visual only), if the lot has room ----
  if (margin >= 3.4) {
    const tableMat = new THREE.MeshStandardMaterial({ color: 0xe8e0d0, roughness: 0.6 });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x555555, roughness: 0.5, metalness: 0.5 });
    const umbrellaColors = [0xd04040, 0xf0d060, 0x40a0c0, 0xf0f0f0];
    const tableCount = 2 + Math.floor(rng() * 3);
    const tz = frontZ + 1.9;
    for (let i = 0; i < tableCount; i++) {
      const tx = lot.x + (i - (tableCount - 1) / 2) * 3.2;
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.05, 12), tableMat);
      top.position.set(tx, 0.15 + 0.75, tz);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.75, 6), poleMat);
      leg.position.set(tx, 0.15 + 0.375, tz);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.2, 6), poleMat);
      pole.position.set(tx, 0.15 + 1.1, tz);
      const umbrella = new THREE.Mesh(
        new THREE.ConeGeometry(1.2, 0.5, 8),
        new THREE.MeshStandardMaterial({
          color: umbrellaColors[Math.floor(rng() * umbrellaColors.length)],
          roughness: 0.9,
        }),
      );
      umbrella.position.set(tx, 0.15 + 2.45, tz);
      umbrella.castShadow = true;
      group.add(top, leg, pole, umbrella);
    }
  }

  // ---- Collider (one cuboid, same pattern as the other districts) ----
  const rb = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(lot.x, 0.15 + h / 2, lot.z),
  );
  const c = world.createCollider(
    RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setFriction(0.6),
    rb,
  );
  tagCollider(c.handle, 'building');
  colliders.push(c);

  return { group, colliders };
}