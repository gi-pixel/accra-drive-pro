// Synth-only audio. Buses: master -> sfx / engine / ambient / music.
// All sounds are generated — no asset files.

class AudioManager {
  ctx: AudioContext | null = null;
  master!: GainNode;
  sfx!: GainNode;
  engine!: GainNode;
  ambient!: GainNode;
  music!: GainNode;
  private started = false;

  /** Must be called from a user gesture (click/keydown) to satisfy autoplay. */
  init(): void {
    if (this.started) return;
    this.started = true;
    const Ctor = (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext);
    this.ctx = new Ctor();

    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.sfx = this.ctx.createGain();
    this.sfx.connect(this.master);
    this.engine = this.ctx.createGain();
    this.engine.connect(this.master);
    this.ambient = this.ctx.createGain();
    this.ambient.connect(this.master);
    this.music = this.ctx.createGain();
    this.music.connect(this.master);

    this.applyVolumes();
  }

  applyVolumes(): void {
    if (!this.ctx) return;
    // Import lazily to avoid a cycle.
    const s = (window as unknown as { __settings?: { audio: Record<string, number | boolean> } }).__settings;
    if (!s) return;
    const a = s.audio;
    if (a.muted) {
      this.master.gain.value = 0;
    } else {
      this.master.gain.value = a.master as number;
      this.sfx.gain.value = a.sfx as number;
      this.engine.gain.value = a.engine as number;
      this.ambient.gain.value = a.ambient as number;
      this.music.gain.value = a.music as number;
    }
  }

  /** Play a short synthesized blip. Phase 0 uses this for UI feedback. */
  blip(freq = 660, ms = 80, type: OscillatorType = 'sine'): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.15, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    osc.connect(g).connect(this.sfx);
    osc.start(t);
    osc.stop(t + ms / 1000 + 0.02);
  }
}

export const Audio = new AudioManager();