// HUD overlay — speed, controls hint, minimap. Phase 0 keeps the minimap that
// was in the base game; Phase 2 will replace it with the render-to-canvas map.
import { CONFIG } from '../config';
import type { Car } from '../car';
import type { ChaseCamera } from '../camera';

export class HUD {
  private root: HTMLDivElement;
  private speedEl: HTMLDivElement;
  private hintEl: HTMLDivElement;
  private minimapCanvas: HTMLCanvasElement;
  private minimapCtx: CanvasRenderingContext2D;
  private minimapVisible = true;
  private hintTimer = 0;
  visible = false;

  constructor() {
    const root = document.createElement('div');
    root.className = 'ui-layer';
    root.style.display = 'none';
    document.body.appendChild(root);
    this.root = root;

    const speedEl = document.createElement('div');
    speedEl.style.cssText = `
      position:absolute;bottom:24px;left:50%;transform:translateX(-50%);
      background:rgba(10,14,20,0.6);padding:8px 20px;border-radius:12px;
      font-size:30px;font-weight:700;letter-spacing:1px;
      text-shadow:0 2px 6px rgba(0,0,0,0.6);
      border:1px solid rgba(255,255,255,0.12);
    `;
    speedEl.textContent = '0 km/h';
    root.appendChild(speedEl);
    this.speedEl = speedEl;

    const hintEl = document.createElement('div');
    hintEl.style.cssText = `
      position:absolute;bottom:80px;left:50%;transform:translateX(-50%);
      background:rgba(10,14,20,0.55);padding:10px 18px;border-radius:10px;
      font-size:14px;line-height:1.5;text-align:center;
      transition:opacity 0.8s ease;
    `;
    hintEl.innerHTML =
      '<b>WASD / Arrows</b> drive · <b>Space</b> handbrake · <b>R</b> reset · <b>C</b> camera · <b>M</b> minimap · <b>Esc</b> pause';
    root.appendChild(hintEl);
    this.hintEl = hintEl;

    const mm = document.createElement('canvas');
    mm.width = 200;
    mm.height = 200;
    mm.style.cssText = `
      position:absolute;top:16px;right:16px;width:200px;height:200px;
      border-radius:12px;border:1px solid rgba(255,255,255,0.18);
      background:rgba(10,14,20,0.55);
    `;
    root.appendChild(mm);
    this.minimapCanvas = mm;
    this.minimapCtx = mm.getContext('2d')!;
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.root.style.display = v ? 'block' : 'none';
  }

  toggleMinimap(): void {
    this.minimapVisible = !this.minimapVisible;
    this.minimapCanvas.style.display = this.minimapVisible ? 'block' : 'none';
  }

  update(dt: number, car: Car, _camera: ChaseCamera, halfExtent: number): void {
    if (!this.visible) return;
    const kmh = Math.round(car.getSpeed() * 3.6);
    this.speedEl.textContent = `${kmh} km/h`;

    this.hintTimer += dt;
    if (this.hintTimer > CONFIG.hud.hintFadeSeconds) this.hintEl.style.opacity = '0';

    if (this.minimapVisible) this.drawMinimap(car, halfExtent);
  }

  private drawMinimap(car: Car, half: number): void {
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const scale = w / (half * 2);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(20,26,34,0.9)';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(120,140,160,0.35)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 12; i++) {
      const t = (i / 12) * w;
      ctx.beginPath(); ctx.moveTo(t, 0); ctx.lineTo(t, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, t); ctx.lineTo(w, t); ctx.stroke();
    }
    const p = car.getPosition();
    const r = car.chassisBody.rotation();
    const siny = 2 * (r.w * r.y + r.z * r.x);
    const cosy = 1 - 2 * (r.y * r.y + r.x * r.x);
    const yaw = Math.atan2(siny, cosy);
    const px = (p.x + half) * scale;
    const py = (p.z + half) * scale;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-yaw);
    ctx.fillStyle = '#ff5040';
    ctx.beginPath();
    ctx.moveTo(0, -8); ctx.lineTo(6, 6); ctx.lineTo(-6, 6); ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.stroke();
    ctx.restore();
  }
}