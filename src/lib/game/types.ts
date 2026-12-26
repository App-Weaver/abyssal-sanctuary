export type ResourceKey = "oxygen" | "energy" | "minerals" | "credits";

export interface Resources {
  oxygen: number;
  energy: number;
  minerals: number;
  credits: number;
}

export type TerrainType = "plain" | "vent" | "ridge" | "trench";

export type BuildingType =
  | "command"
  | "dome"
  | "thermal"
  | "harvester"
  | "farm"
  | "pipeline"
  | "plaza"
  | "spire"
  | "arcology";

export type PlaceableBuildingType = Exclude<BuildingType, "command">;

export type TileZone = "dome" | "seabed";

export type LinkedResourceType = "energy" | "minerals" | "oxygen";

export interface ResourceLink {
  id: string;
  componentIdx: number; // tileIndex of internal dome component (thermal, harvester, or farm)
  nodeIdx: number; // tileIndex of external resource node (vent, ridge, or trench)
  resourceType: LinkedResourceType;
  establishedAt: number;
}

export interface BuildingInstance {
  type: BuildingType;
  level: number; // 1 to 3
  builtAt: number;
}

export interface SeabedTile {
  x: number;
  y: number;
  terrain: TerrainType;
  building: BuildingInstance | null;
}

export type TechId =
  | "pressure_conduits"
  | "bioluminescent_algae"
  | "deep_core_drills"
  | "hydro_plaza"
  | "abyssal_telemetry"
  | "titanium_hulls"
  | "megadome_arcologies"
  | "tidal_resonance";

export type GameMode = "sanctuary" | "daily";

export interface SurgeState {
  activeUntil: number;
  cooldownUntil: number;
}

export interface AbyssalEventState {
  id: string;
  title: string;
  description: string;
  kind: "thermal_bloom" | "mineral_current" | "oxygen_upwelling" | "pressure_front";
  expiresAt: number;
}

export interface MetaProgress {
  highestPopulationEver: number;
  unlockedMilestones: string[];
  totalBuildingsPlaced: number;
  totalExpansions: number;
  dailyCompletedDates: string[];
}

export interface GameSaveState {
  version: number;
  mode: GameMode;
  dailyDateKey: string | null;
  gridSize: number; // 10
  sectorTier: 1 | 2 | 3; // 1: 6x6 (2..7), 2: 8x8 (1..8), 3: 10x10 (0..9)
  unlockedTiles?: number[]; // individual unlocked tile indices
  resourceLinks?: ResourceLink[]; // umbilical links from internal dome components to external scarce resource nodes
  tiles: SeabedTile[];
  resources: Resources;
  population: number;
  peakPopulation: number;
  happiness: number; // 0..100
  unlockedTechs: TechId[];
  surge: SurgeState;
  activeEvent: AbyssalEventState | null;
  startedAt: number;
  lastTickAt: number;
  dailyEndsAt: number | null; // 3-minute sprint for daily mode
  meta: MetaProgress;
}

export interface EconomySnapshot {
  rates: Resources;
  capacity: number;
  happiness: number;
  popGrowthPerSec: number;
  connectedIndices: Set<number>;
  connectedCount: number;
  linkedComponentIndices: Set<number>;
  linkedNodeIndices: Set<number>;
  activeLinks: ResourceLink[];
  totalFacilities: number;
  oxygenDeficit: boolean;
  energyDeficit: boolean;
  surgeActive: boolean;
  surgeRemainingMs: number;
  surgeCooldownMs: number;
  networkBonusPct: number;
}

export interface OfflineGainSummary {
  elapsedSeconds: number;
  gainedResources: Resources;
  gainedPopulation: number;
}

export interface LeaderboardEntry {
  id: string;
  playerKey: string;
  displayName: string;
  population: number;
  sectorTier: number;
  happiness: number;
  techCount: number;
  mode: GameMode;
  dateKey: string | null;
  isSignedIn: boolean;
  updatedAt: string;
}
