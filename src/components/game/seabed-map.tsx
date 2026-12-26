"use client";

import React, { useMemo, useRef, useState } from "react";
import { Compass, LocateFixed, Layers, ZoomIn, ZoomOut } from "lucide-react";
import { BUILDING_DEFS, GRID_SIZE, isTileUnlocked } from "@/lib/game/config";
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

const TILE_PX = 60;
const AXIS_PAD = 18;
const BOARD_PX = GRID_SIZE * TILE_PX;
const VIEW_PX = BOARD_PX + AXIS_PAD;
const COL_LABELS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];

export function formatCoord(x: number, y: number): string {
  return `${COL_LABELS[x] ?? x}${y + 1}`;
}

function renderBuildingGlyph(type: BuildingType, connected: boolean) {
  const accent = BUILDING_DEFS[type].accentColor;
  const ringOpacity = connected ? 0.92 : 0.38;

  switch (type) {
    case "command":
      return (
        <g className="animate-dome-pop">
          <circle cx="30" cy="30" r="22" fill="#082f49" stroke="#22d3ee" strokeWidth="2.4" />
          <circle cx="30" cy="30" r="15" fill="#0ea5e9" fillOpacity="0.28" stroke="#67e8f9" strokeWidth="1.4" />
          <circle cx="30" cy="30" r="7" fill="#67e8f9" />
          <circle
            cx="30"
            cy="30"
            r="18"
            fill="none"
            stroke="#22d3ee"
            strokeWidth="1"
            strokeDasharray="4 4"
            className="animate-sonar-ping"
          />
        </g>
      );
    case "dome":
      return (
        <g className="animate-dome-pop">
          <circle cx="30" cy="32" r="20" fill="#0c2d48" stroke={accent} strokeOpacity={ringOpacity} strokeWidth="2" />
          <path d="M14 34 C14 17, 46 17, 46 34 Z" fill="#38bdf8" fillOpacity="0.34" stroke="#7dd3fc" strokeWidth="1.5" />
          <circle cx="24" cy="30" r="2.6" fill="#fde68a" />
          <circle cx="33" cy="28" r="3" fill="#fde68a" />
          <circle cx="38" cy="32" r="2.2" fill="#67e8f9" />
        </g>
      );
    case "thermal":
      return (
        <g className="animate-dome-pop">
          <rect x="12" y="14" width="36" height="32" rx="8" fill="#2c1509" stroke={accent} strokeOpacity={ringOpacity} strokeWidth="2" />
          <circle cx="30" cy="30" r="10" fill="#f97316" fillOpacity="0.35" stroke="#fdba74" strokeWidth="1.5" />
          <path d="M31 20 L25 31 L30 31 L28 40 L36 28 L31 28 Z" fill="#fbbf24" />
        </g>
      );
    case "harvester":
      return (
        <g className="animate-dome-pop">
          <polygon points="30,10 48,24 44,46 16,46 12,24" fill="#1e1538" stroke={accent} strokeOpacity={ringOpacity} strokeWidth="2" />
          <polygon points="30,18 39,30 30,42 21,30" fill="#a78bfa" fillOpacity="0.55" stroke="#ddd6fe" strokeWidth="1.3" />
          <circle cx="30" cy="30" r="3.5" fill="#ede9fe" />
        </g>
      );
    case "farm":
      return (
        <g className="animate-dome-pop">
          <rect x="11" y="13" width="38" height="34" rx="12" fill="#062c22" stroke={accent} strokeOpacity={ringOpacity} strokeWidth="2" />
          <path d="M22 40 C20 30, 26 24, 24 18" stroke="#34d399" strokeWidth="2.8" fill="none" strokeLinecap="round" />
          <path d="M30 41 C32 31, 28 24, 31 17" stroke="#6ee7b7" strokeWidth="3" fill="none" strokeLinecap="round" />
          <path d="M38 40 C36 30, 41 25, 38 19" stroke="#10b981" strokeWidth="2.6" fill="none" strokeLinecap="round" />
          <circle cx="24" cy="22" r="2" fill="#a7f3d0" />
          <circle cx="36" cy="24" r="2" fill="#a7f3d0" />
        </g>
      );
    case "pipeline":
      return (
        <g className="animate-dome-pop">
          <circle cx="30" cy="30" r="8" fill="#083344" stroke="#2dd4bf" strokeWidth="2" />
          <circle cx="30" cy="30" r="3.2" fill="#5eead4" />
        </g>
      );
    case "plaza":
      return (
        <g className="animate-dome-pop">
          <circle cx="30" cy="30" r="20" fill="#2d1025" stroke={accent} strokeOpacity={ringOpacity} strokeWidth="2" />
          <circle cx="30" cy="30" r="11" fill="#f472b6" fillOpacity="0.32" stroke="#fbcfe8" strokeWidth="1.4" />
          <circle cx="30" cy="22" r="2.6" fill="#fbcfe8" />
          <circle cx="23" cy="34" r="2.6" fill="#67e8f9" />
          <circle cx="37" cy="34" r="2.6" fill="#fde68a" />
        </g>
      );
    case "spire":
      return (
        <g className="animate-dome-pop">
          <polygon points="30,8 46,44 14,44" fill="#171e42" stroke={accent} strokeOpacity={ringOpacity} strokeWidth="2" />
          <line x1="30" y1="12" x2="30" y2="42" stroke="#a5b4fc" strokeWidth="2" />
          <circle cx="30" cy="18" r="4" fill="#c7d2fe" />
        </g>
      );
    case "arcology":
      return (
        <g className="animate-dome-pop">
          <circle cx="30" cy="30" r="23" fill="#2b2109" stroke={accent} strokeOpacity={ringOpacity} strokeWidth="2.4" />
          <circle cx="30" cy="30" r="15" fill="#fbbf24" fillOpacity="0.3" stroke="#fde68a" strokeWidth="1.6" />
          <path d="M18 33 C18 20, 42 20, 42 33 Z" fill="#fef3c7" fillOpacity="0.45" />
          <circle cx="30" cy="29" r="4.5" fill="#fef08a" />
        </g>
      );
  }
}

function renderTerrainDecor(tile: SeabedTile, highlighted: boolean) {
  if (tile.terrain === "vent") {
    return (
      <g opacity={highlighted ? "1" : "0.92"}>
        <ellipse
          cx="30"
          cy="36"
          rx={highlighted ? 18 : 15}
          ry={highlighted ? 11 : 8.5}
          fill="#ea580c"
          fillOpacity={highlighted ? 0.42 : 0.26}
        />
        <path d="M21 41 L27 26 L33 26 L39 41 Z" fill="#7c2d12" stroke="#fb923c" strokeWidth="1.4" />
        <circle cx="28" cy="20" r="2.4" fill="#fdba74" opacity="0.9" />
        <circle cx="34" cy="15" r="1.8" fill="#fed7aa" opacity="0.75" />
        <rect x="5" y="5" width="16" height="12" rx="4" fill="#7c2d12" stroke="#fb923c" strokeWidth="0.9" />
        <text x="13" y="13.5" textAnchor="middle" fontSize="8" fontWeight="700" fill="#fed7aa">
          ⚡
        </text>
      </g>
    );
  }
  if (tile.terrain === "ridge") {
    return (
      <g opacity={highlighted ? "1" : "0.92"}>
        <ellipse
          cx="30"
          cy="37"
          rx={highlighted ? 18 : 14}
          ry={highlighted ? 10 : 7.5}
          fill="#7c3aed"
          fillOpacity={highlighted ? 0.38 : 0.22}
        />
        <polygon points="17,43 26,19 33,43" fill="#4c1d95" stroke="#a78bfa" strokeWidth="1.4" />
        <polygon points="29,43 37,23 45,43" fill="#5b21b6" stroke="#c4b5fd" strokeWidth="1.4" />
        <rect x="5" y="5" width="16" height="12" rx="4" fill="#3b0764" stroke="#a78bfa" strokeWidth="0.9" />
        <text x="13" y="13.5" textAnchor="middle" fontSize="7.5" fontWeight="700" fill="#e9d5ff">
          💎
        </text>
      </g>
    );
  }
  if (tile.terrain === "trench") {
    return (
      <g opacity={highlighted ? "1" : "0.9"}>
        <ellipse
          cx="30"
          cy="36"
          rx={highlighted ? 18 : 15}
          ry={highlighted ? 11 : 9}
          fill="#059669"
          fillOpacity={highlighted ? 0.38 : 0.24}
        />
        <path d="M23 41 Q21 30 25 21" stroke="#34d399" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        <path d="M35 41 Q38 30 34 20" stroke="#6ee7b7" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        <rect x="5" y="5" width="18" height="12" rx="4" fill="#064e3b" stroke="#34d399" strokeWidth="0.9" />
        <text x="14" y="13.5" textAnchor="middle" fontSize="7" fontWeight="800" fill="#a7f3d0">
          O₂
        </text>
      </g>
    );
  }
  return null;
}

const NODE_HALO_COLOR: Record<Exclude<TerrainType, "plain">, string> = {
  vent: "#fb923c",
  ridge: "#a78bfa",
  trench: "#34d399",
};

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
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [nodeFilter, setNodeFilter] = useState<TerrainType | "all_nodes" | null>(null);
  const [hoveredTile, setHoveredTile] = useState<{ x: number; y: number } | null>(null);

  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({ active: false, moved: false, startX: 0, startY: 0, originX: 0, originY: 0 });

  const clampPan = (nx: number, ny: number, z: number) => {
    const maxOffset = ((z - 1) * 240) / Math.max(1, z);
    return {
      x: Math.max(-maxOffset, Math.min(maxOffset, nx)),
      y: Math.max(-maxOffset, Math.min(maxOffset, ny)),
    };
  };

  const handleZoomIn = () => {
    setZoom((z) => {
      const next = Math.min(1.75, Number((z + 0.35).toFixed(2)));
      setPan((p) => clampPan(p.x, p.y, next));
      return next;
    });
  };

  const handleZoomOut = () => {
    setZoom((z) => {
      const next = Math.max(1, Number((z - 0.35).toFixed(2)));
      if (next <= 1) setPan({ x: 0, y: 0 });
      else setPan((p) => clampPan(p.x, p.y, next));
      return next;
    });
  };

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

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

  // Compute glowing conduit segments between adjacent built tiles
  const conduitLines = useMemo(() => {
    const lines: Array<{
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      active: boolean;
      key: string;
    }> = [];
    for (let y = 0; y < GRID_SIZE; y++) {
      for (let x = 0; x < GRID_SIZE; x++) {
        const idx = y * GRID_SIZE + x;
        const tile = state.tiles[idx];
        if (!tile?.building) continue;
        if (x + 1 < GRID_SIZE) {
          const rIdx = y * GRID_SIZE + (x + 1);
          if (state.tiles[rIdx]?.building) {
            lines.push({
              x1: x * TILE_PX + 30,
              y1: y * TILE_PX + 30,
              x2: (x + 1) * TILE_PX + 30,
              y2: y * TILE_PX + 30,
              active: connectedIndices.has(idx) && connectedIndices.has(rIdx),
              key: `h-${x}-${y}`,
            });
          }
        }
        if (y + 1 < GRID_SIZE) {
          const dIdx = (y + 1) * GRID_SIZE + x;
          if (state.tiles[dIdx]?.building) {
            lines.push({
              x1: x * TILE_PX + 30,
              y1: y * TILE_PX + 30,
              x2: x * TILE_PX + 30,
              y2: (y + 1) * TILE_PX + 30,
              active: connectedIndices.has(idx) && connectedIndices.has(dIdx),
              key: `v-${x}-${y}`,
            });
          }
        }
      }
    }
    return lines;
  }, [state.tiles, connectedIndices]);

  const preferredTerrain =
    selectedTool !== "inspect" && selectedTool !== "demolish"
      ? BUILDING_DEFS[selectedTool].preferredTerrain
      : undefined;

  const toggleFilter = (target: TerrainType | "all_nodes") => {
    setNodeFilter((prev) => (prev === target ? null : target));
  };

  return (
    <div
      className={`relative flex h-full w-full flex-col items-center justify-center gap-1.5 px-2 py-1.5 sm:px-3 sm:py-2 ${
        shaking ? "animate-micro-shake" : ""
      }`}
    >
      <div
        className={`relative aspect-square max-h-[calc(100%-30px)] w-full max-w-[min(94vw,540px)] overflow-hidden rounded-2xl border shadow-2xl transition-colors duration-300 ${
          surgeActive
            ? "border-amber-400/70 shadow-amber-500/20"
            : "border-cyan-500/25 shadow-cyan-950/60"
        } bg-[#061224]`}
        onPointerDown={(e) => {
          if (zoom <= 1) return;
          dragRef.current = {
            active: true,
            moved: false,
            startX: e.clientX,
            startY: e.clientY,
            originX: pan.x,
            originY: pan.y,
          };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current.active) return;
          const dx = e.clientX - dragRef.current.startX;
          const dy = e.clientY - dragRef.current.startY;
          if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
            dragRef.current.moved = true;
          }
          setPan(clampPan(dragRef.current.originX + dx, dragRef.current.originY + dy, zoom));
        }}
        onPointerUp={() => {
          dragRef.current.active = false;
        }}
        onPointerLeave={() => {
          dragRef.current.active = false;
          setHoveredTile(null);
        }}
      >
        {/* Floating Map Controls (Zoom + Node Overlay) */}
        <div className="absolute top-2 right-2 z-20 flex items-center gap-1 rounded-xl border border-cyan-500/25 bg-[#040d1c]/85 p-1 backdrop-blur-md">
          <button
            type="button"
            onClick={() => toggleFilter("all_nodes")}
            aria-label="Highlight all resource nodes"
            title="Highlight resource nodes"
            className={`flex h-7 w-7 items-center justify-center rounded-lg transition active:scale-95 ${
              nodeFilter === "all_nodes"
                ? "bg-cyan-500/30 text-cyan-200 ring-1 ring-cyan-400/50"
                : "text-slate-300 hover:bg-slate-800 hover:text-white"
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleZoomIn}
            disabled={zoom >= 1.75}
            aria-label="Zoom in map"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 transition hover:bg-slate-800 hover:text-white active:scale-95 disabled:opacity-35"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            disabled={zoom <= 1}
            aria-label="Zoom out map"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 transition hover:bg-slate-800 hover:text-white active:scale-95 disabled:opacity-35"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          {zoom > 1 && (
            <button
              type="button"
              onClick={handleResetView}
              aria-label="Reset map view"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-cyan-300 transition hover:bg-slate-800 active:scale-95"
            >
              <LocateFixed className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Live Coordinate Readout Pill */}
        {(hoveredTile || selectedTile) && (
          <div className="pointer-events-none absolute top-2 left-2 z-20 flex items-center gap-1 rounded-lg border border-cyan-500/25 bg-[#040d1c]/85 px-2 py-1 font-mono text-[10px] font-semibold text-cyan-200 backdrop-blur-md">
            <Compass className="h-3 w-3 text-cyan-400" />
            {formatCoord(
              (hoveredTile ?? selectedTile)!.x,
              (hoveredTile ?? selectedTile)!.y,
            )}
          </div>
        )}

        <div
          className="h-full w-full transition-transform duration-200 ease-out"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: "center center",
          }}
        >
          <svg
            viewBox={`0 0 ${VIEW_PX} ${VIEW_PX}`}
            className="h-full w-full select-none touch-manipulation"
            role="grid"
            aria-label="Abyssal seabed interactive visual map"
          >
            <defs>
              <radialGradient id="seabed-glow" cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor={surgeActive ? "#1e3a5f" : "#0c2542"} />
                <stop offset="100%" stopColor="#040c18" />
              </radialGradient>
            </defs>

            <rect x="0" y="0" width={VIEW_PX} height={VIEW_PX} fill="url(#seabed-glow)" />

            {/* Column & Row Coordinate Axes */}
            <g pointerEvents="none" opacity="0.55">
              {COL_LABELS.map((label, i) => (
                <text
                  key={`col-${label}`}
                  x={AXIS_PAD + i * TILE_PX + 30}
                  y="12"
                  textAnchor="middle"
                  fontSize="9"
                  fontWeight="700"
                  fill="#67e8f9"
                >
                  {label}
                </text>
              ))}
              {Array.from({ length: GRID_SIZE }).map((_, i) => (
                <text
                  key={`row-${i}`}
                  x="9"
                  y={AXIS_PAD + i * TILE_PX + 33}
                  textAnchor="middle"
                  fontSize="9"
                  fontWeight="700"
                  fill="#67e8f9"
                >
                  {i + 1}
                </text>
              ))}
            </g>

            {/* Main 10x10 Grid */}
            <g transform={`translate(${AXIS_PAD}, ${AXIS_PAD})`}>
              {/* Seabed tiles & resource nodes */}
              {state.tiles.map((tile, idx) => {
                const unlocked = isTileUnlocked(tile.x, tile.y, state.sectorTier);
                const isSelected = selectedTile?.x === tile.x && selectedTile?.y === tile.y;
                const isHovered = hoveredTile?.x === tile.x && hoveredTile?.y === tile.y;
                const isRecommended =
                  recommendedTile?.x === tile.x && recommendedTile?.y === tile.y;
                const isPreferredMatch =
                  unlocked &&
                  !tile.building &&
                  preferredTerrain &&
                  tile.terrain === preferredTerrain;
                const isNodeFiltered =
                  unlocked &&
                  tile.terrain !== "plain" &&
                  (nodeFilter === "all_nodes" || nodeFilter === tile.terrain);
                const tx = tile.x * TILE_PX;
                const ty = tile.y * TILE_PX;

                return (
                  <g
                    key={`${tile.x}-${tile.y}`}
                    transform={`translate(${tx}, ${ty})`}
                    onPointerEnter={() => setHoveredTile({ x: tile.x, y: tile.y })}
                    onClick={() => {
                      if (dragRef.current.moved) {
                        dragRef.current.moved = false;
                        return;
                      }
                      onTileTap(tile.x, tile.y);
                    }}
                    className="cursor-pointer"
                    role="gridcell"
                    aria-label={`Tile ${formatCoord(tile.x, tile.y)} ${
                      unlocked ? tile.terrain : "locked sector"
                    }`}
                  >
                    <rect
                      x="2"
                      y="2"
                      width={TILE_PX - 4}
                      height={TILE_PX - 4}
                      rx="8"
                      fill={
                        !unlocked
                          ? "#030812"
                          : isSelected
                            ? "#13375c"
                            : isNodeFiltered
                              ? "#112f4c"
                              : isPreferredMatch
                                ? "#0f2e47"
                                : isHovered
                                  ? "#0e2644"
                                  : "#0a1c33"
                      }
                      stroke={
                        isSelected
                          ? "#38bdf8"
                          : isNodeFiltered && tile.terrain !== "plain"
                            ? NODE_HALO_COLOR[tile.terrain]
                            : isRecommended
                              ? "#22d3ee"
                              : isPreferredMatch
                                ? "#fbbf24"
                                : isHovered && unlocked
                                  ? "#38bdf8"
                                  : unlocked
                                    ? "#163354"
                                    : "#0c1b30"
                      }
                      strokeWidth={
                        isSelected || isNodeFiltered || isRecommended
                          ? 2.2
                          : isPreferredMatch
                            ? 1.8
                            : 1
                      }
                      strokeDasharray={!unlocked ? "3 3" : undefined}
                    />

                    {/* Locked veil */}
                    {!unlocked && (
                      <g opacity="0.35">
                        <path
                          d="M25 30 V26 A5 5 0 0 1 35 26 V30"
                          fill="none"
                          stroke="#475569"
                          strokeWidth="1.6"
                        />
                        <rect
                          x="23"
                          y="30"
                          width="14"
                          height="10"
                          rx="2"
                          fill="#1e293b"
                          stroke="#475569"
                          strokeWidth="1.2"
                        />
                      </g>
                    )}

                    {/* Resource node halo even underneath occupied buildings */}
                    {unlocked && tile.building && tile.terrain !== "plain" && (
                      <circle
                        cx="30"
                        cy="30"
                        r="24"
                        fill={NODE_HALO_COLOR[tile.terrain]}
                        fillOpacity={isNodeFiltered ? 0.25 : 0.14}
                      />
                    )}

                    {/* Resource node decor when unlocked and empty */}
                    {unlocked && !tile.building && renderTerrainDecor(tile, isNodeFiltered)}

                    {/* Node filter ping ring */}
                    {isNodeFiltered && (
                      <circle
                        cx="30"
                        cy="30"
                        r="19"
                        fill="none"
                        stroke={
                          tile.terrain !== "plain" ? NODE_HALO_COLOR[tile.terrain] : "#22d3ee"
                        }
                        strokeWidth="2"
                        className="animate-sonar-ping"
                      />
                    )}

                    {/* Preferred terrain bonus badge */}
                    {isPreferredMatch && (
                      <g>
                        <rect
                          x="34"
                          y="5"
                          width="21"
                          height="12"
                          rx="4"
                          fill="#fbbf24"
                          fillOpacity="0.92"
                        />
                        <text
                          x="44.5"
                          y="13.5"
                          textAnchor="middle"
                          fontSize="8"
                          fontWeight="700"
                          fill="#040b16"
                        >
                          2×
                        </text>
                      </g>
                    )}

                    {/* Diegetic first-action onboarding pulse */}
                    {isRecommended && !tile.building && (
                      <circle
                        cx="30"
                        cy="30"
                        r="18"
                        fill="none"
                        stroke="#22d3ee"
                        strokeWidth="2.5"
                        className="animate-sonar-ping"
                      />
                    )}

                    <title>{`${formatCoord(tile.x, tile.y)} ${
                      unlocked ? tile.terrain : "Locked"
                    } #${idx}`}</title>
                  </g>
                );
              })}

              {/* Pipeline / Network conduits */}
              <g pointerEvents="none">
                {conduitLines.map((line) => (
                  <g key={line.key}>
                    <line
                      x1={line.x1}
                      y1={line.y1}
                      x2={line.x2}
                      y2={line.y2}
                      stroke={line.active ? "#0e7490" : "#1e293b"}
                      strokeWidth="6"
                      strokeLinecap="round"
                    />
                    {line.active && (
                      <line
                        x1={line.x1}
                        y1={line.y1}
                        x2={line.x2}
                        y2={line.y2}
                        stroke={surgeActive ? "#fbbf24" : "#22d3ee"}
                        strokeWidth="2.5"
                        strokeDasharray="6 6"
                        strokeLinecap="round"
                        className="animate-pipeline-flow"
                      />
                    )}
                  </g>
                ))}
              </g>

              {/* Placed buildings */}
              <g pointerEvents="none">
                {state.tiles.map((tile, idx) => {
                  if (!tile.building) return null;
                  const tx = tile.x * TILE_PX;
                  const ty = tile.y * TILE_PX;
                  const connected = connectedIndices.has(idx);
                  return (
                    <g key={`b-${tile.x}-${tile.y}`} transform={`translate(${tx}, ${ty})`}>
                      {renderBuildingGlyph(tile.building.type, connected)}
                      {tile.building.type !== "pipeline" && (
                        <g transform="translate(30, 52)">
                          {Array.from({ length: tile.building.level }).map((_, i) => (
                            <circle
                              key={i}
                              cx={(i - (tile.building!.level - 1) / 2) * 7}
                              cy="0"
                              r="2.3"
                              fill="#fde68a"
                              stroke="#040b16"
                              strokeWidth="0.8"
                            />
                          ))}
                        </g>
                      )}
                      {!connected && tile.building.type !== "command" && (
                        <circle
                          cx="49"
                          cy="11"
                          r="4"
                          fill="#fb7185"
                          stroke="#040b16"
                          strokeWidth="1"
                        />
                      )}
                    </g>
                  );
                })}
              </g>

              {/* Crisp Corner Selection Reticle */}
              {selectedTile && (
                <g
                  pointerEvents="none"
                  transform={`translate(${selectedTile.x * TILE_PX}, ${selectedTile.y * TILE_PX})`}
                >
                  <path
                    d="M6 14 V6 H14 M46 6 H54 V14 M54 46 V54 H46 M14 54 H6 V46"
                    fill="none"
                    stroke="#67e8f9"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              )}

              {/* Directional particle bursts & floating popups */}
              <g pointerEvents="none">
                {particles.map((p) => {
                  const cx = p.x * TILE_PX + 30;
                  const cy = p.y * TILE_PX + 30;
                  return (
                    <g key={p.id}>
                      <circle
                        cx={cx}
                        cy={cy}
                        r="16"
                        fill="none"
                        stroke={p.color}
                        strokeWidth="2.5"
                        className="animate-sonar-ping"
                      />
                      {p.label && (
                        <text
                          x={cx}
                          y={cy - 12}
                          textAnchor="middle"
                          fontSize="12"
                          fontWeight="700"
                          fill={p.color}
                          stroke="#040b16"
                          strokeWidth="3"
                          paintOrder="stroke"
                          className="animate-float-up"
                        >
                          {p.label}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            </g>
          </svg>
        </div>
      </div>

      {/* Interactive Resource Node Legend Strip */}
      <div className="flex max-w-[min(94vw,540px)] flex-wrap items-center justify-center gap-1.5 text-[10px] font-semibold">
        <button
          type="button"
          onClick={() => toggleFilter("vent")}
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 transition active:scale-95 ${
            nodeFilter === "vent"
              ? "border-orange-400 bg-orange-500/25 text-orange-200"
              : "border-slate-800 bg-[#071529] text-slate-300 hover:border-orange-500/40"
          }`}
        >
          <span className="h-2 w-2 rounded-full bg-orange-400" />
          Vents ({nodeCounts.vents})
        </button>
        <button
          type="button"
          onClick={() => toggleFilter("ridge")}
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 transition active:scale-95 ${
            nodeFilter === "ridge"
              ? "border-violet-400 bg-violet-500/25 text-violet-200"
              : "border-slate-800 bg-[#071529] text-slate-300 hover:border-violet-500/40"
          }`}
        >
          <span className="h-2 w-2 rounded-full bg-violet-400" />
          Ridges ({nodeCounts.ridges})
        </button>
        <button
          type="button"
          onClick={() => toggleFilter("trench")}
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 transition active:scale-95 ${
            nodeFilter === "trench"
              ? "border-emerald-400 bg-emerald-500/25 text-emerald-200"
              : "border-slate-800 bg-[#071529] text-slate-300 hover:border-emerald-500/40"
          }`}
        >
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          Trenches ({nodeCounts.trenches})
        </button>
      </div>
    </div>
  );
}
