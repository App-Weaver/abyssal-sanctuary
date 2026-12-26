import {
  BUILDING_DEFS,
  DAILY_SPRINT_MS,
  EXTERNAL_LINK_MULTIPLIER,
  GRID_SIZE,
  INITIAL_UNLOCKED_COORDS,
  LINKABLE_COMPONENT_MAP,
  MAX_BUILDING_LEVEL,
  MILESTONES,
  SCARCE_EXTERNAL_NODES,
  SECTOR_TIERS,
  SURGE_COOLDOWN_MS,
  SURGE_DURATION_MS,
  TECH_TREE,
  getTileUnlockCost,
  getUpgradeCost,
  isTileUnlocked,
} from "./config";
import { createSeededRng } from "./date";
import {
  AXIAL_EDGE_NEIGHBORS,
  axialToGrid,
  gridHexDistance,
  gridToAxial,
  isInsideCentralDome,
} from "./hex";
import type {
  AbyssalEventState,
  BuildingType,
  EconomySnapshot,
  GameMode,
  GameSaveState,
  MetaProgress,
  OfflineGainSummary,
  PlaceableBuildingType,
  ResourceLink,
  Resources,
  SeabedTile,
  TechId,
  TerrainType,
} from "./types";

export const SAVE_VERSION = 1;
const MAX_OFFLINE_SECONDS = 24 * 60 * 60;
const COMMAND_X = 4;
const COMMAND_Y = 4;

export function tileIndex(x: number, y: number): number {
  return y * GRID_SIZE + x;
}

export function getUnlockedTileSet(state: Pick<GameSaveState, "sectorTier" | "unlockedTiles">): Set<number> {
  if (Array.isArray(state.unlockedTiles) && state.unlockedTiles.length > 0) {
    return new Set(state.unlockedTiles);
  }
  const set = new Set<number>();
  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      if (isTileUnlocked(x, y, state.sectorTier)) {
        set.add(tileIndex(x, y));
      }
    }
  }
  return set;
}

export function isTileExpanded(
  state: Pick<GameSaveState, "sectorTier" | "unlockedTiles">,
  x: number,
  y: number,
): boolean {
  if (x < 0 || y < 0 || x >= GRID_SIZE || y >= GRID_SIZE) return false;
  if (Array.isArray(state.unlockedTiles) && state.unlockedTiles.length > 0) {
    return state.unlockedTiles.includes(tileIndex(x, y));
  }
  return isTileUnlocked(x, y, state.sectorTier);
}

export function isFrontierTile(
  state: Pick<GameSaveState, "sectorTier" | "unlockedTiles">,
  x: number,
  y: number,
): boolean {
  if (x < 0 || y < 0 || x >= GRID_SIZE || y >= GRID_SIZE) return false;
  if (!isTileUnlocked(x, y, state.sectorTier)) return false;
  const unlockedSet = getUnlockedTileSet(state);
  if (unlockedSet.has(tileIndex(x, y))) return false;

  const { q, r } = gridToAxial(x, y);
  for (const dir of AXIAL_EDGE_NEIGHBORS) {
    const nb = axialToGrid(q + dir.q, r + dir.r);
    if (nb.x < 0 || nb.y < 0 || nb.x >= GRID_SIZE || nb.y >= GRID_SIZE) continue;
    if (unlockedSet.has(tileIndex(nb.x, nb.y))) {
      return true;
    }
  }
  return false;
}

export function createDefaultMeta(): MetaProgress {
  return {
    highestPopulationEver: 10,
    unlockedMilestones: [],
    totalBuildingsPlaced: 0,
    totalExpansions: 0,
    dailyCompletedDates: [],
  };
}

export function generateSeabedTiles(seedKey: string): SeabedTile[] {
  const rng = createSeededRng(seedKey);
  const tiles: SeabedTile[] = [];

  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      tiles.push({
        x,
        y,
        terrain: "plain",
        building: null,
      });
    }
  }

  // Place Sanctuary Core at the heart of the Central Dome (4,4)
  tiles[tileIndex(COMMAND_X, COMMAND_Y)].building = {
    type: "command",
    level: 1,
    builtAt: Date.now(),
  };

  // Place strictly scarce external resource nodes outside the Central Dome (3 per sector = 9 total)
  // Shuffle terrain types per sector using the deterministic seed for daily run variety
  const sectors: Array<1 | 2 | 3> = [1, 2, 3];
  for (const sector of sectors) {
    const sectorNodes = SCARCE_EXTERNAL_NODES.filter((n) => n.sector === sector);
    const terrains: TerrainType[] = ["vent", "ridge", "trench"];
    for (let i = terrains.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = terrains[i];
      terrains[i] = terrains[j];
      terrains[j] = tmp;
    }
    sectorNodes.forEach((node, idx) => {
      const tIdx = tileIndex(node.x, node.y);
      if (!isInsideCentralDome(node.x, node.y) && !tiles[tIdx].building) {
        tiles[tIdx].terrain = terrains[idx % terrains.length];
      }
    });
  }

  return tiles;
}

export function createInitialSaveState(
  mode: GameMode = "sanctuary",
  dailyDateKey: string | null = null,
  prevMeta?: MetaProgress,
): GameSaveState {
  const now = Date.now();
  const seed =
    mode === "daily" && dailyDateKey
      ? `abyssal-daily-${dailyDateKey}`
      : `abyssal-sanctuary-${now}-${Math.floor(Math.random() * 100000)}`;

  const tiles = generateSeabedTiles(seed);
  const meta: MetaProgress = prevMeta
    ? {
        ...prevMeta,
        unlockedMilestones: [...prevMeta.unlockedMilestones],
        dailyCompletedDates: [...prevMeta.dailyCompletedDates],
      }
    : createDefaultMeta();

  return {
    version: SAVE_VERSION,
    mode,
    dailyDateKey: mode === "daily" ? dailyDateKey : null,
    gridSize: GRID_SIZE,
    sectorTier: 1,
    unlockedTiles: INITIAL_UNLOCKED_COORDS.map((c) => tileIndex(c.x, c.y)),
    resourceLinks: [],
    tiles,
    resources:
      mode === "daily"
        ? { oxygen: 110, energy: 110, minerals: 130, credits: 100 }
        : { oxygen: 95, energy: 95, minerals: 95, credits: 70 },
    population: 10,
    peakPopulation: 10,
    happiness: 78,
    unlockedTechs: [],
    surge: { activeUntil: 0, cooldownUntil: 0 },
    activeEvent: null,
    startedAt: now,
    lastTickAt: now,
    dailyEndsAt: mode === "daily" ? now + DAILY_SPRINT_MS : null,
    meta,
  };
}

export function getBuildingCost(
  type: PlaceableBuildingType,
  unlockedTechs: TechId[],
): Partial<Resources> {
  const def = BUILDING_DEFS[type];
  const cost: Partial<Resources> = { ...def.cost };
  if (type === "pipeline" && unlockedTechs.includes("pressure_conduits")) {
    if (cost.minerals) cost.minerals = Math.max(1, Math.round(cost.minerals * 0.7));
    if (cost.credits) cost.credits = Math.max(1, Math.round(cost.credits * 0.7));
  }
  return cost;
}

export function canAfford(resources: Resources, cost: Partial<Resources>): boolean {
  if ((cost.oxygen ?? 0) > resources.oxygen) return false;
  if ((cost.energy ?? 0) > resources.energy) return false;
  if ((cost.minerals ?? 0) > resources.minerals) return false;
  if ((cost.credits ?? 0) > resources.credits) return false;
  return true;
}

export function spendResources(resources: Resources, cost: Partial<Resources>): Resources {
  return {
    oxygen: Math.max(0, resources.oxygen - (cost.oxygen ?? 0)),
    energy: Math.max(0, resources.energy - (cost.energy ?? 0)),
    minerals: Math.max(0, resources.minerals - (cost.minerals ?? 0)),
    credits: Math.max(0, resources.credits - (cost.credits ?? 0)),
  };
}

export function computeConnectedTiles(
  tiles: SeabedTile[],
  sectorTier: 1 | 2 | 3,
  unlockedTiles?: number[],
): Set<number> {
  const connected = new Set<number>();
  const startIdx = tileIndex(COMMAND_X, COMMAND_Y);
  if (!tiles[startIdx]?.building) return connected;

  const unlockedSet = getUnlockedTileSet({ sectorTier, unlockedTiles });
  const queue: number[] = [startIdx];
  connected.add(startIdx);

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const cx = curr % GRID_SIZE;
    const cy = Math.floor(curr / GRID_SIZE);

    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= GRID_SIZE || ny >= GRID_SIZE) continue;
      const nIdx = tileIndex(nx, ny);
      if (!unlockedSet.has(nIdx)) continue;
      if (connected.has(nIdx)) continue;
      if (tiles[nIdx]?.building) {
        connected.add(nIdx);
        queue.push(nIdx);
      }
    }
  }

  return connected;
}

export function getValidResourceLinks(
  state: Pick<GameSaveState, "tiles" | "sectorTier" | "unlockedTiles" | "resourceLinks">,
): ResourceLink[] {
  if (!Array.isArray(state.resourceLinks) || state.resourceLinks.length === 0) return [];
  const unlockedSet = getUnlockedTileSet(state);
  const usedComponents = new Set<number>();
  const usedNodes = new Set<number>();
  const valid: ResourceLink[] = [];

  for (const link of state.resourceLinks) {
    const compTile = state.tiles[link.componentIdx];
    const nodeTile = state.tiles[link.nodeIdx];
    if (!compTile?.building || !nodeTile) continue;
    const rule = LINKABLE_COMPONENT_MAP[compTile.building.type];
    if (!rule) continue;
    if (nodeTile.terrain !== rule.terrain) continue;
    if (isInsideCentralDome(nodeTile.x, nodeTile.y)) continue;
    if (!unlockedSet.has(link.nodeIdx)) continue;
    if (usedComponents.has(link.componentIdx) || usedNodes.has(link.nodeIdx)) continue;

    usedComponents.add(link.componentIdx);
    usedNodes.add(link.nodeIdx);
    valid.push({
      ...link,
      resourceType: rule.resourceType,
    });
  }

  return valid;
}

export function findAvailableExternalNodes(
  state: Pick<GameSaveState, "tiles" | "sectorTier" | "unlockedTiles" | "resourceLinks">,
  componentType: BuildingType,
): SeabedTile[] {
  const rule = LINKABLE_COMPONENT_MAP[componentType];
  if (!rule) return [];
  const unlockedSet = getUnlockedTileSet(state);
  const activeLinks = getValidResourceLinks(state);
  const usedNodes = new Set(activeLinks.map((l) => l.nodeIdx));

  return state.tiles.filter((t, idx) => {
    if (isInsideCentralDome(t.x, t.y)) return false;
    if (t.terrain !== rule.terrain) return false;
    if (!unlockedSet.has(idx)) return false;
    return !usedNodes.has(idx);
  });
}

export function linkComponentToNode(
  state: GameSaveState,
  componentIdx: number,
  nodeIdx: number,
  now: number = Date.now(),
): { ok: true; state: GameSaveState } | { ok: false; reason: string } {
  const compTile = state.tiles[componentIdx];
  const nodeTile = state.tiles[nodeIdx];
  if (!compTile?.building) {
    return { ok: false, reason: "Select an internal Reactor, Refinery, or Bio-Bay first." };
  }
  if (!nodeTile || isInsideCentralDome(nodeTile.x, nodeTile.y)) {
    return { ok: false, reason: "Target must be an external resource node outside the dome." };
  }
  const rule = LINKABLE_COMPONENT_MAP[compTile.building.type];
  if (!rule) {
    return { ok: false, reason: "This internal module does not link to external nodes." };
  }
  if (nodeTile.terrain !== rule.terrain) {
    return { ok: false, reason: `Requires an external ${rule.label} node.` };
  }
  if (!isTileExpanded(state, nodeTile.x, nodeTile.y)) {
    return { ok: false, reason: "Survey this external node first before establishing a link." };
  }

  const currentLinks = getValidResourceLinks(state);
  const nodeTakenBy = currentLinks.find((l) => l.nodeIdx === nodeIdx && l.componentIdx !== componentIdx);
  if (nodeTakenBy) {
    return { ok: false, reason: "External node is already tapped by another internal component." };
  }

  const filtered = currentLinks.filter((l) => l.componentIdx !== componentIdx && l.nodeIdx !== nodeIdx);
  const nextLinks: ResourceLink[] = [
    ...filtered,
    {
      id: `link-${componentIdx}-${nodeIdx}`,
      componentIdx,
      nodeIdx,
      resourceType: rule.resourceType,
      establishedAt: now,
    },
  ];

  return {
    ok: true,
    state: {
      ...state,
      resourceLinks: nextLinks,
    },
  };
}

export function unlinkResourceLink(
  state: GameSaveState,
  tileIdx: number,
): { ok: true; state: GameSaveState } | { ok: false; reason: string } {
  const currentLinks = getValidResourceLinks(state);
  const nextLinks = currentLinks.filter((l) => l.componentIdx !== tileIdx && l.nodeIdx !== tileIdx);
  if (nextLinks.length === currentLinks.length) {
    return { ok: false, reason: "No active umbilical link on this tile." };
  }
  return {
    ok: true,
    state: {
      ...state,
      resourceLinks: nextLinks,
    },
  };
}

export function computeEconomy(
  state: GameSaveState,
  now: number = Date.now(),
): EconomySnapshot {
  const connectedIndices = computeConnectedTiles(state.tiles, state.sectorTier, state.unlockedTiles);
  const activeLinks = getValidResourceLinks(state);
  const linkedComponentIndices = new Set(activeLinks.map((l) => l.componentIdx));
  const linkedNodeIndices = new Set(activeLinks.map((l) => l.nodeIdx));
  const hasConduits = state.unlockedTechs.includes("pressure_conduits");
  const hasAlgae = state.unlockedTechs.includes("bioluminescent_algae");
  const hasDrills = state.unlockedTechs.includes("deep_core_drills");
  const hasTitanium = state.unlockedTechs.includes("titanium_hulls");
  const hasResonance = state.unlockedTechs.includes("tidal_resonance");

  const networkBonusPct = hasConduits ? 0.4 : 0.25;
  const surgeActive = state.surge.activeUntil > now;
  const activeEvent =
    state.activeEvent && state.activeEvent.expiresAt > now ? state.activeEvent : null;

  let oxygenRate = 0;
  let energyRate = 0;
  let mineralsRate = 0;
  let creditsRate = 0;
  let capacity = 0;
  let happinessScore = 62; // base sanctuary morale
  let totalFacilities = 0;

  for (let i = 0; i < state.tiles.length; i++) {
    const tile = state.tiles[i];
    const b = tile.building;
    if (!b) continue;
    if (b.type !== "pipeline") totalFacilities++;

    const def = BUILDING_DEFS[b.type];
    const isConnected = connectedIndices.has(i);
    const levelMult = 1 + (b.level - 1) * 0.65;
    const netMult = isConnected && b.type !== "command" ? 1 + networkBonusPct : 1;
    const resonanceMult = isConnected && hasResonance ? 1.35 : 1;
    const isLinkedToExternalNode = linkedComponentIndices.has(i);
    const hasLegacyTerrainMatch =
      !isInsideCentralDome(tile.x, tile.y) &&
      def.preferredTerrain &&
      tile.terrain === def.preferredTerrain;
    const terrainMult =
      isLinkedToExternalNode || hasLegacyTerrainMatch
        ? def.terrainBonusMultiplier ?? EXTERNAL_LINK_MULTIPLIER
        : 1;

    // Capacity
    let cap = def.popCapacity * levelMult;
    if ((b.type === "dome" || b.type === "arcology") && hasTitanium) {
      cap *= 1.4;
    }
    capacity += Math.round(cap);

    // Happiness
    let joy = def.happinessBonus * (1 + (b.level - 1) * 0.3);
    if (b.type === "farm" && hasAlgae) joy += 4;
    happinessScore += joy;

    // Production vs consumption
    const rates = def.baseRates;
    const prodMult = levelMult * netMult * resonanceMult * (surgeActive ? 2.0 : 1.0);
    const drainMult = levelMult * (surgeActive ? 1.4 : 1.0);

    // Oxygen
    if (rates.oxygen) {
      if (rates.oxygen > 0) {
        let m = prodMult * terrainMult;
        if (b.type === "farm" && hasAlgae) m *= 1.5;
        if (activeEvent?.kind === "oxygen_upwelling") m *= 1.4;
        oxygenRate += rates.oxygen * m;
      } else {
        oxygenRate += rates.oxygen * drainMult;
      }
    }

    // Energy
    if (rates.energy) {
      if (rates.energy > 0) {
        let m = prodMult * terrainMult;
        if (b.type === "thermal" && hasDrills) m *= 1.25;
        if (activeEvent?.kind === "thermal_bloom") m *= 1.5;
        energyRate += rates.energy * m;
      } else {
        let dm = drainMult;
        if ((b.type === "dome" || b.type === "arcology") && hasTitanium) dm *= 0.8;
        if (activeEvent?.kind === "pressure_front") dm *= 1.35;
        energyRate += rates.energy * dm;
      }
    }

    // Minerals
    if (rates.minerals) {
      if (rates.minerals > 0) {
        let m = prodMult * terrainMult;
        if (b.type === "harvester" && hasDrills) m *= 1.5;
        if (activeEvent?.kind === "mineral_current") m *= 1.5;
        mineralsRate += rates.minerals * m;
      } else {
        mineralsRate += rates.minerals * drainMult;
      }
    }

    // Credits
    if (rates.credits) {
      if (rates.credits > 0) {
        creditsRate += rates.credits * prodMult;
      } else {
        creditsRate += rates.credits * drainMult;
      }
    }
  }

  // Population life-support consumption & tax credits
  oxygenRate -= state.population * 0.14 * (surgeActive ? 1.25 : 1);
  energyRate -= state.population * 0.08;
  creditsRate += state.population * 0.12 * (state.happiness / 75) * (surgeActive ? 1.6 : 1);

  const oxygenDeficit = state.resources.oxygen <= 0.5 && oxygenRate < 0;
  const energyDeficit = state.resources.energy <= 0.5 && energyRate < 0;

  // Crowding / life support happiness adjustments
  if (oxygenDeficit) happinessScore -= 30;
  if (energyDeficit) happinessScore -= 25;
  if (oxygenRate > 3 && energyRate > 3) happinessScore += 8;
  const crowdingRatio = capacity > 0 ? state.population / capacity : 1;
  if (crowdingRatio > 0.92) happinessScore -= 6;

  const happiness = Math.max(10, Math.min(100, Math.round(happinessScore)));

  // Population growth rate
  let popGrowthPerSec = 0;
  if (oxygenDeficit || energyDeficit) {
    popGrowthPerSec = -Math.max(0.25, state.population * 0.015);
  } else if (state.population < capacity) {
    const joyFactor = Math.max(0.2, (happiness - 15) / 65);
    const roomFactor = Math.max(0.35, 1 - state.population / Math.max(1, capacity));
    popGrowthPerSec =
      (0.45 + capacity * 0.014) * joyFactor * roomFactor * (surgeActive ? 1.8 : 1);
  }

  return {
    rates: {
      oxygen: oxygenRate,
      energy: energyRate,
      minerals: mineralsRate,
      credits: creditsRate,
    },
    capacity,
    happiness,
    popGrowthPerSec,
    connectedIndices,
    connectedCount: connectedIndices.size,
    linkedComponentIndices,
    linkedNodeIndices,
    activeLinks,
    totalFacilities,
    oxygenDeficit,
    energyDeficit,
    surgeActive,
    surgeRemainingMs: Math.max(0, state.surge.activeUntil - now),
    surgeCooldownMs: Math.max(0, state.surge.cooldownUntil - now),
    networkBonusPct: Math.round(networkBonusPct * 100),
  };
}

const EVENT_POOL: Array<Omit<AbyssalEventState, "id" | "expiresAt">> = [
  {
    title: "Hydrothermal Bloom",
    description: "Deep fissure surge: +50% Thermal Energy output",
    kind: "thermal_bloom",
  },
  {
    title: "Mineral Current",
    description: "Rich benthic drift: +50% Mineral extraction",
    kind: "mineral_current",
  },
  {
    title: "Kelp Upwelling",
    description: "Nutrient current: +40% Bio-Farm Oxygen yield",
    kind: "oxygen_upwelling",
  },
  {
    title: "Abyssal Pressure Front",
    description: "Hull stress: +35% Energy drain — check Thermal plants",
    kind: "pressure_front",
  },
];

function evaluateMilestones(state: GameSaveState): {
  unlocked: string[];
  bonusCredits: number;
} {
  const existing = new Set(state.meta.unlockedMilestones);
  const newlyUnlocked: string[] = [];
  let bonusCredits = 0;

  for (const m of MILESTONES) {
    if (existing.has(m.id)) continue;
    let currentVal = 0;
    if (m.metric === "population") currentVal = Math.floor(state.peakPopulation);
    else if (m.metric === "sectorTier") currentVal = state.sectorTier;
    else if (m.metric === "techCount") currentVal = state.unlockedTechs.length;
    else if (m.metric === "buildings") currentVal = state.meta.totalBuildingsPlaced;

    if (currentVal >= m.target) {
      newlyUnlocked.push(m.id);
      bonusCredits += m.rewardCredits;
    }
  }

  return { unlocked: newlyUnlocked, bonusCredits };
}

export function advanceSimulation(
  state: GameSaveState,
  now: number = Date.now(),
): {
  nextState: GameSaveState;
  economy: EconomySnapshot;
  offlineSummary: OfflineGainSummary | null;
  newMilestones: string[];
} {
  // Freeze simulation if daily sprint ended
  const effectiveNow =
    state.mode === "daily" && state.dailyEndsAt && now > state.dailyEndsAt
      ? state.dailyEndsAt
      : now;

  const rawDt = Math.max(0, (effectiveNow - state.lastTickAt) / 1000);
  const dt = Math.min(rawDt, MAX_OFFLINE_SECONDS);

  if (dt < 0.05) {
    const economy = computeEconomy(state, effectiveNow);
    return { nextState: state, economy, offlineSummary: null, newMilestones: [] };
  }

  const economy = computeEconomy(state, effectiveNow);

  const nextResources: Resources = {
    oxygen: Math.max(0, Math.min(99999, state.resources.oxygen + economy.rates.oxygen * dt)),
    energy: Math.max(0, Math.min(99999, state.resources.energy + economy.rates.energy * dt)),
    minerals: Math.max(0, Math.min(99999, state.resources.minerals + economy.rates.minerals * dt)),
    credits: Math.max(0, Math.min(99999, state.resources.credits + economy.rates.credits * dt)),
  };

  const nextPop = Math.max(
    4,
    Math.min(economy.capacity, state.population + economy.popGrowthPerSec * dt),
  );
  const nextPeakPop = Math.max(state.peakPopulation, Math.floor(nextPop));

  // Periodic abyssal current events (only during live play, not long offline)
  let activeEvent =
    state.activeEvent && state.activeEvent.expiresAt > effectiveNow ? state.activeEvent : null;
  if (!activeEvent && dt < 5 && state.population >= 18 && Math.random() < 0.0025 * dt) {
    const pick = EVENT_POOL[Math.floor(Math.random() * EVENT_POOL.length)];
    activeEvent = {
      ...pick,
      id: `evt-${effectiveNow}`,
      expiresAt: effectiveNow + 30_000,
    };
  }

  const candidate: GameSaveState = {
    ...state,
    resources: nextResources,
    population: nextPop,
    peakPopulation: nextPeakPop,
    happiness: economy.happiness,
    activeEvent,
    lastTickAt: effectiveNow,
    meta: {
      ...state.meta,
      highestPopulationEver: Math.max(state.meta.highestPopulationEver, nextPeakPop),
    },
  };

  const { unlocked, bonusCredits } = evaluateMilestones(candidate);
  if (unlocked.length > 0) {
    candidate.meta = {
      ...candidate.meta,
      unlockedMilestones: [...candidate.meta.unlockedMilestones, ...unlocked],
    };
    candidate.resources = {
      ...candidate.resources,
      credits: candidate.resources.credits + bonusCredits,
    };
  }

  const offlineSummary: OfflineGainSummary | null =
    dt >= 15
      ? {
          elapsedSeconds: Math.round(dt),
          gainedResources: {
            oxygen: Math.round(nextResources.oxygen - state.resources.oxygen),
            energy: Math.round(nextResources.energy - state.resources.energy),
            minerals: Math.round(nextResources.minerals - state.resources.minerals),
            credits: Math.round(nextResources.credits - state.resources.credits),
          },
          gainedPopulation: Math.max(0, Math.floor(nextPop) - Math.floor(state.population)),
        }
      : null;

  return {
    nextState: candidate,
    economy: computeEconomy(candidate, effectiveNow),
    offlineSummary,
    newMilestones: unlocked,
  };
}

export function placeBuilding(
  state: GameSaveState,
  x: number,
  y: number,
  type: PlaceableBuildingType,
  now: number = Date.now(),
):
  | { ok: true; state: GameSaveState; linkedNodeCoord?: { x: number; y: number } }
  | { ok: false; reason: string } {
  if (!isTileExpanded(state, x, y)) {
    return { ok: false, reason: "Unexplored sector — survey this hex first." };
  }
  const idx = tileIndex(x, y);
  const tile = state.tiles[idx];
  if (!tile || tile.building) {
    return { ok: false, reason: "Slot already occupied." };
  }
  const def = BUILDING_DEFS[type];
  const insideDome = isInsideCentralDome(x, y);
  if (def.placementZone === "dome" && !insideDome) {
    return { ok: false, reason: `${def.shortName} must be placed inside the Central Sanctuary Dome.` };
  }
  if (!insideDome && tile.terrain !== "plain") {
    return {
      ok: false,
      reason: "External resource nodes are tapped via Umbilical Links from inside the dome.",
    };
  }
  if (def.requiredTech && !state.unlockedTechs.includes(def.requiredTech)) {
    return { ok: false, reason: "Research required tech first." };
  }
  const cost = getBuildingCost(type, state.unlockedTechs);
  if (!canAfford(state.resources, cost)) {
    return { ok: false, reason: "Not enough Minerals or Bio-Credits." };
  }

  const nextTiles = state.tiles.slice();
  nextTiles[idx] = {
    ...tile,
    building: { type, level: 1, builtAt: now },
  };

  let nextLinks = getValidResourceLinks(state);
  let linkedNodeCoord: { x: number; y: number } | undefined;

  // Automatically tether linkable internal dome components to the nearest available scarce external node
  const linkRule = LINKABLE_COMPONENT_MAP[type];
  if (insideDome && linkRule) {
    const candidateState = { ...state, tiles: nextTiles, resourceLinks: nextLinks };
    const available = findAvailableExternalNodes(candidateState, type);
    if (available.length > 0) {
      available.sort(
        (a, b) => gridHexDistance(x, y, a.x, a.y) - gridHexDistance(x, y, b.x, b.y),
      );
      const best = available[0];
      const nodeIdx = tileIndex(best.x, best.y);
      nextLinks = [
        ...nextLinks,
        {
          id: `link-${idx}-${nodeIdx}`,
          componentIdx: idx,
          nodeIdx,
          resourceType: linkRule.resourceType,
          establishedAt: now,
        },
      ];
      linkedNodeCoord = { x: best.x, y: best.y };
    }
  }

  return {
    ok: true,
    linkedNodeCoord,
    state: {
      ...state,
      tiles: nextTiles,
      resourceLinks: nextLinks,
      resources: spendResources(state.resources, cost),
      meta: {
        ...state.meta,
        totalBuildingsPlaced: state.meta.totalBuildingsPlaced + 1,
      },
    },
  };
}

export function upgradeBuilding(
  state: GameSaveState,
  x: number,
  y: number,
): { ok: true; state: GameSaveState } | { ok: false; reason: string } {
  const idx = tileIndex(x, y);
  const tile = state.tiles[idx];
  if (!tile?.building) return { ok: false, reason: "No facility on tile." };
  if (tile.building.type === "pipeline") {
    return { ok: false, reason: "Pipelines are upgraded via Tech Tree." };
  }
  if (tile.building.level >= MAX_BUILDING_LEVEL) {
    return { ok: false, reason: "Already at maximum Tier 3." };
  }
  const cost = getUpgradeCost(tile.building.type, tile.building.level);
  if (!canAfford(state.resources, cost)) {
    return { ok: false, reason: "Insufficient resources for upgrade." };
  }

  const nextTiles = state.tiles.slice();
  nextTiles[idx] = {
    ...tile,
    building: { ...tile.building, level: tile.building.level + 1 },
  };

  return {
    ok: true,
    state: {
      ...state,
      tiles: nextTiles,
      resources: spendResources(state.resources, cost),
    },
  };
}

export function demolishBuilding(
  state: GameSaveState,
  x: number,
  y: number,
): { ok: true; state: GameSaveState } | { ok: false; reason: string } {
  const idx = tileIndex(x, y);
  const tile = state.tiles[idx];
  if (!tile?.building) return { ok: false, reason: "Tile is empty." };
  if (tile.building.type === "command") {
    return { ok: false, reason: "Command Nexus cannot be demolished." };
  }

  const def = BUILDING_DEFS[tile.building.type];
  const refundMinerals = Math.round((def.cost.minerals ?? 0) * 0.5);
  const refundCredits = Math.round((def.cost.credits ?? 0) * 0.5);

  const nextTiles = state.tiles.slice();
  nextTiles[idx] = { ...tile, building: null };
  const nextLinks = getValidResourceLinks(state).filter(
    (l) => l.componentIdx !== idx && l.nodeIdx !== idx,
  );

  return {
    ok: true,
    state: {
      ...state,
      tiles: nextTiles,
      resourceLinks: nextLinks,
      resources: {
        ...state.resources,
        minerals: state.resources.minerals + refundMinerals,
        credits: state.resources.credits + refundCredits,
      },
    },
  };
}

export function researchTech(
  state: GameSaveState,
  techId: TechId,
): { ok: true; state: GameSaveState } | { ok: false; reason: string } {
  if (state.unlockedTechs.includes(techId)) {
    return { ok: false, reason: "Already researched." };
  }
  const tech = TECH_TREE.find((t) => t.id === techId);
  if (!tech) return { ok: false, reason: "Unknown tech." };
  for (const pre of tech.prerequisites) {
    if (!state.unlockedTechs.includes(pre)) {
      return { ok: false, reason: "Prerequisite tech required." };
    }
  }
  if (!canAfford(state.resources, tech.cost)) {
    return { ok: false, reason: "Insufficient Minerals or Bio-Credits." };
  }

  return {
    ok: true,
    state: {
      ...state,
      unlockedTechs: [...state.unlockedTechs, techId],
      resources: spendResources(state.resources, tech.cost),
    },
  };
}

export function unlockTile(
  state: GameSaveState,
  x: number,
  y: number,
): { ok: true; state: GameSaveState } | { ok: false; reason: string } {
  if (x < 0 || y < 0 || x >= GRID_SIZE || y >= GRID_SIZE) {
    return { ok: false, reason: "Out of bounds." };
  }
  if (!isTileUnlocked(x, y, state.sectorTier)) {
    return { ok: false, reason: `Expand to Sector ${state.sectorTier + 1} to survey outer depths.` };
  }
  const unlockedSet = getUnlockedTileSet(state);
  const idx = tileIndex(x, y);
  if (unlockedSet.has(idx)) {
    return { ok: false, reason: "Hex already explored." };
  }
  if (!isFrontierTile(state, x, y)) {
    return { ok: false, reason: "Must border an explored hex." };
  }
  const cost = getTileUnlockCost(unlockedSet.size);
  if (!canAfford(state.resources, cost)) {
    return { ok: false, reason: "Not enough Minerals or Bio-Credits." };
  }

  const nextUnlocked = Array.from(unlockedSet);
  nextUnlocked.push(idx);

  return {
    ok: true,
    state: {
      ...state,
      unlockedTiles: nextUnlocked,
      resources: spendResources(state.resources, cost),
      meta: {
        ...state.meta,
        totalExpansions: state.meta.totalExpansions + 1,
      },
    },
  };
}

export function expandSector(
  state: GameSaveState,
): { ok: true; state: GameSaveState } | { ok: false; reason: string } {
  if (state.sectorTier >= 3) {
    return { ok: false, reason: "All abyssal sectors unlocked." };
  }
  const nextTier = (state.sectorTier + 1) as 2 | 3;
  const cfg = SECTOR_TIERS[nextTier];
  if (Math.floor(state.population) < cfg.minPopulation) {
    return {
      ok: false,
      reason: `Reach ${cfg.minPopulation} citizens to expand to Sector ${nextTier}.`,
    };
  }
  if (!canAfford(state.resources, cfg.cost)) {
    return { ok: false, reason: "Insufficient Minerals or Bio-Credits." };
  }

  return {
    ok: true,
    state: {
      ...state,
      sectorTier: nextTier,
      resources: spendResources(state.resources, cfg.cost),
      meta: {
        ...state.meta,
        totalExpansions: state.meta.totalExpansions + 1,
      },
    },
  };
}

export function triggerSurge(
  state: GameSaveState,
  now: number = Date.now(),
): { ok: true; state: GameSaveState } | { ok: false; reason: string } {
  if (state.surge.activeUntil > now) {
    return { ok: false, reason: "Overdrive Surge already active." };
  }
  if (state.surge.cooldownUntil > now) {
    return { ok: false, reason: "Overdrive capacitors recharging." };
  }
  const hasTelemetry = state.unlockedTechs.includes("abyssal_telemetry");
  const cooldown = hasTelemetry ? Math.round(SURGE_COOLDOWN_MS * 0.7) : SURGE_COOLDOWN_MS;

  return {
    ok: true,
    state: {
      ...state,
      surge: {
        activeUntil: now + SURGE_DURATION_MS,
        cooldownUntil: now + SURGE_DURATION_MS + cooldown,
      },
    },
  };
}

export function getNextMilestoneProgress(state: GameSaveState): {
  title: string;
  current: number;
  target: number;
  pct: number;
  rewardCredits: number;
} | null {
  const unlocked = new Set(state.meta.unlockedMilestones);
  let best: {
    title: string;
    current: number;
    target: number;
    pct: number;
    rewardCredits: number;
  } | null = null;

  for (const m of MILESTONES) {
    if (unlocked.has(m.id)) continue;
    let current = 0;
    if (m.metric === "population") current = Math.floor(state.peakPopulation);
    else if (m.metric === "sectorTier") current = state.sectorTier;
    else if (m.metric === "techCount") current = state.unlockedTechs.length;
    else if (m.metric === "buildings") current = state.meta.totalBuildingsPlaced;
    const pct = Math.min(99, Math.round((current / m.target) * 100));
    if (!best || pct > best.pct) {
      best = {
        title: m.title,
        current,
        target: m.target,
        pct,
        rewardCredits: m.rewardCredits,
      };
    }
  }

  return best;
}

/**
 * Diegetic onboarding: suggests the highest-value empty adjacent tile for the player's first 2 builds.
 */
export function getRecommendedTile(
  state: GameSaveState,
  selectedTool: PlaceableBuildingType | "inspect" | "demolish",
): { x: number; y: number } | null {
  if (state.meta.totalBuildingsPlaced >= 3) return null;
  if (selectedTool === "inspect" || selectedTool === "demolish") return null;
  const adj = state.tiles.find(
    (t) =>
      !t.building &&
      isInsideCentralDome(t.x, t.y) &&
      isTileExpanded(state, t.x, t.y) &&
      gridHexDistance(t.x, t.y, COMMAND_X, COMMAND_Y) === 1,
  );
  return adj ? { x: adj.x, y: adj.y } : null;
}

export function sanitizeSaveState(raw: unknown): GameSaveState | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<GameSaveState>;
  if (!Array.isArray(obj.tiles) || obj.tiles.length !== GRID_SIZE * GRID_SIZE) return null;
  if (!obj.resources || typeof obj.resources.oxygen !== "number") return null;

  const sectorTier = obj.sectorTier === 2 || obj.sectorTier === 3 ? obj.sectorTier : 1;
  const maxIdx = GRID_SIZE * GRID_SIZE - 1;
  const sanitizedUnlocked =
    Array.isArray(obj.unlockedTiles) && obj.unlockedTiles.length > 0
      ? Array.from(
          new Set(
            obj.unlockedTiles.filter(
              (n): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= maxIdx,
            ),
          ),
        )
      : undefined;

  const sanitizedLinks: ResourceLink[] = Array.isArray(obj.resourceLinks)
    ? obj.resourceLinks.filter(
        (l): l is ResourceLink =>
          Boolean(l) &&
          typeof l.componentIdx === "number" &&
          typeof l.nodeIdx === "number" &&
          Number.isInteger(l.componentIdx) &&
          Number.isInteger(l.nodeIdx) &&
          l.componentIdx >= 0 &&
          l.componentIdx <= maxIdx &&
          l.nodeIdx >= 0 &&
          l.nodeIdx <= maxIdx &&
          (l.resourceType === "energy" || l.resourceType === "minerals" || l.resourceType === "oxygen"),
      )
    : [];

  return {
    version: SAVE_VERSION,
    mode: obj.mode === "daily" ? "daily" : "sanctuary",
    dailyDateKey: typeof obj.dailyDateKey === "string" ? obj.dailyDateKey : null,
    gridSize: GRID_SIZE,
    sectorTier,
    ...(sanitizedUnlocked && sanitizedUnlocked.length > 0
      ? { unlockedTiles: sanitizedUnlocked }
      : {}),
    resourceLinks: sanitizedLinks,
    tiles: obj.tiles,
    resources: {
      oxygen: Number.isFinite(obj.resources.oxygen) ? obj.resources.oxygen : 100,
      energy: Number.isFinite(obj.resources.energy) ? obj.resources.energy : 100,
      minerals: Number.isFinite(obj.resources.minerals) ? obj.resources.minerals : 100,
      credits: Number.isFinite(obj.resources.credits) ? obj.resources.credits : 80,
    },
    population: typeof obj.population === "number" && Number.isFinite(obj.population) ? obj.population : 10,
    peakPopulation:
      typeof obj.peakPopulation === "number" && Number.isFinite(obj.peakPopulation)
        ? obj.peakPopulation
        : 10,
    happiness: typeof obj.happiness === "number" && Number.isFinite(obj.happiness) ? obj.happiness : 75,
    unlockedTechs: Array.isArray(obj.unlockedTechs) ? obj.unlockedTechs : [],
    surge:
      obj.surge && typeof obj.surge.activeUntil === "number"
        ? obj.surge
        : { activeUntil: 0, cooldownUntil: 0 },
    activeEvent: obj.activeEvent ?? null,
    startedAt: typeof obj.startedAt === "number" ? obj.startedAt : Date.now(),
    lastTickAt: typeof obj.lastTickAt === "number" ? obj.lastTickAt : Date.now(),
    dailyEndsAt: typeof obj.dailyEndsAt === "number" ? obj.dailyEndsAt : null,
    meta: obj.meta
      ? {
          highestPopulationEver: obj.meta.highestPopulationEver ?? 10,
          unlockedMilestones: Array.isArray(obj.meta.unlockedMilestones)
            ? obj.meta.unlockedMilestones
            : [],
          totalBuildingsPlaced: obj.meta.totalBuildingsPlaced ?? 0,
          totalExpansions: obj.meta.totalExpansions ?? 0,
          dailyCompletedDates: Array.isArray(obj.meta.dailyCompletedDates)
            ? obj.meta.dailyCompletedDates
            : [],
        }
      : createDefaultMeta(),
  };
}
