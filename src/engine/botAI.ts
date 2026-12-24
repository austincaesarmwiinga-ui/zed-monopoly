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
  hasFullColorSet,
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

export type BotTradeDecision =
  | { action: 'accept' }
  | { action: 'counter'; counterOffer: TradeOffer; reason: string }
  | { action: 'reject'; reason: string };

/**
 * Evaluates whether a bot should accept an incoming TradeOffer.
 */
export function shouldBotAcceptTrade(state: GameState, offer: TradeOffer): boolean {
  const bot = getPlayerById(state, offer.toPlayerId);
  const diff = getBotDifficulty(bot);
  const botId = offer.toPlayerId;

  let incomingValue = offer.offerCash + offer.offerJailCards * (diff === 'hard' ? 500 : 450);
  for (const id of offer.offerPropertyIds) {
    const prop = state.properties[id];
    const val = evaluatePropertyValue(state, botId, id, 'acquire');
    incomingValue += prop?.mortgaged ? Math.round(val * 0.58) : val;
  }

  let outgoingValue = offer.requestCash + offer.requestJailCards * 500;
  for (const id of offer.requestPropertyIds) {
    const prop = state.properties[id];
    const val = evaluatePropertyValue(state, botId, id, 'give', offer.fromPlayerId);
    outgoingValue += prop?.mortgaged ? Math.round(val * 0.65) : val;
  }

  const baseThreshold = diff === 'easy' ? 0.82 : diff === 'hard' ? 1.04 : 0.95;
  const threshold = Math.max(0.75, baseThreshold + getPersonalityTraits(bot).tradeThresholdDelta);
  return incomingValue >= outgoingValue * threshold && (incomingValue > 0 || outgoingValue === 0);
}

/**
 * Evaluates an incoming trade offer for a bot and returns Accept, Counter (with a concrete
 * adjusted TradeOffer), or Reject.
 */
export function evaluateBotTradeResponse(state: GameState, offer: TradeOffer): BotTradeDecision {
  const bot = getPlayerById(state, offer.toPlayerId);
  const human = getPlayerById(state, offer.fromPlayerId);
  if (!bot || !human) return { action: 'reject', reason: 'Trade is no longer valid' };

  const diff = getBotDifficulty(bot);

  let incomingValue = offer.offerCash + offer.offerJailCards * (diff === 'hard' ? 500 : 450);
  for (const id of offer.offerPropertyIds) {
    const prop = state.properties[id];
    const val = evaluatePropertyValue(state, bot.id, id, 'acquire');
    incomingValue += prop?.mortgaged ? Math.round(val * 0.58) : val;
  }

  let outgoingValue = offer.requestCash + offer.requestJailCards * 500;
  for (const id of offer.requestPropertyIds) {
    const prop = state.properties[id];
    const val = evaluatePropertyValue(state, bot.id, id, 'give', offer.fromPlayerId);
    outgoingValue += prop?.mortgaged ? Math.round(val * 0.65) : val;
  }

  if (offer.requestCash > bot.cash) {
    return { action: 'reject', reason: 'Not enough cash to cover that request' };
  }

  const baseAcceptThreshold = diff === 'easy' ? 0.82 : diff === 'hard' ? 1.04 : 0.95;
  const acceptThreshold = Math.max(0.75, baseAcceptThreshold + getPersonalityTraits(bot).tradeThresholdDelta);
  if (incomingValue >= outgoingValue * acceptThreshold && (incomingValue > 0 || outgoingValue === 0)) {
    return { action: 'accept' };
  }

  // Easy bots rarely counter aggressively — if far below 55%, they simply decline
  if (diff === 'easy' && incomingValue < outgoingValue * 0.55) {
    return { action: 'reject', reason: 'Offer is too low' };
  }

  const targetMarkup = diff === 'hard' ? 1.08 : diff === 'medium' ? 1.02 : 0.92;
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
  if (remainingGap > 0) {
    const extraNeeded = Math.ceil(remainingGap / 100) * 100;
    const maxExtra = Math.max(0, Math.floor((human.cash - nextOfferCash) / 100) * 100);
    if (extraNeeded <= maxExtra && extraNeeded <= Math.max(outgoingValue * 1.25, 3000)) {
      nextOfferCash += extraNeeded;
      remainingGap = 0;
    }
  }

  const nextOfferProps = [...offer.offerPropertyIds];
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
    reason: 'Offer is too low to make a deal',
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

  // 6. END_TURN phase: Unmortgage, Build, Proactive Trade, or End Turn
  if (state.phase === 'END_TURN') {
    // 6a. Unmortgage high-priority properties when cash is healthy
    const unmortgageFloor = diff === 'hard' ? 2800 : diff === 'medium' ? 3600 : 5000;
    if (player.cash >= unmortgageFloor) {
      const toUnmortgage = ZAMBIA_BOARD.filter((s) => canUnmortgage(state, player.id, s.id)).sort(
        (a, b) =>
          evaluatePropertyValue(state, player.id, b.id, 'acquire') -
          evaluatePropertyValue(state, player.id, a.id, 'acquire'),
      );
      if (toUnmortgage.length > 0) {
        return unmortgageProperty(state, player.id, toUnmortgage[0].id);
      }
    }

    // 6b. Build houses evenly, prioritizing highest-ROI monopolies (Orange/Red/Yellow first!)
    const baseBuildBuffer = diff === 'hard' ? 1200 : diff === 'medium' ? 2200 : 3800;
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

    // 6c. Hard bots strategically mortgage "dead" singletons to rush 3 houses on a monopoly!
    if (diff === 'hard') {
      const rushTarget = ZAMBIA_BOARD.find((s) => {
        const prop = state.properties[s.id];
        if (!prop || !s.colorGroup || !s.houseCost) return false;
        if (prop.houses >= 3) return false;
        if (!hasFullColorSet(state, player.id, s.colorGroup)) return false;
        const gIds = getGroupSpaceIds(s.colorGroup);
        if (gIds.some((id) => state.properties[id]?.mortgaged)) return false;
        const minH = Math.min(...gIds.map((id) => state.properties[id].houses));
        return prop.houses === minH && player.cash < s.houseCost + 1200;
      });

      if (rushTarget) {
        const deadSingleton = ZAMBIA_BOARD.find((s) => {
          if (!canMortgage(state, player.id, s.id)) return false;
          if (!s.colorGroup) return s.type === 'utility';
          const gIds = getGroupSpaceIds(s.colorGroup);
          const botCount = gIds.filter((id) => state.properties[id]?.ownerId === player.id).length;
          return botCount === 1;
        });
        if (deadSingleton) {
          return mortgageProperty(state, player.id, deadSingleton.id);
        }
      }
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
        // Present to Human player via the minimal two-card TradeModal!
        return {
          ...state,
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
