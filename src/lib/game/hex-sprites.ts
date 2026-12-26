import { HEX_RADIUS, getHexCorners, tileHash } from "./hex";
import type { TerrainType } from "./types";

export const HEX_EXTRUDE_H = 5.5;
const SPRITE_SCALE = 2; // HiDPI offscreen sprite oversampling
const SPRITE_PAD = 10;
export const TILE_SPRITE_W = Math.ceil((HEX_RADIUS * 2 + SPRITE_PAD * 2));
export const TILE_SPRITE_H = Math.ceil((HEX_RADIUS * 2 + HEX_EXTRUDE_H + SPRITE_PAD * 2));
export const TILE_SPRITE_ANCHOR_X = TILE_SPRITE_W / 2;
export const TILE_SPRITE_ANCHOR_Y = HEX_RADIUS + SPRITE_PAD;

export const CLOUD_SPRITE_SIZE = 128;

interface BiomePalette {
  topLit: string;
  mid: string;
  bottomShade: string;
  skirtLeft: string;
  skirtRight: string;
  rimHighlight: string;
  grainLight: string;
  grainDark: string;
}

const BIOME_PALETTES: Record<TerrainType, BiomePalette> = {
  plain: {
    topLit: "#24435c",
    mid: "#183147",
    bottomShade: "#0e1f30",
    skirtLeft: "#13283b",
    skirtRight: "#08131f",
    rimHighlight: "rgba(186, 230, 253, 0.28)",
    grainLight: "rgba(148, 197, 230, 0.12)",
    grainDark: "rgba(4, 12, 24, 0.22)",
  },
  vent: {
    topLit: "#3d2d2a",
    mid: "#281e22",
    bottomShade: "#161119",
    skirtLeft: "#23191b",
    skirtRight: "#100a0e",
    rimHighlight: "rgba(253, 186, 116, 0.30)",
    grainLight: "rgba(251, 146, 60, 0.16)",
    grainDark: "rgba(12, 5, 8, 0.28)",
  },
  ridge: {
    topLit: "#302b4f",
    mid: "#201e3b",
    bottomShade: "#121226",
    skirtLeft: "#1b1933",
    skirtRight: "#0b0a1a",
    rimHighlight: "rgba(216, 180, 254, 0.30)",
    grainLight: "rgba(196, 181, 253, 0.16)",
    grainDark: "rgba(8, 6, 20, 0.26)",
  },
  trench: {
    topLit: "#1a4240",
    mid: "#113032",
    bottomShade: "#091c22",
    skirtLeft: "#0e2829",
    skirtRight: "#061418",
    rimHighlight: "rgba(167, 243, 208, 0.28)",
    grainLight: "rgba(110, 231, 183, 0.15)",
    grainDark: "rgba(3, 14, 16, 0.25)",
  },
};

const tileCache = new Map<string, HTMLCanvasElement>();
let fogTileCache: HTMLCanvasElement | null = null;
const cloudCache: HTMLCanvasElement[] = [];

function traceCorners(ctx: CanvasRenderingContext2D, corners: ReadonlyArray<{ x: number; y: number }>) {
  ctx.beginPath();
  ctx.moveTo(corners[0].x, corners[0].y);
  for (let i = 1; i < corners.length; i++) {
    ctx.lineTo(corners[i].x, corners[i].y);
  }
  ctx.closePath();
}

function createOffscreen(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = Math.round(w * SPRITE_SCALE);
  c.height = Math.round(h * SPRITE_SCALE);
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.setTransform(SPRITE_SCALE, 0, 0, SPRITE_SCALE, 0, 0);
  return [c, ctx];
}

export function getTileSprite(terrain: TerrainType, variantIndex: number): HTMLCanvasElement | null {
  const v = ((variantIndex % 4) + 4) % 4;
  const key = `${terrain}:${v}`;
  const existing = tileCache.get(key);
  if (existing) return existing;

  const created = createOffscreen(TILE_SPRITE_W, TILE_SPRITE_H);
  if (!created) return null;
  const [canvas, ctx] = created;

  const cx = TILE_SPRITE_ANCHOR_X;
  const cy = TILE_SPRITE_ANCHOR_Y;
  const r = HEX_RADIUS - 0.8;
  const corners = getHexCorners(cx, cy, r);
  const pal = BIOME_PALETTES[terrain];

  // 1. Grounded soft ambient drop shadow beneath the extruded hex slab
  ctx.save();
  ctx.fillStyle = "rgba(2, 6, 14, 0.52)";
  const shadowCorners = corners.map((p) => ({ x: p.x + 1.5, y: p.y + HEX_EXTRUDE_H + 2.5 }));
  traceCorners(ctx, shadowCorners);
  ctx.fill();
  ctx.restore();

  // 2. Physical 2.5D bottom extrusion bevels (lower-left & lower-right skirts)
  // Lower-left bevel (corners[2] -> corners[3]) - catches subtle ambient light
  ctx.beginPath();
  ctx.moveTo(corners[2].x, corners[2].y);
  ctx.lineTo(corners[3].x, corners[3].y);
  ctx.lineTo(corners[3].x, corners[3].y + HEX_EXTRUDE_H);
  ctx.lineTo(corners[2].x, corners[2].y + HEX_EXTRUDE_H);
  ctx.closePath();
  ctx.fillStyle = pal.skirtLeft;
  ctx.fill();

  // Lower-right bevel (corners[1] -> corners[2]) - deeper shadow side
  ctx.beginPath();
  ctx.moveTo(corners[1].x, corners[1].y);
  ctx.lineTo(corners[2].x, corners[2].y);
  ctx.lineTo(corners[2].x, corners[2].y + HEX_EXTRUDE_H);
  ctx.lineTo(corners[1].x, corners[1].y + HEX_EXTRUDE_H);
  ctx.closePath();
  ctx.fillStyle = pal.skirtRight;
  ctx.fill();

  // Subtle vertical crease line at bottom apex
  ctx.beginPath();
  ctx.moveTo(corners[2].x, corners[2].y);
  ctx.lineTo(corners[2].x, corners[2].y + HEX_EXTRUDE_H);
  ctx.strokeStyle = "rgba(0, 0, 0, 0.45)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // 3. Top face directional linear gradient (top-left light source)
  traceCorners(ctx, corners);
  const linGrad = ctx.createLinearGradient(cx - r * 0.85, cy - r * 0.85, cx + r * 0.85, cy + r * 0.85);
  linGrad.addColorStop(0, pal.topLit);
  linGrad.addColorStop(0.55, pal.mid);
  linGrad.addColorStop(1, pal.bottomShade);
  ctx.fillStyle = linGrad;
  ctx.fill();

  // 4. Radial atmospheric depth wash + procedural surface grain (clipped to hex top)
  ctx.save();
  traceCorners(ctx, corners);
  ctx.clip();

  const radGrad = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.3, 2, cx, cy, r * 1.05);
  radGrad.addColorStop(0, "rgba(220, 245, 255, 0.09)");
  radGrad.addColorStop(0.65, "rgba(0, 0, 0, 0)");
  radGrad.addColorStop(1, "rgba(2, 8, 18, 0.28)");
  ctx.fillStyle = radGrad;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  // Subtle topographic contour strata
  ctx.strokeStyle = pal.grainLight;
  ctx.lineWidth = 0.8;
  for (let c = 0; c < 2; c++) {
    const ox = (tileHash(v, c, 31) - 0.5) * r * 0.6;
    const oy = (tileHash(v, c, 37) - 0.5) * r * 0.5;
    const rx = r * (0.35 + tileHash(v, c, 41) * 0.35);
    const ry = rx * 0.55;
    ctx.beginPath();
    ctx.ellipse(cx + ox, cy + oy, rx, ry, tileHash(v, c, 43) * Math.PI, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Deterministic procedural rock/sand grain speckles
  for (let i = 0; i < 42; i++) {
    const gx = cx + (tileHash(v, i, 11) - 0.5) * r * 1.75;
    const gy = cy + (tileHash(v, i, 17) - 0.5) * r * 1.75;
    const gr = 0.65 + tileHash(v, i, 23) * 1.35;
    ctx.fillStyle = i % 2 === 0 ? pal.grainLight : pal.grainDark;
    ctx.beginPath();
    ctx.arc(gx, gy, gr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 5. Top-left directional rim highlight (sun-facing upper-left & top edges)
  ctx.beginPath();
  ctx.moveTo(corners[3].x, corners[3].y);
  ctx.lineTo(corners[4].x, corners[4].y);
  ctx.lineTo(corners[5].x, corners[5].y);
  ctx.lineTo(corners[0].x, corners[0].y);
  ctx.strokeStyle = pal.rimHighlight;
  ctx.lineWidth = 1.4;
  ctx.lineJoin = "round";
  ctx.stroke();

  // 6. Soft seam shadow along bottom-right edges for physical tile separation
  ctx.beginPath();
  ctx.moveTo(corners[0].x, corners[0].y);
  ctx.lineTo(corners[1].x, corners[1].y);
  ctx.lineTo(corners[2].x, corners[2].y);
  ctx.lineTo(corners[3].x, corners[3].y);
  ctx.strokeStyle = "rgba(3, 8, 18, 0.58)";
  ctx.lineWidth = 1.25;
  ctx.lineJoin = "round";
  ctx.stroke();

  tileCache.set(key, canvas);
  return canvas;
}

export function getFogTileSprite(): HTMLCanvasElement | null {
  if (fogTileCache) return fogTileCache;
  const created = createOffscreen(TILE_SPRITE_W, TILE_SPRITE_H);
  if (!created) return null;
  const [canvas, ctx] = created;

  const cx = TILE_SPRITE_ANCHOR_X;
  const cy = TILE_SPRITE_ANCHOR_Y;
  const r = HEX_RADIUS - 0.8;
  const corners = getHexCorners(cx, cy, r);

  // Subtle recessed dark slab beneath the fog
  ctx.beginPath();
  ctx.moveTo(corners[2].x, corners[2].y);
  ctx.lineTo(corners[3].x, corners[3].y);
  ctx.lineTo(corners[3].x, corners[3].y + 3);
  ctx.lineTo(corners[2].x, corners[2].y + 3);
  ctx.closePath();
  ctx.fillStyle = "#060e19";
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(corners[1].x, corners[1].y);
  ctx.lineTo(corners[2].x, corners[2].y);
  ctx.lineTo(corners[2].x, corners[2].y + 3);
  ctx.lineTo(corners[1].x, corners[1].y + 3);
  ctx.closePath();
  ctx.fillStyle = "#040912";
  ctx.fill();

  traceCorners(ctx, corners);
  const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  g.addColorStop(0, "#101e30");
  g.addColorStop(1, "#08111e");
  ctx.fillStyle = g;
  ctx.fill();

  ctx.strokeStyle = "rgba(71, 107, 145, 0.14)";
  ctx.lineWidth = 0.85;
  ctx.stroke();

  fogTileCache = canvas;
  return canvas;
}

export function getFogCloudSprite(variantIndex: number): HTMLCanvasElement | null {
  const v = ((variantIndex % 3) + 3) % 3;
  if (cloudCache[v]) return cloudCache[v];

  const created = createOffscreen(CLOUD_SPRITE_SIZE, CLOUD_SPRITE_SIZE);
  if (!created) return null;
  const [canvas, ctx] = created;

  const half = CLOUD_SPRITE_SIZE / 2;
  const lobes = [
    { ox: -14 + v * 4, oy: -8, r: 34, a: 0.42 },
    { ox: 14 - v * 3, oy: -4, r: 31, a: 0.36 },
    { ox: 0, oy: 10 - v * 2, r: 36, a: 0.44 },
    { ox: -6, oy: -12, r: 24, a: 0.25 },
  ];

  for (const lobe of lobes) {
    const cx = half + lobe.ox;
    const cy = half + lobe.oy;
    const grad = ctx.createRadialGradient(cx - 4, cy - 4, 2, cx, cy, lobe.r);
    grad.addColorStop(0, `rgba(116, 152, 186, ${lobe.a})`);
    grad.addColorStop(0.55, `rgba(42, 68, 98, ${lobe.a * 0.72})`);
    grad.addColorStop(1, "rgba(12, 24, 42, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, lobe.r, 0, Math.PI * 2);
    ctx.fill();
  }

  cloudCache[v] = canvas;
  return canvas;
}
