import { GRID_SIZE } from "./config";

export const HEX_RADIUS = 46;
export const SQRT3 = Math.sqrt(3);
/** ~30-degree oblique camera tilt vertical foreshortening factor for 2.5D diorama projection */
export const OBLIQUE_TILT_SCALE = 0.72;

export interface AxialCoord {
  q: number;
  r: number;
}

export interface GridCoord {
  x: number;
  y: number;
}

export interface WorldPoint {
  x: number;
  y: number;
}

/**
 * Maps existing 2D grid matrix coordinates (x, y) to pointy-top axial hex coordinates (q, r)
 * using odd-r horizontal offset layout.
 */
export function gridToAxial(x: number, y: number): AxialCoord {
  const q = x - ((y - (y & 1)) >> 1);
  return { q, r: y };
}

/**
 * Inverse mapping from pointy-top axial hex coordinates (q, r) back to 2D grid coordinates (x, y).
 */
export function axialToGrid(q: number, r: number): GridCoord {
  const x = q + ((r - (r & 1)) >> 1);
  return { x, y: r };
}

/**
 * Converts axial (q, r) to oblique 2.5D world-space pixel center (pointy-top hexagon).
 */
export function axialToWorld(q: number, r: number, radius: number = HEX_RADIUS): WorldPoint {
  return {
    x: radius * SQRT3 * (q + r / 2),
    y: radius * 1.5 * r * OBLIQUE_TILT_SCALE,
  };
}

/**
 * Convenience: converts 2D grid (x, y) directly to world-space pixel center.
 */
export function gridToWorld(x: number, y: number, radius: number = HEX_RADIUS): WorldPoint {
  const { q, r } = gridToAxial(x, y);
  return axialToWorld(q, r, radius);
}

/**
 * Cube-coordinate rounding for exact fractional axial -> integer axial conversion.
 */
export function axialRound(fq: number, fr: number): AxialCoord {
  const fs = -fq - fr;
  let rq = Math.round(fq);
  let rr = Math.round(fr);
  const rs = Math.round(fs);

  const qDiff = Math.abs(rq - fq);
  const rDiff = Math.abs(rr - fr);
  const sDiff = Math.abs(rs - fs);

  if (qDiff > rDiff && qDiff > sDiff) {
    rq = -rr - rs;
  } else if (rDiff > sDiff) {
    rr = -rq - rs;
  }
  return { q: rq, r: rr };
}

/**
 * Inverse oblique world-space pixel -> axial hex hit test.
 */
export function worldToAxial(wx: number, wy: number, radius: number = HEX_RADIUS): AxialCoord {
  const flatY = wy / OBLIQUE_TILT_SCALE;
  const fq = ((SQRT3 / 3) * wx - (1 / 3) * flatY) / radius;
  const fr = ((2 / 3) * flatY) / radius;
  return axialRound(fq, fr);
}

/**
 * Inverse world-space pixel -> 2D grid tile hit test (returns null if outside 10x10 grid).
 */
export function worldToGrid(wx: number, wy: number, radius: number = HEX_RADIUS): GridCoord | null {
  const { q, r } = worldToAxial(wx, wy, radius);
  const { x, y } = axialToGrid(q, r);
  if (x < 0 || y < 0 || x >= GRID_SIZE || y >= GRID_SIZE) return null;
  return { x, y };
}

/**
 * Returns the 6 oblique-projected corner vertices of a pointy-top hexagon centered at (cx, cy).
 * Corner i is at angle (60 * i - 30) degrees.
 */
export function getHexCorners(cx: number, cy: number, radius: number = HEX_RADIUS): WorldPoint[] {
  const corners: WorldPoint[] = [];
  for (let i = 0; i < 6; i++) {
    const angleRad = ((60 * i - 30) * Math.PI) / 180;
    corners.push({
      x: cx + radius * Math.cos(angleRad),
      y: cy + radius * Math.sin(angleRad) * OBLIQUE_TILT_SCALE,
    });
  }
  return corners;
}

/**
 * Axial neighbor offsets ordered to match pointy-top hex edges (corner i -> corner (i+1)%6):
 * Edge 0 (-30° to 30°): East (+1, 0)
 * Edge 1 (30° to 90°): South-East (0, +1)
 * Edge 2 (90° to 150°): South-West (-1, +1)
 * Edge 3 (150° to 210°): West (-1, 0)
 * Edge 4 (210° to 270°): North-West (0, -1)
 * Edge 5 (270° to 330°): North-East (+1, -1)
 */
export const AXIAL_EDGE_NEIGHBORS: ReadonlyArray<AxialCoord> = [
  { q: 1, r: 0 },
  { q: 0, r: 1 },
  { q: -1, r: 1 },
  { q: -1, r: 0 },
  { q: 0, r: -1 },
  { q: 1, r: -1 },
];

/** Center of the 10x10 hex map in world coordinates (anchored on the Central Sanctuary Dome core at (4,4)) */
export function getMapCenterWorld(radius: number = HEX_RADIUS): WorldPoint {
  return gridToWorld(4, 4, radius);
}

/** Exact axial hex distance between two 2D grid coordinates */
export function gridHexDistance(x1: number, y1: number, x2: number, y2: number): number {
  const a = gridToAxial(x1, y1);
  const b = gridToAxial(x2, y2);
  return (Math.abs(a.q - b.q) + Math.abs(a.q + a.r - b.q - b.r) + Math.abs(a.r - b.r)) / 2;
}

export const CENTRAL_DOME_CENTER = { x: 4, y: 4 } as const;
export const CENTRAL_DOME_HEX_RADIUS = 2;

/** Returns true if tile (x, y) lies inside the Central Sanctuary Dome (19 interior hex slots) */
export function isInsideCentralDome(x: number, y: number): boolean {
  return gridHexDistance(x, y, CENTRAL_DOME_CENTER.x, CENTRAL_DOME_CENTER.y) <= CENTRAL_DOME_HEX_RADIUS;
}

/** Returns true if tile (x, y) is on the outer ring of the Central Sanctuary Dome (distance === 2) */
export function isCentralDomePerimeter(x: number, y: number): boolean {
  return gridHexDistance(x, y, CENTRAL_DOME_CENTER.x, CENTRAL_DOME_CENTER.y) === CENTRAL_DOME_HEX_RADIUS;
}

/** Deterministic hash in [0, 1) for procedural terrain props on tile (x, y) */
export function tileHash(x: number, y: number, salt: number = 0): number {
  let n = Math.imul(x + 37, 374761393) + Math.imul(y + 91, 668265263) + Math.imul(salt + 17, 2147483647);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
