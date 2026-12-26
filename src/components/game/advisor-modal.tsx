"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { RefreshCw, Sparkles, X } from "lucide-react";
import type { EconomySnapshot, GameSaveState } from "@/lib/game/types";

interface AdvisorModalProps {
  state: GameSaveState;
  economy: EconomySnapshot;
  signedIn: boolean;
  onClose: () => void;
}

export function AdvisorModal({ state, economy, signedIn, onClose }: AdvisorModalProps) {
  const [loading, setLoading] = useState(signedIn);
  const [advice, setAdvice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [scanNonce, setScanNonce] = useState(0);

  const buildSummary = () => {
    const counts: Record<string, number> = {};
    for (const t of state.tiles) {
      if (t.building) {
        counts[t.building.type] = (counts[t.building.type] ?? 0) + 1;
      }
    }
    return [
      `Population: ${Math.floor(state.population)}/${economy.capacity}, Happiness: ${economy.happiness}%`,
      `Sector Tier: ${state.sectorTier}/3, Unlocked Techs: ${state.unlockedTechs.join(", ") || "none"}`,
      `Resources: O2=${Math.round(state.resources.oxygen)} (${economy.rates.oxygen.toFixed(1)}/s), Energy=${Math.round(state.resources.energy)} (${economy.rates.energy.toFixed(1)}/s), Minerals=${Math.round(state.resources.minerals)} (${economy.rates.minerals.toFixed(1)}/s), Credits=${Math.round(state.resources.credits)} (${economy.rates.credits.toFixed(1)}/s)`,
      `Connected facilities: ${economy.connectedCount}, Deficits: O2=${economy.oxygenDeficit}, Energy=${economy.energyDeficit}`,
      `Buildings: ${JSON.stringify(counts)}`,
    ].join(". ");
  };

  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/advisor", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ summary: buildSummary() }),
        });
        const data = (await res.json()) as { ok?: boolean; advice?: string; message?: string };
        if (cancelled) return;
        if (!res.ok || !data.ok || !data.advice) {
          setErrorMsg(data.message || "AI Chief Engineer is unavailable right now.");
          setAdvice(null);
        } else {
          setAdvice(data.advice);
          setErrorMsg(null);
        }
      } catch {
        if (!cancelled) setErrorMsg("Could not reach Chief Engineer.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, scanNonce]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-2 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="animate-sheet-up w-full max-w-md overflow-hidden rounded-2xl border border-cyan-500/30 bg-[#07162b] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-cyan-500/20 px-4 py-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-cyan-400" />
            <h2 className="text-base font-bold text-white">AI Chief Engineer</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close advisor"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-3 p-4">
          {!signedIn ? (
            <div className="rounded-xl border border-cyan-500/25 bg-slate-900/60 p-4 text-center">
              <p className="text-sm text-slate-300">
                Sign in to consult the AI Chief Engineer on your sanctuary&apos;s bottlenecks and next optimal build.
              </p>
              <Link
                href="/auth"
                className="mt-3 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-cyan-500 px-5 text-sm font-bold text-slate-950 transition hover:bg-cyan-400"
              >
                Sign in
              </Link>
            </div>
          ) : loading ? (
            <div className="flex items-center justify-center gap-2 py-6 text-sm text-cyan-200">
              <RefreshCw className="h-4 w-4 animate-spin" /> Analyzing seabed telemetry…
            </div>
          ) : errorMsg ? (
            <div className="rounded-xl border border-amber-500/35 bg-amber-950/25 p-3.5 text-sm text-amber-200">
              {errorMsg}
            </div>
          ) : advice ? (
            <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/25 p-4 text-sm leading-relaxed text-cyan-50">
              {advice}
            </div>
          ) : null}

          {signedIn && !loading && (
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                setErrorMsg(null);
                setScanNonce((n) => n + 1);
              }}
              className="min-h-[44px] w-full rounded-xl border border-cyan-500/30 bg-cyan-500/15 px-4 text-xs font-bold text-cyan-200 transition hover:bg-cyan-500/25 active:scale-[0.98]"
            >
              Re-scan Sanctuary Telemetry
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
