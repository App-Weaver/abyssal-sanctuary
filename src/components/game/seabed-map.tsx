"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Compass, Layers, LocateFixed, ZoomIn, ZoomOut } from "lucide-react";
import { BUILDING_DEFS, GRID_SIZE, isTileUnlocked } from "@/lib/game/config";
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
const MIN_ZOOM = 0.52;
const MAX_ZOOM = 2.15;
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
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawProceduralBiome(
  ctx: CanvasRenderingContext2D,
  tile: SeabedTile,
  cx: number,
  cy: number,
  unlocked: boolean,
  highlighted: boolean,
  tSec: number,
  reducedMotion: boolean,
) {
  const r = HEX_RADIUS - 1.4;
  traceHexPath(ctx, cx, cy, r);

  if (!unlocked) {
    ctx.fillStyle = "#040a14";
    ctx.fill();
    ctx.strokeStyle = "rgba(30, 58, 95, 0.35)";
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Subtle lock glyph in center
    ctx.save();
    ctx.strokeStyle = "rgba(71, 85, 105, 0.45)";
    ctx.fillStyle = "rgba(15, 23, 42, 0.65)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy - 3, 4.5, Math.PI, 0);
    ctx.stroke();
    drawRoundedRect(ctx, cx - 6, cy - 2, 12, 9, 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Layered biome gradient
  const grad = ctx.createRadialGradient(cx, cy - 6, 4, cx, cy, r);
  if (tile.terrain === "vent") {
    grad.addColorStop(0, highlighted ? "#4a1f0b" : "#2c160c");
    grad.addColorStop(1, "#0b1a2e");
  } else if (tile.terrain === "ridge") {
    grad.addColorStop(0, highlighted ? "#331a5e" : "#1d153b");
    grad.addColorStop(1, "#0b1a2e");
  } else if (tile.terrain === "trench") {
    grad.addColorStop(0, highlighted ? "#0a4736" : "#082d26");
    grad.addColorStop(1, "#0b1a2e");
  } else {
    grad.addColorStop(0, "#102845");
    grad.addColorStop(1, "#08172b");
  }

  ctx.fillStyle = grad;
  ctx.fill();

  // Subtle hex border
  ctx.strokeStyle = highlighted
    ? tile.terrain !== "plain"
      ? NODE_COLORS[tile.terrain]
      : "#22d3ee"
    : "rgba(34, 211, 238, 0.16)";
  ctx.lineWidth = highlighted ? 2 : 1;
  ctx.stroke();

  // Procedural seabed props (when empty or subtle halo under buildings)
  const h1 = tileHash(tile.x, tile.y, 1);
  const h2 = tileHash(tile.x, tile.y, 2);

  if (tile.terrain === "plain" && !tile.building) {
    // Deterministic seabed pebbles & contour arc
    ctx.save();
    ctx.fillStyle = "rgba(56, 189, 248, 0.08)";
    ctx.beginPath();
    ctx.ellipse(cx + (h1 - 0.5) * 22, cy + (h2 - 0.5) * 18, 6 + h1 * 5, 3 + h2 * 2, h1 * 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(148, 163, 184, 0.12)";
    ctx.beginPath();
    ctx.arc(cx - (h2 - 0.5) * 20, cy + (h1 - 0.5) * 16, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (tile.building && tile.terrain !== "plain") {
    // Persistent resource node glow halo beneath occupied building
    ctx.save();
    ctx.fillStyle = NODE_COLORS[tile.terrain];
    ctx.globalAlpha = highlighted ? 0.28 : 0.15;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (tile.terrain === "vent") {
    // Hydrothermal vent chimney + glowing lava fissure + rising thermal bubbles
    ctx.save();
    const pulse = reducedMotion ? 0.35 : 0.28 + Math.sin(tSec * 2.8 + h1 * 6) * 0.1;
    ctx.fillStyle = `rgba(251, 146, 60, ${pulse})`;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 7, 17, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    // Basalt chimney cone
    ctx.fillStyle = "#5c210b";
    ctx.strokeStyle = "#fb923c";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - 11, cy + 12);
    ctx.lineTo(cx - 4, cy - 4);
    ctx.lineTo(cx + 4, cy - 4);
    ctx.lineTo(cx + 11, cy + 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Rising bubbles
    for (let i = 0; i < 3; i++) {
      const phase = reducedMotion ? i * 0.33 : (tSec * 0.65 + h1 + i * 0.33) % 1;
      const bx = cx + Math.sin(phase * 6 + i) * 5;
      const by = cy - 4 - phase * 18;
      ctx.fillStyle = `rgba(253, 186, 116, ${1 - phase})`;
      ctx.beginPath();
      ctx.arc(bx, by, 2.3 - phase * 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (tile.terrain === "ridge") {
    // Faceted violet crystal cluster
    ctx.save();
    ctx.fillStyle = "rgba(167, 139, 250, 0.2)";
    ctx.beginPath();
    ctx.ellipse(cx, cy + 9, 16, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    const drawShard = (ox: number, oy: number, w: number, h: number, fill: string) => {
      ctx.fillStyle = fill;
      ctx.strokeStyle = "#c4b5fd";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + ox - w, cy + oy);
      ctx.lineTo(cx + ox, cy + oy - h);
      ctx.lineTo(cx + ox + w, cy + oy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };
    drawShard(-6, 12, 6, 22, "#4c1d95");
    drawShard(6, 13, 6.5, 18, "#5b21b6");
    drawShard(0, 14, 5, 13, "#7c3aed");
    ctx.restore();
  } else if (tile.terrain === "trench") {
    // Bioluminescent swaying kelp fronds
    ctx.save();
    ctx.fillStyle = "rgba(52, 211, 153, 0.2)";
    ctx.beginPath();
    ctx.ellipse(cx, cy + 8, 17, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    const sway = reducedMotion ? 0 : Math.sin(tSec * 2.1 + h2 * 6) * 4;
    const fronds = [
      { ox: -7, h: 22, color: "#10b981" },
      { ox: 0, h: 26, color: "#34d399" },
      { ox: 7, h: 20, color: "#6ee7b7" },
    ];
    for (const f of fronds) {
      ctx.strokeStyle = f.color;
      ctx.lineWidth = 2.6;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(cx + f.ox, cy + 12);
      ctx.quadraticCurveTo(cx + f.ox + sway * 0.6, cy + 12 - f.h * 0.5, cx + f.ox + sway, cy + 12 - f.h);
      ctx.stroke();

      ctx.fillStyle = "#a7f3d0";
      ctx.beginPath();
      ctx.arc(cx + f.ox + sway, cy + 12 - f.h, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawProceduralBuilding(
  ctx: CanvasRenderingContext2D,
  type: BuildingType,
  level: number,
  connected: boolean,
  cx: number,
  cy: number,
  scale: number,
  tSec: number,
  reducedMotion: boolean,
) {
  const accent = BUILDING_DEFS[type].accentColor;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  const ringAlpha = connected ? 0.95 : 0.4;

  switch (type) {
    case "command": {
      // Base hub
      ctx.fillStyle = "#082f49";
      ctx.strokeStyle = "#22d3ee";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inner pressurized dome glow
      ctx.fillStyle = "rgba(14, 165, 233, 0.35)";
      ctx.strokeStyle = "#67e8f9";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Pulsing core
      const coreR = reducedMotion ? 6.5 : 6 + Math.sin(tSec * 3.2) * 1.2;
      ctx.fillStyle = "#a5f3fc";
      ctx.beginPath();
      ctx.arc(0, 0, coreR, 0, Math.PI * 2);
      ctx.fill();

      // Rotating sonar ring
      if (!reducedMotion) {
        ctx.save();
        ctx.rotate(tSec * 0.7);
        ctx.strokeStyle = "rgba(103, 232, 249, 0.55)";
        ctx.lineWidth = 1.2;
        ctx.setLineDash([5, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, 18.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      break;
    }

    case "dome": {
      ctx.fillStyle = "#0b2c47";
      ctx.strokeStyle = accent;
      ctx.globalAlpha = ringAlpha;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 2, 19, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Glass hemisphere
      const domeGrad = ctx.createLinearGradient(0, -16, 0, 8);
      domeGrad.addColorStop(0, "rgba(125, 211, 252, 0.65)");
      domeGrad.addColorStop(1, "rgba(14, 165, 233, 0.18)");
      ctx.fillStyle = domeGrad;
      ctx.strokeStyle = "#7dd3fc";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 4, 15, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Warm habitat interior lights
      ctx.fillStyle = "#fde68a";
      ctx.beginPath();
      ctx.arc(-6, 0, 2.5, 0, Math.PI * 2);
      ctx.arc(3, -2, 2.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#67e8f9";
      ctx.beginPath();
      ctx.arc(8, 2, 2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "thermal": {
      drawRoundedRect(ctx, -17, -15, 34, 30, 8);
      ctx.fillStyle = "#2c1509";
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.globalAlpha = ringAlpha;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.fillStyle = "rgba(249, 115, 22, 0.35)";
      ctx.strokeStyle = "#fdba74";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Lightning bolt
      ctx.fillStyle = "#fbbf24";
      ctx.beginPath();
      ctx.moveTo(1, -9);
      ctx.lineTo(-5, 1);
      ctx.lineTo(0, 1);
      ctx.lineTo(-2, 9);
      ctx.lineTo(6, -1);
      ctx.lineTo(1, -1);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case "harvester": {
      ctx.fillStyle = "#1e1538";
      ctx.strokeStyle = accent;
      ctx.globalAlpha = ringAlpha;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.lineTo(17, -5);
      ctx.lineTo(13, 15);
      ctx.lineTo(-13, 15);
      ctx.lineTo(-17, -5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.fillStyle = "rgba(167, 139, 250, 0.55)";
      ctx.strokeStyle = "#ddd6fe";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(9, 1);
      ctx.lineTo(0, 11);
      ctx.lineTo(-9, 1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#f5f3ff";
      ctx.beginPath();
      ctx.arc(0, 1, 3, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "farm": {
      drawRoundedRect(ctx, -18, -16, 36, 32, 11);
      ctx.fillStyle = "#062c22";
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.globalAlpha = ringAlpha;
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.globalAlpha = 1;

      const sway = reducedMotion ? 0 : Math.sin(tSec * 2.5) * 2.2;
      const lines = [-7, 0, 7];
      lines.forEach((ox, idx) => {
        ctx.strokeStyle = idx === 1 ? "#6ee7b7" : "#34d399";
        ctx.lineWidth = 2.6;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(ox, 10);
        ctx.quadraticCurveTo(ox + sway * 0.5, 0, ox + sway, -10);
        ctx.stroke();
      });
      break;
    }

    case "pipeline": {
      ctx.fillStyle = "#083344";
      ctx.strokeStyle = "#2dd4bf";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#5eead4";
      ctx.beginPath();
      ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "plaza": {
      ctx.fillStyle = "#2d1025";
      ctx.strokeStyle = accent;
      ctx.globalAlpha = ringAlpha;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, 19, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.fillStyle = "rgba(244, 114, 182, 0.32)";
      ctx.strokeStyle = "#fbcfe8";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, 10.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const dots: Array<[number, number, string]> = [
        [0, -7, "#fbcfe8"],
        [-6, 4, "#67e8f9"],
        [6, 4, "#fde68a"],
      ];
      for (const [dx, dy, c] of dots) {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(dx, dy, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case "spire": {
      ctx.fillStyle = "#171e42";
      ctx.strokeStyle = accent;
      ctx.globalAlpha = ringAlpha;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, -21);
      ctx.lineTo(15, 14);
      ctx.lineTo(-15, 14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.strokeStyle = "#a5b4fc";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.lineTo(0, 12);
      ctx.stroke();

      ctx.fillStyle = "#e0e7ff";
      ctx.beginPath();
      ctx.arc(0, -11, 3.8, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "arcology": {
      ctx.fillStyle = "#2b2109";
      ctx.strokeStyle = accent;
      ctx.globalAlpha = ringAlpha;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.fillStyle = "rgba(251, 191, 36, 0.32)";
      ctx.strokeStyle = "#fde68a";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#fef08a";
      ctx.beginPath();
      ctx.arc(0, -1, 5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  // Level pips
  if (type !== "pipeline") {
    for (let i = 0; i < level; i++) {
      const px = (i - (level - 1) / 2) * 7;
      ctx.fillStyle = "#fde68a";
      ctx.strokeStyle = "#040b16";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(px, 21, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Disconnected warning badge
  if (!connected && type !== "command") {
    ctx.fillStyle = "#fb7185";
    ctx.strokeStyle = "#040b16";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(17, -15, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

function getBuildingYieldTag(tile: SeabedTile, connected: boolean): { text: string; color: string } | null {
  const b = tile.building;
  if (!b || b.type === "pipeline") return null;
  const def = BUILDING_DEFS[b.type];
  const levelMult = 1 + (b.level - 1) * 0.65;
  const netMult = connected && b.type !== "command" ? 1.25 : 1;
  const terrainMult =
    def.preferredTerrain && tile.terrain === def.preferredTerrain
      ? (def.terrainBonusMultiplier ?? 1)
      : 1;

  if (b.type === "thermal" && def.baseRates.energy) {
    return { text: `+${(def.baseRates.energy * levelMult * netMult * terrainMult).toFixed(0)}⚡`, color: "#fdba74" };
  }
  if (b.type === "harvester" && def.baseRates.minerals) {
    return { text: `+${(def.baseRates.minerals * levelMult * netMult * terrainMult).toFixed(0)}💎`, color: "#d8b4fe" };
  }
  if (b.type === "farm" && def.baseRates.oxygen) {
    return { text: `+${(def.baseRates.oxygen * levelMult * netMult * terrainMult).toFixed(0)} O₂`, color: "#6ee7b7" };
  }
  if ((b.type === "dome" || b.type === "arcology") && def.popCapacity) {
    return { text: `+${Math.round(def.popCapacity * levelMult)} Pop`, color: "#7dd3fc" };
  }
  if (b.type === "spire" && def.baseRates.credits) {
    return { text: `+${(def.baseRates.credits * levelMult * netMult).toFixed(0)}◈`, color: "#fde68a" };
  }
  if (b.type === "plaza") {
    return { text: `+${Math.round(def.happinessBonus * levelMult)}% Joy`, color: "#fbcfe8" };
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

  const [nodeFilter, setNodeFilter] = useState<TerrainType | "all_nodes" | null>(null);
  const [hoveredTile, setHoveredTile] = useState<{ x: number; y: number } | null>(null);
  const [zoomDisplay, setZoomDisplay] = useState<number>(100);

  // Camera state stored in ref for silky 60fps rAF interpolation
  const mapCenter = useMemo(() => getMapCenterWorld(HEX_RADIUS), []);
  const cameraRef = useRef({
    x: mapCenter.x,
    y: mapCenter.y,
    zoom: 1,
    targetX: mapCenter.x,
    targetY: mapCenter.y,
    targetZoom: 1,
    initialized: false,
  });

  // Latest props ref for rAF loop
  const renderDataRef = useRef({
    state,
    connectedIndices,
    selectedTool,
    selectedTile,
    recommendedTile,
    particles,
    shaking,
    surgeActive,
    nodeFilter,
    hoveredTile,
  });

  useEffect(() => {
    renderDataRef.current = {
      state,
      connectedIndices,
      selectedTool,
      selectedTile,
      recommendedTile,
      particles,
      shaking,
      surgeActive,
      nodeFilter,
      hoveredTile,
    };
  }, [
    state,
    connectedIndices,
    selectedTool,
    selectedTile,
    recommendedTile,
    particles,
    shaking,
    surgeActive,
    nodeFilter,
    hoveredTile,
  ]);

  const clampCamera = useCallback(
    (cx: number, cy: number) => {
      const boundX = 440;
      const boundY = 390;
      return {
        x: Math.max(mapCenter.x - boundX, Math.min(mapCenter.x + boundX, cx)),
        y: Math.max(mapCenter.y - boundY, Math.min(mapCenter.y + boundY, cy)),
      };
    },
    [mapCenter],
  );

  const computeDefaultZoom = useCallback(() => {
    const el = containerRef.current;
    if (!el) return 0.95;
    const rect = el.getBoundingClientRect();
    // Fit the unlocked 6x6–10x10 hex map comfortably between top & bottom floating HUD
    const usableH = Math.max(260, rect.height - 230);
    const usableW = Math.max(260, rect.width - 24);
    const fit = Math.min(usableW / 740, usableH / 640);
    return Math.max(MIN_ZOOM, Math.min(1.25, fit));
  }, []);

  const handleResetView = useCallback(() => {
    const z = computeDefaultZoom();
    cameraRef.current.targetX = mapCenter.x;
    cameraRef.current.targetY = mapCenter.y;
    cameraRef.current.targetZoom = z;
    setZoomDisplay(Math.round(z * 100));
  }, [computeDefaultZoom, mapCenter]);

  const applyZoomAtScreenPoint = useCallback(
    (nextZoomRaw: number, screenX: number, screenY: number) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cam = cameraRef.current;
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoomRaw));

      // Cursor-centered inverse matrix zoom
      const worldX = (screenX - rect.width / 2) / cam.targetZoom + cam.targetX;
      const worldY = (screenY - rect.height / 2) / cam.targetZoom + cam.targetY;
      const rawCamX = worldX - (screenX - rect.width / 2) / nextZoom;
      const rawCamY = worldY - (screenY - rect.height / 2) / nextZoom;
      const clamped = clampCamera(rawCamX, rawCamY);

      cam.targetZoom = nextZoom;
      cam.targetX = clamped.x;
      cam.targetY = clamped.y;
      setZoomDisplay(Math.round(nextZoom * 100));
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

  // Live resource node counts within unlocked perimeter
  const nodeCounts = useMemo(() => {
    let vents = 0;
    let ridges = 0;
    let trenches = 0;
    for (const t of state.tiles) {
      if (!isTileUnlocked(t.x, t.y, state.sectorTier)) continue;
      if (t.terrain === "vent") vents++;
      else if (t.terrain === "ridge") ridges++;
      else if (t.terrain === "trench") trenches++;
    }
    return { vents, ridges, trenches };
  }, [state.tiles, state.sectorTier]);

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

  // Native non-passive wheel listener for smooth cursor-centered zoom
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

  // Main HiDPI ResizeObserver + requestAnimationFrame rendering loop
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
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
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

    // Procedural ambient plankton motes
    const motes = Array.from({ length: 34 }, (_, i) => ({
      x: tileHash(i, 3, 7) * 1400 - 300,
      y: tileHash(i, 9, 13) * 1200 - 250,
      r: 1.1 + tileHash(i, 5, 11) * 1.8,
      speed: 6 + tileHash(i, 2, 19) * 10,
      phase: tileHash(i, 8, 23) * Math.PI * 2,
    }));

    let rafId = 0;
    const render = (tsMs: number) => {
      const tSec = tsMs / 1000;
      const nowMs = Date.now();
      const data = renderDataRef.current;
      const cam = cameraRef.current;

      // Smooth camera interpolation
      const lerp = reducedMotion ? 1 : 0.18;
      cam.x += (cam.targetX - cam.x) * lerp;
      cam.y += (cam.targetY - cam.y) * lerp;
      cam.zoom += (cam.targetZoom - cam.zoom) * lerp;

      // 1. Abyssal ocean background
      const bgGrad = ctx.createRadialGradient(
        cssW * 0.5,
        cssH * 0.45,
        20,
        cssW * 0.5,
        cssH * 0.5,
        Math.max(cssW, cssH) * 0.78,
      );
      if (data.surgeActive) {
        bgGrad.addColorStop(0, "#173459");
        bgGrad.addColorStop(0.55, "#07182f");
        bgGrad.addColorStop(1, "#030914");
      } else {
        bgGrad.addColorStop(0, "#0b2442");
        bgGrad.addColorStop(0.6, "#051226");
        bgGrad.addColorStop(1, "#020710");
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, cssW, cssH);

      // Camera transform + optional micro screen-shake
      const shakeX = data.shaking && !reducedMotion ? (Math.random() - 0.5) * 6 : 0;
      const shakeY = data.shaking && !reducedMotion ? (Math.random() - 0.5) * 6 : 0;

      ctx.save();
      ctx.translate(cssW / 2 + shakeX, cssH / 2 + shakeY);
      ctx.scale(cam.zoom, cam.zoom);
      ctx.translate(-cam.x, -cam.y);

      // Ambient drifting bioluminescent motes
      ctx.save();
      for (const m of motes) {
        const my = reducedMotion ? m.y : m.y - ((tSec * m.speed) % 450);
        const mx = reducedMotion ? m.x : m.x + Math.sin(tSec * 0.7 + m.phase) * 14;
        ctx.fillStyle = "rgba(103, 232, 249, 0.16)";
        ctx.beginPath();
        ctx.arc(mx, my, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      const preferredTerrain =
        data.selectedTool !== "inspect" && data.selectedTool !== "demolish"
          ? BUILDING_DEFS[data.selectedTool].preferredTerrain
          : undefined;

      // 2. Layered hexagonal biomes & procedural props
      for (let i = 0; i < data.state.tiles.length; i++) {
        const tile = data.state.tiles[i];
        const unlocked = isTileUnlocked(tile.x, tile.y, data.state.sectorTier);
        const center = gridToWorld(tile.x, tile.y, HEX_RADIUS);
        const isFiltered =
          unlocked &&
          tile.terrain !== "plain" &&
          (data.nodeFilter === "all_nodes" || data.nodeFilter === tile.terrain);

        drawProceduralBiome(ctx, tile, center.x, center.y, unlocked, isFiltered, tSec, reducedMotion);

        // Preferred terrain 2x badge
        if (unlocked && !tile.building && preferredTerrain && tile.terrain === preferredTerrain) {
          ctx.save();
          traceHexPath(ctx, center.x, center.y, HEX_RADIUS - 3);
          ctx.strokeStyle = "rgba(251, 191, 36, 0.85)";
          ctx.lineWidth = 2;
          ctx.stroke();

          drawRoundedRect(ctx, center.x + 8, center.y - 26, 22, 13, 4);
          ctx.fillStyle = "#fbbf24";
          ctx.fill();
          ctx.fillStyle = "#040b16";
          ctx.font = "bold 9px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("2×", center.x + 19, center.y - 19.5);
          ctx.restore();
        }

        // Filtered node sonar pulse
        if (isFiltered && !reducedMotion) {
          const p = (tSec * 0.9 + tile.x * 0.13) % 1;
          ctx.save();
          ctx.strokeStyle =
            tile.terrain !== "plain" ? NODE_COLORS[tile.terrain] : "#22d3ee";
          ctx.globalAlpha = 1 - p;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(center.x, center.y, 14 + p * 22, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 3. Glowing Territory Outline around unlocked sector perimeter
      ctx.save();
      ctx.strokeStyle = data.surgeActive ? "rgba(251, 191, 36, 0.85)" : "rgba(34, 211, 238, 0.72)";
      ctx.lineWidth = 2.6;
      ctx.lineCap = "round";
      ctx.shadowColor = data.surgeActive ? "#fbbf24" : "#22d3ee";
      ctx.shadowBlur = 10;
      ctx.beginPath();
      for (const tile of data.state.tiles) {
        if (!isTileUnlocked(tile.x, tile.y, data.state.sectorTier)) continue;
        const { q, r } = gridToAxial(tile.x, tile.y);
        const center = gridToWorld(tile.x, tile.y, HEX_RADIUS);
        const corners = getHexCorners(center.x, center.y, HEX_RADIUS - 1);
        for (let edge = 0; edge < 6; edge++) {
          const nb = AXIAL_EDGE_NEIGHBORS[edge];
          const nbGrid = axialToGrid(q + nb.q, r + nb.r);
          const nbInBounds =
            nbGrid.x >= 0 && nbGrid.y >= 0 && nbGrid.x < GRID_SIZE && nbGrid.y < GRID_SIZE;
          const nbUnlocked =
            nbInBounds && isTileUnlocked(nbGrid.x, nbGrid.y, data.state.sectorTier);
          if (!nbUnlocked) {
            const c1 = corners[edge];
            const c2 = corners[(edge + 1) % 6];
            ctx.moveTo(c1.x, c1.y);
            ctx.lineTo(c2.x, c2.y);
          }
        }
      }
      ctx.stroke();
      ctx.restore();

      // 4. Animated Pipeline / Network Conduits (matches 4-way engine BFS adjacency)
      ctx.save();
      for (let y = 0; y < GRID_SIZE; y++) {
        for (let x = 0; x < GRID_SIZE; x++) {
          const idx = y * GRID_SIZE + x;
          const tile = data.state.tiles[idx];
          if (!tile?.building) continue;
          const p1 = gridToWorld(x, y, HEX_RADIUS);

          const neighbors: Array<[number, number]> = [];
          if (x + 1 < GRID_SIZE) neighbors.push([x + 1, y]);
          if (y + 1 < GRID_SIZE) neighbors.push([x, y + 1]);

          for (const [nx, ny] of neighbors) {
            const nIdx = ny * GRID_SIZE + nx;
            if (!data.state.tiles[nIdx]?.building) continue;
            const p2 = gridToWorld(nx, ny, HEX_RADIUS);
            const active = data.connectedIndices.has(idx) && data.connectedIndices.has(nIdx);

            ctx.strokeStyle = active ? "#0e7490" : "#1e293b";
            ctx.lineWidth = 6.5;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.stroke();

            if (active) {
              ctx.strokeStyle = data.surgeActive ? "#fbbf24" : "#22d3ee";
              ctx.lineWidth = 2.4;
              ctx.setLineDash([7, 7]);
              ctx.lineDashOffset = reducedMotion ? 0 : -tSec * 26;
              ctx.beginPath();
              ctx.moveTo(p1.x, p1.y);
              ctx.lineTo(p2.x, p2.y);
              ctx.stroke();
              ctx.setLineDash([]);
            }
          }
        }
      }
      ctx.restore();

      // 5. Procedural Buildings with spring spawn animation
      for (let i = 0; i < data.state.tiles.length; i++) {
        const tile = data.state.tiles[i];
        if (!tile.building) continue;
        const center = gridToWorld(tile.x, tile.y, HEX_RADIUS);
        const connected = data.connectedIndices.has(i);
        const ageMs = Math.max(0, nowMs - tile.building.builtAt);
        let scale = 1;
        if (!reducedMotion && ageMs < 340) {
          const p = ageMs / 340;
          // Overshoot spring curve
          scale = 1 - Math.pow(1 - p, 3) * Math.cos(p * Math.PI * 1.4) * 0.55;
        }
        drawProceduralBuilding(
          ctx,
          tile.building.type,
          tile.building.level,
          connected,
          center.x,
          center.y,
          scale,
          tSec,
          reducedMotion,
        );
      }

      // 6. Hover, Diegetic Onboarding, and Animated Selection Highlights
      if (data.hoveredTile) {
        const hc = gridToWorld(data.hoveredTile.x, data.hoveredTile.y, HEX_RADIUS);
        ctx.save();
        traceHexPath(ctx, hc.x, hc.y, HEX_RADIUS - 2);
        ctx.fillStyle = "rgba(56, 189, 248, 0.09)";
        ctx.fill();
        ctx.strokeStyle = "rgba(125, 211, 252, 0.65)";
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.restore();
      }

      if (data.recommendedTile) {
        const rc = gridToWorld(data.recommendedTile.x, data.recommendedTile.y, HEX_RADIUS);
        const p = reducedMotion ? 0.5 : (tSec * 1.1) % 1;
        ctx.save();
        traceHexPath(ctx, rc.x, rc.y, HEX_RADIUS - 2);
        ctx.strokeStyle = "#22d3ee";
        ctx.lineWidth = 2.4;
        ctx.stroke();
        ctx.strokeStyle = `rgba(34, 211, 238, ${1 - p})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(rc.x, rc.y, 14 + p * 24, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      if (data.selectedTile) {
        const sc = gridToWorld(data.selectedTile.x, data.selectedTile.y, HEX_RADIUS);
        const pulse = reducedMotion ? 2.6 : 2.2 + Math.sin(tSec * 5) * 0.8;
        ctx.save();
        traceHexPath(ctx, sc.x, sc.y, HEX_RADIUS - 1.5);
        ctx.fillStyle = "rgba(56, 189, 248, 0.14)";
        ctx.fill();
        ctx.strokeStyle = "#67e8f9";
        ctx.lineWidth = pulse;
        ctx.shadowColor = "#22d3ee";
        ctx.shadowBlur = 12;
        ctx.stroke();
        ctx.restore();
      }

      // 7. Floating Yield Indicators on active buildings
      const showAllYields = cam.zoom >= 0.92;
      for (let i = 0; i < data.state.tiles.length; i++) {
        const tile = data.state.tiles[i];
        if (!tile.building) continue;
        const isFocus =
          (data.selectedTile?.x === tile.x && data.selectedTile?.y === tile.y) ||
          (data.hoveredTile?.x === tile.x && data.hoveredTile?.y === tile.y);
        if (!showAllYields && !isFocus) continue;

        const tag = getBuildingYieldTag(tile, data.connectedIndices.has(i));
        if (!tag) continue;
        const center = gridToWorld(tile.x, tile.y, HEX_RADIUS);
        const bob = reducedMotion ? 0 : Math.sin(tSec * 2.2 + tile.x + tile.y) * 2;
        const ty = center.y - 28 + bob;

        ctx.save();
        ctx.font = "700 9.5px ui-monospace, SFMono-Regular, monospace";
        const tw = ctx.measureText(tag.text).width + 10;
        drawRoundedRect(ctx, center.x - tw / 2, ty - 7, tw, 14, 5);
        ctx.fillStyle = "rgba(4, 12, 24, 0.84)";
        ctx.fill();
        ctx.strokeStyle = "rgba(34, 211, 238, 0.35)";
        ctx.lineWidth = 0.9;
        ctx.stroke();

        ctx.fillStyle = tag.color;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(tag.text, center.x, ty + 0.5);
        ctx.restore();
      }

      // 8. Directional Particle Bursts & Floating Action Popups
      for (const p of data.particles) {
        const center = gridToWorld(p.x, p.y, HEX_RADIUS);
        const age = Math.min(1, Math.max(0, (nowMs - (p.createdAt ?? nowMs)) / 920));
        ctx.save();
        ctx.globalAlpha = 1 - age;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(center.x, center.y, 12 + age * 34, 0, Math.PI * 2);
        ctx.stroke();

        // 6 directional sparks
        for (let k = 0; k < 6; k++) {
          const ang = (k * Math.PI) / 3 + 0.3;
          const dist = 10 + age * 32;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(center.x + Math.cos(ang) * dist, center.y + Math.sin(ang) * dist, 2.5 * (1 - age * 0.5), 0, Math.PI * 2);
          ctx.fill();
        }

        if (p.label) {
          ctx.font = "800 12px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = "#040b16";
          ctx.strokeText(p.label, center.x, center.y - 16 - age * 28);
          ctx.fillStyle = p.color;
          ctx.fillText(p.label, center.x, center.y - 16 - age * 28);
        }
        ctx.restore();
      }

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [computeDefaultZoom, mapCenter]);

  const toggleFilter = (target: TerrainType | "all_nodes") => {
    setNodeFilter((prev) => (prev === target ? null : target));
  };

  const activeCoord = hoveredTile ?? selectedTile;
  const activeAxial = activeCoord ? gridToAxial(activeCoord.x, activeCoord.y) : null;

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden select-none">
      <canvas
        ref={canvasRef}
        className="block h-full w-full cursor-grab touch-none active:cursor-grabbing"
        aria-label="Abyssal Sanctuary interactive hexagonal seabed canvas"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

          if (pointersRef.current.size === 2) {
            const pts = Array.from(pointersRef.current.values());
            gestureRef.current.pinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
            gestureRef.current.pinchZoom = cameraRef.current.targetZoom;
            gestureRef.current.dragging = false;
            gestureRef.current.moved = true;
            return;
          }

          gestureRef.current = {
            dragging: true,
            moved: false,
            startX: e.clientX,
            startY: e.clientY,
            originCamX: cameraRef.current.targetX,
            originCamY: cameraRef.current.targetY,
            pinchDist: 0,
            pinchZoom: cameraRef.current.targetZoom,
          };
        }}
        onPointerMove={(e) => {
          if (pointersRef.current.has(e.pointerId)) {
            pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          }

          // Pinch-to-zoom on touch devices
          if (pointersRef.current.size === 2 && gestureRef.current.pinchDist > 0) {
            const pts = Array.from(pointersRef.current.values());
            const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
            const rect = e.currentTarget.getBoundingClientRect();
            const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
            const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
            const nextZoom = gestureRef.current.pinchZoom * (dist / gestureRef.current.pinchDist);
            applyZoomAtScreenPoint(nextZoom, midX, midY);
            return;
          }

          if (gestureRef.current.dragging) {
            const dx = e.clientX - gestureRef.current.startX;
            const dy = e.clientY - gestureRef.current.startY;
            if (Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
              gestureRef.current.moved = true;
            }
            if (gestureRef.current.moved) {
              const z = cameraRef.current.zoom;
              const clamped = clampCamera(
                gestureRef.current.originCamX - dx / z,
                gestureRef.current.originCamY - dy / z,
              );
              cameraRef.current.targetX = clamped.x;
              cameraRef.current.targetY = clamped.y;
            }
            return;
          }

          // Hover hit-testing
          const hit = screenToGridHit(e.clientX, e.clientY);
          setHoveredTile((prev) =>
            prev?.x === hit?.x && prev?.y === hit?.y ? prev : hit,
          );
        }}
        onPointerUp={(e) => {
          const wasDrag = gestureRef.current.moved;
          const wasSingle = pointersRef.current.size <= 1;
          pointersRef.current.delete(e.pointerId);
          gestureRef.current.dragging = false;

          if (!wasDrag && wasSingle) {
            const hit = screenToGridHit(e.clientX, e.clientY);
            if (hit) {
              onTileTap(hit.x, hit.y);
            }
          }
        }}
        onPointerCancel={(e) => {
          pointersRef.current.delete(e.pointerId);
          gestureRef.current.dragging = false;
        }}
        onPointerLeave={() => {
          if (!gestureRef.current.dragging) {
            setHoveredTile(null);
          }
        }}
      />

      {/* Floating Coordinate & Axial Readout (top-left below top HUD) */}
      {activeCoord && activeAxial && (
        <div className="pointer-events-none absolute top-[118px] left-3 z-20 flex items-center gap-1.5 rounded-xl border border-cyan-500/25 bg-[#040d1c]/75 px-2.5 py-1 font-mono text-[10px] font-semibold text-cyan-200 backdrop-blur-md sm:top-[114px]">
          <Compass className="h-3 w-3 text-cyan-400" />
          <span>{formatCoord(activeCoord.x, activeCoord.y)}</span>
          <span className="text-slate-400">
            ({activeAxial.q},{activeAxial.r})
          </span>
        </div>
      )}

      {/* Floating Camera Zoom & Resource Filter Controls (right edge) */}
      <div className="absolute top-[118px] right-3 z-20 flex flex-col items-end gap-1.5 sm:top-[114px]">
        <div className="flex items-center gap-1 rounded-xl border border-cyan-500/25 bg-[#040d1c]/80 p-1 shadow-lg backdrop-blur-md">
          <button
            type="button"
            onClick={() => handleZoomStep(0.25)}
            aria-label="Zoom in map"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-200 transition hover:bg-slate-800 hover:text-white active:scale-95"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <span className="min-w-[36px] text-center font-mono text-[10px] font-bold text-cyan-300">
            {zoomDisplay}%
          </span>
          <button
            type="button"
            onClick={() => handleZoomStep(-0.25)}
            aria-label="Zoom out map"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-200 transition hover:bg-slate-800 hover:text-white active:scale-95"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleResetView}
            aria-label="Center map view"
            title="Recenter camera"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-cyan-300 transition hover:bg-slate-800 active:scale-95"
          >
            <LocateFixed className="h-4 w-4" />
          </button>
        </div>

        {/* Compact Node Overlay Filter Pills */}
        <div className="flex flex-wrap justify-end gap-1 text-[10px] font-semibold">
          <button
            type="button"
            onClick={() => toggleFilter("all_nodes")}
            aria-label="Highlight all resource nodes"
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 backdrop-blur-md transition active:scale-95 ${
              nodeFilter === "all_nodes"
                ? "border-cyan-400 bg-cyan-500/30 text-cyan-100"
                : "border-slate-700/80 bg-[#040d1c]/75 text-slate-300 hover:border-cyan-400/50"
            }`}
          >
            <Layers className="h-3 w-3" />
            Nodes
          </button>
          <button
            type="button"
            onClick={() => toggleFilter("vent")}
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 backdrop-blur-md transition active:scale-95 ${
              nodeFilter === "vent"
                ? "border-orange-400 bg-orange-500/30 text-orange-100"
                : "border-slate-700/80 bg-[#040d1c]/75 text-slate-300 hover:border-orange-400/50"
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-orange-400" />
            {nodeCounts.vents}
          </button>
          <button
            type="button"
            onClick={() => toggleFilter("ridge")}
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 backdrop-blur-md transition active:scale-95 ${
              nodeFilter === "ridge"
                ? "border-violet-400 bg-violet-500/30 text-violet-100"
                : "border-slate-700/80 bg-[#040d1c]/75 text-slate-300 hover:border-violet-400/50"
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-violet-400" />
            {nodeCounts.ridges}
          </button>
          <button
            type="button"
            onClick={() => toggleFilter("trench")}
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 backdrop-blur-md transition active:scale-95 ${
              nodeFilter === "trench"
                ? "border-emerald-400 bg-emerald-500/30 text-emerald-100"
                : "border-slate-700/80 bg-[#040d1c]/75 text-slate-300 hover:border-emerald-400/50"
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
