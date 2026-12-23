import { describe, expect, it } from 'vitest';
import { ZAMBIA_BOARD } from '../data/zambiaBoard';
import {
  buildHouse,
  buyCurrentProperty,
  calculateRent,
  createInitialGameState,
  declareBankruptcy,
  endTurn,
  getColorGroupHouseTotal,
  getNextBuildableSpaceInGroup,
  getNextSellableSpaceInGroup,
  mortgageProperty,
  passAuction,
  placeAuctionBid,
  rollDiceAndMove,
  sellHouse,
  startAuction,
} from './gameEngine';
import { runBotStep } from './botAI';

const DEFAULT_RULES = {
  freeParkingJackpot: true,
  exactGoBonus: false,
  fastStart: false,
};

const TWO_PLAYERS = [
  { name: 'Chanda', isBot: false, tokenId: 'eagle' },
  { name: 'Mutale', isBot: true, tokenId: 'copper' },
];

describe('Zambia Monopoly Engine', () => {
  it('has 40 spaces covering all 10 provinces, 4 airports, and 2 utilities', () => {
    expect(ZAMBIA_BOARD).toHaveLength(40);
    const properties = ZAMBIA_BOARD.filter((s) => s.type === 'property');
    const airports = ZAMBIA_BOARD.filter((s) => s.type === 'airport');
    const utilities = ZAMBIA_BOARD.filter((s) => s.type === 'utility');
    expect(properties).toHaveLength(22);
    expect(airports).toHaveLength(4);
    expect(utilities).toHaveLength(2);

    const provinces = new Set(properties.map((p) => p.province));
    expect(provinces.size).toBe(10);
  });

  it('allows rolling, buying a property, and paying rent with monopoly bonus', () => {
    let state = createInitialGameState(TWO_PLAYERS, DEFAULT_RULES);
    // Player 1 rolls 1+2 = 3 -> lands on Nakonde (id 3, K600)
    state = rollDiceAndMove(state, [1, 2]);
    expect(state.players[0].position).toBe(3);
    expect(state.phase).toBe('BUY_OR_AUCTION');

    state = buyCurrentProperty(state);
    expect(state.properties[3].ownerId).toBe('p-1');
    expect(state.players[0].cash).toBe(15000 - 600);
    expect(state.phase).toBe('END_TURN');

    // Give p-1 Chinsali (id 1) too -> full Brown monopoly!
    state.properties[1] = { ownerId: 'p-1', houses: 0, mortgaged: false };
    expect(calculateRent(state, ZAMBIA_BOARD[3], 5)).toBe(80); // 40 * 2 monopoly bonus

    // Build house on Chinsali (even building)
    state = buildHouse(state, 'p-1', 1);
    expect(state.properties[1].houses).toBe(1);
    expect(calculateRent(state, ZAMBIA_BOARD[1], 5)).toBe(100);
  });

  it('supports auctions and bidding to completion', () => {
    let state = createInitialGameState(TWO_PLAYERS, DEFAULT_RULES);
    state = rollDiceAndMove(state, [1, 2]); // Nakonde
    state = startAuction(state);
    expect(state.phase).toBe('AUCTION');

    state = placeAuctionBid(state, 'p-1', 300);
    state = placeAuctionBid(state, 'p-2', 400);
    state = passAuction(state, 'p-1');

    expect(state.phase).toBe('END_TURN');
    expect(state.properties[3].ownerId).toBe('p-2');
    expect(state.players[1].cash).toBe(15000 - 400);
  });

  it('supports mortgaging and bankruptcy win condition', () => {
    let state = createInitialGameState(TWO_PLAYERS, DEFAULT_RULES);
    state.properties[39] = { ownerId: 'p-1', houses: 0, mortgaged: false };
    state = mortgageProperty(state, 'p-1', 39);
    expect(state.properties[39].mortgaged).toBe(true);
    expect(state.players[0].cash).toBe(15000 + 2000);

    state = declareBankruptcy(state, 'p-2');
    expect(state.phase).toBe('GAME_OVER');
    expect(state.winnerId).toBe('p-1');
  });

  it('selects next legal build and sell spaces evenly across a completed color set', () => {
    let state = createInitialGameState(TWO_PLAYERS, DEFAULT_RULES);
    state.properties[1] = { ownerId: 'p-1', houses: 0, mortgaged: false };
    state.properties[3] = { ownerId: 'p-1', houses: 0, mortgaged: false };

    expect(getColorGroupHouseTotal(state, 'brown')).toBe(0);
    expect(getNextSellableSpaceInGroup(state, 'p-1', 'brown')).toBeNull();

    // Build 1st house -> Chinsali (1)
    const firstBuild = getNextBuildableSpaceInGroup(state, 'p-1', 'brown');
    expect(firstBuild).toBe(1);
    state = buildHouse(state, 'p-1', firstBuild!);
    expect(getColorGroupHouseTotal(state, 'brown')).toBe(1);

    // Build 2nd house -> Nakonde (3) due to even building rule
    const secondBuild = getNextBuildableSpaceInGroup(state, 'p-1', 'brown');
    expect(secondBuild).toBe(3);
    state = buildHouse(state, 'p-1', secondBuild!);
    expect(getColorGroupHouseTotal(state, 'brown')).toBe(2);

    // Build 3rd house -> Chinsali (1) again (2 houses vs 1)
    const thirdBuild = getNextBuildableSpaceInGroup(state, 'p-1', 'brown');
    expect(thirdBuild).toBe(1);
    state = buildHouse(state, 'p-1', thirdBuild!);
    expect(getColorGroupHouseTotal(state, 'brown')).toBe(3);

    // Next sellable must be Chinsali (1) because it has the highest count (2 vs 1)
    const firstSell = getNextSellableSpaceInGroup(state, 'p-1', 'brown');
    expect(firstSell).toBe(1);
    state = sellHouse(state, 'p-1', firstSell!);
    expect(getColorGroupHouseTotal(state, 'brown')).toBe(2);
  });

  it('allows AI bots to play a turn cleanly without crashing', () => {
    let state = createInitialGameState(TWO_PLAYERS, DEFAULT_RULES);
    state = rollDiceAndMove(state, [1, 3]); // tax K2,000
    state = endTurn(state);
    expect(state.currentPlayerIndex).toBe(1); // Bot turn

    for (let i = 0; i < 10 && state.currentPlayerIndex === 1 && state.phase !== 'GAME_OVER'; i++) {
      const next = runBotStep(state);
      if (!next) break;
      state = next;
    }
    expect(state.turnNumber).toBeGreaterThanOrEqual(1);
  });
});
