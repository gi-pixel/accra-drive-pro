import { CONFIG } from './config';
import type { Car } from './car';
import type { City } from './city';
import type { ChaseCamera } from './camera';

export class HUD {
  private root: HTMLDivElement;
  private speedEl: HTMLDivElement;
  private hintEl: HTMLDivElement;
  private minimapCanvas: HTMLCanvasElement;
  private minimapCtx: CanvasRenderingContext2D;
  private minimapVisible = true;
  private hintTimer = 0;
  private city: City;

  constructor(city: City) {
    this.city = city;

    const root = document.createElement('div');
    root.style.cssText = `
      position: fixed; inset: 0; pointer-events: none;
      font-family: 'Segoe UI', system-ui, sans-serif; color: #fff;
      user-select: none;
    `;
    document.body.appendChild(root);
    this.root = root;

    // Speedometer (bottom center)
    const speedEl = document.createElement('div');
    speedEl.style.cssText = `
      position: absolute; bottom: 24px; left: 50%; transform: translateX(-50%);
      background: rgba(10,14,20,0.6); padding: 8px 20px; border-radius: 12px;
      font-size: 30px; font-weight: 700; letter-spacing: 1px;
      text-shadow: 0 2px 6px rgba(0,0,0,0.6); backdrop-filter: blur(6px);
      border: 1px solid rgba(255,255,255,0.12);
    `;
    speedEl.textContent = '0 km/h';
    root.appendChild(speedEl);
    this.speedEl = speedEl;

    // Controls hint (center bottom-ish)
    const hintEl = document.createElement('div');
    hintEl.style.cssText = `
      position: absolute; bottom: 80px; left: 50%; transform: translateX(-50%);
      background: rgba(10,14,20,0.55); padding: 10px 18px; border-radius: 10px;
      font-size: 14px; line-height: 1.5; text-align: center;
      transition: opacity 0.8s ease; border: 1px solid rgba(255,255,255,0.1);
    `;
    hintEl.innerHTML = `
      <b>WASD / Arrows</b> drive &nbsp;·&nbsp; <b>Space</b> handbrake &nbsp;·&nbsp;
      <b>R</b> reset &nbsp;·&nbsp; <b>C</b> camera &nbsp;·&nbsp; <b>M</b> minimap
    `;
    root.appendChild(hintEl);
    this.hintEl = hintEl;

    // Minimap (top-right)
    const mm = document.createElement('canvas');
    mm.width = 200;
    mm.height = 200;
    mm.style.cssText = `
      position: absolute; top: 16px; right: 16px; width: 200px; height: 200px;
      border-radius: 12px; border: 1px solid rgba(255,255,255,0.18);
      background: rgba(10,14,20,0.55); backdrop-filter: blur(4px);
    `;
    root.appendChild(mm);
    this.minimapCanvas = mm;
    this.minimapCtx = mm.getContext('2d')!;
  }

  toggleMinimap(): void {
    this.minimapVisible = !this.minimapVisible;
    this.minimapCanvas.style.display = this.minimapVisible ? 'block' : 'none';
  }

  update(dt: number, car: Car, _camera: ChaseCamera): void {
    // Speed
    const kmh = Math.round(car.getSpeed() * 3.6);
    this.speedEl.textContent = `${kmh} km/h`;

    // Hint fade
    this.hintTimer += dt;
    if (this.hintTimer > CONFIG.hud.hintFadeSeconds) {
      this.hintEl.style.opacity = '0';
    }

    // Minimap
    if (this.minimapVisible) {
      this.drawMinimap(car);
    }
  }

  private drawMinimap(car: Car): void {
    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const half = this.city.halfExtent;
    const scale = w / (half * 2);

    // Background
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(20,26,34,0.9)';
    ctx.fillRect(0, 0, w, h);

    // Roads (grid lines)
    ctx.strokeStyle = 'rgba(120,140,160,0.35)';
    ctx.lineWidth = 2;
    const grid = this.city.gridSize;
    for (let i = 0; i <= grid; i++) {
      const t = (i / grid) * w;
      ctx.beginPath();
      ctx.moveTo(t, 0);
      ctx.lineTo(t, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, t);
      ctx.lineTo(w, t);
      ctx.stroke();
    }

    // Car position + heading
    const p = car.getPosition();
    const r = car.chassisBody.rotation();
    const q = { x: r.x, y: r.y, z: r.z, w: r.w };
    // Extract yaw from quaternion
    const siny = 2 * (q.w * q.y + q.z * q.x);
    const cosy = 1 - 2 * (q.y * q.y + q.x * q.x);
    const yaw = Math.atan2(siny, cosy);

    const px = (p.x + half) * scale;
    const py = (p.z + half) * scale;

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-yaw); // canvas Y down; car forward -Z => up
    // Car triangle pointing "up" (forward)
    ctx.fillStyle = '#ff5040';
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6, 6);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }
}