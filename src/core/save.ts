// Versioned localStorage wrapper. Everything persistent goes through here so
// reset/migrate only has one entry point.

export interface SaveV1 {
  version: 1;
  wallet: number;
  stars: number;
  coinsCollected: string[];  // stable IDs
  bestJump: { score: number; airtime: number; distance: number } | null;
  bestTimes: Record<string, number>;      // trackId -> seconds
  ghosts: Record<string, number[]>;       // trackId -> flattened samples
  hour: number;                            // saved time-of-day
  paint: { color: string; finish: string; rim: string; underglow: string | null };
  upgrades: Record<string, number>;        // 'engine' -> 0..5
  equipped: { chassis: string; rims: string; exhaust: string; spoiler: boolean };
}

export interface SettingsV1 {
  version: 1;
  graphics: {
    preset: 'auto' | 'low' | 'medium' | 'high' | 'ultra';
    shadowMap: 0 | 1024 | 2048 | 4096;
    viewChunks: number;
    pixelRatio: number;
    bloom: boolean;
    windowLights: boolean;
    particles: number;
    reflections: boolean;
  };
  density: {
    traffic: number;  // 0..1.5
    pedestrians: number;
    props: number;
  };
  weather: 'off' | 'auto' | 'clear' | 'rain' | 'fog' | 'storm';
  police: 'on' | 'off' | 'calm';
  audio: { master: number; sfx: number; engine: number; ambient: number; music: number; muted: boolean };
  controls: { fov: number; cameraShake: boolean; steeringSensitivity: number; units: 'kmh' | 'mph' };
  display: { debug: boolean; minimapSize: number; hudScale: number };
}

const KEY_SAVE = 'arcade-city.save.v1';
const KEY_SETTINGS = 'arcade-city.settings.v1';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or disabled — silently ignore, game still works.
  }
}

export function defaultSave(): SaveV1 {
  return {
    version: 1,
    wallet: 0,
    stars: 0,
    coinsCollected: [],
    bestJump: null,
    bestTimes: {},
    ghosts: {},
    hour: 9,
    paint: { color: '#d23c3c', finish: 'gloss', rim: '#222', underglow: null },
    upgrades: { engine: 0, tires: 0, brakes: 0, nitro: 0, armor: 0 },
    equipped: { chassis: 'sedan', rims: 'stock', exhaust: 'stock', spoiler: false },
  };
}

export function defaultSettings(): SettingsV1 {
  return {
    version: 1,
    graphics: {
      preset: 'auto',
      shadowMap: 2048,
      viewChunks: 3,
      pixelRatio: 1.25,
      bloom: false,
      windowLights: true,
      particles: 1.0,
      reflections: false,
    },
    density: { traffic: 1.0, pedestrians: 1.0, props: 1.0 },
    weather: 'auto',
    police: 'on',
    audio: { master: 0.8, sfx: 0.8, engine: 0.7, ambient: 0.5, music: 0.4, muted: false },
    controls: { fov: 65, cameraShake: true, steeringSensitivity: 1.0, units: 'kmh' },
    display: { debug: false, minimapSize: 200, hudScale: 1.0 },
  };
}

class SaveManager {
  save: SaveV1;
  settings: SettingsV1;

  constructor() {
    this.save = readJson(KEY_SAVE, defaultSave());
    this.settings = readJson(KEY_SETTINGS, defaultSettings());
  }

  persistSave(): void { writeJson(KEY_SAVE, this.save); }
  persistSettings(): void { writeJson(KEY_SETTINGS, this.settings); }

  resetSave(): void {
    this.save = defaultSave();
    this.persistSave();
  }

  resetSettings(): void {
    this.settings = defaultSettings();
    this.persistSettings();
  }
}

export const Save = new SaveManager();