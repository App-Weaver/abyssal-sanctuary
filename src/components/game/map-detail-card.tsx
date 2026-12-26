"use client";

import React from "react";
import { ArrowUpCircle, Compass, Expand, Lock, PlusCircle, Trash2, X } from "lucide-react";
import {
  BUILDING_DEFS,
  MAX_BUILDING_LEVEL,
  getTileUnlockCost,
  getUpgradeCost,
  isTileUnlocked,
} from "@/lib/game/config";
import {
  canAfford,
  getBuildingCost,
  getUnlockedTileSet,
  isFrontierTile,
  isTileExpanded,
  tileIndex,
} from "@/lib/game/engine";
import type {
  EconomySnapshot,
  GameSaveState,
  PlaceableBuildingType,
  SeabedTile,
  TerrainType,
} from "@/lib/game/types";
import { formatCoord } from "./seabed-map";

const TERRAIN_INFO: Record<
  TerrainType,
  {
    name: string;
    bonusLabel: string;
    badgeClass: string;
    recommendedBuilding?: PlaceableBuildingType;
  }
> = {
  plain: {
    name: "Abyssal Plain",
    bonusLabel: "Stable seabed · Ideal for Domes & Pipelines",
    badgeClass: "bg-slate-800 text-slate-300",
    recommendedBuilding: "dome",
  },
  vent: {
    name: "Hydrothermal Vent",
    bonusLabel: "2× Thermal Energy (+100%) for Thermal Plants",
    badgeClass: "bg-orange-500/20 text-orange-300",
    recommendedBuilding: "thermal",
  },
  ridge: {
    name: "Mineral Ridge",
    bonusLabel: "2× Mineral yield (+100%) for Harvesters",
    badgeClass: "bg-violet-500/20 text-violet-300",
    recommendedBuilding: "harvester",
  },
  trench: {
    name: "Kelp Trench",
    bonusLabel: "1.75× Oxygen (+75%) for Kelp Bio-Farms",
    badgeClass: "bg-emerald-500/20 text-emerald-300",
    recommendedBuilding: "farm",
  },
};

interface MapDetailCardProps {
  tile: SeabedTile;
  state: GameSaveState;
  economy: EconomySnapshot;
  disabled: boolean;
  onQuickBuild: (x: number, y: number, type: PlaceableBuildingType) => void;
  onUnlockTile: (x: number, y: number) => void;
  onUpgrade: () => void;
  onDemolish: () => void;
  onOpenExpand: () => void;
  onDismiss: () => void;
}

export function MapDetailCard({
  tile,
  state,
  economy,
  disabled,
  onQuickBuild,
  onUnlockTile,
  onUpgrade,
  onDemolish,
  onOpenExpand,
  onDismiss,
}: MapDetailCardProps) {
  const inSectorBounds = isTileUnlocked(tile.x, tile.y, state.sectorTier);
  const unlocked = isTileExpanded(state, tile.x, tile.y);
  const frontier = isFrontierTile(state, tile.x, tile.y);
  const unlockedCount = getUnlockedTileSet(state).size;
  const unlockCost = getTileUnlockCost(unlockedCount);
  const canUnlockHex = !disabled && frontier && canAfford(state.resources, unlockCost);
  const coord = formatCoord(tile.x, tile.y);
  const terrainMeta = TERRAIN_INFO[tile.terrain];

  if (!unlocked) {
    if (inSectorBounds) {
      return (
        <div className="animate-sheet-up flex items-center justify-between gap-2 rounded-xl border border-cyan-300/25 bg-[#071a32]/72 px-3 py-1.5 text-xs shadow-[inset_0_1px_0_rgba(186,230,253,0.15)] backdrop-blur-xl">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-bold text-cyan-100">
              <Compass className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
              <span>Unexplored Hex · {coord}</span>
              {frontier && (
                <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-200">
                  Frontier
                </span>
              )}
            </div>
            <div className="truncate text-[11px] text-slate-300">
              {frontier
                ? `Clear fog-of-war to survey & build here (${unlockedCount} hexes claimed).`
                : "Expand an adjacent frontier hex first to reach this sector."}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {frontier && (
              <button
                type="button"
                disabled={!canUnlockHex}
                onClick={() => onUnlockTile(tile.x, tile.y)}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-cyan-400 px-2.5 text-[11px] font-bold text-slate-950 transition hover:bg-cyan-300 active:scale-95 disabled:bg-slate-800 disabled:text-slate-500"
              >
                <Compass className="h-3.5 w-3.5" />
                Survey · 💎{unlockCost.minerals ?? 0} ◈{unlockCost.credits ?? 0}
              </button>
            )}
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Close details"
              className="flex h-[38px] w-[32px] items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="animate-sheet-up flex items-center justify-between gap-2 rounded-xl border border-amber-300/25 bg-[#0a1c34]/72 px-3 py-1.5 text-xs shadow-[inset_0_1px_0_rgba(253,224,71,0.12)] backdrop-blur-xl">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 font-bold text-amber-200">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>Deep Fog Sector · {coord}</span>
          </div>
          <div className="truncate text-[11px] text-slate-400">
            Expand your sanctuary perimeter to survey outer abyssal depths.
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onOpenExpand}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-amber-400 px-2.5 text-[11px] font-bold text-slate-950 transition hover:bg-amber-300 active:scale-95"
          >
            <Expand className="h-3.5 w-3.5" />
            Expand
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close details"
            className="flex h-[38px] w-[32px] items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  // Occupied building detail view
  if (tile.building) {
    const b = tile.building;
    const def = BUILDING_DEFS[b.type];
    const idx = tileIndex(tile.x, tile.y);
    const connected = economy.connectedIndices.has(idx);
    const hasNodeBonus = def.preferredTerrain && tile.terrain === def.preferredTerrain;
    const upgradeCost = getUpgradeCost(b.type, b.level);
    const canUpgrade =
      !disabled &&
      b.type !== "pipeline" &&
      b.level < MAX_BUILDING_LEVEL &&
      canAfford(state.resources, upgradeCost);

    const levelMult = 1 + (b.level - 1) * 0.65;
    const netMult = connected && b.type !== "command" ? 1 + economy.networkBonusPct / 100 : 1;
    const terrainMult = hasNodeBonus ? (def.terrainBonusMultiplier ?? 1) : 1;

    const rateChips: Array<{ label: string; color: string }> = [];
    if (def.baseRates.oxygen) {
      const val =
        def.baseRates.oxygen > 0
          ? def.baseRates.oxygen * levelMult * netMult * terrainMult
          : def.baseRates.oxygen * levelMult;
      rateChips.push({
        label: `${val >= 0 ? "+" : ""}${val.toFixed(1)} O₂/s`,
        color: val >= 0 ? "text-emerald-300" : "text-rose-300",
      });
    }
    if (def.baseRates.energy) {
      const val =
        def.baseRates.energy > 0
          ? def.baseRates.energy * levelMult * netMult * terrainMult
          : def.baseRates.energy * levelMult;
      rateChips.push({
        label: `${val >= 0 ? "+" : ""}${val.toFixed(1)}⚡/s`,
        color: val >= 0 ? "text-orange-300" : "text-rose-300",
      });
    }
    if (def.baseRates.minerals) {
      const val =
        def.baseRates.minerals > 0
          ? def.baseRates.minerals * levelMult * netMult * terrainMult
          : def.baseRates.minerals * levelMult;
      rateChips.push({
        label: `${val >= 0 ? "+" : ""}${val.toFixed(1)}💎/s`,
        color: val >= 0 ? "text-violet-300" : "text-rose-300",
      });
    }
    if (def.baseRates.credits) {
      const val = def.baseRates.credits * levelMult * netMult;
      rateChips.push({
        label: `+${val.toFixed(1)}◈/s`,
        color: "text-amber-300",
      });
    }
    if (def.popCapacity > 0) {
      rateChips.push({
        label: `+${Math.round(def.popCapacity * levelMult)} Pop`,
        color: "text-cyan-300",
      });
    }

    return (
      <div className="animate-sheet-up flex items-center justify-between gap-2 rounded-xl border border-cyan-300/25 bg-[#071a32]/72 px-3 py-1.5 text-xs shadow-[inset_0_1px_0_rgba(186,230,253,0.15)] backdrop-blur-xl">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 font-bold text-white">
            <span className="font-mono text-[10px] text-cyan-400">{coord}</span>
            <span className="truncate">{def.name}</span>
            <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] text-cyan-200">
              Lv {b.level}
            </span>
            {connected ? (
              <span className="text-[10px] font-semibold text-emerald-300">
                +{economy.networkBonusPct}% Link
              </span>
            ) : (
              <span className="text-[10px] font-semibold text-rose-300">Unlinked</span>
            )}
            {hasNodeBonus && (
              <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                {def.terrainBonusMultiplier}× Node
              </span>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[10px]">
            {rateChips.length > 0 ? (
              rateChips.map((chip) => (
                <span key={chip.label} className={chip.color}>
                  {chip.label}
                </span>
              ))
            ) : (
              <span className="font-sans text-slate-400">{def.tagline}</span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {b.type !== "pipeline" && b.level < MAX_BUILDING_LEVEL && (
            <button
              type="button"
              disabled={!canUpgrade}
              onClick={onUpgrade}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-amber-400 px-2.5 text-[11px] font-bold text-slate-950 transition hover:bg-amber-300 active:scale-95 disabled:bg-slate-800 disabled:text-slate-500"
            >
              <ArrowUpCircle className="h-3.5 w-3.5" />
              💎{upgradeCost.minerals ?? 0} ◈{upgradeCost.credits ?? 0}
            </button>
          )}
          {b.type !== "command" && (
            <button
              type="button"
              disabled={disabled}
              onClick={onDemolish}
              aria-label="Demolish facility"
              className="flex h-[38px] w-[36px] items-center justify-center rounded-lg border border-rose-500/40 bg-rose-950/40 text-rose-300 transition hover:bg-rose-900/50 active:scale-95 disabled:opacity-40"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close details"
            className="flex h-[38px] w-[28px] items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  // Empty Resource Node / Seabed tile detail view
  const recType = terrainMeta.recommendedBuilding ?? "dome";
  const recDef = BUILDING_DEFS[recType];
  const recCost = getBuildingCost(recType, state.unlockedTechs);
  const canQuickBuild = !disabled && canAfford(state.resources, recCost);

  return (
    <div className="animate-sheet-up flex items-center justify-between gap-2 rounded-xl border border-cyan-300/25 bg-[#071a32]/72 px-3 py-1.5 text-xs shadow-[inset_0_1px_0_rgba(186,230,253,0.15)] backdrop-blur-xl">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 font-bold text-white">
          <span className="font-mono text-[10px] text-cyan-400">{coord}</span>
          <span className="truncate">{terrainMeta.name}</span>
          <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${terrainMeta.badgeClass}`}>
            {tile.terrain === "plain" ? "Open" : "Resource Node"}
          </span>
        </div>
        <div className="truncate text-[11px] text-slate-300">{terrainMeta.bonusLabel}</div>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          disabled={!canQuickBuild}
          onClick={() => onQuickBuild(tile.x, tile.y, recType)}
          className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-cyan-500 px-2.5 text-[11px] font-bold text-slate-950 transition hover:bg-cyan-400 active:scale-95 disabled:bg-slate-800 disabled:text-slate-500"
        >
          <PlusCircle className="h-3.5 w-3.5" />
          {recDef.shortName} · 💎{recCost.minerals ?? 0} ◈{recCost.credits ?? 0}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Close details"
          className="flex h-[38px] w-[28px] items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
