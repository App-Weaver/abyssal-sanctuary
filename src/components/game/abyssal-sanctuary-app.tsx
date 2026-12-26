"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Calendar,
  Cloud,
  Expand,
  FlaskConical,
  Hammer,
  HelpCircle,
  LogIn,
  RotateCcw,
  Search,
  Smile,
  Sparkles,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import {
  BUILDING_DEFS,
  PLACEABLE_BUILDINGS,
  SECTOR_TIERS,
  TECH_TREE,
} from "@/lib/game/config";
import { getLocalDateKey, msUntilNextLocalMidnight } from "@/lib/game/date";
import {
  advanceSimulation,
  canAfford,
  computeEconomy,
  createInitialSaveState,
  demolishBuilding,
  expandSector,
  getBuildingCost,
  getNextMilestoneProgress,
  getRecommendedTile,
  isTileExpanded,
  linkComponentToNode,
  placeBuilding,
  researchTech,
  sanitizeSaveState,
  tileIndex,
  triggerSurge,
  unlinkResourceLink,
  unlockTile,
  upgradeBuilding,
} from "@/lib/game/engine";
import { isInsideCentralDome } from "@/lib/game/hex";
import {
  playBuildSound,
  playDemolishSound,
  playErrorSound,
  playExpandSound,
  playSurgeSound,
  playTechSound,
  playUpgradeSound,
  setAudioMuted,
} from "@/lib/game/sound";
import type {
  GameMode,
  GameSaveState,
  OfflineGainSummary,
  PlaceableBuildingType,
  TechId,
} from "@/lib/game/types";
import { createHubBridge } from "@/lib/hub-bridge";
import { AdvisorModal } from "./advisor-modal";
import { LeaderboardModal } from "./leaderboard-modal";
import { MapDetailCard } from "./map-detail-card";
import { SeabedMap, type MapParticle } from "./seabed-map";
import { TechModal } from "./tech-modal";
import { TutorialOverlay } from "./tutorial-overlay";

const LS_SAVE_KEY = "abyssal_sanctuary_save_v1";
const LS_DAILY_PREFIX = "abyssal_daily_save_v1_";
const LS_GUEST_ID_KEY = "abyssal_guest_id_v1";
const LS_GUEST_NAME_KEY = "abyssal_guest_name_v1";
const LS_MUTE_KEY = "abyssal_muted_v1";
const LS_TUTORIAL_PREFIX = "abyssal_tutorial_done_v1_";

function formatRate(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  return rounded >= 0 ? `+${rounded.toFixed(1)}` : rounded.toFixed(1);
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function getOrCreateGuestId(): string {
  if (typeof window === "undefined") return "guest-ssr";
  const existing = window.localStorage.getItem(LS_GUEST_ID_KEY);
  if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) return existing;
  const created =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  window.localStorage.setItem(LS_GUEST_ID_KEY, created);
  return created;
}

export function AbyssalSanctuaryApp() {
  const [localDateKey, setLocalDateKey] = useState<string>(() => getLocalDateKey());
  const [state, setState] = useState<GameSaveState>(() => createInitialSaveState("sanctuary"));
  const [hydrated, setHydrated] = useState(false);

  const [selectedTool, setSelectedTool] = useState<PlaceableBuildingType | "inspect" | "demolish">(
    "thermal",
  );
  const [selectedTile, setSelectedTile] = useState<{ x: number; y: number } | null>(null);
  const [linkingFromIdx, setLinkingFromIdx] = useState<number | null>(null);
  const [particles, setParticles] = useState<MapParticle[]>([]);
  const [shaking, setShaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [offlineSummary, setOfflineSummary] = useState<OfflineGainSummary | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  // Modals & Interactive Tutorial
  const [techModalTab, setTechModalTab] = useState<"tech" | "expand" | null>(null);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [showAdvisor, setShowAdvisor] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [tutorialRunKey, setTutorialRunKey] = useState(0);

  // Identity & Cloud Sync
  const [signedInUser, setSignedInUser] = useState<{
    id: string;
    email: string;
    displayName: string;
  } | null>(null);
  const [guestId, setGuestId] = useState<string>("guest-init");
  const [guestDisplayName, setGuestDisplayName] = useState<string>("");
  const [cloudStatus, setCloudStatus] = useState<"idle" | "saving" | "saved">("idle");

  const stateRef = useRef<GameSaveState>(state);
  const signedInRef = useRef(signedInUser);
  const bridgeRef = useRef<ReturnType<typeof createHubBridge> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    signedInRef.current = signedInUser;
  }, [signedInUser]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2800);
  }, []);

  const spawnParticle = useCallback((x: number, y: number, color: string, label?: string) => {
    const nowMs = Date.now();
    const id = `${nowMs}-${Math.random().toString(36).slice(2, 7)}`;
    setParticles((prev) => [...prev.slice(-10), { id, x, y, color, label, createdAt: nowMs }]);
    setTimeout(() => {
      setParticles((prev) => prev.filter((p) => p.id !== id));
    }, 950);
  }, []);

  const triggerShake = useCallback(() => {
    setShaking(true);
    setTimeout(() => setShaking(false), 240);
  }, []);

  // Save to localStorage
  const persistLocal = useCallback((save: GameSaveState) => {
    if (typeof window === "undefined") return;
    try {
      const key =
        save.mode === "daily" && save.dailyDateKey
          ? `${LS_DAILY_PREFIX}${save.dailyDateKey}`
          : LS_SAVE_KEY;
      window.localStorage.setItem(key, JSON.stringify(save));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  // Save to Neon Postgres (when signed in and in sanctuary mode)
  const persistCloud = useCallback(async (save: GameSaveState) => {
    if (!signedInRef.current || save.mode !== "sanctuary") return;
    setCloudStatus("saving");
    try {
      const res = await fetch("/api/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ save }),
      });
      if (res.ok) {
        setCloudStatus("saved");
      } else {
        setCloudStatus("idle");
      }
    } catch {
      setCloudStatus("idle");
    }
  }, []);

  // Initial client hydration: localStorage, guest identity, mute pref, profile & cloud save
  useEffect(() => {
    const bridge = createHubBridge();
    bridgeRef.current = bridge;

    let cancelled = false;
    void (async () => {
      const gId = getOrCreateGuestId();
      const savedGuestName = window.localStorage.getItem(LS_GUEST_NAME_KEY) ?? "";
      const savedMute = window.localStorage.getItem(LS_MUTE_KEY) === "1";
      setAudioMuted(savedMute);

      let localSave: GameSaveState | null = null;
      try {
        const raw = window.localStorage.getItem(LS_SAVE_KEY);
        if (raw) {
          localSave = sanitizeSaveState(JSON.parse(raw));
        }
      } catch {
        localSave = null;
      }

      if (!cancelled) {
        setGuestId(gId);
        setGuestDisplayName(savedGuestName);
        setMuted(savedMute);
        if (localSave) {
          const sim = advanceSimulation(localSave, Date.now());
          setState(sim.nextState);
          if (sim.offlineSummary) setOfflineSummary(sim.offlineSummary);
        }
        setHydrated(true);
      }

      const guestTutorialDone =
        window.localStorage.getItem(`${LS_TUTORIAL_PREFIX}guest:${gId}`) === "1";

      let signedInChecked = false;
      let signedInTutorialDone = false;

      try {
        const profRes = await fetch("/api/profile", { cache: "no-store" });
        if (profRes.ok && !cancelled) {
          const profData = (await profRes.json()) as {
            signedIn?: boolean;
            user?: {
              id: string;
              email: string;
              displayName: string;
              tutorialCompleted?: boolean;
            } | null;
          };
          if (profData.signedIn && profData.user && !cancelled) {
            signedInChecked = true;
            setSignedInUser({
              id: profData.user.id,
              email: profData.user.email,
              displayName: profData.user.displayName,
            });
            const localUserDone =
              window.localStorage.getItem(`${LS_TUTORIAL_PREFIX}user:${profData.user.id}`) === "1";
            signedInTutorialDone = Boolean(profData.user.tutorialCompleted) || localUserDone;
            if (signedInTutorialDone) {
              window.localStorage.setItem(`${LS_TUTORIAL_PREFIX}user:${profData.user.id}`, "1");
            }

            const saveRes = await fetch("/api/save", { cache: "no-store" });
            if (saveRes.ok && !cancelled) {
              const saveData = (await saveRes.json()) as { save?: unknown };
              const cloudSave = sanitizeSaveState(saveData.save);
              if (cloudSave) {
                const localPeak = localSave?.peakPopulation ?? 0;
                const localUpdated = localSave?.lastTickAt ?? 0;
                if (cloudSave.lastTickAt >= localUpdated || cloudSave.peakPopulation > localPeak) {
                  const sim = advanceSimulation(cloudSave, Date.now());
                  setState(sim.nextState);
                  if (sim.offlineSummary) setOfflineSummary(sim.offlineSummary);
                }
              }
            }
          }
        }
      } catch {
        // Offline or standalone
      }

      if (!cancelled) {
        const shouldShowTutorial = signedInChecked
          ? !signedInTutorialDone
          : !guestTutorialDone;
        if (shouldShowTutorial) {
          setTutorialRunKey((k) => k + 1);
          setTutorialOpen(true);
        }
      }
    })();

    return () => {
      cancelled = true;
      bridge.destroy();
    };
  }, []);

  // Detect local-midnight rollover (on focus, visibilitychange, and timer)
  useEffect(() => {
    const checkRollover = () => {
      const today = getLocalDateKey();
      setLocalDateKey((prev) => {
        if (prev !== today) {
          if (stateRef.current.mode === "daily") {
            const fresh = createInitialSaveState("daily", today, stateRef.current.meta);
            setState(fresh);
            showToast(`New Daily Seabed (${today}) unlocked!`);
          }
          return today;
        }
        return prev;
      });
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        checkRollover();
        // Immediately catch up simulation on return
        setState((prev) => {
          const sim = advanceSimulation(prev, Date.now());
          if (sim.offlineSummary) setOfflineSummary(sim.offlineSummary);
          return sim.nextState;
        });
      } else {
        persistLocal(stateRef.current);
        void persistCloud(stateRef.current);
      }
    };

    window.addEventListener("focus", checkRollover);
    document.addEventListener("visibilitychange", onVisibility);

    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => {
        checkRollover();
        schedule();
      }, msUntilNextLocalMidnight());
    };
    schedule();

    return () => {
      window.removeEventListener("focus", checkRollover);
      document.removeEventListener("visibilitychange", onVisibility);
      clearTimeout(timer);
    };
  }, [persistLocal, persistCloud, showToast]);

  // Real-time client-side simulation loop (200ms ticks with timestamp delta)
  useEffect(() => {
    if (!hydrated) return;
    const interval = setInterval(() => {
      setState((prev) => {
        const sim = advanceSimulation(prev, Date.now());
        if (sim.newMilestones.length > 0) {
          playTechSound();
          showToast("Milestone unlocked! Bonus Bio-Credits awarded.");
        }
        return sim.nextState;
      });
    }, 200);
    return () => clearInterval(interval);
  }, [hydrated, showToast]);

  // Periodic local + cloud auto-save
  useEffect(() => {
    if (!hydrated) return;
    const localTimer = setInterval(() => persistLocal(stateRef.current), 5000);
    const cloudTimer = setInterval(() => void persistCloud(stateRef.current), 15000);
    return () => {
      clearInterval(localTimer);
      clearInterval(cloudTimer);
    };
  }, [hydrated, persistLocal, persistCloud]);

  const now = state.lastTickAt;
  const economy = useMemo(() => computeEconomy(state, now), [state, now]);
  const nextMilestone = useMemo(() => getNextMilestoneProgress(state), [state]);
  const recommendedTile = useMemo(
    () => getRecommendedTile(state, selectedTool),
    [state, selectedTool],
  );

  const dailyTimeRemainingMs =
    state.mode === "daily" && state.dailyEndsAt
      ? Math.max(0, state.dailyEndsAt - now)
      : null;
  const dailyFinished = state.mode === "daily" && dailyTimeRemainingMs === 0;

  // Report daily sprint completion to Hub Bridge
  const reportedDailyRef = useRef<string | null>(null);
  useEffect(() => {
    if (dailyFinished && state.dailyDateKey && reportedDailyRef.current !== state.dailyDateKey) {
      reportedDailyRef.current = state.dailyDateKey;
      void bridgeRef.current?.reportProgress({
        date: state.dailyDateKey,
        status: "solved",
        summaryNote: `Abyssal Daily: ${Math.floor(state.peakPopulation)} pop`,
        metrics: { score: Math.floor(state.peakPopulation) },
        updatedAt: new Date().toISOString(),
      });
    }
  }, [dailyFinished, state.dailyDateKey, state.peakPopulation]);

  // Check if any tech or sector expansion is affordable for notification dots
  const hasAffordableTech = useMemo(() => {
    return TECH_TREE.some(
      (t) =>
        !state.unlockedTechs.includes(t.id) &&
        t.prerequisites.every((p) => state.unlockedTechs.includes(p)) &&
        canAfford(state.resources, t.cost),
    );
  }, [state.unlockedTechs, state.resources]);

  const canExpandSector = useMemo(() => {
    if (state.sectorTier >= 3) return false;
    const next = SECTOR_TIERS[(state.sectorTier + 1) as 2 | 3];
    return Math.floor(state.population) >= next.minPopulation && canAfford(state.resources, next.cost);
  }, [state.sectorTier, state.population, state.resources]);

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    setAudioMuted(next);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(LS_MUTE_KEY, next ? "1" : "0");
    }
  };

  const handleSwitchMode = (targetMode: GameMode) => {
    if (targetMode === state.mode) return;
    persistLocal(state);
    if (state.mode === "sanctuary") void persistCloud(state);

    setSelectedTile(null);
    if (targetMode === "daily") {
      const today = getLocalDateKey();
      setLocalDateKey(today);
      let loadedDaily: GameSaveState | null = null;
      try {
        const raw = window.localStorage.getItem(`${LS_DAILY_PREFIX}${today}`);
        if (raw) loadedDaily = sanitizeSaveState(JSON.parse(raw));
      } catch {
        loadedDaily = null;
      }
      if (loadedDaily && loadedDaily.dailyDateKey === today) {
        const sim = advanceSimulation(loadedDaily, Date.now());
        setState(sim.nextState);
      } else {
        setState(createInitialSaveState("daily", today, state.meta));
      }
      showToast(`Daily Sprint (${today}) — 3 minutes to max population!`);
    } else {
      let loadedSanctuary: GameSaveState | null = null;
      try {
        const raw = window.localStorage.getItem(LS_SAVE_KEY);
        if (raw) loadedSanctuary = sanitizeSaveState(JSON.parse(raw));
      } catch {
        loadedSanctuary = null;
      }
      if (loadedSanctuary) {
        const sim = advanceSimulation(loadedSanctuary, Date.now());
        setState(sim.nextState);
      } else {
        setState(createInitialSaveState("sanctuary", null, state.meta));
      }
    }
  };

  const handlePlayAgainDaily = () => {
    const today = getLocalDateKey();
    setLocalDateKey(today);
    reportedDailyRef.current = null;
    const fresh = createInitialSaveState("daily", today, state.meta);
    setState(fresh);
    setSelectedTile(null);
    persistLocal(fresh);
    playExpandSound();
  };

  const handleResetSanctuary = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      setTimeout(() => setConfirmReset(false), 3500);
      return;
    }
    setConfirmReset(false);
    const fresh = createInitialSaveState("sanctuary", null, state.meta);
    setState(fresh);
    setSelectedTile(null);
    persistLocal(fresh);
    void persistCloud(fresh);
    playExpandSound();
    showToast("New Abyssal Sanctuary initialized.");
  };

  const handleLinkPair = (componentIdx: number, nodeIdx: number) => {
    if (dailyFinished) return;
    const res = linkComponentToNode(state, componentIdx, nodeIdx, Date.now());
    if (!res.ok) {
      playErrorSound();
      showToast(res.reason);
      return;
    }
    playExpandSound();
    const nx = nodeIdx % state.gridSize;
    const ny = Math.floor(nodeIdx / state.gridSize);
    spawnParticle(nx, ny, "#22d3ee", "⛓ Linked 2.6×!");
    setState(res.state);
    setLinkingFromIdx(null);
    persistLocal(res.state);
    showToast("Umbilical link established — +160% extraction yield!");
  };

  const handleUnlinkTile = (idx: number) => {
    if (dailyFinished) return;
    const res = unlinkResourceLink(state, idx);
    if (!res.ok) {
      playErrorSound();
      showToast(res.reason);
      return;
    }
    playDemolishSound();
    setState(res.state);
    setLinkingFromIdx(null);
    persistLocal(res.state);
    showToast("Umbilical link disconnected.");
  };

  const handlePlaceAt = (x: number, y: number, type: PlaceableBuildingType) => {
    if (dailyFinished) return;
    const tile = state.tiles[tileIndex(x, y)];
    if (!tile) return;
    const res = placeBuilding(state, x, y, type, Date.now());
    if (!res.ok) {
      playErrorSound();
      showToast(res.reason);
      return;
    }
    playBuildSound();
    const def = BUILDING_DEFS[type];
    spawnParticle(
      x,
      y,
      def.accentColor,
      res.linkedNodeCoord ? `${def.shortName} ⛓ 2.6×!` : `+${def.shortName}`,
    );
    if (res.linkedNodeCoord) {
      spawnParticle(
        res.linkedNodeCoord.x,
        res.linkedNodeCoord.y,
        "#22d3ee",
        "Umbilical Linked!",
      );
    }
    if (type === "dome" || type === "arcology") {
      triggerShake();
    }
    setState(res.state);
    setSelectedTile({ x, y });
    setLinkingFromIdx(null);
    persistLocal(res.state);
  };

  const handleTileTap = (x: number, y: number) => {
    if (dailyFinished) return;
    const idx = tileIndex(x, y);

    // If user is in manual umbilical link mode, tapping an external node completes the link
    if (linkingFromIdx !== null) {
      const targetTile = state.tiles[idx];
      if (targetTile && !isInsideCentralDome(x, y) && targetTile.terrain !== "plain") {
        handleLinkPair(linkingFromIdx, idx);
        return;
      }
      setLinkingFromIdx(null);
    }

    if (!isTileExpanded(state, x, y)) {
      setSelectedTile({ x, y });
      return;
    }

    const tile = state.tiles[idx];
    if (!tile) return;

    // Tapping a scarce external resource node always inspects/manages its umbilical link
    if (!isInsideCentralDome(x, y) && tile.terrain !== "plain") {
      setSelectedTile({ x, y });
      return;
    }

    if (selectedTool === "demolish") {
      if (!tile.building) {
        setSelectedTile({ x, y });
        return;
      }
      const res = demolishBuilding(state, x, y);
      if (!res.ok) {
        playErrorSound();
        showToast(res.reason);
        return;
      }
      playDemolishSound();
      spawnParticle(x, y, "#fb7185", "50% Refund");
      setState(res.state);
      setSelectedTile(null);
      persistLocal(res.state);
      return;
    }

    // Tapping an existing building selects it for detailed inspection/upgrade
    if (tile.building) {
      setSelectedTile({ x, y });
      return;
    }

    if (selectedTool === "inspect") {
      setSelectedTile({ x, y });
      return;
    }

    // Place selected building
    handlePlaceAt(x, y, selectedTool);
  };

  const handleUpgradeSelected = () => {
    if (!selectedTile || dailyFinished) return;
    const res = upgradeBuilding(state, selectedTile.x, selectedTile.y);
    if (!res.ok) {
      playErrorSound();
      showToast(res.reason);
      return;
    }
    playUpgradeSound();
    triggerShake();
    spawnParticle(selectedTile.x, selectedTile.y, "#fbbf24", "Tier Up!");
    setState(res.state);
    persistLocal(res.state);
  };

  const handleDemolishSelected = () => {
    if (!selectedTile || dailyFinished) return;
    const res = demolishBuilding(state, selectedTile.x, selectedTile.y);
    if (!res.ok) {
      playErrorSound();
      showToast(res.reason);
      return;
    }
    playDemolishSound();
    spawnParticle(selectedTile.x, selectedTile.y, "#fb7185", "Recycled");
    setState(res.state);
    setSelectedTile(null);
    persistLocal(res.state);
  };

  const handleResearch = (techId: TechId) => {
    const res = researchTech(state, techId);
    if (!res.ok) {
      playErrorSound();
      showToast(res.reason);
      return;
    }
    playTechSound();
    setState(res.state);
    persistLocal(res.state);
    void persistCloud(res.state);
    const tech = TECH_TREE.find((t) => t.id === techId);
    showToast(`Researched ${tech?.name ?? "Technology"}!`);
  };

  const handleUnlockTile = (x: number, y: number) => {
    if (dailyFinished) return;
    const res = unlockTile(state, x, y);
    if (!res.ok) {
      playErrorSound();
      showToast(res.reason);
      return;
    }
    playExpandSound();
    spawnParticle(x, y, "#38bdf8", "Surveyed!");
    setState(res.state);
    setSelectedTile({ x, y });
    persistLocal(res.state);
    void persistCloud(res.state);
  };

  const handleExpandSector = () => {
    const res = expandSector(state);
    if (!res.ok) {
      playErrorSound();
      showToast(res.reason);
      return;
    }
    playExpandSound();
    triggerShake();
    setState(res.state);
    persistLocal(res.state);
    void persistCloud(res.state);
    showToast(`Expanded to ${SECTOR_TIERS[res.state.sectorTier].name}!`);
  };

  const handleSurge = () => {
    if (dailyFinished) return;
    const res = triggerSurge(state, Date.now());
    if (!res.ok) {
      playErrorSound();
      showToast(res.reason);
      return;
    }
    playSurgeSound();
    triggerShake();
    setState(res.state);
    showToast("Overdrive Surge! 2× output (+40% O₂ & ⚡ drain) for 20s.");
  };

  const persistTutorialCompleted = useCallback(() => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(`${LS_TUTORIAL_PREFIX}guest:${guestId}`, "1");
        if (signedInRef.current) {
          window.localStorage.setItem(
            `${LS_TUTORIAL_PREFIX}user:${signedInRef.current.id}`,
            "1",
          );
        }
      } catch {
        // Ignore storage quota errors
      }
    }

    if (signedInRef.current) {
      void fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tutorialCompleted: true }),
      }).catch(() => {
        // Non-blocking sync
      });
    }
  }, [guestId]);

  const handleTutorialFinish = useCallback(() => {
    setTutorialOpen(false);
    persistTutorialCompleted();
    showToast("Guide complete! Tap ? anytime to replay.");
  }, [persistTutorialCompleted, showToast]);

  const handleTutorialSkip = useCallback(() => {
    setTutorialOpen(false);
    persistTutorialCompleted();
  }, [persistTutorialCompleted]);

  const handleStartTutorial = useCallback(() => {
    setTechModalTab(null);
    setShowLeaderboard(false);
    setShowAdvisor(false);
    setTutorialRunKey((k) => k + 1);
    setTutorialOpen(true);
  }, []);

  const inspectedTile = selectedTile
    ? state.tiles[tileIndex(selectedTile.x, selectedTile.y)]
    : null;

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-[#030914] text-slate-100">
      {/* FULL-VIEWPORT INTERACTIVE HEXAGONAL CANVAS */}
      <div className="absolute inset-0 z-0" data-tutorial-target="seabed-map">
        <SeabedMap
          state={state}
          connectedIndices={economy.connectedIndices}
          activeLinks={economy.activeLinks}
          linkedComponentIndices={economy.linkedComponentIndices}
          linkedNodeIndices={economy.linkedNodeIndices}
          linkingFromIdx={linkingFromIdx}
          selectedTool={selectedTool}
          selectedTile={selectedTile}
          recommendedTile={recommendedTile}
          particles={particles}
          shaking={shaking}
          surgeActive={economy.surgeActive}
          onTileTap={handleTileTap}
        />
      </div>

      {/* FLOATING FROSTED GLASS DIEGETIC TOP HUD */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-30 px-2 pt-2 sm:px-4 sm:pt-3">
        <div className="pointer-events-auto mx-auto flex max-w-3xl flex-col gap-1.5 rounded-2xl border border-cyan-300/20 bg-[#051428]/68 px-2.5 py-2 shadow-[0_12px_36px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(186,230,253,0.16)] backdrop-blur-xl sm:px-3.5">
          {/* Row 1: Brand + Mode + Pop + Controls */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/20 ring-1 ring-cyan-400/40">
                <span className="text-sm font-black text-cyan-300">AS</span>
              </div>
              <div
                data-tutorial-target="mode-switcher"
                className="flex rounded-xl border border-slate-800 bg-[#040c18] p-0.5 text-[11px] font-semibold"
              >
                <button
                  type="button"
                  onClick={() => handleSwitchMode("sanctuary")}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    state.mode === "sanctuary"
                      ? "bg-cyan-500/25 text-cyan-200"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  Sanctuary
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchMode("daily")}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 transition ${
                    state.mode === "daily"
                      ? "bg-amber-500/25 text-amber-200"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Calendar className="h-3 w-3" />
                  Daily
                  {dailyTimeRemainingMs !== null && (
                    <span className="font-mono text-amber-300">
                      {formatCountdown(dailyTimeRemainingMs)}
                    </span>
                  )}
                </button>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Population & Happiness pill */}
              <div
                data-tutorial-target="population-pill"
                className="flex items-center gap-2 rounded-xl border border-cyan-500/25 bg-cyan-950/35 px-2.5 py-1 text-xs"
              >
                <span className="inline-flex items-center gap-1 font-bold text-cyan-200">
                  <Users className="h-3.5 w-3.5 text-cyan-400" />
                  {Math.floor(state.population)}
                  <span className="font-normal text-slate-400">/{economy.capacity}</span>
                </span>
                <span className="inline-flex items-center gap-0.5 font-semibold text-emerald-300">
                  <Smile className="h-3.5 w-3.5" />
                  {economy.happiness}%
                </span>
              </div>

              {/* Tutorial Guide */}
              <button
                type="button"
                onClick={handleStartTutorial}
                aria-label="Open interactive tutorial"
                title="Interactive tutorial"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 bg-slate-900/70 text-cyan-300 transition hover:border-cyan-500/50 hover:text-cyan-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                <HelpCircle className="h-4 w-4" />
              </button>

              {/* Mute */}
              <button
                type="button"
                onClick={handleToggleMute}
                aria-label={muted ? "Unmute sound" : "Mute sound"}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 bg-slate-900/70 text-slate-300 transition hover:text-white"
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>

              {/* Reset (Sanctuary) */}
              {state.mode === "sanctuary" && (
                <button
                  type="button"
                  onClick={handleResetSanctuary}
                  title="Start a new sanctuary"
                  className={`flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition ${
                    confirmReset
                      ? "border-rose-400 bg-rose-500/25 text-rose-200"
                      : "border-slate-800 bg-slate-900/70 text-slate-400 hover:text-white"
                  }`}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {confirmReset && <span>Confirm?</span>}
                </button>
              )}

              {/* Auth / Cloud indicator */}
              {signedInUser ? (
                <button
                  type="button"
                  onClick={() => setShowLeaderboard(true)}
                  title={`Signed in as ${signedInUser.displayName}`}
                  className="hidden h-8 items-center gap-1 rounded-lg border border-cyan-500/30 bg-cyan-950/40 px-2 text-[11px] font-semibold text-cyan-200 sm:inline-flex"
                >
                  <Cloud className="h-3.5 w-3.5 text-cyan-400" />
                  <span className="max-w-[90px] truncate">{signedInUser.displayName}</span>
                  {cloudStatus === "saving" && <span className="text-cyan-400">·</span>}
                </button>
              ) : (
                <Link
                  href="/auth"
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-cyan-500/30 bg-cyan-500/15 px-2 text-[11px] font-semibold text-cyan-200 transition hover:bg-cyan-500/25"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Sign in</span>
                </Link>
              )}
            </div>
          </div>

          {/* Row 2: 4 Core Resource Pills */}
          <div
            data-tutorial-target="resource-bar"
            className="grid grid-cols-4 gap-1.5 text-xs"
          >
            <div
              className={`rounded-xl border px-2 py-1 ${
                economy.oxygenDeficit
                  ? "animate-pulse border-rose-500 bg-rose-950/50"
                  : "border-emerald-500/25 bg-emerald-950/25"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-emerald-300">O₂</span>
                <span
                  className={`font-mono text-[10px] ${
                    economy.rates.oxygen >= 0 ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {formatRate(economy.rates.oxygen)}/s
                </span>
              </div>
              <div className="font-mono text-sm font-bold text-white">
                {Math.floor(state.resources.oxygen)}
              </div>
            </div>

            <div
              className={`rounded-xl border px-2 py-1 ${
                economy.energyDeficit
                  ? "animate-pulse border-rose-500 bg-rose-950/50"
                  : "border-orange-500/25 bg-orange-950/25"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-orange-300">⚡</span>
                <span
                  className={`font-mono text-[10px] ${
                    economy.rates.energy >= 0 ? "text-orange-300" : "text-rose-400"
                  }`}
                >
                  {formatRate(economy.rates.energy)}/s
                </span>
              </div>
              <div className="font-mono text-sm font-bold text-white">
                {Math.floor(state.resources.energy)}
              </div>
            </div>

            <div className="rounded-xl border border-violet-500/25 bg-violet-950/25 px-2 py-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-violet-300">💎</span>
                <span
                  className={`font-mono text-[10px] ${
                    economy.rates.minerals >= 0 ? "text-violet-300" : "text-rose-400"
                  }`}
                >
                  {formatRate(economy.rates.minerals)}/s
                </span>
              </div>
              <div className="font-mono text-sm font-bold text-white">
                {Math.floor(state.resources.minerals)}
              </div>
            </div>

            <div className="rounded-xl border border-amber-500/25 bg-amber-950/25 px-2 py-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-amber-300">◈</span>
                <span
                  className={`font-mono text-[10px] ${
                    economy.rates.credits >= 0 ? "text-amber-300" : "text-rose-400"
                  }`}
                >
                  {formatRate(economy.rates.credits)}/s
                </span>
              </div>
              <div className="font-mono text-sm font-bold text-white">
                {Math.floor(state.resources.credits)}
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* FLOATING STATUS / EVENT / TOAST BANNERS */}
      <div className="pointer-events-none absolute inset-x-0 top-[116px] z-20 flex flex-col items-center gap-1.5 px-3">
        {/* Readable Deficit Alert / Active Event Pill */}
        {(economy.oxygenDeficit || economy.energyDeficit) && !dailyFinished && (
          <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-rose-400/70 bg-rose-950/90 px-3 py-1 text-xs font-semibold text-rose-100 shadow-lg backdrop-blur-md">
            <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
            <span>
              {economy.oxygenDeficit ? "Oxygen depleted!" : "Thermal Energy depleted!"}
            </span>
            <button
              type="button"
              onClick={() => setSelectedTool(economy.oxygenDeficit ? "farm" : "thermal")}
              className="rounded-full bg-rose-400 px-2.5 py-0.5 text-[11px] font-bold text-slate-950"
            >
              Build {economy.oxygenDeficit ? "Bio-Farm" : "Thermal"}
            </button>
          </div>
        )}

        {state.activeEvent && state.activeEvent.expiresAt > now && !economy.oxygenDeficit && !economy.energyDeficit && (
          <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-cyan-400/40 bg-cyan-950/85 px-3 py-1 text-[11px] font-semibold text-cyan-100 shadow backdrop-blur-md">
            <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
            <span>
              {state.activeEvent.title}: {state.activeEvent.description}
            </span>
          </div>
        )}

        {/* Offline Progression Toast (tap to dismiss) */}
        {offlineSummary && (
          <button
            type="button"
            onClick={() => setOfflineSummary(null)}
            className="animate-notice-in pointer-events-auto flex items-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-950/90 px-3 py-1.5 text-xs text-emerald-100 shadow-lg backdrop-blur-md"
          >
            <span>
              Offline {Math.round(offlineSummary.elapsedSeconds / 60)}m: +
              {offlineSummary.gainedPopulation} pop, +{offlineSummary.gainedResources.minerals}💎, +
              {offlineSummary.gainedResources.credits}◈
            </span>
            <span className="text-[10px] text-emerald-300 underline">Dismiss</span>
          </button>
        )}

        {/* Manual Umbilical Link Mode Banner */}
        {linkingFromIdx !== null && (
          <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-cyan-300/60 bg-cyan-950/90 px-3.5 py-1 text-xs font-semibold text-cyan-100 shadow-lg backdrop-blur-xl">
            <span>Tap a highlighted external resource node to establish umbilical link</span>
            <button
              type="button"
              onClick={() => setLinkingFromIdx(null)}
              className="rounded-full bg-cyan-400/20 px-2 py-0.5 text-[10px] font-bold text-cyan-200 hover:bg-cyan-400/35"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Transient Action Toast */}
        {toast && (
          <div className="animate-notice-in rounded-full border border-cyan-400/40 bg-[#071a33]/92 px-3.5 py-1.5 text-xs font-semibold text-cyan-100 shadow-xl backdrop-blur-md">
            {toast}
          </div>
        )}
      </div>

      {/* Daily Sprint Completion Overlay (1-tap Play Again + Closest Milestone) */}
      {dailyFinished && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
          <div className="animate-sheet-up w-full max-w-sm rounded-2xl border border-amber-400/50 bg-[#07162b] p-5 text-center shadow-2xl">
            <div className="text-xs font-bold tracking-wider text-amber-300 uppercase">
              Daily Seabed Complete · {state.dailyDateKey}
            </div>
            <div className="mt-2 font-mono text-4xl font-black text-cyan-300">
              {Math.floor(state.peakPopulation)}
            </div>
            <div className="text-xs text-slate-300">
              Peak Sanctuary Citizens · {economy.happiness}% Joy · Sector {state.sectorTier}
            </div>

            {nextMilestone && (
              <div className="mt-4 rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-left">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-300">
                  <span>Next Milestone: {nextMilestone.title}</span>
                  <span className="text-cyan-300">{nextMilestone.pct}%</span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400"
                    style={{ width: `${nextMilestone.pct}%` }}
                  />
                </div>
              </div>
            )}

            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setShowLeaderboard(true)}
                className="min-h-[46px] w-full rounded-xl bg-amber-400 px-4 text-sm font-bold text-slate-950 transition hover:bg-amber-300 active:scale-[0.98]"
              >
                Post Score to Daily Leaderboard
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handlePlayAgainDaily}
                  className="min-h-[44px] rounded-xl bg-cyan-500 px-3 text-xs font-bold text-slate-950 transition hover:bg-cyan-400 active:scale-[0.98]"
                >
                  Play Again
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchMode("sanctuary")}
                  className="min-h-[44px] rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-slate-200 transition hover:bg-slate-800"
                >
                  Main Sanctuary
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* FLOATING FROSTED GLASS DIEGETIC BOTTOM THUMB-ZONE HUD */}
      <footer className="pointer-events-none absolute inset-x-0 bottom-0 z-30 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-4 sm:pb-3">
        <div className="pointer-events-auto mx-auto flex max-w-3xl flex-col gap-1.5 rounded-2xl border border-cyan-300/20 bg-[#051428]/70 p-2 shadow-[0_14px_40px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(186,230,253,0.16)] backdrop-blur-xl sm:p-2.5">
          {/* Context Strip: Selected Building / Resource Node Inspector OR Next Milestone Momentum */}
          {inspectedTile ? (
            <MapDetailCard
              tile={inspectedTile}
              state={state}
              economy={economy}
              disabled={dailyFinished}
              linkingFromIdx={linkingFromIdx}
              onQuickBuild={handlePlaceAt}
              onUnlockTile={handleUnlockTile}
              onStartLinkMode={(compIdx) =>
                setLinkingFromIdx((prev) => (prev === compIdx ? null : compIdx))
              }
              onLinkPair={handleLinkPair}
              onUnlinkTile={handleUnlinkTile}
              onUpgrade={handleUpgradeSelected}
              onDemolish={handleDemolishSelected}
              onOpenExpand={() => setTechModalTab("expand")}
              onDismiss={() => {
                setSelectedTile(null);
                setLinkingFromIdx(null);
              }}
            />
          ) : nextMilestone ? (
            <div className="flex items-center gap-3 rounded-xl border border-slate-800/90 bg-[#081930] px-3 py-1.5 text-[11px]">
              <span className="shrink-0 font-semibold text-cyan-300">
                Goal: {nextMilestone.title}
              </span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-300"
                  style={{ width: `${Math.max(4, nextMilestone.pct)}%` }}
                />
              </div>
              <span className="shrink-0 font-mono text-amber-300">
                +{nextMilestone.rewardCredits}◈
              </span>
            </div>
          ) : null}

          {/* Horizontal Scrollable Build Palette (>=44x44px touch targets) */}
          <div
            data-tutorial-target="build-palette"
            className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5"
          >
            {PLACEABLE_BUILDINGS.map((bType) => {
              const def = BUILDING_DEFS[bType];
              const lockedByTech =
                def.requiredTech !== undefined && !state.unlockedTechs.includes(def.requiredTech);
              const cost = getBuildingCost(bType, state.unlockedTechs);
              const affordable = !lockedByTech && canAfford(state.resources, cost);
              const active = selectedTool === bType;

              return (
                <button
                  key={bType}
                  type="button"
                  onClick={() => {
                    if (lockedByTech) {
                      setTechModalTab("tech");
                    } else {
                      setSelectedTool(bType);
                    }
                  }}
                  className={`flex min-h-[50px] min-w-[76px] shrink-0 flex-col items-start justify-between rounded-xl border px-2.5 py-1.5 text-left transition active:scale-95 ${
                    active
                      ? "border-cyan-400 bg-cyan-500/20 shadow-sm shadow-cyan-500/20"
                      : lockedByTech
                        ? "border-slate-800 bg-slate-900/40 opacity-60"
                        : affordable
                          ? "border-slate-700/80 bg-slate-900/70 hover:border-slate-500"
                          : "border-slate-800/80 bg-slate-900/40 opacity-75"
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: def.accentColor }}
                    />
                    <span className="truncate text-[11px] font-bold text-white">
                      {def.shortName}
                    </span>
                  </div>
                  {lockedByTech ? (
                    <span className="text-[10px] font-medium text-cyan-400">Tech Lock</span>
                  ) : (
                    <div className="flex items-center gap-1.5 font-mono text-[10px]">
                      <span className="text-violet-300">💎{cost.minerals ?? 0}</span>
                      <span className="text-amber-300">◈{cost.credits ?? 0}</span>
                    </div>
                  )}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setSelectedTool("inspect")}
              className={`flex min-h-[50px] min-w-[54px] shrink-0 flex-col items-center justify-center rounded-xl border px-2 transition active:scale-95 ${
                selectedTool === "inspect"
                  ? "border-cyan-400 bg-cyan-500/20 text-cyan-200"
                  : "border-slate-800 bg-slate-900/60 text-slate-400"
              }`}
            >
              <Search className="h-4 w-4" />
              <span className="mt-0.5 text-[10px] font-semibold">Info</span>
            </button>

            <button
              type="button"
              onClick={() => setSelectedTool("demolish")}
              className={`flex min-h-[50px] min-w-[54px] shrink-0 flex-col items-center justify-center rounded-xl border px-2 transition active:scale-95 ${
                selectedTool === "demolish"
                  ? "border-rose-400 bg-rose-500/20 text-rose-200"
                  : "border-slate-800 bg-slate-900/60 text-slate-400"
              }`}
            >
              <Hammer className="h-4 w-4" />
              <span className="mt-0.5 text-[10px] font-semibold">Clear</span>
            </button>
          </div>

          {/* Primary Action Bar (Surge, Expand, Tech, Ranks, AI Advisor) */}
          <div data-tutorial-target="action-bar" className="grid grid-cols-5 gap-1.5">
            <button
              type="button"
              onClick={handleSurge}
              disabled={economy.surgeActive || economy.surgeCooldownMs > 0 || dailyFinished}
              className={`flex min-h-[44px] items-center justify-center gap-1 rounded-xl border text-xs font-bold transition active:scale-95 ${
                economy.surgeActive
                  ? "border-amber-400 bg-amber-400/25 text-amber-200"
                  : economy.surgeCooldownMs > 0
                    ? "border-slate-800 bg-slate-900/50 text-slate-500"
                    : "border-amber-400/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
              }`}
            >
              <Zap className="h-4 w-4 shrink-0" />
              <span className="truncate">
                {economy.surgeActive
                  ? `${Math.ceil(economy.surgeRemainingMs / 1000)}s`
                  : economy.surgeCooldownMs > 0
                    ? `${Math.ceil(economy.surgeCooldownMs / 1000)}s`
                    : "Surge"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setTechModalTab("expand")}
              className={`relative flex min-h-[44px] items-center justify-center gap-1 rounded-xl border text-xs font-bold transition active:scale-95 ${
                canExpandSector
                  ? "border-amber-400 bg-amber-400/20 text-amber-100"
                  : "border-slate-700/80 bg-slate-900/70 text-slate-200 hover:border-slate-500"
              }`}
            >
              <Expand className="h-4 w-4 shrink-0" />
              <span className="truncate">Expand</span>
              {canExpandSector && (
                <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-400" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setTechModalTab("tech")}
              className={`relative flex min-h-[44px] items-center justify-center gap-1 rounded-xl border text-xs font-bold transition active:scale-95 ${
                hasAffordableTech
                  ? "border-cyan-400 bg-cyan-500/20 text-cyan-100"
                  : "border-slate-700/80 bg-slate-900/70 text-slate-200 hover:border-slate-500"
              }`}
            >
              <FlaskConical className="h-4 w-4 shrink-0" />
              <span className="truncate">Tech</span>
              {hasAffordableTech && (
                <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-cyan-400" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowLeaderboard(true)}
              className="flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-slate-700/80 bg-slate-900/70 text-xs font-bold text-slate-200 transition hover:border-slate-500 active:scale-95"
            >
              <Trophy className="h-4 w-4 shrink-0 text-amber-400" />
              <span className="truncate">Ranks</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAdvisor(true)}
              className="flex min-h-[44px] items-center justify-center gap-1 rounded-xl border border-cyan-500/35 bg-cyan-950/50 text-xs font-bold text-cyan-200 transition hover:bg-cyan-900/50 active:scale-95"
            >
              <Sparkles className="h-4 w-4 shrink-0 text-cyan-400" />
              <span className="truncate">AI</span>
            </button>
          </div>
        </div>
      </footer>

      {/* MODALS */}
      {techModalTab && (
        <TechModal
          state={state}
          initialTab={techModalTab}
          onResearch={handleResearch}
          onExpand={handleExpandSector}
          onClose={() => setTechModalTab(null)}
        />
      )}

      {showLeaderboard && (
        <LeaderboardModal
          initialMode={state.mode}
          localDateKey={localDateKey}
          currentPopulation={state.population}
          peakPopulation={state.peakPopulation}
          sectorTier={state.sectorTier}
          happiness={economy.happiness}
          techCount={state.unlockedTechs.length}
          signedInUser={signedInUser}
          guestId={guestId}
          guestDisplayName={guestDisplayName}
          onGuestNameChange={(name) => {
            setGuestDisplayName(name);
            if (typeof window !== "undefined") {
              window.localStorage.setItem(LS_GUEST_NAME_KEY, name);
            }
          }}
          onSignedInNameChange={(name) => {
            setSignedInUser((prev) => (prev ? { ...prev, displayName: name } : prev));
          }}
          onClose={() => setShowLeaderboard(false)}
        />
      )}

      {showAdvisor && (
        <AdvisorModal
          state={state}
          economy={economy}
          signedIn={Boolean(signedInUser)}
          onClose={() => setShowAdvisor(false)}
        />
      )}

      {/* INTERACTIVE STEP-BY-STEP TUTORIAL OVERLAY */}
      {tutorialOpen && !techModalTab && !showLeaderboard && !showAdvisor && !dailyFinished && (
        <TutorialOverlay
          key={tutorialRunKey}
          open={tutorialOpen}
          onFinish={handleTutorialFinish}
          onSkip={handleTutorialSkip}
        />
      )}
    </div>
  );
}
