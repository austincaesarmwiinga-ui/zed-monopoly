import { describe, expect, it } from 'vitest';
import { ZAMBIA_BOARD } from '../data/zambiaBoard';
import { ALL_CARDS_BY_ID } from '../data/zambiaCards';
import {
  buildHouse,
  buyCurrentProperty,
  calculateRent,
  cancelPendingTrade,
  createInitialGameState,
  declareBankruptcy,
  dismissPendingTrade,
  endTurn,
  executeTrade,
  getCardMovePlan,
  getColorGroupHouseTotal,
  getNextBuildableSpaceInGroup,
  getNextSellableSpaceInGroup,
  logTradeProposal,
  logTradeRejection,
  mortgageProperty,
  passAuction,
  payPendingDebt,
  placeAuctionBid,
  resolveActiveCard,
  rollDiceAndMove,
  sellHouse,
  startAuction,
} from './gameEngine';
import {
  evaluateBotTradeResponse,
  findProactiveBotTrade,
  runBotStep,
  shouldBotLeaveJail,
} from './botAI';
import {
  ensureBotPersonalities,
  generateBotChatterForTransition,
  generateBotRepliesToUser,
} from './botPersonality';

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
    let state = createInitialGameState(TWO_PLAYERS, DEFAULT_RULES, { randomizeFirstPlayer: false });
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
    let state = createInitialGameState(TWO_PLAYERS, DEFAULT_RULES, { randomizeFirstPlayer: false });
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

  it('evaluates bot trade responses with accept, counter-offer, and reject', () => {
    const state = createInitialGameState(TWO_PLAYERS, DEFAULT_RULES);
    // Give bot (p-2) Chinsali (id 1, price K600)
    state.properties[1] = { ownerId: 'p-2', houses: 0, mortgaged: false };

    // 1. Fair offer -> Accept (bot values Chinsali at 1.55x = K930 since it's half of the 2-town brown set)
    const acceptDecision = evaluateBotTradeResponse(state, {
      id: 't-accept',
      fromPlayerId: 'p-1',
      toPlayerId: 'p-2',
      offerCash: 950,
      offerPropertyIds: [],
      offerJailCards: 0,
      requestCash: 0,
      requestPropertyIds: [1],
      requestJailCards: 0,
    });
    expect(acceptDecision.action).toBe('accept');

    // 2. Slightly low offer -> Counter-offer asking for fairer cash
    const counterDecision = evaluateBotTradeResponse(state, {
      id: 't-counter',
      fromPlayerId: 'p-1',
      toPlayerId: 'p-2',
      offerCash: 300,
      offerPropertyIds: [],
      offerJailCards: 0,
      requestCash: 0,
      requestPropertyIds: [1],
      requestJailCards: 0,
    });
    expect(counterDecision.action).toBe('counter');
    if (counterDecision.action === 'counter') {
      expect(counterDecision.counterOffer.offerCash).toBeGreaterThan(300);
    }

    // 3. Impossible cash request -> Reject
    const rejectDecision = evaluateBotTradeResponse(state, {
      id: 't-reject',
      fromPlayerId: 'p-1',
      toPlayerId: 'p-2',
      offerCash: 0,
      offerPropertyIds: [],
      offerJailCards: 0,
      requestCash: 999999,
      requestPropertyIds: [],
      requestJailCards: 0,
    });
    expect(rejectDecision.action).toBe('reject');
  });

  it('differentiates Easy vs Hard bot strategies (late-game Jail hiding and proactive trades)', () => {
    const state = createInitialGameState(
      [
        { name: 'Chanda', isBot: false, tokenId: 'eagle' },
        { name: 'EasyBot', isBot: true, botDifficulty: 'easy', tokenId: 'copper' },
        { name: 'HardBot', isBot: true, botDifficulty: 'hard', tokenId: 'drum' },
      ],
      DEFAULT_RULES,
    );

    // 1. Proactive trade: HardBot owns 2 of 3 Orange properties (16, 18), Chanda owns 19
    state.properties[16] = { ownerId: 'p-3', houses: 0, mortgaged: false };
    state.properties[18] = { ownerId: 'p-3', houses: 0, mortgaged: false };
    state.properties[19] = { ownerId: 'p-1', houses: 0, mortgaged: false };
    const hardOffer = findProactiveBotTrade(state, state.players[2]);
    expect(hardOffer).not.toBeNull();
    expect(hardOffer?.toPlayerId).toBe('p-1');
    expect(hardOffer?.requestPropertyIds).toContain(19);

    // EasyBot never initiates proactive trades even when 1 away from a monopoly
    state.properties[1] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[3] = { ownerId: 'p-1', houses: 0, mortgaged: false };
    expect(findProactiveBotTrade(state, state.players[1])).toBeNull();

    // 2. Late-game Jail hiding: fill most of the board and give Chanda built-up Green monopoly
    for (const sp of ZAMBIA_BOARD) {
      if (state.properties[sp.id] && !state.properties[sp.id].ownerId) {
        state.properties[sp.id] = { ownerId: 'p-1', houses: 0, mortgaged: false };
      }
    }
    state.properties[31] = { ownerId: 'p-1', houses: 4, mortgaged: false };
    state.properties[32] = { ownerId: 'p-1', houses: 4, mortgaged: false };
    state.properties[34] = { ownerId: 'p-1', houses: 4, mortgaged: false };

    state.players[1].inJail = true;
    state.players[2].inJail = true;
    // HardBot stays safely in Jail to dodge high rents, while EasyBot pays bail
    expect(shouldBotLeaveJail(state, state.players[2])).toBe('stay');
    expect(shouldBotLeaveJail(state, state.players[1])).toBe('bail');
  });

  it('allows AI bots to play a turn cleanly without crashing', () => {
    let state = createInitialGameState(TWO_PLAYERS, DEFAULT_RULES, { randomizeFirstPlayer: false });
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

  it('computes forward card movement plans around the board and flags passing GO', () => {
    // From Space 36 (Chance) to Livingstone (Space 26): must go forward 30 spaces passing GO, never backwards
    const toLivingstone = getCardMovePlan(36, ALL_CARDS_BY_ID['ch-4']);
    expect(toLivingstone).toEqual({
      fromPos: 36,
      toPos: 26,
      direction: 'forward',
      steps: 30,
      passesGo: true,
    });

    // From Space 36 (Chance) to Lusaka (Space 39): near forward 3 spaces, does not pass GO
    const toLusaka = getCardMovePlan(36, ALL_CARDS_BY_ID['ch-1']);
    expect(toLusaka).toEqual({
      fromPos: 36,
      toPos: 39,
      direction: 'forward',
      steps: 3,
      passesGo: false,
    });

    // Go back 3 spaces from Space 7 -> Space 4
    const goBack = getCardMovePlan(7, ALL_CARDS_BY_ID['ch-7']);
    expect(goBack).toEqual({
      fromPos: 7,
      toPos: 4,
      direction: 'backward',
      steps: 3,
      passesGo: false,
    });

    // Nearest airport from Space 36 -> KKIA (Space 5), passes GO
    const nearestAirport = getCardMovePlan(36, ALL_CARDS_BY_ID['ch-5']);
    expect(nearestAirport).toEqual({
      fromPos: 36,
      toPos: 5,
      direction: 'forward',
      steps: 9,
      passesGo: true,
    });
  });

  it('distributes pay_each Chance card debt to other players instead of Free Parking', () => {
    let state = createInitialGameState(
      [
        { name: 'Chanda', isBot: false, tokenId: 'eagle' },
        { name: 'Mutale', isBot: true, tokenId: 'copper' },
        { name: 'Bwalya', isBot: true, tokenId: 'drum' },
      ],
      DEFAULT_RULES,
      { randomizeFirstPlayer: false },
    );
    const initialPot = state.freeParkingPot;
    state.players[0].cash = 600; // Cannot afford K500 x 2 = K1,000
    state.phase = 'ACTION_CARD';
    state.activeCard = ALL_CARDS_BY_ID['ch-12']; // Pay each player K500

    state = resolveActiveCard(state);
    expect(state.phase).toBe('DEBT');
    expect(state.pendingDebt?.amount).toBe(1000);
    expect(state.pendingDebt?.payEachRecipientIds).toEqual(['p-2', 'p-3']);

    // Player raises cash (e.g. via mortgage) and settles debt
    state.players[0].cash = 1200;
    state = payPendingDebt(state);
    expect(state.phase).toBe('END_TURN');
    expect(state.players[0].cash).toBe(200);
    expect(state.players[1].cash).toBe(15500);
    expect(state.players[2].cash).toBe(15500);
    expect(state.freeParkingPot).toBe(initialPot);
  });

  it('moves player after settling 3rd-turn Jail bail debt', () => {
    let state = createInitialGameState(TWO_PLAYERS, DEFAULT_RULES, { randomizeFirstPlayer: false });
    state.players[0].position = 10;
    state.players[0].inJail = true;
    state.players[0].jailTurns = 2;
    state.players[0].cash = 200; // Short of K500 bail

    // Rolls 1+3 = 4 (non-doubles on 3rd turn) -> enters DEBT with postDebtMoveSteps: 4
    state = rollDiceAndMove(state, [1, 3]);
    expect(state.phase).toBe('DEBT');
    expect(state.pendingDebt?.postDebtMoveSteps).toBe(4);
    expect(state.players[0].position).toBe(10);

    // Raise cash and settle bail -> should move 4 spaces to Space 14
    state.players[0].cash = 700;
    state = payPendingDebt(state);
    expect(state.players[0].position).toBe(14);
    expect(state.players[0].cash).toBe(200);
    expect(state.phase).toBe('BUY_OR_AUCTION');
  });

  it('auto-assigns unique personalities to bots and generates offline bot chatter & replies', () => {
    const allBots = [
      { name: 'Chanda', isBot: true, botDifficulty: 'easy' as const, tokenId: 'eagle' },
      { name: 'Mutale', isBot: true, botDifficulty: 'medium' as const, tokenId: 'copper' },
      { name: 'Bwalya', isBot: true, botDifficulty: 'hard' as const, tokenId: 'drum' },
      { name: 'Mwamba', isBot: true, botDifficulty: 'hard' as const, tokenId: 'falls' },
    ];
    let state = createInitialGameState(allBots, DEFAULT_RULES, { randomizeFirstPlayer: false });
    const assigned = state.players.map((p) => p.botPersonality);
    expect(assigned.every(Boolean)).toBe(true);
    expect(new Set(assigned).size).toBe(4);

    // Opening banter on match start
    const opening = generateBotChatterForTransition(null, state, []);
    expect(opening.length).toBe(2);
    expect(opening[0].senderName).not.toBe(opening[1].senderName);

    // Rent banter: p-1 lands on p-2's property -> both bots banter
    state.properties[3] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    const beforeRent = state;
    const afterRent = rollDiceAndMove(beforeRent, [1, 2]);
    const rentChat = generateBotChatterForTransition(beforeRent, afterRent, []);
    expect(rentChat.length).toBe(2);
    expect(rentChat.map((m) => m.senderName).sort()).toEqual(['Chanda', 'Mutale']);

    // Spectator message mentioning a specific bot gets a reply from that bot
    const replies = generateBotRepliesToUser(afterRent, 'Spectator', 'Hey Bwalya, nice move!', false, []);
    expect(replies.length).toBeGreaterThanOrEqual(1);
    expect(replies[0].senderName).toBe('Bwalya');

    // ensureBotPersonalities backfills legacy saved games
    const legacy = {
      ...state,
      chat: undefined,
      players: state.players.map((p) => ({ ...p, botPersonality: undefined })),
    };
    const migrated = ensureBotPersonalities(legacy);
    expect(migrated.players.every((p) => Boolean(p.botPersonality))).toBe(true);
    expect(Array.isArray(migrated.chat)).toBe(true);
  });

  it('prevents Hard AI from selling a full color set or handing over a monopoly for cash', () => {
    const state = createInitialGameState(
      [
        { name: 'Chanda', isBot: false, tokenId: 'eagle' },
        { name: 'HardBot', isBot: true, botDifficulty: 'hard', botPersonality: 'diplomat', tokenId: 'copper' },
      ],
      DEFAULT_RULES,
    );

    // Give HardBot the entire Orange color set (16, 18, 19)
    state.properties[16] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[18] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[19] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.players[0].cash = 50000;

    // 1. Asking to buy the entire Orange color set for massive cash -> Hard REJECTS
    const wholeSetDecision = evaluateBotTradeResponse(state, {
      id: 't-whole-set',
      fromPlayerId: 'p-1',
      toPlayerId: 'p-2',
      offerCash: 20000,
      offerPropertyIds: [],
      offerJailCards: 0,
      requestCash: 0,
      requestPropertyIds: [16, 18, 19],
      requestJailCards: 0,
    });
    expect(wholeSetDecision.action).toBe('reject');
    if (wholeSetDecision.action === 'reject') {
      expect(wholeSetDecision.reason.toLowerCase()).toContain('orange');
    }

    // 2. Asking for just 1 card out of HardBot's completed Orange set -> Hard REJECTS
    const breakSetDecision = evaluateBotTradeResponse(state, {
      id: 't-break-set',
      fromPlayerId: 'p-1',
      toPlayerId: 'p-2',
      offerCash: 10000,
      offerPropertyIds: [],
      offerJailCards: 0,
      requestCash: 0,
      requestPropertyIds: [16],
      requestJailCards: 0,
    });
    expect(breakSetDecision.action).toBe('reject');

    // 3. Human owns 1 Red (21), HardBot owns 2 Reds (23, 24). Human asks for both Reds at once!
    state.properties[21] = { ownerId: 'p-1', houses: 0, mortgaged: false };
    state.properties[23] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[24] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    const multiCardMonopolyDecision = evaluateBotTradeResponse(state, {
      id: 't-multi-red',
      fromPlayerId: 'p-1',
      toPlayerId: 'p-2',
      offerCash: 15000,
      offerPropertyIds: [],
      offerJailCards: 0,
      requestCash: 0,
      requestPropertyIds: [23, 24],
      requestJailCards: 0,
    });
    expect(multiCardMonopolyDecision.action).toBe('reject');
    if (multiCardMonopolyDecision.action === 'reject') {
      expect(multiCardMonopolyDecision.reason.toLowerCase()).toContain('red');
    }
  });

  it('Hard AI smart-counters for a monopoly piece when human asks for a monopoly piece', () => {
    const state = createInitialGameState(
      [
        { name: 'Chanda', isBot: false, tokenId: 'eagle' },
        { name: 'HardBot', isBot: true, botDifficulty: 'hard', botPersonality: 'accountant', tokenId: 'copper' },
      ],
      DEFAULT_RULES,
    );

    // Human owns 2 Reds (21, 23), HardBot owns the 3rd Red (24)
    state.properties[21] = { ownerId: 'p-1', houses: 0, mortgaged: false };
    state.properties[23] = { ownerId: 'p-1', houses: 0, mortgaged: false };
    state.properties[24] = { ownerId: 'p-2', houses: 0, mortgaged: false };

    // HardBot owns 2 Oranges (16, 18), Human owns the 3rd Orange (19)
    state.properties[16] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[18] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[19] = { ownerId: 'p-1', houses: 0, mortgaged: false };

    // Keep human cash low enough that they can't immediately spam 2+ houses on Red
    state.players[0].cash = 2000;

    // Human offers only cash for HardBot's Red (24) -> HardBot smart-counters requesting Orange (19)!
    const decision = evaluateBotTradeResponse(state, {
      id: 't-smart-counter',
      fromPlayerId: 'p-1',
      toPlayerId: 'p-2',
      offerCash: 1000,
      offerPropertyIds: [],
      offerJailCards: 0,
      requestCash: 0,
      requestPropertyIds: [24],
      requestJailCards: 0,
    });
    expect(decision.action).toBe('counter');
    if (decision.action === 'counter') {
      expect(decision.counterOffer.offerPropertyIds).toContain(19);
    }
  });

  it('records itemized trade logs, notices, cancellations, and rejections', () => {
    let state = createInitialGameState(TWO_PLAYERS, DEFAULT_RULES);
    state.properties[1] = { ownerId: 'p-1', houses: 0, mortgaged: false };
    state.properties[3] = { ownerId: 'p-2', houses: 0, mortgaged: false };

    const offer = {
      id: 't-log-1',
      fromPlayerId: 'p-1',
      toPlayerId: 'p-2',
      offerCash: 500,
      offerPropertyIds: [1],
      offerJailCards: 0,
      requestCash: 0,
      requestPropertyIds: [3],
      requestJailCards: 0,
    };

    // Proposal log (appendLog prepends newest entry at index 0)
    const proposed = logTradeProposal({ ...state, pendingTrade: offer }, offer, false);
    expect(proposed.logs[0].text).toContain('Chinsali + K500');
    expect(proposed.logs[0].text).toContain('Nakonde');

    // Cancel pending trade
    const cancelled = cancelPendingTrade(proposed);
    expect(cancelled.pendingTrade).toBeNull();
    expect(cancelled.logs[0].text).toContain('withdrew');
    expect(cancelled.logs[0].text).toContain('Chinsali + K500');

    // Dismiss / reject trade
    const dismissed = dismissPendingTrade(proposed);
    expect(dismissed.pendingTrade).toBeNull();
    expect(dismissed.logs[0].text).toContain('declined');
    expect(dismissed.logs[0].text).toContain('Nakonde');

    // Explicit rejection with reason
    const rejectedWithReason = logTradeRejection(state, offer, "Won't break my Brown color set");
    expect(rejectedWithReason.logs[0].text).toContain(
      "Won't break my Brown color set",
    );

    // Completed trade has itemized log + itemized TabletopNotice
    const completed = executeTrade(state, offer);
    expect(completed.logs[0].text).toContain('Chinsali + K500');
    expect(completed.logs[0].text).toContain('Nakonde');
    expect(completed.lastNotice?.kind).toBe('trade');
    expect(completed.lastNotice?.tradeDetails?.fromSummary).toBe('Chinsali + K500');
    expect(completed.lastNotice?.tradeDetails?.toSummary).toBe('Nakonde');
  });

  it('prevents Hard bot from looping mortgage and unmortgage on the same property during END_TURN', () => {
    let state = createInitialGameState(
      [
        { name: 'Chanda', isBot: false, tokenId: 'eagle' },
        { name: 'HardBot', isBot: true, botDifficulty: 'hard', botPersonality: 'accountant', tokenId: 'copper' },
      ],
      DEFAULT_RULES,
    );

    // Put HardBot in END_TURN with a Green monopoly (31, 32, 34; houseCost K2,000) and a dead singleton (6; mortgage K500)
    // Cash K1,600 + K500 mortgage = K2,100 < K2,000 house + reserve, so it must NOT mortgage/unmortgage in a loop!
    state.currentPlayerIndex = 1;
    state.phase = 'END_TURN';
    state.players[1].cash = 1600;
    state.properties[31] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[32] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[34] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[6] = { ownerId: 'p-2', houses: 0, mortgaged: false };

    let steps = 0;
    while (state.currentPlayerIndex === 1 && steps < 10) {
      const next = runBotStep(state);
      if (!next) break;
      state = next;
      steps += 1;
    }

    // Turn must finish promptly without burning cash in a mortgage/unmortgage loop
    expect(state.currentPlayerIndex).toBe(0);
    expect(steps).toBeLessThanOrEqual(3);
    expect(state.players[1].cash).toBe(1600);
    expect(state.properties[6].mortgaged).toBe(false);
  });

  it('uses an opening dice roll-off to pick the highest roller as starting player', () => {
    const fourPlayers = [
      { name: 'Austin', isBot: false, tokenId: 'eagle' },
      { name: 'Mwamba', isBot: true, botDifficulty: 'hard' as const, tokenId: 'copper' },
      { name: 'Zewe', isBot: true, botDifficulty: 'hard' as const, tokenId: 'drum' },
      { name: 'Dorcas', isBot: true, botDifficulty: 'hard' as const, tokenId: 'jeep' },
    ];
    const starters = new Set<number>();
    for (let i = 0; i < 40; i++) {
      const state = createInitialGameState(fourPlayers, DEFAULT_RULES);
      starters.add(state.currentPlayerIndex);
      expect(state.lastNotice?.kind).toBe('opening_roll');
      const rolls = state.lastNotice?.openingRolls ?? [];
      expect(rolls).toHaveLength(4);
      const winnerEntry = rolls[state.currentPlayerIndex];
      expect(winnerEntry.isWinner).toBe(true);
      expect(winnerEntry.total).toBe(winnerEntry.dice[0] + winnerEntry.dice[1]);
      // Winner must have the unique highest roll in the final roll-off!
      for (let j = 0; j < rolls.length; j++) {
        if (j !== state.currentPlayerIndex) {
          expect(winnerEntry.total).toBeGreaterThanOrEqual(rolls[j].total);
        }
      }
    }
    // Across 40 fair roll-offs, multiple different seats must start first
    expect(starters.size).toBeGreaterThanOrEqual(3);
  });
});
