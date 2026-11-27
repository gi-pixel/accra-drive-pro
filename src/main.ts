import RAPIER from '@dimforge/rapier3d-compat';
import './ui/styles.css';
import { createWorld } from './world';
import { createCity } from './city';
import { createCar } from './car';
import { Input } from './input';
import { ChaseCamera } from './camera';
import { HUD } from './ui/hud';
import { Minimap } from './ui/minimap';
import { LoadingScreen } from './ui/loading';
import { MainMenu } from './ui/menu';
import { PauseScreen } from './ui/pause';
import { GameStateMachine } from './state';
import { Time } from './core/time';
import { Save } from './core/save';
import { Quality } from './core/quality';
import { Events } from './core/events';
import { drainPhysicsEvents } from './systems/physics-events';
import { buildTerrain } from './world/terrain';
import { buildWater } from './world/water';
import { buildFurniture } from './world/furniture';
import { buildLandmarks } from './world/landmarks';
import type { CityData } from './world/types';

async function main() {
  const loading = new LoadingScreen();
  loading.set(0.05, 'Initializing renderer…');

  const { scene, renderer, world, sun, eventQueue } = await createWorld();
  loading.set(0.15, 'Generating city…');

  const city = createCity(world);
  scene.add(city.group);

  // Phase 2 systems need a full CityData (roads, lots, districts, landmarks,
  // waterRects, heightAt). Phase 1's createCity should expose `cityData`.
  // If it doesn't yet, we fall back to a minimal adapter built from the legacy
  // City interface, so the app still boots while Phase 1 is being finished.
  const cityData: CityData = (city as unknown as { cityData?: CityData }).cityData
    ?? adaptLegacyCityToCityData(city);
  const seed = cityData.seed;

  loading.set(0.30, 'Building terrain…');
  const terrain = buildTerrain(scene, world, cityData, seed);

  loading.set(0.40, 'Filling the river…');
  const water = buildWater(scene, world, cityData, seed);

  loading.set(0.50, 'Placing street furniture…');
  const furniture = buildFurniture(scene, world, cityData, seed);

  loading.set(0.65, 'Raising landmarks…');
  const landmarks = buildLandmarks(scene, world, cityData, seed);

  loading.set(0.75, 'Placing car…');
  const car = createCar(world, city.carSpawn);
  scene.add(car.group);
  car.setPaint(Save.save.paint as never);

  loading.set(0.85, 'Wiring input and camera…');
  const input = new Input();
  const chase = new ChaseCamera(window.innerWidth / window.innerHeight);
  const hud = new HUD();
  const minimap = new Minimap(cityData);

  const pause = new PauseScreen({
    resume: () => { /* state machine restores Time.scale */ },
    restart: () => {
      car.resetToSpawn(city.carSpawn);
      GameStateMachine.set('playing');
    },
    quitToMenu: () => {
      hud.setVisible(false);
      minimap.setVisible(false);
      menu.show();
    },
  });

  const menu = new MainMenu({
    startFreeRoam: () => {
      menu.hide();
      hud.setVisible(true);
      minimap.setVisible(true);
      GameStateMachine.set('playing');
    },
    openSettings: () => {
      Events.emit('toast', { text: 'Settings panel — Phase 7' });
    },
  });

  // Esc toggles pause only while playing. If the full map is open, Esc closes
  // it first (matches the player's mental model).
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (minimap.isFullOpen) {
        minimap.toggleFull();
        return;
      }
      if (GameStateMachine.state === 'playing') pause.show();
      else if (GameStateMachine.state === 'paused') pause.toggle();
    }
  });

  // Persist save periodically.
  setInterval(() => Save.persistSave(), 30000);

  loading.set(1.0, 'Ready');
  loading.hide();
  menu.show();

  // --- Main loop ---
  let last = performance.now() / 1000;

  function frame(nowMs: number): void {
    const now = nowMs / 1000;
    const realDt = now - last;
    last = now;

    Time.tick(realDt);
    Quality.tick();

    const steps = Time.consumeFixedSteps();
    if (GameStateMachine.state === 'playing' || GameStateMachine.state === 'paused') {
      for (let i = 0; i < steps; i++) {
        car.update(input, Time.fixedStep, world);
        drainPhysicsEvents(world, eventQueue, car.chassisColliderHandle);
        world.step(eventQueue);
      }
    }

    // Discrete key presses (only while actively playing).
    if (GameStateMachine.state === 'playing') {
      if (input.wasPressed('r')) car.resetUpright();
      if (input.wasPressed('c')) chase.toggle();
      if (input.wasPressed('m')) minimap.toggleMinimap();
      if (input.wasPressed('M')) minimap.toggleFull(); // Shift+M (capital M)
    }

    // Animated systems.
    const camPos = chase.camera.position;
    furniture.update(Time.dt, camPos);
    water.update(Time.dt);
    landmarks.update(Time.dt, camPos);
    minimap.update(car);

    // Legacy cone sync from city.ts still runs (cheap, cones only).
    city.update(Time.dt);
    chase.update(car, Time.dt);

    // Sun follows the car so the shadow map stays centred where it matters.
    const carPos = car.getPosition();
    sun.position.set(carPos.x + 60, carPos.y + 120, carPos.z + 40);
    sun.target.position.set(carPos.x, carPos.y, carPos.z);
    sun.target.updateMatrixWorld();

    if (GameStateMachine.state !== 'menu') {
      hud.update(Time.dt, car, chase, city.halfExtent);
    }

    renderer.render(scene, chase.camera);
    input.endFrame();
    requestAnimationFrame(frame);
  }

  void RAPIER; // keep import live so bundlers don't tree-shake Rapier
  void terrain; // referenced only for its side-effects on `scene` for now
  requestAnimationFrame(frame);
}

/**
 * Fallback shim so Phase 2 boots even if Phase 1's createCity still returns
 * the old legacy City interface (with `halfExtent`, `gridSize`, `cellSize`).
 * Produces a CityData that's good enough for furniture/water/landmarks placement
 * but not the real thing — Phase 1 will replace this by exposing `cityData`.
 */
function adaptLegacyCityToCityData(city: {
  halfExtent: number;
  gridSize: number;
  cellSize: number;
  carSpawn: { x: number; y: number; z: number };
}): CityData {
  const half = city.halfExtent;
  const size = half * 2;
  // Fake road grid from the legacy block layout.
  const nodes: CityData['roads']['nodes'] = [];
  const edges: CityData['roads']['edges'] = [];
  let nodeId = 0;
  const gridN = city.gridSize;
  const spacing = city.cellSize;
  const nodeGrid: number[][] = [];
  for (let gx = 0; gx <= gridN; gx++) {
    nodeGrid.push([]);
    for (let gz = 0; gz <= gridN; gz++) {
      const x = (gx - gridN / 2) * spacing;
      const z = (gz - gridN / 2) * spacing;
      nodes.push({ id: nodeId, x, z, signalized: gx % 4 === 0 && gz % 4 === 0, edges: [] });
      nodeGrid[gx].push(nodeId);
      nodeId++;
    }
  }
  let edgeId = 0;
  for (let gx = 0; gx <= gridN; gx++) {
    for (let gz = 0; gz <= gridN; gz++) {
      const here = nodeGrid[gx][gz];
      if (gx < gridN) {
        const other = nodeGrid[gx + 1][gz];
        edges.push({
          id: edgeId++, a: here, b: other, kind: 'street', lanes: 1,
          width: 8, speedLimit: 15, elevated: false,
        });
      }
      if (gz < gridN) {
        const other = nodeGrid[gx][gz + 1];
        edges.push({
          id: edgeId++, a: here, b: other, kind: 'street', lanes: 1,
          width: 8, speedLimit: 15, elevated: false,
        });
      }
    }
  }

  return {
    seed: 1337,
    size,
    districtAt: () => 'commercial',
    roads: {
      nodes,
      edges,
      findPath: () => [],
      nearestNode: (x: number, z: number) => {
        let best = 0;
        let bestD = Infinity;
        for (const n of nodes) {
          const d = (n.x - x) ** 2 + (n.z - z) ** 2;
          if (d < bestD) { bestD = d; best = n.id; }
        }
        return best;
      },
    },
    sidewalks: [],
    lots: [],
    spawnPoints: [{ x: city.carSpawn.x, y: city.carSpawn.y, z: city.carSpawn.z, yaw: 0 }],
    landmarks: [],
    waterRects: [],
    heightAt: () => 0,
  };
}

main().catch((err) => {
  console.error('Fatal error:', err);
  const el = document.createElement('div');
  el.style.cssText =
    'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;' +
    'background:#111;color:#f66;font-family:monospace;font-size:18px;padding:40px;text-align:center;';
  el.textContent = 'Failed to initialize game. See console for details.';
  document.body.appendChild(el);
});