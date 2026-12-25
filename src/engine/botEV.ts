import {
  AIRPORT_IDS,
  AIRPORT_RENTS,
  UTILITY_IDS,
  UTILITY_MULTIPLIER_ONE,
  UTILITY_MULTIPLIER_TWO,
  ZAMBIA_BOARD,
  getGroupSpaceIds,
} from '../data/zambiaBoard';
import { CHANCE_CARDS, CHEST_CARDS } from '../data/zambiaCards';
import {
  BotPersonality,
  ColorGroup,
  GameCard,
  GameState,
  Player,
  TradeOffer,
} from '../types/game';
import { getBotPersonality } from './botPersonality';
import { getPlayerById } from './gameEngine';

export const ALL_COLOR_GROUPS: readonly ColorGroup[] = [
  'brown',
  'lightblue',
  'pink',
  'orange',
  'red',
  'yellow',
  'green',
  'darkblue',
] as const;

export const HIGH_TRAFFIC_GROUPS: readonly ColorGroup[] = [
  'orange',
  'red',
  'yellow',
  'pink',
  'lightblue',
] as const;

/** Standard 2d6 sum probabilities for totals 2..12 */
const TWO_D6_PROBS: ReadonlyArray<[number, number]> = [
  [2, 1 / 36],
  [3, 2 / 36],
  [4, 3 / 36],
  [5, 4 / 36],
  [6, 5 / 36],
  [7, 6 / 36],
  [8, 5 / 36],
  [9, 4 / 36],
  [10, 3 / 36],
  [11, 2 / 36],
  [12, 1 / 36],
];

/** Exact probability of 3 consecutive doubles sending a player to Jail */
const TRIPLE_DOUBLES_PROB = 1 / 216;

function distributeDeckOutcomes(
  spaceId: number,
  cards: readonly GameCard[],
  weight: number,
  row: number[],
  allowNestedChest: boolean,
): void {
  const perCard = weight / cards.length;
  for (const card of cards) {
    switch (card.effect.kind) {
      case 'move_to':
        row[card.effect.spaceId] += perCard;
        break;
      case 'move_back': {
        const dest = (spaceId - card.effect.steps + 40) % 40;
        if (allowNestedChest && ZAMBIA_BOARD[dest]?.type === 'chest') {
          distributeDeckOutcomes(dest, CHEST_CARDS, perCard, row, false);
        } else {
          row[dest] += perCard;
        }
        break;
      }
      case 'nearest_airport': {
        const target = AIRPORT_IDS.find((id) => id > spaceId) ?? AIRPORT_IDS[0];
        row[target] += perCard;
        break;
      }
      case 'nearest_utility': {
        const target = UTILITY_IDS.find((id) => id > spaceId) ?? UTILITY_IDS[0];
        row[target] += perCard;
        break;
      }
      case 'jail':
        row[10] += perCard;
        break;
      default:
        row[spaceId] += perCard;
        break;
    }
  }
}

function buildZambiaTransitionMatrix(): number[][] {
  const matrix: number[][] = Array.from({ length: 40 }, () => new Array<number>(40).fill(0));

  for (let from = 0; from < 40; from++) {
    const row = matrix[from];
    row[10] += TRIPLE_DOUBLES_PROB;
    const normalScale = 1 - TRIPLE_DOUBLES_PROB;

    for (const [sum, prob] of TWO_D6_PROBS) {
      const dest = (from + sum) % 40;
      const weight = normalScale * prob;
      const sp = ZAMBIA_BOARD[dest];

      if (sp.type === 'gotojail') {
        row[10] += weight;
      } else if (sp.type === 'chance') {
        distributeDeckOutcomes(dest, CHANCE_CARDS, weight, row, true);
      } else if (sp.type === 'chest') {
        distributeDeckOutcomes(dest, CHEST_CARDS, weight, row, false);
      } else {
        row[dest] += weight;
      }
    }
  }

  return matrix;
}

function computeStationaryDistribution(matrix: readonly (readonly number[])[]): number[] {
  let vec = new Array<number>(40).fill(1 / 40);
  for (let iter = 0; iter < 120; iter++) {
    const next = new Array<number>(40).fill(0);
    for (let i = 0; i < 40; i++) {
      const p = vec[i];
      if (p === 0) continue;
      const row = matrix[i];
      for (let j = 0; j < 40; j++) {
        next[j] += p * row[j];
      }
    }
    vec = next;
  }
  const total = vec.reduce((s, x) => s + x, 0) || 1;
  return vec.map((x) => x / total);
}

/** Exact 40×40 single-roll Markov transition matrix for Zambia Monopoly */
export const ZAMBIA_TRANSITION_MATRIX: readonly (readonly number[])[] =
  buildZambiaTransitionMatrix();

/** Exact stationary per-turn landing probabilities for all 40 spaces (sums to 1.0) */
export const ZAMBIA_LANDING_PROBS: readonly number[] = computeStationaryDistribution(
  ZAMBIA_TRANSITION_MATRIX,
);

/** Exact 1-roll landing probabilities leaving Jail (space 10) */
export const POST_JAIL_LANDING_PROBS: readonly number[] = ZAMBIA_TRANSITION_MATRIX[10];

/** Aggregate stationary landing probability per color group */
export const COLOR_GROUP_LANDING_PROB: Record<ColorGroup, number> = {
  brown: getGroupSpaceIds('brown').reduce((s, id) => s + ZAMBIA_LANDING_PROBS[id], 0),
  lightblue: getGroupSpaceIds('lightblue').reduce((s, id) => s + ZAMBIA_LANDING_PROBS[id], 0),
  pink: getGroupSpaceIds('pink').reduce((s, id) => s + ZAMBIA_LANDING_PROBS[id], 0),
  orange: getGroupSpaceIds('orange').reduce((s, id) => s + ZAMBIA_LANDING_PROBS[id], 0),
  red: getGroupSpaceIds('red').reduce((s, id) => s + ZAMBIA_LANDING_PROBS[id], 0),
  yellow: getGroupSpaceIds('yellow').reduce((s, id) => s + ZAMBIA_LANDING_PROBS[id], 0),
  green: getGroupSpaceIds('green').reduce((s, id) => s + ZAMBIA_LANDING_PROBS[id], 0),
  darkblue: getGroupSpaceIds('darkblue').reduce((s, id) => s + ZAMBIA_LANDING_PROBS[id], 0),
};

/**
 * Computes exact landing probabilities over the next `rolls` rolls from `startPos`.
 * Useful for immediate next-roll rent danger and Jail exit risk.
 */
export function computeShortHorizonOdds(startPos: number, rolls = 1): number[] {
  const safeStart = ((startPos % 40) + 40) % 40;
  let dist = new Array<number>(40).fill(0);
  dist[safeStart] = 1;
  const cumulative = new Array<number>(40).fill(0);

  for (let r = 0; r < rolls; r++) {
    const next = new Array<number>(40).fill(0);
    for (let i = 0; i < 40; i++) {
      const p = dist[i];
      if (p === 0) continue;
      const row = ZAMBIA_TRANSITION_MATRIX[i];
      for (let j = 0; j < 40; j++) {
        next[j] += p * row[j];
      }
    }
    const decay = r === 0 ? 1.0 : 0.65;
    for (let j = 0; j < 40; j++) {
      cumulative[j] += next[j] * decay;
    }
    dist = next;
  }

  return cumulative;
}

/**
 * Distinct, strictly-strong strategic archetypes for Hard bots across all 6 personalities.
 * No personality nerfs Hard into making soft trades or hoarding excessive idle cash.
 */
export interface HardArchetypeWeights {
  /** Multiplier for auction max bid & anti-snipe aggression */
  auctionAggression: number;
  /** Multiplier for 2-step bridge trades & 1->2 setup swap preference */
  dealCreativity: number;
  /** Multiplier for dynamic cash reserve (lower = faster 3-house rush, higher = safer liquidity) */
  reserveScale: number;
  /** Delta on mutual-monopoly coalition friction when trailing the leader (negative = quicker coalition) */
  coalitionBonus: number;
  /** Multiplier for post-Jail danger camping threshold (lower = camps Jail earlier) */
  jailCampScale: number;
  /** Extra strategic weight on Airport consolidation */
  airportPreference: number;
  /** Extra firmness on non-coalition trade acceptance threshold (>= 0) */
  tradeFirmness: number;
}

const HARD_ARCHETYPES: Record<BotPersonality, HardArchetypeWeights> = {
  shark: {
    auctionAggression: 1.12,
    dealCreativity: 1.08,
    reserveScale: 0.92,
    coalitionBonus: -0.02,
    jailCampScale: 1.0,
    airportPreference: 1.05,
    tradeFirmness: 0.04,
  },
  diplomat: {
    auctionAggression: 1.02,
    dealCreativity: 1.24,
    reserveScale: 0.98,
    coalitionBonus: -0.06,
    jailCampScale: 0.98,
    airportPreference: 1.02,
    tradeFirmness: 0.0,
  },
  gambler: {
    auctionAggression: 1.09,
    dealCreativity: 1.14,
    reserveScale: 0.84,
    coalitionBonus: -0.03,
    jailCampScale: 1.12,
    airportPreference: 1.0,
    tradeFirmness: 0.01,
  },
  accountant: {
    auctionAggression: 1.0,
    dealCreativity: 1.05,
    reserveScale: 1.04,
    coalitionBonus: -0.03,
    jailCampScale: 0.86,
    airportPreference: 1.04,
    tradeFirmness: 0.03,
  },
  showboat: {
    auctionAggression: 1.1,
    dealCreativity: 1.12,
    reserveScale: 0.9,
    coalitionBonus: -0.02,
    jailCampScale: 1.04,
    airportPreference: 1.16,
    tradeFirmness: 0.02,
  },
  underdog: {
    auctionAggression: 1.04,
    dealCreativity: 1.18,
    reserveScale: 1.02,
    coalitionBonus: -0.08,
    jailCampScale: 0.92,
    airportPreference: 1.06,
    tradeFirmness: 0.01,
  },
};

export function getHardArchetypeWeights(player: Player | undefined): HardArchetypeWeights {
  return HARD_ARCHETYPES[getBotPersonality(player)];
}

export interface BoardSnapshot {
  owners: Record<number, string | null>;
  houses: Record<number, number>;
  mortgaged: Record<number, boolean>;
}

export function extractBoardSnapshot(state: GameState): BoardSnapshot {
  const owners: Record<number, string | null> = {};
  const houses: Record<number, number> = {};
  const mortgaged: Record<number, boolean> = {};
  for (const sp of ZAMBIA_BOARD) {
    const p = state.properties[sp.id];
    if (!p) continue;
    owners[sp.id] = p.ownerId;
    houses[sp.id] = p.houses;
    mortgaged[sp.id] = p.mortgaged;
  }
  return { owners, houses, mortgaged };
}

export function hasFullSetInSnapshot(
  owners: Record<number, string | null>,
  playerId: string,
  group: ColorGroup,
): boolean {
  const ids = getGroupSpaceIds(group);
  return ids.length > 0 && ids.every((id) => owners[id] === playerId);
}

/**
 * Expected single-landing rent for `spaceId` under a hypothetical board snapshot.
 * Uses expected 2d6 roll (7) for utilities.
 */
export function computeExpectedSpaceRent(snap: BoardSnapshot, spaceId: number): number {
  const ownerId = snap.owners[spaceId];
  if (!ownerId || snap.mortgaged[spaceId]) return 0;
  const sp = ZAMBIA_BOARD[spaceId];
  if (!sp) return 0;

  if (sp.type === 'property' && sp.rents && sp.colorGroup) {
    const h = snap.houses[spaceId] ?? 0;
    if (h > 0) return sp.rents[Math.min(h, 5)];
    return hasFullSetInSnapshot(snap.owners, ownerId, sp.colorGroup)
      ? sp.rents[0] * 2
      : sp.rents[0];
  }

  if (sp.type === 'airport') {
    const count = AIRPORT_IDS.filter((id) => snap.owners[id] === ownerId).length;
    return AIRPORT_RENTS[Math.max(0, Math.min(count - 1, 3))];
  }

  if (sp.type === 'utility') {
    const count = UTILITY_IDS.filter((id) => snap.owners[id] === ownerId).length;
    return 7 * (count >= 2 ? UTILITY_MULTIPLIER_TWO : UTILITY_MULTIPLIER_ONE);
  }

  return 0;
}

/**
 * Computes true marginal expected-value gain per Kwacha spent for adding 1 house on `spaceId`.
 * Strongly favors reaching the 3-house cliff on high-landing-probability, efficient sets
 * (Orange, Light Blue, Pink, Red, Yellow) before upgrading to 4 houses or Hotels.
 */
export function computeMarginalBuildEV(
  state: GameState,
  spaceId: number,
  activeOpponents: number,
): number {
  const sp = ZAMBIA_BOARD[spaceId];
  const prop = state.properties[spaceId];
  if (!sp || !prop || !sp.rents || !sp.houseCost || prop.houses >= 5) return 0;

  const h = prop.houses;
  const currentRent = h === 0 ? sp.rents[0] * 2 : sp.rents[h];
  const nextRent = sp.rents[h + 1];
  const rentDelta = Math.max(0, nextRent - currentRent);
  const prob = ZAMBIA_LANDING_PROBS[spaceId];
  const opps = Math.max(1, activeOpponents);

  // Expected rent gain per turn per Kwacha invested
  const baseEvPerKwacha = (prob * rentDelta * opps) / sp.houseCost;

  // In Monopoly, 3 houses is the steep efficiency cliff (2->3 often triples rent).
  // Prioritize pushing all owned monopolies to 3 houses before pushing any set to 4/Hotel!
  const tierMultiplier =
    h === 2
      ? 1.55 // Finishing the 3rd house is the single highest-impact build
      : h === 1
        ? 1.38
        : h === 0
          ? 1.28
          : h === 3
            ? 0.72
            : 0.62; // Hotel

  return baseEvPerKwacha * tierMultiplier;
}

/**
 * Computes total mortgageable cash available from non-monopoly dead assets
 * (utilities, dead singletons, and optionally lone airports) in a snapshot.
 */
export function computeDeadAssetMortgageLiquidity(
  snap: BoardSnapshot,
  playerId: string,
  includeLoneAirports = true,
): number {
  let total = 0;
  const ownedAirports = AIRPORT_IDS.filter((id) => snap.owners[id] === playerId).length;

  for (const sp of ZAMBIA_BOARD) {
    if (snap.owners[sp.id] !== playerId || snap.mortgaged[sp.id]) continue;
    if ((snap.houses[sp.id] ?? 0) > 0) continue;

    if (sp.type === 'utility') {
      total += sp.mortgageValue ?? 0;
    } else if (sp.type === 'airport') {
      if (includeLoneAirports && ownedAirports <= 2) {
        total += sp.mortgageValue ?? 0;
      }
    } else if (sp.colorGroup) {
      const ids = getGroupSpaceIds(sp.colorGroup);
      const ownedCount = ids.filter((id) => snap.owners[id] === playerId).length;
      if (ownedCount === 1) {
        total += sp.mortgageValue ?? 0;
      }
    }
  }
  return total;
}

export interface SimulatedBuildOutcome {
  houses: Record<number, number>;
  mortgaged: Record<number, boolean>;
  remainingCash: number;
  housesBuilt: number;
  canBuildImmediately: boolean;
}

/**
 * Simulates a player's immediate optimal unmortgaging of completed monopolies + house building
 * right after a trade (using post-trade cash + optionally dead-asset mortgage liquidity).
 */
export function simulateImmediateBuilds(
  snap: BoardSnapshot,
  playerId: string,
  startingCash: number,
  activeOpponents: number,
  allowDeadMortgages = true,
): SimulatedBuildOutcome {
  const simHouses = { ...snap.houses };
  const simMortgaged = { ...snap.mortgaged };
  const deadLiquidity = allowDeadMortgages
    ? computeDeadAssetMortgageLiquidity(snap, playerId, true)
    : 0;

  // Keep a small K450 safety reserve in simulated builds
  let budget = Math.max(0, startingCash + deadLiquidity - 450);
  let housesBuilt = 0;

  // 1. Unmortgage any mortgaged deeds in completed color sets first
  const ownedMonopolies = ALL_COLOR_GROUPS.filter((g) =>
    hasFullSetInSnapshot(snap.owners, playerId, g),
  );
  for (const group of ownedMonopolies) {
    const ids = getGroupSpaceIds(group);
    const unmortgageTotal = ids.reduce((sum, id) => {
      if (!simMortgaged[id]) return sum;
      return sum + Math.round((ZAMBIA_BOARD[id]?.mortgageValue ?? 0) * 1.1);
    }, 0);
    if (unmortgageTotal > 0 && budget >= unmortgageTotal) {
      budget -= unmortgageTotal;
      for (const id of ids) simMortgaged[id] = false;
    }
  }

  // 2. Greedily simulate optimal even builds (capped at 15 builds for speed)
  const simSnap: BoardSnapshot = {
    owners: snap.owners,
    houses: simHouses,
    mortgaged: simMortgaged,
  };

  for (let step = 0; step < 15; step++) {
    let bestId: number | null = null;
    let bestScore = 0;

    for (const group of ownedMonopolies) {
      const ids = getGroupSpaceIds(group);
      if (ids.some((id) => simMortgaged[id])) continue;
      const minH = Math.min(...ids.map((id) => simHouses[id] ?? 0));
      if (minH >= 5) continue;

      for (const id of ids) {
        const h = simHouses[id] ?? 0;
        if (h !== minH) continue;
        const sp = ZAMBIA_BOARD[id];
        if (!sp.houseCost || !sp.rents || budget < sp.houseCost) continue;

        const curRent = h === 0 ? sp.rents[0] * 2 : sp.rents[h];
        const nextRent = sp.rents[h + 1];
        const prob = ZAMBIA_LANDING_PROBS[id];
        const tierMult = h === 2 ? 1.55 : h === 1 ? 1.38 : h === 0 ? 1.28 : 0.7;
        const score = ((prob * (nextRent - curRent) * Math.max(1, activeOpponents)) / sp.houseCost) * tierMult;
        if (score > bestScore) {
          bestScore = score;
          bestId = id;
        }
      }
    }

    if (bestId === null) break;
    const cost = ZAMBIA_BOARD[bestId].houseCost ?? 0;
    budget -= cost;
    simHouses[bestId] = (simHouses[bestId] ?? 0) + 1;
    housesBuilt += 1;
  }

  return {
    houses: simHouses,
    mortgaged: simMortgaged,
    remainingCash: Math.max(0, startingCash - Math.max(0, startingCash - 450 - budget)),
    housesBuilt,
    canBuildImmediately: housesBuilt >= 2,
  };
}

/**
 * Computes a player's expected per-turn rent income and expected per-turn rent paid
 * across all 40 spaces using Zambia's exact stationary landing probabilities.
 */
export function computeExpectedTurnCashflow(
  snap: BoardSnapshot,
  playerId: string,
  activeOpponentCount: number,
): { incomePerTurn: number; expensePerTurn: number; netPerTurn: number } {
  let ownRentSum = 0;
  let oppRentSum = 0;

  for (const sp of ZAMBIA_BOARD) {
    const owner = snap.owners[sp.id];
    if (!owner || snap.mortgaged[sp.id]) continue;
    const rent = computeExpectedSpaceRent(snap, sp.id);
    const weighted = ZAMBIA_LANDING_PROBS[sp.id] * rent;
    if (owner === playerId) {
      ownRentSum += weighted;
    } else {
      oppRentSum += weighted;
    }
  }

  const incomePerTurn = ownRentSum * Math.max(1, activeOpponentCount);
  const expensePerTurn = oppRentSum;
  return {
    incomePerTurn,
    expensePerTurn,
    netPerTurn: incomePerTurn - expensePerTurn,
  };
}

export interface TradeEVAnalysis {
  bot10TurnEVBefore: number;
  bot10TurnEVAfter: number;
  botEVGain: number;
  rival10TurnEVBefore: number;
  rival10TurnEVAfter: number;
  rivalEVGain: number;
  botImmediateHouses: number;
  rivalImmediateHouses: number;
  botCanBuildAfter: boolean;
  rivalCanBuildAfter: boolean;
}

/**
 * Full Markov + 10-Turn Expected-Value simulation of a proposed TradeOffer.
 * Simulates immediate post-trade optimal building for BOTH sides so Hard bots
 * see who truly gains more rent velocity over the next 10 turns!
 */
export function evaluateTradeEVDelta(state: GameState, offer: TradeOffer): TradeEVAnalysis {
  const bot = getPlayerById(state, offer.toPlayerId);
  const rival = getPlayerById(state, offer.fromPlayerId);
  if (!bot || !rival) {
    return {
      bot10TurnEVBefore: 0,
      bot10TurnEVAfter: 0,
      botEVGain: 0,
      rival10TurnEVBefore: 0,
      rival10TurnEVAfter: 0,
      rivalEVGain: 0,
      botImmediateHouses: 0,
      rivalImmediateHouses: 0,
      botCanBuildAfter: false,
      rivalCanBuildAfter: false,
    };
  }

  const activeOpps = Math.max(1, state.players.filter((p) => !p.bankrupt).length - 1);
  const beforeSnap = extractBoardSnapshot(state);

  const botBeforeFlow = computeExpectedTurnCashflow(beforeSnap, bot.id, activeOpps);
  const rivalBeforeFlow = computeExpectedTurnCashflow(beforeSnap, rival.id, activeOpps);

  // Build post-trade ownership snapshot
  const afterOwners = { ...beforeSnap.owners };
  for (const id of offer.offerPropertyIds) afterOwners[id] = bot.id;
  for (const id of offer.requestPropertyIds) afterOwners[id] = rival.id;

  const afterBaseSnap: BoardSnapshot = {
    owners: afterOwners,
    houses: { ...beforeSnap.houses },
    mortgaged: { ...beforeSnap.mortgaged },
  };

  const botPostCash = bot.cash - offer.requestCash + offer.offerCash;
  const rivalPostCash = rival.cash - offer.offerCash + offer.requestCash;

  const botBuildSim = simulateImmediateBuilds(afterBaseSnap, bot.id, botPostCash, activeOpps, true);
  const rivalBuildSim = simulateImmediateBuilds(
    afterBaseSnap,
    rival.id,
    rivalPostCash,
    activeOpps,
    true,
  );

  // Merge both players' simulated builds into one unified post-trade board
  const mergedHouses = { ...afterBaseSnap.houses };
  const mergedMortgaged = { ...afterBaseSnap.mortgaged };
  for (const sp of ZAMBIA_BOARD) {
    const owner = afterOwners[sp.id];
    if (owner === bot.id) {
      mergedHouses[sp.id] = botBuildSim.houses[sp.id] ?? 0;
      mergedMortgaged[sp.id] = botBuildSim.mortgaged[sp.id] ?? false;
    } else if (owner === rival.id) {
      mergedHouses[sp.id] = rivalBuildSim.houses[sp.id] ?? 0;
      mergedMortgaged[sp.id] = rivalBuildSim.mortgaged[sp.id] ?? false;
    }
  }

  const mergedSnap: BoardSnapshot = {
    owners: afterOwners,
    houses: mergedHouses,
    mortgaged: mergedMortgaged,
  };

  const botAfterFlow = computeExpectedTurnCashflow(mergedSnap, bot.id, activeOpps);
  const rivalAfterFlow = computeExpectedTurnCashflow(mergedSnap, rival.id, activeOpps);

  const bot10TurnEVBefore = Math.round(botBeforeFlow.netPerTurn * 10);
  const bot10TurnEVAfter = Math.round(botAfterFlow.netPerTurn * 10);
  const rival10TurnEVBefore = Math.round(rivalBeforeFlow.netPerTurn * 10);
  const rival10TurnEVAfter = Math.round(rivalAfterFlow.netPerTurn * 10);

  return {
    bot10TurnEVBefore,
    bot10TurnEVAfter,
    botEVGain: bot10TurnEVAfter - bot10TurnEVBefore,
    rival10TurnEVBefore,
    rival10TurnEVAfter,
    rivalEVGain: rival10TurnEVAfter - rival10TurnEVBefore,
    botImmediateHouses: botBuildSim.housesBuilt,
    rivalImmediateHouses: rivalBuildSim.housesBuilt,
    botCanBuildAfter: botBuildSim.canBuildImmediately,
    rivalCanBuildAfter: rivalBuildSim.canBuildImmediately,
  };
}

export interface BoardThreatProfile {
  /** Expected rent loss on the bot's very next roll from its current position */
  expectedNextRollLoss: number;
  /** Worst single opponent rent reachable on the next roll (1-roll prob > 0.01) */
  maxNextRollHit: number;
  /** Expected rent loss on the 1st roll after leaving Jail (spaces 11–22 + Chance jumps) */
  expectedPostJailLoss: number;
  /** Stationary expected opponent rent paid per turn across the whole board */
  globalOppRentPerTurn: number;
  /** Sum of all built/monopoly opponent rents (legacy compatibility metric) */
  dangerScore: number;
  /** Number of unowned ownable spaces left on the board */
  unownedCount: number;
  /** Whether any opponent owns at least 1 house */
  anyOpponentHasHouses: boolean;
}

/**
 * Computes exact position-aware rent danger using Zambia's Markov landing odds.
 */
export function computeBoardThreatProfile(state: GameState, botId: string): BoardThreatProfile {
  const bot = getPlayerById(state, botId);
  const snap = extractBoardSnapshot(state);
  const nextRollOdds = computeShortHorizonOdds(bot?.position ?? 0, 1);

  let expectedNextRollLoss = 0;
  let maxNextRollHit = 0;
  let expectedPostJailLoss = 0;
  let globalOppRentPerTurn = 0;
  let dangerScore = 0;
  let unownedCount = 0;
  let anyOpponentHasHouses = false;

  for (const sp of ZAMBIA_BOARD) {
    const prop = state.properties[sp.id];
    if (!prop) continue;
    if (!prop.ownerId) {
      unownedCount += 1;
      continue;
    }
    if (prop.ownerId === botId || prop.mortgaged) continue;

    if (prop.houses > 0) anyOpponentHasHouses = true;
    const rent = computeExpectedSpaceRent(snap, sp.id);

    expectedNextRollLoss += nextRollOdds[sp.id] * rent;
    if (nextRollOdds[sp.id] >= 0.015 && rent > maxNextRollHit) {
      maxNextRollHit = rent;
    }
    expectedPostJailLoss += POST_JAIL_LANDING_PROBS[sp.id] * rent;
    globalOppRentPerTurn += ZAMBIA_LANDING_PROBS[sp.id] * rent;

    if (sp.type === 'property' && sp.rents) {
      if (prop.houses > 0) {
        dangerScore += sp.rents[Math.min(prop.houses, 5)];
      } else if (sp.colorGroup && hasFullSetInSnapshot(snap.owners, prop.ownerId, sp.colorGroup)) {
        dangerScore += sp.rents[0] * 2;
      }
    }
  }

  return {
    expectedNextRollLoss: Math.round(expectedNextRollLoss),
    maxNextRollHit,
    expectedPostJailLoss: Math.round(expectedPostJailLoss),
    globalOppRentPerTurn: Math.round(globalOppRentPerTurn),
    dangerScore,
    unownedCount,
    anyOpponentHasHouses,
  };
}

export interface PlayerStanding {
  playerId: string;
  power: number;
  monopolyCount: number;
  expectedNetPerTurn: number;
  cash: number;
}

export interface TableStandings {
  rankings: PlayerStanding[];
  leaderId: string | null;
  leaderPower: number;
  runnerUpPower: number;
  leaderHasMonopoly: boolean;
  /** True if `playerId` is the clear #1 table leader (human or bot equally) */
  isClearLeader: (playerId: string) => boolean;
  /** True if `botId` and `partnerId` are BOTH trailing a clear monopoly-holding #1 leader */
  areTrailingCoalitionPair: (botId: string, partnerId: string) => boolean;
}

/**
 * Fair, identity-blind table-leader analysis: evaluates humans and bots identically
 * using cash, asset equity, monopolies, and exact Markov expected rent flow.
 */
export function analyzeTableStandings(state: GameState): TableStandings {
  const active = state.players.filter((p) => !p.bankrupt);
  const snap = extractBoardSnapshot(state);
  const opps = Math.max(1, active.length - 1);

  const rankings: PlayerStanding[] = active.map((p) => {
    let assetEquity = p.cash;
    const completed = new Set<ColorGroup>();

    for (const sp of ZAMBIA_BOARD) {
      const prop = state.properties[sp.id];
      if (!prop || prop.ownerId !== p.id) continue;
      const base = sp.price ?? 0;
      assetEquity += prop.mortgaged ? Math.round(base * 0.45) : base;
      if (prop.houses > 0 && sp.houseCost) {
        assetEquity += Math.round(prop.houses * sp.houseCost * 1.15);
      }
      if (sp.colorGroup && hasFullSetInSnapshot(snap.owners, p.id, sp.colorGroup)) {
        completed.add(sp.colorGroup);
      }
    }

    let monopolyEquity = 0;
    for (const g of completed) {
      monopolyEquity += Math.round(2800 * (COLOR_GROUP_LANDING_PROB[g] / 0.075));
    }

    const flow = computeExpectedTurnCashflow(snap, p.id, opps);
    const power = Math.round(assetEquity + monopolyEquity + flow.netPerTurn * 6);

    return {
      playerId: p.id,
      power,
      monopolyCount: completed.size,
      expectedNetPerTurn: Math.round(flow.netPerTurn),
      cash: p.cash,
    };
  });

  rankings.sort((a, b) => b.power - a.power);
  const leader = rankings[0] ?? null;
  const runnerUp = rankings[1] ?? null;

  const leaderId = leader?.playerId ?? null;
  const leaderPower = leader?.power ?? 0;
  const runnerUpPower = runnerUp?.power ?? 0;
  const leaderHasMonopoly = (leader?.monopolyCount ?? 0) > 0;

  const isClearLeader = (playerId: string): boolean => {
    if (!leader || leader.playerId !== playerId) return false;
    if (!runnerUp) return true;
    return (
      leader.power >= runnerUp.power * 1.14 ||
      (leader.monopolyCount > runnerUp.monopolyCount && leader.monopolyCount > 0)
    );
  };

  const areTrailingCoalitionPair = (botId: string, partnerId: string): boolean => {
    if (active.length < 3 || !leader || !leaderHasMonopoly) return false;
    if (leader.playerId === botId || leader.playerId === partnerId) return false;
    if (!isClearLeader(leader.playerId)) return false;
    const botRank = rankings.find((r) => r.playerId === botId);
    const partnerRank = rankings.find((r) => r.playerId === partnerId);
    if (!botRank || !partnerRank) return false;
    return (
      botRank.monopolyCount <= leader.monopolyCount &&
      partnerRank.monopolyCount <= leader.monopolyCount
    );
  };

  return {
    rankings,
    leaderId,
    leaderPower,
    runnerUpPower,
    leaderHasMonopoly,
    isClearLeader,
    areTrailingCoalitionPair,
  };
}
