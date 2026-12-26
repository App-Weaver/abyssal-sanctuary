"use client";

import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Check, Compass, X } from "lucide-react";

export interface TutorialStep {
  id: string;
  target: string;
  title: string;
  description: string;
  tip: string;
  placement: "top" | "bottom" | "center";
  spotlightMode?: "element" | "center-box";
  padding?: number;
}

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: "seabed-map",
    target: "seabed-map",
    title: "Explore the Hexagonal Seabed",
    description:
      "Drag to pan and pinch or scroll to zoom across your ocean-floor territory. Tap any unlocked hex to construct a building or inspect its live yields.",
    tip: "Match structures to glowing Vents, Mineral Ridges, and Kelp Trenches for 2× output.",
    placement: "bottom",
    spotlightMode: "center-box",
    padding: 8,
  },
  {
    id: "resource-bar",
    target: "resource-bar",
    title: "Monitor Life Support & Resources",
    description:
      "Track Oxygen (O₂), Thermal Energy (⚡), Minerals (💎), and Bio-Credits (◈) with live per-second rates.",
    tip: "Keep Oxygen and Thermal Energy positive so your sanctuary population grows steadily.",
    placement: "bottom",
    padding: 6,
  },
  {
    id: "build-palette",
    target: "build-palette",
    title: "Choose Structures & Tools",
    description:
      "Select Habitat Domes, Thermal Plants, Harvesters, Bio-Farms, or Pipelines from the thumb dock, then tap an unlocked hex to build.",
    tip: "Connect buildings with Pipelines to your Command Hub for +25% network synergy.",
    placement: "top",
    padding: 6,
  },
  {
    id: "action-bar",
    target: "action-bar",
    title: "Surge, Expand, Research & AI",
    description:
      "Trigger Overdrive Surge for a 20-second 2× production boost, unlock outer seabed sectors, research Tech Tree upgrades, check Ranks, or ask the AI Engineer.",
    tip: "Glowing dots on Expand or Tech alert you whenever an upgrade is ready.",
    placement: "top",
    padding: 6,
  },
  {
    id: "mode-switcher",
    target: "mode-switcher",
    title: "Sanctuary & Daily Challenge",
    description:
      "Grow your persistent city in Sanctuary mode, or test your strategy in the seeded 5-minute Daily Seabed challenge that resets at local midnight.",
    tip: "Both modes have their own global leaderboard—guests and signed-in players welcome.",
    placement: "bottom",
    padding: 6,
  },
  {
    id: "population-pill",
    target: "population-pill",
    title: "Grow Population & Happiness",
    description:
      "Your peak population determines your rank. Build Domes for capacity and Plazas or Spires to raise citizen joy.",
    tip: "You can replay this guide anytime using the Help (?) button in the top bar.",
    placement: "bottom",
    padding: 6,
  },
];

interface SpotlightRect {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
}

interface TutorialOverlayProps {
  open: boolean;
  onFinish: () => void;
  onSkip: () => void;
}

function measureTarget(step: TutorialStep): SpotlightRect | null {
  if (typeof window === "undefined") return null;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  if (step.spotlightMode === "center-box") {
    const boxW = Math.min(320, Math.max(190, vw * 0.62));
    const boxH = Math.min(230, Math.max(150, vh * 0.3));
    const topSafe = 128;
    const bottomSafe = 188;
    const availH = Math.max(120, vh - topSafe - bottomSafe);
    const actualH = Math.min(boxH, availH - 16);
    const y = topSafe + Math.max(8, (availH - actualH) / 2);
    return {
      x: (vw - boxW) / 2,
      y,
      width: boxW,
      height: actualH,
      radius: 20,
    };
  }

  const el = document.querySelector<HTMLElement>(`[data-tutorial-target="${step.target}"]`);
  if (!el) return null;

  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;

  const pad = step.padding ?? 6;
  const x = Math.max(4, rect.left - pad);
  const y = Math.max(4, rect.top - pad);
  const width = Math.min(vw - x - 4, rect.width + pad * 2);
  const height = Math.min(vh - y - 4, rect.height + pad * 2);

  return { x, y, width, height, radius: 14 };
}

export function TutorialOverlay({ open, onFinish, onSkip }: TutorialOverlayProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState<SpotlightRect | null>(null);
  const [viewport, setViewport] = useState({ width: 1024, height: 768 });

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const primaryBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const maskId = useId();

  const step = TUTORIAL_STEPS[stepIndex] ?? TUTORIAL_STEPS[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === TUTORIAL_STEPS.length - 1;

  const updateMeasurement = useCallback(() => {
    if (!open) return;
    setViewport({ width: window.innerWidth, height: window.innerHeight });
    setRect(measureTarget(TUTORIAL_STEPS[stepIndex] ?? TUTORIAL_STEPS[0]));
  }, [open, stepIndex]);

  // Measure target element synchronously on step/open changes and on resize/scroll
  useLayoutEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(updateMeasurement);
    window.addEventListener("resize", updateMeasurement);
    window.addEventListener("scroll", updateMeasurement, true);

    const targetEl = document.querySelector<HTMLElement>(
      `[data-tutorial-target="${step.target}"]`,
    );
    let ro: ResizeObserver | null = null;
    if (targetEl && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => updateMeasurement());
      ro.observe(targetEl);
    }

    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", updateMeasurement);
      window.removeEventListener("scroll", updateMeasurement, true);
      ro?.disconnect();
    };
  }, [open, step.target, updateMeasurement]);

  // Focus management: save previous focus on open, focus primary control, restore on close
  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const raf = window.requestAnimationFrame(() => {
      primaryBtnRef.current?.focus();
    });

    return () => {
      window.cancelAnimationFrame(raf);
      previousFocusRef.current?.focus();
    };
  }, [open]);

  // Keyboard navigation & focus trap (WCAG 2.1 AA dialog compliance)
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onSkip();
        return;
      }

      if (e.key === "ArrowRight") {
        e.preventDefault();
        setStepIndex((prev) => Math.min(TUTORIAL_STEPS.length - 1, prev + 1));
        return;
      }

      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setStepIndex((prev) => Math.max(0, prev - 1));
        return;
      }

      if (e.key === "Tab" && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) return;
        const firstEl = focusable[0];
        const lastEl = focusable[focusable.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === firstEl || !dialogRef.current.contains(document.activeElement)) {
            e.preventDefault();
            lastEl.focus();
          }
        } else if (
          document.activeElement === lastEl ||
          !dialogRef.current.contains(document.activeElement)
        ) {
          e.preventDefault();
          firstEl.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onSkip]);

  if (!open) return null;

  // Compute responsive tooltip card placement without overflowing viewport
  const cardWidth = Math.min(368, Math.max(280, viewport.width - 24));
  const estimatedCardHeight = 250;
  const margin = 12;

  let cardLeft = (viewport.width - cardWidth) / 2;
  let cardTop = Math.max(margin, (viewport.height - estimatedCardHeight) / 2);

  if (rect) {
    // Horizontally align around target center, clamped to viewport
    const targetCenterX = rect.x + rect.width / 2;
    cardLeft = Math.min(
      viewport.width - cardWidth - margin,
      Math.max(margin, targetCenterX - cardWidth / 2),
    );

    const spaceBelow = viewport.height - (rect.y + rect.height) - margin;
    const spaceAbove = rect.y - margin;

    if (step.placement === "top" || (spaceBelow < estimatedCardHeight && spaceAbove > spaceBelow)) {
      cardTop = Math.max(margin, rect.y - estimatedCardHeight - 14);
    } else {
      cardTop = Math.min(
        viewport.height - estimatedCardHeight - margin,
        rect.y + rect.height + 14,
      );
    }
  }

  return (
    <div
      className="fixed inset-0 z-50"
      role="presentation"
    >
      {/* Accessible screen-reader live announcement for step changes */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {`Tutorial step ${stepIndex + 1} of ${TUTORIAL_STEPS.length}: ${step.title}. ${step.description}`}
      </div>

      {/* Dimmed backdrop with SVG spotlight cutout */}
      <svg
        className="pointer-events-auto fixed inset-0 h-full w-full"
        width={viewport.width}
        height={viewport.height}
        aria-hidden="true"
        onClick={(e) => {
          // Clicking backdrop outside dialog does not accidentally lose state; keep focus in dialog
          e.stopPropagation();
          primaryBtnRef.current?.focus();
        }}
      >
        <defs>
          <mask id={maskId}>
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {rect && (
              <rect
                x={rect.x}
                y={rect.y}
                width={rect.width}
                height={rect.height}
                rx={rect.radius}
                ry={rect.radius}
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(2, 8, 20, 0.74)"
          mask={`url(#${maskId})`}
        />
      </svg>

      {/* Glowing animated spotlight border around highlighted target */}
      {rect && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-2xl border-2 border-cyan-300/90 shadow-[0_0_26px_rgba(34,211,238,0.45)] transition-all duration-300 ease-out"
          style={{
            left: rect.x,
            top: rect.y,
            width: rect.width,
            height: rect.height,
            borderRadius: rect.radius,
          }}
        />
      )}

      {/* Tutorial Step Dialog Card */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tutorial-step-title"
        aria-describedby="tutorial-step-desc"
        style={{
          left: cardLeft,
          top: cardTop,
          width: cardWidth,
        }}
        className="animate-sheet-up fixed z-10 rounded-2xl border border-cyan-400/45 bg-[#061529]/95 p-4 text-slate-100 shadow-2xl shadow-cyan-950/70 backdrop-blur-xl transition-all duration-300 ease-out"
      >
        {/* Header: Step badge + Skip button */}
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-cyan-200">
            <Compass className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
            <span>
              Step {stepIndex + 1} of {TUTORIAL_STEPS.length}
            </span>
          </div>

          <button
            type="button"
            onClick={onSkip}
            aria-label="Skip tutorial"
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-slate-300 transition hover:bg-slate-800/80 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
          >
            <span>Skip</span>
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <h2
          id="tutorial-step-title"
          className="mt-2.5 text-base font-bold tracking-tight text-white"
        >
          {step.title}
        </h2>
        <p
          id="tutorial-step-desc"
          className="mt-1.5 text-xs leading-relaxed text-slate-200"
        >
          {step.description}
        </p>

        <div className="mt-2.5 rounded-xl border border-cyan-500/25 bg-cyan-950/45 px-2.5 py-1.5 text-[11px] leading-snug text-cyan-100">
          <span className="font-bold text-cyan-300">Tip: </span>
          {step.tip}
        </div>

        {/* Step progress dots */}
        <div
          className="mt-3 flex items-center justify-center gap-1.5"
          role="group"
          aria-label="Tutorial progress"
        >
          {TUTORIAL_STEPS.map((s, idx) => {
            const active = idx === stepIndex;
            const visited = idx < stepIndex;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStepIndex(idx)}
                aria-label={`Go to step ${idx + 1}: ${s.title}`}
                aria-current={active ? "step" : undefined}
                className={`h-2.5 rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${
                  active
                    ? "w-6 bg-cyan-400"
                    : visited
                      ? "w-2.5 bg-cyan-600/80 hover:bg-cyan-400/80"
                      : "w-2.5 bg-slate-700 hover:bg-slate-500"
                }`}
              />
            );
          })}
        </div>

        {/* Navigation Controls: Previous / Next / Finish */}
        <div className="mt-3.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
            disabled={isFirst}
            className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl border px-3.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300 ${
              isFirst
                ? "cursor-not-allowed border-slate-800 bg-slate-900/40 text-slate-600"
                : "border-slate-700 bg-slate-900/80 text-slate-200 hover:border-slate-500 hover:text-white active:scale-95"
            }`}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span>Previous</span>
          </button>

          {isLast ? (
            <button
              ref={primaryBtnRef}
              type="button"
              onClick={onFinish}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-cyan-400 px-4 text-xs font-bold text-slate-950 shadow-lg shadow-cyan-500/25 transition hover:bg-cyan-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white active:scale-[0.98]"
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>Finish</span>
            </button>
          ) : (
            <button
              ref={primaryBtnRef}
              type="button"
              onClick={() => setStepIndex((prev) => Math.min(TUTORIAL_STEPS.length - 1, prev + 1))}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-cyan-400 px-4 text-xs font-bold text-slate-950 shadow-lg shadow-cyan-500/25 transition hover:bg-cyan-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white active:scale-[0.98]"
            >
              <span>Next</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
