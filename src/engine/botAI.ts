import {
  JAIL_BAIL,
  ZAMBIA_BOARD,
  getGroupSpaceIds,
} from '../data/zambiaBoard';
import { GameState, TradeOffer } from '../types/game';
import {
  buildHouse,
  buyCurrentProperty,
  canBuildHouse,
  canMortgage,
  canSellHouse,
  canUnmortgage,
  declareBankruptcy,
  endTurn,
  getCurrentPlayer,
  getPlayerById,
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
 * Computes a bot's fair valuation for a property (used for buying, auctions & trades).
 */
export function evaluatePropertyValue(state: GameState, botId: string, spaceId: number): number {
  const space = ZAMBIA_BOARD[spaceId];
  const base = space.price ?? 1000;

  if (space.colorGroup) {
    const groupIds = getGroupSpaceIds(space.colorGroup);
    const botOwned = groupIds.filter((id) => state.properties[id]?.ownerId === botId).length;
    const otherOwners = new Set(
      groupIds
        .map((id) => state.properties[id]?.ownerId)
        .filter((o): o is string => Boolean(o) && o !== botId),
    );

    // Huge bonus if this completes the bot's monopoly
    if (botOwned === groupIds.length - 1) return Math.round(base * 1.55);
    // Good bonus if it blocks an opponent's monopoly
    if (otherOwners.size === 1) {
      const oppId = [...otherOwners][0];
      const oppOwned = groupIds.filter((id) => state.properties[id]?.ownerId === oppId).length;
      if (oppOwned === groupIds.length - 1) return Math.round(base * 1.35);
    }
    if (botOwned > 0) return Math.round(base * 1.2);
  }

  if (space.type === 'airport') return Math.round(base * 1.15);
  return Math.round(base * 1.05);
}

/**
 * Evaluates whether a bot should accept an incoming TradeOffer.
 */
export function shouldBotAcceptTrade(state: GameState, offer: TradeOffer): boolean {
  const botId = offer.toPlayerId;

  let incomingValue = offer.offerCash + offer.offerJailCards * 450;
  for (const id of offer.offerPropertyIds) {
    const prop = state.properties[id];
    const val = evaluatePropertyValue(state, botId, id);
    incomingValue += prop?.mortgaged ? Math.round(val * 0.6) : val;
  }

  let outgoingValue = offer.requestCash + offer.requestJailCards * 500;
  for (const id of offer.requestPropertyIds) {
    const prop = state.properties[id];
    const val = evaluatePropertyValue(state, botId, id);
    outgoingValue += prop?.mortgaged ? Math.round(val * 0.65) : val;
  }

  // Bot accepts if incoming value is at least 95% of outgoing value
  return incomingValue >= outgoingValue * 0.95 && (incomingValue > 0 || outgoingValue === 0);
}

/**
 * Performs a single discrete AI step for the active bot (or active bot bidder in an auction).
 * Returning a new GameState lets the UI animate each bot action smoothly on a timer!
 */
export function runBotStep(state: GameState): GameState | null {
  if (state.phase === 'GAME_OVER') return null;

  // Handle Auction if current bidder is a bot
  if (state.phase === 'AUCTION' && state.auction) {
    const bidderId = state.auction.activeBidderIds[state.auction.currentBidderIndex];
    const bidder = getPlayerById(state, bidderId);
    if (!bidder || !bidder.isBot) return null;

    const maxBid = Math.min(
      bidder.cash - 1000,
      evaluatePropertyValue(state, bidderId, state.auction.spaceId),
    );
    const increment = state.auction.highestBid === 0 ? 200 : 100;
    const nextBid = state.auction.highestBid + increment;

    if (nextBid <= maxBid && bidder.cash >= nextBid) {
      return placeAuctionBid(state, bidderId, nextBid);
    }
    return passAuction(state, bidderId);
  }

  // Handle DEBT if debtor is a bot
  if (state.phase === 'DEBT' && state.pendingDebt) {
    const debtor = getPlayerById(state, state.pendingDebt.debtorId);
    if (!debtor || !debtor.isBot) return null;

    if (debtor.cash >= state.pendingDebt.amount) {
      return payPendingDebt(state);
    }

    // Try selling a house first
    for (const space of ZAMBIA_BOARD) {
      if (canSellHouse(state, debtor.id, space.id)) {
        return sellHouse(state, debtor.id, space.id);
      }
    }
    // Try mortgaging cheapest non-monopoly property first
    const mortgageable = ZAMBIA_BOARD.filter((s) => canMortgage(state, debtor.id, s.id)).sort(
      (a, b) => (a.price ?? 0) - (b.price ?? 0),
    );
    if (mortgageable.length > 0) {
      return mortgageProperty(state, debtor.id, mortgageable[0].id);
    }

    // Cannot raise enough cash -> declare bankruptcy
    return declareBankruptcy(state, debtor.id);
  }

  const player = getCurrentPlayer(state);
  if (!player.isBot || player.bankrupt) return null;

  if (state.phase === 'ROLL') {
    if (player.inJail) {
      if (player.getOutOfJailCards > 0) {
        return useJailCard(state);
      }
      if (player.cash >= JAIL_BAIL + 2500) {
        return payJailBail(state);
      }
    }
    return rollDiceAndMove(state);
  }

  if (state.phase === 'ACTION_CARD') {
    return resolveActiveCard(state);
  }

  if (state.phase === 'BUY_OR_AUCTION' && state.pendingSpaceId !== null) {
    const space = ZAMBIA_BOARD[state.pendingSpaceId];
    const price = space.price ?? 0;
    const reserve = 1200;
    const value = evaluatePropertyValue(state, player.id, space.id);
    if (player.cash >= price && (player.cash - price >= reserve || value >= price * 1.3)) {
      return buyCurrentProperty(state);
    }
    return startAuction(state);
  }

  if (state.phase === 'END_TURN') {
    // 1. Unmortgage properties if bot has plenty of spare cash
    if (player.cash >= 4000) {
      const toUnmortgage = ZAMBIA_BOARD.find((s) => canUnmortgage(state, player.id, s.id));
      if (toUnmortgage) {
        return unmortgageProperty(state, player.id, toUnmortgage.id);
      }
    }

    // 2. Build houses evenly on owned monopolies while keeping a cash buffer
    const buildBuffer = 2500;
    const buildable = ZAMBIA_BOARD.filter(
      (s) =>
        canBuildHouse(state, player.id, s.id) &&
        player.cash - (s.houseCost ?? 0) >= buildBuffer,
    ).sort((a, b) => (b.price ?? 0) - (a.price ?? 0));

    if (buildable.length > 0) {
      return buildHouse(state, player.id, buildable[0].id);
    }

    return endTurn(state);
  }

  return null;
}
