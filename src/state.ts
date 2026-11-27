// Game state machine. `loading -> menu -> playing <-> paused -> (busted)`.
import { Events, type GameState } from './core/events';
import { Time } from './core/time';

class StateManager {
  private _state: GameState = 'loading';
  get state(): GameState { return this._state; }

  set(next: GameState): void {
    if (this._state === next) return;
    this._state = next;
    // Pause freezes the game clock.
    Time.scale = next === 'paused' ? 0 : 1;
    Events.emit('game:state', { state: next });
  }
}

export const GameStateMachine = new StateManager();