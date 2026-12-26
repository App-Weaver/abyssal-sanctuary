"use client";

import React from "react";
import { Check, Expand, FlaskConical, Lock, X } from "lucide-react";
import { SECTOR_TIERS, TECH_TREE } from "@/lib/game/config";
import { canAfford } from "@/lib/game/engine";
import type { GameSaveState, TechId } from "@/lib/game/types";

interface TechModalProps {
  state: GameSaveState;
  initialTab?: "tech" | "expand";
  onResearch: (techId: TechId) => void;
  onExpand: () => void;
  onClose: () => void;
}

export function TechModal({
  state,
  initialTab = "tech",
  onResearch,
  onExpand,
  onClose,
}: TechModalProps) {
  const [tab, setTab] = React.useState<"tech" | "expand">(initialTab);
  const nextTier = state.sectorTier < 3 ? ((state.sectorTier + 1) as 2 | 3) : null;
  const nextSector = nextTier ? SECTOR_TIERS[nextTier] : null;
  const canExpandNow =
    nextSector !== null &&
    Math.floor(state.population) >= nextSector.minPopulation &&
    canAfford(state.resources, nextSector.cost);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-2 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="animate-sheet-up flex max-h-[84dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-cyan-500/30 bg-[#07162b] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-cyan-500/20 px-4 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab("tech")}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-semibold transition ${
                tab === "tech"
                  ? "bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/40"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <FlaskConical className="h-4 w-4" />
              Tech Tree ({state.unlockedTechs.length}/{TECH_TREE.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("expand")}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-semibold transition ${
                tab === "expand"
                  ? "bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/40"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Expand className="h-4 w-4" />
              Sector {state.sectorTier}/3
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-4">
          {tab === "tech" ? (
            <div className="space-y-4">
              {[1, 2, 3].map((tier) => (
                <div key={tier} className="space-y-2">
                  <div className="text-xs font-semibold tracking-wider text-cyan-400/80 uppercase">
                    Tier {tier} Research
                  </div>
                  <div className="grid gap-2.5">
                    {TECH_TREE.filter((t) => t.tier === tier).map((tech) => {
                      const unlocked = state.unlockedTechs.includes(tech.id);
                      const prereqsMet = tech.prerequisites.every((p) =>
                        state.unlockedTechs.includes(p),
                      );
                      const affordable = canAfford(state.resources, tech.cost);
                      const canBuy = !unlocked && prereqsMet && affordable;

                      return (
                        <div
                          key={tech.id}
                          className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition ${
                            unlocked
                              ? "border-emerald-500/40 bg-emerald-950/25"
                              : canBuy
                                ? "border-cyan-400/50 bg-cyan-950/30"
                                : "border-slate-800 bg-slate-900/50 opacity-80"
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 text-sm font-semibold text-white">
                              {unlocked ? (
                                <Check className="h-4 w-4 shrink-0 text-emerald-400" />
                              ) : !prereqsMet ? (
                                <Lock className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                              ) : null}
                              <span className="truncate">{tech.name}</span>
                            </div>
                            <p className="mt-0.5 text-xs text-slate-300">{tech.effect}</p>
                            {!unlocked && (
                              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] font-medium">
                                <span className="text-violet-300">💎 {tech.cost.minerals ?? 0}</span>
                                <span className="text-amber-300">◈ {tech.cost.credits ?? 0}</span>
                                {!prereqsMet && (
                                  <span className="text-slate-400">
                                    Requires{" "}
                                    {tech.prerequisites
                                      .map((p) => TECH_TREE.find((x) => x.id === p)?.name ?? p)
                                      .join(" + ")}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                          {unlocked ? (
                            <span className="shrink-0 rounded-lg bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-300">
                              Active
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={!canBuy}
                              onClick={() => onResearch(tech.id)}
                              className="min-h-[44px] shrink-0 rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-cyan-400 active:scale-95 disabled:bg-slate-800 disabled:text-slate-500"
                            >
                              Research
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-cyan-500/25 bg-slate-900/60 p-4">
                <div className="text-xs font-semibold tracking-wider text-cyan-400 uppercase">
                  Current Perimeter
                </div>
                <div className="mt-1 text-base font-bold text-white">
                  {SECTOR_TIERS[state.sectorTier].name}
                </div>
                <p className="mt-1 text-xs text-slate-300">
                  {SECTOR_TIERS[state.sectorTier].description}
                </p>
              </div>

              {nextSector ? (
                <div className="rounded-xl border border-amber-400/35 bg-amber-950/20 p-4">
                  <div className="text-xs font-semibold tracking-wider text-amber-300 uppercase">
                    Next Expansion
                  </div>
                  <div className="mt-1 text-base font-bold text-white">{nextSector.name}</div>
                  <p className="mt-1 text-xs text-slate-300">{nextSector.description}</p>

                  <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                    <div
                      className={`rounded-lg border px-2.5 py-2 ${
                        Math.floor(state.population) >= nextSector.minPopulation
                          ? "border-emerald-500/40 bg-emerald-950/30 text-emerald-300"
                          : "border-slate-700 bg-slate-900/60 text-slate-300"
                      }`}
                    >
                      <div className="text-[10px] uppercase opacity-75">Population</div>
                      <div className="font-bold">
                        {Math.floor(state.population)} / {nextSector.minPopulation}
                      </div>
                    </div>
                    <div
                      className={`rounded-lg border px-2.5 py-2 ${
                        state.resources.minerals >= (nextSector.cost.minerals ?? 0)
                          ? "border-emerald-500/40 bg-emerald-950/30 text-emerald-300"
                          : "border-slate-700 bg-slate-900/60 text-violet-300"
                      }`}
                    >
                      <div className="text-[10px] uppercase opacity-75">Minerals</div>
                      <div className="font-bold">💎 {nextSector.cost.minerals ?? 0}</div>
                    </div>
                    <div
                      className={`rounded-lg border px-2.5 py-2 ${
                        state.resources.credits >= (nextSector.cost.credits ?? 0)
                          ? "border-emerald-500/40 bg-emerald-950/30 text-emerald-300"
                          : "border-slate-700 bg-slate-900/60 text-amber-300"
                      }`}
                    >
                      <div className="text-[10px] uppercase opacity-75">Credits</div>
                      <div className="font-bold">◈ {nextSector.cost.credits ?? 0}</div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!canExpandNow}
                    onClick={() => {
                      onExpand();
                      onClose();
                    }}
                    className="mt-4 min-h-[46px] w-full rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-amber-300 active:scale-[0.98] disabled:bg-slate-800 disabled:text-slate-500"
                  >
                    {canExpandNow ? `Expand to ${nextSector.name}` : "Meet Thresholds to Expand"}
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-4 text-center text-sm font-semibold text-emerald-300">
                  Full 10×10 Abyssal Basin Unlocked!
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
