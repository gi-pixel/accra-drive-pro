// Landmarks — one builder per landmark. Each returns a THREE.Group and creates
// its own colliders. Landmarks also appear in `city.landmarks` (from worldgen).
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { mulberry32, deriveSeed } from '../core/rng';
import { tagCollider } from '../systems/physics-events';
import type { CityData, Landmark } from './types';

export interface LandmarksHandle {
  group: THREE.Group;
  update(dt: number, cameraPos: THREE.Vector3): void;
}

export function buildLandmarks(
  scene: THREE.Scene,
  world: RAPIER.World,
  city: CityData,
  seed: number,
): LandmarksHandle {
  const group = new THREE.Group();
  scene.add(group);

  const rng = mulberry32(deriveSeed(seed, 'landmarks'));
  const animatedParts: { obj: THREE.Object3D; type: 'rotate' | 'bob'; speed: number; phase: number }[] = [];

  for (const lm of city.landmarks) {
    switch (lm.id) {
      case 'central-tower':
        group.add(buildCentralTower(world, lm));
        break;
      case 'clock-tower':
        group.add(buildClockTower(world, lm));
        break;
      case 'stadium':
        group.add(buildStadium(world, lm));
        break;
      case 'ferris-wheel':
        group.add(buildFerrisWheel(world, lm, animatedParts));
        break;
      case 'suspension-bridge':
        // Rendered by water.ts; skip here
        break;
      case 'stunt-park':
        group.add(buildStuntPark(world, lm));
        break;
      case 'central-park':
        group.add(buildCentralPark(world, lm, city, rng));
        break;
      case 'tunnel':
        group.add(buildTunnel(world, lm));
        break;
      case 'lighthouse':
        group.add(buildLighthouse(world, lm, animatedParts));
        break;
      default:
        break;
    }
  }

  let t = 0;
  function update(dt: number, _cameraPos: THREE.Vector3): void {
    t += dt;
    for (const p of animatedParts) {
      if (p.type === 'rotate') {
        p.obj.rotation.y = t * p.speed + p.phase;
      } else if (p.type === 'bob') {
        p.obj.position.y += Math.sin(t * p.speed + p.phase) * dt * 0.1;
      }
    }
  }

  return { group, update };
}

// ============================================================================
// Builders
// ============================================================================

function buildCentralTower(world: RAPIER.World, lm: Landmark): THREE.Group {
  const g = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x7a8a9a, roughness: 0.4, metalness: 0.6 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x3a4a5a, roughness: 0.15, metalness: 0.7 });
  let y = 0.15;
  const tiers = [
    { w: 30, h: 60 },
    { w: 22, h: 40 },
    { w: 14, h: 30 },
    { w: 8, h: 20 },
  ];
  for (const tier of tiers) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(tier.w, tier.h, tier.w), glassMat);
    box.position.set(lm.x, y + tier.h / 2, lm.z);
    box.castShadow = true;
    box.receiveShadow = true;
    g.add(box);
    y += tier.h;
    // Steel banding
    const band = new THREE.Mesh(new THREE.BoxGeometry(tier.w + 0.4, 0.4, tier.w + 0.4), steelMat);
    band.position.set(lm.x, y, lm.z);
    g.add(band);
    // Collider per tier
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(lm.x, y - tier.h / 2, lm.z));
    const col = world.createCollider(RAPIER.ColliderDesc.cuboid(tier.w / 2, tier.h / 2, tier.w / 2), rb);
    tagCollider(col.handle, 'building');
  }
  // Spire
  const spire = new THREE.Mesh(new THREE.ConeGeometry(3, 30, 4), steelMat);
  spire.position.set(lm.x, y + 15, lm.z);
  spire.castShadow = true;
  g.add(spire);
  // Beacon
  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.6, 8, 8),
    new THREE.MeshStandardMaterial({ color: 0xff0000, emissive: 0xff0000, emissiveIntensity: 2 }),
  );
  beacon.position.set(lm.x, y + 32, lm.z);
  g.add(beacon);
  return g;
}

function buildClockTower(world: RAPIER.World, lm: Landmark): THREE.Group {
  const g = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xc4b8a0, roughness: 0.85 });
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(4, 5, 22, 8), stoneMat);
  tower.position.set(lm.x, 11, lm.z);
  tower.castShadow = true;
  g.add(tower);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(5.5, 6, 8), new THREE.MeshStandardMaterial({ color: 0x4a3a2a }));
  roof.position.set(lm.x, 25, lm.z);
  g.add(roof);
  // Clock face (hands animated by Phase 3's Time.hour feed)
  const faceMat = new THREE.MeshStandardMaterial({ color: 0xf0ead0, roughness: 0.4 });
  for (let i = 0; i < 4; i++) {
    const ang = i * Math.PI / 2;
    const face = new THREE.Mesh(new THREE.CircleGeometry(2, 16), faceMat);
    face.position.set(lm.x + Math.sin(ang) * 4.05, 18, lm.z + Math.cos(ang) * 4.05);
    face.rotation.y = ang;
    g.add(face);
  }
  const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(lm.x, 11, lm.z));
  const col = world.createCollider(RAPIER.ColliderDesc.cylinder(11, 5), rb);
  tagCollider(col.handle, 'building');
  return g;
}

function buildStadium(world: RAPIER.World, lm: Landmark): THREE.Group {
  const g = new THREE.Group();
  const bowlMat = new THREE.MeshStandardMaterial({ color: 0x8a8a92, roughness: 0.7 });
  const pitchMat = new THREE.MeshStandardMaterial({ color: 0x2a6a2a, roughness: 0.95 });
  const outerR = 70;
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(outerR, outerR, 12, 32, 1, true), bowlMat);
  bowl.material.side = THREE.DoubleSide;
  bowl.position.set(lm.x, 6, lm.z);
  g.add(bowl);
  // Pitch
  const pitch = new THREE.Mesh(new THREE.CircleGeometry(outerR - 10, 32), pitchMat);
  pitch.rotation.x = -Math.PI / 2;
  pitch.position.set(lm.x, 0.2, lm.z);
  pitch.receiveShadow = true;
  g.add(pitch);
  // Floodlight masts
  for (let i = 0; i < 4; i++) {
    const ang = i * Math.PI / 2 + Math.PI / 4;
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.4, 0.6, 30, 6),
      new THREE.MeshStandardMaterial({ color: 0xaaaaaa, roughness: 0.5, metalness: 0.6 }),
    );
    mast.position.set(lm.x + Math.cos(ang) * (outerR + 5), 15, lm.z + Math.sin(ang) * (outerR + 5));
    g.add(mast);
  }
  // Stadium ring collider (torus approximated by a tall cylinder without top/bottom collider)
  // Use a ring of box colliders around the perimeter so the player can enter the pitch
  const nCols = 24;
  for (let i = 0; i < nCols; i++) {
    const ang = (i / nCols) * Math.PI * 2;
    // Leave a gap for the entrance tunnel at ang = 0
    if (Math.abs(ang) < 0.2) continue;
    const cx = lm.x + Math.cos(ang) * outerR;
    const cz = lm.z + Math.sin(ang) * outerR;
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(cx, 6, cz));
    const col = world.createCollider(RAPIER.ColliderDesc.cuboid(3, 6, 2), rb);
    col.setRotation(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -ang, 0)));
    tagCollider(col.handle, 'building');
  }
  return g;
}

function buildFerrisWheel(world: RAPIER.World, lm: Landmark, anim: LandmarksHandle extends never ? never : { obj: THREE.Object3D; type: 'rotate' | 'bob'; speed: number; phase: number }[]): THREE.Group {
  const g = new THREE.Group();
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(lm.x, 18, lm.z);
  g.add(wheelGroup);

  const rimMat = new THREE.MeshStandardMaterial({ color: 0xaaaaaa, roughness: 0.4, metalness: 0.7 });
  const outerR = 16;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(outerR, 0.3, 8, 40), rimMat);
  rim.rotation.y = Math.PI / 2;
  wheelGroup.add(rim);
  const innerRim = new THREE.Mesh(new THREE.TorusGeometry(outerR * 0.7, 0.25, 8, 40), rimMat);
  innerRim.rotation.y = Math.PI / 2;
  wheelGroup.add(innerRim);

  // Spokes + gondolas
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, outerR * 2, 4), rimMat);
    spoke.rotation.z = Math.PI / 2;
    spoke.rotation.x = ang;
    wheelGroup.add(spoke);
    // Gondola
    const gond = new THREE.Mesh(
      new THREE.BoxGeometry(2, 2, 2.5),
      new THREE.MeshStandardMaterial({ color: 0xff8844, roughness: 0.5, emissive: 0xff6622, emissiveIntensity: 0.4 }),
    );
    gond.position.set(0, Math.cos(ang) * outerR, Math.sin(ang) * outerR);
    wheelGroup.add(gond);
  }
  // Tower
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 20, 0.5),
      rimMat,
    );
    leg.position.set(lm.x, 10, lm.z + side * 4);
    g.add(leg);
  }
  anim.push({ obj: wheelGroup, type: 'rotate', speed: 0.3, phase: 0 });

  // Static collider for the tower base
  const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(lm.x, 5, lm.z));
  const col = world.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 5, 4.5), rb);
  tagCollider(col.handle, 'building');
  return g;
}

function buildStuntPark(world: RAPIER.World, lm: Landmark): THREE.Group {
  const g = new THREE.Group();
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xaaaaaa, roughness: 0.9 });
  const base = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), concreteMat);
  base.rotation.x = -Math.PI / 2;
  base.position.set(lm.x, 0.16, lm.z);
  base.receiveShadow = true;
  g.add(base);

  // Ramps (checker pattern)
  const rampSpecs = [
    { w: 6, h: 2, d: 12, x: -20, z: 0, yaw: 0 },
    { w: 6, h: 3, d: 14, x: 20, z: 0, yaw: 0 },
    { w: 8, h: 1.5, d: 8, x: 0, z: -20, yaw: 0 },
    { w: 8, h: 2.5, d: 8, x: 0, z: 20, yaw: 0 },
    { w: 12, h: 4, d: 20, x: -15, z: 20, yaw: Math.PI / 2 },
    { w: 12, h: 4, d: 20, x: 15, z: -20, yaw: Math.PI / 2 },
  ];
  for (const spec of rampSpecs) {
    const shape = new THREE.BufferGeometry();
    // Wedge: triangle prism
    const verts = new Float32Array([
      -spec.w / 2, 0, -spec.d / 2,
      spec.w / 2, 0, -spec.d / 2,
      -spec.w / 2, 0, spec.d / 2,
      spec.w / 2, 0, spec.d / 2,
      -spec.w / 2, spec.h, spec.d / 2,
      spec.w / 2, spec.h, spec.d / 2,
    ]);
    const idx = [
      0, 1, 2, 2, 1, 3,      // bottom
      2, 3, 5, 2, 5, 4,      // front slope
      0, 4, 5, 0, 5, 1,      // back
      0, 1, 5, 0, 5, 4,      // side
    ];
    shape.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    shape.setIndex(idx);
    shape.computeVertexNormals();
    const mesh = new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ color: 0xffaa22, roughness: 0.7 }));
    mesh.position.set(lm.x + spec.x, 0.16, lm.z + spec.z);
    mesh.rotation.y = spec.yaw;
    g.add(mesh);

    // Approximate collider: a sloped box (using a trimesh of the shape above)
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(mesh.position.x, mesh.position.y, mesh.position.z));
    const vertices = Array.from(verts);
    const indices = idx;
    const col = world.createCollider(
      RAPIER.ColliderDesc.trimesh(new Float32Array(vertices), new Uint32Array(indices)),
      rb,
    );
    tagCollider(col.handle, 'ramp');
  }
  return g;
}

function buildCentralPark(world: RAPIER.World, lm: Landmark, city: CityData, rng: () => number): THREE.Group {
  const g = new THREE.Group();
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x3a7a3a, roughness: 1 });
  const size = 80;
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(size, size), grassMat);
  grass.rotation.x = -Math.PI / 2;
  grass.position.set(lm.x, 0.16, lm.z);
  grass.receiveShadow = true;
  g.add(grass);

  // Pond
  const pondMat = new THREE.MeshStandardMaterial({ color: 0x2a5a7a, roughness: 0.2, metalness: 0.3 });
  const pond = new THREE.Mesh(new THREE.CircleGeometry(10, 32), pondMat);
  pond.rotation.x = -Math.PI / 2;
  pond.position.set(lm.x + 10, 0.17, lm.z - 10);
  g.add(pond);

  // Bandstand
  const bandstand = new THREE.Mesh(
    new THREE.CylinderGeometry(5, 5, 0.4, 12),
    new THREE.MeshStandardMaterial({ color: 0xc4b8a0 }),
  );
  bandstand.position.set(lm.x - 15, 0.4, lm.z + 15);
  g.add(bandstand);
  const bandstandRoof = new THREE.Mesh(
    new THREE.ConeGeometry(6, 3, 12),
    new THREE.MeshStandardMaterial({ color: 0x8a3a3a }),
  );
  bandstandRoof.position.set(lm.x - 15, 6, lm.z + 15);
  g.add(bandstandRoof);

  // Trees
  const treeMat = new THREE.MeshStandardMaterial({ color: 0x2a5a2a, roughness: 1 });
  for (let i = 0; i < 40; i++) {
    const ang = rng() * Math.PI * 2;
    const r = 15 + rng() * 25;
    const tx = lm.x + Math.cos(ang) * r;
    const tz = lm.z + Math.sin(ang) * r;
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.4, 3, 6),
      new THREE.MeshStandardMaterial({ color: 0x5a3d22 }),
    );
    trunk.position.set(tx, 1.6, tz);
    g.add(trunk);
    const canopy = new THREE.Mesh(new THREE.IcosahedronGeometry(2.2, 1), treeMat);
    canopy.position.set(tx, 5, tz);
    canopy.castShadow = true;
    g.add(canopy);
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(tx, 1.6, tz));
    const col = world.createCollider(RAPIER.ColliderDesc.cylinder(1.6, 0.4), rb);
    tagCollider(col.handle, 'prop');
  }
  void city;
  return g;
}

function buildTunnel(world: RAPIER.World, lm: Landmark): THREE.Group {
  const g = new THREE.Group();
  // Tunnel through a hill: an arch of boxes with a drivable hole
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x4a4a4a, roughness: 0.95 });
  const length = 60;
  const width = 20;
  const height = 8;

  for (let i = 0; i < 6; i++) {
    const seg = new THREE.Mesh(new THREE.BoxGeometry(width, height, length / 6), wallMat);
    seg.position.set(lm.x, height / 2 + 0.1, lm.z + (i - 2.5) * (length / 6));
    g.add(seg);
  }
  // Hollow: create a large box around with an inner hollow region using
  // two side walls + a ceiling. Simpler: leave it as a visible tunnel shape
  // with a couple of colliders on the sides and top.
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(2, height, length), wallMat);
    wall.position.set(lm.x + side * (width / 2 + 1), height / 2, lm.z);
    g.add(wall);
    const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(lm.x + side * (width / 2 + 1), height / 2, lm.z));
    const col = world.createCollider(RAPIER.ColliderDesc.cuboid(1, height / 2, length / 2), rb);
    tagCollider(col.handle, 'building');
  }
  const ceiling = new THREE.Mesh(new THREE.BoxGeometry(width + 4, 2, length), wallMat);
  ceiling.position.set(lm.x, height + 1, lm.z);
  g.add(ceiling);
  const rbC = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(lm.x, height + 1, lm.z));
  const colC = world.createCollider(RAPIER.ColliderDesc.cuboid((width + 4) / 2, 1, length / 2), rbC);
  tagCollider(colC.handle, 'building');
  // Dim lights inside
  const lightMat = new THREE.MeshStandardMaterial({ color: 0xfff0a0, emissive: 0xffddaa, emissiveIntensity: 1.2 });
  for (let i = 0; i < 4; i++) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.5), lightMat);
    l.position.set(lm.x, height - 0.5, lm.z + (i - 1.5) * (length / 4));
    g.add(l);
  }
  return g;
}

function buildLighthouse(world: RAPIER.World, lm: Landmark, anim: { obj: THREE.Object3D; type: 'rotate' | 'bob'; speed: number; phase: number }[]): THREE.Group {
  const g = new THREE.Group();
  const towerMat = new THREE.MeshStandardMaterial({ color: 0xeeeeee, roughness: 0.7 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xcc2222, roughness: 0.7 });
  let y = 0.15;
  for (let i = 0; i < 6; i++) {
    const r0 = 3.5 - i * 0.4;
    const r1 = 3.5 - (i + 1) * 0.4;
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(r1, r0, 4, 12),
      i % 2 === 0 ? towerMat : stripeMat,
    );
    seg.position.set(lm.x, y + 2, lm.z);
    seg.castShadow = true;
    g.add(seg);
    y += 4;
  }
  const rb = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(lm.x, y / 2, lm.z));
  const col = world.createCollider(RAPIER.ColliderDesc.cylinder(y / 2, 3.5), rb);
  tagCollider(col.handle, 'building');

  // Lamp
  const lampGroup = new THREE.Group();
  lampGroup.position.set(lm.x, y + 2, lm.z);
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xfff5c0, emissive: 0xffe080, emissiveIntensity: 2.5,
  });
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(1.2, 12, 12), lampMat);
  lampGroup.add(lamp);
  // Beam (cone)
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffeecc, transparent: true, opacity: 0.18,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const beam = new THREE.Mesh(new THREE.ConeGeometry(4, 40, 16, 1, true), beamMat);
  beam.rotation.z = Math.PI / 2;
  beam.position.set(20, 0, 0);
  lampGroup.add(beam);
  g.add(lampGroup);
  anim.push({ obj: lampGroup, type: 'rotate', speed: 0.8, phase: 0 });
  return g;
}