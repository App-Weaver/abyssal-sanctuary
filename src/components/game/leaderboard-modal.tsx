"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Calendar, Check, Crown, LogIn, RefreshCw, Trophy, User, X } from "lucide-react";
import { SignOutButton } from "@/components/sign-out-button";
import type { GameMode, LeaderboardEntry } from "@/lib/game/types";

interface LeaderboardModalProps {
  initialMode: GameMode;
  localDateKey: string;
  currentPopulation: number;
  peakPopulation: number;
  sectorTier: number;
  happiness: number;
  techCount: number;
  signedInUser: { id: string; email: string; displayName: string } | null;
  guestId: string;
  guestDisplayName: string;
  onGuestNameChange: (name: string) => void;
  onSignedInNameChange: (name: string) => void;
  onClose: () => void;
}

export function LeaderboardModal({
  initialMode,
  localDateKey,
  currentPopulation,
  peakPopulation,
  sectorTier,
  happiness,
  techCount,
  signedInUser,
  guestId,
  guestDisplayName,
  onGuestNameChange,
  onSignedInNameChange,
  onClose,
}: LeaderboardModalProps) {
  const [tab, setTab] = useState<GameMode>(initialMode);
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [nameInput, setNameInput] = useState(
    signedInUser ? signedInUser.displayName : guestDisplayName,
  );
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const myPlayerKey = signedInUser ? `user:${signedInUser.id}` : `guest:${guestId}`;

  const [refreshNonce, setRefreshNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const qs =
          tab === "daily"
            ? `mode=daily&dateKey=${encodeURIComponent(localDateKey)}`
            : "mode=sanctuary";
        const res = await fetch(`/api/leaderboard?${qs}`, { cache: "no-store" });
        if (!res.ok) throw new Error("Could not load rankings.");
        const data = (await res.json()) as {
          entries?: LeaderboardEntry[];
          configured?: boolean;
        };
        if (cancelled) return;
        setEntries(Array.isArray(data.entries) ? data.entries : []);
        setConfigured(data.configured !== false);
        setErrorMsg(null);
      } catch {
        if (!cancelled) setErrorMsg("Unable to reach leaderboard right now.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, localDateKey, refreshNonce]);

  const fetchBoard = useCallback(() => {
    setLoading(true);
    setErrorMsg(null);
    setRefreshNonce((n) => n + 1);
  }, []);

  async function handleSubmitScore(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    const trimmed = nameInput.trim();
    if (trimmed.length < 1 || trimmed.length > 24) {
      setErrorMsg("Display name must be 1–24 characters.");
      return;
    }

    setSubmitting(true);
    try {
      if (signedInUser && trimmed !== signedInUser.displayName) {
        const profRes = await fetch("/api/profile", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ displayName: trimmed }),
        });
        if (profRes.ok) {
          onSignedInNameChange(trimmed);
        }
      } else if (!signedInUser) {
        onGuestNameChange(trimmed);
      }

      const scoreToSubmit = Math.max(Math.floor(currentPopulation), Math.floor(peakPopulation));
      const res = await fetch("/api/leaderboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: tab,
          dateKey: tab === "daily" ? localDateKey : "",
          displayName: trimmed,
          guestId: signedInUser ? undefined : guestId,
          population: scoreToSubmit,
          sectorTier,
          happiness,
          techCount,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || "Could not submit score.");
      } else {
        setStatusMsg(`Posted ${scoreToSubmit} citizens as ${trimmed}!`);
        fetchBoard();
      }
    } catch {
      setErrorMsg("Network error submitting score.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-2 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="animate-sheet-up flex max-h-[86dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-cyan-500/30 bg-[#07162b] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-cyan-500/20 px-4 py-3">
          <div className="flex items-center gap-2">
            <Trophy className="h-5 w-5 text-amber-400" />
            <h2 className="text-base font-bold text-white">Global Leaderboard</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close leaderboard"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex gap-2 border-b border-slate-800/80 px-4 py-2.5">
          <button
            type="button"
            onClick={() => setTab("sanctuary")}
            className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition ${
              tab === "sanctuary"
                ? "bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/40"
                : "bg-slate-900/60 text-slate-400 hover:text-slate-200"
            }`}
          >
            <Crown className="h-4 w-4" />
            All-Time Sanctuary
          </button>
          <button
            type="button"
            onClick={() => setTab("daily")}
            className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition ${
              tab === "daily"
                ? "bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/40"
                : "bg-slate-900/60 text-slate-400 hover:text-slate-200"
            }`}
          >
            <Calendar className="h-4 w-4" />
            Daily ({localDateKey})
          </button>
        </div>

        {/* Display Name & Score Submission */}
        <form
          onSubmit={(e) => void handleSubmitScore(e)}
          className="border-b border-slate-800/80 bg-slate-900/50 px-4 py-3"
        >
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <User className="h-3.5 w-3.5 text-cyan-400" />
              {signedInUser ? "Signed-in Display Name" : "Guest Display Name (no login needed)"}
            </span>
            <span className="font-semibold text-cyan-300">
              Peak: {Math.floor(peakPopulation)} pop
            </span>
          </div>
          <div className="mt-2 flex gap-2">
            <input
              type="text"
              maxLength={24}
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Enter display name…"
              aria-label="Display name"
              className="min-h-[44px] flex-1 rounded-xl border border-slate-700 bg-[#040c18] px-3 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={submitting || !configured}
              className="min-h-[44px] shrink-0 rounded-xl bg-cyan-500 px-4 text-xs font-bold text-slate-950 transition hover:bg-cyan-400 active:scale-95 disabled:opacity-50"
            >
              {submitting ? "Saving…" : signedInUser ? "Save & Post" : "Post Score"}
            </button>
          </div>
          {statusMsg && (
            <p className="mt-1.5 flex items-center gap-1 text-xs text-emerald-400">
              <Check className="h-3.5 w-3.5" /> {statusMsg}
            </p>
          )}
          {errorMsg && <p className="mt-1.5 text-xs text-rose-400">{errorMsg}</p>}
          {!configured && (
            <p className="mt-1.5 text-xs text-amber-300">
              Configure DATABASE_URL to enable persistent global rankings.
            </p>
          )}
        </form>

        {/* Rankings List */}
        <div className="flex-1 overflow-y-auto px-4 py-3">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-400">
              <RefreshCw className="h-4 w-4 animate-spin" /> Loading rankings…
            </div>
          ) : entries.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-6 text-center text-xs text-slate-400">
              No sanctuaries ranked here yet. Post your score above to claim #1!
            </div>
          ) : (
            <ol className="space-y-2">
              {entries.map((entry, idx) => {
                const isMe = entry.playerKey === myPlayerKey;
                return (
                  <li
                    key={entry.id}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-sm ${
                      isMe
                        ? "border-cyan-400/60 bg-cyan-950/40"
                        : "border-slate-800/90 bg-slate-900/40"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                          idx === 0
                            ? "bg-amber-400 text-slate-950"
                            : idx === 1
                              ? "bg-slate-300 text-slate-950"
                              : idx === 2
                                ? "bg-amber-700 text-amber-100"
                                : "bg-slate-800 text-slate-300"
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 truncate font-semibold text-white">
                          <span className="truncate">{entry.displayName}</span>
                          {isMe && (
                            <span className="rounded bg-cyan-500/25 px-1.5 py-0.5 text-[10px] font-bold text-cyan-200">
                              YOU
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Sector {entry.sectorTier} · {entry.happiness}% Joy · {entry.techCount} Techs
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-mono text-sm font-bold text-cyan-300">
                        {entry.population.toLocaleString()}
                      </div>
                      <div className="text-[10px] text-slate-500">citizens</div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        {/* Account footer */}
        <div className="flex items-center justify-between border-t border-slate-800/80 bg-[#051020] px-4 py-2.5 text-xs">
          {signedInUser ? (
            <>
              <span className="truncate text-slate-400">
                Cloud save active · {signedInUser.email}
              </span>
              <SignOutButton className="min-h-[36px] rounded-lg border border-slate-700 px-3 py-1 font-semibold text-slate-200 transition hover:bg-slate-800" />
            </>
          ) : (
            <>
              <span className="text-slate-400">Sign in for cloud save sync across devices</span>
              <Link
                href="/auth"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-cyan-500/20 px-3 py-1 font-semibold text-cyan-200 ring-1 ring-cyan-400/40 transition hover:bg-cyan-500/30"
              >
                <LogIn className="h-3.5 w-3.5" /> Sign in
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
