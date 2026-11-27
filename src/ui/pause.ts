// Pause overlay. Esc toggles; main.ts wires the callbacks.
import { GameStateMachine } from '../state';

export interface PauseActions {
  resume(): void;
  restart(): void;
  quitToMenu(): void;
}

export class PauseScreen {
  private overlay: HTMLDivElement;
  visible = false;

  constructor(private actions: PauseActions) {
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.style.display = 'none';
    overlay.innerHTML = `
      <div class="panel" style="min-width:280px;text-align:center;">
        <div style="font-size:22px;font-weight:700;margin-bottom:14px;">Paused</div>
        <button class="btn primary" id="btn-resume">Resume</button><br/>
        <button class="btn" id="btn-restart">Restart (Reset car)</button><br/>
        <button class="btn" id="btn-quit">Quit to Menu</button>
      </div>
    `;
    document.body.appendChild(overlay);
    this.overlay = overlay;
    overlay.querySelector('#btn-resume')!.addEventListener('click', () => this.resume());
    overlay.querySelector('#btn-restart')!.addEventListener('click', () => {
      this.hide();
      actions.restart();
    });
    overlay.querySelector('#btn-quit')!.addEventListener('click', () => {
      this.hide();
      actions.quitToMenu();
    });
  }

  show(): void {
    this.visible = true;
    this.overlay.style.display = 'flex';
    GameStateMachine.set('paused');
  }

  hide(): void {
    this.visible = false;
    this.overlay.style.display = 'none';
  }

  private resume(): void {
    this.hide();
    GameStateMachine.set('playing');
    this.actions.resume();
  }

  toggle(): void {
    if (this.visible) this.resume();
    else this.show();
  }
}