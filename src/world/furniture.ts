// Instanced street furniture, trees, parked cars, fences, guardrails. Placed by
// seeded per-district rules, one InstancedMesh per prop kind, plus one static
// collider per prop (cheap — trivially rejected by Rapier's broadphase).
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { mulberry32, deriveSeed, rngInt, } from '../core/rng';
import { tagCollider } from '../systems/physics-events';
import type { CityData, } from './types';
import { barkTexture, canopyTexture, glowSprite, tireTexture } from './textures';

export interface FurnitureHandle {
  group: THREE.Group;
  update(dt: number, cameraPos: THREE.Vector3): void;
}

interface Placed {
  x: number; z: number; rot: number; s: number;
}

export function buildFurniture(
  scene: THREE.Scene,
  world: RAPIER.World,
  city: CityData,
  seed: number,
): FurnitureHandle {
  const group = new THREE.Group();
  scene.add(group);

  const rng = mulberry32(deriveSeed(seed, 'furniture'));

  // ---------- Lamps ----------
  const lampRng = mulberry32(deriveSeed(seed, 'furniture-lamps'));
  const lampPositions = placeAlongRoads(city, lampRng, 'street', 22);
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.1, 5, 6);
  poleGeo.translate(0, 2.5, 0);
  const lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x2a2a30, roughness: 0.7 });
  const lampPole = new THREE.InstancedMesh(poleGeo, lampPoleMat, lampPositions.length);
  lampPole.castShadow = true;

  const headGeo = new THREE.BoxGeometry(0.5, 0.18, 0.9);
  headGeo.translate(0, 5.0, 0.32);
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfff0c0,
    emissive: 0xffddaa,
    emissiveIntensity: 1.4,
    roughness: 0.4,
  });
  const lampHead = new THREE.InstancedMesh(headGeo, headMat, lampPositions.length);

  // Glow sprite billboard for each lamp (fades in at night — Phase 3 hook).
  const glowMat = new THREE.SpriteMaterial({
    map: glowSprite(),
    color: 0xffe0a0,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.8,
  });
  const lampGlows: THREE.Sprite[] = [];

  const dummy = new THREE.Object3D();
  lampPositions.forEach((p, i) => {
    dummy.position.set(p.x, 0.15, p.z);
    dummy.rotation.set(0, p.rot, 0);
    dummy.scale.setScalar(p.s);
    dummy.updateMatrix();
    lampPole.setMatrixAt(i, dummy.matrix);
    lampHead.setMatrixAt(i, dummy.matrix);

    // Sprite under the head
    const sprite = new THREE.Sprite(glowMat);
    sprite.position.set(p.x, 0.15 + 5.0 * p.s, p.z);
    sprite.scale.set(1.6, 1.6, 1.6);
    sprite.userData.baseScale = 1.6;
    sprite.userData.phase = rng() * Math.PI * 2;
    lampGlows.push(sprite);
    group.add(sprite);

    // Static cylinder collider for the pole.
    const rb = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(p.x, 2.5, p.z),
    );
    const col = world.createCollider(RAPIER.ColliderDesc.cylinder(2.5, 0.1), rb);
    tagCollider(col.handle, 'prop');
  });
  lampPole.instanceMatrix.needsUpdate = true;
  lampHead.instanceMatrix.needsUpdate = true;
  group.add(lampPole, lampHead);

  // ---------- Trees (3 types) ----------
  const treeRng = mulberry32(deriveSeed(seed, 'furniture-trees'));
  const treeSpots = placeInParksAndSidewalks(city, treeRng, 0.6);

  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.32, 2.4, 6);
  trunkGeo.translate(0, 1.2, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ map: barkTexture(), roughness: 1 });
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length);
  trunkMesh.castShadow = true;

  const canopyGeoA = new THREE.IcosahedronGeometry(1.7, 1);
  const canopyGeoB = new THREE.ConeGeometry(1.6, 3.6, 7);
  canopyGeoB.translate(0, 3.4, 0);
  const canopyGeoPalm = new THREE.ConeGeometry(1.2, 0.6, 8);
  canopyGeoPalm.translate(0, 5.2, 0);

  const canopyMat = new THREE.MeshStandardMaterial({
    map: canopyTexture(),
    roughness: 1,
    vertexColors: false,
  });
  const palmTrunkGeo = new THREE.CylinderGeometry(0.16, 0.26, 6.5, 6);
  palmTrunkGeo.translate(0, 3.25, 0);

  const decido: Placed[] = [];
  const conifer: Placed[] = [];
  const palms: Placed[] = [];
  for (const spot of treeSpots) {
    const kind = rng();
    if (kind < 0.6) decido.push(spot);
    else if (kind < 0.9) conifer.push(spot);
    else palms.push(spot);
  }
  // Deciduous trunks + canopies
  const decTrunk = new THREE.InstancedMesh(trunkGeo, trunkMat, decido.length);
  const decCanopy = new THREE.InstancedMesh(canopyGeoA, canopyMat, decido.length);
  decTrunk.castShadow = true;
  decCanopy.castShadow = true;
  decido.forEach((s, i) => {
    dummy.position.set(s.x, 0.15, s.z);
    dummy.rotation.set(0, s.rot, 0);
    dummy.scale.set(s.s, s.s, s.s);
    dummy.updateMatrix();
    decTrunk.setMatrixAt(i, dummy.matrix);
    const canopyMat4 = new THREE.Matrix4()
      .makeTranslation(0, 3.4 * s.s, 0)
      .multiply(dummy.matrix);
    decCanopy.setMatrixAt(i, canopyMat4);
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(s.x, 1.2 * s.s, s.z));
    const col = world.createCollider(RAPIER.ColliderDesc.cylinder(1.2 * s.s, 0.28 * s.s), rb);
    tagCollider(col.handle, 'prop');
  });
  decTrunk.instanceMatrix.needsUpdate = true;
  decCanopy.instanceMatrix.needsUpdate = true;
  group.add(decTrunk, decCanopy);

  // Conifers
  const conTrunk = new THREE.InstancedMesh(trunkGeo, trunkMat, conifer.length);
  const conCanopy = new THREE.InstancedMesh(canopyGeoB, canopyMat, conifer.length);
  conTrunk.castShadow = true;
  conCanopy.castShadow = true;
  conifer.forEach((s, i) => {
    dummy.position.set(s.x, 0.15, s.z);
    dummy.rotation.set(0, s.rot, 0);
    dummy.scale.set(s.s, s.s, s.s);
    dummy.updateMatrix();
    conTrunk.setMatrixAt(i, dummy.matrix);
    conCanopy.setMatrixAt(i, dummy.matrix);
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(s.x, 1.2 * s.s, s.z));
    const col = world.createCollider(RAPIER.ColliderDesc.cylinder(1.2 * s.s, 0.28 * s.s), rb);
    tagCollider(col.handle, 'prop');
  });
  conTrunk.instanceMatrix.needsUpdate = true;
  conCanopy.instanceMatrix.needsUpdate = true;
  group.add(conTrunk, conCanopy);

  // Palms
  const palmTrunkMat = new THREE.MeshStandardMaterial({ map: barkTexture(), roughness: 1, color: 0xb09070 });
  const palmTrunkMesh = new THREE.InstancedMesh(palmTrunkGeo, palmTrunkMat, palms.length);
  const palmCanopyMesh = new THREE.InstancedMesh(canopyGeoPalm, canopyMat, palms.length);
  palms.forEach((s, i) => {
    dummy.position.set(s.x, 0.15, s.z);
    dummy.rotation.set(0, s.rot, 0);
    dummy.scale.set(s.s, s.s, s.s);
    dummy.updateMatrix();
    palmTrunkMesh.setMatrixAt(i, dummy.matrix);
    const canopyM4 = new THREE.Matrix4()
      .makeTranslation(0, 5.2 * s.s, 0)
      .multiply(dummy.matrix);
    palmCanopyMesh.setMatrixAt(i, canopyM4);
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(s.x, 3.2 * s.s, s.z));
    const col = world.createCollider(RAPIER.ColliderDesc.cylinder(3.2 * s.s, 0.22 * s.s), rb);
    tagCollider(col.handle, 'prop');
  });
  palmTrunkMesh.instanceMatrix.needsUpdate = true;
  palmCanopyMesh.instanceMatrix.needsUpdate = true;
  group.add(palmTrunkMesh, palmCanopyMesh);

  // ---------- Hydrants ----------
  const hydRng = mulberry32(deriveSeed(seed, 'furniture-hydrants'));
  const hydPositions = placeAlongRoads(city, hydRng, 'street', 40);
  const hydGeo = new THREE.CylinderGeometry(0.14, 0.18, 0.7, 8);
  hydGeo.translate(0, 0.35, 0);
  const hydMat = new THREE.MeshStandardMaterial({ color: 0xcc2222, roughness: 0.6 });
  const hydMesh = new THREE.InstancedMesh(hydGeo, hydMat, hydPositions.length);
  hydMesh.castShadow = true;
  hydPositions.forEach((p, i) => {
    dummy.position.set(p.x, 0.15, p.z);
    dummy.rotation.set(0, p.rot, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    hydMesh.setMatrixAt(i, dummy.matrix);
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(p.x, 0.5, p.z));
    const col = world.createCollider(RAPIER.ColliderDesc.cylinder(0.35, 0.18), rb);
    tagCollider(col.handle, 'prop');
  });
  hydMesh.instanceMatrix.needsUpdate = true;
  group.add(hydMesh);

  // ---------- Mailboxes ----------
  const mailRng = mulberry32(deriveSeed(seed, 'furniture-mailboxes'));
  const mailPositions = placeAlongRoads(city, mailRng, 'street', 55);
  const mailGeo = new THREE.BoxGeometry(0.4, 0.5, 0.35);
  mailGeo.translate(0, 1.0, 0);
  const mailMat = new THREE.MeshStandardMaterial({ color: 0x2b3f55, roughness: 0.5, metalness: 0.4 });
  const mailMesh = new THREE.InstancedMesh(mailGeo, mailMat, mailPositions.length);
  mailMesh.castShadow = true;
  mailPositions.forEach((p, i) => {
    dummy.position.set(p.x, 0.15, p.z);
    dummy.rotation.set(0, p.rot, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mailMesh.setMatrixAt(i, dummy.matrix);
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(p.x, 0.9, p.z));
    const col = world.createCollider(RAPIER.ColliderDesc.cuboid(0.2, 0.3, 0.18), rb);
    tagCollider(col.handle, 'prop');
  });
  mailMesh.instanceMatrix.needsUpdate = true;
  group.add(mailMesh);

  // ---------- Bins ----------
  const binRng = mulberry32(deriveSeed(seed, 'furniture-bins'));
  const binPositions = placeAlongRoads(city, binRng, 'street', 30);
  const binGeo = new THREE.CylinderGeometry(0.32, 0.28, 0.9, 10);
  binGeo.translate(0, 0.45, 0);
  const binMat = new THREE.MeshStandardMaterial({ color: 0x2f3a2f, roughness: 0.8 });
  const binMesh = new THREE.InstancedMesh(binGeo, binMat, binPositions.length);
  binMesh.castShadow = true;
  binPositions.forEach((p, i) => {
    dummy.position.set(p.x, 0.15, p.z);
    dummy.rotation.set(0, p.rot, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    binMesh.setMatrixAt(i, dummy.matrix);
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(p.x, 0.6, p.z));
    const col = world.createCollider(RAPIER.ColliderDesc.cylinder(0.45, 0.3), rb);
    tagCollider(col.handle, 'prop');
  });
  binMesh.instanceMatrix.needsUpdate = true;
  group.add(binMesh);

  // ---------- Benches ----------
  const benchRng = mulberry32(deriveSeed(seed, 'furniture-benches'));
  const benchPositions = placeInParksAndSidewalks(city, benchRng, 0.15);
  const benchSeatGeo = new THREE.BoxGeometry(1.8, 0.1, 0.5);
  benchSeatGeo.translate(0, 0.5, 0);
  const benchLegGeo = new THREE.BoxGeometry(0.1, 0.5, 0.4);
  const benchMat = new THREE.MeshStandardMaterial({ color: 0x5a4030, roughness: 0.8 });
  const benchSeat = new THREE.InstancedMesh(benchSeatGeo, benchMat, benchPositions.length);
  const benchLegs = new THREE.InstancedMesh(benchLegGeo, benchMat, benchPositions.length * 2);
  benchSeat.castShadow = true;
  benchLegs.castShadow = true;
  benchPositions.forEach((p, i) => {
    dummy.position.set(p.x, 0.15, p.z);
    dummy.rotation.set(0, p.rot, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    benchSeat.setMatrixAt(i, dummy.matrix);
    const m1 = new THREE.Matrix4().makeTranslation(-0.6, 0.25, 0).multiply(dummy.matrix);
    const m2 = new THREE.Matrix4().makeTranslation(0.6, 0.25, 0).multiply(dummy.matrix);
    benchLegs.setMatrixAt(i * 2, m1);
    benchLegs.setMatrixAt(i * 2 + 1, m2);
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(p.x, 0.4, p.z));
    const col = world.createCollider(RAPIER.ColliderDesc.cuboid(0.9, 0.2, 0.3), rb);
    tagCollider(col.handle, 'prop');
  });
  benchSeat.instanceMatrix.needsUpdate = true;
  benchLegs.instanceMatrix.needsUpdate = true;
  group.add(benchSeat, benchLegs);

  // ---------- Bollards (downtown / plaza only) ----------
  const bollRng = mulberry32(deriveSeed(seed, 'furniture-bollards'));
  const bollPositions = placeAlongRoads(city, bollRng, 'street', 60, (x, z) =>
    city.districtAt(x, z) === 'downtown',
  );
  const bollGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.9, 8);
  bollGeo.translate(0, 0.45, 0);
  const bollMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.4, metalness: 0.6 });
  const bollMesh = new THREE.InstancedMesh(bollGeo, bollMat, bollPositions.length);
  bollMesh.castShadow = true;
  bollPositions.forEach((p, i) => {
    dummy.position.set(p.x, 0.15, p.z);
    dummy.rotation.set(0, p.rot, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bollMesh.setMatrixAt(i, dummy.matrix);
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(p.x, 0.6, p.z));
    const col = world.createCollider(RAPIER.ColliderDesc.cylinder(0.45, 0.12), rb);
    tagCollider(col.handle, 'prop');
  });
  bollMesh.instanceMatrix.needsUpdate = true;
  group.add(bollMesh);

  // ---------- Traffic lights + stop signs at nodes ----------
  buildSignals(city, world, group);

  // ---------- Parked cars ----------
  const parkedRng = mulberry32(deriveSeed(seed, 'furniture-parked'));
  buildParkedCars(city, world, group, parkedRng);

  // ---------- Guardrails along highways ----------
  buildGuardrails(city, world, group);

  // ---------- Chain-link fence around industrial edges ----------
  buildIndustrialFences(city, world, group);

  // ---------- Glow fade update ----------
  let pulse = 0;
  function update(dt: number, cameraPos: THREE.Vector3): void {
    pulse += dt;
    // Cheap LOD for the glow sprites: fade with distance so far ones don't
    // accumulate additive brightness.
    for (const s of lampGlows) {
      const dx = s.position.x - cameraPos.x;
      const dz = s.position.z - cameraPos.z;
      const d2 = dx * dx + dz * dz;
      const fade = Math.max(0, Math.min(1, 1 - (Math.sqrt(d2) - 60) / 80));
      s.material.opacity = 0.8 * fade;
      const sc = 1.6 * (0.92 + 0.08 * Math.sin(pulse * 2 + s.userData.phase));
      s.scale.set(sc, sc, sc);
    }
  }

  return { group, update };
}

// ============================================================================
// Helpers
// ============================================================================

function placeAlongRoads(
  city: CityData,
  rng: () => number,
  kind: 'street' | 'avenue' | 'highway',
  minSpacing: number,
  filter?: (x: number, z: number) => boolean,
): Placed[] {
  const out: Placed[] = [];
  const edges = city.roads.edges.filter((e) => e.kind === kind);
  for (const e of edges) {
    const a = city.roads.nodes[e.a];
    const b = city.roads.nodes[e.b];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const step = Math.max(minSpacing, len / Math.ceil(len / minSpacing));
    const dx = (b.x - a.x) / len;
    const dz = (b.z - a.z) / len;
    const nx = -dz;
    const nz = dx;
    for (let t = minSpacing; t < len - minSpacing; t += step) {
      const x = a.x + dx * t;
      const z = a.z + dz * t;
      if (filter && !filter(x, z)) continue;
      // Alternate sides
      const side = rng() < 0.5 ? 1 : -1;
      const off = e.width / 2 + 0.6;
      out.push({
        x: x + nx * off * side,
        z: z + nz * off * side,
        rot: Math.atan2(nx * side, nz * side),
        s: 0.9 + rng() * 0.25,
      });
    }
  }
  return out;
}

function placeInParksAndSidewalks(
  city: CityData,
  rng: () => number,
  density: number,
): Placed[] {
  const out: Placed[] = [];
  for (const lot of city.lots) {
    const d = lot.district;
    if (d === 'park') {
      const n = Math.floor(density * 8);
      for (let i = 0; i < n; i++) {
        const x = lot.x + (rng() - 0.5) * (lot.w - 4);
        const z = lot.z + (rng() - 0.5) * (lot.d - 4);
        out.push({ x, z, rot: rng() * Math.PI * 2, s: 0.8 + rng() * 0.6 });
      }
    } else if (d === 'residential' && rng() < density * 0.6) {
      const x = lot.x + (rng() - 0.5) * lot.w;
      const z = lot.z + (rng() - 0.5) * lot.d;
      out.push({ x, z, rot: rng() * Math.PI * 2, s: 0.9 + rng() * 0.3 });
    } else if (d === 'commercial' && rng() < density * 0.3) {
      const edge = rngInt(rng, 0, 4);
      const w2 = lot.w / 2 - 1.5;
      const d2 = lot.d / 2 - 1.5;
      let x = lot.x;
      let z = lot.z;
      if (edge === 0) z -= d2;
      else if (edge === 1) z += d2;
      else if (edge === 2) x -= w2;
      else x += w2;
      out.push({ x, z, rot: rng() * Math.PI * 2, s: 0.9 });
    }
  }
  return out;
}

function buildSignals(city: CityData, world: RAPIER.World, group: THREE.Group): void {
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.1, 4.5, 6);
  poleGeo.translate(0, 2.25, 0);
  const armGeo = new THREE.BoxGeometry(3, 0.12, 0.12);
  armGeo.translate(1.5, 4.4, 0);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.6, metalness: 0.4 });
  const signalBodyGeo = new THREE.BoxGeometry(0.35, 1.1, 0.35);
  signalBodyGeo.translate(3.0, 4.0, 0);
  const signalMat = new THREE.MeshStandardMaterial({ color: 0x111111 });
  const lensGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.05, 8);
  lensGeo.rotateZ(Math.PI / 2);
  const redMat = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff2200, emissiveIntensity: 1.2 });
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0x332a00, emissive: 0xffcc00, emissiveIntensity: 0.3 });
  const greenMat = new THREE.MeshStandardMaterial({ color: 0x003300, emissive: 0x00ff44, emissiveIntensity: 0.3 });

  const nodes = city.roads.nodes.filter((n) => n.signalized);
  for (const n of nodes) {
    // 4 posts at corners
    for (let corner = 0; corner < 4; corner++) {
      const ang = corner * Math.PI / 2;
      const cx = n.x + Math.cos(ang) * 6;
      const cz = n.z + Math.sin(ang) * 6;
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(cx, 0, cz);
      pole.rotation.y = ang + Math.PI / 2;
      pole.castShadow = true;
      const arm = new THREE.Mesh(armGeo, poleMat);
      arm.position.copy(pole.position);
      arm.rotation.copy(pole.rotation);
      const body = new THREE.Mesh(signalBodyGeo, signalMat);
      body.position.copy(pole.position);
      body.rotation.copy(pole.rotation);
      group.add(pole, arm, body);
      // Lenses: red at top
      for (let l = 0; l < 3; l++) {
        const m = l === 0 ? redMat : l === 1 ? yellowMat : greenMat;
        const lens = new THREE.Mesh(lensGeo, m);
        const local = new THREE.Vector3(3.0 + 0.18, 4.35 - l * 0.35, 0);
        const world3 = local.clone().applyEuler(pole.rotation).add(pole.position);
        lens.position.copy(world3);
        lens.rotation.copy(pole.rotation);
        group.add(lens);
      }
      const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(cx, 2.25, cz));
      const col = world.createCollider(RAPIER.ColliderDesc.cylinder(2.25, 0.1), rb);
      tagCollider(col.handle, 'prop');
    }
  }

  // Stop signs at unsignalized T-junctions / dead ends
  const stopNodes = city.roads.nodes.filter((n) => !n.signalized && n.edges.length <= 2);
  const signGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.06, 8);
  signGeo.rotateX(Math.PI / 2);
  const signMat = new THREE.MeshStandardMaterial({ color: 0xcc2222, roughness: 0.5 });
  for (const n of stopNodes) {
    const sign = new THREE.Mesh(signGeo, signMat);
    sign.position.set(n.x + 5, 2.2, n.z + 5);
    sign.castShadow = true;
    group.add(sign);
  }
}

function buildParkedCars(
  city: CityData,
  world: RAPIER.World,
  group: THREE.Group,
  rng: () => number,
): void {
  const bodyGeo = new THREE.BoxGeometry(1.85, 0.9, 4.3);
  bodyGeo.translate(0, 0.55, 0);
  const cabinGeo = new THREE.BoxGeometry(1.55, 0.6, 2.0);
  cabinGeo.translate(0, 1.3, 0.1);
  const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.28, 10);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelMat = new THREE.MeshStandardMaterial({ map: tireTexture(), color: 0x151515 });

  const colours = [
    0x8a3a3a, 0x3a5a8a, 0x3a8a4a, 0x8a8a3a, 0x6a6a6a, 0xcfcfcf,
    0x2a2a2a, 0xa05555, 0x5588a0, 0xb0b090,
  ];

  const edges = city.roads.edges.filter((e) => e.kind === 'street' || e.kind === 'avenue');
  for (const e of edges) {
    const a = city.roads.nodes[e.a];
    const b = city.roads.nodes[e.b];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const dx = (b.x - a.x) / len;
    const dz = (b.z - a.z) / len;
    const nx = -dz;
    const nz = dx;
    // 6 parked cars per road max
    const n = Math.min(6, Math.floor(len / 12));
    for (let i = 0; i < n; i++) {
      if (rng() < 0.4) continue;
      const t = 8 + i * (len - 16) / Math.max(1, n - 1);
      if (t < 4 || t > len - 4) continue;
      const side = rng() < 0.5 ? 1 : -1;
      const off = e.width / 2 - 1.1;
      const x = a.x + dx * t + nx * off * side;
      const z = a.z + dz * t + nz * off * side;
      const rot = Math.atan2(dx, dz) + (side > 0 ? 0 : Math.PI);
      const col = colours[Math.floor(rng() * colours.length)];
      const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.5, metalness: 0.3 });

      const body = new THREE.Mesh(bodyGeo, mat);
      body.position.set(x, 0.15, z);
      body.rotation.y = rot;
      body.castShadow = true;
      const cabin = new THREE.Mesh(cabinGeo, new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.3 }));
      cabin.position.copy(body.position);
      cabin.rotation.copy(body.rotation);
      cabin.castShadow = true;
      group.add(body, cabin);

      // Wheels (visual only)
      for (let w = 0; w < 4; w++) {
        const wx = (w % 2 ? 0.85 : -0.85);
        const wz = (w < 2 ? 1.3 : -1.3);
        const wm = new THREE.Mesh(wheelGeo, wheelMat);
        const lv = new THREE.Vector3(wx, 0.35, wz).applyEuler(new THREE.Euler(0, rot, 0));
        wm.position.set(x + lv.x, 0.5, z + lv.z);
        wm.rotation.y = rot;
        group.add(wm);
      }

      // Static collider — heavy prop so impacts feel solid
      const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, 0.7, z));
      const c = world.createCollider(RAPIER.ColliderDesc.cuboid(0.93, 0.45, 2.15), rb);
      tagCollider(c.handle, 'parked');
    }
  }
}

function buildGuardrails(city: CityData, world: RAPIER.World, group: THREE.Group): void {
  const postGeo = new THREE.BoxGeometry(0.1, 0.7, 0.1);
  postGeo.translate(0, 0.35, 0);
  const railGeo = new THREE.BoxGeometry(4, 0.18, 0.12);
  const mat = new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.4, metalness: 0.6 });
  const edges = city.roads.edges.filter((e) => e.kind === 'highway');
  for (const e of edges) {
    const a = city.roads.nodes[e.a];
    const b = city.roads.nodes[e.b];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const dx = (b.x - a.x) / len;
    const dz = (b.z - a.z) / len;
    const nx = -dz;
    const nz = dx;
    const rot = Math.atan2(dx, dz);
    const off = e.width / 2 + 0.4;
    for (let side = -1; side <= 1; side += 2) {
      for (let t = 4; t < len - 4; t += 4) {
        const x = a.x + dx * t + nx * off * side;
        const z = a.z + dz * t + nz * off * side;
        const post = new THREE.Mesh(postGeo, mat);
        post.position.set(x, 0, z);
        post.rotation.y = rot;
        group.add(post);
        const rail = new THREE.Mesh(railGeo, mat);
        const railX = x + dx * 2;
        const railZ = z + dz * 2;
        rail.position.set(railX, 0.6, railZ);
        rail.rotation.y = rot;
        group.add(rail);
      }
      // Continuous collider per edge side
      const midX = (a.x + b.x) / 2 + nx * off * side;
      const midZ = (a.z + b.z) / 2 + nz * off * side;
      const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(midX, 0.35, midZ));
      const col = world.createCollider(
        RAPIER.ColliderDesc.cuboid(0.1, 0.35, len / 2).setRotation(
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rot, 0)),
        ),
        rb,
      );
      tagCollider(col.handle, 'prop');
    }
  }
}

function buildIndustrialFences(city: CityData, world: RAPIER.World, group: THREE.Group): void {
  const mat = new THREE.MeshStandardMaterial({
    color: 0x666666, transparent: true, opacity: 0.6, roughness: 0.5, side: THREE.DoubleSide,
  });
  const geo = new THREE.PlaneGeometry(8, 2.5);
  for (const lot of city.lots) {
    if (lot.district !== 'industrial') continue;
    // 4 sides
    for (let side = 0; side < 4; side++) {
      const angle = side * Math.PI / 2;
      const w = side % 2 === 0 ? lot.w : lot.d;
      const nSegs = Math.max(1, Math.floor(w / 8));
      for (let i = 0; i < nSegs; i++) {
        const t = (i + 0.5) / nSegs - 0.5;
        const off = (side % 2 === 0 ? lot.d / 2 : lot.w / 2) + 0.2;
        const x = lot.x + Math.cos(angle) * off + (side % 2 === 0 ? t * lot.w : 0);
        const z = lot.z + Math.sin(angle) * off + (side % 2 === 0 ? 0 : t * lot.d);
        const fence = new THREE.Mesh(geo, mat);
        fence.position.set(x, 1.25, z);
        fence.rotation.y = angle;
        group.add(fence);
        const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, 1.25, z));
        const col = world.createCollider(RAPIER.ColliderDesc.cuboid(4, 1.25, 0.05), rb);
        col.setRotation(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, angle, 0)));
        tagCollider(col.handle, 'prop');
      }
    }
  }
}