// Minimap + full-screen map. Renders the city once to an offscreen canvas,
// then draws a rotated viewport each frame. M toggles the full map with pan/zoom.
import { Save } from '../core/save';
import type { CityData, District } from '../world/types';
import type { Car } from '../car';

const DISTRICT_COLOURS: Record<District, string> = {
  downtown: '#5a7a9a',
  commercial: '#7a6a5a',
  residential: '#6a7a5a',
  industrial: '#6a6a6a',
  park: '#3a7a3a',
  waterfront: '#3a6a8a',
};

export class Minimap {
  private root: HTMLDivElement;
  private cornerCanvas: HTMLCanvasElement;
  private cornerCtx: CanvasRenderingContext2D;
  private fullCanvas: HTMLCanvasElement;
  private fullCtx: CanvasRenderingContext2D;
  private fullMapVisible = false;
  private worldCanvas: HTMLCanvasElement;
  private worldScale = 1; // px per metre in worldCanvas
  private cityData: CityData;
  private zoom = 1.0;
  private pan = { x: 0, z: 0 };
  private dragging = false;
  private lastMouse = { x: 0, y: 0 };

  constructor(city: CityData) {
    this.cityData = city;
    this.worldScale = 1.0; // 1 px per metre → 1600px canvas for 1.6km
    // Offscreen world render
    const wc = document.createElement('canvas');
    wc.width = city.size * this.worldScale;
    wc.height = city.size * this.worldScale;
    this.worldCanvas = wc;
    this.renderWorldToCanvas(city, wc.getContext('2d')!);

    // Corner minimap
    const root = document.createElement('div');
    root.style.cssText = 'position:fixed;top:16px;right:16px;pointer-events:none;z-index:20;';
    document.body.appendChild(root);
    this.root = root;

    const c = document.createElement('canvas');
    c.width = 200;
    c.height = 200;
    c.style.cssText =
      'width:200px;height:200px;border-radius:12px;border:1px solid rgba(255,255,255,0.18);' +
      'background:rgba(10,14,20,0.55);backdrop-filter:blur(4px);display:block;';
    root.appendChild(c);
    this.cornerCanvas = c;
    this.cornerCtx = c.getContext('2d')!;

    // Full-screen map
    const full = document.createElement('canvas');
    full.width = window.innerWidth;
    full.height = window.innerHeight;
    full.style.cssText =
      'position:fixed;inset:0;background:rgba(5,8,14,0.85);backdrop-filter:blur(8px);' +
      'display:none;z-index:30;cursor:grab;';
    document.body.appendChild(full);
    this.fullCanvas = full;
    this.fullCtx = full.getContext('2d')!;

    // Interactions on full map
    full.addEventListener('mousedown', (e) => {
      this.dragging = true;
      this.lastMouse.x = e.clientX;
      this.lastMouse.y = e.clientY;
      full.style.cursor = 'grabbing';
    });
    window.addEventListener('mouseup', () => {
      this.dragging = false;
      full.style.cursor = 'grab';
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.dragging || !this.fullMapVisible) return;
      const dx = e.clientX - this.lastMouse.x;
      const dy = e.clientY - this.lastMouse.y;
      this.pan.x -= dx / this.zoom / this.worldScale;
      this.pan.z -= dy / this.zoom / this.worldScale;
      this.lastMouse.x = e.clientX;
      this.lastMouse.y = e.clientY;
    });
    full.addEventListener('wheel', (e) => {
      if (!this.fullMapVisible) return;
      e.preventDefault();
      this.zoom = Math.max(0.3, Math.min(3.0, this.zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
    }, { passive: false });
    window.addEventListener('resize', () => {
      full.width = window.innerWidth;
      full.height = window.innerHeight;
    });
  }

  toggleFull(): void {
    this.fullMapVisible = !this.fullMapVisible;
    this.fullCanvas.style.display = this.fullMapVisible ? 'block' : 'none';
    if (!this.fullMapVisible) {
      this.pan = { x: 0, z: 0 };
      this.zoom = 1;
    }
  }

  get isFullOpen(): boolean { return this.fullMapVisible; }

  setVisible(v: boolean): void {
    this.root.style.display = v ? 'block' : 'none';
  }

  toggleMinimap(): void {
    const cur = Save.settings.display.minimapSize;
    Save.settings.display.minimapSize = cur === 200 ? 0 : cur || 200;
    this.root.style.display = Save.settings.display.minimapSize > 0 ? 'block' : 'none';
    Save.persistSettings();
  }

  update(car: Car): void {
    if (Save.settings.display.minimapSize > 0 && this.root.style.display !== 'none') {
      this.drawCorner(car);
    }
    if (this.fullMapVisible) {
      this.drawFull(car);
    }
  }

  private drawCorner(car: Car): void {
    const ctx = this.cornerCtx;
    const w = this.cornerCanvas.width;
    const h = this.cornerCanvas.height;
    const p = car.getPosition();
    const r = car.chassisBody.rotation();
    const siny = 2 * (r.w * r.y + r.z * r.x);
    const cosy = 1 - 2 * (r.y * r.y + r.x * r.x);
    const yaw = Math.atan2(siny, cosy);

    // Scale: show 300m of city around the car
    const metresShown = 300;
    const pxPerM = w / metresShown;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(20,26,34,0.9)';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    // Rotate so car heading is up
    ctx.translate(w / 2, h / 2);
    ctx.rotate(yaw); // world yaw maps to screen; +yaw rotates the map opposite
    ctx.scale(pxPerM, pxPerM);
    // Translate world so the car is at the center
    ctx.translate(-p.x, -p.z);
    // The world canvas is rendered with (0,0) at top-left = (-size/2, -size/2)
    // in world coords. Draw it centered on the car.
    const half = this.cityData.size / 2;
    ctx.drawImage(this.worldCanvas, -half, -half, this.cityData.size, this.cityData.size);
    // Car dot
    ctx.fillStyle = '#ff5040';
    ctx.beginPath();
    ctx.arc(p.x, p.z, 4 / pxPerM, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Landmark icons
    this.drawLandmarksOnView(ctx, w, h, p, yaw, pxPerM);
    // Border
    ctx.strokeStyle = 'rgba(255,255,255,0.15)';
    ctx.lineWidth = 1;
    ctx.strokeRect(0, 0, w, h);
  }

  private drawFull(car: Car): void {
    const ctx = this.fullCtx;
    const w = this.fullCanvas.width;
    const h = this.fullCanvas.height;
    const p = car.getPosition();

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(5,8,14,0.85)';
    ctx.fillRect(0, 0, w, h);

    // Fit the world to the screen with zoom
    const baseScale = Math.min(w, h) / this.cityData.size;
    const s = baseScale * this.zoom;
    const half = this.cityData.size / 2;

    ctx.save();
    ctx.translate(w / 2 + this.pan.x * s, h / 2 + this.pan.z * s);
    ctx.scale(s, s);
    ctx.drawImage(this.worldCanvas, -half, -half, this.cityData.size, this.cityData.size);

    // Car dot
    ctx.fillStyle = '#ff5040';
    ctx.beginPath();
    ctx.arc(p.x, p.z, 6 / s, 0, Math.PI * 2);
    ctx.fill();

    // Landmarks
    for (const lm of this.cityData.landmarks) {
      ctx.fillStyle = '#ffcc44';
      ctx.beginPath();
      ctx.arc(lm.x, lm.z, 8 / s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#000';
      ctx.font = `${10 / s}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lm.name.slice(0, 1), lm.x, lm.z);
    }
    ctx.restore();

    // Legend
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = '14px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('M: close · drag: pan · scroll: zoom', 20, 20);
  }

  private drawLandmarksOnView(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    carPos: { x: number; z: number },
    yaw: number,
    pxPerM: number,
  ): void {
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    for (const lm of this.cityData.landmarks) {
      const dx = lm.x - carPos.x;
      const dz = lm.z - carPos.z;
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      const sx = w / 2 + lx * pxPerM;
      const sy = h / 2 + lz * pxPerM;
      if (sx < 0 || sy < 0 || sx > w || sy > h) continue;
      ctx.fillStyle = '#ffcc44';
      ctx.beginPath();
      ctx.arc(sx, sy, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private renderWorldToCanvas(city: CityData, ctx: CanvasRenderingContext2D): void {
    const s = this.worldScale;
    const size = city.size;
    const half = size / 2;
    // Base background
    ctx.fillStyle = '#1a222c';
    ctx.fillRect(0, 0, size * s, size * s);

    // Lots
    for (const lot of city.lots) {
      ctx.fillStyle = DISTRICT_COLOURS[lot.district];
      const x = (lot.x + half) * s;
      const z = (lot.z + half) * s;
      ctx.fillRect(x - (lot.w * s) / 2, z - (lot.d * s) / 2, lot.w * s, lot.d * s);
    }

    // Water
    for (const r of city.waterRects) {
      ctx.fillStyle = '#2a5a7a';
      const x = (r.x + half) * s;
      const z = (r.z + half) * s;
      ctx.fillRect(x - (r.w * s) / 2, z - (r.d * s) / 2, r.w * s, r.d * s);
    }

    // Roads
    for (const e of city.roads.edges) {
      const a = city.roads.nodes[e.a];
      const b = city.roads.nodes[e.b];
      ctx.strokeStyle =
        e.kind === 'highway' ? '#ffaa33'
          : e.kind === 'avenue' ? '#dddddd'
            : e.kind === 'street' ? '#aaaaaa'
              : '#777777';
      ctx.lineWidth = Math.max(1, e.width * s * 0.6);
      ctx.beginPath();
      ctx.moveTo((a.x + half) * s, (a.z + half) * s);
      ctx.lineTo((b.x + half) * s, (b.z + half) * s);
      ctx.stroke();
    }
  }
}