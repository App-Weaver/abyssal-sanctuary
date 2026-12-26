"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Compass, Layers, LocateFixed, ZoomIn, ZoomOut } from "lucide-react";
import { BUILDING_DEFS, GRID_SIZE, isTileUnlocked } from "@/lib/game/config";
import { getUnlockedTileSet, isFrontierTile } from "@/lib/game/engine";
import {
  AXIAL_EDGE_NEIGHBORS,
  HEX_RADIUS,
  axialToGrid,
  getHexCorners,
  getMapCenterWorld,
  gridToAxial,
  gridToWorld,
  tileHash,
  worldToGrid,
} from "@/lib/game/hex";
import {
  CLOUD_SPRITE_SIZE,
  TILE_SPRITE_ANCHOR_X,
  TILE_SPRITE_ANCHOR_Y,
  TILE_SPRITE_H,
  TILE_SPRITE_W,
  getFogCloudSprite,
  getFogTileSprite,
  getTileSprite,
} from "@/lib/game/hex-sprites";
import type {
  BuildingType,
  GameSaveState,
  PlaceableBuildingType,
  SeabedTile,
  TerrainType,
} from "@/lib/game/types";

export interface MapParticle {
  id: string;
  x: number;
  y: number;
  color: string;
  label?: string;
  createdAt?: number;
}

interface SeabedMapProps {
  state: GameSaveState;
  connectedIndices: Set<number>;
  selectedTool: PlaceableBuildingType | "inspect" | "demolish";
  selectedTile: { x: number; y: number } | null;
  recommendedTile: { x: number; y: number } | null;
  particles: MapParticle[];
  shaking: boolean;
  surgeActive: boolean;
  onTileTap: (x: number, y: number) => void;
}

const COL_LABELS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];
const MIN_ZOOM = 0.56;
const MAX_ZOOM = 2.25;
const DRAG_THRESHOLD_PX = 8;

const NODE_COLORS: Record<Exclude<TerrainType, "plain">, string> = {
  vent: "#fb923c",
  ridge: "#a78bfa",
  trench: "#34d399",
};

export function formatCoord(x: number, y: number): string {
  return `${COL_LABELS[x] ?? x}${y + 1}`;
}

function traceHexPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number) {
  const corners = getHexCorners(cx, cy, radius);
  ctx.beginPath();
  ctx.moveTo(corners[0].x, corners[0].y);
  for (let i = 1; i < 6; i++) {
    ctx.lineTo(corners[i].x, corners[i].y);
  }
  ctx.closePath();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawDropShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  alpha = 0.42,
) {
  ctx.save();
  ctx.fillStyle = `rgba(2, 6, 15, ${alpha})`;
  ctx.beginPath();
  ctx.ellipse(cx + 3.5, cy + 4.5, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Draws solid 2.5D shaded terrain props (multi-faceted ridges, volcanic vents with
 * ambient steam, swaying kelp trenches, and basalt outcrops) with grounded drop shadows.
 */
function drawTerrainProps25D(
  ctx: CanvasRenderingContext2D,
  tile: SeabedTile,
  cx: number,
  cy: number,
  t: number,
  reducedMotion: boolean,
  isNodeHighlighted: boolean,
) {
  const hasBuilding = Boolean(tile.building);

  // Subtle ambient ground glow beneath occupied resource nodes
  if (hasBuilding && tile.terrain !== "plain") {
    const color = NODE_COLORS[tile.terrain];
    const g = ctx.createRadialGradient(cx, cy + 2, 4, cx, cy + 2, HEX_RADIUS * 0.7);
    g.addColorStop(0, `${color}3a`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy + 2, HEX_RADIUS * 0.7, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (hasBuilding) return;

  if (tile.terrain === "plain") {
    // Grounded shaded basalt pebbles
    const count = 2 + Math.floor(tileHash(tile.x, tile.y, 1) * 2);
    for (let i = 0; i < count; i++) {
      const ox = (tileHash(tile.x, tile.y, 10 + i) - 0.5) * 32;
      const oy = (tileHash(tile.x, tile.y, 20 + i) - 0.5) * 22;
      const rw = 2.6 + tileHash(tile.x, tile.y, 30 + i) * 2.8;
      const rh = rw * 0.65;
      ctx.fillStyle = "rgba(3, 8, 18, 0.4)";
      ctx.beginPath();
      ctx.ellipse(cx + ox + 1.4, cy + oy + 1.6, rw, rh, 0, 0, Math.PI * 2);
      ctx.fill();

      const g = ctx.createLinearGradient(cx + ox - rw, cy + oy - rh, cx + ox + rw, cy + oy + rh);
      g.addColorStop(0, "#3b5d7a");
      g.addColorStop(1, "#132638");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(cx + ox, cy + oy, rw, rh, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  if (tile.terrain === "vent") {
    // Grounded shadow + 2.5D volcanic cone with lit left slope & shaded right slope
    drawDropShadow(ctx, cx, cy + 5, 16, 8.5, 0.45);

    // Warm magma floor spill
    const glowR = isNodeHighlighted ? 26 : 19;
    const glow = ctx.createRadialGradient(cx, cy - 2, 1, cx, cy, glowR);
    glow.addColorStop(0, "rgba(251, 146, 60, 0.55)");
    glow.addColorStop(0.6, "rgba(234, 88, 12, 0.16)");
    glow.addColorStop(1, "rgba(234, 88, 12, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
    ctx.fill();

    // Left lit slope of volcanic chimney
    ctx.beginPath();
    ctx.moveTo(cx - 14, cy + 9);
    ctx.lineTo(cx - 5, cy - 7);
    ctx.lineTo(cx, cy - 5);
    ctx.lineTo(cx, cy + 11);
    ctx.closePath();
    ctx.fillStyle = "#4b3834";
    ctx.fill();

    // Right shaded slope of volcanic chimney
    ctx.beginPath();
    ctx.moveTo(cx, cy - 5);
    ctx.lineTo(cx + 5, cy - 7);
    ctx.lineTo(cx + 14, cy + 9);
    ctx.lineTo(cx, cy + 11);
    ctx.closePath();
    ctx.fillStyle = "#24191b";
    ctx.fill();

    // Secondary side vent mound
    ctx.beginPath();
    ctx.moveTo(cx - 18, cy + 11);
    ctx.lineTo(cx - 12, cy + 1);
    ctx.lineTo(cx - 6, cy + 11);
    ctx.closePath();
    ctx.fillStyle = "#362727";
    ctx.fill();

    // Molten crater rim & glowing caldera
    ctx.fillStyle = "#1c1215";
    ctx.beginPath();
    ctx.ellipse(cx, cy - 6.5, 5.4, 2.4, 0, 0, Math.PI * 2);
    ctx.fill();

    const pulse = reducedMotion ? 1 : 0.8 + 0.2 * Math.sin(t * 3.4 + tile.x + tile.y);
    ctx.fillStyle = `rgba(253, 186, 116, ${0.9 * pulse})`;
    ctx.beginPath();
    ctx.ellipse(cx, cy - 6.6, 3.8, 1.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Ambient rising particle steam puffs
    if (!reducedMotion) {
      for (let s = 0; s < 4; s++) {
        const phase = (t * 0.42 + s * 0.25 + tileHash(tile.x, tile.y, 40 + s)) % 1;
        const driftX = Math.sin(t * 1.4 + s * 2.1 + tile.x) * (2.5 + phase * 5);
        const sy = cy - 9 - phase * 24;
        const sr = 2.2 + phase * 6.5;
        const alpha = (1 - phase) * Math.min(1, phase * 4) * 0.28;
        ctx.fillStyle = `rgba(226, 232, 240, ${alpha})`;
        ctx.beginPath();
        ctx.arc(cx + driftX, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return;
  }

  if (tile.terrain === "ridge") {
    // Grounded drop shadow for multi-faceted mountain peaks
    drawDropShadow(ctx, cx, cy + 6, 19, 9, 0.48);

    const drawFacetedPeak = (
      px: number,
      py: number,
      w: number,
      h: number,
      lit: string,
      mid: string,
      shade: string,
      tipGlow: string,
    ) => {
      // Left sun-lit facet
      ctx.beginPath();
      ctx.moveTo(px - w, py);
      ctx.lineTo(px, py - h);
      ctx.lineTo(px - w * 0.12, py + 2.5);
      ctx.closePath();
      ctx.fillStyle = lit;
      ctx.fill();

      // Center mid-tone facet
      ctx.beginPath();
      ctx.moveTo(px - w * 0.12, py + 2.5);
      ctx.lineTo(px, py - h);
      ctx.lineTo(px + w * 0.35, py + 2);
      ctx.closePath();
      ctx.fillStyle = mid;
      ctx.fill();

      // Right shaded facet
      ctx.beginPath();
      ctx.moveTo(px + w * 0.35, py + 2);
      ctx.lineTo(px, py - h);
      ctx.lineTo(px + w, py - 0.5);
      ctx.closePath();
      ctx.fillStyle = shade;
      ctx.fill();

      // Crisp specular ridge spine
      ctx.beginPath();
      ctx.moveTo(px, py - h);
      ctx.lineTo(px - w * 0.12, py + 2.5);
      ctx.strokeStyle = tipGlow;
      ctx.lineWidth = 0.9;
      ctx.stroke();
    };

    // Back-left smaller peak
    drawFacetedPeak(cx - 11, cy + 6, 9, 16, "#7c6ba8", "#4c3e75", "#251d42", "rgba(233,213,255,0.5)");
    // Back-right crystal spire
    drawFacetedPeak(cx + 11, cy + 7, 8, 15, "#8b78b8", "#554582", "#261e45", "rgba(233,213,255,0.45)");
    // Tall primary central mountain/crystal peak
    drawFacetedPeak(cx - 1, cy + 9, 12.5, 24, "#a78bfa", "#6d52b8", "#2d2154", "rgba(245,235,255,0.75)");
    return;
  }

  // Kelp Trench: recessed shaded basin + swaying layered kelp fronds
  ctx.save();
  ctx.fillStyle = "rgba(3, 18, 20, 0.52)";
  ctx.beginPath();
  ctx.ellipse(cx, cy + 6, 17, 8.5, 0, 0, Math.PI * 2);
  ctx.fill();

  const sway = reducedMotion ? 0 : Math.sin(t * 1.9 + tile.x * 1.3 + tile.y) * 3.4;
  const fronds = [
    { ox: -10, h: 17, w: 3.2, color: "#10b981" },
    { ox: -3, h: 23, w: 3.8, color: "#34d399" },
    { ox: 4, h: 21, w: 3.4, color: "#059669" },
    { ox: 10, h: 15, w: 2.8, color: "#6ee7b7" },
  ];
  for (let i = 0; i < fronds.length; i++) {
    const f = fronds[i];
    const localSway = sway * (0.7 + i * 0.14);
    ctx.beginPath();
    ctx.moveTo(cx + f.ox, cy + 9);
    ctx.quadraticCurveTo(
      cx + f.ox + localSway * 0.6 - 2,
      cy + 9 - f.h * 0.55,
      cx + f.ox + localSway,
      cy + 9 - f.h,
    );
    ctx.strokeStyle = f.color;
    ctx.lineWidth = f.w;
    ctx.lineCap = "round";
    ctx.stroke();

    // Glowing bioluminescent kelp tip
    ctx.fillStyle = "rgba(167, 243, 208, 0.8)";
    ctx.beginPath();
    ctx.arc(cx + f.ox + localSway, cy + 9 - f.h, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draws solid 2.5D shaded structures with grounded drop shadows, metallic surfaces,
 * translucent glass domes, and tier level indicators.
 */
function drawStructure25D(
  ctx: CanvasRenderingContext2D,
  type: BuildingType,
  level: number,
  cx: number,
  cy: number,
  connected: boolean,
  t: number,
  reducedMotion: boolean,
  spawnScale: number,
) {
  ctx.save();
  ctx.translate(cx, cy);
  if (spawnScale !== 1) ctx.scale(spawnScale, spawnScale);

  const pulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(t * 2.8);

  // Grounded elliptical contact shadow beneath every structure
  if (type !== "pipeline") {
    drawDropShadow(ctx, 0, 5, type === "arcology" || type === "command" ? 19 : 16, 9, 0.5);
  } else {
    drawDropShadow(ctx, 0, 3, 9, 5, 0.38);
  }

  switch (type) {
    case "command": {
      // Metallic octagonal Command Nexus base
      const baseGrad = ctx.createLinearGradient(-16, -6, 16, 12);
      baseGrad.addColorStop(0, "#64748b");
      baseGrad.addColorStop(0.5, "#334155");
      baseGrad.addColorStop(1, "#0f172a");
      ctx.fillStyle = baseGrad;
      ctx.beginPath();
      ctx.ellipse(0, 6, 18, 9.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Upper metallic deck
      const deckGrad = ctx.createLinearGradient(-15, -10, 15, 6);
      deckGrad.addColorStop(0, "#94a3b8");
      deckGrad.addColorStop(0.55, "#475569");
      deckGrad.addColorStop(1, "#1e293b");
      ctx.fillStyle = deckGrad;
      ctx.beginPath();
      ctx.ellipse(0, 1, 15.5, 8, 0, 0, Math.PI * 2);
      ctx.fill();

      // Translucent cyan command cupola
      const domeGrad = ctx.createRadialGradient(-4, -8, 1, 0, -3, 12);
      domeGrad.addColorStop(0, "rgba(186, 250, 255, 0.92)");
      domeGrad.addColorStop(0.45, "rgba(34, 211, 238, 0.65)");
      domeGrad.addColorStop(1, "rgba(8, 51, 68, 0.9)");
      ctx.fillStyle = domeGrad;
      ctx.beginPath();
      ctx.arc(0, -1, 10.5, Math.PI, 0);
      ctx.ellipse(0, -1, 10.5, 4.5, 0, 0, Math.PI);
      ctx.fill();

      // Central telemetry antenna spire
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -11);
      ctx.lineTo(0, -21);
      ctx.stroke();

      ctx.fillStyle = `rgba(103, 232, 249, ${0.75 + pulse * 0.25})`;
      ctx.beginPath();
      ctx.arc(0, -22, 2.8, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "dome": {
      // Metallic collar foundation
      const collar = ctx.createLinearGradient(-15, 0, 15, 9);
      collar.addColorStop(0, "#7c93ad");
      collar.addColorStop(0.55, "#334155");
      collar.addColorStop(1, "#0f172a");
      ctx.fillStyle = collar;
      ctx.beginPath();
      ctx.ellipse(0, 5.5, 15.5, 8, 0, 0, Math.PI * 2);
      ctx.fill();

      // Warm interior city core visible inside translucent glass dome
      const inner = ctx.createRadialGradient(0, 2, 1, 0, 2, 11);
      inner.addColorStop(0, "rgba(254, 240, 138, 0.65)");
      inner.addColorStop(0.6, "rgba(56, 189, 248, 0.35)");
      inner.addColorStop(1, "rgba(12, 74, 110, 0.85)");
      ctx.fillStyle = inner;
      ctx.beginPath();
      ctx.ellipse(0, 3, 12.5, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      // Translucent pressurized glass hemisphere
      const glass = ctx.createRadialGradient(-5, -8, 1.5, 0, -1, 16);
      glass.addColorStop(0, "rgba(224, 242, 254, 0.88)");
      glass.addColorStop(0.4, "rgba(56, 189, 248, 0.42)");
      glass.addColorStop(0.85, "rgba(14, 116, 144, 0.55)");
      glass.addColorStop(1, "rgba(7, 45, 72, 0.78)");
      ctx.fillStyle = glass;
      ctx.beginPath();
      ctx.arc(0, 3, 14, Math.PI, 0);
      ctx.ellipse(0, 3, 14, 5.5, 0, 0, Math.PI);
      ctx.fill();

      // Structural dome ribs & specular highlight
      ctx.strokeStyle = "rgba(186, 230, 253, 0.45)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(0, 3, 6.5, 13.5, 0, Math.PI, 0);
      ctx.stroke();

      ctx.strokeStyle = "rgba(255, 255, 255, 0.65)";
      ctx.lineWidth = 1.6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(-4.5, -3.5, 5.5, Math.PI * 1.05, Math.PI * 1.52);
      ctx.stroke();
      break;
    }

    case "farm": {
      // Metallic base ring
      const base = ctx.createLinearGradient(-15, 0, 15, 9);
      base.addColorStop(0, "#5c7a7c");
      base.addColorStop(0.55, "#1e3a3d");
      base.addColorStop(1, "#091b1f");
      ctx.fillStyle = base;
      ctx.beginPath();
      ctx.ellipse(0, 5.5, 15.5, 8, 0, 0, Math.PI * 2);
      ctx.fill();

      // Lush glowing green bio-beds inside the glass
      ctx.fillStyle = "#065f46";
      ctx.beginPath();
      ctx.ellipse(0, 3, 12.5, 5.8, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#34d399";
      for (const ox of [-5.5, 0, 5.5]) {
        ctx.beginPath();
        ctx.ellipse(ox, 1.5, 2.4, 4.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Translucent bio-farm dome
      const glass = ctx.createRadialGradient(-5, -7, 1, 0, 0, 15);
      glass.addColorStop(0, "rgba(209, 250, 229, 0.78)");
      glass.addColorStop(0.45, "rgba(52, 211, 153, 0.36)");
      glass.addColorStop(1, "rgba(6, 78, 59, 0.65)");
      ctx.fillStyle = glass;
      ctx.beginPath();
      ctx.arc(0, 3, 13.8, Math.PI, 0);
      ctx.ellipse(0, 3, 13.8, 5.2, 0, 0, Math.PI);
      ctx.fill();

      // Curved glass highlight
      ctx.strokeStyle = "rgba(236, 253, 245, 0.62)";
      ctx.lineWidth = 1.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(-4.5, -3, 5, Math.PI * 1.05, Math.PI * 1.55);
      ctx.stroke();
      break;
    }

    case "thermal": {
      // Industrial metallic reactor chassis (3D isometric-style block)
      // Left lit wall
      ctx.beginPath();
      ctx.moveTo(-14, 4);
      ctx.lineTo(0, 10);
      ctx.lineTo(0, -3);
      ctx.lineTo(-14, -8);
      ctx.closePath();
      ctx.fillStyle = "#64748b";
      ctx.fill();

      // Right shaded wall
      ctx.beginPath();
      ctx.moveTo(0, 10);
      ctx.lineTo(14, 4);
      ctx.lineTo(14, -8);
      ctx.lineTo(0, -3);
      ctx.closePath();
      ctx.fillStyle = "#1e293b";
      ctx.fill();

      // Top metallic roof
      ctx.beginPath();
      ctx.moveTo(0, -13);
      ctx.lineTo(14, -8);
      ctx.lineTo(0, -3);
      ctx.lineTo(-14, -8);
      ctx.closePath();
      ctx.fillStyle = "#94a3b8";
      ctx.fill();

      // Dual cylindrical thermal stacks
      for (const sx of [-5.5, 4.5]) {
        const stackGrad = ctx.createLinearGradient(sx - 3, 0, sx + 3, 0);
        stackGrad.addColorStop(0, "#cbd5e1");
        stackGrad.addColorStop(0.6, "#475569");
        stackGrad.addColorStop(1, "#0f172a");
        ctx.fillStyle = stackGrad;
        ctx.fillRect(sx - 2.6, -18, 5.2, 11);
        ctx.fillStyle = "#fb923c";
        ctx.beginPath();
        ctx.ellipse(sx, -18, 2.6, 1.1, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Glowing orange furnace core slit on front-left face
      ctx.fillStyle = `rgba(251, 146, 60, ${0.75 + pulse * 0.25})`;
      ctx.beginPath();
      ctx.moveTo(-10, -2);
      ctx.lineTo(-3, 1);
      ctx.lineTo(-3, 4.5);
      ctx.lineTo(-10, 1.5);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case "harvester": {
      // Metallic octagonal extraction platform
      const plat = ctx.createLinearGradient(-15, 0, 15, 8);
      plat.addColorStop(0, "#818cf8");
      plat.addColorStop(0.3, "#475569");
      plat.addColorStop(1, "#1e1b4b");
      ctx.fillStyle = plat;
      ctx.beginPath();
      ctx.ellipse(0, 5.5, 14.5, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Amethyst ore hopper
      ctx.fillStyle = "#a78bfa";
      ctx.beginPath();
      ctx.moveTo(-9, 3);
      ctx.lineTo(-4, -5);
      ctx.lineTo(1, 3);
      ctx.closePath();
      ctx.fill();

      // Articulated metallic drill derrick frame
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-7, 4);
      ctx.lineTo(0, -17);
      ctx.lineTo(8, 4);
      ctx.moveTo(-4, -6);
      ctx.lineTo(4, -6);
      ctx.stroke();

      // Rotating laser-drill core tip
      const drillY = reducedMotion ? 1 : Math.sin(t * 6) * 1.4;
      ctx.strokeStyle = "#c4b5fd";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.lineTo(0, 3 + drillY);
      ctx.stroke();

      ctx.fillStyle = "#e9d5ff";
      ctx.beginPath();
      ctx.arc(0, -17, 2.3, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "pipeline": {
      // Raised metallic junction manifold
      const hub = ctx.createRadialGradient(-2, -2, 1, 0, 0, 9);
      hub.addColorStop(0, "#e2e8f0");
      hub.addColorStop(0.55, "#475569");
      hub.addColorStop(1, "#0f172a");
      ctx.fillStyle = hub;
      ctx.beginPath();
      ctx.ellipse(0, 1.5, 8.5, 5.2, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = connected ? "#2dd4bf" : "#64748b";
      ctx.beginPath();
      ctx.ellipse(0, 0.5, 4, 2.4, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "plaza": {
      // Terraced metallic promenade
      ctx.fillStyle = "#334155";
      ctx.beginPath();
      ctx.ellipse(0, 5.5, 16, 8.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#64748b";
      ctx.beginPath();
      ctx.ellipse(0, 2.5, 13, 6.4, 0, 0, Math.PI * 2);
      ctx.fill();

      // Bioluminescent pink-cyan fountain canopy
      const glow = ctx.createRadialGradient(0, -4, 1, 0, -2, 13);
      glow.addColorStop(0, "rgba(249, 168, 212, 0.92)");
      glow.addColorStop(0.55, "rgba(244, 114, 182, 0.5)");
      glow.addColorStop(1, "rgba(157, 23, 77, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, -3, 12, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "#f9a8d4";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(0, -3, 8.5, 3.8, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }

    case "spire": {
      // Pedestal
      ctx.fillStyle = "#334155";
      ctx.beginPath();
      ctx.ellipse(0, 6, 13, 6.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Tall faceted metallic-glass research tower (lit left, shaded right)
      ctx.beginPath();
      ctx.moveTo(-7, 5);
      ctx.lineTo(0, -23);
      ctx.lineTo(0, 7);
      ctx.closePath();
      ctx.fillStyle = "#a5b4fc";
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, 7);
      ctx.lineTo(0, -23);
      ctx.lineTo(7, 5);
      ctx.closePath();
      ctx.fillStyle = "#312e81";
      ctx.fill();

      // Floating telemetry ring
      ctx.strokeStyle = `rgba(165, 180, 252, ${0.65 + pulse * 0.35})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(0, -12, 9.5, 3.6, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }

    case "arcology": {
      // Monumental titanium-gold megadome base
      const base = ctx.createLinearGradient(-18, 0, 18, 10);
      base.addColorStop(0, "#fcd34d");
      base.addColorStop(0.45, "#92400e");
      base.addColorStop(1, "#291808");
      ctx.fillStyle = base;
      ctx.beginPath();
      ctx.ellipse(0, 6, 18.5, 9.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Golden translucent megadome
      const dome = ctx.createRadialGradient(-5, -10, 2, 0, -2, 18);
      dome.addColorStop(0, "rgba(254, 249, 195, 0.92)");
      dome.addColorStop(0.45, "rgba(251, 191, 36, 0.55)");
      dome.addColorStop(1, "rgba(120, 53, 15, 0.85)");
      ctx.fillStyle = dome;
      ctx.beginPath();
      ctx.arc(0, 2, 16, Math.PI, 0);
      ctx.ellipse(0, 2, 16, 6.2, 0, 0, Math.PI);
      ctx.fill();

      // Upper golden crown ring
      ctx.strokeStyle = "#fde68a";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(0, -6, 9, 3.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
  }

  // Upgrade tier pips (for level 2–3)
  if (level > 1 && type !== "pipeline") {
    for (let p = 0; p < level; p++) {
      const px = (p - (level - 1) / 2) * 5.2;
      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.arc(px, 14, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Unlinked warning dot
  if (!connected && type !== "command") {
    ctx.fillStyle = "#fb7185";
    ctx.beginPath();
    ctx.arc(13, -12, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#090f1d";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  ctx.restore();
}

function getBuildingYieldTag(
  tile: SeabedTile,
  connected: boolean,
  networkBonusPct: number,
): { text: string; color: string } | null {
  const b = tile.building;
  if (!b || b.type === "pipeline") return null;
  const def = BUILDING_DEFS[b.type];
  const levelMult = 1 + (b.level - 1) * 0.65;
  const netMult = connected && b.type !== "command" ? 1 + networkBonusPct / 100 : 1;
  const hasTerrain = def.preferredTerrain && tile.terrain === def.preferredTerrain;
  const terrainMult = hasTerrain ? (def.terrainBonusMultiplier ?? 1) : 1;

  if (b.type === "dome" || b.type === "arcology") {
    return { text: `+${Math.round(def.popCapacity * levelMult)} Pop`, color: "#7dd3fc" };
  }
  if (b.type === "thermal" && def.baseRates.energy) {
    const val = def.baseRates.energy * levelMult * netMult * terrainMult;
    return { text: `+${val.toFixed(0)}⚡`, color: "#fdba74" };
  }
  if (b.type === "harvester" && def.baseRates.minerals) {
    const val = def.baseRates.minerals * levelMult * netMult * terrainMult;
    return { text: `+${val.toFixed(0)}💎`, color: "#c4b5fd" };
  }
  if (b.type === "farm" && def.baseRates.oxygen) {
    const val = def.baseRates.oxygen * levelMult * netMult * terrainMult;
    return { text: `+${val.toFixed(0)} O₂`, color: "#6ee7b7" };
  }
  if (b.type === "spire" && def.baseRates.credits) {
    const val = def.baseRates.credits * levelMult * netMult;
    return { text: `+${val.toFixed(0)}◈`, color: "#fcd34d" };
  }
  if (b.type === "plaza") {
    return { text: `+${def.happinessBonus}% Joy`, color: "#f9a8d4" };
  }
  if (b.type === "command") {
    return { text: "NEXUS", color: "#67e8f9" };
  }
  return null;
}

export function SeabedMap({
  state,
  connectedIndices,
  selectedTool,
  selectedTile,
  recommendedTile,
  particles,
  shaking,
  surgeActive,
  onTileTap,
}: SeabedMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [nodeFilter, setNodeFilter] = useState<"all" | Exclude<TerrainType, "plain">>("all");
  const [showYields, setShowYields] = useState(true);
  const [hoveredCoord, setHoveredCoord] = useState<{ x: number; y: number } | null>(null);
  const [zoomDisplay, setZoomDisplay] = useState(100);

  // Latest props ref for zero-rebind 60fps requestAnimationFrame loop
  const propsRef = useRef({
    state,
    connectedIndices,
    selectedTool,
    selectedTile,
    recommendedTile,
    particles,
    surgeActive,
    nodeFilter,
    showYields,
    hoveredCoord,
  });

  useEffect(() => {
    propsRef.current = {
      state,
      connectedIndices,
      selectedTool,
      selectedTile,
      recommendedTile,
      particles,
      surgeActive,
      nodeFilter,
      showYields,
      hoveredCoord,
    };
  }, [
    state,
    connectedIndices,
    selectedTool,
    selectedTile,
    recommendedTile,
    particles,
    surgeActive,
    nodeFilter,
    showYields,
    hoveredCoord,
  ]);

  const mapCenter = useMemo(() => getMapCenterWorld(HEX_RADIUS), []);

  // Camera state (world coords at viewport center + zoom, with smooth interpolation)
  const cameraRef = useRef({
    x: mapCenter.x,
    y: mapCenter.y,
    zoom: 1.15,
    targetX: mapCenter.x,
    targetY: mapCenter.y,
    targetZoom: 1.15,
    initialized: false,
  });

  const computeDefaultZoom = useCallback(() => {
    const el = containerRef.current;
    if (!el) return 1.1;
    const w = el.clientWidth || 800;
    const h = el.clientHeight || 600;
    const fitW = w / 680;
    const fitH = (h - 190) / 560;
    return Math.max(0.85, Math.min(1.45, Math.min(fitW, fitH) * 1.18));
  }, []);

  const clampCamera = useCallback(
    (x: number, y: number, zoom: number) => {
      const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
      const maxOffset = 480;
      const cx = Math.max(mapCenter.x - maxOffset, Math.min(mapCenter.x + maxOffset, x));
      const cy = Math.max(mapCenter.y - maxOffset, Math.min(mapCenter.y + maxOffset, y));
      return { x: cx, y: cy, zoom: z };
    },
    [mapCenter.x, mapCenter.y],
  );

  const handleResetView = useCallback(() => {
    const z = computeDefaultZoom();
    cameraRef.current.targetX = mapCenter.x;
    cameraRef.current.targetY = mapCenter.y;
    cameraRef.current.targetZoom = z;
    setZoomDisplay(Math.round(z * 100));
  }, [computeDefaultZoom, mapCenter.x, mapCenter.y]);

  const applyZoomAtScreenPoint = useCallback(
    (nextZoom: number, screenX: number, screenY: number) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cam = cameraRef.current;
      const clampedZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom));
      const worldX = (screenX - rect.width / 2) / cam.targetZoom + cam.targetX;
      const worldY = (screenY - rect.height / 2) / cam.targetZoom + cam.targetY;
      const newCamX = worldX - (screenX - rect.width / 2) / clampedZoom;
      const newCamY = worldY - (screenY - rect.height / 2) / clampedZoom;
      const clamped = clampCamera(newCamX, newCamY, clampedZoom);
      cam.targetX = clamped.x;
      cam.targetY = clamped.y;
      cam.targetZoom = clamped.zoom;
      setZoomDisplay(Math.round(clamped.zoom * 100));
    },
    [clampCamera],
  );

  const handleZoomStep = useCallback(
    (delta: number) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      applyZoomAtScreenPoint(cameraRef.current.targetZoom + delta, rect.width / 2, rect.height / 2);
    },
    [applyZoomAtScreenPoint],
  );

  // Live resource node counts within unlocked territory
  const nodeCounts = useMemo(() => {
    const unlockedSet = getUnlockedTileSet(state);
    let vents = 0;
    let ridges = 0;
    let trenches = 0;
    for (let i = 0; i < state.tiles.length; i++) {
      if (!unlockedSet.has(i)) continue;
      const t = state.tiles[i];
      if (t.terrain === "vent") vents++;
      else if (t.terrain === "ridge") ridges++;
      else if (t.terrain === "trench") trenches++;
    }
    return { vents, ridges, trenches, unlockedCount: unlockedSet.size };
  }, [state]);

  // Pointer drag + pinch zoom state
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureRef = useRef({
    dragging: false,
    moved: false,
    startX: 0,
    startY: 0,
    originCamX: 0,
    originCamY: 0,
    pinchDist: 0,
    pinchZoom: 1,
  });

  const screenToGridHit = useCallback((clientX: number, clientY: number) => {
    const el = containerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const cam = cameraRef.current;
    const wx = (sx - rect.width / 2) / cam.zoom + cam.x;
    const wy = (sy - rect.height / 2) / cam.zoom + cam.y;
    return worldToGrid(wx, wy, HEX_RADIUS);
  }, []);

  // Native non-passive wheel listener for cursor-centered zoom
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.14 : 0.88;
      applyZoomAtScreenPoint(cameraRef.current.targetZoom * factor, sx, sy);
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [applyZoomAtScreenPoint]);

  // Main HiDPI ResizeObserver + 60fps requestAnimationFrame rendering loop
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let cssW = container.clientWidth || 800;
    let cssH = container.clientHeight || 600;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      cssW = Math.max(1, rect.width);
      cssH = Math.max(1, rect.height);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (!cameraRef.current.initialized) {
        const initZ = computeDefaultZoom();
        cameraRef.current.zoom = initZ;
        cameraRef.current.targetZoom = initZ;
        cameraRef.current.x = mapCenter.x;
        cameraRef.current.y = mapCenter.y;
        cameraRef.current.targetX = mapCenter.x;
        cameraRef.current.targetY = mapCenter.y;
        cameraRef.current.initialized = true;
        setZoomDisplay(Math.round(initZ * 100));
      }
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    // Pre-compute world positions for all 100 hex tiles once (zero per-frame trig)
    const tilePositions = Array.from({ length: GRID_SIZE * GRID_SIZE }, (_, idx) => {
      const x = idx % GRID_SIZE;
      const y = Math.floor(idx / GRID_SIZE);
      return gridToWorld(x, y, HEX_RADIUS);
    });

    // Ambient abyssal bioluminescent motes
    const motes = Array.from({ length: 28 }, (_, i) => ({
      x: tileHash(i, 3, 7) * 1400 - 300,
      y: tileHash(i, 9, 13) * 1200 - 250,
      r: 1.0 + tileHash(i, 5, 11) * 1.6,
      speed: 5 + tileHash(i, 2, 19) * 8,
      phase: tileHash(i, 8, 23) * Math.PI * 2,
    }));

    let rafId = 0;

    const render = (nowMs: number) => {
      const t = nowMs / 1000;
      const cam = cameraRef.current;
      const lerp = reducedMotion ? 1 : 0.18;
      cam.x += (cam.targetX - cam.x) * lerp;
      cam.y += (cam.targetY - cam.y) * lerp;
      cam.zoom += (cam.targetZoom - cam.zoom) * lerp;

      const {
        state: curState,
        connectedIndices: curConnected,
        selectedTile: curSelected,
        recommendedTile: curRecommended,
        particles: curParticles,
        surgeActive: curSurge,
        nodeFilter: curFilter,
        showYields: curShowYields,
        hoveredCoord: curHover,
      } = propsRef.current;

      const unlockedSet = getUnlockedTileSet(curState);
      const hasConduits = curState.unlockedTechs.includes("pressure_conduits");
      const networkBonusPct = hasConduits ? 40 : 25;

      // 1. Atmospheric deep-sea background with top-left directional ambient wash
      const bgGrad = ctx.createRadialGradient(
        cssW * 0.34,
        cssH * 0.24,
        30,
        cssW * 0.52,
        cssH * 0.55,
        Math.max(cssW, cssH) * 0.9,
      );
      bgGrad.addColorStop(0, curSurge ? "#12293e" : "#0b2036");
      bgGrad.addColorStop(0.55, "#06111f");
      bgGrad.addColorStop(1, "#02060d");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, cssW, cssH);

      // Apply camera transform
      ctx.save();
      ctx.translate(cssW / 2, cssH / 2);
      ctx.scale(cam.zoom, cam.zoom);
      ctx.translate(-cam.x, -cam.y);

      // 2. Subtle seabed ambient motes
      if (!reducedMotion) {
        ctx.fillStyle = "rgba(125, 211, 252, 0.13)";
        for (const m of motes) {
          const my = m.y - ((t * m.speed) % 900);
          const wrappedY = my < -250 ? my + 900 : my;
          const mx = m.x + Math.sin(t * 0.5 + m.phase) * 14;
          ctx.beginPath();
          ctx.arc(mx, wrappedY, m.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      const fogTileSprite = getFogTileSprite();

      // 3. Batched 2.5D Hex Slab Pass (painter's order: top row to bottom row)
      for (let i = 0; i < curState.tiles.length; i++) {
        const tile = curState.tiles[i];
        const pos = tilePositions[i];
        const unlocked = unlockedSet.has(i);

        if (unlocked) {
          const variant = (tile.x * 7 + tile.y * 13) & 3;
          const sprite = getTileSprite(tile.terrain, variant);
          if (sprite) {
            ctx.drawImage(
              sprite,
              pos.x - TILE_SPRITE_ANCHOR_X,
              pos.y - TILE_SPRITE_ANCHOR_Y,
              TILE_SPRITE_W,
              TILE_SPRITE_H,
            );
          }

          // Subtle node-filter tint when user filters vents/ridges/trenches
          if (curFilter !== "all" && tile.terrain === curFilter) {
            const c = NODE_COLORS[curFilter];
            traceHexPath(ctx, pos.x, pos.y, HEX_RADIUS - 1.5);
            ctx.fillStyle = `${c}28`;
            ctx.fill();
            ctx.strokeStyle = `${c}aa`;
            ctx.lineWidth = 1.6;
            ctx.stroke();
          }
        } else if (fogTileSprite) {
          ctx.drawImage(
            fogTileSprite,
            pos.x - TILE_SPRITE_ANCHOR_X,
            pos.y - TILE_SPRITE_ANCHOR_Y,
            TILE_SPRITE_W,
            TILE_SPRITE_H,
          );
        }
      }

      // 4. Thin semi-transparent ribbon territory borders along outer edges of unlocked territory
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (let i = 0; i < curState.tiles.length; i++) {
        if (!unlockedSet.has(i)) continue;
        const tile = curState.tiles[i];
        const pos = tilePositions[i];
        const corners = getHexCorners(pos.x, pos.y, HEX_RADIUS - 1.2);
        const { q, r } = gridToAxial(tile.x, tile.y);

        for (let edge = 0; edge < 6; edge++) {
          const dir = AXIAL_EDGE_NEIGHBORS[edge];
          const nb = axialToGrid(q + dir.q, r + dir.r);
          const nbIdx = nb.y * GRID_SIZE + nb.x;
          const nbUnlocked =
            nb.x >= 0 &&
            nb.y >= 0 &&
            nb.x < GRID_SIZE &&
            nb.y < GRID_SIZE &&
            unlockedSet.has(nbIdx);
          if (nbUnlocked) continue;

          const p1 = corners[edge];
          const p2 = corners[(edge + 1) % 6];

          // Soft wide semi-transparent ribbon glow
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.strokeStyle = curSurge
            ? "rgba(251, 191, 36, 0.32)"
            : "rgba(56, 189, 248, 0.30)";
          ctx.lineWidth = 4.2;
          ctx.stroke();

          // Crisp thin inner ribbon highlight
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.strokeStyle = curSurge
            ? "rgba(253, 224, 71, 0.72)"
            : "rgba(186, 230, 253, 0.65)";
          ctx.lineWidth = 1.15;
          ctx.stroke();
        }
      }
      ctx.restore();

      // 5. Raised Metallic Conduits for Pipelines connecting adjacent buildings
      ctx.save();
      ctx.lineCap = "round";
      for (let i = 0; i < curState.tiles.length; i++) {
        const tile = curState.tiles[i];
        if (!tile.building || !unlockedSet.has(i)) continue;
        const p1 = tilePositions[i];

        const neighbors = [
          { nx: tile.x + 1, ny: tile.y },
          { nx: tile.x, ny: tile.y + 1 },
        ];
        for (const { nx, ny } of neighbors) {
          if (nx >= GRID_SIZE || ny >= GRID_SIZE) continue;
          const nIdx = ny * GRID_SIZE + nx;
          if (!unlockedSet.has(nIdx)) continue;
          const nb = curState.tiles[nIdx];
          if (!nb?.building) continue;
          const p2 = tilePositions[nIdx];
          const isLinked = curConnected.has(i) && curConnected.has(nIdx);

          // Grounded conduit drop shadow
          ctx.beginPath();
          ctx.moveTo(p1.x + 2, p1.y + 5.5);
          ctx.lineTo(p2.x + 2, p2.y + 5.5);
          ctx.strokeStyle = "rgba(2, 6, 14, 0.55)";
          ctx.lineWidth = 6.2;
          ctx.stroke();

          // Dark metallic outer pipe casing
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y + 2);
          ctx.lineTo(p2.x, p2.y + 2);
          ctx.strokeStyle = "#1e293b";
          ctx.lineWidth = 5.4;
          ctx.stroke();

          // Mid steel body
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y + 1.5);
          ctx.lineTo(p2.x, p2.y + 1.5);
          ctx.strokeStyle = "#64748b";
          ctx.lineWidth = 3.2;
          ctx.stroke();

          // Top-left metallic specular ridge
          ctx.beginPath();
          ctx.moveTo(p1.x - 0.6, p1.y + 0.6);
          ctx.lineTo(p2.x - 0.6, p2.y + 0.6);
          ctx.strokeStyle = "rgba(226, 232, 240, 0.55)";
          ctx.lineWidth = 1.1;
          ctx.stroke();

          // Energy flow pulse inside connected conduits
          if (isLinked && !reducedMotion) {
            const frac = (t * 0.7 + (tile.x + tile.y) * 0.19) % 1;
            const px = p1.x + (p2.x - p1.x) * frac;
            const py = p1.y + 1.5 + (p2.y - p1.y) * frac;
            ctx.fillStyle = curSurge ? "#fde047" : "#5eead4";
            ctx.beginPath();
            ctx.arc(px, py, 2.1, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.restore();

      // 6. Solid 2.5D Terrain Props & Structures (painter's order by row)
      const nowEpoch = Date.now();
      for (let i = 0; i < curState.tiles.length; i++) {
        const tile = curState.tiles[i];
        if (!unlockedSet.has(i)) continue;
        const pos = tilePositions[i];
        const isNodeHighlighted = curFilter !== "all" && tile.terrain === curFilter;

        drawTerrainProps25D(ctx, tile, pos.x, pos.y, t, reducedMotion, isNodeHighlighted);

        if (tile.building) {
          const age = Math.max(0, nowEpoch - tile.building.builtAt);
          let spawnScale = 1;
          if (!reducedMotion && age < 320) {
            const u = age / 320;
            spawnScale = u < 0.65 ? 0.55 + (u / 0.65) * 0.56 : 1.11 - ((u - 0.65) / 0.35) * 0.11;
          }
          drawStructure25D(
            ctx,
            tile.building.type,
            tile.building.level,
            pos.x,
            pos.y,
            curConnected.has(i),
            t,
            reducedMotion,
            spawnScale,
          );
        }
      }

      // 7. Soft, Muted Fog-of-War Cloud Layers over unexplored outer hexes (NO padlocks)
      for (let i = 0; i < curState.tiles.length; i++) {
        if (unlockedSet.has(i)) continue;
        const tile = curState.tiles[i];
        const pos = tilePositions[i];
        const frontier = isFrontierTile(curState, tile.x, tile.y);
        const cloudVariant = (tile.x * 5 + tile.y * 11) % 3;
        const cloudSprite = getFogCloudSprite(cloudVariant);

        if (cloudSprite) {
          const driftX = reducedMotion
            ? 0
            : Math.sin(t * 0.22 + tile.x * 0.9 + tile.y * 0.6) * 5.5;
          const driftY = reducedMotion
            ? 0
            : Math.cos(t * 0.18 + tile.y * 1.1 + tile.x * 0.4) * 3.5;

          ctx.save();
          // Frontier fog is slightly thinner to hint that it can be surveyed next
          ctx.globalAlpha = frontier ? 0.68 : 0.94;
          const scale = frontier ? 0.88 : 1.06;
          const drawSize = CLOUD_SPRITE_SIZE * scale;
          ctx.drawImage(
            cloudSprite,
            pos.x - drawSize / 2 + driftX,
            pos.y - drawSize / 2 + driftY,
            drawSize,
            drawSize,
          );
          ctx.restore();
        }

        // Subtle mist highlight on hoverable frontier hex
        if (frontier && curHover && curHover.x === tile.x && curHover.y === tile.y) {
          traceHexPath(ctx, pos.x, pos.y, HEX_RADIUS - 1.5);
          ctx.strokeStyle = "rgba(125, 211, 252, 0.55)";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      // 8. Hover, Recommended Onboarding, & Selection Highlights
      if (curHover) {
        const hIdx = curHover.y * GRID_SIZE + curHover.x;
        if (unlockedSet.has(hIdx)) {
          const pos = tilePositions[hIdx];
          traceHexPath(ctx, pos.x, pos.y, HEX_RADIUS - 1.4);
          ctx.strokeStyle = "rgba(224, 242, 254, 0.55)";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      if (curRecommended) {
        const rIdx = curRecommended.y * GRID_SIZE + curRecommended.x;
        const pos = tilePositions[rIdx];
        const ping = reducedMotion ? 0.5 : (t * 0.9) % 1;
        traceHexPath(ctx, pos.x, pos.y, HEX_RADIUS * (0.76 + ping * 0.24));
        ctx.strokeStyle = `rgba(34, 211, 238, ${(1 - ping) * 0.72})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      if (curSelected) {
        const sIdx = curSelected.y * GRID_SIZE + curSelected.x;
        const pos = tilePositions[sIdx];
        const pulse = reducedMotion ? 1 : 0.72 + 0.28 * Math.sin(t * 4.5);
        traceHexPath(ctx, pos.x, pos.y, HEX_RADIUS - 1);
        ctx.strokeStyle = `rgba(125, 211, 252, ${0.85 * pulse})`;
        ctx.lineWidth = 2.4;
        ctx.stroke();

        // Corner reticle pips
        const corners = getHexCorners(pos.x, pos.y, HEX_RADIUS - 1);
        ctx.fillStyle = "#e0f2fe";
        for (const c of corners) {
          ctx.beginPath();
          ctx.arc(c.x, c.y, 1.9, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 9. Floating Yield Indicators (clean translucent badges above structures)
      if (curShowYields && cam.zoom >= 0.78) {
        ctx.font = "700 9.5px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        for (let i = 0; i < curState.tiles.length; i++) {
          if (!unlockedSet.has(i)) continue;
          const tile = curState.tiles[i];
          if (!tile.building) continue;
          const tag = getBuildingYieldTag(tile, curConnected.has(i), networkBonusPct);
          if (!tag) continue;
          const pos = tilePositions[i];
          const bob = reducedMotion ? 0 : Math.sin(t * 1.9 + tile.x + tile.y) * 1.4;
          const by = pos.y - 26 + bob;
          const tw = ctx.measureText(tag.text).width + 10;

          ctx.fillStyle = "rgba(4, 14, 28, 0.80)";
          drawRoundedRect(ctx, pos.x - tw / 2, by - 7.5, tw, 15, 7.5);
          ctx.fill();
          ctx.strokeStyle = `${tag.color}55`;
          ctx.lineWidth = 0.9;
          ctx.stroke();

          ctx.fillStyle = tag.color;
          ctx.fillText(tag.text, pos.x, by + 0.5);
        }
      }

      // 10. Directional Particle Bursts & Floating Action Labels
      if (curParticles.length > 0) {
        ctx.font = "800 11px ui-sans-serif, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        for (const p of curParticles) {
          const pIdx = p.y * GRID_SIZE + p.x;
          const pos = tilePositions[pIdx] ?? gridToWorld(p.x, p.y, HEX_RADIUS);
          const ageMs = p.createdAt ? Math.max(0, nowEpoch - p.createdAt) : 200;
          const prog = Math.min(1, ageMs / 920);
          const alpha = 1 - prog;

          if (!reducedMotion) {
            for (let k = 0; k < 7; k++) {
              const ang = (k / 7) * Math.PI * 2 + prog * 0.5;
              const dist = 8 + prog * 28;
              ctx.fillStyle = p.color;
              ctx.globalAlpha = alpha * 0.85;
              ctx.beginPath();
              ctx.arc(
                pos.x + Math.cos(ang) * dist,
                pos.y - 6 + Math.sin(ang) * dist * 0.72,
                2.2 * (1 - prog * 0.6),
                0,
                Math.PI * 2,
              );
              ctx.fill();
            }
          }

          if (p.label) {
            ctx.globalAlpha = alpha;
            const ly = pos.y - 24 - prog * 26;
            ctx.fillStyle = "rgba(3, 10, 22, 0.84)";
            const lw = ctx.measureText(p.label).width + 12;
            drawRoundedRect(ctx, pos.x - lw / 2, ly - 9, lw, 18, 9);
            ctx.fill();
            ctx.fillStyle = p.color;
            ctx.fillText(p.label, pos.x, ly);
          }
          ctx.globalAlpha = 1;
        }
      }

      ctx.restore();
      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [computeDefaultZoom, mapCenter.x, mapCenter.y]);

  // Pointer handlers with drag-distance threshold & pinch zoom
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      gestureRef.current.dragging = true;
      gestureRef.current.moved = false;
      gestureRef.current.startX = e.clientX;
      gestureRef.current.startY = e.clientY;
      gestureRef.current.originCamX = cameraRef.current.targetX;
      gestureRef.current.originCamY = cameraRef.current.targetY;
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      gestureRef.current.pinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      gestureRef.current.pinchZoom = cameraRef.current.targetZoom;
      gestureRef.current.moved = true;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (gestureRef.current.pinchDist > 10) {
        const el = containerRef.current;
        if (el) {
          const rect = el.getBoundingClientRect();
          const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
          const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
          applyZoomAtScreenPoint(
            gestureRef.current.pinchZoom * (dist / gestureRef.current.pinchDist),
            midX,
            midY,
          );
        }
      }
      return;
    }

    if (gestureRef.current.dragging) {
      const dx = e.clientX - gestureRef.current.startX;
      const dy = e.clientY - gestureRef.current.startY;
      if (Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
        gestureRef.current.moved = true;
      }
      if (gestureRef.current.moved) {
        const cam = cameraRef.current;
        const clamped = clampCamera(
          gestureRef.current.originCamX - dx / cam.targetZoom,
          gestureRef.current.originCamY - dy / cam.targetZoom,
          cam.targetZoom,
        );
        cam.targetX = clamped.x;
        cam.targetY = clamped.y;
      }
      return;
    }

    const hit = screenToGridHit(e.clientX, e.clientY);
    setHoveredCoord((prev) => {
      if (!hit && !prev) return prev;
      if (hit && prev && hit.x === prev.x && hit.y === prev.y) return prev;
      return hit;
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const wasMoved = gestureRef.current.moved;
    const wasSingle = pointersRef.current.size <= 1;
    pointersRef.current.delete(e.pointerId);

    if (pointersRef.current.size === 0) {
      gestureRef.current.dragging = false;
      gestureRef.current.moved = false;
      if (wasSingle && !wasMoved) {
        const hit = screenToGridHit(e.clientX, e.clientY);
        if (hit) {
          onTileTap(hit.x, hit.y);
        }
      }
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size === 0) {
      gestureRef.current.dragging = false;
      gestureRef.current.moved = false;
    }
  };

  const activeCoord = hoveredCoord ?? selectedTile;
  const activeAxial = activeCoord ? gridToAxial(activeCoord.x, activeCoord.y) : null;
  const activeFrontier = activeCoord
    ? isFrontierTile(state, activeCoord.x, activeCoord.y)
    : false;
  const activeInSector = activeCoord
    ? isTileUnlocked(activeCoord.x, activeCoord.y, state.sectorTier)
    : false;

  return (
    <div
      ref={containerRef}
      className={`relative h-full w-full overflow-hidden select-none ${
        shaking ? "animate-micro-shake" : ""
      }`}
    >
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={() => setHoveredCoord(null)}
        className="block h-full w-full cursor-grab touch-none active:cursor-grabbing"
        aria-label="Abyssal Sanctuary 2.5D hexagonal seabed map"
      />

      {/* FLOATING RIGHT-SIDE ZOOM & YIELD CONTROLS */}
      <div className="pointer-events-auto absolute top-[124px] right-2.5 z-20 flex flex-col items-end gap-1.5 sm:right-4">
        <div className="flex items-center gap-1 rounded-xl border border-cyan-500/25 bg-[#051226]/78 p-1 shadow-lg backdrop-blur-md">
          <button
            type="button"
            onClick={() => handleZoomStep(-0.22)}
            aria-label="Zoom out"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 transition hover:bg-slate-800/80 hover:text-white active:scale-95"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <span className="min-w-[38px] text-center font-mono text-[10px] font-bold text-cyan-200">
            {zoomDisplay}%
          </span>
          <button
            type="button"
            onClick={() => handleZoomStep(0.22)}
            aria-label="Zoom in"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 transition hover:bg-slate-800/80 hover:text-white active:scale-95"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            aria-label="Recenter map"
            title="Recenter camera"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-cyan-300 transition hover:bg-slate-800/80 hover:text-cyan-100 active:scale-95"
          >
            <LocateFixed className="h-4 w-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowYields((v) => !v)}
          title="Toggle floating yield indicators"
          className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[10px] font-semibold shadow-md backdrop-blur-md transition active:scale-95 ${
            showYields
              ? "border-cyan-400/40 bg-cyan-950/75 text-cyan-200"
              : "border-slate-700/60 bg-[#051226]/75 text-slate-400 hover:text-slate-200"
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          <span>Yields</span>
        </button>
      </div>

      {/* FLOATING LEFT-SIDE COORDINATE & RESOURCE-NODE FILTER PILLS */}
      <div className="pointer-events-auto absolute top-[124px] left-2.5 z-20 flex flex-col items-start gap-1.5 sm:left-4">
        <div className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/25 bg-[#051226]/78 px-2.5 py-1.5 font-mono text-[10px] text-cyan-200 shadow-lg backdrop-blur-md">
          <Compass className="h-3.5 w-3.5 text-cyan-400" />
          <span>
            {activeCoord && activeAxial
              ? `${formatCoord(activeCoord.x, activeCoord.y)} (${activeAxial.q},${activeAxial.r})${
                  activeFrontier ? " · Frontier" : !activeInSector ? " · Deep Fog" : ""
                }`
              : `${nodeCounts.unlockedCount} Hexes · Drag / Tap Fog`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-700/60 bg-[#051226]/75 p-1 text-[10px] font-semibold shadow-md backdrop-blur-md">
          <button
            type="button"
            onClick={() => setNodeFilter("all")}
            className={`rounded-lg px-2 py-0.5 transition ${
              nodeFilter === "all"
                ? "bg-cyan-500/25 text-cyan-100"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setNodeFilter(nodeFilter === "vent" ? "all" : "vent")}
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 transition ${
              nodeFilter === "vent"
                ? "bg-orange-500/25 text-orange-200"
                : "text-slate-400 hover:text-orange-200"
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-orange-400" />
            {nodeCounts.vents}
          </button>
          <button
            type="button"
            onClick={() => setNodeFilter(nodeFilter === "ridge" ? "all" : "ridge")}
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 transition ${
              nodeFilter === "ridge"
                ? "bg-violet-500/25 text-violet-200"
                : "text-slate-400 hover:text-violet-200"
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-violet-400" />
            {nodeCounts.ridges}
          </button>
          <button
            type="button"
            onClick={() => setNodeFilter(nodeFilter === "trench" ? "all" : "trench")}
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 transition ${
              nodeFilter === "trench"
                ? "bg-emerald-500/25 text-emerald-200"
                : "text-slate-400 hover:text-emerald-200"
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            {nodeCounts.trenches}
          </button>
        </div>
      </div>
    </div>
  );
}
