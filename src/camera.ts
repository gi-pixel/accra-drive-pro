import * as THREE from 'three';
import { CONFIG } from './config';
import type { Car } from './car';

export type CameraMode = 'chase' | 'hood';

/**
 * Third-person chase camera with a hood-view toggle.
 *
 * How it works:
 * - Only the camera's HEADING (the direction it looks from) is smoothed. The
 *   camera sits at a fixed distance behind the car at that smoothed heading,
 *   so the car never drifts away from the camera at high speed, and the view
 *   swings around nicely during turns and drifts.
 * - Camera height is eased separately so curb hops and bumps don't shake it.
 * - Car forward is -Z local, so "behind" is +Z.
 * - Hood view snaps instantly (no lag) to avoid motion sickness.
 *
 * Tuning (CONFIG.camera): chaseDistance ~8, chaseHeight ~3.2, chaseLookAhead ~10,
 * lerpFactor ~4 (lower = lazier swing, higher = stiffer), fovBase ~65, fovMax ~85.
 */
export class ChaseCamera {
  camera: THREE.PerspectiveCamera;
  mode: CameraMode = 'chase';

  private heading = 0;      // smoothed yaw the camera sits behind
  private camY = 0;         // smoothed camera height
  private initialized = false;

  private tmpQuat = new THREE.Quaternion();
  private tmpVec = new THREE.Vector3();
  private lookAt = new THREE.Vector3();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(CONFIG.camera.fovBase, aspect, 0.1, 800);

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
    });
  }

  toggle(): void {
    this.mode = this.mode === 'chase' ? 'hood' : 'chase';
  }

  update(car: Car, dt: number): void {
    const t = car.getPosition();
    const r = car.chassisBody.rotation();
    this.tmpQuat.set(r.x, r.y, r.z, r.w);
    const speed = car.getSpeed();

    // Car yaw: forward = (-sin yaw, 0, -cos yaw).
    this.tmpVec.set(0, 0, -1).applyQuaternion(this.tmpQuat);
    const yaw = Math.atan2(-this.tmpVec.x, -this.tmpVec.z);

    if (!this.initialized) {
      this.heading = yaw;
      this.camY = t.y + CONFIG.camera.chaseHeight;
      this.initialized = true;
    }

    if (this.mode === 'hood') {
      const off = CONFIG.camera.hoodOffset;
      this.tmpVec.set(off.x, off.y, off.z).applyQuaternion(this.tmpQuat);
      this.camera.position.set(t.x + this.tmpVec.x, t.y + this.tmpVec.y, t.z + this.tmpVec.z);

      this.tmpVec.set(0, 0, -1).applyQuaternion(this.tmpQuat);
      this.lookAt.set(
        this.camera.position.x + this.tmpVec.x * 20,
        this.camera.position.y + this.tmpVec.y * 20,
        this.camera.position.z + this.tmpVec.z * 20,
      );
      this.camera.lookAt(this.lookAt);

      // Keep chase state in sync so switching back doesn't swing wildly.
      this.heading = yaw;
      this.camY = t.y + CONFIG.camera.chaseHeight;
    } else {
      // Smooth heading along the shortest angular path.
      const k = 1 - Math.exp(-CONFIG.camera.lerpFactor * dt);
      let diff = yaw - this.heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.heading += diff * k;

      // Height eases toward target (slower than heading so bumps are soft).
      this.camY += (t.y + CONFIG.camera.chaseHeight - this.camY) * (1 - Math.exp(-3 * dt));

      const dist = CONFIG.camera.chaseDistance + speed * 0.08;
      const sin = Math.sin(this.heading);
      const cos = Math.cos(this.heading);

      // Behind the car = opposite of forward direction at the smoothed heading.
      this.camera.position.set(t.x + sin * dist, this.camY, t.z + cos * dist);

      // Look slightly ahead of the car, at about windshield height.
      const ahead = CONFIG.camera.chaseLookAhead;
      this.lookAt.set(t.x - sin * ahead, t.y + 1.2, t.z - cos * ahead);
      this.camera.lookAt(this.lookAt);
    }

    // Speed-based FOV.
    const speedFactor = Math.min(1, speed / CONFIG.car.maxSpeed);
    const fov =
      CONFIG.camera.fovBase +
      (CONFIG.camera.fovMax - CONFIG.camera.fovBase) * speedFactor;
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }
}