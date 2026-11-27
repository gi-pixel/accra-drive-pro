// Drains the Rapier EventQueue each fixed step, matches collider handles to
// tags registered by world/car/props, and emits car:impact.

import type RAPIER from '@dimforge/rapier3d-compat';
import { Events } from '../core/events';

export type ColliderTag =
  | 'building' | 'prop' | 'traffic' | 'ped' | 'police' | 'ramp' | 'parked' | 'ground' | 'car';

const colliderTags = new Map<number, ColliderTag>();

export function tagCollider(handle: number, tag: ColliderTag): void {
  colliderTags.set(handle, tag);
}

export function clearColliderTags(): void {
  colliderTags.clear();
}

export function drainPhysicsEvents(
  world: RAPIER.World,
  eventQueue: RAPIER.EventQueue,
  carColliderHandle: number,
): void {
  eventQueue.drainContactForceEvents((event) => {
    const h1 = event.collider1();
    const h2 = event.collider2();
    const other = h1 === carColliderHandle ? h2 : h2 === carColliderHandle ? h1 : -1;
    if (other < 0) return;
    const tag = colliderTags.get(other);
    if (!tag) return;

    const force = event.totalForceMagnitude();
    // Threshold so we don't spam for gentle nudges against a curb.
    if (force < 200) return;

    // Approximate contact point as the car's origin — sufficient for HUD/audio.
    const carBody = world.getCollider(carColliderHandle)?.parent();
    const t = carBody?.translation() ?? { x: 0, y: 0, z: 0 };
    Events.emit('car:impact', {
      force,
      point: { x: t.x, y: t.y, z: t.z },
      other: tag === 'car' ? 'building' : tag, // self-collision is building-ish noise
    });
  });
}