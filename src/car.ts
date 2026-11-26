import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONFIG } from './config';
import type { Input } from './input';

export interface Car {
  chassisBody: RAPIER.RigidBody;
  /**
   * Compatibility stub. The old raycast vehicle is gone, but if main.ts still
   * calls car.vehicle.updateVehicle(dt) it will keep compiling and do nothing.
   * Safe to delete from both places later.
   */
  vehicle: { updateVehicle(dt: number): void };
  group: THREE.Group;          // chassis + cabin + lights + wheels
  wheelMeshes: THREE.Mesh[];   // [FL, FR, RL, RR]
  update(input: Input, dt: number): void; // call once per FIXED physics step, BEFORE world.step()
  getSpeed(): number;          // horizontal speed in m/s
  getPosition(): THREE.Vector3;
  resetUpright(): void;
  resetToSpawn(spawn: { x: number; y: number; z: number }): void;
  readonly flippedTime: number; // always 0: the car cannot flip in this model
}

const C = CONFIG.car;

/**
 * Arcade-feel tuning. Move into config.ts whenever you like.
 * (Existing config keys still used: chassisHalfExtents, chassisMass, trackWidth,
 *  wheelBase, wheelRadius, wheelHalfWidth, maxSpeed, maxReverseSpeed,
 *  autoReverseThreshold, steerLowSpeed, steerHighSpeed, steerSpeedFalloff,
 *  handbrakeGripFactor, spawn.)
 */
const TUNE = {
  acceleration: 22,        // m/s^2 at low speed (tapers toward maxSpeed)
  reverseAcceleration: 14, // m/s^2 going backwards
  brakeDecel: 40,          // m/s^2 when braking while moving forward
  coastDecel: 4,           // m/s^2 rolling resistance when no pedal is pressed
  handbrakeDecel: 6,       // m/s^2 extra slowdown while handbrake is held
  sideGrip: 9,             // 1/s: how fast sideways sliding dies out (bigger = grippier)
  steerSmoothing: 10,      // how quickly the wheels reach the target steering angle
  maxYawRate: 2.6,         // rad/s cap on turning speed
  handbrakeYawBoost: 1.5,  // extra rotation while handbrake is held (drift)
  clearance: 0.25,         // m between ground and the visual underside of the body
  cornerRadius: 0.12,      // rounded collider edges so low curbs don't snag the car
};

/**
 * Arcade car: one dynamic rigid body, rotation locked to the Y axis (so it can
 * never flip), velocity driven directly each physics step.
 *
 * Conventions:
 *   - Body origin = wheel axle height. At rest the wheels touch y = 0.
 *   - Visual/physical forward = -Z local. Left steering = positive yaw (+Y).
 *   - Pressing left always turns the nose left, even when reversing.
 */
export function createCar(
  world: RAPIER.World,
  spawn: { x: number; y: number; z: number },
): Car {
  const { x: hx, y: hy, z: hz } = C.chassisHalfExtents;
  const R = C.wheelRadius;

  // Vertical layout (local space, origin at axle height).
  const bodyY = -R + TUNE.clearance + hy;     // centre of the visible body box
  const topY = bodyY + hy * 2.1;              // top of the cabin
  const bottomY = -R;                         // collider reaches wheel-bottom level

  // ---------- Rigid body ----------
  const chassisBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spawn.x, spawn.y, spawn.z)
      .enabledRotations(false, true, false) // yaw only: no tipping, no flipping
      .setCanSleep(false)
      .setCcdEnabled(true),
  );

  const rb = TUNE.cornerRadius;
  const halfH = (topY - bottomY) / 2;
  world.createCollider(
    RAPIER.ColliderDesc.roundCuboid(hx - rb, halfH - rb, hz - rb, rb)
      .setTranslation(0, (topY + bottomY) / 2, 0)
      .setMass(C.chassisMass)
      .setFriction(0)
      // Min rule: friction = min(car, other) = 0, so the car never gets
      // slowed or stuck by sliding along ground or walls.
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setRestitution(0.1),
    chassisBody,
  );

  // ---------- Visual meshes (all positions are local to `group`) ----------
  const group = new THREE.Group();

  const bodyMesh = new THREE.Mesh(
    new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2),
    new THREE.MeshStandardMaterial({ color: 0xd23c3c, roughness: 0.4, metalness: 0.3 }),
  );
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
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, emissive: 0xfff2c0, emissiveIntensity: 1.5,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x330000, emissive: 0xff2200, emissiveIntensity: 0.8,
  });
  for (const side of [-1, 1]) {
    const head = new THREE.Mesh(lightGeo, headMat);
    head.position.set(side * hx * 0.6, bodyY, -hz + 0.02); // nose = -Z
    const tail = new THREE.Mesh(lightGeo, tailMat);
    tail.position.set(side * hx * 0.6, bodyY, hz - 0.02);
    group.add(head, tail);
  }

  // Wheels: cylinder axis along X. Order [FL, FR, RL, RR]; front = -Z.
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
    m.position.set(d.x, 0, d.z); // local to group: axle height
    m.castShadow = true;
    group.add(m);
    return m;
  });

  // ---------- State + scratch objects ----------
  let steerCur = 0;   // current (smoothed) steering angle in radians, + = left
  let wheelSpin = 0;  // accumulated wheel roll angle
  const tmpQuat = new THREE.Quaternion();
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();

  const approachZero = (v: number, amount: number) =>
    Math.abs(v) <= amount ? 0 : v - Math.sign(v) * amount;

  function update(input: Input, dt: number): void {
    const rot = chassisBody.rotation();
    tmpQuat.set(rot.x, rot.y, rot.z, rot.w);

    // Flat forward/right vectors from the body's yaw.
    forward.set(0, 0, -1).applyQuaternion(tmpQuat);
    forward.y = 0;
    forward.normalize();
    right.set(-forward.z, 0, forward.x);

    const lin = chassisBody.linvel();
    let vf = lin.x * forward.x + lin.z * forward.z; // speed along the nose
    let vl = lin.x * right.x + lin.z * right.z;     // sideways slide

    // ---- Throttle / brake / reverse ----
    if (input.accelerate && !input.brake) {
      const taper = 1 - 0.5 * Math.max(0, vf) / C.maxSpeed;
      vf = Math.min(C.maxSpeed, vf + TUNE.acceleration * taper * dt);
    } else if (input.brake && !input.accelerate) {
      if (vf > C.autoReverseThreshold) {
        vf = Math.max(0, vf - TUNE.brakeDecel * dt);
      } else {
        vf = Math.max(-C.maxReverseSpeed, vf - TUNE.reverseAcceleration * dt);
      }
    } else {
      vf = approachZero(vf, TUNE.coastDecel * dt);
    }

    // ---- Handbrake: slippery sides, slight slowdown, extra rotation ----
    const hb = input.handbrake;
    if (hb) vf = approachZero(vf, TUNE.handbrakeDecel * dt);

    // ---- Lateral grip: sideways velocity decays; handbrake lets it slide ----
    const grip = TUNE.sideGrip * (hb ? C.handbrakeGripFactor : 1);
    vl *= Math.exp(-grip * dt);

    chassisBody.setLinvel(
      {
        x: forward.x * vf + right.x * vl,
        y: lin.y, // keep gravity / curb hops from physics
        z: forward.z * vf + right.z * vl,
      },
      true,
    );

    // ---- Steering (bicycle model, speed-sensitive max angle) ----
    const speed = Math.hypot(vf, vl);
    const speedFactor = Math.min(1, speed / C.steerSpeedFalloff);
    const maxSteer = C.steerLowSpeed + (C.steerHighSpeed - C.steerLowSpeed) * speedFactor;

    let target = 0;
    if (input.steerLeft) target += maxSteer;
    if (input.steerRight) target -= maxSteer;
    steerCur += (target - steerCur) * Math.min(1, dt * TUNE.steerSmoothing);

    // |vf| so that "left" turns the nose left whether going forward or reversing.
    let yaw = (Math.abs(vf) * Math.tan(steerCur)) / (2 * C.wheelBase);
    if (hb) yaw *= TUNE.handbrakeYawBoost;
    yaw = Math.max(-TUNE.maxYawRate, Math.min(TUNE.maxYawRate, yaw));
    chassisBody.setAngvel({ x: 0, y: yaw, z: 0 }, true);

    // ---- Visual sync ----
    const t = chassisBody.translation();
    group.position.set(t.x, t.y, t.z);
    group.quaternion.copy(tmpQuat);

    // Forward roll = top of wheel moves toward -Z = negative rotation about X.
    wheelSpin -= (vf / R) * dt;
    for (let i = 0; i < 4; i++) {
      wheelMeshes[i].rotation.set(wheelSpin, wheelDefs[i].front ? steerCur : 0, 0, 'YXZ');
    }
  }

  function getSpeed(): number {
    const v = chassisBody.linvel();
    return Math.hypot(v.x, v.z);
  }

  function getPosition(): THREE.Vector3 {
    const t = chassisBody.translation();
    return new THREE.Vector3(t.x, t.y, t.z);
  }

  // Keep position and heading, drop to ground level, zero velocity.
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

  // Place the meshes once so the first frame isn't at the origin.
  group.position.set(spawn.x, spawn.y, spawn.z);

  return {
    chassisBody,
    vehicle: { updateVehicle() {} },
    group,
    wheelMeshes,
    update,
    getSpeed,
    getPosition,
    resetUpright,
    resetToSpawn,
    flippedTime: 0,
  };
}