"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Compass, Layers, LocateFixed, ZoomIn, ZoomOut } from "lucide-react";
import {
  BUILDING_DEFS,
  EXTERNAL_LINK_MULTIPLIER,
  GRID_SIZE,
  LINKABLE_COMPONENT_MAP,
  isTileUnlocked,
} from "@/lib/game/config";
import {
  canAfford,
  findAvailableExternalNodes,
  getBuildingCost,
  getUnlockedTileSet,
  isFrontierTile,
  isTileExpanded,
} from "@/lib/game/engine";
import {
  AXIAL_EDGE_NEIGHBORS,
  HEX_RADIUS,
  OBLIQUE_TILT_SCALE,
  axialToGrid,
  getHexCorners,
  getMapCenterWorld,
  gridHexDistance,
  gridToAxial,
  gridToWorld,
  isInsideCentralDome,
  tileHash,
  worldToGrid,
} from "@/lib/game/hex";
import type {
  BuildingType,
  GameSaveState,
  LinkedResourceType,
  PlaceableBuildingType,
  ResourceLink,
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
  activeLinks: ResourceLink[];
  linkedComponentIndices: Set<number>;
  linkedNodeIndices: Set<number>;
  linkingFromIdx: number | null;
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
const HEX_EXTRUDE_H = 6.5;

const NODE_COLORS: Record<Exclude<TerrainType, "plain">, string> = {
  vent: "#fb923c",
  ridge: "#a78bfa",
  trench: "#34d399",
};

interface BiomeColors {
  topLit: string;
  mid: string;
  shade: string;
  skirtLeft: string;
  skirtRight: string;
  rim: string;
}

const BIOME_COLORS: Record<TerrainType, BiomeColors> = {
  plain: {
    topLit: "#1f425a",
    mid: "#142e42",
    shade: "#0b1c2c",
    skirtLeft: "#112638",
    skirtRight: "#07121e",
    rim: "rgba(186, 230, 253, 0.26)",
  },
  vent: {
    topLit: "#3b2c2a",
    mid: "#251c22",
    shade: "#140f17",
    skirtLeft: "#22181b",
    skirtRight: "#0f090d",
    rim: "rgba(253, 186, 116, 0.30)",
  },
  ridge: {
    topLit: "#2f2a50",
    mid: "#1d1b38",
    shade: "#101024",
    skirtLeft: "#191731",
    skirtRight: "#0a0918",
    rim: "rgba(216, 180, 254, 0.30)",
  },
  trench: {
    topLit: "#17413f",
    mid: "#0e2d30",
    shade: "#081920",
    skirtLeft: "#0c2527",
    skirtRight: "#051216",
    rim: "rgba(167, 243, 208, 0.28)",
  },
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

function drawGroundShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  alpha = 0.48,
) {
  ctx.fillStyle = `rgba(1, 5, 13, ${alpha})`;
  ctx.beginPath();
  ctx.ellipse(cx + 3.5, cy + 3.5, rx, ry * OBLIQUE_TILT_SCALE, 0, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Draws layered parallax underwater sediment ridges in screen space before world transform.
 */
function drawParallaxSedimentRidges(
  ctx: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
  camX: number,
  camY: number,
) {
  const layers = [
    { parallax: 0.16, baseY: cssH * 0.36, amp: 52, freq: 0.0032, fill: "rgba(7, 23, 41, 0.55)", rim: "rgba(56, 189, 248, 0.06)" },
    { parallax: 0.32, baseY: cssH * 0.58, amp: 44, freq: 0.0046, fill: "rgba(5, 17, 32, 0.65)", rim: "rgba(103, 232, 249, 0.05)" },
  ];

  for (let l = 0; l < layers.length; l++) {
    const layer = layers[l];
    const offsetX = camX * layer.parallax;
    const offsetY = (camY - 220) * layer.parallax * 0.25;
    ctx.beginPath();
    ctx.moveTo(0, cssH);
    const step = 32;
    for (let sx = 0; sx <= cssW + step; sx += step) {
      const wx = sx + offsetX;
      const y =
        layer.baseY -
        offsetY +
        Math.sin(wx * layer.freq + l * 2.1) * layer.amp +
        Math.cos(wx * layer.freq * 2.3 - l) * (layer.amp * 0.38);
      ctx.lineTo(sx, y);
    }
    ctx.lineTo(cssW, cssH);
    ctx.closePath();
    ctx.fillStyle = layer.fill;
    ctx.fill();

    ctx.strokeStyle = layer.rim;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
}

/**
 * Draws volumetric descending pelagic god rays across the diorama.
 */
function drawVolumetricGodRays(
  ctx: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
  t: number,
  reducedMotion: boolean,
  surgeActive: boolean,
) {
  ctx.save();
  const rays = [
    { xPct: 0.14, w: 120, alpha: 0.065, phase: 0.2 },
    { xPct: 0.34, w: 165, alpha: 0.08, phase: 1.5 },
    { xPct: 0.56, w: 140, alpha: 0.055, phase: 2.8 },
    { xPct: 0.78, w: 110, alpha: 0.05, phase: 4.1 },
  ];
  for (const ray of rays) {
    const sway = reducedMotion ? 0 : Math.sin(t * 0.35 + ray.phase) * 28;
    const shimmer = reducedMotion ? 1 : 0.78 + 0.22 * Math.sin(t * 0.75 + ray.phase);
    const topX = cssW * ray.xPct + sway;
    const botX = topX + cssH * 0.36;
    const grad = ctx.createLinearGradient(topX, 0, botX, cssH * 0.85);
    const rgb = surgeActive ? "253, 224, 71" : "125, 211, 252";
    grad.addColorStop(0, `rgba(${rgb}, ${ray.alpha * shimmer})`);
    grad.addColorStop(0.55, `rgba(${rgb}, ${ray.alpha * 0.35 * shimmer})`);
    grad.addColorStop(1, `rgba(${rgb}, 0)`);

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(topX - ray.w * 0.35, -20);
    ctx.lineTo(topX + ray.w * 0.35, -20);
    ctx.lineTo(botX + ray.w * 0.95, cssH * 0.92);
    ctx.lineTo(botX - ray.w * 0.65, cssH * 0.92);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draws a single 100% procedural oblique 2.5D shaded hex slab with 6.5px bottom bevels,
 * top-left directional lighting, seam shadows, and subtle procedural grain.
 */
function drawProceduralObliqueHex(
  ctx: CanvasRenderingContext2D,
  tile: SeabedTile,
  cx: number,
  cy: number,
  unlocked: boolean,
  isNodeHighlighted: boolean,
) {
  const r = HEX_RADIUS - 0.8;
  const corners = getHexCorners(cx, cy, r);

  if (!unlocked) {
    // Muted recessed abyssal slab beneath fog-of-war
    ctx.beginPath();
    ctx.moveTo(corners[2].x, corners[2].y);
    ctx.lineTo(corners[3].x, corners[3].y);
    ctx.lineTo(corners[3].x, corners[3].y + 3);
    ctx.lineTo(corners[2].x, corners[2].y + 3);
    ctx.closePath();
    ctx.fillStyle = "#050c17";
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(corners[1].x, corners[1].y);
    ctx.lineTo(corners[2].x, corners[2].y);
    ctx.lineTo(corners[2].x, corners[2].y + 3);
    ctx.lineTo(corners[1].x, corners[1].y + 3);
    ctx.closePath();
    ctx.fillStyle = "#030710";
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(corners[0].x, corners[0].y);
    for (let i = 1; i < 6; i++) ctx.lineTo(corners[i].x, corners[i].y);
    ctx.closePath();
    ctx.fillStyle = "#0a1626";
    ctx.fill();
    ctx.strokeStyle = "rgba(71, 107, 145, 0.10)";
    ctx.lineWidth = 0.8;
    ctx.stroke();
    return;
  }

  const pal = BIOME_COLORS[tile.terrain];

  // Physical 2.5D bottom extrusion bevels (left bevel lit, right bevel shaded)
  ctx.beginPath();
  ctx.moveTo(corners[2].x, corners[2].y);
  ctx.lineTo(corners[3].x, corners[3].y);
  ctx.lineTo(corners[3].x, corners[3].y + HEX_EXTRUDE_H);
  ctx.lineTo(corners[2].x, corners[2].y + HEX_EXTRUDE_H);
  ctx.closePath();
  ctx.fillStyle = pal.skirtLeft;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(corners[1].x, corners[1].y);
  ctx.lineTo(corners[2].x, corners[2].y);
  ctx.lineTo(corners[2].x, corners[2].y + HEX_EXTRUDE_H);
  ctx.lineTo(corners[1].x, corners[1].y + HEX_EXTRUDE_H);
  ctx.closePath();
  ctx.fillStyle = pal.skirtRight;
  ctx.fill();

  // Top face directional gradient (top-left light source)
  ctx.beginPath();
  ctx.moveTo(corners[0].x, corners[0].y);
  for (let i = 1; i < 6; i++) ctx.lineTo(corners[i].x, corners[i].y);
  ctx.closePath();

  const grad = ctx.createLinearGradient(
    cx - r * 0.85,
    cy - r * 0.65,
    cx + r * 0.85,
    cy + r * 0.65,
  );
  grad.addColorStop(0, pal.topLit);
  grad.addColorStop(0.55, pal.mid);
  grad.addColorStop(1, pal.shade);
  ctx.fillStyle = grad;
  ctx.fill();

  // Subtle deterministic sediment grain dots (fast 6-dot batch per hex)
  ctx.fillStyle = "rgba(186, 230, 253, 0.08)";
  for (let g = 0; g < 6; g++) {
    const gx = cx + (tileHash(tile.x, tile.y, 100 + g) - 0.5) * r * 1.1;
    const gy = cy + (tileHash(tile.x, tile.y, 120 + g) - 0.5) * r * 0.72;
    ctx.fillRect(gx, gy, 1.5, 1.2);
  }

  // Top-left directional rim highlight
  ctx.beginPath();
  ctx.moveTo(corners[3].x, corners[3].y);
  ctx.lineTo(corners[4].x, corners[4].y);
  ctx.lineTo(corners[5].x, corners[5].y);
  ctx.lineTo(corners[0].x, corners[0].y);
  ctx.strokeStyle = pal.rim;
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // Soft bottom-right seam shadow
  ctx.beginPath();
  ctx.moveTo(corners[0].x, corners[0].y);
  ctx.lineTo(corners[1].x, corners[1].y);
  ctx.lineTo(corners[2].x, corners[2].y);
  ctx.lineTo(corners[3].x, corners[3].y);
  ctx.strokeStyle = "rgba(2, 6, 16, 0.55)";
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Distinct resource light accent
  if (tile.terrain !== "plain") {
    const accent = NODE_COLORS[tile.terrain];
    const glowR = isNodeHighlighted ? r * 0.92 : r * 0.68;
    const rg = ctx.createRadialGradient(cx, cy, 2, cx, cy, glowR);
    rg.addColorStop(0, `${accent}${isNodeHighlighted ? "52" : "2c"}`);
    rg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.ellipse(cx, cy, glowR, glowR * OBLIQUE_TILT_SCALE, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Draws procedural basalt rocks, swaying kelp curves, multi-faceted mineral ridges,
 * and steaming hydrothermal vents.
 */
function drawSeabedProps(
  ctx: CanvasRenderingContext2D,
  tile: SeabedTile,
  cx: number,
  cy: number,
  t: number,
  reducedMotion: boolean,
) {
  if (tile.building) return;

  if (tile.terrain === "plain") {
    // Procedural basalt rocks with dark shadows
    const rockCount = 2 + Math.floor(tileHash(tile.x, tile.y, 1) * 2);
    for (let i = 0; i < rockCount; i++) {
      const ox = (tileHash(tile.x, tile.y, 10 + i) - 0.5) * 34;
      const oy = (tileHash(tile.x, tile.y, 20 + i) - 0.5) * 18;
      const rw = 3 + tileHash(tile.x, tile.y, 30 + i) * 3.2;
      const rh = rw * 0.58;
      ctx.fillStyle = "rgba(2, 6, 14, 0.48)";
      ctx.beginPath();
      ctx.ellipse(cx + ox + 1.5, cy + oy + 1.8, rw, rh, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = i % 2 === 0 ? "#2d4c66" : "#1d354a";
      ctx.beginPath();
      ctx.moveTo(cx + ox - rw, cy + oy + 0.5);
      ctx.lineTo(cx + ox - rw * 0.3, cy + oy - rh * 1.4);
      ctx.lineTo(cx + ox + rw * 0.5, cy + oy - rh * 0.8);
      ctx.lineTo(cx + ox + rw, cy + oy + 0.6);
      ctx.closePath();
      ctx.fill();
    }
    return;
  }

  if (tile.terrain === "vent") {
    drawGroundShadow(ctx, cx, cy + 2, 16, 11, 0.5);

    // 2.5D volcanic chimney (lit left slope, dark right slope)
    ctx.beginPath();
    ctx.moveTo(cx - 14, cy + 6);
    ctx.lineTo(cx - 5, cy - 9);
    ctx.lineTo(cx, cy - 7);
    ctx.lineTo(cx, cy + 8);
    ctx.closePath();
    ctx.fillStyle = "#4d3834";
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(cx, cy - 7);
    ctx.lineTo(cx + 5, cy - 9);
    ctx.lineTo(cx + 14, cy + 6);
    ctx.lineTo(cx, cy + 8);
    ctx.closePath();
    ctx.fillStyle = "#1f1518";
    ctx.fill();

    // Glowing magma fissure crater
    const pulse = reducedMotion ? 1 : 0.8 + 0.2 * Math.sin(t * 3.5 + tile.x + tile.y);
    ctx.fillStyle = "#180d10";
    ctx.beginPath();
    ctx.ellipse(cx, cy - 8.5, 5.5, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(251, 146, 60, ${0.92 * pulse})`;
    ctx.beginPath();
    ctx.ellipse(cx, cy - 8.6, 3.8, 1.3, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rising ambient thermal steam & bubbles
    if (!reducedMotion) {
      for (let s = 0; s < 4; s++) {
        const ph = (t * 0.45 + s * 0.25 + tileHash(tile.x, tile.y, 40 + s)) % 1;
        const sx = cx + Math.sin(t * 1.6 + s * 2.2 + tile.x) * (2 + ph * 5.5);
        const sy = cy - 11 - ph * 26;
        const sr = 1.8 + ph * 5.5;
        ctx.fillStyle = `rgba(226, 232, 240, ${(1 - ph) * Math.min(1, ph * 4) * 0.24})`;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return;
  }

  if (tile.terrain === "ridge") {
    drawGroundShadow(ctx, cx, cy + 3, 19, 12, 0.52);

    const drawPeak = (px: number, py: number, w: number, h: number, lit: string, shade: string) => {
      ctx.beginPath();
      ctx.moveTo(px - w, py);
      ctx.lineTo(px, py - h);
      ctx.lineTo(px, py + 2);
      ctx.closePath();
      ctx.fillStyle = lit;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(px, py + 2);
      ctx.lineTo(px, py - h);
      ctx.lineTo(px + w, py - 0.5);
      ctx.closePath();
      ctx.fillStyle = shade;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(px, py - h);
      ctx.lineTo(px, py + 2);
      ctx.strokeStyle = "rgba(233, 213, 255, 0.55)";
      ctx.lineWidth = 0.85;
      ctx.stroke();
    };

    drawPeak(cx - 11, cy + 4, 8.5, 16, "#7c6ba8", "#231a3d");
    drawPeak(cx + 11, cy + 5, 7.5, 14, "#8b78b8", "#221a3b");
    drawPeak(cx - 1, cy + 6, 12, 25, "#a78bfa", "#2a1e4d");
    return;
  }

  // Kelp Trench: sunken shadow + swaying organic Bézier kelp curves
  drawGroundShadow(ctx, cx, cy + 3, 16, 10, 0.44);
  const sway = reducedMotion ? 0 : Math.sin(t * 2.0 + tile.x * 1.4 + tile.y) * 4.2;
  const fronds = [
    { ox: -11, h: 19, w: 2.8, color: "#059669" },
    { ox: -4, h: 25, w: 3.4, color: "#34d399" },
    { ox: 3, h: 22, w: 3.1, color: "#10b981" },
    { ox: 10, h: 17, w: 2.5, color: "#6ee7b7" },
  ];
  for (let i = 0; i < fronds.length; i++) {
    const f = fronds[i];
    const sw = sway * (0.7 + i * 0.15);
    ctx.beginPath();
    ctx.moveTo(cx + f.ox, cy + 6);
    ctx.bezierCurveTo(
      cx + f.ox - 3 + sw * 0.35,
      cy + 6 - f.h * 0.35,
      cx + f.ox + 3 + sw * 0.75,
      cy + 6 - f.h * 0.7,
      cx + f.ox + sw,
      cy + 6 - f.h,
    );
    ctx.strokeStyle = f.color;
    ctx.lineWidth = f.w;
    ctx.lineCap = "round";
    ctx.stroke();

    ctx.fillStyle = "rgba(167, 243, 208, 0.85)";
    ctx.beginPath();
    ctx.arc(cx + f.ox + sw, cy + 6 - f.h, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * 2-PASS GEODESIC DOME PIPELINE:
 * Pass 1: Backlit interior habitat structures + warm amber glow.
 * Pass 2: Semi-translucent faceted geodesic glass shell + diagonal specular streaks.
 */
function drawGeodesicDomeTwoPass(
  ctx: CanvasRenderingContext2D,
  radius: number,
  variant: "command" | "dome" | "farm" | "arcology",
  pulse: number,
) {
  // Metallic foundation collar
  const collar = ctx.createLinearGradient(-radius, 0, radius, 8);
  collar.addColorStop(0, variant === "arcology" ? "#fde047" : "#7c93ad");
  collar.addColorStop(0.55, variant === "arcology" ? "#92400e" : "#334155");
  collar.addColorStop(1, "#091322");
  ctx.fillStyle = collar;
  ctx.beginPath();
  ctx.ellipse(0, 4.5, radius * 1.08, radius * 0.52, 0, 0, Math.PI * 2);
  ctx.fill();

  // === PASS 1: Backlit interior habitat glow & miniature architecture ===
  const glowColor =
    variant === "farm"
      ? "rgba(52, 211, 153, 0.75)"
      : variant === "command"
        ? "rgba(34, 211, 238, 0.78)"
        : "rgba(251, 191, 36, 0.85)"; // Warm amber dome glow
  const innerGlow = ctx.createRadialGradient(0, -1, 1, 0, 1, radius * 0.95);
  innerGlow.addColorStop(0, glowColor);
  innerGlow.addColorStop(0.55, variant === "farm" ? "rgba(6, 95, 70, 0.55)" : "rgba(217, 119, 6, 0.35)");
  innerGlow.addColorStop(1, "rgba(7, 22, 40, 0.88)");
  ctx.fillStyle = innerGlow;
  ctx.beginPath();
  ctx.arc(0, 2, radius * 0.92, Math.PI, 0);
  ctx.ellipse(0, 2, radius * 0.92, radius * 0.38, 0, 0, Math.PI);
  ctx.fill();

  // Backlit interior micro-structures
  if (variant === "farm") {
    ctx.fillStyle = "#34d399";
    for (const ox of [-radius * 0.42, 0, radius * 0.42]) {
      ctx.beginPath();
      ctx.ellipse(ox, 0, 2.5, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Silhouette interior towers with warm amber lit windows
    const towers =
      variant === "arcology"
        ? [
            { x: -7, w: 4, h: 11 },
            { x: -2, w: 5, h: 15 },
            { x: 4, w: 4, h: 10 },
          ]
        : [
            { x: -5.5, w: 3.5, h: 8 },
            { x: -1.5, w: 4, h: 11 },
            { x: 3.2, w: 3.2, h: 7 },
          ];
    for (const tw of towers) {
      ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
      ctx.fillRect(tw.x, 2 - tw.h, tw.w, tw.h);
      ctx.fillStyle =
        variant === "command"
          ? `rgba(103, 232, 249, ${0.7 + pulse * 0.3})`
          : `rgba(253, 224, 71, ${0.75 + pulse * 0.25})`;
      for (let wy = 2 - tw.h + 2; wy < 0; wy += 3) {
        ctx.fillRect(tw.x + 0.8, wy, tw.w - 1.6, 1.3);
      }
    }
  }

  // === PASS 2: Semi-translucent faceted geodesic glass shell + specular streaks ===
  const glass = ctx.createRadialGradient(-radius * 0.35, -radius * 0.55, 1.5, 0, 0, radius * 1.15);
  glass.addColorStop(0, "rgba(224, 242, 254, 0.62)");
  glass.addColorStop(
    0.45,
    variant === "farm"
      ? "rgba(52, 211, 153, 0.22)"
      : variant === "arcology"
        ? "rgba(251, 191, 36, 0.24)"
        : "rgba(56, 189, 248, 0.25)",
  );
  glass.addColorStop(1, "rgba(8, 36, 62, 0.52)");
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.arc(0, 2, radius, Math.PI, 0);
  ctx.ellipse(0, 2, radius, radius * 0.4, 0, 0, Math.PI);
  ctx.fill();

  // Geodesic faceted strut lattice
  ctx.strokeStyle = "rgba(186, 230, 253, 0.32)";
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.ellipse(0, 2, radius * 0.48, radius, 0, Math.PI, 0);
  ctx.moveTo(-radius * 0.92, -radius * 0.22);
  ctx.quadraticCurveTo(0, -radius * 0.52, radius * 0.92, -radius * 0.22);
  ctx.moveTo(-radius * 0.65, -radius * 0.68);
  ctx.quadraticCurveTo(0, -radius * 0.86, radius * 0.65, -radius * 0.68);
  ctx.stroke();

  // Diagonal curved specular glass streaks
  ctx.strokeStyle = "rgba(255, 255, 255, 0.72)";
  ctx.lineWidth = 1.8;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(-radius * 0.3, -radius * 0.28, radius * 0.44, Math.PI * 1.06, Math.PI * 1.48);
  ctx.stroke();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(-radius * 0.16, -radius * 0.16, radius * 0.62, Math.PI * 1.16, Math.PI * 1.38);
  ctx.stroke();
}

/**
 * Draws structures: 2-pass geodesic domes & animated external machinery silhouettes with bubbles.
 */
function drawAbyssalisStructure(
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

  // Grounded contact shadow
  drawGroundShadow(
    ctx,
    0,
    3,
    type === "pipeline" ? 9 : type === "arcology" || type === "command" ? 20 : 16,
    type === "pipeline" ? 7 : 12,
    0.52,
  );

  switch (type) {
    case "command": {
      drawGeodesicDomeTwoPass(ctx, 15.5, "command", pulse);
      // Telemetry antenna mast
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0, -13.5);
      ctx.lineTo(0, -24);
      ctx.stroke();
      ctx.fillStyle = `rgba(103, 232, 249, ${0.75 + pulse * 0.25})`;
      ctx.beginPath();
      ctx.arc(0, -24.5, 2.8, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "dome": {
      // Soft ambient amber spill onto seabed
      const spill = ctx.createRadialGradient(0, 3, 4, 0, 3, 25);
      spill.addColorStop(0, "rgba(251, 191, 36, 0.24)");
      spill.addColorStop(1, "rgba(251, 191, 36, 0)");
      ctx.fillStyle = spill;
      ctx.beginPath();
      ctx.ellipse(0, 3, 25, 16, 0, 0, Math.PI * 2);
      ctx.fill();

      drawGeodesicDomeTwoPass(ctx, 14.5, "dome", pulse);
      break;
    }

    case "farm": {
      drawGeodesicDomeTwoPass(ctx, 14.2, "farm", pulse);
      break;
    }

    case "arcology": {
      const spill = ctx.createRadialGradient(0, 3, 5, 0, 3, 30);
      spill.addColorStop(0, "rgba(251, 191, 36, 0.34)");
      spill.addColorStop(1, "rgba(251, 191, 36, 0)");
      ctx.fillStyle = spill;
      ctx.beginPath();
      ctx.ellipse(0, 3, 30, 20, 0, 0, Math.PI * 2);
      ctx.fill();

      drawGeodesicDomeTwoPass(ctx, 17, "arcology", pulse);
      ctx.strokeStyle = "#fde68a";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(0, -6.5, 9.5, 3.2, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }

    case "thermal": {
      // Dark industrial machinery silhouette + spinning cooling turbine + bubble stream
      ctx.beginPath();
      ctx.moveTo(-14, 3);
      ctx.lineTo(0, 9);
      ctx.lineTo(0, -5);
      ctx.lineTo(-14, -10);
      ctx.closePath();
      ctx.fillStyle = "#475569";
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, 9);
      ctx.lineTo(14, 3);
      ctx.lineTo(14, -10);
      ctx.lineTo(0, -5);
      ctx.closePath();
      ctx.fillStyle = "#1e293b";
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.lineTo(14, -10);
      ctx.lineTo(0, -5);
      ctx.lineTo(-14, -10);
      ctx.closePath();
      ctx.fillStyle = "#64748b";
      ctx.fill();

      // Animated spinning cooling rotor on right face
      const rot = reducedMotion ? 0 : t * 4.2;
      ctx.save();
      ctx.translate(7, -1.5);
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 1.6;
      for (let b = 0; b < 3; b++) {
        const a = rot + (b * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * 4.5, Math.sin(a) * 3.6);
        ctx.stroke();
      }
      ctx.fillStyle = "#fb923c";
      ctx.beginPath();
      ctx.arc(0, 0, 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Dual exhaust stacks + molten furnace slit
      for (const sx of [-5.5, 4]) {
        ctx.fillStyle = "#334155";
        ctx.fillRect(sx - 2.4, -19, 4.8, 10);
        ctx.fillStyle = "#fb923c";
        ctx.beginPath();
        ctx.ellipse(sx, -19, 2.4, 1, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = `rgba(251, 146, 60, ${0.75 + pulse * 0.25})`;
      ctx.fillRect(-10.5, -2.5, 6.5, 3.2);

      // Rising bubble stream from exhaust
      if (!reducedMotion) {
        for (let b = 0; b < 3; b++) {
          const ph = (t * 0.6 + b * 0.33) % 1;
          ctx.strokeStyle = `rgba(253, 186, 116, ${(1 - ph) * 0.55})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(-5.5 + Math.sin(t * 2 + b) * 3, -21 - ph * 18, 1.2 + ph * 1.6, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      break;
    }

    case "harvester": {
      // Heavy metallic derrick silhouette + animated plunging drill + spinning flywheel + bubbles
      ctx.fillStyle = "#1e293b";
      ctx.beginPath();
      ctx.ellipse(0, 4.5, 14.5, 7, 0, 0, Math.PI * 2);
      ctx.fill();

      // Gantry A-frame silhouette
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-8, 3);
      ctx.lineTo(0, -18);
      ctx.lineTo(8, 3);
      ctx.moveTo(-4.5, -7);
      ctx.lineTo(4.5, -7);
      ctx.stroke();

      // Spinning flywheel gear at top
      const spin = reducedMotion ? 0 : t * 5.0;
      ctx.save();
      ctx.translate(0, -16);
      ctx.strokeStyle = "#c4b5fd";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(Math.cos(spin) * -3.5, Math.sin(spin) * -3.5);
      ctx.lineTo(Math.cos(spin) * 3.5, Math.sin(spin) * 3.5);
      ctx.stroke();
      ctx.restore();

      // Oscillating drill shaft plunging into seabed
      const plunge = reducedMotion ? 0 : Math.sin(t * 8.5) * 2.2;
      ctx.strokeStyle = "#e9d5ff";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(0, -13);
      ctx.lineTo(0, 3 + plunge);
      ctx.stroke();

      // Rising extraction bubble stream
      if (!reducedMotion) {
        for (let b = 0; b < 3; b++) {
          const ph = (t * 0.72 + b * 0.33) % 1;
          ctx.strokeStyle = `rgba(196, 181, 253, ${(1 - ph) * 0.6})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(4 + Math.sin(t * 2.4 + b) * 2.8, -4 - ph * 22, 1.1 + ph * 1.5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      break;
    }

    case "pipeline": {
      const hub = ctx.createRadialGradient(-2, -2, 1, 0, 0, 8.5);
      hub.addColorStop(0, "#e2e8f0");
      hub.addColorStop(0.55, "#475569");
      hub.addColorStop(1, "#0f172a");
      ctx.fillStyle = hub;
      ctx.beginPath();
      ctx.ellipse(0, 1, 8.2, 4.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = connected ? "#2dd4bf" : "#64748b";
      ctx.beginPath();
      ctx.ellipse(0, 0, 3.8, 2.1, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "plaza": {
      ctx.fillStyle = "#334155";
      ctx.beginPath();
      ctx.ellipse(0, 4.5, 16, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#64748b";
      ctx.beginPath();
      ctx.ellipse(0, 1.8, 12.5, 5.8, 0, 0, Math.PI * 2);
      ctx.fill();

      const glow = ctx.createRadialGradient(0, -4, 1, 0, -2, 13);
      glow.addColorStop(0, "rgba(249, 168, 212, 0.92)");
      glow.addColorStop(0.6, "rgba(244, 114, 182, 0.42)");
      glow.addColorStop(1, "rgba(157, 23, 77, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, -3, 12, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "spire": {
      ctx.fillStyle = "#334155";
      ctx.beginPath();
      ctx.ellipse(0, 5, 13, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(-6.5, 4);
      ctx.lineTo(0, -25);
      ctx.lineTo(0, 6);
      ctx.closePath();
      ctx.fillStyle = "#a5b4fc";
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, 6);
      ctx.lineTo(0, -25);
      ctx.lineTo(6.5, 4);
      ctx.closePath();
      ctx.fillStyle = "#1e1b4b";
      ctx.fill();

      // Rotating telemetry halo ring
      const orbX = reducedMotion ? 9 : Math.cos(t * 2.4) * 10;
      ctx.strokeStyle = `rgba(165, 180, 252, ${0.6 + pulse * 0.35})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(0, -13, 10, 3.4, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#e0e7ff";
      ctx.beginPath();
      ctx.arc(orbX, -13 + Math.sin(t * 2.4) * 3.2, 2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  // Upgrade tier pips
  if (level > 1 && type !== "pipeline") {
    for (let p = 0; p < level; p++) {
      const px = (p - (level - 1) / 2) * 5.2;
      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.arc(px, 12.5, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Unlinked warning beacon
  if (!connected && type !== "command") {
    ctx.fillStyle = "#fb7185";
    ctx.beginPath();
    ctx.arc(13, -12, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#080f1d";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draws glowing holographic placement preview on hovered hex:
 * Cyan (#22d3ee) when valid, Coral-Red (#fb7185) when invalid.
 */
function drawHolographicPreview(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  valid: boolean,
  label: string,
  t: number,
  reducedMotion: boolean,
) {
  const color = valid ? "#22d3ee" : "#fb7185";
  const rgb = valid ? "34, 211, 238" : "251, 113, 133";
  const pulse = reducedMotion ? 0.85 : 0.72 + 0.28 * Math.sin(t * 5.5);

  ctx.save();
  // Translucent holographic hex fill
  traceHexPath(ctx, cx, cy, HEX_RADIUS - 1.5);
  ctx.fillStyle = `rgba(${rgb}, ${0.18 * pulse})`;
  ctx.fill();
  ctx.strokeStyle = `rgba(${rgb}, ${0.9 * pulse})`;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Holographic projected dome/structure silhouette wireframe
  ctx.strokeStyle = `rgba(${rgb}, ${0.8 * pulse})`;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(cx, cy + 1, 13.5, Math.PI, 0);
  ctx.ellipse(cx, cy + 1, 13.5, 5.5, 0, 0, Math.PI);
  ctx.stroke();

  // Horizontal holographic scanlines
  ctx.strokeStyle = `rgba(${rgb}, 0.35)`;
  ctx.lineWidth = 0.85;
  for (let sy = -10; sy <= 4; sy += 3.5) {
    const scanOff = reducedMotion ? 0 : (t * 14) % 3.5;
    ctx.beginPath();
    ctx.moveTo(cx - 11, cy + sy + scanOff);
    ctx.lineTo(cx + 11, cy + sy + scanOff);
    ctx.stroke();
  }

  // Floating status badge
  ctx.font = "800 9.5px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const tw = ctx.measureText(label).width + 12;
  const by = cy - 22;
  ctx.fillStyle = "rgba(4, 12, 24, 0.88)";
  drawRoundedRect(ctx, cx - tw / 2, by - 8, tw, 16, 8);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fillText(label, cx, by + 0.5);
  ctx.restore();
}

const LINK_RESOURCE_COLORS: Record<LinkedResourceType, { main: string; glow: string }> = {
  energy: { main: "#fb923c", glow: "rgba(251, 146, 60, 0.55)" },
  minerals: { main: "#a78bfa", glow: "rgba(167, 139, 250, 0.55)" },
  oxygen: { main: "#34d399", glow: "rgba(52, 211, 153, 0.55)" },
};

const CENTRAL_DOME_RX = HEX_RADIUS * 4.55;
const CENTRAL_DOME_RY = CENTRAL_DOME_RX * OBLIQUE_TILT_SCALE;

/**
 * Pass 1 of the Central Sanctuary Dome: foundation shadow, titanium bulkhead ring,
 * pressurized interior deck, and perimeter airlock ports.
 */
function drawCentralDomeFoundation(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  t: number,
  reducedMotion: boolean,
  surgeActive: boolean,
) {
  ctx.save();

  const shadow = ctx.createRadialGradient(cx + 8, cy + 16, rx * 0.55, cx + 8, cy + 16, rx * 1.18);
  shadow.addColorStop(0, "rgba(1, 5, 13, 0.68)");
  shadow.addColorStop(0.75, "rgba(1, 5, 13, 0.32)");
  shadow.addColorStop(1, "rgba(1, 5, 13, 0)");
  ctx.fillStyle = shadow;
  ctx.beginPath();
  ctx.ellipse(cx + 8, cy + 16, rx * 1.15, ry * 1.15, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#0b1a2e";
  ctx.beginPath();
  ctx.ellipse(cx, cy + 10, rx + 10, ry + 8, 0, 0, Math.PI * 2);
  ctx.fill();

  const rimGrad = ctx.createLinearGradient(cx - rx, cy - ry, cx + rx, cy + ry);
  rimGrad.addColorStop(0, "#475569");
  rimGrad.addColorStop(0.45, "#1e3a5f");
  rimGrad.addColorStop(1, "#0f172a");
  ctx.fillStyle = rimGrad;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx + 9, ry + 6.5, 0, 0, Math.PI * 2);
  ctx.fill();

  const deckGrad = ctx.createRadialGradient(cx - 22, cy - 18, 12, cx, cy, rx);
  deckGrad.addColorStop(0, surgeActive ? "rgba(251, 191, 36, 0.24)" : "rgba(56, 189, 248, 0.20)");
  deckGrad.addColorStop(0.58, "rgba(12, 34, 58, 0.90)");
  deckGrad.addColorStop(1, "rgba(6, 18, 34, 0.96)");
  ctx.fillStyle = deckGrad;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx - 3, ry - 2.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "rgba(125, 211, 252, 0.12)";
  ctx.lineWidth = 1;
  for (const frac of [0.36, 0.68, 0.94]) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * frac, ry * frac, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  const pulse = reducedMotion ? 0.75 : 0.6 + 0.4 * Math.sin(t * 2.2);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const px = cx + Math.cos(a) * (rx + 2);
    const py = cy + Math.sin(a) * (ry + 1.5);
    ctx.fillStyle = "#334155";
    ctx.beginPath();
    ctx.arc(px, py, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = surgeActive
      ? `rgba(253, 224, 71, ${0.55 * pulse})`
      : `rgba(56, 189, 248, ${0.45 * pulse})`;
    ctx.beginPath();
    ctx.arc(px, py, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Pass 2 of the Central Sanctuary Dome: translucent geodesic canopy with ribs and
 * specular streaks drawn over interior components while keeping them readable.
 */
function drawCentralDomeCanopy(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  t: number,
  reducedMotion: boolean,
  surgeActive: boolean,
) {
  ctx.save();
  const pulse = reducedMotion ? 0.85 : 0.75 + 0.25 * Math.sin(t * 1.8);
  const canopyTopY = cy - ry * 1.18;

  const glass = ctx.createRadialGradient(
    cx - rx * 0.28,
    cy - ry * 0.55,
    rx * 0.08,
    cx,
    cy - ry * 0.1,
    rx * 1.08,
  );
  glass.addColorStop(0, "rgba(224, 242, 254, 0.14)");
  glass.addColorStop(0.45, surgeActive ? "rgba(251, 191, 36, 0.06)" : "rgba(56, 189, 248, 0.06)");
  glass.addColorStop(0.84, "rgba(14, 116, 144, 0.04)");
  glass.addColorStop(1, surgeActive ? "rgba(253, 224, 71, 0.20)" : "rgba(125, 211, 252, 0.20)");

  ctx.beginPath();
  ctx.ellipse(cx, cy, rx + 2, ry + 1.5, 0, 0, Math.PI, false);
  ctx.bezierCurveTo(
    cx - rx * 1.02,
    canopyTopY + ry * 0.22,
    cx + rx * 1.02,
    canopyTopY + ry * 0.22,
    cx + rx + 2,
    cy,
  );
  ctx.closePath();
  ctx.fillStyle = glass;
  ctx.fill();

  ctx.strokeStyle = surgeActive
    ? `rgba(254, 240, 138, ${0.24 * pulse})`
    : `rgba(186, 230, 253, ${0.22 * pulse})`;
  ctx.lineWidth = 1.25;
  for (const offset of [-0.66, -0.32, 0, 0.32, 0.66]) {
    const span = Math.sqrt(Math.max(0.05, 1 - offset * offset));
    ctx.beginPath();
    ctx.moveTo(cx + rx * offset * 0.96, cy + span * ry);
    ctx.quadraticCurveTo(
      cx + rx * offset * 0.55,
      canopyTopY + ry * 0.08,
      cx + rx * offset * 0.92,
      cy - span * ry * 0.82,
    );
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(cx - rx - 2, cy);
  ctx.bezierCurveTo(
    cx - rx * 0.98,
    canopyTopY + ry * 0.22,
    cx + rx * 0.98,
    canopyTopY + ry * 0.22,
    cx + rx + 2,
    cy,
  );
  ctx.strokeStyle = surgeActive
    ? `rgba(253, 224, 71, ${0.58 * pulse})`
    : `rgba(125, 211, 252, ${0.52 * pulse})`;
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(cx, cy, rx + 2, ry + 1.5, 0, 0.06, Math.PI - 0.06, false);
  ctx.strokeStyle = surgeActive ? "rgba(251, 191, 36, 0.55)" : "rgba(56, 189, 248, 0.48)";
  ctx.lineWidth = 2.6;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx - rx * 0.62, cy - ry * 0.44);
  ctx.quadraticCurveTo(cx - rx * 0.22, canopyTopY + ry * 0.36, cx + rx * 0.16, canopyTopY + ry * 0.42);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.30)";
  ctx.lineWidth = 3.2;
  ctx.lineCap = "round";
  ctx.stroke();

  const plaqueY = cy + ry + 6;
  ctx.font = "800 9px ui-sans-serif, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const label = "CENTRAL SANCTUARY DOME";
  const lw = ctx.measureText(label).width + 16;
  ctx.fillStyle = "rgba(4, 15, 30, 0.84)";
  drawRoundedRect(ctx, cx - lw / 2, plaqueY - 8.5, lw, 17, 8.5);
  ctx.fill();
  ctx.strokeStyle = surgeActive ? "rgba(253, 224, 71, 0.55)" : "rgba(56, 189, 248, 0.45)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = surgeActive ? "#fef08a" : "#bae6fd";
  ctx.fillText(label, cx, plaqueY + 0.5);

  ctx.restore();
}

/**
 * Umbilical conduits from internal dome components through the dome airlock
 * to scarce external resource nodes, with inward-flowing resource pulses.
 */
function drawUmbilicalResourceLinks(
  ctx: CanvasRenderingContext2D,
  links: ResourceLink[],
  tilePositions: Array<{ x: number; y: number }>,
  domeCenter: { x: number; y: number },
  domeRx: number,
  domeRy: number,
  t: number,
  reducedMotion: boolean,
  surgeActive: boolean,
) {
  if (links.length === 0) return;
  ctx.save();
  ctx.lineCap = "round";

  for (const link of links) {
    const compPos = tilePositions[link.componentIdx];
    const nodePos = tilePositions[link.nodeIdx];
    if (!compPos || !nodePos) continue;

    const palette = LINK_RESOURCE_COLORS[link.resourceType];
    const dx = nodePos.x - domeCenter.x;
    const dy = nodePos.y - domeCenter.y;
    const ang = Math.atan2(dy / domeRy, dx / domeRx);
    const airlockX = domeCenter.x + Math.cos(ang) * (domeRx + 2);
    const airlockY = domeCenter.y + Math.sin(ang) * (domeRy + 1.5);
    const extMidX = (airlockX + nodePos.x) / 2;
    const extMidY = (airlockY + nodePos.y) / 2 + 12;

    ctx.beginPath();
    ctx.moveTo(airlockX + 2, airlockY + 6);
    ctx.quadraticCurveTo(extMidX + 2, extMidY + 6, nodePos.x + 2, nodePos.y + 6);
    ctx.strokeStyle = "rgba(1, 5, 13, 0.55)";
    ctx.lineWidth = 6.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(compPos.x, compPos.y);
    ctx.lineTo(airlockX, airlockY);
    ctx.strokeStyle = "rgba(15, 23, 42, 0.85)";
    ctx.lineWidth = 4.6;
    ctx.stroke();
    ctx.strokeStyle = palette.glow;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(airlockX, airlockY);
    ctx.quadraticCurveTo(extMidX, extMidY, nodePos.x, nodePos.y);
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 5.6;
    ctx.stroke();
    ctx.strokeStyle = palette.main;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    ctx.fillStyle = "#1e293b";
    ctx.beginPath();
    ctx.arc(airlockX, airlockY, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = palette.main;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    if (!reducedMotion) {
      const speed = surgeActive ? 0.95 : 0.58;
      for (let p = 0; p < 3; p++) {
        const phase = (t * speed + p * 0.333) % 1;
        let px: number;
        let py: number;
        if (phase < 0.65) {
          const u = phase / 0.65;
          const inv = 1 - u;
          px = inv * inv * nodePos.x + 2 * inv * u * extMidX + u * u * airlockX;
          py = inv * inv * nodePos.y + 2 * inv * u * extMidY + u * u * airlockY;
        } else {
          const u = (phase - 0.65) / 0.35;
          px = airlockX + (compPos.x - airlockX) * u;
          py = airlockY + (compPos.y - airlockY) * u;
        }
        ctx.fillStyle = palette.glow;
        ctx.beginPath();
        ctx.arc(px, py, 5.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(px, py, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.restore();
}

function getBuildingYieldTag(
  tile: SeabedTile,
  connected: boolean,
  linkedToExternalNode: boolean,
  networkBonusPct: number,
): { text: string; color: string } | null {
  const b = tile.building;
  if (!b || b.type === "pipeline") return null;
  const def = BUILDING_DEFS[b.type];
  const levelMult = 1 + (b.level - 1) * 0.65;
  const netMult = connected && b.type !== "command" ? 1 + networkBonusPct / 100 : 1;
  const legacyTerrain =
    !isInsideCentralDome(tile.x, tile.y) && def.preferredTerrain && tile.terrain === def.preferredTerrain;
  const terrainMult =
    linkedToExternalNode || legacyTerrain ? (def.terrainBonusMultiplier ?? EXTERNAL_LINK_MULTIPLIER) : 1;
  const linkMark = linkedToExternalNode ? " ⛓" : "";

  if (b.type === "dome" || b.type === "arcology") {
    return { text: `+${Math.round(def.popCapacity * levelMult)} Pop`, color: "#7dd3fc" };
  }
  if (b.type === "thermal" && def.baseRates.energy) {
    const val = def.baseRates.energy * levelMult * netMult * terrainMult;
    return { text: `+${val.toFixed(1)}⚡${linkMark}`, color: "#fdba74" };
  }
  if (b.type === "harvester" && def.baseRates.minerals) {
    const val = def.baseRates.minerals * levelMult * netMult * terrainMult;
    return { text: `+${val.toFixed(1)}💎${linkMark}`, color: "#c4b5fd" };
  }
  if (b.type === "farm" && def.baseRates.oxygen) {
    const val = def.baseRates.oxygen * levelMult * netMult * terrainMult;
    return { text: `+${val.toFixed(1)} O₂${linkMark}`, color: "#6ee7b7" };
  }
  if (b.type === "spire" && def.baseRates.credits) {
    const val = def.baseRates.credits * levelMult * netMult;
    return { text: `+${val.toFixed(0)}◈`, color: "#fcd34d" };
  }
  if (b.type === "plaza") {
    return { text: `+${def.happinessBonus}% Joy`, color: "#f9a8d4" };
  }
  if (b.type === "command") {
    return { text: "CORE", color: "#67e8f9" };
  }
  return null;
}

export function SeabedMap({
  state,
  connectedIndices,
  activeLinks,
  linkedComponentIndices,
  linkedNodeIndices,
  linkingFromIdx,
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

  const propsRef = useRef({
    state,
    connectedIndices,
    activeLinks,
    linkedComponentIndices,
    linkedNodeIndices,
    linkingFromIdx,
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
      activeLinks,
      linkedComponentIndices,
      linkedNodeIndices,
      linkingFromIdx,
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
    activeLinks,
    linkedComponentIndices,
    linkedNodeIndices,
    linkingFromIdx,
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
    const fitW = w / 660;
    const fitH = (h - 190) / 430;
    return Math.max(0.9, Math.min(1.5, Math.min(fitW, fitH) * 1.15));
  }, []);

  const clampCamera = useCallback(
    (x: number, y: number, zoom: number) => {
      const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
      const maxOffset = 460;
      const cx = Math.max(mapCenter.x - maxOffset, Math.min(mapCenter.x + maxOffset, x));
      const cy = Math.max(mapCenter.y - maxOffset * OBLIQUE_TILT_SCALE, Math.min(mapCenter.y + maxOffset * OBLIQUE_TILT_SCALE, y));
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

  // Main HiDPI 100% procedural Abyssalis 2.5D oblique diorama render loop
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

    // Pre-compute oblique world positions & Y-depth sorted indices
    const tilePositions = Array.from({ length: GRID_SIZE * GRID_SIZE }, (_, idx) => {
      const x = idx % GRID_SIZE;
      const y = Math.floor(idx / GRID_SIZE);
      return gridToWorld(x, y, HEX_RADIUS);
    });

    const depthSortedIndices = Array.from({ length: GRID_SIZE * GRID_SIZE }, (_, idx) => idx).sort(
      (a, b) => tilePositions[a].y - tilePositions[b].y || tilePositions[a].x - tilePositions[b].x,
    );

    // Procedural drifting marine snow particles (multi-depth parallax)
    const marineSnow = Array.from({ length: 42 }, (_, i) => ({
      x: tileHash(i, 3, 7),
      y: tileHash(i, 9, 13),
      r: 0.9 + tileHash(i, 5, 11) * 1.7,
      depth: 0.25 + tileHash(i, 1, 29) * 0.75,
      speed: 8 + tileHash(i, 2, 19) * 14,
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
        activeLinks: curLinks,
        linkedComponentIndices: curLinkedComponents,
        linkedNodeIndices: curLinkedNodes,
        linkingFromIdx: curLinkingFrom,
        selectedTool: curTool,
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

      // 1. Abyssal depth gradient backdrop
      const bgGrad = ctx.createLinearGradient(0, 0, 0, cssH);
      bgGrad.addColorStop(0, curSurge ? "#0d2a42" : "#071d33");
      bgGrad.addColorStop(0.5, "#04101f");
      bgGrad.addColorStop(1, "#01050c");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, cssW, cssH);

      // 2. Parallax distant sediment ridges
      drawParallaxSedimentRidges(ctx, cssW, cssH, cam.x, cam.y);

      // 3. Volumetric descending god rays (background atmosphere)
      drawVolumetricGodRays(ctx, cssW, cssH, t, reducedMotion, curSurge);

      // === WORLD SPACE CAMERA TRANSFORM ===
      ctx.save();
      ctx.translate(cssW / 2, cssH / 2);
      ctx.scale(cam.zoom, cam.zoom);
      ctx.translate(-cam.x, -cam.y);

      // 4. Procedural Oblique 2.5D Hex Seabed Slabs (Y-depth sorted): external seabed first
      for (const idx of depthSortedIndices) {
        const tile = curState.tiles[idx];
        if (isInsideCentralDome(tile.x, tile.y)) continue;
        const pos = tilePositions[idx];
        const unlocked = unlockedSet.has(idx);
        const isNodeHighlighted = unlocked && curFilter !== "all" && tile.terrain === curFilter;
        drawProceduralObliqueHex(ctx, tile, pos.x, pos.y, unlocked, isNodeHighlighted);
      }

      // 4b. Central Sanctuary Dome pass 1: foundation ring & pressurized deck
      const domeCenter = tilePositions[4 * GRID_SIZE + 4];
      drawCentralDomeFoundation(
        ctx,
        domeCenter.x,
        domeCenter.y,
        CENTRAL_DOME_RX,
        CENTRAL_DOME_RY,
        t,
        reducedMotion,
        curSurge,
      );

      // 4c. Interior dome deck slots
      for (const idx of depthSortedIndices) {
        const tile = curState.tiles[idx];
        if (!isInsideCentralDome(tile.x, tile.y)) continue;
        const pos = tilePositions[idx];
        const unlocked = unlockedSet.has(idx);
        drawProceduralObliqueHex(ctx, tile, pos.x, pos.y, unlocked, false);
        if (unlocked && !tile.building) {
          traceHexPath(ctx, pos.x, pos.y, HEX_RADIUS - 6);
          ctx.strokeStyle = "rgba(56, 189, 248, 0.22)";
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 4]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // 5. Sine-wave underwater caustics rippling across unlocked seabed
      if (!reducedMotion) {
        ctx.save();
        ctx.strokeStyle = curSurge
          ? "rgba(253, 224, 71, 0.08)"
          : "rgba(125, 211, 252, 0.085)";
        ctx.lineWidth = 1.6;
        for (let row = 0; row < 8; row++) {
          const baseY = mapCenter.y - 210 + row * 60;
          ctx.beginPath();
          for (let wx = mapCenter.x - 360; wx <= mapCenter.x + 360; wx += 28) {
            const wy =
              baseY +
              Math.sin(wx * 0.018 + t * 1.15 + row * 0.9) * 10 +
              Math.cos(wx * 0.031 - t * 0.8 + row) * 5;
            if (wx === mapCenter.x - 360) ctx.moveTo(wx, wy);
            else ctx.lineTo(wx, wy);
          }
          ctx.stroke();
        }
        ctx.restore();
      }

      // 6. Thin semi-transparent ribbon territory borders along outer edges of unlocked hexes
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const idx of depthSortedIndices) {
        if (!unlockedSet.has(idx)) continue;
        const tile = curState.tiles[idx];
        const pos = tilePositions[idx];
        const corners = getHexCorners(pos.x, pos.y, HEX_RADIUS - 1.1);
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
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.strokeStyle = curSurge
            ? "rgba(251, 191, 36, 0.34)"
            : "rgba(56, 189, 248, 0.30)";
          ctx.lineWidth = 4;
          ctx.stroke();

          ctx.strokeStyle = curSurge
            ? "rgba(254, 240, 138, 0.72)"
            : "rgba(186, 230, 253, 0.65)";
          ctx.lineWidth = 1.1;
          ctx.stroke();
        }
      }
      ctx.restore();

      // 7. Catenary Pipelines with Ground Shadows & Moving Energy Flow Pulses
      ctx.save();
      ctx.lineCap = "round";
      for (const idx of depthSortedIndices) {
        const tile = curState.tiles[idx];
        if (!tile.building || !unlockedSet.has(idx)) continue;
        const p1 = tilePositions[idx];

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
          const midX = (p1.x + p2.x) / 2;
          const midY = (p1.y + p2.y) / 2;
          const sag = 8.5; // Catenary parabolic sag
          const isLinked = curConnected.has(idx) && curConnected.has(nIdx);

          // Grounded catenary shadow on seabed
          ctx.beginPath();
          ctx.moveTo(p1.x + 2, p1.y + 5);
          ctx.quadraticCurveTo(midX + 2, midY + sag + 5, p2.x + 2, p2.y + 5);
          ctx.strokeStyle = "rgba(1, 5, 13, 0.52)";
          ctx.lineWidth = 5.4;
          ctx.stroke();

          // Dark metallic catenary conduit casing
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.quadraticCurveTo(midX, midY + sag, p2.x, p2.y);
          ctx.strokeStyle = "#1e293b";
          ctx.lineWidth = 4.8;
          ctx.stroke();

          // Mid-steel metallic pipe body
          ctx.strokeStyle = "#64748b";
          ctx.lineWidth = 2.6;
          ctx.stroke();

          // Top-left metallic highlight along catenary arc
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y - 0.8);
          ctx.quadraticCurveTo(midX, midY + sag - 0.8, p2.x, p2.y - 0.8);
          ctx.strokeStyle = "rgba(226, 232, 240, 0.5)";
          ctx.lineWidth = 1;
          ctx.stroke();

          // Moving glowing energy flow pulses along quadratic Bézier catenary
          if (isLinked && !reducedMotion) {
            for (let p = 0; p < 2; p++) {
              const u = (t * 0.65 + p * 0.5 + (tile.x + tile.y) * 0.17) % 1;
              const inv = 1 - u;
              const px = inv * inv * p1.x + 2 * inv * u * midX + u * u * p2.x;
              const py = inv * inv * p1.y + 2 * inv * u * (midY + sag) + u * u * p2.y;
              ctx.fillStyle = curSurge ? "#fde047" : "#5eead4";
              ctx.beginPath();
              ctx.arc(px, py, 2.2, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }
      ctx.restore();

      // 7b. Umbilical resource links (internal component -> airlock -> scarce external node)
      drawUmbilicalResourceLinks(
        ctx,
        curLinks,
        tilePositions,
        domeCenter,
        CENTRAL_DOME_RX,
        CENTRAL_DOME_RY,
        t,
        reducedMotion,
        curSurge,
      );

      // 8. Y-Depth Sorted Props, 2-Pass Geodesic Domes, Animated Machinery & Soft Procedural Fog
      const nowEpoch = Date.now();
      for (const idx of depthSortedIndices) {
        const tile = curState.tiles[idx];
        const pos = tilePositions[idx];
        const unlocked = unlockedSet.has(idx);

        if (unlocked) {
          drawSeabedProps(ctx, tile, pos.x, pos.y, t, reducedMotion);

          if (!isInsideCentralDome(tile.x, tile.y) && tile.terrain !== "plain") {
            const nodeColor = NODE_COLORS[tile.terrain];
            const isLinked = curLinkedNodes.has(idx);
            const pulse = reducedMotion ? 0.85 : 0.65 + 0.35 * Math.sin(t * 3.1 + idx);
            ctx.save();
            ctx.beginPath();
            ctx.ellipse(
              pos.x,
              pos.y + 1,
              HEX_RADIUS * 0.78,
              HEX_RADIUS * 0.78 * OBLIQUE_TILT_SCALE,
              0,
              0,
              Math.PI * 2,
            );
            ctx.strokeStyle = nodeColor;
            ctx.lineWidth = isLinked ? 2.4 : 1.7;
            if (!isLinked) ctx.setLineDash([5, 4]);
            ctx.globalAlpha = isLinked ? 0.92 : 0.45 + 0.35 * pulse;
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.globalAlpha = 1;

            if (cam.zoom >= 0.72) {
              ctx.font = "700 8.5px ui-monospace, SFMono-Regular, Menlo, monospace";
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";
              const tagText = isLinked ? "⛓ LINKED" : "SCARCE NODE";
              const tw = ctx.measureText(tagText).width + 10;
              ctx.fillStyle = "rgba(4, 12, 24, 0.82)";
              drawRoundedRect(ctx, pos.x - tw / 2, pos.y + 16, tw, 13, 6.5);
              ctx.fill();
              ctx.strokeStyle = `${nodeColor}88`;
              ctx.lineWidth = 0.9;
              ctx.stroke();
              ctx.fillStyle = nodeColor;
              ctx.fillText(tagText, pos.x, pos.y + 22.8);
            }
            ctx.restore();
          }

          if (tile.building) {
            const age = Math.max(0, nowEpoch - tile.building.builtAt);
            let spawnScale = 1;
            if (!reducedMotion && age < 320) {
              const u = age / 320;
              spawnScale = u < 0.65 ? 0.55 + (u / 0.65) * 0.56 : 1.11 - ((u - 0.65) / 0.35) * 0.11;
            }
            drawAbyssalisStructure(
              ctx,
              tile.building.type,
              tile.building.level,
              pos.x,
              pos.y,
              curConnected.has(idx),
              t,
              reducedMotion,
              spawnScale,
            );
          }
        } else {
          // Pure procedural soft fog-of-war cloud layer (no padlocks, no sprites)
          const frontier = isFrontierTile(curState, tile.x, tile.y);
          const driftX = reducedMotion
            ? 0
            : Math.sin(t * 0.22 + tile.x * 0.9 + tile.y * 0.6) * 5.5;
          const driftY = reducedMotion
            ? 0
            : Math.cos(t * 0.18 + tile.y * 1.1 + tile.x * 0.4) * 3.0;
          const fogR = frontier ? HEX_RADIUS * 1.02 : HEX_RADIUS * 1.24;
          const fogAlpha = frontier ? 0.32 : 0.52;

          const fg = ctx.createRadialGradient(
            pos.x + driftX - 4,
            pos.y + driftY - 3,
            3,
            pos.x + driftX,
            pos.y + driftY,
            fogR,
          );
          fg.addColorStop(0, `rgba(116, 152, 186, ${fogAlpha * 0.7})`);
          fg.addColorStop(0.55, `rgba(30, 52, 78, ${fogAlpha})`);
          fg.addColorStop(1, "rgba(8, 18, 32, 0)");
          ctx.fillStyle = fg;
          ctx.beginPath();
          ctx.ellipse(
            pos.x + driftX,
            pos.y + driftY,
            fogR,
            fogR * OBLIQUE_TILT_SCALE * 1.08,
            0,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
      }

      // 8b. Central Sanctuary Dome pass 2: translucent geodesic canopy
      drawCentralDomeCanopy(
        ctx,
        domeCenter.x,
        domeCenter.y,
        CENTRAL_DOME_RX,
        CENTRAL_DOME_RY,
        t,
        reducedMotion,
        curSurge,
      );

      // 8c. Manual link mode: highlight available scarce external nodes
      if (curLinkingFrom !== null) {
        const srcTile = curState.tiles[curLinkingFrom];
        const srcPos = tilePositions[curLinkingFrom];
        if (srcTile?.building && srcPos) {
          const candidates = findAvailableExternalNodes(curState, srcTile.building.type);
          for (const cTile of candidates) {
            const cPos = tilePositions[cTile.y * GRID_SIZE + cTile.x];
            if (!cPos) continue;
            ctx.save();
            ctx.setLineDash([6, 5]);
            ctx.beginPath();
            ctx.moveTo(srcPos.x, srcPos.y);
            ctx.lineTo(cPos.x, cPos.y);
            ctx.strokeStyle = "rgba(34, 211, 238, 0.72)";
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
            drawHolographicPreview(ctx, cPos.x, cPos.y, true, "TAP TO LINK", t, reducedMotion);
          }
        }
      }

      // 9. Glowing Holographic Placement Preview (Cyan = Valid, Coral-Red = Invalid)
      if (curHover) {
        const hIdx = curHover.y * GRID_SIZE + curHover.x;
        const hTile = curState.tiles[hIdx];
        const pos = tilePositions[hIdx];
        if (hTile && pos) {
          if (curTool !== "inspect" && curTool !== "demolish" && curLinkingFrom === null) {
            const def = BUILDING_DEFS[curTool];
            const unlocked = isTileExpanded(curState, hTile.x, hTile.y);
            const frontier = isFrontierTile(curState, hTile.x, hTile.y);
            const insideDome = isInsideCentralDome(hTile.x, hTile.y);
            const techOk = !def.requiredTech || curState.unlockedTechs.includes(def.requiredTech);
            const cost = getBuildingCost(curTool, curState.unlockedTechs);
            const affordOk = canAfford(curState.resources, cost);

            let valid = false;
            let previewLabel = "";
            if (!unlocked) {
              previewLabel = frontier ? "TAP TO SURVEY" : "FOG LOCKED";
            } else if (hTile.building) {
              previewLabel = "INSPECT / UPGRADE";
            } else if (!insideDome && hTile.terrain !== "plain") {
              previewLabel = "EXTERNAL NODE · LINK FROM DOME";
            } else if (def.placementZone === "dome" && !insideDome) {
              previewLabel = "INSIDE DOME ONLY";
            } else if (!techOk) {
              previewLabel = "TECH LOCKED";
            } else if (!affordOk) {
              previewLabel = "LOW FUNDS";
            } else {
              valid = true;
              const availNodes = LINKABLE_COMPONENT_MAP[curTool]
                ? findAvailableExternalNodes(curState, curTool)
                : [];
              if (availNodes.length > 0) {
                availNodes.sort(
                  (a, b) =>
                    gridHexDistance(hTile.x, hTile.y, a.x, a.y) -
                    gridHexDistance(hTile.x, hTile.y, b.x, b.y),
                );
                const targetPos = tilePositions[availNodes[0].y * GRID_SIZE + availNodes[0].x];
                if (targetPos) {
                  ctx.save();
                  ctx.setLineDash([5, 5]);
                  ctx.beginPath();
                  ctx.moveTo(pos.x, pos.y);
                  ctx.lineTo(targetPos.x, targetPos.y);
                  ctx.strokeStyle = "rgba(34, 211, 238, 0.72)";
                  ctx.lineWidth = 2;
                  ctx.stroke();
                  ctx.setLineDash([]);
                  ctx.restore();
                }
                previewLabel = `${def.shortName.toUpperCase()} · AUTO-LINK ${EXTERNAL_LINK_MULTIPLIER}×`;
              } else {
                previewLabel = `BUILD ${def.shortName.toUpperCase()}`;
              }
            }

            drawHolographicPreview(ctx, pos.x, pos.y, valid, previewLabel, t, reducedMotion);
          } else {
            traceHexPath(ctx, pos.x, pos.y, HEX_RADIUS - 1.2);
            ctx.strokeStyle =
              curTool === "demolish"
                ? "rgba(251, 113, 133, 0.72)"
                : "rgba(224, 242, 254, 0.58)";
            ctx.lineWidth = 1.8;
            ctx.stroke();
          }
        }
      }

      // 10. Recommended Onboarding Ring & Active Selection Highlight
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
        ctx.strokeStyle = `rgba(125, 211, 252, ${0.88 * pulse})`;
        ctx.lineWidth = 2.4;
        ctx.stroke();

        const corners = getHexCorners(pos.x, pos.y, HEX_RADIUS - 1);
        ctx.fillStyle = "#e0f2fe";
        for (const c of corners) {
          ctx.beginPath();
          ctx.arc(c.x, c.y, 1.9, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 11. Floating Yield Indicators
      if (curShowYields && cam.zoom >= 0.78) {
        ctx.font = "700 9.5px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        for (const idx of depthSortedIndices) {
          if (!unlockedSet.has(idx)) continue;
          const tile = curState.tiles[idx];
          if (!tile.building) continue;
          const tag = getBuildingYieldTag(
            tile,
            curConnected.has(idx),
            curLinkedComponents.has(idx),
            networkBonusPct,
          );
          if (!tag) continue;
          const pos = tilePositions[idx];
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

      // 12. Directional Particle Bursts & Floating Labels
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
                pos.y - 6 + Math.sin(ang) * dist * OBLIQUE_TILT_SCALE,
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
            ctx.fillStyle = "rgba(3, 10, 22, 0.86)";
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

      // 13. Foreground Drifting Marine Snow Particles (screen-space parallax)
      if (!reducedMotion) {
        for (const ms of marineSnow) {
          const sx =
            (((ms.x * cssW - cam.x * ms.depth * 0.25 + Math.sin(t * 0.55 + ms.phase) * 18) %
              cssW) +
              cssW) %
            cssW;
          const sy =
            (((ms.y * cssH + t * ms.speed * ms.depth - cam.y * ms.depth * 0.2) % cssH) + cssH) %
            cssH;
          ctx.fillStyle = `rgba(186, 230, 253, ${0.10 + ms.depth * 0.16})`;
          ctx.beginPath();
          ctx.arc(sx, sy, ms.r * ms.depth, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [computeDefaultZoom, mapCenter.x, mapCenter.y]);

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
        aria-label="Abyssalis 2.5D oblique underwater diorama map"
      />

      {/* FROSTED GLASS DIEGETIC ZOOM & YIELD CONTROLS */}
      <div className="pointer-events-auto absolute top-[124px] right-2.5 z-20 flex flex-col items-end gap-1.5 sm:right-4">
        <div className="flex items-center gap-1 rounded-xl border border-cyan-300/20 bg-[#051428]/65 p-1 shadow-[0_8px_30px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(186,230,253,0.16)] backdrop-blur-xl">
          <button
            type="button"
            onClick={() => handleZoomStep(-0.22)}
            aria-label="Zoom out"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 transition hover:bg-cyan-400/15 hover:text-white active:scale-95"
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
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 transition hover:bg-cyan-400/15 hover:text-white active:scale-95"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            aria-label="Recenter map"
            title="Recenter camera"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-cyan-300 transition hover:bg-cyan-400/15 hover:text-cyan-100 active:scale-95"
          >
            <LocateFixed className="h-4 w-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowYields((v) => !v)}
          title="Toggle floating yield indicators"
          className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[10px] font-semibold shadow-[0_6px_20px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(186,230,253,0.14)] backdrop-blur-xl transition active:scale-95 ${
            showYields
              ? "border-cyan-300/35 bg-cyan-950/65 text-cyan-100"
              : "border-slate-500/30 bg-[#051428]/60 text-slate-400 hover:text-slate-200"
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          <span>Yields</span>
        </button>
      </div>

      {/* FROSTED GLASS DIEGETIC TELEMETRY & RESOURCE FILTER PILLS */}
      <div className="pointer-events-auto absolute top-[124px] left-2.5 z-20 flex flex-col items-start gap-1.5 sm:left-4">
        <div className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-300/20 bg-[#051428]/65 px-2.5 py-1.5 font-mono text-[10px] text-cyan-100 shadow-[0_8px_30px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(186,230,253,0.16)] backdrop-blur-xl">
          <Compass className="h-3.5 w-3.5 text-cyan-300" />
          <span>
            {activeCoord && activeAxial
              ? `${formatCoord(activeCoord.x, activeCoord.y)} (${activeAxial.q},${activeAxial.r})${
                  activeFrontier ? " · Frontier" : !activeInSector ? " · Deep Fog" : ""
                }`
              : `${nodeCounts.unlockedCount} Hexes · Drag / Tap Fog`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-cyan-300/15 bg-[#051428]/60 p-1 text-[10px] font-semibold shadow-[0_6px_22px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(186,230,253,0.12)] backdrop-blur-xl">
          <button
            type="button"
            onClick={() => setNodeFilter("all")}
            className={`rounded-lg px-2 py-0.5 transition ${
              nodeFilter === "all"
                ? "bg-cyan-400/25 text-cyan-100"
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
                ? "bg-orange-400/25 text-orange-100"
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
                ? "bg-violet-400/25 text-violet-100"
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
                ? "bg-emerald-400/25 text-emerald-100"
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
