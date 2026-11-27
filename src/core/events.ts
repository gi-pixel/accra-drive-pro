// Typed event bus. Systems talk through this, never import each other.

export type V3 = { x: number; y: number; z: number };

export type GameEvents = {
  'car:impact': { force: number; point: V3; other: 'building' | 'prop' | 'traffic' | 'ped' | 'police' | 'ramp' | 'parked' | 'ground' };
  'car:drift': { slip: number; wheelPositions: V3[] };
  'car:landed': { airtime: number; distance: number; maxHeight: number };
  'prop:broken': { kind: string; pos: V3 };
  'coin:collected': { value: number; kind: 'coin' | 'star'; id: string };
  'mission:started': { id: string };
  'mission:completed': { id: string; reward: number; stars: number };
  'mission:failed': { id: string; reason: string };
  'police:wanted': { level: number };
  'time:hour': { hour: number };
  'weather:changed': { from: string; to: string };
  'game:state': { state: GameState };
  'settings:changed': { key: string };
  'toast': { text: string; ms?: number };
};

export type GameState = 'loading' | 'menu' | 'playing' | 'paused' | 'busted';

type Handler<K extends keyof GameEvents> = (payload: GameEvents[K]) => void;

class EventBus {
  private handlers = new Map<string, Set<(p: unknown) => void>>();

  on<K extends keyof GameEvents>(k: K, fn: Handler<K>): () => void {
    let set = this.handlers.get(k as string);
    if (!set) {
      set = new Set();
      this.handlers.set(k as string, set);
    }
    set.add(fn as (p: unknown) => void);
    return () => set!.delete(fn as (p: unknown) => void);
  }

  emit<K extends keyof GameEvents>(k: K, payload: GameEvents[K]): void {
    const set = this.handlers.get(k as string);
    if (!set) return;
    for (const fn of set) fn(payload);
  }
}

export const Events = new EventBus();