"use client";

import React, { useMemo } from "react";
import { BUILDING_DEFS, GRID_SIZE, isTileUnlocked } from "@/lib/game/config";
import type {
  BuildingType,
  GameSaveState,
  PlaceableBuildingType,
  SeabedTile,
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
const BOARD_PX = GRID_SIZE * TILE_PX;

function renderBuildingGlyph(type: BuildingType, level: number, connected: boolean) {
  const accent = BUILDING_DEFS[type].accentColor;
  const ringOpacity = connected ? 0.9 : 0.35;

  switch (type) {
    case "command":
      return (
        <g className="animate-dome-pop">
          <circle cx="30" cy="30" r="22" fill="#082f49" stroke="#22d3ee" strokeWidth="2.4" />
          <circle cx="30" cy="30" r="15" fill="#0ea5e9" fillOpacity="0.28" stroke="#67e8f9" strokeWidth="1.4" />
          <circle cx="30" cy="30" r="7" fill="#67e8f9" />
          <circle cx="30" cy="30" r="18" fill="none" stroke="#22d3ee" strokeWidth="1" strokeDasharray="4 4" className="animate-sonar-ping" />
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

function renderTerrainDecor(tile: SeabedTile) {
  if (tile.terrain === "vent") {
    return (
      <g opacity="0.9">
        <ellipse cx="30" cy="36" rx="14" ry="8" fill="#ea580c" fillOpacity="0.25" />
        <path d="M22 40 L27 28 L33 28 L38 40 Z" fill="#7c2d12" stroke="#fb923c" strokeWidth="1.2" />
        <circle cx="28" cy="22" r="2.2" fill="#fdba74" opacity="0.8" />
        <circle cx="33" cy="17" r="1.6" fill="#fed7aa" opacity="0.65" />
      </g>
    );
  }
  if (tile.terrain === "ridge") {
    return (
      <g opacity="0.9">
        <polygon points="18,42 26,20 33,42" fill="#4c1d95" stroke="#a78bfa" strokeWidth="1.2" />
        <polygon points="29,42 37,24 44,42" fill="#5b21b6" stroke="#c4b5fd" strokeWidth="1.2" />
      </g>
    );
  }
  if (tile.terrain === "trench") {
    return (
      <g opacity="0.85">
        <ellipse cx="30" cy="35" rx="15" ry="9" fill="#059669" fillOpacity="0.22" />
        <path d="M24 40 Q22 30 26 22" stroke="#34d399" strokeWidth="2" fill="none" strokeLinecap="round" />
        <path d="M35 40 Q38 30 34 21" stroke="#6ee7b7" strokeWidth="2" fill="none" strokeLinecap="round" />
      </g>
    );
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
  // Compute glowing conduit segments between adjacent built tiles
  const conduitLines = useMemo(() => {
    const lines: Array<{ x1: number; y1: number; x2: number; y2: number; active: boolean; key: string }> = [];
    for (let y = 0; y < GRID_SIZE; y++) {
      for (let x = 0; x < GRID_SIZE; x++) {
        const idx = y * GRID_SIZE + x;
        const tile = state.tiles[idx];
        if (!tile?.building) continue;
        // Check right and down neighbors to avoid duplicate lines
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

  return (
    <div
      className={`relative flex h-full w-full items-center justify-center p-2 sm:p-3 ${
        shaking ? "animate-micro-shake" : ""
      }`}
    >
      <div
        className={`relative aspect-square max-h-full w-full max-w-[min(92vw,540px)] overflow-hidden rounded-2xl border shadow-2xl transition-colors duration-300 ${
          surgeActive
            ? "border-amber-400/70 shadow-amber-500/20"
            : "border-cyan-500/25 shadow-cyan-950/60"
        } bg-[#061224]`}
      >
        <svg
          viewBox={`0 0 ${BOARD_PX} ${BOARD_PX}`}
          className="h-full w-full select-none touch-manipulation"
          role="grid"
          aria-label="Abyssal seabed city map"
        >
          <defs>
            <radialGradient id="seabed-glow" cx="50%" cy="50%" r="60%">
              <stop offset="0%" stopColor={surgeActive ? "#1e3a5f" : "#0c2542"} />
              <stop offset="100%" stopColor="#040c18" />
            </radialGradient>
          </defs>

          <rect x="0" y="0" width={BOARD_PX} height={BOARD_PX} fill="url(#seabed-glow)" />

          {/* Seabed tiles */}
          {state.tiles.map((tile, idx) => {
            const unlocked = isTileUnlocked(tile.x, tile.y, state.sectorTier);
            const isSelected = selectedTile?.x === tile.x && selectedTile?.y === tile.y;
            const isRecommended =
              recommendedTile?.x === tile.x && recommendedTile?.y === tile.y;
            const isPreferredMatch =
              unlocked && !tile.building && preferredTerrain && tile.terrain === preferredTerrain;
            const tx = tile.x * TILE_PX;
            const ty = tile.y * TILE_PX;

            return (
              <g
                key={`${tile.x}-${tile.y}`}
                transform={`translate(${tx}, ${ty})`}
                onClick={() => onTileTap(tile.x, tile.y)}
                className="cursor-pointer"
                role="gridcell"
                aria-label={`Tile ${tile.x},${tile.y} ${unlocked ? tile.terrain : "locked sector"}`}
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
                        ? "#133457"
                        : isPreferredMatch
                          ? "#0f2e47"
                          : "#0a1c33"
                  }
                  stroke={
                    isSelected
                      ? "#38bdf8"
                      : isRecommended
                        ? "#22d3ee"
                        : isPreferredMatch
                          ? "#fbbf24"
                          : unlocked
                            ? "#163354"
                            : "#0c1b30"
                  }
                  strokeWidth={isSelected || isRecommended ? 2.2 : isPreferredMatch ? 1.8 : 1}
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
                    <rect x="23" y="30" width="14" height="10" rx="2" fill="#1e293b" stroke="#475569" strokeWidth="1.2" />
                  </g>
                )}

                {/* Terrain decor when unlocked and empty (or faint under building) */}
                {unlocked && !tile.building && renderTerrainDecor(tile)}

                {/* Preferred terrain bonus badge */}
                {isPreferredMatch && (
                  <g>
                    <rect x="33" y="5" width="22" height="12" rx="4" fill="#fbbf24" fillOpacity="0.92" />
                    <text
                      x="44"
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

                {/* Keep idx used for lint clarity */}
                <title>{`(${tile.x},${tile.y}) ${unlocked ? tile.terrain : "Locked"} #${idx}`}</title>
              </g>
            );
          })}

          {/* Pipeline / Network conduits rendered beneath buildings */}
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
                  {renderBuildingGlyph(tile.building.type, tile.building.level, connected)}
                  {/* Level pips */}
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
                  {/* Disconnected indicator */}
                  {!connected && tile.building.type !== "command" && (
                    <circle cx="49" cy="11" r="4" fill="#fb7185" stroke="#040b16" strokeWidth="1" />
                  )}
                </g>
              );
            })}
          </g>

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
        </svg>
      </div>
    </div>
  );
}
