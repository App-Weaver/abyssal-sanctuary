import type {
  BuildingType,
  PlaceableBuildingType,
  Resources,
  TechId,
  TerrainType,
} from "./types";

export const GRID_SIZE = 10;
export const MAX_BUILDING_LEVEL = 3;
export const DAILY_SPRINT_MS = 3 * 60 * 1000; // 3-minute daily challenge sprint
export const SURGE_DURATION_MS = 20_000;
export const SURGE_COOLDOWN_MS = 45_000;

export interface BuildingDefinition {
  type: BuildingType;
  name: string;
  shortName: string;
  tagline: string;
  cost: Partial<Resources>;
  baseRates: Partial<Resources>;
  popCapacity: number;
  happinessBonus: number;
  preferredTerrain?: TerrainType;
  terrainBonusMultiplier?: number;
  requiredTech?: TechId;
  accentColor: string;
}

export const BUILDING_DEFS: Record<BuildingType, BuildingDefinition> = {
  command: {
    type: "command",
    name: "Command Nexus",
    shortName: "Nexus",
    tagline: "Core pressurized hub & pipeline origin",
    cost: {},
    baseRates: { oxygen: 5, energy: 6, minerals: 3, credits: 3 },
    popCapacity: 15,
    happinessBonus: 10,
    accentColor: "#22d3ee",
  },
  dome: {
    type: "dome",
    name: "Pressurized Dome",
    shortName: "Dome",
    tagline: "+14 Pop cap · Generates Credits · Uses O₂ & ⚡",
    cost: { minerals: 35, credits: 20 },
    baseRates: { oxygen: -2.2, energy: -2.0, credits: 2.8 },
    popCapacity: 14,
    happinessBonus: 0,
    accentColor: "#38bdf8",
  },
  thermal: {
    type: "thermal",
    name: "Thermal Plant",
    shortName: "Thermal",
    tagline: "+7⚡/s (+100% on Hydrothermal Vent)",
    cost: { minerals: 25, credits: 10 },
    baseRates: { energy: 7.0, minerals: -0.4 },
    popCapacity: 0,
    happinessBonus: 0,
    preferredTerrain: "vent",
    terrainBonusMultiplier: 2.0,
    accentColor: "#fb923c",
  },
  harvester: {
    type: "harvester",
    name: "Seabed Harvester",
    shortName: "Harvester",
    tagline: "+6💎/s (+100% on Mineral Ridge) · Uses ⚡",
    cost: { minerals: 20, credits: 15 },
    baseRates: { minerals: 6.0, energy: -1.4 },
    popCapacity: 0,
    happinessBonus: 0,
    preferredTerrain: "ridge",
    terrainBonusMultiplier: 2.0,
    accentColor: "#a78bfa",
  },
  farm: {
    type: "farm",
    name: "Kelp Bio-Farm",
    shortName: "Bio-Farm",
    tagline: "+7.5 O₂/s (+75% on Kelp Trench) · +6% Joy",
    cost: { minerals: 22, credits: 12 },
    baseRates: { oxygen: 7.5, energy: -1.0 },
    popCapacity: 0,
    happinessBonus: 6,
    preferredTerrain: "trench",
    terrainBonusMultiplier: 1.75,
    accentColor: "#34d399",
  },
  pipeline: {
    type: "pipeline",
    name: "Pressure Pipeline",
    shortName: "Pipeline",
    tagline: "Links facilities to Nexus for +25% output",
    cost: { minerals: 10, credits: 5 },
    baseRates: {},
    popCapacity: 0,
    happinessBonus: 0,
    accentColor: "#2dd4bf",
  },
  plaza: {
    type: "plaza",
    name: "Bio-Lum Plaza",
    shortName: "Plaza",
    tagline: "+16% Sanctuary Happiness · +2◈/s",
    cost: { minerals: 55, credits: 65 },
    baseRates: { energy: -1.5, oxygen: 2.0, credits: 2.5 },
    popCapacity: 0,
    happinessBonus: 16,
    requiredTech: "hydro_plaza",
    accentColor: "#f472b6",
  },
  spire: {
    type: "spire",
    name: "Research Spire",
    shortName: "Spire",
    tagline: "+9◈/s Bio-Credits · Accelerates Surge",
    cost: { minerals: 75, credits: 90 },
    baseRates: { energy: -2.8, credits: 9.0 },
    popCapacity: 0,
    happinessBonus: 4,
    requiredTech: "abyssal_telemetry",
    accentColor: "#818cf8",
  },
  arcology: {
    type: "arcology",
    name: "Megadome Arcology",
    shortName: "Arcology",
    tagline: "+42 Pop cap · +8◈/s · +10% Joy",
    cost: { minerals: 160, credits: 180 },
    baseRates: { oxygen: -4.5, energy: -4.5, credits: 8.5 },
    popCapacity: 42,
    happinessBonus: 10,
    requiredTech: "megadome_arcologies",
    accentColor: "#fbbf24",
  },
};

export const PLACEABLE_BUILDINGS: PlaceableBuildingType[] = [
  "dome",
  "farm",
  "thermal",
  "harvester",
  "pipeline",
  "plaza",
  "spire",
  "arcology",
];

export interface TechDefinition {
  id: TechId;
  tier: 1 | 2 | 3;
  name: string;
  effect: string;
  cost: Partial<Resources>;
  prerequisites: TechId[];
}

export const TECH_TREE: TechDefinition[] = [
  {
    id: "pressure_conduits",
    tier: 1,
    name: "High-Pressure Conduits",
    effect: "Pipeline network bonus rises to +40% and pipelines cost 30% less.",
    cost: { minerals: 60, credits: 70 },
    prerequisites: [],
  },
  {
    id: "bioluminescent_algae",
    tier: 1,
    name: "Bioluminescent Algae",
    effect: "Kelp Bio-Farms generate +50% Oxygen and +4% extra Happiness.",
    cost: { minerals: 55, credits: 75 },
    prerequisites: [],
  },
  {
    id: "deep_core_drills",
    tier: 1,
    name: "Deep-Core Drills",
    effect: "Seabed Harvesters extract +50% Minerals and Thermal Plants +25% Energy.",
    cost: { minerals: 65, credits: 70 },
    prerequisites: [],
  },
  {
    id: "hydro_plaza",
    tier: 2,
    name: "Hydro-Plaza Architecture",
    effect: "Unlocks Bio-Lum Plaza (+16% Happiness & boosts city growth).",
    cost: { minerals: 110, credits: 140 },
    prerequisites: ["bioluminescent_algae"],
  },
  {
    id: "abyssal_telemetry",
    tier: 2,
    name: "Abyssal Telemetry",
    effect: "Unlocks Research Spire (+9◈/s) and cuts Surge cooldown by 30%.",
    cost: { minerals: 120, credits: 150 },
    prerequisites: ["pressure_conduits"],
  },
  {
    id: "titanium_hulls",
    tier: 2,
    name: "Titanium Hulls",
    effect: "All Domes & Arcologies gain +40% Pop capacity and -20% energy upkeep.",
    cost: { minerals: 130, credits: 140 },
    prerequisites: ["deep_core_drills"],
  },
  {
    id: "megadome_arcologies",
    tier: 3,
    name: "Megadome Arcologies",
    effect: "Unlocks Megadome Arcology (+42 Pop capacity super-habitat).",
    cost: { minerals: 240, credits: 300 },
    prerequisites: ["titanium_hulls", "hydro_plaza"],
  },
  {
    id: "tidal_resonance",
    tier: 3,
    name: "Tidal Resonance Grid",
    effect: "All connected facilities gain +35% Bio-Credit & resource yield.",
    cost: { minerals: 220, credits: 280 },
    prerequisites: ["abyssal_telemetry"],
  },
];

export interface SectorTierConfig {
  tier: 1 | 2 | 3;
  name: string;
  bounds: { min: number; max: number }; // inclusive 0..9
  minPopulation: number;
  cost: Partial<Resources>;
  description: string;
}

export const SECTOR_TIERS: Record<1 | 2 | 3, SectorTierConfig> = {
  1: {
    tier: 1,
    name: "Sector I · Inner Trench",
    bounds: { min: 2, max: 7 }, // 6x6
    minPopulation: 0,
    cost: {},
    description: "6×6 pressurized trench floor",
  },
  2: {
    tier: 2,
    name: "Sector II · Thermal Shelf",
    bounds: { min: 1, max: 8 }, // 8x8
    minPopulation: 35,
    cost: { minerals: 140, credits: 120 },
    description: "Expands to 8×8, unlocking rich outer vents & ridges",
  },
  3: {
    tier: 3,
    name: "Sector III · Abyssal Basin",
    bounds: { min: 0, max: 9 }, // 10x10
    minPopulation: 110,
    cost: { minerals: 320, credits: 300 },
    description: "Expands to full 10×10 abyssal floor for megacity scale",
  },
};

export interface MilestoneDefinition {
  id: string;
  title: string;
  target: number;
  metric: "population" | "sectorTier" | "techCount" | "buildings";
  rewardCredits: number;
}

export const MILESTONES: MilestoneDefinition[] = [
  { id: "pop_25", title: "Outpost of 25", target: 25, metric: "population", rewardCredits: 40 },
  { id: "pop_60", title: "60 Citizens", target: 60, metric: "population", rewardCredits: 90 },
  { id: "sector_2", title: "Expand to Sector II", target: 2, metric: "sectorTier", rewardCredits: 120 },
  { id: "tech_3", title: "3 Deep-Sea Techs", target: 3, metric: "techCount", rewardCredits: 110 },
  { id: "pop_150", title: "150 Sanctuary Citizens", target: 150, metric: "population", rewardCredits: 200 },
  { id: "sector_3", title: "Expand to Sector III", target: 3, metric: "sectorTier", rewardCredits: 260 },
  { id: "pop_300", title: "Abyssal Metropolis (300)", target: 300, metric: "population", rewardCredits: 400 },
  { id: "tech_8", title: "Master Architect (All Techs)", target: 8, metric: "techCount", rewardCredits: 500 },
];

export const INITIAL_UNLOCKED_COORDS: ReadonlyArray<{ x: number; y: number }> = [
  { x: 4, y: 4 }, // Command Nexus
  { x: 5, y: 4 }, // Adjacent Hydrothermal Vent
  { x: 4, y: 5 }, // Adjacent Kelp Trench
];

export function isTileUnlocked(x: number, y: number, sectorTier: 1 | 2 | 3): boolean {
  const { min, max } = SECTOR_TIERS[sectorTier].bounds;
  return x >= min && x <= max && y >= min && y <= max;
}

export function getTileUnlockCost(unlockedCount: number): Partial<Resources> {
  const extra = Math.max(0, unlockedCount - INITIAL_UNLOCKED_COORDS.length);
  return {
    minerals: Math.round(14 + extra * 3.5),
    credits: Math.round(10 + extra * 2.5),
  };
}

export function getUpgradeCost(type: BuildingType, currentLevel: number): Partial<Resources> {
  const def = BUILDING_DEFS[type];
  const scale = currentLevel === 1 ? 1.5 : 2.6;
  const result: Partial<Resources> = {};
  if (def.cost.minerals) result.minerals = Math.round(def.cost.minerals * scale);
  if (def.cost.credits) result.credits = Math.round(def.cost.credits * scale);
  if (!result.minerals && !result.credits) {
    // Command Nexus upgrade
    result.minerals = currentLevel === 1 ? 90 : 200;
    result.credits = currentLevel === 1 ? 90 : 220;
  }
  return result;
}
