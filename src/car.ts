import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONFIG } from './config';
import type { Input } from './input';
import { tagCollider } from './systems/physics-events';

export interface CarStats {
  acceleration: number;
  maxSpeed: number;
  sideGrip: number;
  brakeDecel: number;
  boostCapacity: number;
  boostRegen: number;
  boostPower: number;
  impactResistance: number;
}

export interface Paint {
  color: string;
  finish: 'gloss' | 'matte' | 'metallic' | 'pearl';
  rim: string;
  underglow: string | null;
}

export interface Car {
  chassisBody: RAPIER.RigidBody;
  chassisColliderHandle: number;
  vehicle: { updateVehicle(dt: number): void };
  group: THREE.Group;
  wheelMeshes: THREE.Mesh[];
  stats: CarStats;
  boost: number;
  enabled: boolean;
  update(input: Input, dt: number, world: RAPIER.World): void;
  getSpeed(): number;
  getForwardSpeed(): number;
  getLateralSpeed(): number;
  getPosition(): THREE.Vector3;
  isGrounded(): boolean;
  getGroundNormal(): THREE.Vector3;
  resetUpright(): void;
  resetToSpawn(spawn: { x: number; y: number; z: number }): void;
  setStats(stats: Partial<CarStats>): void;
  setPaint(paint: Paint): void;
  readonly flippedTime: number;
}

const C = CONFIG.car;

const TUNE = {
  reverseAcceleration: 14,
  coastDecel: 4,
  handbrakeDecel: 6,
  steerSmoothing: 10,
  maxYawRate: 2.6,
  handbrakeYawBoost: 1.5,
  clearance: 0.25,
  cornerRadius: 0.12,
};

export function createCar(
  world: RAPIER.World,
  spawn: { x: number; y: number; z: number },
): Car {
  const { x: hx, y: hy, z: hz } = C.chassisHalfExtents;
  const R = C.wheelRadius;
  const bodyY = -R + TUNE.clearance + hy;
  const topY = bodyY + hy * 2.1;
  const bottomY = -R;

  const chassisBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spawn.x, spawn.y, spawn.z)
      .enabledRotations(false, true, false)
      .setCanSleep(false)
      .setCcdEnabled(true),
  );

  const rb = TUNE.cornerRadius;
  const halfH = (topY - bottomY) / 2;
  const chassisCollider = world.createCollider(
    RAPIER.ColliderDesc.roundCuboid(hx - rb, halfH - rb, hz - rb, rb)
      .setTranslation(0, (topY + bottomY) / 2, 0)
      .setMass(C.chassisMass)
      .setFriction(0)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setRestitution(0.1)
      .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(200),
    chassisBody,
  );
  tagCollider(chassisCollider.handle, 'car');

  // Visual meshes (bodies, cabin, lights, wheels) — same as before.
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xd23c3c, roughness: 0.4, metalness: 0.3 });
  const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2), bodyMat);
  bodyMesh.position.set(0, bodyY, 0);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(hx * 1.6, hy * 1.2, hz * 0.9),
    new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 0.25, metalness: 0.4 }),
  );
  cabin.position.set(0, bodyY + hy * 1.5, hz * 0.05);
  cabin.castShadow = true;
  group.add(cabin);

  const lightGeo = new THREE.BoxGeometry(0.3, 0.15, 0.08);
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2c0, emissiveIntensity: 1.5 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff2200, emissiveIntensity: 0.8 });
  for (const side of [-1, 1]) {
    const head = new THREE.Mesh(lightGeo, headMat);
    head.position.set(side * hx * 0.6, bodyY, -hz + 0.02);
    const tail = new THREE.Mesh(lightGeo, tailMat);
    tail.position.set(side * hx * 0.6, bodyY, hz - 0.02);
    group.add(head, tail);
  }

  const wheelDefs = [
    { x: -C.trackWidth, z: -C.wheelBase, front: true },
    { x: C.trackWidth, z: -C.wheelBase, front: true },
    { x: -C.trackWidth, z: C.wheelBase, front: false },
    { x: C.trackWidth, z: C.wheelBase, front: false },
  ];
  const wheelGeo = new THREE.CylinderGeometry(R, R, C.wheelHalfWidth * 2, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.9 });
  const wheelMeshes: THREE.Mesh[] = wheelDefs.map((d) => {
    const m = new THREE.Mesh(wheelGeo, wheelMat);
    m.position.set(d.x, 0, d.z);
    m.castShadow = true;
    group.add(m);
    return m;
  });

  const stats: CarStats = {
    acceleration: 22,
    maxSpeed: C.maxSpeed,
    sideGrip: 9,
    brakeDecel: 40,
    boostCapacity: 3.0,
    boostRegen: 0.6,
    boostPower: 2.2,
    impactResistance: 1.0,
  };

  let boost = stats.boostCapacity;
  let enabled = true;
  let steerCur = 0;
  let wheelSpin = 0;
  let grounded = true;
  const groundNormal = new THREE.Vector3(0, 1, 0);

  const tmpQuat = new THREE.Quaternion();
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const approachZero = (v: number, amount: number) =>
    Math.abs(v) <= amount ? 0 : v - Math.sign(v) * amount;

  function update(input: Input, dt: number, worldRef: RAPIER.World): void {
    if (!enabled) return;

    const rot = chassisBody.rotation();
    tmpQuat.set(rot.x, rot.y, rot.z, rot.w);
    forward.set(0, 0, -1).applyQuaternion(tmpQuat);
    forward.y = 0;
    forward.normalize();
    right.set(-forward.z, 0, forward.x);

    const lin = chassisBody.linvel();
    let vf = lin.x * forward.x + lin.z * forward.z;
    let vl = lin.x * right.x + lin.z * right.z;

    // Ground check via a short downward ray.
    const t = chassisBody.translation();
    const ray = new RAPIER.Ray(
      { x: t.x, y: t.y, z: t.z },
      { x: 0, y: -1, z: 0 },
    );
    // castRayAndGetNormal returns { normal, ... } on hit; null otherwise.
    const hit = worldRef.castRayAndGetNormal(ray, C.wheelRadius + 0.3, true);
    grounded = hit !== null;
    if (hit) {
      const n = hit.normal;
      groundNormal.set(n.x, n.y, n.z);
    } else {
      groundNormal.set(0, 1, 0);
    }

    // Boost state (available in Phase 3; harmless now).
    const wantBoost = input.boost && boost > 0 && vf > -0.5;
    const boostMul = wantBoost ? stats.boostPower : 1;
    if (wantBoost) boost = Math.max(0, boost - dt);
    else boost = Math.min(stats.boostCapacity, boost + stats.boostRegen * dt);

    // Throttle / brake / reverse.
    const throttle = input.throttle;
    const brakeIn = input.brakeAnalog;
    if (throttle > 0 && brakeIn === 0) {
      const taper = 1 - 0.5 * Math.max(0, vf) / stats.maxSpeed;
      vf = Math.min(stats.maxSpeed * (wantBoost ? 1.3 : 1), vf + stats.acceleration * boostMul * taper * dt * throttle);
    } else if (brakeIn > 0 && throttle === 0) {
      if (vf > C.autoReverseThreshold) vf = Math.max(0, vf - stats.brakeDecel * dt * brakeIn);
      else vf = Math.max(-C.maxReverseSpeed, vf - TUNE.reverseAcceleration * dt * brakeIn);
    } else {
      vf = approachZero(vf, TUNE.coastDecel * dt);
    }

    const hb = input.handbrake;
    if (hb) vf = approachZero(vf, TUNE.handbrakeDecel * dt);

    const grip = stats.sideGrip * (hb ? C.handbrakeGripFactor : 1);
    vl *= Math.exp(-grip * dt);

    if (grounded) {
      chassisBody.setLinvel({ x: forward.x * vf + right.x * vl, y: lin.y, z: forward.z * vf + right.z * vl }, true);
    } else {
      // Airborne: keep the horizontal momentum, let gravity win.
      chassisBody.setLinvel({ x: lin.x, y: lin.y, z: lin.z }, true);
    }

    // Steering.
    const speed = Math.hypot(vf, vl);
    const speedFactor = Math.min(1, speed / C.steerSpeedFalloff);
    const maxSteer = C.steerLowSpeed + (C.steerHighSpeed - C.steerLowSpeed) * speedFactor;
    const target = input.steer * maxSteer;
    steerCur += (target - steerCur) * Math.min(1, dt * TUNE.steerSmoothing);

    let yaw = (Math.abs(vf) * Math.tan(steerCur)) / (2 * C.wheelBase);
    if (hb) yaw *= TUNE.handbrakeYawBoost;
    yaw = Math.max(-TUNE.maxYawRate, Math.min(TUNE.maxYawRate, yaw));
    chassisBody.setAngvel({ x: 0, y: grounded ? yaw : yaw * 0.3, z: 0 }, true);

    // Visuals.
    group.position.set(t.x, t.y, t.z);
    group.quaternion.copy(tmpQuat);
    wheelSpin -= (vf / R) * dt;
    for (let i = 0; i < 4; i++) {
      wheelMeshes[i].rotation.set(wheelSpin, wheelDefs[i].front ? steerCur : 0, 0, 'YXZ');
    }
  }

  function getSpeed(): number {
    const v = chassisBody.linvel();
    return Math.hypot(v.x, v.z);
  }

  function getForwardSpeed(): number {
    const rot = chassisBody.rotation();
    tmpQuat.set(rot.x, rot.y, rot.z, rot.w);
    forward.set(0, 0, -1).applyQuaternion(tmpQuat);
    forward.y = 0;
    forward.normalize();
    const v = chassisBody.linvel();
    return v.x * forward.x + v.z * forward.z;
  }

  function getLateralSpeed(): number {
    const rot = chassisBody.rotation();
    tmpQuat.set(rot.x, rot.y, rot.z, rot.w);
    forward.set(0, 0, -1).applyQuaternion(tmpQuat);
    forward.y = 0;
    forward.normalize();
    right.set(-forward.z, 0, forward.x);
    const v = chassisBody.linvel();
    return v.x * right.x + v.z * right.z;
  }

  function getPosition(): THREE.Vector3 {
    const t = chassisBody.translation();
    return new THREE.Vector3(t.x, t.y, t.z);
  }

  function isGrounded(): boolean { return grounded; }
  function getGroundNormal(): THREE.Vector3 { return groundNormal.clone(); }

  function resetUpright(): void {
    const t = chassisBody.translation();
    const r = chassisBody.rotation();
    tmpQuat.set(r.x, r.y, r.z, r.w);
    const e = new THREE.Euler().setFromQuaternion(tmpQuat, 'YXZ');
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, e.y, 0));
    chassisBody.setTranslation({ x: t.x, y: Math.max(t.y, C.spawn.y), z: t.z }, true);
    chassisBody.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    chassisBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    chassisBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    steerCur = 0;
  }

  function resetToSpawn(spawnPt: { x: number; y: number; z: number }): void {
    chassisBody.setTranslation({ x: spawnPt.x, y: spawnPt.y, z: spawnPt.z }, true);
    chassisBody.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    chassisBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    chassisBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    steerCur = 0;
  }

  function setStats(partial: Partial<CarStats>): void {
    Object.assign(stats, partial);
    boost = Math.min(boost, stats.boostCapacity);
  }

  function setPaint(p: Paint): void {
    // Reuse the same material — just update properties.
    bodyMat.color.set(p.color);
    switch (p.finish) {
      case 'gloss': bodyMat.roughness = 0.15; bodyMat.metalness = 0.1; break;
      case 'matte': bodyMat.roughness = 0.9; bodyMat.metalness = 0.0; break;
      case 'metallic': bodyMat.roughness = 0.3; bodyMat.metalness = 0.8; break;
      case 'pearl': bodyMat.roughness = 0.2; bodyMat.metalness = 0.4; break;
    }
    // Rim colour placeholder — wheel material shared.
    wheelMat.color.set(p.rim);
  }

  group.position.set(spawn.x, spawn.y, spawn.z);

  return {
    chassisBody,
    chassisColliderHandle: chassisCollider.handle,
    vehicle: { updateVehicle() {} },
    group,
    wheelMeshes,
    stats,
    get boost() { return boost; },
    set boost(v: number) { boost = Math.max(0, Math.min(stats.boostCapacity, v)); },
    get enabled() { return enabled; },
    set enabled(v: boolean) { enabled = v; },
    update,
    getSpeed,
    getForwardSpeed,
    getLateralSpeed,
    getPosition,
    isGrounded,
    getGroundNormal,
    resetUpright,
    resetToSpawn,
    setStats,
    setPaint,
    flippedTime: 0,
  };
}