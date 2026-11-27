// Canvas-generated textures. Every function returns a THREE.Texture and caches
// by key, so calling the same generator twice is free. All textures use
// deterministic seeded noise via core/rng so the city is reproducible.
import * as THREE from 'three';
import { mulberry32 } from '../core/rng';

const cache = new Map<string, THREE.Texture>();

// Returns just the 2D context — the canvas is always reachable via ctx.canvas
// (finish() uses that). Callers never need the element itself.
function makeCanvas(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c.getContext('2d')!;
}

function finish(
  key: string,
  ctx: CanvasRenderingContext2D,
  opts: { repeat?: [number, number]; srgb?: boolean; wrap?: THREE.Wrapping } = {},
): THREE.Texture {
  const tex = new THREE.CanvasTexture(ctx.canvas);
  tex.wrapS = tex.wrapT = opts.wrap ?? THREE.RepeatWrapping;
  if (opts.repeat) tex.repeat.set(opts.repeat[0], opts.repeat[1]);
  tex.anisotropy = 4;
  if (opts.srgb !== false) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cache.set(key, tex);
  return tex;
}

// ---------- Asphalt ----------
export function asphaltTexture(): THREE.Texture {
  const key = 'asphalt';
  const hit = cache.get(key);
  if (hit) return hit;
  const ctx = makeCanvas(512, 512);
  const rng = mulberry32(0xa5b1);
  // Base
  ctx.fillStyle = '#2a2a2e';
  ctx.fillRect(0, 0, 512, 512);
  // Coarse gravel speckle
  for (let i = 0; i < 9000; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const v = 20 + Math.floor(rng() * 40);
    ctx.fillStyle = `rgba(${v},${v},${v + 4},${0.4 + rng() * 0.4})`;
    ctx.fillRect(x, y, 1 + rng() * 2, 1 + rng() * 2);
  }
  // Darker tire-wear bands
  ctx.fillStyle = 'rgba(10,10,12,0.35)';
  ctx.fillRect(60, 0, 90, 512);
  ctx.fillRect(360, 0, 90, 512);
  // Random cracks
  ctx.strokeStyle = 'rgba(15,15,18,0.7)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 14; i++) {
    ctx.beginPath();
    let x = rng() * 512;
    let y = rng() * 512;
    ctx.moveTo(x, y);
    for (let s = 0; s < 20; s++) {
      x += (rng() - 0.5) * 18;
      y += (rng() - 0.5) * 18;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return finish(key, ctx, { repeat: [4, 4] });
}

// ---------- Sidewalk slabs ----------
export function sidewalkTexture(): THREE.Texture {
  const key = 'sidewalk';
  const hit = cache.get(key);
  if (hit) return hit;
  const ctx = makeCanvas(256, 256);
  ctx.fillStyle = '#6a6a70';
  ctx.fillRect(0, 0, 256, 256);
  const rng = mulberry32(0x5ce1);
  for (let i = 0; i < 4000; i++) {
    const v = 90 + Math.floor(rng() * 50);
    ctx.fillStyle = `rgba(${v},${v},${v + 2},0.5)`;
    ctx.fillRect(rng() * 256, rng() * 256, 2, 2);
  }
  // Slab grid lines
  ctx.strokeStyle = 'rgba(30,30,34,0.75)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 4; i++) {
    const p = (i / 4) * 256;
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(256, p); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, 256); ctx.stroke();
  }
  return finish(key, ctx, { repeat: [2, 2] });
}

// ---------- Zebra crosswalk (used on a plane decal) ----------
export function crosswalkTexture(): THREE.Texture {
  const key = 'crosswalk';
  const hit = cache.get(key);
  if (hit) return hit;
  const ctx = makeCanvas(256, 64);
  ctx.clearRect(0, 0, 256, 64);
  ctx.fillStyle = 'rgba(230,230,220,0.95)';
  const stripeW = 16;
  const gap = 16;
  for (let x = 8; x < 256; x += stripeW + gap) {
    ctx.fillRect(x, 6, stripeW, 52);
  }
  return finish(key, ctx, { wrap: THREE.ClampToEdgeWrapping, srgb: true });
}

// ---------- Facade atlas ----------
// Returns { map, emissiveMap }. The emissive map has lit windows in warm yellow;
// a per-material uniform `uNightLit` will fade it in (Phase 3).
export interface FacadeAtlas {
  map: THREE.Texture;
  emissive: THREE.Texture;
}

export function facadeAtlas(variant: 0 | 1 | 2): FacadeAtlas {
  const key = `facade-${variant}`;
  const cached = cache.get(key) as unknown as FacadeAtlas | undefined;
  if (cached) return cached;

  const W = 512;
  const H = 512;
  const ctx = makeCanvas(W, H);
  const cte = makeCanvas(W, H);
  const rng = mulberry32(0xfa00 + variant * 91);

  // Background wall
  const wallCols = ['#8a8f98', '#9a8a7a', '#7a8a92', '#8f8f8f', '#9c8f7a'][variant % 5];
  ctx.fillStyle = wallCols;
  ctx.fillRect(0, 0, W, H);
  cte.fillStyle = '#000000';
  cte.fillRect(0, 0, W, H);

  // Window grid
  const cols = 6;
  const rows = 8;
  const cellW = W / cols;
  const cellH = H / rows;
  const frameThick = 4;

  for (let r = 0; r < rows; r++) {
    // Floor banding
    if (r % 3 === 0) {
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(0, r * cellH, W, 2);
    }
    for (let col = 0; col < cols; col++) {
      const x = col * cellW + cellW * 0.18;
      const y = r * cellH + cellH * 0.18;
      const w = cellW * 0.64;
      const h = cellH * 0.6;
      // Frame
      ctx.fillStyle = '#3a3a40';
      ctx.fillRect(x - frameThick, y - frameThick, w + frameThick * 2, h + frameThick * 2);
      // Glass (dark blue-ish, varied)
      const glassShade = 40 + Math.floor(rng() * 40);
      ctx.fillStyle = `rgb(${glassShade},${glassShade + 8},${glassShade + 22})`;
      ctx.fillRect(x, y, w, h);
      // Sill
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(x - frameThick, y + h + frameThick, w + frameThick * 2, 2);

      // Emissive window: random warm, some off
      if (rng() < 0.55) {
        const warm = rng();
        const r0 = 200 + Math.floor(warm * 55);
        const g0 = 160 + Math.floor(warm * 60);
        const b0 = 90 + Math.floor(warm * 60);
        cte.fillStyle = `rgb(${r0},${g0},${b0})`;
        cte.fillRect(x, y, w, h);
      }
    }
  }

  const map = finish(key + '-map', ctx, { repeat: [1, 1] });
  const emissive = finish(key + '-em', cte, { repeat: [1, 1] });
  const result: FacadeAtlas = { map, emissive };
  cache.set(key, result as unknown as THREE.Texture);
  return result;
}

// ---------- Glow sprite (soft radial) ----------
export function glowSprite(): THREE.Texture {
  const key = 'glow';
  const hit = cache.get(key);
  if (hit) return hit;
  const ctx = makeCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,240,200,0.55)');
  grad.addColorStop(1, 'rgba(255,220,160,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return finish(key, ctx, { wrap: THREE.ClampToEdgeWrapping, srgb: true });
}

// ---------- Tree bark ----------
export function barkTexture(): THREE.Texture {
  const key = 'bark';
  const hit = cache.get(key);
  if (hit) return hit;
  const ctx = makeCanvas(128, 256);
  ctx.fillStyle = '#5a3d22';
  ctx.fillRect(0, 0, 128, 256);
  const rng = mulberry32(0xbab0);
  for (let i = 0; i < 300; i++) {
    const v = 30 + Math.floor(rng() * 40);
    ctx.fillStyle = `rgba(${v},${v * 0.7},${v * 0.4},0.6)`;
    ctx.fillRect(rng() * 128, rng() * 256, 1, 4 + rng() * 16);
  }
  return finish(key, ctx, { repeat: [1, 2] });
}

// ---------- Tree canopy (leafy noise) ----------
export function canopyTexture(): THREE.Texture {
  const key = 'canopy';
  const hit = cache.get(key);
  if (hit) return hit;
  const ctx = makeCanvas(128, 128);
  ctx.fillStyle = '#2f6b2c';
  ctx.fillRect(0, 0, 128, 128);
  const rng = mulberry32(0xcaa0);
  for (let i = 0; i < 1200; i++) {
    const v = 30 + Math.floor(rng() * 60);
    ctx.fillStyle = `rgba(${v * 0.4},${v},${v * 0.35},0.7)`;
    ctx.fillRect(rng() * 128, rng() * 128, 2, 2);
  }
  return finish(key, ctx, { repeat: [2, 2] });
}

// ---------- Water normal (two scroll layers driven by shader) ----------
export function waterNormal(): THREE.Texture {
  const key = 'water-n';
  const hit = cache.get(key);
  if (hit) return hit;
  const ctx = makeCanvas(256, 256);
  const img = ctx.createImageData(256, 256);
  const rng = mulberry32(0x7a7e);
  // Simple value-noise-ish bump in tangent space
  const seed = new Float32Array(256 * 256);
  for (let i = 0; i < seed.length; i++) seed[i] = rng();
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4;
      const h = seed[y * 256 + x];
      const hx = seed[y * 256 + ((x + 1) & 255)];
      const hy = seed[((y + 1) & 255) * 256 + x];
      const nx = (hx - h) * 6;
      const ny = (hy - h) * 6;
      img.data[i] = Math.max(0, Math.min(255, 128 + nx * 60));
      img.data[i + 1] = Math.max(0, Math.min(255, 128 + ny * 60));
      img.data[i + 2] = 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // Use ctx.canvas rather than a local `c` — same as finish() does.
  const tex = new THREE.CanvasTexture(ctx.canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  tex.needsUpdate = true;
  cache.set(key, tex);
  return tex;
}

// ---------- Parked-car atlas (6 variants as coloured boxes; used as tint) ----------
// For Phase 2 we just tint a shared box mesh per instance, so this is only the
// wheel-side texture — a simple tire tread.
export function tireTexture(): THREE.Texture {
  const key = 'tire';
  const hit = cache.get(key);
  if (hit) return hit;
  const ctx = makeCanvas(64, 64);
  ctx.fillStyle = '#151515';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#2a2a2a';
  for (let y = 4; y < 64; y += 12) ctx.fillRect(0, y, 64, 6);
  return finish(key, ctx, { repeat: [1, 1] });
}