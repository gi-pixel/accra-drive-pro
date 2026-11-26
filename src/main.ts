import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from './config';
import { createWorld } from './world';
import { createCity } from './city';
import { createCar } from './car';
import { Input } from './input';
import { ChaseCamera } from './camera';
import { HUD } from './hud';

async function main() {
  // 1. World (Rapier WASM init inside)
  const { scene, renderer, world, sun, eventQueue } = await createWorld();

  // 2. City
  const city = createCity(world);
  scene.add(city.group);

  // 3. Car
  const car = createCar(world, city.carSpawn);
  scene.add(car.group);

  // 4. Input / Camera / HUD
  const input = new Input();
  const chase = new ChaseCamera(window.innerWidth / window.innerHeight);
  const hud = new HUD(city);

  // --- Main loop with fixed physics step + accumulator ---
  const fixedStep = CONFIG.world.fixedStep;
  let accumulator = 0;
  let lastTime = performance.now() / 1000;

  function frame(nowMs: number) {
    const now = nowMs / 1000;
    let frameTime = now - lastTime;
    lastTime = now;
    // Clamp to avoid spiral of death after tab-out
    if (frameTime > 0.25) frameTime = 0.25;
    accumulator += frameTime;

    // Handle discrete key presses
    if (input.wasPressed('r')) {
      car.resetUpright();
    }
    if (input.wasPressed('c')) {
      chase.toggle();
    }
    if (input.wasPressed('m')) {
      hud.toggleMinimap();
    }

    // Auto-recover if flipped too long
    if (car.flippedTime > CONFIG.car.flipResetSeconds) {
      car.resetUpright();
    }

    // Physics substeps — ORDER MATTERS:
    //   1. car.update()             → writes engine/steer/brake to the vehicle controller
    //   2. vehicle.updateVehicle()  → raycasts wheels, computes suspension + tire forces
    //   3. world.step()             → integrates those forces into the chassis
    // Running these out of order (or omitting step 2) leaves the car stationary.
    while (accumulator >= fixedStep) {
      car.update(input, fixedStep);
      car.vehicle.updateVehicle(fixedStep);
      world.step(eventQueue);
      accumulator -= fixedStep;
    }

    // City dynamic props sync
    city.update(frameTime);

    // Camera
    chase.update(car, frameTime);

    // Shadow camera follows car
    const carPos = car.getPosition();
    sun.position.set(carPos.x + 60, carPos.y + 120, carPos.z + 40);
    sun.target.position.set(carPos.x, carPos.y, carPos.z);
    sun.target.updateMatrixWorld();

    // HUD
    hud.update(frameTime, car, chase);

    // Render
    renderer.render(scene, chase.camera);

    // Clear one-shot presses
    input.endFrame();

    requestAnimationFrame(frame);
  }

  // Ensure all assets/scene are ready before first frame.
  void RAPIER;
  requestAnimationFrame(frame);
}

main().catch((err) => {
  console.error('Fatal error initializing game:', err);
  const el = document.createElement('div');
  el.style.cssText =
    'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;' +
    'background:#111;color:#f66;font-family:monospace;font-size:18px;padding:40px;text-align:center;';
  el.textContent = 'Failed to initialize game. See console for details.';
  document.body.appendChild(el);
});