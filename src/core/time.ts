// Game clock. Fixed-step accumulator lives here so pause (Time.scale = 0)
// freezes everything uniformly.
import { CONFIG } from '../config';

class TimeManager {
  /** Real seconds since last frame (clamped). */
  rawDt = 0;
  /** Scaled dt (rawDt * scale). Use for gameplay that should pause. */
  dt = 0;
  /** Total elapsed scaled seconds since start. Advances with dt. */
  now = 0;
  /** 0 = paused, 1 = normal, 2 = fast forward. */
  scale = 1;

  /** Fixed physics step length in seconds. */
  readonly fixedStep = CONFIG.world.fixedStep;
  /** Accumulator feeding fixed steps. */
  private accumulator = 0;
  /** In-game hour (0..24). Owned by day/night system in Phase 3, exposed here. */
  hour = 9;

  /** Call once per animation frame with the real elapsed seconds. */
  tick(realDt: number): void {
    // Clamp huge dt (tab-out). 0.25 s is the same clamp as main.ts used.
    this.rawDt = Math.min(realDt, 0.25);
    this.dt = this.rawDt * this.scale;
    this.now += this.dt;
  }

  /** Drain up to N fixed steps this frame. Returns how many fired. */
  consumeFixedSteps(maxSteps = 5): number {
    if (this.scale === 0) return 0;
    this.accumulator += this.dt;
    let n = 0;
    while (this.accumulator >= this.fixedStep && n < maxSteps) {
      this.accumulator -= this.fixedStep;
      n++;
    }
    return n;
  }

  reset(): void {
    this.accumulator = 0;
    this.now = 0;
  }
}

export const Time = new TimeManager();