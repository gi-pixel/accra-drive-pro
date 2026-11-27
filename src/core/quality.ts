// Auto-quality: measures rolling frame time, drops/raises preset within bounds.
// Never runs when the player picked a non-auto preset.

import { Save } from './save';
import { applyPreset, type GraphicsPreset } from './settings';
import { Events } from './events';
import { Time } from './time';

const ORDER: Exclude<GraphicsPreset, 'auto'>[] = ['low', 'medium', 'high', 'ultra'];

class QualityManager {
  private samples: number[] = [];
  private sinceLastChange = 0;
  private lastTickNow = 0;

  tick(): void {
    const s = Save.settings.graphics;
    if (s.preset !== 'auto') return;

    const now = Time.now;
    const dt = now - this.lastTickNow;
    this.lastTickNow = now;
    if (dt <= 0) return;
    this.sinceLastChange += dt;

    this.samples.push(dt);
    // Keep a ~3-second window at 60 fps worth of frames.
    while (this.samples.length > 180) this.samples.shift();

    if (this.samples.length < 60 || this.sinceLastChange < 10) return;

    const avg = this.samples.reduce((a, b) => a + b, 0) / this.samples.length;
    // Roughly: 20 ms => 50 fps, 10 ms => 100 fps.
    const current = this.currentTier();
    if (avg > 0.020 && current > 0) {
      applyPreset(ORDER[current - 1]);
      this.samples.length = 0;
      this.sinceLastChange = 0;
      Events.emit('toast', { text: `Graphics: ${ORDER[current - 1]}` });
    } else if (avg < 0.010 && current < ORDER.length - 1) {
      applyPreset(ORDER[current + 1]);
      this.samples.length = 0;
      this.sinceLastChange = 0;
      Events.emit('toast', { text: `Graphics: ${ORDER[current + 1]}` });
    }
  }

  private currentTier(): number {
    const p = Save.settings.graphics.shadowMap;
    if (p === 0) return 0;
    if (p === 1024) return 1;
    if (p === 2048) return 2;
    return 3;
  }
}

export const Quality = new QualityManager();