// Main menu overlay. Buttons route to callbacks registered by main.ts.
import { Audio } from '../core/audio';
import { GameStateMachine } from '../state';

export interface MenuActions {
  startFreeRoam(): void;
  openSettings(): void;
}

export class MainMenu {
  private overlay: HTMLDivElement;

  constructor(actions: MenuActions) {
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.style.display = 'none';
    overlay.innerHTML = `
      <div class="panel" style="min-width:320px;text-align:center;">
        <div style="font-size:26px;font-weight:700;letter-spacing:2px;margin-bottom:8px;">ARCADE CITY</div>
        <div style="font-size:13px;opacity:0.65;margin-bottom:20px;">Phase 0 — Foundations</div>
        <button class="btn primary" id="btn-free">Free Roam</button>
        <button class="btn" id="btn-settings">Settings</button>
        <div style="font-size:11px;opacity:0.45;margin-top:18px;">
          WASD drive · Space handbrake · C camera · M minimap · Esc pause
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    this.overlay = overlay;

    overlay.querySelector('#btn-free')!.addEventListener('click', () => {
      Audio.init();
      Audio.blip(880, 60, 'triangle');
      actions.startFreeRoam();
    });
    overlay.querySelector('#btn-settings')!.addEventListener('click', () => {
      Audio.init();
      Audio.blip(660, 60, 'sine');
      actions.openSettings();
    });
  }

  show(): void {
    this.overlay.style.display = 'flex';
    GameStateMachine.set('menu');
  }

  hide(): void {
    this.overlay.style.display = 'none';
  }
}