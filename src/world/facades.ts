// Procedural facade textures + a box builder that tiles them at real-world scale.
//
// Why this design:
//  - ONE shared texture/material per facade kind (6 total) => almost no extra draw calls.
//  - Per-building variety comes from a tint stored in VERTEX COLOURS (multiplied
//    with the neutral texture), plus a darkening gradient near the ground (cheap AO).
//  - UVs are scaled per face so windows are always the same physical size and
//    never get cut off at the edges (cells are snapped to whole numbers).
import * as THREE from 'three';
import { mulberry32 } from '../core/rng';

export type FacadeKind = 'glass' | 'office' | 'brick' | 'house' | 'industrial' | 'loft';

interface FacadeDef {
  cellW: number; // metres covered by one texture tile horizontally
  cellH: number; // metres covered by one texture tile vertically (one floor, usually)
  roughness: number;
  metalness: number;
  draw: (ctx: CanvasRenderingContext2D, s: number) => void;
}

const S = 128; // texture tile size in px

function glassPane(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, '#3a566f');
  g.addColorStop(1, '#16222f');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  // soft diagonal reflection streak
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.1, y);
  ctx.lineTo(x + w * 0.45, y);
  ctx.lineTo(x + w * 0.1, y + h * 0.7);
  ctx.closePath();
  ctx.fill();
}

const DEFS: Record<FacadeKind, FacadeDef> = {
  // Downtown curtain wall: big glass panes, thin mullion, floor slab band.
  glass: {
    cellW: 3.0, cellH: 3.6, roughness: 0.35, metalness: 0.1,
    draw(ctx, s) {
      ctx.fillStyle = '#d4dae0';
      ctx.fillRect(0, 0, s, s);
      glassPane(ctx, 5, 5, s - 10, s - 28);
      ctx.fillStyle = '#b4bcc4';
      ctx.fillRect(s / 2 - 1.5, 5, 3, s - 28);
      ctx.fillStyle = '#aab3bb';
      ctx.fillRect(0, s - 20, s, 20);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(0, s - 20, s, 2);
    },
  },

  // Commercial office: ribbon windows with concrete spandrels.
  office: {
    cellW: 4.0, cellH: 3.6, roughness: 0.8, metalness: 0.05,
    draw(ctx, s) {
      ctx.fillStyle = '#ddd8cf';
      ctx.fillRect(0, 0, s, s);
      glassPane(ctx, 4, 34, s - 8, 64);
      ctx.fillStyle = '#c8c2b8';
      ctx.fillRect(44, 34, 3, 64);
      ctx.fillRect(84, 34, 3, 64);
      ctx.fillStyle = '#ece8e0';
      ctx.fillRect(0, 98, s, 6);
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(0, 104, s, 3);
    },
  },

  // Brick mid-rise / apartments: running-bond bricks + punched windows.
  brick: {
    cellW: 3.2, cellH: 3.4, roughness: 0.9, metalness: 0.0,
    draw(ctx, s) {
      const rng = mulberry32(11);
      ctx.fillStyle = '#b7b0a6'; // mortar
      ctx.fillRect(0, 0, s, s);
      for (let row = 0; row < 16; row++) {
        const offset = row % 2 ? 8 : 0;
        for (let x = -16; x < s; x += 16) {
          const v = 0.78 + rng() * 0.16;
          ctx.fillStyle = `rgb(${Math.floor(v * 236)},${Math.floor(v * 226)},${Math.floor(v * 214)})`;
          ctx.fillRect(x + offset + 1, row * 8 + 1, 14, 6);
        }
      }
      ctx.fillStyle = '#efeae2'; // window frame
      ctx.fillRect(36, 22, 56, 66);
      glassPane(ctx, 40, 26, 48, 58);
      ctx.fillStyle = '#efeae2';
      ctx.fillRect(63, 26, 2, 58);
      ctx.fillRect(40, 54, 48, 2);
      ctx.fillStyle = '#e0dad0'; // sill
      ctx.fillRect(32, 88, 64, 6);
    },
  },

  // Residential houses: stucco, white-framed windows, shutters.
  house: {
    cellW: 3.0, cellH: 3.2, roughness: 0.95, metalness: 0.0,
    draw(ctx, s) {
      const rng = mulberry32(23);
      ctx.fillStyle = '#e6dfd2';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 350; i++) {
        ctx.fillStyle = `rgba(90,80,70,${0.03 + rng() * 0.05})`;
        ctx.fillRect(rng() * s, rng() * s, 2, 2);
      }
      ctx.fillStyle = '#ffffff'; // frame
      ctx.fillRect(42, 38, 44, 52);
      glassPane(ctx, 46, 42, 36, 44);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(63, 42, 2, 44);
      ctx.fillRect(46, 63, 36, 2);
      ctx.fillStyle = '#9a8a7a'; // shutters
      ctx.fillRect(26, 38, 14, 52);
      ctx.fillRect(88, 38, 14, 52);
    },
  },

  // Warehouses: corrugated metal + a clerestory window band + dark base.
  industrial: {
    cellW: 6.0, cellH: 8.0, roughness: 0.75, metalness: 0.15,
    draw(ctx, s) {
      for (let i = 0; i < 24; i++) {
        ctx.fillStyle = i % 2 ? '#b8bcc2' : '#a0a5ab';
        ctx.fillRect((i * s) / 24, 0, s / 24 + 1, s);
      }
      ctx.fillStyle = '#8d9196';
      ctx.fillRect(0, s - 12, s, 12);
      glassPane(ctx, 12, 20, 44, 24);
      glassPane(ctx, 72, 20, 44, 24);
      ctx.fillStyle = '#6a6e74';
      ctx.fillRect(10, 18, 48, 2);
      ctx.fillRect(70, 18, 48, 2);
    },
  },

  // Waterfront lofts: warm masonry with large steel-framed windows.
  loft: {
    cellW: 4.5, cellH: 4.0, roughness: 0.85, metalness: 0.05,
    draw(ctx, s) {
      const rng = mulberry32(37);
      ctx.fillStyle = '#d6c9b8';
      ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 300; i++) {
        ctx.fillStyle = `rgba(80,60,40,${0.03 + rng() * 0.05})`;
        ctx.fillRect(rng() * s, rng() * s, 3, 2);
      }
      ctx.fillStyle = '#55555c'; // steel frame
      ctx.fillRect(12, 8, 104, 96);
      glassPane(ctx, 16, 12, 96, 88);
      ctx.fillStyle = '#55555c'; // mullion grid
      for (let k = 1; k < 3; k++) ctx.fillRect(16 + k * 32 - 1, 12, 2, 88);
      ctx.fillRect(16, 56, 96, 2);
      ctx.fillStyle = '#c4b8a6'; // sill
      ctx.fillRect(8, 104, 112, 6);
    },
  },
};

// ---- Shared materials (built lazily, one per kind) ----
const materialCache = new Map<FacadeKind, THREE.MeshStandardMaterial>();

function getFacadeMaterial(kind: FacadeKind): THREE.MeshStandardMaterial {
  let mat = materialCache.get(kind);
  if (mat) return mat;
  const def = DEFS[kind];
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;
  def.draw(ctx, S);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8; // clamped to the GPU max automatically

  mat = new THREE.MeshStandardMaterial({
    map: tex,
    vertexColors: true, // per-building tint + ground AO live in vertex colours
    roughness: def.roughness,
    metalness: def.metalness,
  });
  materialCache.set(kind, mat);
  return mat;
}

const roofMaterial = new THREE.MeshStandardMaterial({ color: 0x4a4a50, roughness: 0.95 });

/**
 * A box with a tiled facade. Windows keep a constant real-world size, snapped to
 * whole tiles per face. `tint` multiplies the (neutral) texture, giving each
 * building its own colour while sharing one material per facade kind.
 * Position the returned mesh yourself (centre of the box), as with BoxGeometry.
 */
export function facadeBox(
  kind: FacadeKind,
  w: number,
  h: number,
  d: number,
  tint: THREE.Color,
): THREE.Mesh {
  const def = DEFS[kind];
  const geo = new THREE.BoxGeometry(w, h, d);

  // BoxGeometry face order: +x, -x, +y, -y, +z, -z (4 vertices each).
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const faceSize: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    if (f === 2 || f === 3) continue; // top/bottom use the plain roof material
    const nU = Math.max(1, Math.round(faceSize[f][0] / def.cellW));
    const nV = Math.max(1, Math.round(faceSize[f][1] / def.cellH));
    for (let i = 0; i < 4; i++) {
      const idx = f * 4 + i;
      uv.setXY(idx, uv.getX(idx) * nU, uv.getY(idx) * nV);
    }
  }
  uv.needsUpdate = true;

  // Vertex colours = tint * ambient-occlusion-ish gradient (dark at street level).
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) + h / 2; // height above the box base
    const t = Math.min(1, Math.max(0, y / 8));
    const ao = 0.55 + 0.45 * t * t * (3 - 2 * t);
    colors[i * 3] = tint.r * ao;
    colors[i * 3 + 1] = tint.g * ao;
    colors[i * 3 + 2] = tint.b * ao;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const wall = getFacadeMaterial(kind);
  return new THREE.Mesh(geo, [wall, wall, roofMaterial, roofMaterial, wall, wall]);
}