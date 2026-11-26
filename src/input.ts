// Keyboard state manager.

export class Input {
  private keys = new Set<string>();
  // One-shot presses (consumed by handlers)
  private pressedThisFrame = new Set<string>();

  constructor() {
    window.addEventListener('keydown', (e) => {
      // Prevent page scroll on arrows / space
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) {
        e.preventDefault();
      }
      const k = this.normalize(e.key);
      if (!this.keys.has(k)) this.pressedThisFrame.add(k);
      this.keys.add(k);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(this.normalize(e.key));
    });
    window.addEventListener('blur', () => this.keys.clear());
  }

  private normalize(key: string): string {
    return key.length === 1 ? key.toLowerCase() : key;
  }

  isDown(...keys: string[]): boolean {
    for (const k of keys) if (this.keys.has(k)) return true;
    return false;
  }

  wasPressed(key: string): boolean {
    return this.pressedThisFrame.has(key);
  }

  // Call at end of frame to clear one-shot presses.
  endFrame(): void {
    this.pressedThisFrame.clear();
  }

  // --- Semantic getters ---
  get accelerate(): boolean { return this.isDown('w', 'ArrowUp'); }
  get brake(): boolean { return this.isDown('s', 'ArrowDown'); }
  get steerLeft(): boolean { return this.isDown('a', 'ArrowLeft'); }
  get steerRight(): boolean { return this.isDown('d', 'ArrowRight'); }
  get handbrake(): boolean { return this.isDown(' '); }
}