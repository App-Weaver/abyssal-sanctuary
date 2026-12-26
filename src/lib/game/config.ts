import type {
  BuildingType,
  LinkedResourceType,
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
/** Multiplier applied when an internal dome component is linked to a scarce external resource node */
export const EXTERNAL_LINK_MULTIPLIER = 2.6;

export const LINKABLE_COMPONENT_MAP: Partial<
  Record<BuildingType, { terrain: TerrainType; resourceType: LinkedResourceType; label: string }>
> = {
  thermal: { terrain: "vent", resourceType: "energy", label: "Hydrothermal Vent" },
  harvester: { terrain: "ridge", resourceType: "minerals", label: "Mineral Ridge" },
  farm: { terrain: "trench", resourceType: "oxygen", label: "Kelp Trench" },
};

export interface BuildingDefinition {
  type: BuildingType;
  name: string;
  shortName: string;
  tagline: string;
  placementZone: "dome" | "any";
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
    name: "Sanctuary Core",
    shortName: "Core",
    tagline: "Central dome hub & umbilical manifold",
    placementZone: "dome",
    cost: {},
    baseRates: { oxygen: 3.2, energy: 3.8, minerals: 1.5, credits: 2.0 },
    popCapacity: 15,
    happinessBonus: 10,
    accentColor: "#22d3ee",
  },
  dome: {
    type: "dome",
    name: "Habitat Module",
    shortName: "Habitat",
    tagline: "+14 Pop cap · Generates Credits · Uses O₂ & ⚡",
    placementZone: "dome",
    cost: { minerals: 35, credits: 20 },
    baseRates: { oxygen: -2.2, energy: -2.0, credits: 2.8 },
    popCapacity: 14,
    happinessBonus: 0,
    accentColor: "#38bdf8",
  },
  thermal: {
    type: "thermal",
    name: "Thermal Reactor",
    shortName: "Reactor",
    tagline: "+2.2⚡/s base · 2.6× linked to external Vent",
    placementZone: "dome",
    cost: { minerals: 25, credits: 10 },
    baseRates: { energy: 2.2, minerals: -0.35 },
    popCapacity: 0,
    happinessBonus: 0,
    preferredTerrain: "vent",
    terrainBonusMultiplier: EXTERNAL_LINK_MULTIPLIER,
    accentColor: "#fb923c",
  },
  harvester: {
    type: "harvester",
    name: "Ore Refinery",
    shortName: "Refinery",
    tagline: "+1.8💎/s base · 2.6× linked to external Ridge",
    placementZone: "dome",
    cost: { minerals: 20, credits: 15 },
    baseRates: { minerals: 1.8, energy: -1.3 },
    popCapacity: 0,
    happinessBonus: 0,
    preferredTerrain: "ridge",
    terrainBonusMultiplier: EXTERNAL_LINK_MULTIPLIER,
    accentColor: "#a78bfa",
  },
  farm: {
    type: "farm",
    name: "Bio-Hydroponics",
    shortName: "Bio-Bay",
    tagline: "+2.8 O₂/s base · 2.6× linked to external Trench",
    placementZone: "dome",
    cost: { minerals: 22, credits: 12 },
    baseRates: { oxygen: 2.8, energy: -0.95 },
    popCapacity: 0,
    happinessBonus: 6,
    preferredTerrain: "trench",
    terrainBonusMultiplier: EXTERNAL_LINK_MULTIPLIER,
    accentColor: "#34d399",
  },
  pipeline: {
    type: "pipeline",
    name: "Relay Conduit",
    shortName: "Conduit",
    tagline: "Links internal modules to Core for +25% output",
    placementZone: "any",
    cost: { minerals: 10, credits: 5 },
    baseRates: {},
    popCapacity: 0,
    happinessBonus: 0,
    accentColor: "#2dd4bf",
  },
  plaza: {
    type: "plaza",
    name: "Bio-Lum Atrium",
    shortName: "Atrium",
    tagline: "+16% Sanctuary Happiness · +2.5◈/s",
    placementZone: "dome",
    cost: { minerals: 55, credits: 65 },
    baseRates: { energy: -1.5, oxygen: 1.6, credits: 2.5 },
    popCapacity: 0,
    happinessBonus: 16,
    requiredTech: "hydro_plaza",
    accentColor: "#f472b6",
  },
  spire: {
    type: "spire",
    name: "Research Spire",
    shortName: "Spire",
    tagline: "+8◈/s Bio-Credits · Accelerates Surge",
    placementZone: "dome",
    cost: { minerals: 75, credits: 90 },
    baseRates: { energy: -2.8, credits: 8.0 },
    popCapacity: 0,
    happinessBonus: 4,
    requiredTech: "abyssal_telemetry",
    accentColor: "#818cf8",
  },
  arcology: {
    type: "arcology",
    name: "Arcology Tower",
    shortName: "Arcology",
    tagline: "+42 Pop cap · +8◈/s · +10% Joy",
    placementZone: "dome",
    cost: { minerals: 160, credits: 180 },
    baseRates: { oxygen: -4.5, energy: -4.5, credits: 8.0 },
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
  // Central Sanctuary Dome inner core (Command Core + 6 ring-1 interior deck slots)
  { x: 4, y: 4 },
  { x: 5, y: 4 },
  { x: 3, y: 4 },
  { x: 4, y: 5 },
  { x: 3, y: 5 },
  { x: 4, y: 3 },
  { x: 3, y: 3 },
  // 3 Scarce Sector I external resource nodes outside the dome wall (ready to link!)
  { x: 7, y: 4 }, // External Hydrothermal Vent
  { x: 2, y: 6 }, // External Mineral Ridge
  { x: 2, y: 2 }, // External Kelp Trench
];

export const SCARCE_EXTERNAL_NODES: ReadonlyArray<{
  x: number;
  y: number;
  terrain: TerrainType;
  sector: 1 | 2 | 3;
}> = [
  // Sector I (just outside the Central Dome perimeter, hexDistance === 3)
  { x: 7, y: 4, terrain: "vent", sector: 1 },
  { x: 2, y: 6, terrain: "ridge", sector: 1 },
  { x: 2, y: 2, terrain: "trench", sector: 1 },
  // Sector II (scarce deep shelf nodes)
  { x: 8, y: 3, terrain: "ridge", sector: 2 },
  { x: 1, y: 5, terrain: "vent", sector: 2 },
  { x: 6, y: 8, terrain: "trench", sector: 2 },
  // Sector III (scarce outer abyssal basin nodes)
  { x: 0, y: 2, terrain: "vent", sector: 3 },
  { x: 9, y: 6, terrain: "ridge", sector: 3 },
  { x: 4, y: 9, terrain: "trench", sector: 3 },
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
