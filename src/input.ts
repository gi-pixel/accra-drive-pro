// Analog-capable input. Keyboard maps to ±1/0/1; gamepad/touch (Phase 7) will
// write the same analog fields. Legacy boolean getters are preserved so any
// existing code that reads input.accelerate / .brake / .steerLeft still works.

export class Input {
  private keys = new Set<string>();
  private pressed = new Set<string>();

  // Analog fields (source of truth). +steer = left (matches car.ts convention).
  steer = 0;
  throttle = 0;
  brakeAnalog = 0;
  handbrake = false;
  boost = false;

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      const k = this.normalize(e.key);
      if (!this.keys.has(k)) this.pressed.add(k);
      this.keys.add(k);
      this.recompute();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(this.normalize(e.key));
      this.recompute();
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.pressed.clear();
      this.recompute();
    });
  }

  private normalize(key: string): string {
    return key.length === 1 ? key.toLowerCase() : key;
  }

  private recompute(): void {
    const left = this.keys.has('a') || this.keys.has('ArrowLeft');
    const right = this.keys.has('d') || this.keys.has('ArrowRight');
    // Keyboard steering is binary; gamepad/touch will overwrite these later.
    this.steer = (left ? 1 : 0) + (right ? -1 : 0);
    this.throttle = (this.keys.has('w') || this.keys.has('ArrowUp')) ? 1 : 0;
    this.brakeAnalog = (this.keys.has('s') || this.keys.has('ArrowDown')) ? 1 : 0;
    this.handbrake = this.keys.has(' ');
    this.boost = this.keys.has('Shift');
  }

  isDown(...keys: string[]): boolean {
    for (const k of keys) if (this.keys.has(k)) return true;
    return false;
  }

  wasPressed(key: string): boolean {
    return this.pressed.has(key);
  }

  endFrame(): void {
    this.pressed.clear();
  }

  // --- Legacy boolean getters (kept so nothing else breaks) ---
  get accelerate(): boolean { return this.throttle > 0; }
  get brake(): boolean { return this.brakeAnalog > 0; }
  get steerLeft(): boolean { return this.steer > 0; }
  get steerRight(): boolean { return this.steer < 0; }
}