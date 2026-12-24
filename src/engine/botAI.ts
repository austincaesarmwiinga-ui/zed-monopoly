import {
  AIRPORT_IDS,
  JAIL_BAIL,
  ZAMBIA_BOARD,
  getGroupSpaceIds,
} from '../data/zambiaBoard';
import { BotDifficulty, ColorGroup, GameState, Player, TradeOffer } from '../types/game';
import { getPersonalityTraits } from './botPersonality';
import {
  buildHouse,
  buyCurrentProperty,
  canBuildHouse,
  canMortgage,
  canSellHouse,
  canUnmortgage,
  declareBankruptcy,
  endTurn,
  executeTrade,
  getCurrentPlayer,
  getPlayerById,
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

/**
 * Computes a bot's strategic valuation for a property (adjusted by difficulty tier & ROI).
 * `mode === 'give'` accounts for the danger of handing an opponent a monopoly.
 */
export function evaluatePropertyValue(
  state: GameState,
  botId: string,
  spaceId: number,
  mode: 'acquire' | 'give' = 'acquire',
  recipientId?: string,
): number {
  const bot = getPlayerById(state, botId);
  const diff = getBotDifficulty(bot);
  const space = ZAMBIA_BOARD[spaceId];
  const base = space.price ?? 1000;

  if (space.type === 'airport') {
    const ownedCount = AIRPORT_IDS.filter((id) => state.properties[id]?.ownerId === botId).length;
    if (diff === 'easy') return Math.round(base * 0.95);
    const scale = [1.05, 1.22, 1.48, 1.75][Math.min(ownedCount, 3)];
    return Math.round(base * scale);
  }

  if (space.type === 'utility') {
    return Math.round(base * (diff === 'hard' ? 0.92 : diff === 'easy' ? 0.85 : 0.95));
  }

  if (space.colorGroup) {
    const roi = diff === 'easy' ? 1.0 : COLOR_GROUP_ROI[space.colorGroup];
    const groupIds = getGroupSpaceIds(space.colorGroup);
    const botOwned = groupIds.filter((id) => state.properties[id]?.ownerId === botId).length;
    const botAlreadyOwnsSpace = state.properties[spaceId]?.ownerId === botId;

    // Giving away a piece of our own completed monopoly is hugely costly on Medium/Hard
    if (mode === 'give' && botOwned === groupIds.length) {
      const mult = diff === 'hard' ? 2.25 : diff === 'medium' ? 1.85 : 1.3;
      return Math.round(base * mult * roi);
    }

    // Giving away the exact piece that completes the recipient's monopoly!
    if (mode === 'give' && recipientId) {
      const recOwned = groupIds.filter((id) => state.properties[id]?.ownerId === recipientId).length;
      if (recOwned === groupIds.length - 1) {
        const mult = diff === 'hard' ? 1.95 : diff === 'medium' ? 1.55 : 1.15;
        return Math.round(base * mult * roi);
      }
    }

    // Acquiring the final piece to complete the bot's own monopoly
    const botOwnedOther = botAlreadyOwnsSpace ? botOwned - 1 : botOwned;
    if (botOwnedOther === groupIds.length - 1) {
      const mult = diff === 'hard' ? 1.85 : diff === 'medium' ? 1.58 : 1.28;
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
        const mult = diff === 'hard' ? 1.55 : diff === 'medium' ? 1.32 : 1.02;
        return Math.round(base * mult * roi);
      }
    }

    if (botOwnedOther > 0) {
      const mult = diff === 'hard' ? 1.24 : diff === 'medium' ? 1.18 : 1.05;
      return Math.round(base * mult * roi);
    }

    return Math.round(base * (diff === 'easy' ? 0.92 : 1.04) * roi);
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
  let dangerScore = 0;
  let unownedCount = 0;

  for (const sp of ZAMBIA_BOARD) {
    const prop = state.properties[sp.id];
    if (!prop) continue;
    if (!prop.ownerId) {
      unownedCount += 1;
      continue;
    }
    if (prop.ownerId === botId || prop.mortgaged) continue;

    if (sp.type === 'property' && sp.rents) {
      if (prop.houses > 0) {
        dangerScore += sp.rents[Math.min(prop.houses, 5)];
      } else if (sp.colorGroup && hasFullColorSet(state, prop.ownerId, sp.colorGroup)) {
        dangerScore += sp.rents[0] * 2;
      }
    }
  }

  return { dangerScore, unownedCount };
}

/**
 * Decides whether a bot in Jail should pay bail / use a Jail card, or intentionally stay in Jail
 * to dodge opponent hotels in the late game.
 */
export function shouldBotLeaveJail(state: GameState, bot: Player): 'card' | 'bail' | 'stay' {
  const diff = getBotDifficulty(bot);
  const traits = getPersonalityTraits(bot);
  const { dangerScore, unownedCount } = computeOpponentBoardDanger(state, bot.id);

  // Hard bots intentionally hide in Jail during dangerous late games (Accountants hide sooner, Gamblers less)
  if (diff === 'hard' && dangerScore >= Math.round(2400 * traits.jailDangerMultiplier) && unownedCount <= 7) {
    return 'stay';
  }
  if (diff === 'medium' && dangerScore >= Math.round(4500 * traits.jailDangerMultiplier) && unownedCount <= 5) {
    return 'stay';
  }

  if (bot.getOutOfJailCards > 0) return 'card';

  const baseBailBuffer = diff === 'hard' ? 1400 : diff === 'medium' ? 2200 : 2800;
  const bailBuffer = Math.max(800, baseBailBuffer + traits.reserveDelta);
  if (bot.cash >= JAIL_BAIL + bailBuffer) {
    return 'bail';
  }

  return 'stay';
}

const ALL_COLOR_GROUPS: readonly ColorGroup[] = [
  'brown',
  'lightblue',
  'pink',
  'orange',
  'red',
  'yellow',
  'green',
  'darkblue',
] as const;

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
  isPureCashBuyout: boolean;
  botIsDesperate: boolean;
  givesStrategicPiece: boolean;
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

function getGroupBaseTotal(group: ColorGroup): number {
  return getGroupSpaceIds(group).reduce((sum, id) => sum + (ZAMBIA_BOARD[id]?.price ?? 0), 0);
}

function estimatePlayerStrength(state: GameState, playerId: string): number {
  const player = getPlayerById(state, playerId);
  if (!player || player.bankrupt) return 0;

  let score = player.cash;
  const completedGroups = new Set<ColorGroup>();

  for (const sp of ZAMBIA_BOARD) {
    const prop = state.properties[sp.id];
    if (!prop || prop.ownerId !== playerId) continue;
    const base = sp.price ?? 0;
    score += prop.mortgaged ? Math.round(base * 0.5) : base;
    if (prop.houses > 0 && sp.houseCost) {
      score += prop.houses * sp.houseCost;
    }
    if (sp.colorGroup && hasFullColorSet(state, playerId, sp.colorGroup)) {
      completedGroups.add(sp.colorGroup);
    }
  }

  for (const g of completedGroups) {
    score += Math.round(2500 * COLOR_GROUP_ROI[g]);
  }
  return score;
}

function analyzeTradeImpact(state: GameState, offer: TradeOffer): PostTradeAnalysis {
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
    // Enough cash left after trade to drop 2+ houses across the entire newly acquired set
    if (rivalPostCash >= houseCost * ids.length * 2) {
      rivalCanBuildImmediately = true;
      if (!rivalBuildThreatGroup || COLOR_GROUP_ROI[g] > COLOR_GROUP_ROI[rivalBuildThreatGroup]) {
        rivalBuildThreatGroup = g;
      }
    }
  }

  const activePlayers = state.players.filter((p) => !p.bankrupt);
  const strengths = activePlayers.map((p) => ({
    id: p.id,
    score: estimatePlayerStrength(state, p.id),
  }));
  const maxScore = Math.max(...strengths.map((s) => s.score));
  const rivalScore = strengths.find((s) => s.id === rival.id)?.score ?? 0;
  const botScore = strengths.find((s) => s.id === bot.id)?.score ?? 0;

  const rivalIsLeader =
    (rivalScore === maxScore && rivalScore >= botScore * 1.15) ||
    (rivalMonopoliesBefore.length > botMonopoliesBefore.length && rivalMonopoliesBefore.length > 0);

  const isPureCashBuyout =
    offer.offerPropertyIds.length === 0 &&
    offer.offerJailCards === 0 &&
    offer.requestPropertyIds.length > 0;

  const botIsDesperate = bot.cash < 1000;

  // Check if bot is giving away a blocking deed or a 2+ owned group piece
  let givesStrategicPiece = false;
  for (const id of offer.requestPropertyIds) {
    const sp = ZAMBIA_BOARD[id];
    if (sp.type === 'airport') {
      const botAirports = AIRPORT_IDS.filter((aid) => ownersBefore[aid] === bot.id).length;
      if (botAirports >= 2) givesStrategicPiece = true;
    } else if (sp.colorGroup) {
      const ids = getGroupSpaceIds(sp.colorGroup);
      const botOwnedBefore = ids.filter((gid) => ownersBefore[gid] === bot.id).length;
      const rivalOwnedAfter = ids.filter((gid) => ownersAfter[gid] === rival.id).length;
      if (botOwnedBefore >= 2 || rivalOwnedAfter >= ids.length - 1) {
        givesStrategicPiece = true;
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
    isPureCashBuyout,
    botIsDesperate,
    givesStrategicPiece,
  };
}

/**
 * Finds a tradable property owned by `rival` that would complete one of `bot`'s color sets
 * (preferring highest ROI and avoiding groups where rival already has houses).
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
  const candidates: Array<{ spaceId: number; group: ColorGroup; roi: number }> = [];

  for (const group of ALL_COLOR_GROUPS) {
    if (excludedGroups.has(group)) continue;
    const ids = getGroupSpaceIds(group);
    const botOwned = ids.filter((id) => state.properties[id]?.ownerId === botId).length;
    if (botOwned !== ids.length - 1) continue;

    const missingId = ids.find((id) => state.properties[id]?.ownerId !== botId);
    if (missingId === undefined) continue;
    if (alreadyOfferedIds.includes(missingId)) continue;
    if (!isPropertyTradable(state, missingId, rivalId)) continue;

    candidates.push({ spaceId: missingId, group, roi: COLOR_GROUP_ROI[group] });
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.roi - a.roi);
  return { spaceId: candidates[0].spaceId, group: candidates[0].group };
}

/**
 * Evaluates whether a bot should accept an incoming TradeOffer.
 * Uses the exact same strategic engine as evaluateBotTradeResponse so local, online,
 * and bot-to-bot trades follow identical rules.
 */
export function shouldBotAcceptTrade(state: GameState, offer: TradeOffer): boolean {
  return evaluateBotTradeResponse(state, offer).action === 'accept';
}

/**
 * Evaluates an incoming trade offer for a bot using full post-trade board simulation
 * and returns Accept, Counter (with a concrete adjusted TradeOffer), or Reject with a clear reason.
 */
export function evaluateBotTradeResponse(state: GameState, offer: TradeOffer): BotTradeDecision {
  const bot = getPlayerById(state, offer.toPlayerId);
  const human = getPlayerById(state, offer.fromPlayerId);
  if (!bot || !human || bot.bankrupt || human.bankrupt) {
    return { action: 'reject', reason: 'Trade is no longer valid' };
  }

  if (offer.requestCash > bot.cash) {
    return { action: 'reject', reason: 'Not enough cash to cover that request' };
  }

  const diff = getBotDifficulty(bot);
  const traits = getPersonalityTraits(bot);
  const impact = analyzeTradeImpact(state, offer);

  const pickHighestRoiGroup = (groups: ColorGroup[]): ColorGroup =>
    groups.reduce((best, g) => (COLOR_GROUP_ROI[g] > COLOR_GROUP_ROI[best] ? g : best), groups[0]);

  // ── 1. HARD STRATEGIC VETO: Breaking bot's own completed color set ───────────────
  if (impact.botBrokenMonopolies.length > 0) {
    const brokenGroup = pickHighestRoiGroup(impact.botBrokenMonopolies);
    const brokenName = COLOR_GROUP_NAME[brokenGroup];
    const brokenIds = getGroupSpaceIds(brokenGroup);
    const askingWholeSet = brokenIds.every((id) => offer.requestPropertyIds.includes(id));

    if (diff === 'hard') {
      // Hard NEVER breaks its own color set unless it directly gains a strictly stronger monopoly
      const upgradesMonopoly =
        impact.botGainedMonopolies.length > 0 &&
        impact.bestBotGainROI >= impact.maxBotBrokenROI + 0.08 &&
        impact.bestBotGainROI >= impact.bestRivalGainROI;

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
      // Try a smart monopoly-for-monopoly counter-offer if the human holds our missing piece
      const needed = findMonopolyCompletingDeedFromRival(
        state,
        bot.id,
        human.id,
        offer.offerPropertyIds,
        offer.requestPropertyIds,
      );
      if (needed && COLOR_GROUP_ROI[needed.group] + 0.12 >= COLOR_GROUP_ROI[rivalGroup]) {
        const rivalGroupTotal = getGroupBaseTotal(rivalGroup);
        const botGroupTotal = getGroupBaseTotal(needed.group);
        const roiDiff = COLOR_GROUP_ROI[rivalGroup] - COLOR_GROUP_ROI[needed.group];
        let counterOfferCash = offer.offerCash;
        let counterRequestCash = offer.requestCash;

        // Balance value if rival is getting a stronger set
        const extraAsk = Math.max(
          0,
          Math.ceil(((rivalGroupTotal - botGroupTotal) * 0.6 + Math.max(0, roiDiff) * 3500) / 100) *
            100,
        );
        if (extraAsk > 0 && human.cash >= extraAsk) {
          counterOfferCash = Math.max(counterOfferCash, extraAsk);
          counterRequestCash = 0;
        }

        const candidateCounter: TradeOffer = {
          ...offer,
          id: `counter-${Date.now()}`,
          offerPropertyIds: [...offer.offerPropertyIds, needed.spaceId],
          offerCash: Math.min(human.cash, counterOfferCash),
          requestCash: counterRequestCash,
        };

        // Only propose the counter if the bot itself would accept it!
        if (
          analyzeTradeImpact(state, candidateCounter).botBrokenMonopolies.length === 0 &&
          evaluateBotTradeResponse(state, candidateCounter).action === 'accept'
        ) {
          return {
            action: 'counter',
            counterOffer: candidateCounter,
            reason: `Need ${ZAMBIA_BOARD[needed.spaceId].shortName} to complete my ${COLOR_GROUP_NAME[needed.group]} set`,
          };
        }
      }

      return {
        action: 'reject',
        reason: impact.rivalIsLeader
          ? `Not feeding the table leader the ${rivalGroupName} monopoly`
          : `Not handing you the ${rivalGroupName} monopoly without a color set in return`,
      };
    }

    if (diff === 'medium') {
      // Medium tries a smart monopoly-for-monopoly counter first when available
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

  // ── 3. Compute holistic incoming & outgoing values (with post-trade strategic surcharges)
  let incomingValue = offer.offerCash + offer.offerJailCards * (diff === 'hard' ? 500 : 450);
  for (const id of offer.offerPropertyIds) {
    const prop = state.properties[id];
    const val = evaluatePropertyValue(state, bot.id, id, 'acquire');
    incomingValue += prop?.mortgaged ? Math.round(val * 0.58) : val;
  }
  // Bonus for any full monopoly the bot actually completes in this trade
  for (const g of impact.botGainedMonopolies) {
    const groupBase = getGroupBaseTotal(g);
    const bonusMult = diff === 'hard' ? 0.85 : diff === 'medium' ? 0.65 : 0.35;
    incomingValue += Math.round(groupBase * bonusMult * COLOR_GROUP_ROI[g]);
  }

  let outgoingValue = offer.requestCash + offer.requestJailCards * 500;
  for (const id of offer.requestPropertyIds) {
    const prop = state.properties[id];
    const val = evaluatePropertyValue(state, bot.id, id, 'give', offer.fromPlayerId);
    outgoingValue += prop?.mortgaged ? Math.round(val * 0.65) : val;
  }

  let primaryRejectReason = 'Offer is too low to make a deal';

  // Penalty for breaking bot's own completed color set (Medium / Easy; Hard already vetoed above unless upgrading)
  if (impact.botBrokenMonopolies.length > 0) {
    const brokenGroup = pickHighestRoiGroup(impact.botBrokenMonopolies);
    for (const g of impact.botBrokenMonopolies) {
      const groupBase = getGroupBaseTotal(g);
      const breakMult = diff === 'hard' ? 1.5 : diff === 'medium' ? 1.45 : 0.75;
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
            ? 1.75
            : diff === 'medium'
              ? 1.25
              : 0.45
          : diff === 'hard'
            ? 0.55
            : diff === 'medium'
              ? 0.4
              : 0.2;
      outgoingValue += Math.round(groupBase * grantMult * COLOR_GROUP_ROI[g]);
    }
    primaryRejectReason = `Too risky to hand you the ${rivalGroupName} monopoly`;

    // ROI mismatch check on mutual monopoly swaps
    if (impact.botGainedMonopolies.length > 0) {
      const botGroup = pickHighestRoiGroup(impact.botGainedMonopolies);
      const roiGap = impact.bestRivalGainROI - impact.bestBotGainROI;
      if (diff === 'hard' && roiGap > 0.1) {
        outgoingValue += Math.round(getGroupBaseTotal(rivalGroup) * roiGap * 2.2);
        primaryRejectReason = `${rivalGroupName} is worth far more than ${COLOR_GROUP_NAME[botGroup]}`;
      } else if (diff === 'medium' && roiGap > 0.16) {
        outgoingValue += Math.round(getGroupBaseTotal(rivalGroup) * roiGap * 1.3);
        primaryRejectReason = `${rivalGroupName} is stronger than ${COLOR_GROUP_NAME[botGroup]}`;
      }
    }

    // Leader-awareness surcharge (don't feed the table leader a strong monopoly)
    if (impact.rivalIsLeader && (diff === 'hard' || diff === 'medium')) {
      const leaderFactor = diff === 'hard' ? 0.35 : 0.2;
      outgoingValue += Math.round(getGroupBaseTotal(rivalGroup) * leaderFactor);
      if (diff === 'hard' && impact.bestRivalGainROI >= impact.bestBotGainROI) {
        primaryRejectReason = `Not feeding the table leader the ${rivalGroupName} monopoly`;
      }
    }

    // Post-trade immediate house-building threat surcharge (Hard & Medium)
    if (impact.rivalCanBuildImmediately && impact.rivalBuildThreatGroup) {
      const threatGroup = impact.rivalBuildThreatGroup;
      const ids = getGroupSpaceIds(threatGroup);
      const houseCost = ZAMBIA_BOARD[ids[0]]?.houseCost ?? 1000;
      const buildThreatSurcharge =
        diff === 'hard'
          ? Math.round(houseCost * ids.length * 1.2)
          : diff === 'medium'
            ? Math.round(houseCost * ids.length * 0.6)
            : 0;
      if (buildThreatSurcharge > 0) {
        outgoingValue += buildThreatSurcharge;
        if (diff === 'hard') {
          primaryRejectReason = `You'd have too much cash left to build on ${COLOR_GROUP_NAME[threatGroup]}`;
        }
      }
    }
  }

  // Pure cash buyout reluctance on Hard (and mild on Medium) for strategic/blocking properties
  if (impact.isPureCashBuyout && !impact.botIsDesperate && impact.givesStrategicPiece) {
    if (diff === 'hard') {
      outgoingValue = Math.round(outgoingValue * 1.45);
      if (primaryRejectReason === 'Offer is too low to make a deal') {
        primaryRejectReason = 'Not selling key properties for cash alone';
      }
    } else if (diff === 'medium') {
      outgoingValue = Math.round(outgoingValue * 1.18);
    }
  }

  // Difficulty-clamped acceptance thresholds (personalities stay distinct without making Hard soft)
  const baseAcceptThreshold = diff === 'easy' ? 0.85 : diff === 'hard' ? 1.1 : 1.0;
  const minThreshold = diff === 'hard' ? 1.05 : diff === 'medium' ? 0.96 : 0.78;
  const acceptThreshold = Math.max(minThreshold, baseAcceptThreshold + traits.tradeThresholdDelta);

  if (incomingValue >= outgoingValue * acceptThreshold && (incomingValue > 0 || outgoingValue === 0)) {
    return { action: 'accept' };
  }

  // Easy bots rarely counter aggressively — if far below 55%, they simply decline
  if (diff === 'easy' && incomingValue < outgoingValue * 0.55) {
    return { action: 'reject', reason: primaryRejectReason };
  }

  // On Hard, don't generate silly cash-only counter-offers for pure cash buyouts of strategic pieces
  // if the human has a tradable deed we'd rather swap for, or if the gap is massive
  const targetMarkup = diff === 'hard' ? 1.14 : diff === 'medium' ? 1.04 : 0.92;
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

  // If Hard/Medium bot is asked for strategic pieces for pure cash, try pulling a useful deed first
  if (
    remainingGap > 0 &&
    (diff === 'hard' || diff === 'medium') &&
    impact.isPureCashBuyout &&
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
    }
  }

  if (remainingGap > 0) {
    const extraNeeded = Math.ceil(remainingGap / 100) * 100;
    const maxExtra = Math.max(0, Math.floor((human.cash - nextOfferCash) / 100) * 100);
    if (extraNeeded <= maxExtra && extraNeeded <= Math.max(outgoingValue * 1.25, 3500)) {
      nextOfferCash += extraNeeded;
      remainingGap = 0;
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
    return {
      action: 'counter',
      counterOffer,
      reason: 'Proposed a fairer counter-offer',
    };
  }

  return {
    action: 'reject',
    reason: primaryRejectReason,
  };
}

/**
 * Proactive trade hunter for Medium and Hard bots:
 * Looks for a property owned by another player that completes one of the bot's color sets,
 * and constructs a fair win-win swap (surplus deed + cash balance) with cooldown protection.
 */
export function findProactiveBotTrade(state: GameState, bot: Player): TradeOffer | null {
  const diff = getBotDifficulty(bot);
  if (diff === 'easy') return null;

  // Respect cooldown so bots never spam trade popups (Diplomats reach out slightly more often)
  const traits = getPersonalityTraits(bot);
  const cooldown = Math.max(2, (diff === 'hard' ? 3 : 4) + traits.proactiveTradeCooldownDelta);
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

  // Find color groups where bot owns N-1 properties and the missing 1 is owned by a single non-bankrupt rival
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
    const wantedTargetValue = Math.round(basePrice * (diff === 'hard' ? 1.25 : 1.18));

    // Look for a surplus deed the bot can offer (never break bot's own monopoly or N-1 set)
    const surplusDeeds = ZAMBIA_BOARD.filter((sp) => {
      if (!isPropertyTradable(state, sp.id, bot.id)) return false;
      if (sp.colorGroup) {
        const gIds = getGroupSpaceIds(sp.colorGroup);
        const ownedInG = gIds.filter((id) => state.properties[id]?.ownerId === bot.id).length;
        if (ownedInG >= gIds.length - 1) return false;
      }
      return true;
    });

    // Prefer a deed that sits in a color group the target player already collects!
    let chosenSurplusId: number | null = null;
    for (const sp of surplusDeeds) {
      if (sp.colorGroup) {
        const gIds = getGroupSpaceIds(sp.colorGroup);
        const targetOwnsInG = gIds.filter((id) => state.properties[id]?.ownerId === targetPlayer.id).length;
        // On Hard, avoid handing target a higher-ROI monopoly unless we're getting Orange/Red/Yellow
        if (targetOwnsInG > 0) {
          if (
            diff === 'hard' &&
            targetOwnsInG === gIds.length - 1 &&
            COLOR_GROUP_ROI[sp.colorGroup] > COLOR_GROUP_ROI[group] + 0.08
          ) {
            continue;
          }
          chosenSurplusId = sp.id;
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

    const minReserve = diff === 'hard' ? 1200 : 1800;
    if (diffVal > 0) {
      offerCash = Math.ceil(diffVal / 100) * 100;
      if (bot.cash - offerCash < minReserve) continue; // Can't afford without going broke
    } else if (diffVal < -300) {
      const fairAsk = Math.floor(Math.abs(diffVal) / 100) * 100;
      requestCash = Math.min(fairAsk, Math.max(0, Math.floor((targetPlayer.cash - 500) / 100) * 100));
    }

    // Must actually offer something meaningful
    if (offerPropIds.length === 0 && offerCash < Math.round(basePrice * 1.1)) continue;

    return {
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
  }

  return null;
}

/**
 * Performs a single discrete AI step for the active bot (or active bot bidder in an auction).
 * Returning a new GameState lets the UI animate each bot action smoothly on a timer!
 */
export function runBotStep(state: GameState): GameState | null {
  if (state.phase === 'GAME_OVER' || state.pendingTrade) return null;

  // 1. Handle Auction if current bidder is a bot
  if (state.phase === 'AUCTION' && state.auction) {
    const bidderId = state.auction.activeBidderIds[state.auction.currentBidderIndex];
    const bidder = getPlayerById(state, bidderId);
    if (!bidder || !bidder.isBot) return null;

    const diff = getBotDifficulty(bidder);
    const traits = getPersonalityTraits(bidder);
    const space = ZAMBIA_BOARD[state.auction.spaceId];
    const basePrice = space.price ?? 1000;
    const evalVal = evaluatePropertyValue(state, bidderId, state.auction.spaceId, 'acquire');

    const baseReserve = diff === 'hard' ? 600 : diff === 'medium' ? 1100 : 2000;
    const reserve = Math.max(300, baseReserve + traits.reserveDelta);
    const capMultiplier = (diff === 'hard' ? 1.28 : diff === 'medium' ? 1.12 : 0.82) * traits.bidMultiplier;
    let maxBid = Math.min(bidder.cash - reserve, Math.round(evalVal * capMultiplier));

    // Hard bots refuse to let rivals steal a property below 72% of face value
    if (diff === 'hard' && state.auction.highestBid < basePrice * 0.72) {
      maxBid = Math.max(maxBid, Math.min(bidder.cash - 500, Math.round(basePrice * 0.85)));
    }

    const increment = state.auction.highestBid === 0 ? 200 : diff === 'hard' ? 150 : 100;
    const nextBid = Math.ceil((state.auction.highestBid + increment) / 50) * 50;

    if (nextBid <= maxBid && bidder.cash >= nextBid) {
      return placeAuctionBid(state, bidderId, nextBid);
    }
    return passAuction(state, bidderId);
  }

  // 2. Handle DEBT if debtor is a bot
  if (state.phase === 'DEBT' && state.pendingDebt) {
    const debtor = getPlayerById(state, state.pendingDebt.debtorId);
    if (!debtor || !debtor.isBot) return null;

    if (debtor.cash >= state.pendingDebt.amount) {
      return payPendingDebt(state);
    }

    // Sell houses from lowest-ROI color group first so high-earning monopolies survive
    const sellable = ZAMBIA_BOARD.filter((s) => canSellHouse(state, debtor.id, s.id)).sort((a, b) => {
      const roiA = a.colorGroup ? COLOR_GROUP_ROI[a.colorGroup] : 1;
      const roiB = b.colorGroup ? COLOR_GROUP_ROI[b.colorGroup] : 1;
      return roiA - roiB;
    });
    if (sellable.length > 0) {
      return sellHouse(state, debtor.id, sellable[0].id);
    }

    // Mortgage non-monopoly singletons first, then utilities/airports, monopolies last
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

  // 3. ROLL phase (Jail decisions + roll)
  if (state.phase === 'ROLL') {
    if (player.inJail) {
      const jailMove = shouldBotLeaveJail(state, player);
      if (jailMove === 'card') return useJailCard(state);
      if (jailMove === 'bail') return payJailBail(state);
    }
    return rollDiceAndMove(state);
  }

  // 4. ACTION_CARD phase
  if (state.phase === 'ACTION_CARD') {
    return resolveActiveCard(state);
  }

  // 5. BUY_OR_AUCTION phase
  if (state.phase === 'BUY_OR_AUCTION' && state.pendingSpaceId !== null) {
    const space = ZAMBIA_BOARD[state.pendingSpaceId];
    const price = space.price ?? 0;
    const value = evaluatePropertyValue(state, player.id, space.id, 'acquire');

    const baseReserve = diff === 'hard' ? 600 : diff === 'medium' ? 1200 : 2200;
    const reserve = Math.max(300, baseReserve + traits.reserveDelta);
    const wantsHighPriority = value >= price * 1.25;

    if (player.cash >= price && (player.cash - price >= reserve || wantsHighPriority)) {
      return buyCurrentProperty(state);
    }

    // Hard bots mortgage a low-value singleton to buy a monopoly-completing property!
    if (diff === 'hard' && wantsHighPriority && player.cash < price) {
      const singleton = ZAMBIA_BOARD.find(
        (s) =>
          canMortgage(state, player.id, s.id) &&
          (!s.colorGroup || !hasFullColorSet(state, player.id, s.colorGroup)),
      );
      if (singleton) {
        return mortgageProperty(state, player.id, singleton.id);
      }
    }

    return startAuction(state);
  }

  // 6. END_TURN phase: Build, Strategic Rush Mortgage, Unmortgage, Proactive Trade, or End Turn
  if (state.phase === 'END_TURN') {
    const baseBuildBuffer = diff === 'hard' ? 1200 : diff === 'medium' ? 2200 : 3800;
    const buildBuffer = Math.max(800, baseBuildBuffer + traits.buildBufferDelta);

    // 6a. Build houses evenly first, prioritizing highest-ROI monopolies (Orange/Red/Yellow first!)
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

    // 6b. Hard bots strategically mortgage "dead" singletons to rush 3 houses on a monopoly!
    // Only mortgage if dead singletons can actually raise enough cash to build a house now.
    let hasHardRushMonopoly = false;
    if (diff === 'hard') {
      const rushTarget = ZAMBIA_BOARD.find((s) => {
        const prop = state.properties[s.id];
        if (!prop || !s.colorGroup || !s.houseCost) return false;
        if (prop.houses >= 3) return false;
        if (!hasFullColorSet(state, player.id, s.colorGroup)) return false;
        const gIds = getGroupSpaceIds(s.colorGroup);
        if (gIds.some((id) => state.properties[id]?.mortgaged)) return false;
        const minH = Math.min(...gIds.map((id) => state.properties[id].houses));
        return prop.houses === minH && player.cash < s.houseCost + buildBuffer;
      });

      if (rushTarget && rushTarget.houseCost) {
        hasHardRushMonopoly = true;
        const deadSingletons = ZAMBIA_BOARD.filter((s) => {
          if (!canMortgage(state, player.id, s.id)) return false;
          if (!s.colorGroup) return s.type === 'utility';
          const gIds = getGroupSpaceIds(s.colorGroup);
          const botCount = gIds.filter((id) => state.properties[id]?.ownerId === player.id).length;
          return botCount === 1;
        });
        const totalMortgageable = deadSingletons.reduce(
          (sum, s) => sum + (s.mortgageValue ?? 0),
          0,
        );
        if (
          deadSingletons.length > 0 &&
          player.cash + totalMortgageable >= rushTarget.houseCost + buildBuffer
        ) {
          return mortgageProperty(state, player.id, deadSingletons[0].id);
        }
      }
    }

    // 6c. Unmortgage high-priority properties only when cash stays above floor AFTER redeeming.
    // On Hard, never unmortgage dead singletons while rushing houses on an unfinished monopoly
    // (prevents mortgage -> unmortgage oscillation loops).
    const unmortgageFloor = diff === 'hard' ? 2800 : diff === 'medium' ? 3600 : 5000;
    const toUnmortgage = ZAMBIA_BOARD.filter((s) => {
      if (!canUnmortgage(state, player.id, s.id)) return false;
      if (player.cash - getUnmortgageCost(s) < unmortgageFloor) return false;
      if (hasHardRushMonopoly) {
        // Only redeem properties that unlock a completed color set while rushing houses
        if (!s.colorGroup || !hasFullColorSet(state, player.id, s.colorGroup)) return false;
      }
      return true;
    }).sort(
      (a, b) =>
        evaluatePropertyValue(state, player.id, b.id, 'acquire') -
        evaluatePropertyValue(state, player.id, a.id, 'acquire'),
    );
    if (toUnmortgage.length > 0) {
      return unmortgageProperty(state, player.id, toUnmortgage[0].id);
    }

    // 6d. Proactive monopoly-hunting trades (Medium & Hard bots)
    const proactiveOffer = findProactiveBotTrade(state, player);
    if (proactiveOffer) {
      const target = getPlayerById(state, proactiveOffer.toPlayerId);
      const updatedCooldowns = {
        ...(state.lastBotTradeTurnByPlayer ?? {}),
        [player.id]: state.turnNumber,
      };
      if (target && !target.isBot) {
        // Present to Human player via the minimal two-card TradeModal and record in the match log
        const logged = logTradeProposal(state, proactiveOffer, false);
        return {
          ...logged,
          pendingTrade: proactiveOffer,
          lastBotTradeTurnByPlayer: updatedCooldowns,
        };
      }
      if (target && target.isBot && shouldBotAcceptTrade(state, proactiveOffer)) {
        const withCooldown = { ...state, lastBotTradeTurnByPlayer: updatedCooldowns };
        return executeTrade(withCooldown, proactiveOffer);
      }
    }

    return endTurn(state);
  }

  return null;
}
