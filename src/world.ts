import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONFIG } from './config';

export interface World {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  world: RAPIER.World;
  sun: THREE.DirectionalLight;
  eventQueue: RAPIER.EventQueue;
}

export async function createWorld(): Promise<World> {
  // Rapier WASM init — must happen before any bodies are created.
  await RAPIER.init();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(CONFIG.world.skyColor);
  scene.fog = new THREE.Fog(CONFIG.world.fogColor, CONFIG.world.fogNear, CONFIG.world.fogFar);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  document.body.appendChild(renderer.domElement);

  // Sun
  const sun = new THREE.DirectionalLight(0xfff3e0, CONFIG.world.sunIntensity);
  sun.position.set(60, 120, 40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(CONFIG.world.shadowMapSize, CONFIG.world.shadowMapSize);
  const sc = sun.shadow.camera;
  sc.near = 1;
  sc.far = 400;
  sc.left = -80;
  sc.right = 80;
  sc.top = 80;
  sc.bottom = -80;
  sun.shadow.bias = -0.0005;
  scene.add(sun);
  scene.add(sun.target);

  // Hemisphere fill
  const hemi = new THREE.HemisphereLight(0xbdd7f0, 0x35302b, CONFIG.world.hemiIntensity);
  scene.add(hemi);

  // Rapier world (default gravity)
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const eventQueue = new RAPIER.EventQueue(true);

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  return { scene, renderer, world, sun, eventQueue };
}