import {
  AIRPORT_IDS,
  JAIL_BAIL,
  ZAMBIA_BOARD,
  formatKwacha,
  getGroupSpaceIds,
} from '../data/zambiaBoard';
import { BotDifficulty, ColorGroup, GameState, Player, TradeOffer } from '../types/game';
import {
  ALL_COLOR_GROUPS,
  COLOR_GROUP_LANDING_PROB,
  HIGH_TRAFFIC_GROUPS,
  TableStandings,
  analyzeTableStandings,
  computeBoardThreatProfile,
  computeDeadAssetMortgageLiquidity,
  computeMarginalBuildEV,
  evaluateTradeEVDelta,
  extractBoardSnapshot,
  getHardArchetypeWeights,
} from './botEV';
import { getPersonalityTraits } from './botPersonality';
import {
  buildHouse,
  buyCurrentProperty,
  canBuildHouse,
  canMortgage,
  canSellHouse,
  canUnmortgage,
  declareBankruptcy,
  dismissPendingTrade,
  endTurn,
  executeTrade,
  getCurrentPlayer,
  getPlayerById,
  getTradeOfferSignature,
  getUnmortgageCost,
  hasFullColorSet,
  logTradeProposal,
  mortgageProperty,
  passAuction,
  payJailBail,
  payPendingDebt,
  placeAuctionBid,
  resolveActiveCard,
  rollDiceAndMove,
  sellHouse,
  startAuction,
  unmortgageProperty,
  useJailCard,
} from './gameEngine';

/**
 * Landing-probability & rent-ROI weights per Monopoly color group.
 * Orange & Red sit 6–9 spaces after Jail (the highest-traffic zone on the board).
 */
const COLOR_GROUP_ROI: Record<ColorGroup, number> = {
  brown: 0.94,
  lightblue: 1.14,
  pink: 1.14,
  orange: 1.3,
  red: 1.24,
  yellow: 1.18,
  green: 1.1,
  darkblue: 1.06,
};

const COLOR_GROUP_NAME: Record<ColorGroup, string> = {
  brown: 'Brown',
  lightblue: 'Light Blue',
  pink: 'Pink',
  orange: 'Orange',
  red: 'Red',
  yellow: 'Yellow',
  green: 'Green',
  darkblue: 'Dark Blue',
};

/** Exact Zambia Markov + 3-house efficiency multiplier for Hard difficulty */
function getHardGroupWeight(group: ColorGroup): number {
  const avgGroupProb = 0.078;
  const probFactor = COLOR_GROUP_LANDING_PROB[group] / avgGroupProb;
  return Number((COLOR_GROUP_ROI[group] * 0.6 + probFactor * 0.4).toFixed(3));
}

export function getBotDifficulty(player: Player | undefined): BotDifficulty {
  return player?.botDifficulty ?? 'medium';
}

function isPropertyTradable(state: GameState, spaceId: number, ownerId: string): boolean {
  const prop = state.properties[spaceId];
  if (!prop || prop.ownerId !== ownerId) return false;
  const sp = ZAMBIA_BOARD[spaceId];
  if (sp.colorGroup) {
    const groupIds = getGroupSpaceIds(sp.colorGroup);
    if (groupIds.some((id) => state.properties[id]?.houses > 0)) return false;
  }
  return true;
}

function getGroupBaseTotal(group: ColorGroup): number {
  return getGroupSpaceIds(group).reduce((sum, id) => sum + (ZAMBIA_BOARD[id]?.price ?? 0), 0);
}

function getCompletedGroupsFromOwners(
  owners: Record<number, string | null>,
  playerId: string,
): ColorGroup[] {
  const completed: ColorGroup[] = [];
  for (const group of ALL_COLOR_GROUPS) {
    const ids = getGroupSpaceIds(group);
    if (ids.length > 0 && ids.every((id) => owners[id] === playerId)) {
      completed.push(group);
    }
  }
  return completed;
}

/**
 * Ranks mortgageable assets for a bot from LEAST strategically valuable (mortgage first)
 * to MOST strategically valuable (protect at all costs).
 */
function sortMortgageCandidates(
  state: GameState,
  botId: string,
  opts?: { excludeMonopolies?: boolean; onlyDeadAssets?: boolean },
): number[] {
  const ownedAirports = AIRPORT_IDS.filter((id) => state.properties[id]?.ownerId === botId).length;
  const candidates: Array<{ id: number; priority: number }> = [];

  for (const sp of ZAMBIA_BOARD) {
    if (!canMortgage(state, botId, sp.id)) continue;

    if (sp.type === 'utility') {
      candidates.push({ id: sp.id, priority: 10 + (sp.mortgageValue ?? 0) / 10000 });
      continue;
    }

    if (sp.type === 'airport') {
      if (opts?.onlyDeadAssets && ownedAirports > 2) continue;
      const airportPriority = ownedAirports <= 1 ? 32 : ownedAirports === 2 ? 44 : 78;
      candidates.push({ id: sp.id, priority: airportPriority });
      continue;
    }

    if (sp.colorGroup) {
      const ids = getGroupSpaceIds(sp.colorGroup);
      const botCount = ids.filter((id) => state.properties[id]?.ownerId === botId).length;
      const isMono = botCount === ids.length;
      if (isMono && (opts?.excludeMonopolies || opts?.onlyDeadAssets)) continue;

      if (isMono) {
        candidates.push({ id: sp.id, priority: 100 + getHardGroupWeight(sp.colorGroup) * 10 });
        continue;
      }

      // Check if this property is blocking a rival who holds all other pieces of the set
      const otherOwners = new Set(
        ids
          .map((id) => state.properties[id]?.ownerId)
          .filter((o): o is string => Boolean(o) && o !== botId),
      );
      const isKeyBlocker =
        otherOwners.size === 1 &&
        ids.filter((id) => state.properties[id]?.ownerId === [...otherOwners][0]).length ===
          ids.length - 1;

      if (botCount === 1) {
        // Dead singleton: mortgage non-blockers first, then blockers
        const p = (isKeyBlocker ? 26 : 16) + getHardGroupWeight(sp.colorGroup) * 2;
        candidates.push({ id: sp.id, priority: p });
      } else {
        // 2-of-3 set: keep unless liquidating debt
        if (opts?.onlyDeadAssets) continue;
        candidates.push({ id: sp.id, priority: 60 + getHardGroupWeight(sp.colorGroup) * 5 });
      }
    }
  }

  candidates.sort((a, b) => a.priority - b.priority);
  return candidates.map((c) => c.id);
}

/**
 * Computes a bot's strategic valuation for a property (adjusted by difficulty tier,
 * exact Zambia Markov probabilities on Hard, and monopoly/setup leverage).
 */
export function evaluatePropertyValue(
  state: GameState,
  botId: string,
  spaceId: number,
  mode: 'acquire' | 'give' = 'acquire',
  recipientId?: string,
  precomputedStandings?: TableStandings,
): number {
  const bot = getPlayerById(state, botId);
  const diff = getBotDifficulty(bot);
  const space = ZAMBIA_BOARD[spaceId];
  const base = space.price ?? 1000;

  if (space.type === 'airport') {
    const ownedCount = AIRPORT_IDS.filter((id) => state.properties[id]?.ownerId === botId).length;
    if (diff === 'easy') return Math.round(base * 0.95);
    const arch = diff === 'hard' ? getHardArchetypeWeights(bot) : null;
    const scale = [1.05, 1.24, 1.54, 1.85][Math.min(ownedCount, 3)];
    return Math.round(base * scale * (arch ? arch.airportPreference : 1));
  }

  if (space.type === 'utility') {
    return Math.round(base * (diff === 'hard' ? 0.88 : diff === 'easy' ? 0.85 : 0.95));
  }

  if (space.colorGroup) {
    const roi =
      diff === 'easy'
        ? 1.0
        : diff === 'hard'
          ? getHardGroupWeight(space.colorGroup)
          : COLOR_GROUP_ROI[space.colorGroup];
    const groupIds = getGroupSpaceIds(space.colorGroup);
    const botOwned = groupIds.filter((id) => state.properties[id]?.ownerId === botId).length;
    const botAlreadyOwnsSpace = state.properties[spaceId]?.ownerId === botId;

    // Giving away a piece of our own completed monopoly is hugely costly on Medium/Hard
    if (mode === 'give' && botOwned === groupIds.length) {
      const mult = diff === 'hard' ? 2.4 : diff === 'medium' ? 1.85 : 1.3;
      return Math.round(base * mult * roi);
    }

    // Giving away the exact piece that completes the recipient's monopoly!
    if (mode === 'give' && recipientId) {
      const recOwned = groupIds.filter((id) => state.properties[id]?.ownerId === recipientId).length;
      if (recOwned === groupIds.length - 1) {
        const mult = diff === 'hard' ? 2.1 : diff === 'medium' ? 1.55 : 1.15;
        return Math.round(base * mult * roi);
      }
      // On Hard: giving away a 2nd piece of a 3-card high-traffic set to a collector
      if (
        diff === 'hard' &&
        groupIds.length === 3 &&
        recOwned === 1 &&
        HIGH_TRAFFIC_GROUPS.includes(space.colorGroup)
      ) {
        return Math.round(base * 1.32 * roi);
      }
    }

    // On Hard: breaking our own 2-of-3 holding is strategically expensive
    if (mode === 'give' && diff === 'hard' && groupIds.length === 3 && botOwned === 2) {
      return Math.round(base * 1.62 * roi);
    }

    // Acquiring the final piece to complete the bot's own monopoly
    const botOwnedOther = botAlreadyOwnsSpace ? botOwned - 1 : botOwned;
    if (botOwnedOther === groupIds.length - 1) {
      const mult = diff === 'hard' ? 2.0 : diff === 'medium' ? 1.58 : 1.28;
      return Math.round(base * mult * roi);
    }

    // Blocking an opponent who is 1 away from a monopoly
    const otherOwners = new Set(
      groupIds
        .map((id) => state.properties[id]?.ownerId)
        .filter((o): o is string => Boolean(o) && o !== botId),
    );
    if (otherOwners.size === 1) {
      const oppId = [...otherOwners][0];
      const oppOwned = groupIds.filter((id) => state.properties[id]?.ownerId === oppId).length;
      if (oppOwned === groupIds.length - 1) {
        let mult = diff === 'hard' ? 1.72 : diff === 'medium' ? 1.32 : 1.02;
        if (diff === 'hard') {
          const standings = precomputedStandings ?? analyzeTableStandings(state);
          if (standings.isClearLeader(oppId)) mult = 1.98;
        }
        return Math.round(base * mult * roi);
      }
    }

    if (botOwnedOther > 0) {
      // Reaching 2-of-3 in a live color group is strong consolidation equity on Hard
      const mult =
        diff === 'hard'
          ? groupIds.length === 3 && HIGH_TRAFFIC_GROUPS.includes(space.colorGroup)
            ? 1.54
            : 1.4
          : diff === 'medium'
            ? 1.18
            : 1.05;
      return Math.round(base * mult * roi);
    }

    return Math.round(base * (diff === 'easy' ? 0.92 : diff === 'hard' ? 1.08 : 1.04) * roi);
  }

  return Math.round(base * 1.0);
}

/**
 * Estimates total rent danger on opponent-owned built-up properties (used for late-game Jail strategy).
 */
export function computeOpponentBoardDanger(state: GameState, botId: string): {
  dangerScore: number;
  unownedCount: number;
} {
  const profile = computeBoardThreatProfile(state, botId);
  return {
    dangerScore: profile.dangerScore,
    unownedCount: profile.unownedCount,
  };
}

/**
 * Decides whether a bot in Jail should pay bail / use a Jail card, or intentionally stay in Jail
 * to dodge opponent hotels in the late game (Hard uses exact post-Jail landing odds on spaces 11–22).
 */
export function shouldBotLeaveJail(state: GameState, bot: Player): 'card' | 'bail' | 'stay' {
  const diff = getBotDifficulty(bot);
  const traits = getPersonalityTraits(bot);
  const profile = computeBoardThreatProfile(state, bot.id);

  if (diff === 'hard') {
    const arch = getHardArchetypeWeights(bot);
    // Exact post-Jail danger (spaces 11–22: Pink, Orange, Red + Chance redirects)
    const postJailThreshold = Math.round(950 * arch.jailCampScale);
    const lateBoardThreshold = Math.round(2300 * arch.jailCampScale);
    const botHasMonopoly = ALL_COLOR_GROUPS.some((g) => hasFullColorSet(state, bot.id, g));

    // Camp in Jail if stepping out onto Pink/Orange/Red is genuinely deadly
    if (
      profile.expectedPostJailLoss >= postJailThreshold &&
      (profile.unownedCount <= 10 || botHasMonopoly)
    ) {
      return 'stay';
    }
    // Classic late-game board camping when global rents are built up and few deeds remain
    if (profile.dangerScore >= lateBoardThreshold && profile.unownedCount <= 7) {
      return 'stay';
    }
    // Early/mid game: get out immediately to scoop unowned deeds & trade chips!
    if (bot.getOutOfJailCards > 0) return 'card';
    const hardBailFloor = profile.unownedCount >= 10 ? 500 : 900;
    if (bot.cash >= JAIL_BAIL + hardBailFloor) return 'bail';
    return 'stay';
  }

  if (diff === 'medium' && profile.dangerScore >= Math.round(4500 * traits.jailDangerMultiplier) && profile.unownedCount <= 5) {
    return 'stay';
  }

  if (bot.getOutOfJailCards > 0) return 'card';

  const baseBailBuffer = diff === 'medium' ? 2200 : 2800;
  const bailBuffer = Math.max(800, baseBailBuffer + traits.reserveDelta);
  if (bot.cash >= JAIL_BAIL + bailBuffer) {
    return 'bail';
  }

  return 'stay';
}

/**
 * Computes Hard bot's dynamic danger-aware cash reserve for house building.
 * Lean when no rival has houses (rush 3 houses fast!); scales with exact next-roll rent threat
 * minus available mortgageable dead-asset airbag.
 */
export function computeDynamicBuildReserve(state: GameState, bot: Player): number {
  const arch = getHardArchetypeWeights(bot);
  const threat = computeBoardThreatProfile(state, bot.id);

  if (!threat.anyOpponentHasHouses) {
    return Math.max(250, Math.round(350 * arch.reserveScale));
  }

  const snap = extractBoardSnapshot(state);
  const deadAirbag = computeDeadAssetMortgageLiquidity(snap, bot.id, true);
  const rawNeed =
    threat.expectedNextRollLoss * 1.2 +
    threat.maxNextRollHit * 0.22 +
    threat.globalOppRentPerTurn * 0.35;
  const adjusted = rawNeed * arch.reserveScale - deadAirbag * 0.45;
  return Math.max(350, Math.min(1750, Math.round(adjusted / 50) * 50));
}

export type BotTradeDecision =
  | { action: 'accept' }
  | { action: 'counter'; counterOffer: TradeOffer; reason: string }
  | { action: 'reject'; reason: string };

interface PostTradeAnalysis {
  botMonopoliesBefore: ColorGroup[];
  botMonopoliesAfter: ColorGroup[];
  botBrokenMonopolies: ColorGroup[];
  botGainedMonopolies: ColorGroup[];
  rivalMonopoliesBefore: ColorGroup[];
  rivalMonopoliesAfter: ColorGroup[];
  rivalGainedMonopolies: ColorGroup[];
  bestBotGainROI: number;
  bestRivalGainROI: number;
  maxBotBrokenROI: number;
  rivalPostCash: number;
  botPostCash: number;
  rivalCanBuildImmediately: boolean;
  rivalBuildThreatGroup: ColorGroup | null;
  rivalIsLeader: boolean;
  areCoalitionPair: boolean;
  isPureCashBuyout: boolean;
  incomingHasStrategicValue: boolean;
  givesRivalHighTrafficPair: ColorGroup | null;
  breaksBotHighTrafficPair: ColorGroup | null;
  botIsDesperate: boolean;
  givesStrategicPiece: boolean;
}

function analyzeTradeImpact(
  state: GameState,
  offer: TradeOffer,
  precomputedStandings?: TableStandings,
): PostTradeAnalysis {
  const bot = getPlayerById(state, offer.toPlayerId)!;
  const rival = getPlayerById(state, offer.fromPlayerId)!;

  const ownersBefore: Record<number, string | null> = {};
  const ownersAfter: Record<number, string | null> = {};
  for (const sp of ZAMBIA_BOARD) {
    const owner = state.properties[sp.id]?.ownerId ?? null;
    ownersBefore[sp.id] = owner;
    ownersAfter[sp.id] = owner;
  }

  for (const id of offer.offerPropertyIds) {
    ownersAfter[id] = bot.id;
  }
  for (const id of offer.requestPropertyIds) {
    ownersAfter[id] = rival.id;
  }

  const botMonopoliesBefore = getCompletedGroupsFromOwners(ownersBefore, bot.id);
  const botMonopoliesAfter = getCompletedGroupsFromOwners(ownersAfter, bot.id);
  const botBrokenMonopolies = botMonopoliesBefore.filter((g) => !botMonopoliesAfter.includes(g));
  const botGainedMonopolies = botMonopoliesAfter.filter((g) => !botMonopoliesBefore.includes(g));

  const rivalMonopoliesBefore = getCompletedGroupsFromOwners(ownersBefore, rival.id);
  const rivalMonopoliesAfter = getCompletedGroupsFromOwners(ownersAfter, rival.id);
  const rivalGainedMonopolies = rivalMonopoliesAfter.filter(
    (g) => !rivalMonopoliesBefore.includes(g),
  );

  const bestBotGainROI = botGainedMonopolies.reduce(
    (max, g) => Math.max(max, COLOR_GROUP_ROI[g]),
    0,
  );
  const bestRivalGainROI = rivalGainedMonopolies.reduce(
    (max, g) => Math.max(max, COLOR_GROUP_ROI[g]),
    0,
  );
  const maxBotBrokenROI = botBrokenMonopolies.reduce(
    (max, g) => Math.max(max, COLOR_GROUP_ROI[g]),
    0,
  );

  const rivalPostCash = rival.cash - offer.offerCash + offer.requestCash;
  const botPostCash = bot.cash - offer.requestCash + offer.offerCash;

  let rivalCanBuildImmediately = false;
  let rivalBuildThreatGroup: ColorGroup | null = null;
  for (const g of rivalGainedMonopolies) {
    const ids = getGroupSpaceIds(g);
    const houseCost = ZAMBIA_BOARD[ids[0]]?.houseCost ?? 1000;
    if (rivalPostCash >= houseCost * ids.length * 2) {
      rivalCanBuildImmediately = true;
      if (!rivalBuildThreatGroup || COLOR_GROUP_ROI[g] > COLOR_GROUP_ROI[rivalBuildThreatGroup]) {
        rivalBuildThreatGroup = g;
      }
    }
  }

  const standings = precomputedStandings ?? analyzeTableStandings(state);
  const rivalIsLeader = standings.isClearLeader(rival.id);
  const areCoalitionPair = standings.areTrailingCoalitionPair(bot.id, rival.id);

  const isPureCashBuyout =
    offer.offerPropertyIds.length === 0 &&
    offer.offerJailCards === 0 &&
    offer.requestPropertyIds.length > 0;

  const botIsDesperate = bot.cash < 1000;

  // Determine whether incoming properties actually advance bot strategically (defeats junk-deed bypass!)
  let incomingHasStrategicValue = botGainedMonopolies.length > 0;
  if (!incomingHasStrategicValue && offer.offerPropertyIds.length > 0) {
    const botAirportsBefore = AIRPORT_IDS.filter((aid) => ownersBefore[aid] === bot.id).length;
    const botAirportsAfter = AIRPORT_IDS.filter((aid) => ownersAfter[aid] === bot.id).length;
    if (botAirportsAfter >= 3 && botAirportsAfter > botAirportsBefore) {
      incomingHasStrategicValue = true;
    }

    for (const id of offer.offerPropertyIds) {
      const sp = ZAMBIA_BOARD[id];
      if (!sp?.colorGroup) continue;
      const ids = getGroupSpaceIds(sp.colorGroup);
      const botAfter = ids.filter((gid) => ownersAfter[gid] === bot.id).length;
      const botBefore = ids.filter((gid) => ownersBefore[gid] === bot.id).length;
      // Reaching 2-of-3 in a live color group
      if (ids.length === 3 && botAfter >= 2 && botAfter > botBefore) {
        incomingHasStrategicValue = true;
        break;
      }
      // Blocking a 3rd player who is 1 away from a monopoly
      const otherOwners = new Set(
        ids
          .map((gid) => ownersBefore[gid])
          .filter((o): o is string => Boolean(o) && o !== bot.id && o !== rival.id),
      );
      if (otherOwners.size === 1) {
        const thirdId = [...otherOwners][0];
        if (ids.filter((gid) => ownersBefore[gid] === thirdId).length === ids.length - 1) {
          incomingHasStrategicValue = true;
          break;
        }
      }
    }
  }

  // Detect giving away a strategic piece, creating a rival 2-of-3 pair, or breaking our own 2-of-3 pair
  let givesStrategicPiece = false;
  let givesRivalHighTrafficPair: ColorGroup | null = null;
  let breaksBotHighTrafficPair: ColorGroup | null = null;

  for (const id of offer.requestPropertyIds) {
    const sp = ZAMBIA_BOARD[id];
    if (sp.type === 'airport') {
      const botAirports = AIRPORT_IDS.filter((aid) => ownersBefore[aid] === bot.id).length;
      const rivalAirportsAfter = AIRPORT_IDS.filter((aid) => ownersAfter[aid] === rival.id).length;
      if (botAirports >= 2 || rivalAirportsAfter >= 3) givesStrategicPiece = true;
    } else if (sp.colorGroup) {
      const ids = getGroupSpaceIds(sp.colorGroup);
      const botOwnedBefore = ids.filter((gid) => ownersBefore[gid] === bot.id).length;
      const botOwnedAfter = ids.filter((gid) => ownersAfter[gid] === bot.id).length;
      const rivalOwnedBefore = ids.filter((gid) => ownersBefore[gid] === rival.id).length;
      const rivalOwnedAfter = ids.filter((gid) => ownersAfter[gid] === rival.id).length;

      if (botOwnedBefore >= 2 || rivalOwnedAfter >= ids.length - 1) {
        givesStrategicPiece = true;
      }
      if (
        ids.length === 3 &&
        HIGH_TRAFFIC_GROUPS.includes(sp.colorGroup) &&
        rivalOwnedBefore < 2 &&
        rivalOwnedAfter === 2 &&
        !rivalGainedMonopolies.includes(sp.colorGroup)
      ) {
        if (
          !givesRivalHighTrafficPair ||
          COLOR_GROUP_ROI[sp.colorGroup] > COLOR_GROUP_ROI[givesRivalHighTrafficPair]
        ) {
          givesRivalHighTrafficPair = sp.colorGroup;
        }
      }
      if (
        ids.length === 3 &&
        HIGH_TRAFFIC_GROUPS.includes(sp.colorGroup) &&
        botOwnedBefore === 2 &&
        botOwnedAfter < 2
      ) {
        if (
          !breaksBotHighTrafficPair ||
          COLOR_GROUP_ROI[sp.colorGroup] > COLOR_GROUP_ROI[breaksBotHighTrafficPair]
        ) {
          breaksBotHighTrafficPair = sp.colorGroup;
        }
      }
    }
  }

  return {
    botMonopoliesBefore,
    botMonopoliesAfter,
    botBrokenMonopolies,
    botGainedMonopolies,
    rivalMonopoliesBefore,
    rivalMonopoliesAfter,
    rivalGainedMonopolies,
    bestBotGainROI,
    bestRivalGainROI,
    maxBotBrokenROI,
    rivalPostCash,
    botPostCash,
    rivalCanBuildImmediately,
    rivalBuildThreatGroup,
    rivalIsLeader,
    areCoalitionPair,
    isPureCashBuyout,
    incomingHasStrategicValue,
    givesRivalHighTrafficPair,
    breaksBotHighTrafficPair,
    botIsDesperate,
    givesStrategicPiece,
  };
}

/**
 * Finds a tradable property owned by `rival` that would complete one of `bot`'s color sets.
 */
function findMonopolyCompletingDeedFromRival(
  state: GameState,
  botId: string,
  rivalId: string,
  alreadyOfferedIds: number[],
  requestedPropertyIds: number[],
): { spaceId: number; group: ColorGroup } | null {
  const excludedGroups = new Set<ColorGroup>(
    requestedPropertyIds
      .map((id) => ZAMBIA_BOARD[id]?.colorGroup)
      .filter((g): g is ColorGroup => Boolean(g)),
  );
  const candidates: Array<{ spaceId: number; group: ColorGroup; weight: number }> = [];

  for (const group of ALL_COLOR_GROUPS) {
    if (excludedGroups.has(group)) continue;
    const ids = getGroupSpaceIds(group);
    const botOwned = ids.filter((id) => state.properties[id]?.ownerId === botId).length;
    if (botOwned !== ids.length - 1) continue;

    const missingId = ids.find((id) => state.properties[id]?.ownerId !== botId);
    if (missingId === undefined) continue;
    if (alreadyOfferedIds.includes(missingId)) continue;
    if (!isPropertyTradable(state, missingId, rivalId)) continue;

    candidates.push({ spaceId: missingId, group, weight: getHardGroupWeight(group) });
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.weight - a.weight);
  return { spaceId: candidates[0].spaceId, group: candidates[0].group };
}

/**
 * Finds a tradable property owned by `rival` that advances `bot` to 2-of-3 in a live color group.
 */
function findSetupDeedFromRival(
  state: GameState,
  botId: string,
  rivalId: string,
  alreadyOfferedIds: number[],
  requestedPropertyIds: number[],
): { spaceId: number; group: ColorGroup } | null {
  const excludedGroups = new Set<ColorGroup>(
    requestedPropertyIds
      .map((id) => ZAMBIA_BOARD[id]?.colorGroup)
      .filter((g): g is ColorGroup => Boolean(g)),
  );
  const candidates: Array<{ spaceId: number; group: ColorGroup; weight: number }> = [];

  for (const group of ALL_COLOR_GROUPS) {
    if (excludedGroups.has(group)) continue;
    const ids = getGroupSpaceIds(group);
    if (ids.length !== 3) continue;
    const botOwned = ids.filter((id) => state.properties[id]?.ownerId === botId).length;
    if (botOwned !== 1) continue;

    for (const id of ids) {
      if (alreadyOfferedIds.includes(id)) continue;
      if (!isPropertyTradable(state, id, rivalId)) continue;
      candidates.push({ spaceId: id, group, weight: getHardGroupWeight(group) });
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.weight - a.weight);
  return { spaceId: candidates[0].spaceId, group: candidates[0].group };
}

function flipOfferPerspective(offer: TradeOffer): TradeOffer {
  return {
    id: `flip-${offer.id}`,
    fromPlayerId: offer.toPlayerId,
    toPlayerId: offer.fromPlayerId,
    offerCash: offer.requestCash,
    offerPropertyIds: [...offer.requestPropertyIds],
    offerJailCards: offer.requestJailCards,
    requestCash: offer.offerCash,
    requestPropertyIds: [...offer.offerPropertyIds],
    requestJailCards: offer.offerJailCards,
  };
}

/**
 * Evaluates whether a bot should accept an incoming TradeOffer.
 */
export function shouldBotAcceptTrade(state: GameState, offer: TradeOffer): boolean {
  return evaluateBotTradeResponse(state, offer).action === 'accept';
}

/**
 * Evaluates an incoming trade offer for a bot using full post-trade board simulation
 * (plus exact Zambia Markov 10-turn EV on Hard) and returns Accept, Counter, or Reject
 * with a concrete, board-aware reason.
 */
export function evaluateBotTradeResponse(
  state: GameState,
  offer: TradeOffer,
  depth = 0,
  precomputedStandings?: TableStandings,
): BotTradeDecision {
  const bot = getPlayerById(state, offer.toPlayerId);
  const human = getPlayerById(state, offer.fromPlayerId);
  if (!bot || !human || bot.bankrupt || human.bankrupt) {
    return { action: 'reject', reason: 'Trade is no longer valid' };
  }

  if (offer.requestCash > bot.cash) {
    return { action: 'reject', reason: 'Not enough cash to cover that request' };
  }
  if (offer.offerCash > human.cash) {
    return { action: 'reject', reason: `${human.name} doesn't have enough cash for that offer` };
  }

  const diff = getBotDifficulty(bot);
  const traits = getPersonalityTraits(bot);
  const hardArch = diff === 'hard' ? getHardArchetypeWeights(bot) : null;
  const standings = precomputedStandings ?? analyzeTableStandings(state);
  const impact = analyzeTradeImpact(state, offer, standings);
  // Only run full 10-turn Markov build simulation when a monopoly is created or broken
  const needsFullEVSim =
    diff === 'hard' &&
    (impact.botGainedMonopolies.length > 0 || impact.botBrokenMonopolies.length > 0);
  const evDelta = needsFullEVSim ? evaluateTradeEVDelta(state, offer) : null;

  const pickHighestRoiGroup = (groups: ColorGroup[]): ColorGroup =>
    groups.reduce((best, g) => (COLOR_GROUP_ROI[g] > COLOR_GROUP_ROI[best] ? g : best), groups[0]);

  // ── 1. HARD STRATEGIC VETO: Breaking bot's own completed color set ───────────────
  if (impact.botBrokenMonopolies.length > 0) {
    const brokenGroup = pickHighestRoiGroup(impact.botBrokenMonopolies);
    const brokenName = COLOR_GROUP_NAME[brokenGroup];
    const brokenIds = getGroupSpaceIds(brokenGroup);
    const askingWholeSet = brokenIds.every((id) => offer.requestPropertyIds.includes(id));

    if (diff === 'hard') {
      const upgradesMonopoly =
        impact.botGainedMonopolies.length > 0 &&
        impact.bestBotGainROI >= impact.maxBotBrokenROI + 0.08 &&
        impact.bestBotGainROI >= impact.bestRivalGainROI &&
        (evDelta ? evDelta.botEVGain > 0 && evDelta.botEVGain >= evDelta.rivalEVGain * 0.85 : true);

      if (!upgradesMonopoly) {
        return {
          action: 'reject',
          reason: askingWholeSet
            ? `Not selling my ${brokenName} color set`
            : `Won't break my ${brokenName} color set`,
        };
      }
    }
  }

  // ── 2. HARD / MEDIUM STRATEGIC VETO: Handing rival a monopoly without getting one ─
  if (impact.rivalGainedMonopolies.length > 0 && impact.botGainedMonopolies.length === 0) {
    const rivalGroup = pickHighestRoiGroup(impact.rivalGainedMonopolies);
    const rivalGroupName = COLOR_GROUP_NAME[rivalGroup];

    if (diff === 'hard') {
      // Try a smart EV-calibrated mutual-monopoly counter-offer if rival holds our missing piece
      if (depth === 0) {
        const needed = findMonopolyCompletingDeedFromRival(
          state,
          bot.id,
          human.id,
          offer.offerPropertyIds,
          offer.requestPropertyIds,
        );
        if (
          needed &&
          (COLOR_GROUP_ROI[needed.group] + 0.14 >= COLOR_GROUP_ROI[rivalGroup] ||
            impact.areCoalitionPair)
        ) {
          const rivalGroupTotal = getGroupBaseTotal(rivalGroup);
          const botGroupTotal = getGroupBaseTotal(needed.group);
          const roiDiff = COLOR_GROUP_ROI[rivalGroup] - COLOR_GROUP_ROI[needed.group];
          const botHouseCost = ZAMBIA_BOARD[getGroupSpaceIds(needed.group)[0]]?.houseCost ?? 1000;
          const buildCashNeeded = Math.max(0, botHouseCost * 2 + 400 - bot.cash);

          const extraAsk = Math.max(
            0,
            Math.ceil(
              (Math.max(0, (rivalGroupTotal - botGroupTotal) * 0.65) +
                Math.max(0, roiDiff) * 3600 +
                buildCashNeeded * 0.5) /
                100,
            ) * 100,
          );
          const counterOfferCash = Math.min(human.cash, Math.max(offer.offerCash, extraAsk));

          const candidateCounter: TradeOffer = {
            ...offer,
            id: `counter-${Date.now()}`,
            offerPropertyIds: [...offer.offerPropertyIds, needed.spaceId],
            offerCash: counterOfferCash,
            requestCash: extraAsk > 0 ? 0 : offer.requestCash,
          };

          if (
            analyzeTradeImpact(state, candidateCounter).botBrokenMonopolies.length === 0 &&
            evaluateBotTradeResponse(state, candidateCounter, depth + 1).action === 'accept'
          ) {
            const cashNote =
              counterOfferCash > offer.offerCash
                ? ` + ${formatKwacha(counterOfferCash)} to fund builds`
                : '';
            return {
              action: 'counter',
              counterOffer: candidateCounter,
              reason: `Need ${ZAMBIA_BOARD[needed.spaceId].shortName} to complete my ${COLOR_GROUP_NAME[needed.group]} set${cashNote}`,
            };
          }
        }
      }

      return {
        action: 'reject',
        reason: impact.rivalIsLeader
          ? `Not feeding table leader ${human.name} the ${rivalGroupName} monopoly`
          : `Not handing you the ${rivalGroupName} monopoly without a color set in return`,
      };
    }

    if (diff === 'medium' && depth === 0) {
      const needed = findMonopolyCompletingDeedFromRival(
        state,
        bot.id,
        human.id,
        offer.offerPropertyIds,
        offer.requestPropertyIds,
      );
      if (needed && !offer.offerPropertyIds.includes(needed.spaceId)) {
        const candidateCounter: TradeOffer = {
          ...offer,
          id: `counter-${Date.now()}`,
          offerPropertyIds: [...offer.offerPropertyIds, needed.spaceId],
          requestCash: 0,
        };
        return {
          action: 'counter',
          counterOffer: candidateCounter,
          reason: `Want ${ZAMBIA_BOARD[needed.spaceId].shortName} in return for ${rivalGroupName}`,
        };
      }
    }
  }

  // ── 3. Compute holistic incoming & outgoing values (with Markov EV + strategic surcharges)
  const threat = diff === 'hard' ? computeBoardThreatProfile(state, bot.id) : null;
  const jailCardVal =
    diff === 'hard'
      ? threat && threat.expectedPostJailLoss >= 800
        ? 850
        : 550
      : 450;

  let incomingValue = offer.offerCash + offer.offerJailCards * jailCardVal;
  for (const id of offer.offerPropertyIds) {
    const prop = state.properties[id];
    const val = evaluatePropertyValue(state, bot.id, id, 'acquire', undefined, standings);
    incomingValue += prop?.mortgaged ? Math.round(val * 0.55) : val;
  }
  for (const g of impact.botGainedMonopolies) {
    const groupBase = getGroupBaseTotal(g);
    const weight = diff === 'hard' ? getHardGroupWeight(g) : COLOR_GROUP_ROI[g];
    const bonusMult = diff === 'hard' ? 0.98 : diff === 'medium' ? 0.65 : 0.35;
    incomingValue += Math.round(groupBase * bonusMult * weight);
  }
  // On Hard, credit real simulated 10-turn Markov EV gain when completing a monopoly
  if (diff === 'hard' && evDelta && impact.botGainedMonopolies.length > 0 && evDelta.botEVGain > 0) {
    incomingValue += Math.min(3200, Math.round(evDelta.botEVGain * 0.22));
  }

  let outgoingValue = offer.requestCash + offer.requestJailCards * jailCardVal;
  for (const id of offer.requestPropertyIds) {
    const prop = state.properties[id];
    const val = evaluatePropertyValue(state, bot.id, id, 'give', offer.fromPlayerId, standings);
    outgoingValue += prop?.mortgaged ? Math.round(val * 0.65) : val;
  }

  let primaryRejectReason = 'Offer is too low to make a deal';

  // Penalty for breaking bot's own completed color set
  if (impact.botBrokenMonopolies.length > 0) {
    const brokenGroup = pickHighestRoiGroup(impact.botBrokenMonopolies);
    for (const g of impact.botBrokenMonopolies) {
      const groupBase = getGroupBaseTotal(g);
      const breakMult = diff === 'hard' ? 1.6 : diff === 'medium' ? 1.45 : 0.75;
      outgoingValue += Math.round(groupBase * breakMult * COLOR_GROUP_ROI[g]);
    }
    primaryRejectReason = `Won't break up my ${COLOR_GROUP_NAME[brokenGroup]} set for that`;
  }

  // Penalty for handing rival a monopoly (catches 1-, 2-, and 3-property transfers atomically!)
  if (impact.rivalGainedMonopolies.length > 0) {
    const rivalGroup = pickHighestRoiGroup(impact.rivalGainedMonopolies);
    const rivalGroupName = COLOR_GROUP_NAME[rivalGroup];
    for (const g of impact.rivalGainedMonopolies) {
      const groupBase = getGroupBaseTotal(g);
      const grantMult =
        impact.botGainedMonopolies.length === 0
          ? diff === 'hard'
            ? 1.85
            : diff === 'medium'
              ? 1.25
              : 0.45
          : diff === 'hard'
            ? impact.areCoalitionPair
              ? 0.34
              : 0.46
            : diff === 'medium'
              ? 0.4
              : 0.2;
      outgoingValue += Math.round(groupBase * grantMult * COLOR_GROUP_ROI[g]);
    }
    primaryRejectReason = `Too risky to hand you the ${rivalGroupName} monopoly`;

    // Mutual monopoly swap: ROI & Markov 10-turn EV asymmetry checks
    if (impact.botGainedMonopolies.length > 0) {
      const botGroup = pickHighestRoiGroup(impact.botGainedMonopolies);
      const botGroupName = COLOR_GROUP_NAME[botGroup];
      const roiGap = impact.bestRivalGainROI - impact.bestBotGainROI;

      if (diff === 'hard' && roiGap > 0.09) {
        const roiPenaltyScale = impact.areCoalitionPair ? 1.45 : 2.3;
        outgoingValue += Math.round(getGroupBaseTotal(rivalGroup) * roiGap * roiPenaltyScale);
        primaryRejectReason = `${rivalGroupName} out-earns ${botGroupName} — need cash to balance the swap`;
      } else if (diff === 'medium' && roiGap > 0.16) {
        outgoingValue += Math.round(getGroupBaseTotal(rivalGroup) * roiGap * 1.3);
        primaryRejectReason = `${rivalGroupName} is stronger than ${botGroupName}`;
      }

      // Exact Markov 10-turn EV + Post-Trade Buildability Symmetry (Hard only)
      if (diff === 'hard' && evDelta) {
        // Scale down by 0.5 since net-EV differences count both income gain and expense rise
        const evGap = Math.round((evDelta.rivalEVGain - evDelta.botEVGain) * 0.5);
        const evTolerance = impact.areCoalitionPair ? 1600 : 1100;
        if (evGap > evTolerance) {
          outgoingValue += Math.min(3500, Math.round((evGap - evTolerance) * 0.42));
          primaryRejectReason = `${rivalGroupName} projects much stronger 10-turn rent than ${botGroupName}`;
        }

        // Liquidity trap guard: rival can build immediately while bot can't even build 2 houses!
        if (evDelta.rivalCanBuildAfter && !evDelta.botCanBuildAfter) {
          const botIds = getGroupSpaceIds(botGroup);
          const botHouseCost = ZAMBIA_BOARD[botIds[0]]?.houseCost ?? 1000;
          const buildGap = Math.max(800, botHouseCost * 2);
          outgoingValue += Math.round(buildGap * (impact.areCoalitionPair ? 0.55 : 0.85));
          primaryRejectReason = `I'd be too short on cash to build on ${botGroupName} while you build on ${rivalGroupName}`;
        }
      }
    }

    // Fair table-leader awareness surcharge (blocks whoever is #1, human or bot!)
    if (impact.rivalIsLeader && (diff === 'hard' || diff === 'medium')) {
      const leaderFactor = diff === 'hard' ? 0.42 : 0.2;
      outgoingValue += Math.round(getGroupBaseTotal(rivalGroup) * leaderFactor);
      if (diff === 'hard' && impact.bestRivalGainROI >= impact.bestBotGainROI) {
        primaryRejectReason = `Not feeding table leader ${human.name} the ${rivalGroupName} monopoly`;
      }
    }

    // Post-trade immediate house-building threat surcharge (Hard & Medium)
    // On Hard mutual monopoly swaps, only penalize when rival has a REAL build asymmetry (e.g. rival builds far more or bot can't build!)
    if (impact.rivalCanBuildImmediately && impact.rivalBuildThreatGroup) {
      const threatGroup = impact.rivalBuildThreatGroup;
      const ids = getGroupSpaceIds(threatGroup);
      const houseCost = ZAMBIA_BOARD[ids[0]]?.houseCost ?? 1000;
      const isBalancedMutualBuild =
        diff === 'hard' &&
        impact.botGainedMonopolies.length > 0 &&
        evDelta !== null &&
        evDelta.botCanBuildAfter &&
        (evDelta.rivalImmediateHouses <= evDelta.botImmediateHouses + 3 ||
          evDelta.botImmediateHouses >= 6);

      if (!isBalancedMutualBuild) {
        const threatScale =
          diff === 'hard'
            ? impact.areCoalitionPair
              ? 0.55
              : 1.15
            : diff === 'medium'
              ? 0.6
              : 0;
        const buildThreatSurcharge = Math.round(houseCost * ids.length * threatScale);
        if (buildThreatSurcharge > 0) {
          outgoingValue += buildThreatSurcharge;
          if (diff === 'hard') {
            primaryRejectReason = `You'd still have ${formatKwacha(impact.rivalPostCash)} to rush houses on ${COLOR_GROUP_NAME[threatGroup]}`;
          }
        }
      }
    }
  }

  // ── 4. Hard Anti-Exploit Defenses: Junk-Deed Bypass & 2-of-3 Setup Guard ────────
  if (diff === 'hard') {
    // Junk-deed bypass defense: pure cash OR filler deeds with zero strategic progress
    const isPseudoCashBuyout =
      offer.requestPropertyIds.length > 0 &&
      (impact.isPureCashBuyout || !impact.incomingHasStrategicValue);

    if (isPseudoCashBuyout && !impact.botIsDesperate && impact.givesStrategicPiece) {
      outgoingValue = Math.round(outgoingValue * 1.48);
      if (primaryRejectReason === 'Offer is too low to make a deal') {
        primaryRejectReason = impact.isPureCashBuyout
          ? 'Not selling key properties for cash alone'
          : 'Not trading key deeds for filler properties and cash';
      }
    }

    // 2-of-3 setup guard: don't cheaply hand rival a 2-of-3 high-traffic setup or break our own
    if (
      impact.givesRivalHighTrafficPair &&
      !impact.incomingHasStrategicValue &&
      impact.botGainedMonopolies.length === 0
    ) {
      const g = impact.givesRivalHighTrafficPair;
      const leaderBoost = impact.rivalIsLeader ? 1.35 : 1.0;
      outgoingValue += Math.round(getGroupBaseTotal(g) * 0.42 * leaderBoost);
      if (primaryRejectReason === 'Offer is too low to make a deal') {
        primaryRejectReason = `Not handing you a 2-of-3 setup on ${COLOR_GROUP_NAME[g]} without real equity back`;
      }
    }

    if (
      impact.breaksBotHighTrafficPair &&
      impact.botGainedMonopolies.length === 0 &&
      !impact.incomingHasStrategicValue
    ) {
      const g = impact.breaksBotHighTrafficPair;
      outgoingValue += Math.round(getGroupBaseTotal(g) * 0.5);
      if (primaryRejectReason === 'Offer is too low to make a deal') {
        primaryRejectReason = `Won't break my ${COLOR_GROUP_NAME[g]} pair without a stronger set in return`;
      }
    }
  } else if (diff === 'medium') {
    if (impact.isPureCashBuyout && !impact.botIsDesperate && impact.givesStrategicPiece) {
      outgoingValue = Math.round(outgoingValue * 1.18);
    }
  }

  // ── 5. Acceptance threshold (Smart Hard archetypes stay tough; coalition eases trailing swaps)
  let acceptThreshold: number;
  if (diff === 'hard' && hardArch) {
    const baseHard = 1.07 + hardArch.tradeFirmness;
    const coalitionShift =
      impact.areCoalitionPair &&
      (impact.botGainedMonopolies.length > 0 || impact.incomingHasStrategicValue)
        ? hardArch.coalitionBonus - 0.05
        : 0;
    acceptThreshold = Math.max(0.98, baseHard + coalitionShift);
  } else {
    const baseAcceptThreshold = diff === 'easy' ? 0.85 : 1.0;
    const minThreshold = diff === 'medium' ? 0.96 : 0.78;
    acceptThreshold = Math.max(minThreshold, baseAcceptThreshold + traits.tradeThresholdDelta);
  }

  if (
    incomingValue >= outgoingValue * acceptThreshold &&
    (incomingValue > 0 || outgoingValue === 0)
  ) {
    return { action: 'accept' };
  }

  // Stop recursion when verifying counter-offers
  if (depth >= 1) {
    return { action: 'reject', reason: primaryRejectReason };
  }

  // Easy bots rarely counter aggressively — if far below 55%, simply decline
  if (diff === 'easy' && incomingValue < outgoingValue * 0.55) {
    return { action: 'reject', reason: primaryRejectReason };
  }

  // ── 6. Smart Counter-Offer Construction ─────────────────────────────────────────
  const targetMarkup =
    diff === 'hard'
      ? Math.max(1.03, acceptThreshold + 0.04)
      : diff === 'medium'
        ? 1.04
        : 0.92;
  const desiredIncoming = Math.ceil((outgoingValue * targetMarkup) / 100) * 100;
  const gap = Math.max(100, desiredIncoming - incomingValue);

  let nextRequestCash = offer.requestCash;
  let remainingGap = gap;
  if (nextRequestCash > 0) {
    const cut = Math.min(nextRequestCash, remainingGap);
    nextRequestCash = Math.max(0, Math.floor((nextRequestCash - cut) / 100) * 100);
    remainingGap = Math.max(0, remainingGap - cut);
  }

  let nextOfferCash = offer.offerCash;
  const nextOfferProps = [...offer.offerPropertyIds];
  let counterReason = 'Proposed a fairer counter-offer';

  // On Hard/Medium: if asked for strategic pieces without real deeds back, pull a monopoly or setup deed first!
  if (
    remainingGap > 0 &&
    (diff === 'hard' || diff === 'medium') &&
    (impact.isPureCashBuyout || (diff === 'hard' && !impact.incomingHasStrategicValue)) &&
    impact.givesStrategicPiece
  ) {
    const needed = findMonopolyCompletingDeedFromRival(
      state,
      bot.id,
      human.id,
      nextOfferProps,
      offer.requestPropertyIds,
    );
    if (needed) {
      const pickVal = evaluatePropertyValue(state, bot.id, needed.spaceId, 'acquire');
      nextOfferProps.push(needed.spaceId);
      remainingGap = Math.max(0, remainingGap - pickVal);
      counterReason = `Add ${ZAMBIA_BOARD[needed.spaceId].shortName} to complete my ${COLOR_GROUP_NAME[needed.group]} set`;
    } else if (diff === 'hard') {
      const setupPick = findSetupDeedFromRival(
        state,
        bot.id,
        human.id,
        nextOfferProps,
        offer.requestPropertyIds,
      );
      if (setupPick) {
        const pickVal = evaluatePropertyValue(state, bot.id, setupPick.spaceId, 'acquire');
        nextOfferProps.push(setupPick.spaceId);
        remainingGap = Math.max(0, remainingGap - pickVal);
        counterReason = `Include ${ZAMBIA_BOARD[setupPick.spaceId].shortName} (${COLOR_GROUP_NAME[setupPick.group]}) to make it worth my while`;
      }
    }
  }

  if (remainingGap > 0) {
    const extraNeeded = Math.ceil(remainingGap / 100) * 100;
    const maxExtra = Math.max(0, Math.floor((human.cash - nextOfferCash) / 100) * 100);
    if (extraNeeded <= maxExtra && extraNeeded <= Math.max(outgoingValue * 1.35, 4000)) {
      nextOfferCash += extraNeeded;
      remainingGap = 0;
      if (counterReason === 'Proposed a fairer counter-offer' && diff === 'hard') {
        counterReason = `Need ${formatKwacha(nextOfferCash)} to balance board value`;
      }
    }
  }

  if (remainingGap > 0) {
    const candidateDeeds = ZAMBIA_BOARD.filter(
      (sp) => isPropertyTradable(state, sp.id, human.id) && !nextOfferProps.includes(sp.id),
    ).sort((a, b) => {
      const valA = evaluatePropertyValue(state, bot.id, a.id, 'acquire');
      const valB = evaluatePropertyValue(state, bot.id, b.id, 'acquire');
      return Math.abs(valA - remainingGap) - Math.abs(valB - remainingGap);
    });

    if (candidateDeeds.length > 0) {
      const pick = candidateDeeds[0];
      const pickVal = evaluatePropertyValue(state, bot.id, pick.id, 'acquire');
      if (pickVal >= remainingGap * 0.65) {
        nextOfferProps.push(pick.id);
        const overshoot = pickVal - remainingGap;
        if (overshoot >= 300 && bot.cash - nextRequestCash >= overshoot + 1000) {
          nextRequestCash += Math.floor(overshoot / 100) * 100;
        }
        remainingGap = 0;
        if (counterReason === 'Proposed a fairer counter-offer' && diff === 'hard') {
          counterReason = `Throw in ${pick.shortName} and we have a deal`;
        }
      }
    }
  }

  const changed =
    nextOfferCash !== offer.offerCash ||
    nextRequestCash !== offer.requestCash ||
    nextOfferProps.length !== offer.offerPropertyIds.length;

  if (remainingGap === 0 && changed) {
    const counterOffer: TradeOffer = {
      ...offer,
      id: `counter-${Date.now()}`,
      offerCash: nextOfferCash,
      offerPropertyIds: nextOfferProps,
      requestCash: nextRequestCash,
    };
    // On Hard, always verify our own counter-offer passes our own evaluation!
    if (
      diff !== 'hard' ||
      evaluateBotTradeResponse(state, counterOffer, depth + 1).action === 'accept'
    ) {
      return {
        action: 'counter',
        counterOffer,
        reason: counterReason,
      };
    }
  }

  return {
    action: 'reject',
    reason: primaryRejectReason,
  };
}

/* ============================================================================
 * FULL TYCOON DEALMAKER ENGINE (HARD DIFFICULTY)
 * ============================================================================ */

export interface ScoredDealCandidate {
  offer: TradeOffer;
  score: number;
  kind: 'mutual_monopoly' | 'bridge_step' | 'setup_swap' | 'monopoly_package' | 'airport_set' | 'desperation_snipe';
}

function isDealBlockedByRejectionMemory(state: GameState, offer: TradeOffer): boolean {
  const sig = getTradeOfferSignature(offer);
  const mem = state.rejectedBotDeals?.[sig];
  if (!mem) return false;
  // Wait 8 turns unless we genuinely sweetened net cash by at least K500
  if (state.turnNumber - mem.turn >= 8) return false;
  const newSweetener = Math.max(offer.offerCash - offer.requestCash, 0);
  return newSweetener < mem.cashSweetener + 500;
}

function getBotSurplusDeeds(
  state: GameState,
  botId: string,
  excludeIds: number[] = [],
): number[] {
  const excluded = new Set(excludeIds);
  const surplus: number[] = [];
  for (const sp of ZAMBIA_BOARD) {
    if (excluded.has(sp.id)) continue;
    if (!isPropertyTradable(state, sp.id, botId)) continue;
    if (sp.colorGroup) {
      const gIds = getGroupSpaceIds(sp.colorGroup);
      const ownedInG = gIds.filter((id) => state.properties[id]?.ownerId === botId).length;
      if (ownedInG >= gIds.length - 1) continue; // Never offer our own monopoly or N-1 set
    }
    surplus.push(sp.id);
  }
  return surplus;
}

/**
 * Generates and ranks Hard bot deal candidates across ALL active rivals (bots & humans):
 *  1. Mutual Monopoly Swaps (1v1, 2v1, 2v2 + EV-calibrated cash equalizer)
 *  2. 2-Step Bridge Trades ("swap with B so I can finish my monopoly with C")
 *  3. 1->2 Setup Consolidation Swaps (cracks 1-1-1 split boards)
 *  4. Multi-Asset Monopoly Completion Packages (1-2 deeds + cash + Jail pass)
 *  5. Airport Set Consolidation & Cash-Squeeze Snipes
 */
export function findHardBotDealCandidates(state: GameState, bot: Player): ScoredDealCandidate[] {
  const arch = getHardArchetypeWeights(bot);
  const standings = analyzeTableStandings(state);
  const rivals = state.players.filter((p) => !p.bankrupt && p.id !== bot.id);
  if (rivals.length === 0) return [];

  const candidates: ScoredDealCandidate[] = [];
  const seenKeys = new Set<string>();
  const minCashAfter = Math.max(400, Math.round(700 * arch.reserveScale));

  const pushCandidate = (
    offer: TradeOffer,
    score: number,
    kind: ScoredDealCandidate['kind'],
  ) => {
    if (offer.offerCash < 0 || offer.requestCash < 0) return;
    if (offer.offerCash > bot.cash) return;
    const target = getPlayerById(state, offer.toPlayerId);
    if (!target || offer.requestCash > target.cash) return;
    if (isDealBlockedByRejectionMemory(state, offer)) return;

    const key = `${getTradeOfferSignature(offer)}:${offer.offerCash}:${offer.requestCash}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);

    // Self-check: make sure bot itself actually wants this deal!
    const selfEval = evaluateBotTradeResponse(state, flipOfferPerspective(offer), 1, standings);
    if (selfEval.action !== 'accept') return;

    candidates.push({ offer, score, kind });
  };

  for (const rival of rivals) {
    const rivalIsLeader = standings.isClearLeader(rival.id);
    const isCoalition = standings.areTrailingCoalitionPair(bot.id, rival.id);

    // ── ARCHETYPE 1: Mutual Monopoly Swaps (supports 1v1, 2v1, and 2v2!) ──────────
    const botCompletable: Array<{ group: ColorGroup; needIds: number[]; weight: number }> = [];
    const rivalCompletable: Array<{ group: ColorGroup; giveIds: number[]; weight: number }> = [];

    for (const group of ALL_COLOR_GROUPS) {
      const ids = getGroupSpaceIds(group);
      const botIds = ids.filter((id) => state.properties[id]?.ownerId === bot.id);
      const rivalIds = ids.filter((id) => state.properties[id]?.ownerId === rival.id);
      if (botIds.length + rivalIds.length !== ids.length) continue;
      if (botIds.length === 0 || rivalIds.length === 0) continue;

      if (rivalIds.every((id) => isPropertyTradable(state, id, rival.id))) {
        botCompletable.push({
          group,
          needIds: rivalIds,
          weight: getHardGroupWeight(group),
        });
      }
      if (botIds.every((id) => isPropertyTradable(state, id, bot.id))) {
        rivalCompletable.push({
          group,
          giveIds: botIds,
          weight: getHardGroupWeight(group),
        });
      }
    }

    for (const bc of botCompletable) {
      for (const rc of rivalCompletable) {
        if (bc.group === rc.group) continue;
        // Don't feed the clear table leader a stronger monopoly
        if (rivalIsLeader && rc.weight > bc.weight + 0.04) continue;

        // Price mutual monopoly swaps by real ROI/landing power rather than raw face price
        const botGroupPower =
          getGroupBaseTotal(bc.group) * bc.weight + COLOR_GROUP_ROI[bc.group] * 3200;
        const rivalGroupPower =
          getGroupBaseTotal(rc.group) * rc.weight + COLOR_GROUP_ROI[rc.group] * 3200;
        const diffVal = Math.round((botGroupPower - rivalGroupPower) * 0.45);

        let offerCash = 0;
        let requestCash = 0;
        if (diffVal > 200) {
          offerCash = Math.min(
            Math.max(0, Math.floor((bot.cash - minCashAfter) / 100) * 100),
            Math.ceil(diffVal / 100) * 100,
          );
        } else if (diffVal < -200) {
          requestCash = Math.min(
            Math.max(0, Math.floor((rival.cash - 500) / 100) * 100),
            Math.floor(Math.abs(diffVal) / 100) * 100,
          );
        }

        const baseOffer: TradeOffer = {
          id: `hard-mm-${Date.now()}-${bot.id}-${rival.id}`,
          fromPlayerId: bot.id,
          toPlayerId: rival.id,
          offerCash,
          offerPropertyIds: rc.giveIds,
          offerJailCards: 0,
          requestCash,
          requestPropertyIds: bc.needIds,
          requestJailCards: 0,
        };

        const ev = evaluateTradeEVDelta(state, flipOfferPerspective(baseOffer));
        const coalitionBoost = isCoalition ? 2200 : 0;
        // In flipped perspective: toPlayerId === bot.id, so botEVGain & botCanBuildAfter are OUR stats!
        const buildBoost = ev.botCanBuildAfter ? 1200 : 0;
        const score =
          8000 +
          bc.weight * 2500 +
          ev.botEVGain * 0.55 -
          ev.rivalEVGain * 0.15 +
          coalitionBoost +
          buildBoost;
        pushCandidate(baseOffer, score, 'mutual_monopoly');

        // Also offer a cash-sweetened variant if bot has surplus liquidity to grease the deal!
        if (bot.cash - (offerCash + 600) >= minCashAfter && requestCash === 0) {
          pushCandidate(
            {
              ...baseOffer,
              id: `hard-mm-sw-${Date.now()}-${bot.id}-${rival.id}`,
              offerCash: offerCash + 600,
            },
            score - 180,
            'mutual_monopoly',
          );
        }
      }
    }

    // ── ARCHETYPE 2: 2-Step Bridge Trade Planner ("Swap w/ B → Finish w/ C") ──────
    for (const goalGroup of ALL_COLOR_GROUPS) {
      const goalIds = getGroupSpaceIds(goalGroup);
      const botGoalCount = goalIds.filter((id) => state.properties[id]?.ownerId === bot.id).length;
      if (botGoalCount !== goalIds.length - 1) continue;

      const missingGoalId = goalIds.find((id) => state.properties[id]?.ownerId !== bot.id);
      if (missingGoalId === undefined) continue;
      const holderCId = state.properties[missingGoalId]?.ownerId;
      if (!holderCId || holderCId === bot.id || holderCId === rival.id) continue;
      const holderC = getPlayerById(state, holderCId);
      if (!holderC || holderC.bankrupt) continue;
      if (!isPropertyTradable(state, missingGoalId, holderC.id)) continue;

      // Find a deed owned by `rival` (Player B) that Player C wants to finish a set!
      for (const cGroup of ALL_COLOR_GROUPS) {
        if (cGroup === goalGroup) continue;
        const cIds = getGroupSpaceIds(cGroup);
        const cOwned = cIds.filter((id) => state.properties[id]?.ownerId === holderC.id).length;
        if (cOwned < cIds.length - 1) continue;

        const bridgeDeedId = cIds.find(
          (id) =>
            state.properties[id]?.ownerId === rival.id &&
            isPropertyTradable(state, id, rival.id),
        );
        if (bridgeDeedId === undefined) continue;

        // Now find what `bot` can give `rival` (Player B) in exchange for `bridgeDeedId`
        const surplusForB = getBotSurplusDeeds(state, bot.id, [bridgeDeedId]);
        const usefulForB = surplusForB.find((sid) => {
          const sp = ZAMBIA_BOARD[sid];
          if (!sp.colorGroup) return false;
          const gIds = getGroupSpaceIds(sp.colorGroup);
          const bCount = gIds.filter((id) => state.properties[id]?.ownerId === rival.id).length;
          return bCount >= 1;
        });

        const bridgePrice = ZAMBIA_BOARD[bridgeDeedId].price ?? 1200;
        const givenPrice = usefulForB !== undefined ? (ZAMBIA_BOARD[usefulForB].price ?? 0) : 0;
        const targetVal = Math.round(bridgePrice * 1.35);
        const cashDiff = targetVal - givenPrice;

        let offerCash = 0;
        let requestCash = 0;
        if (cashDiff > 0) {
          offerCash = Math.ceil(cashDiff / 100) * 100;
          if (bot.cash - offerCash < minCashAfter) continue;
        } else if (cashDiff < -300) {
          requestCash = Math.min(
            Math.floor(Math.abs(cashDiff) / 100) * 100,
            Math.max(0, Math.floor((rival.cash - 500) / 100) * 100),
          );
        }

        const bridgeOffer: TradeOffer = {
          id: `hard-bridge-${Date.now()}-${bot.id}-${rival.id}`,
          fromPlayerId: bot.id,
          toPlayerId: rival.id,
          offerCash,
          offerPropertyIds: usefulForB !== undefined ? [usefulForB] : [],
          offerJailCards: 0,
          requestCash,
          requestPropertyIds: [bridgeDeedId],
          requestJailCards: 0,
        };

        // Bypass strict self-check for bridge trades only if the bridge deed truly unlocks goalGroup with C!
        if (
          bridgeOffer.offerCash <= bot.cash &&
          bridgeOffer.requestCash <= rival.cash &&
          !isDealBlockedByRejectionMemory(state, bridgeOffer)
        ) {
          const key = `${getTradeOfferSignature(bridgeOffer)}:${bridgeOffer.offerCash}:${bridgeOffer.requestCash}`;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            candidates.push({
              offer: bridgeOffer,
              score: Math.round((6200 + getHardGroupWeight(goalGroup) * 1800) * arch.dealCreativity),
              kind: 'bridge_step',
            });
          }
        }
      }
    }

    // ── ARCHETYPE 3: 1->2 Setup Consolidation Swaps (Cracks 1-1-1 Split Boards!) ──
    const botSingles: Array<{ spaceId: number; group: ColorGroup; weight: number }> = [];
    const rivalSinglesForBot: Array<{ spaceId: number; group: ColorGroup; weight: number }> = [];

    for (const group of ALL_COLOR_GROUPS) {
      const ids = getGroupSpaceIds(group);
      if (ids.length !== 3) continue;
      const botIds = ids.filter((id) => state.properties[id]?.ownerId === bot.id);
      const rivalIds = ids.filter((id) => state.properties[id]?.ownerId === rival.id);
      if (botIds.length !== 1 || rivalIds.length !== 1) continue;

      // Both players hold 1 of this 3-card color group — prime for 1->2 consolidation!
      if (isPropertyTradable(state, botIds[0], bot.id)) {
        botSingles.push({ spaceId: botIds[0], group, weight: getHardGroupWeight(group) });
      }
      if (isPropertyTradable(state, rivalIds[0], rival.id)) {
        rivalSinglesForBot.push({ spaceId: rivalIds[0], group, weight: getHardGroupWeight(group) });
      }
    }

    // Sort singles by weight and cap to top 3 per side for fast, high-value setup swaps
    rivalSinglesForBot.sort((a, b) => b.weight - a.weight);
    botSingles.sort((a, b) => a.weight - b.weight);
    const topWantSingles = rivalSinglesForBot.slice(0, 3);
    const topGiveSingles = botSingles.slice(0, 3);

    for (const want of topWantSingles) {
      for (const give of topGiveSingles) {
        if (want.group === give.group) continue;
        // Prefer getting equal or better color group (or any strong setup swap in coalition!)
        if (rivalIsLeader && give.weight > want.weight) continue;
        if (!isCoalition && want.weight + 0.12 < give.weight) continue;

        const wantPrice = ZAMBIA_BOARD[want.spaceId].price ?? 1200;
        const givePrice = ZAMBIA_BOARD[give.spaceId].price ?? 1200;
        const priceDiff = Math.round((wantPrice * want.weight - givePrice * give.weight) * 0.55);

        let offerCash = 0;
        let requestCash = 0;
        if (priceDiff > 150) {
          offerCash = Math.min(
            Math.max(0, Math.floor((bot.cash - minCashAfter) / 100) * 100),
            Math.ceil(priceDiff / 100) * 100,
          );
        } else if (priceDiff < -150) {
          requestCash = Math.min(
            Math.max(0, Math.floor((rival.cash - 600) / 100) * 100),
            Math.floor(Math.abs(priceDiff) / 100) * 100,
          );
        }

        const setupOffer: TradeOffer = {
          id: `hard-setup-${Date.now()}-${bot.id}-${rival.id}`,
          fromPlayerId: bot.id,
          toPlayerId: rival.id,
          offerCash,
          offerPropertyIds: [give.spaceId],
          offerJailCards: 0,
          requestCash,
          requestPropertyIds: [want.spaceId],
          requestJailCards: 0,
        };

        const score = Math.round(
          (4200 + want.weight * 1400 + (isCoalition ? 900 : 0)) * arch.dealCreativity,
        );
        pushCandidate(setupOffer, score, 'setup_swap');
      }
    }

    // ── ARCHETYPE 4: Multi-Asset Monopoly Completion Package (1-2 Deeds + Cash + Jail) ─
    for (const group of ALL_COLOR_GROUPS) {
      const ids = getGroupSpaceIds(group);
      const botOwned = ids.filter((id) => state.properties[id]?.ownerId === bot.id).length;
      if (botOwned !== ids.length - 1) continue;

      const missingId = ids.find((id) => state.properties[id]?.ownerId !== bot.id);
      if (missingId === undefined) continue;
      if (state.properties[missingId]?.ownerId !== rival.id) continue;
      if (!isPropertyTradable(state, missingId, rival.id)) continue;

      const wantedSpace = ZAMBIA_BOARD[missingId];
      const basePrice = wantedSpace.price ?? 1200;
      const surplus = getBotSurplusDeeds(state, bot.id);

      // Rank bot's surplus deeds by usefulness to `rival` (advances rival's sets without giving leader a superior monopoly)
      const rankedSurplus = surplus
        .map((sid) => {
          const sp = ZAMBIA_BOARD[sid];
          let rivalFit = 0;
          if (sp.colorGroup) {
            const gIds = getGroupSpaceIds(sp.colorGroup);
            const rCount = gIds.filter((id) => state.properties[id]?.ownerId === rival.id).length;
            if (rCount === gIds.length - 1) {
              // Avoid handing a strictly stronger monopoly to leader here (Archetype 1 handles mutuals)
              if (rivalIsLeader && getHardGroupWeight(sp.colorGroup) > getHardGroupWeight(group)) {
                return { sid, rivalFit: -1 };
              }
              rivalFit = 3;
            } else if (rCount >= 1) {
              rivalFit = 2;
            }
          } else if (sp.type === 'airport') {
            const rAir = AIRPORT_IDS.filter((aid) => state.properties[aid]?.ownerId === rival.id).length;
            if (rAir >= 2) rivalFit = 2;
          }
          return { sid, rivalFit };
        })
        .filter((x) => x.rivalFit >= 0)
        .sort((a, b) => b.rivalFit - a.rivalFit);

      const bundleIds: number[] = [];
      for (const item of rankedSurplus) {
        if (bundleIds.length >= 2) break;
        if (item.rivalFit >= 2 || (bundleIds.length === 0 && item.rivalFit >= 1)) {
          bundleIds.push(item.sid);
        }
      }

      const bundleBase = bundleIds.reduce((s, id) => s + (ZAMBIA_BOARD[id].price ?? 0), 0);
      const isRivalCashStrapped = rival.cash < 1500;
      const targetMult = isRivalCashStrapped ? 1.7 : rival.isBot ? 1.55 : 1.65;
      const targetVal = Math.round(basePrice * targetMult * getHardGroupWeight(group));
      const cashNeed = Math.max(0, targetVal - bundleBase);
      const maxAffordableCash = Math.max(0, Math.floor((bot.cash - minCashAfter) / 100) * 100);
      const offerCash = Math.min(maxAffordableCash, Math.ceil(cashNeed / 100) * 100);
      const offerJail = bot.getOutOfJailCards > 0 && offerCash < cashNeed ? 1 : 0;

      if (bundleIds.length > 0 || offerCash >= Math.round(basePrice * 1.2)) {
        const pkgOffer: TradeOffer = {
          id: `hard-pkg-${Date.now()}-${bot.id}-${rival.id}`,
          fromPlayerId: bot.id,
          toPlayerId: rival.id,
          offerCash,
          offerPropertyIds: bundleIds,
          offerJailCards: offerJail,
          requestCash: 0,
          requestPropertyIds: [missingId],
          requestJailCards: 0,
        };
        const kind: ScoredDealCandidate['kind'] = isRivalCashStrapped
          ? 'desperation_snipe'
          : 'monopoly_package';
        const score =
          5400 +
          getHardGroupWeight(group) * 1600 +
          (isRivalCashStrapped ? 900 : 0) +
          bundleIds.length * 350;
        pushCandidate(pkgOffer, score, kind);
      }
    }

    // ── ARCHETYPE 5: Airport Consolidation (3rd/4th Airport) ──────────────────────
    const botAirports = AIRPORT_IDS.filter((id) => state.properties[id]?.ownerId === bot.id).length;
    const rivalAirports = AIRPORT_IDS.filter(
      (id) => state.properties[id]?.ownerId === rival.id && isPropertyTradable(state, id, rival.id),
    );
    if (botAirports >= 2 && rivalAirports.length === 1) {
      const targetAirport = rivalAirports[0];
      const surplus = getBotSurplusDeeds(state, bot.id);
      const useful = surplus.find((sid) => {
        const g = ZAMBIA_BOARD[sid].colorGroup;
        if (!g) return false;
        const gIds = getGroupSpaceIds(g);
        const rCount = gIds.filter((id) => state.properties[id]?.ownerId === rival.id).length;
        return rCount >= 1 && rCount < gIds.length - 1;
      });
      const offerPropIds = useful !== undefined ? [useful] : [];
      const givenVal = useful !== undefined ? (ZAMBIA_BOARD[useful].price ?? 0) : 0;
      const desired = Math.round(2000 * (botAirports === 3 ? 1.45 : 1.25));
      const cashNeed = Math.max(0, desired - givenVal);
      const offerCash = Math.min(
        Math.max(0, Math.floor((bot.cash - minCashAfter) / 100) * 100),
        Math.ceil(cashNeed / 100) * 100,
      );
      if (offerPropIds.length > 0 || offerCash >= 2200) {
        pushCandidate(
          {
            id: `hard-air-${Date.now()}-${bot.id}-${rival.id}`,
            fromPlayerId: bot.id,
            toPlayerId: rival.id,
            offerCash,
            offerPropertyIds: offerPropIds,
            offerJailCards: 0,
            requestCash: 0,
            requestPropertyIds: [targetAirport],
            requestJailCards: 0,
          },
          Math.round(3400 * arch.airportPreference),
          'airport_set',
        );
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

/**
 * Full 2-round Bot-to-Bot Negotiation Loop:
 * Tries ranked bot-targeting candidates in order. If the target bot replies with a counter-offer,
 * the proposing bot evaluates the counter (and can even counter once more!) instead of discarding it.
 */
export function negotiateBotToBotTrade(
  state: GameState,
  bot: Player,
  candidates: ScoredDealCandidate[],
): TradeOffer | null {
  const standings = analyzeTableStandings(state);
  const botTargets = candidates
    .filter((c) => {
      const target = getPlayerById(state, c.offer.toPlayerId);
      return Boolean(target && target.isBot && !target.bankrupt);
    })
    .slice(0, 8);

  for (const cand of botTargets) {
    // Round 1: Target bot evaluates proposer's offer
    const r1 = evaluateBotTradeResponse(state, cand.offer, 0, standings);
    if (r1.action === 'accept') {
      return cand.offer;
    }

    if (r1.action === 'counter') {
      const counter1 = r1.counterOffer;
      // Validate cash affordability on both sides
      const target = getPlayerById(state, counter1.toPlayerId);
      if (!target || counter1.offerCash > bot.cash || counter1.requestCash > target.cash) continue;

      // Proposer evaluates target's counter-offer
      const proposerView1 = flipOfferPerspective(counter1);
      const r2 = evaluateBotTradeResponse(state, proposerView1, 0, standings);
      if (r2.action === 'accept') {
        return counter1;
      }

      // Round 2: Proposer sends one final counter back to target
      if (r2.action === 'counter') {
        const finalOffer = flipOfferPerspective(r2.counterOffer);
        if (finalOffer.offerCash <= bot.cash && finalOffer.requestCash <= target.cash) {
          const r3 = evaluateBotTradeResponse(state, finalOffer, 1, standings);
          if (r3.action === 'accept') {
            return finalOffer;
          }
        }
      }
    }
  }

  return null;
}

/**
 * Proactive trade hunter for Medium and Hard bots:
 *  - Medium: simple single-deed N-1 trade hunter (kept friendly & beatable)
 *  - Hard: Full Tycoon Dealmaker (mutual monopolies, 2-step bridge trades, 1->2 setup swaps,
 *    multi-asset packages, airport sets & desperation snipes).
 */
export function findProactiveBotTrade(state: GameState, bot: Player): TradeOffer | null {
  const diff = getBotDifficulty(bot);
  if (diff === 'easy') return null;

  if (diff === 'hard') {
    const cooldown = 2;
    const lastTurn = state.lastBotTradeTurnByPlayer?.[bot.id] ?? -99;
    if (state.turnNumber - lastTurn < cooldown) return null;

    const candidates = findHardBotDealCandidates(state, bot);
    if (candidates.length === 0) return null;

    // Prefer a negotiable bot-to-bot deal or the highest-ranked human offer
    const agreedBotDeal = negotiateBotToBotTrade(state, bot, candidates);
    if (agreedBotDeal) return agreedBotDeal;

    const humanCandidate = candidates.find((c) => {
      const target = getPlayerById(state, c.offer.toPlayerId);
      return Boolean(target && !target.isBot);
    });
    return humanCandidate?.offer ?? null;
  }

  // Medium bot proactive trade logic (unchanged — relaxed & beatable)
  const traits = getPersonalityTraits(bot);
  const cooldown = Math.max(2, 4 + traits.proactiveTradeCooldownDelta);
  const lastTurn = state.lastBotTradeTurnByPlayer?.[bot.id] ?? -99;
  if (state.turnNumber - lastTurn < cooldown) return null;

  const groups: ColorGroup[] = [
    'orange',
    'red',
    'yellow',
    'lightblue',
    'pink',
    'green',
    'darkblue',
    'brown',
  ];

  for (const group of groups) {
    const ids = getGroupSpaceIds(group);
    const botOwnedIds = ids.filter((id) => state.properties[id]?.ownerId === bot.id);
    if (botOwnedIds.length !== ids.length - 1) continue;

    const missingId = ids.find((id) => state.properties[id]?.ownerId !== bot.id);
    if (missingId === undefined) continue;

    const targetOwnerId = state.properties[missingId]?.ownerId;
    if (!targetOwnerId || targetOwnerId === bot.id) continue;
    const targetPlayer = getPlayerById(state, targetOwnerId);
    if (!targetPlayer || targetPlayer.bankrupt) continue;
    if (!isPropertyTradable(state, missingId, targetPlayer.id)) continue;

    const wantedSpace = ZAMBIA_BOARD[missingId];
    const basePrice = wantedSpace.price ?? 1000;
    const wantedTargetValue = Math.round(basePrice * 1.18);

    const surplusDeeds = getBotSurplusDeeds(state, bot.id);
    let chosenSurplusId: number | null = null;
    for (const sid of surplusDeeds) {
      const sp = ZAMBIA_BOARD[sid];
      if (sp.colorGroup) {
        const gIds = getGroupSpaceIds(sp.colorGroup);
        const targetOwnsInG = gIds.filter(
          (id) => state.properties[id]?.ownerId === targetPlayer.id,
        ).length;
        if (targetOwnsInG > 0) {
          chosenSurplusId = sid;
          break;
        }
      }
    }

    const offerPropIds = chosenSurplusId !== null ? [chosenSurplusId] : [];
    const offeredPropBaseVal =
      chosenSurplusId !== null ? (ZAMBIA_BOARD[chosenSurplusId].price ?? 0) : 0;

    let offerCash = 0;
    let requestCash = 0;
    const diffVal = wantedTargetValue - offeredPropBaseVal;

    const minReserve = 1800;
    if (diffVal > 0) {
      offerCash = Math.ceil(diffVal / 100) * 100;
      if (bot.cash - offerCash < minReserve) continue;
    } else if (diffVal < -300) {
      const fairAsk = Math.floor(Math.abs(diffVal) / 100) * 100;
      requestCash = Math.min(
        fairAsk,
        Math.max(0, Math.floor((targetPlayer.cash - 500) / 100) * 100),
      );
    }

    if (offerPropIds.length === 0 && offerCash < Math.round(basePrice * 1.1)) continue;

    const offer: TradeOffer = {
      id: `bot-trade-${Date.now()}-${bot.id}`,
      fromPlayerId: bot.id,
      toPlayerId: targetPlayer.id,
      offerCash,
      offerPropertyIds: offerPropIds,
      offerJailCards: 0,
      requestCash,
      requestPropertyIds: [missingId],
      requestJailCards: 0,
    };
    if (isDealBlockedByRejectionMemory(state, offer)) continue;
    return offer;
  }

  return null;
}

/**
 * Performs a single discrete AI step for the active bot (or active bot bidder in an auction).
 * Returning a new GameState lets the UI animate each bot action smoothly on a timer!
 */
export function runBotStep(state: GameState): GameState | null {
  if (state.phase === 'GAME_OVER') return null;

  // ── 0. LIVE BOT-TO-BOT TRADE RESOLUTION (staged in pendingTrade so spectators can watch!) ─
  if (state.pendingTrade) {
    const recipient = getPlayerById(state, state.pendingTrade.toPlayerId);
    if (!recipient || !recipient.isBot) return null; // Waiting for a human player to respond
    const executed = executeTrade(state, state.pendingTrade);
    if (executed !== state) return executed;
    return dismissPendingTrade(state);
  }

  // ── 1. AUCTION PHASE ────────────────────────────────────────────────────────────
  if (state.phase === 'AUCTION' && state.auction) {
    const bidderId = state.auction.activeBidderIds[state.auction.currentBidderIndex];
    const bidder = getPlayerById(state, bidderId);
    if (!bidder || !bidder.isBot) return null;

    const diff = getBotDifficulty(bidder);
    const traits = getPersonalityTraits(bidder);
    const space = ZAMBIA_BOARD[state.auction.spaceId];
    const basePrice = space.price ?? 1000;
    const evalVal = evaluatePropertyValue(state, bidderId, state.auction.spaceId, 'acquire');

    if (diff === 'hard') {
      const arch = getHardArchetypeWeights(bidder);
      const standings = analyzeTableStandings(state);
      const otherActiveIds = state.auction.activeBidderIds.filter((id) => id !== bidderId);

      // Check if an active rival would complete a monopoly or 2-of-3 setup!
      let rivalThreatBoost = 1.0;
      let isCriticalBlock = false;
      let rivalIsLeader = false;
      if (space.colorGroup) {
        const gIds = getGroupSpaceIds(space.colorGroup);
        for (const oppId of otherActiveIds) {
          const oppOwned = gIds.filter((id) => state.properties[id]?.ownerId === oppId).length;
          const oppLeader = standings.isClearLeader(oppId);
          if (oppLeader) rivalIsLeader = true;
          if (oppOwned === gIds.length - 1) {
            isCriticalBlock = true;
            rivalThreatBoost = Math.max(rivalThreatBoost, oppLeader ? 1.45 : 1.25);
          } else if (
            gIds.length === 3 &&
            oppOwned === 1 &&
            HIGH_TRAFFIC_GROUPS.includes(space.colorGroup)
          ) {
            rivalThreatBoost = Math.max(rivalThreatBoost, oppLeader ? 1.22 : 1.12);
          }
        }
      }

      const completesOwnSet =
        space.colorGroup !== undefined &&
        getGroupSpaceIds(space.colorGroup).filter((id) => state.properties[id]?.ownerId === bidderId)
          .length ===
          getGroupSpaceIds(space.colorGroup).length - 1;

      const reserve = completesOwnSet || isCriticalBlock ? 250 : Math.round(450 * arch.reserveScale);
      let maxBid = Math.min(
        bidder.cash - reserve,
        Math.round(evalVal * 1.28 * arch.auctionAggression * rivalThreatBoost),
      );

      // Auction warfare / anti-snipe floor: never let rivals steal properties below 88% (95% vs leader!)
      const floorPct = rivalIsLeader ? 0.95 : 0.88;
      if (state.auction.highestBid < basePrice * floorPct) {
        maxBid = Math.max(
          maxBid,
          Math.min(bidder.cash - 350, Math.round(basePrice * (floorPct + 0.05))),
        );
      }

      const increment = state.auction.highestBid === 0 ? 200 : 150;
      const nextBid = Math.ceil((state.auction.highestBid + increment) / 50) * 50;

      if (nextBid <= maxBid && bidder.cash >= nextBid) {
        return placeAuctionBid(state, bidderId, nextBid);
      }
      return passAuction(state, bidderId);
    }

    // Easy / Medium auction logic (unchanged)
    const baseReserve = diff === 'medium' ? 1100 : 2000;
    const reserve = Math.max(300, baseReserve + traits.reserveDelta);
    const capMultiplier = (diff === 'medium' ? 1.12 : 0.82) * traits.bidMultiplier;
    const maxBid = Math.min(bidder.cash - reserve, Math.round(evalVal * capMultiplier));
    const increment = state.auction.highestBid === 0 ? 200 : 100;
    const nextBid = Math.ceil((state.auction.highestBid + increment) / 50) * 50;

    if (nextBid <= maxBid && bidder.cash >= nextBid) {
      return placeAuctionBid(state, bidderId, nextBid);
    }
    return passAuction(state, bidderId);
  }

  // ── 2. DEBT PHASE ───────────────────────────────────────────────────────────────
  if (state.phase === 'DEBT' && state.pendingDebt) {
    const debtor = getPlayerById(state, state.pendingDebt.debtorId);
    if (!debtor || !debtor.isBot) return null;

    if (debtor.cash >= state.pendingDebt.amount) {
      return payPendingDebt(state);
    }

    const diff = getBotDifficulty(debtor);
    const activeOpps = Math.max(1, state.players.filter((p) => !p.bankrupt).length - 1);

    if (diff === 'hard') {
      // TOURNAMENT ORDER: Mortgage non-monopoly assets FIRST (10% cost) before EVER selling houses (50% loss!)
      const nonMonoMortgages = sortMortgageCandidates(state, debtor.id, {
        excludeMonopolies: true,
      });
      if (nonMonoMortgages.length > 0) {
        return mortgageProperty(state, debtor.id, nonMonoMortgages[0]);
      }

      // Next: sell houses from the space with the smallest expected rent loss per Kwacha refunded
      const sellable = ZAMBIA_BOARD.filter((s) => canSellHouse(state, debtor.id, s.id)).sort(
        (a, b) => {
          const lossA = computeMarginalBuildEV(state, a.id, activeOpps);
          const lossB = computeMarginalBuildEV(state, b.id, activeOpps);
          return lossA - lossB;
        },
      );
      if (sellable.length > 0) {
        return sellHouse(state, debtor.id, sellable[0].id);
      }

      // Last resort before bankruptcy: mortgage unbuilt monopoly deeds
      const remainingMortgages = sortMortgageCandidates(state, debtor.id);
      if (remainingMortgages.length > 0) {
        return mortgageProperty(state, debtor.id, remainingMortgages[0]);
      }

      return declareBankruptcy(state, debtor.id);
    }

    // Easy / Medium debt logic (unchanged)
    const sellable = ZAMBIA_BOARD.filter((s) => canSellHouse(state, debtor.id, s.id)).sort((a, b) => {
      const roiA = a.colorGroup ? COLOR_GROUP_ROI[a.colorGroup] : 1;
      const roiB = b.colorGroup ? COLOR_GROUP_ROI[b.colorGroup] : 1;
      return roiA - roiB;
    });
    if (sellable.length > 0) {
      return sellHouse(state, debtor.id, sellable[0].id);
    }

    const mortgageable = ZAMBIA_BOARD.filter((s) => canMortgage(state, debtor.id, s.id)).sort(
      (a, b) => {
        const aMono = a.colorGroup && hasFullColorSet(state, debtor.id, a.colorGroup) ? 1 : 0;
        const bMono = b.colorGroup && hasFullColorSet(state, debtor.id, b.colorGroup) ? 1 : 0;
        if (aMono !== bMono) return aMono - bMono;
        return (a.price ?? 0) - (b.price ?? 0);
      },
    );
    if (mortgageable.length > 0) {
      return mortgageProperty(state, debtor.id, mortgageable[0].id);
    }

    return declareBankruptcy(state, debtor.id);
  }

  const player = getCurrentPlayer(state);
  if (!player.isBot || player.bankrupt) return null;
  const diff = getBotDifficulty(player);
  const traits = getPersonalityTraits(player);

  // ── 3. ROLL PHASE (Jail decisions + roll) ───────────────────────────────────────
  if (state.phase === 'ROLL') {
    if (player.inJail) {
      const jailMove = shouldBotLeaveJail(state, player);
      if (jailMove === 'card') return useJailCard(state);
      if (jailMove === 'bail') return payJailBail(state);
    }
    return rollDiceAndMove(state);
  }

  // ── 4. ACTION_CARD PHASE ────────────────────────────────────────────────────────
  if (state.phase === 'ACTION_CARD') {
    return resolveActiveCard(state);
  }

  // ── 5. BUY_OR_AUCTION PHASE ─────────────────────────────────────────────────────
  if (state.phase === 'BUY_OR_AUCTION' && state.pendingSpaceId !== null) {
    const space = ZAMBIA_BOARD[state.pendingSpaceId];
    const price = space.price ?? 0;
    const value = evaluatePropertyValue(state, player.id, space.id, 'acquire');

    if (diff === 'hard') {
      const threat = computeBoardThreatProfile(state, player.id);
      const arch = getHardArchetypeWeights(player);
      // Early & mid game: scoop unowned deeds (trade chips & blockers!) rather than sending bargains to auction
      const earlyGame = threat.unownedCount >= 10;
      const reserve = earlyGame
        ? 200
        : Math.max(250, Math.min(550, Math.round(threat.expectedNextRollLoss * 0.4 * arch.reserveScale)));
      const wantsHighPriority = value >= price * 1.12 || (earlyGame && space.type !== 'utility');

      if (player.cash >= price && (player.cash - price >= reserve || wantsHighPriority)) {
        return buyCurrentProperty(state);
      }

      // Verified pre-buy mortgaging: only mortgage dead assets if they actually cover `price`!
      if (wantsHighPriority && player.cash < price) {
        const deadIds = sortMortgageCandidates(state, player.id, { onlyDeadAssets: true });
        const totalDead = deadIds.reduce(
          (sum, id) => sum + (ZAMBIA_BOARD[id]?.mortgageValue ?? 0),
          0,
        );
        if (deadIds.length > 0 && player.cash + totalDead >= price) {
          return mortgageProperty(state, player.id, deadIds[0]);
        }
      }

      return startAuction(state);
    }

    // Easy / Medium buy logic
    const baseReserve = diff === 'medium' ? 1200 : 2200;
    const reserve = Math.max(300, baseReserve + traits.reserveDelta);
    const wantsHighPriority = value >= price * 1.25;

    if (player.cash >= price && (player.cash - price >= reserve || wantsHighPriority)) {
      return buyCurrentProperty(state);
    }
    return startAuction(state);
  }

  // ── 6. END_TURN PHASE ───────────────────────────────────────────────────────────
  if (state.phase === 'END_TURN') {
    const activeOpps = Math.max(1, state.players.filter((p) => !p.bankrupt).length - 1);

    if (diff === 'hard') {
      const dynamicReserve = computeDynamicBuildReserve(state, player);

      // 6a. PRIORITY 1: Unmortgage any mortgaged deed inside an owned completed color set!
      const mortgagedMonopolyDeeds = ZAMBIA_BOARD.filter(
        (s) =>
          state.properties[s.id]?.ownerId === player.id &&
          state.properties[s.id]?.mortgaged &&
          s.colorGroup !== undefined &&
          hasFullColorSet(state, player.id, s.colorGroup),
      ).sort(
        (a, b) =>
          getHardGroupWeight(b.colorGroup!) - getHardGroupWeight(a.colorGroup!),
      );

      if (mortgagedMonopolyDeeds.length > 0) {
        const target = mortgagedMonopolyDeeds[0];
        const cost = getUnmortgageCost(target);
        if (canUnmortgage(state, player.id, target.id) && player.cash - cost >= 300) {
          return unmortgageProperty(state, player.id, target.id);
        }
        // Mortgage dead singletons/utilities to unlock a frozen completed monopoly!
        if (player.cash < cost + 300) {
          const deadIds = sortMortgageCandidates(state, player.id, { onlyDeadAssets: true });
          const totalDead = deadIds.reduce(
            (sum, id) => sum + (ZAMBIA_BOARD[id]?.mortgageValue ?? 0),
            0,
          );
          if (deadIds.length > 0 && player.cash + totalDead >= cost + 300) {
            return mortgageProperty(state, player.id, deadIds[0]);
          }
        }
      }

      // 6b. PRIORITY 2: Build houses by true marginal Markov EV per Kwacha (3-house cliff first!)
      const buildable = ZAMBIA_BOARD.filter(
        (s) =>
          canBuildHouse(state, player.id, s.id) &&
          player.cash - (s.houseCost ?? 0) >= dynamicReserve,
      ).sort(
        (a, b) =>
          computeMarginalBuildEV(state, b.id, activeOpps) -
          computeMarginalBuildEV(state, a.id, activeOpps),
      );

      if (buildable.length > 0) {
        return buildHouse(state, player.id, buildable[0].id);
      }

      // 6c. PRIORITY 3: Aggressive 3-house rush mortgaging (utilities, dead singletons, lone airports)
      let isRushingMonopoly = mortgagedMonopolyDeeds.length > 0;
      const rushCandidates = ZAMBIA_BOARD.filter((s) => {
        const prop = state.properties[s.id];
        if (!prop || !s.colorGroup || !s.houseCost) return false;
        if (prop.houses >= 3) return false;
        if (!hasFullColorSet(state, player.id, s.colorGroup)) return false;
        const gIds = getGroupSpaceIds(s.colorGroup);
        if (gIds.some((id) => state.properties[id]?.mortgaged)) return false;
        const minH = Math.min(...gIds.map((id) => state.properties[id].houses));
        return prop.houses === minH && player.cash < s.houseCost + dynamicReserve;
      }).sort(
        (a, b) =>
          computeMarginalBuildEV(state, b.id, activeOpps) -
          computeMarginalBuildEV(state, a.id, activeOpps),
      );

      if (rushCandidates.length > 0) {
        isRushingMonopoly = true;
        const rushTarget = rushCandidates[0];
        // Allow mortgaging dead assets first, and even unbuilt non-monopoly pairs when rushing high-traffic sets!
        const isHighTrafficRush =
          rushTarget.colorGroup !== undefined &&
          HIGH_TRAFFIC_GROUPS.includes(rushTarget.colorGroup);
        const mortgageIds = sortMortgageCandidates(state, player.id, {
          onlyDeadAssets: !isHighTrafficRush,
          excludeMonopolies: true,
        });
        const totalMortgageable = mortgageIds.reduce(
          (sum, id) => sum + (ZAMBIA_BOARD[id]?.mortgageValue ?? 0),
          0,
        );
        if (
          mortgageIds.length > 0 &&
          rushTarget.houseCost &&
          player.cash + totalMortgageable >= rushTarget.houseCost + dynamicReserve
        ) {
          return mortgageProperty(state, player.id, mortgageIds[0]);
        }
      }

      // 6d. PRIORITY 4: Unmortgage valuable non-monopoly deeds ONLY when cash is flush & all monopolies are developed (>= 3 houses)
      const hasUnderdevelopedMonopoly = ALL_COLOR_GROUPS.some((g) => {
        if (!hasFullColorSet(state, player.id, g)) return false;
        const gIds = getGroupSpaceIds(g);
        return gIds.some((id) => (state.properties[id]?.houses ?? 0) < 3);
      });
      if (!isRushingMonopoly && !hasUnderdevelopedMonopoly) {
        const unmortgageFloor = Math.max(2600, dynamicReserve + 1400);
        const toUnmortgage = ZAMBIA_BOARD.filter(
          (s) =>
            canUnmortgage(state, player.id, s.id) &&
            player.cash - getUnmortgageCost(s) >= unmortgageFloor,
        ).sort(
          (a, b) =>
            evaluatePropertyValue(state, player.id, b.id, 'acquire') -
            evaluatePropertyValue(state, player.id, a.id, 'acquire'),
        );
        if (toUnmortgage.length > 0) {
          return unmortgageProperty(state, player.id, toUnmortgage[0].id);
        }
      }

      // 6e. PRIORITY 5: Full Tycoon Dealmaker (fast 1-turn bot-to-bot, paced 2-3 turn human)
      const lastB2B = state.lastBotToBotTradeTurnByPlayer?.[player.id] ?? -99;
      const lastHuman = state.lastBotTradeTurnByPlayer?.[player.id] ?? -99;
      const canTradeBotToBot = state.turnNumber - lastB2B >= 1;
      const canProposeHuman = state.turnNumber - lastHuman >= 3;

      if (canTradeBotToBot || canProposeHuman) {
        const dealCandidates = findHardBotDealCandidates(state, player);

        if (canTradeBotToBot && dealCandidates.length > 0) {
          const agreedBotDeal = negotiateBotToBotTrade(state, player, dealCandidates);
          if (agreedBotDeal) {
            const logged = logTradeProposal(state, agreedBotDeal, false);
            return {
              ...logged,
              pendingTrade: agreedBotDeal,
              lastBotToBotTradeTurnByPlayer: {
                ...(state.lastBotToBotTradeTurnByPlayer ?? {}),
                [player.id]: state.turnNumber,
              },
            };
          }
        }

        if (canProposeHuman && dealCandidates.length > 0) {
          const humanDeal = dealCandidates.find((c) => {
            const target = getPlayerById(state, c.offer.toPlayerId);
            return Boolean(target && !target.isBot);
          });
          if (humanDeal) {
            const logged = logTradeProposal(state, humanDeal.offer, false);
            return {
              ...logged,
              pendingTrade: humanDeal.offer,
              lastBotTradeTurnByPlayer: {
                ...(state.lastBotTradeTurnByPlayer ?? {}),
                [player.id]: state.turnNumber,
              },
            };
          }
        }

        // Record that this bot scanned deals this turn so doubles don't re-run full deal search twice
        if (canTradeBotToBot) {
          return endTurn({
            ...state,
            lastBotToBotTradeTurnByPlayer: {
              ...(state.lastBotToBotTradeTurnByPlayer ?? {}),
              [player.id]: state.turnNumber,
            },
          });
        }
      }

      return endTurn(state);
    }

    // ── Easy / Medium END_TURN logic (kept relaxed & beatable) ────────────────────
    const baseBuildBuffer = diff === 'medium' ? 2200 : 3800;
    const buildBuffer = Math.max(800, baseBuildBuffer + traits.buildBufferDelta);

    const buildable = ZAMBIA_BOARD.filter(
      (s) =>
        canBuildHouse(state, player.id, s.id) &&
        player.cash - (s.houseCost ?? 0) >= buildBuffer,
    ).sort((a, b) => {
      const roiA = (a.colorGroup ? COLOR_GROUP_ROI[a.colorGroup] : 1) * (a.price ?? 1000);
      const roiB = (b.colorGroup ? COLOR_GROUP_ROI[b.colorGroup] : 1) * (b.price ?? 1000);
      return roiB - roiA;
    });

    if (buildable.length > 0) {
      return buildHouse(state, player.id, buildable[0].id);
    }

    const unmortgageFloor = diff === 'medium' ? 3600 : 5000;
    const toUnmortgage = ZAMBIA_BOARD.filter(
      (s) =>
        canUnmortgage(state, player.id, s.id) &&
        player.cash - getUnmortgageCost(s) >= unmortgageFloor,
    ).sort(
      (a, b) =>
        evaluatePropertyValue(state, player.id, b.id, 'acquire') -
        evaluatePropertyValue(state, player.id, a.id, 'acquire'),
    );
    if (toUnmortgage.length > 0) {
      return unmortgageProperty(state, player.id, toUnmortgage[0].id);
    }

    const proactiveOffer = findProactiveBotTrade(state, player);
    if (proactiveOffer) {
      const target = getPlayerById(state, proactiveOffer.toPlayerId);
      const updatedCooldowns = {
        ...(state.lastBotTradeTurnByPlayer ?? {}),
        [player.id]: state.turnNumber,
      };
      if (target && !target.isBot) {
        const logged = logTradeProposal(state, proactiveOffer, false);
        return {
          ...logged,
          pendingTrade: proactiveOffer,
          lastBotTradeTurnByPlayer: updatedCooldowns,
        };
      }
      if (target && target.isBot && shouldBotAcceptTrade(state, proactiveOffer)) {
        const logged = logTradeProposal(state, proactiveOffer, false);
        return {
          ...logged,
          pendingTrade: proactiveOffer,
          lastBotTradeTurnByPlayer: updatedCooldowns,
        };
      }
    }

    return endTurn(state);
  }

  return null;
}
