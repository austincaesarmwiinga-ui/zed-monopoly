import { describe, expect, it } from 'vitest';
import { ZAMBIA_BOARD } from '../data/zambiaBoard';
import {
  COLOR_GROUP_LANDING_PROB,
  ZAMBIA_LANDING_PROBS,
  computeMarginalBuildEV,
} from './botEV';
import {
  evaluateBotTradeResponse,
  findHardBotDealCandidates,
  negotiateBotToBotTrade,
  runBotStep,
  shouldBotLeaveJail,
} from './botAI';
import {
  createInitialGameState,
  dismissPendingTrade,
  getPlayerNetWorth,
  hasFullColorSet,
} from './gameEngine';
import { GameState, PlayerSetupConfig } from '../types/game';

const DEFAULT_RULES = {
  freeParkingJackpot: true,
  exactGoBonus: false,
  fastStart: false,
};

describe('Zambia Markov & EV Engine', () => {
  it('computes normalized stationary landing odds reflecting Jail & Zambia card jumps', () => {
    const sum = ZAMBIA_LANDING_PROBS.reduce((s, p) => s + p, 0);
    expect(sum).toBeCloseTo(1.0, 5);
    expect(ZAMBIA_LANDING_PROBS).toHaveLength(40);

    // Orange & Red sit right after Jail and get Chance boosts (Luanshya back-3, Mazabuka jump)
    expect(COLOR_GROUP_LANDING_PROB.orange).toBeGreaterThan(COLOR_GROUP_LANDING_PROB.brown);
    expect(COLOR_GROUP_LANDING_PROB.red).toBeGreaterThan(COLOR_GROUP_LANDING_PROB.brown);
    // Zambia's Chance deck jumps directly to Mazabuka (24), Livingstone (26), Solwezi (32), Lusaka (39)
    expect(ZAMBIA_LANDING_PROBS[24]).toBeGreaterThan(ZAMBIA_LANDING_PROBS[1]);
    expect(ZAMBIA_LANDING_PROBS[39]).toBeGreaterThan(ZAMBIA_LANDING_PROBS[37]);
  });

  it('prioritizes 3-house sweet spot on Orange/Light Blue over expensive Green/Dark Blue builds', () => {
    const state = createInitialGameState(
      [
        { name: 'HardBot', isBot: true, botDifficulty: 'hard', tokenId: 'eagle' },
        { name: 'Rival', isBot: true, botDifficulty: 'medium', tokenId: 'copper' },
      ],
      DEFAULT_RULES,
    );

    // Give HardBot both Orange (16, 18, 19) and Green (31, 32, 34) monopolies
    for (const id of [16, 18, 19, 31, 32, 34]) {
      state.properties[id] = { ownerId: 'p-1', houses: 0, mortgaged: false };
    }

    const orangeEV = computeMarginalBuildEV(state, 16, 3);
    const greenEV = computeMarginalBuildEV(state, 31, 3);
    expect(orangeEV).toBeGreaterThan(greenEV);

    // Reaching 3rd house on Orange beats upgrading a set from 3 -> 4
    state.properties[16].houses = 2;
    state.properties[31].houses = 3;
    expect(computeMarginalBuildEV(state, 16, 3)).toBeGreaterThan(
      computeMarginalBuildEV(state, 31, 3),
    );
  });
});

describe('Hard AI Anti-Exploit Trade Defenses & EV Evaluation', () => {
  it('blocks the junk-deed bypass exploit when human bundles a utility + cash for a strategic piece', () => {
    const state = createInitialGameState(
      [
        { name: 'Human', isBot: false, tokenId: 'eagle' },
        { name: 'HardBot', isBot: true, botDifficulty: 'hard', botPersonality: 'diplomat', tokenId: 'copper' },
      ],
      DEFAULT_RULES,
    );

    // HardBot holds 2 Oranges (16, 18); Human holds ZESCO (12) + cash and asks for 1 Orange (16)
    state.properties[16] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[18] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[12] = { ownerId: 'p-1', houses: 0, mortgaged: false };

    const decision = evaluateBotTradeResponse(state, {
      id: 't-junk-bypass',
      fromPlayerId: 'p-1',
      toPlayerId: 'p-2',
      offerCash: 1600,
      offerPropertyIds: [12],
      offerJailCards: 0,
      requestCash: 0,
      requestPropertyIds: [16],
      requestJailCards: 0,
    });

    expect(decision.action).not.toBe('accept');
  });

  it('guards against handing a human a cheap 2-of-3 high-traffic setup', () => {
    const state = createInitialGameState(
      [
        { name: 'Human', isBot: false, tokenId: 'eagle' },
        { name: 'HardBot', isBot: true, botDifficulty: 'hard', botPersonality: 'shark', tokenId: 'copper' },
      ],
      DEFAULT_RULES,
    );

    // Human already holds 1 Orange (16), asks HardBot for 2nd Orange (18) at just above face value
    state.properties[16] = { ownerId: 'p-1', houses: 0, mortgaged: false };
    state.properties[18] = { ownerId: 'p-2', houses: 0, mortgaged: false };

    const decision = evaluateBotTradeResponse(state, {
      id: 't-setup-snipe',
      fromPlayerId: 'p-1',
      toPlayerId: 'p-2',
      offerCash: 2400,
      offerPropertyIds: [],
      offerJailCards: 0,
      requestCash: 0,
      requestPropertyIds: [18],
      requestJailCards: 0,
    });

    expect(decision.action).not.toBe('accept');
  });

  it('refuses a liquidity-trap mutual swap where HardBot cannot build on Green while rival slams Orange', () => {
    const state = createInitialGameState(
      [
        { name: 'Human', isBot: false, tokenId: 'eagle' },
        { name: 'HardBot', isBot: true, botDifficulty: 'hard', botPersonality: 'accountant', tokenId: 'copper' },
      ],
      DEFAULT_RULES,
    );

    // Human has 2 Oranges (16, 18) + 1 Green (34) + K10,000 cash
    // HardBot has 2 Greens (31, 32) + 1 Orange (19) + only K500 cash (cannot build even 1 K2,000 house!)
    state.properties[16] = { ownerId: 'p-1', houses: 0, mortgaged: false };
    state.properties[18] = { ownerId: 'p-1', houses: 0, mortgaged: false };
    state.properties[34] = { ownerId: 'p-1', houses: 0, mortgaged: false };
    state.players[0].cash = 10000;

    state.properties[31] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[32] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[19] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.players[1].cash = 500;

    // Straight 1-for-1 swap with zero cash -> HardBot must NOT accept blindly!
    const decision = evaluateBotTradeResponse(state, {
      id: 't-liquidity-trap',
      fromPlayerId: 'p-1',
      toPlayerId: 'p-2',
      offerCash: 0,
      offerPropertyIds: [34],
      offerJailCards: 0,
      requestCash: 0,
      requestPropertyIds: [19],
      requestJailCards: 0,
    });

    expect(decision.action).not.toBe('accept');
  });
});

describe('Full Tycoon Dealmaker (Bot-to-Bot, Bridge Trades, Setup Swaps & Memory)', () => {
  it('negotiates and executes mutual monopoly swaps between two Hard bots', () => {
    let state = createInitialGameState(
      [
        { name: 'Human', isBot: false, tokenId: 'eagle' },
        { name: 'HardA', isBot: true, botDifficulty: 'hard', botPersonality: 'diplomat', tokenId: 'copper' },
        { name: 'HardB', isBot: true, botDifficulty: 'hard', botPersonality: 'shark', tokenId: 'drum' },
      ],
      DEFAULT_RULES,
    );

    // HardA (p-2) has 2 Oranges (16, 18) + 1 Red (24)
    // HardB (p-3) has 2 Reds (21, 23) + 1 Orange (19)
    // Both have plenty of cash to build
    state.properties[16] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[18] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[24] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[21] = { ownerId: 'p-3', houses: 0, mortgaged: false };
    state.properties[23] = { ownerId: 'p-3', houses: 0, mortgaged: false };
    state.properties[19] = { ownerId: 'p-3', houses: 0, mortgaged: false };

    state.currentPlayerIndex = 1;
    state.phase = 'END_TURN';
    state.turnNumber = 6;

    // Step 1: HardA stages pendingTrade so spectators can watch live via TradeWatchBanner
    const staged = runBotStep(state);
    expect(staged).not.toBeNull();
    expect(staged!.pendingTrade).not.toBeNull();
    expect(staged!.pendingTrade?.fromPlayerId).toBe('p-2');
    expect(staged!.pendingTrade?.toPlayerId).toBe('p-3');

    // Step 2: HardB seals the staged live trade -> both Hard bots complete their monopolies!
    const sealed = runBotStep(staged!);
    expect(sealed).not.toBeNull();
    expect(sealed!.pendingTrade).toBeNull();
    expect(hasFullColorSet(sealed!, 'p-2', 'orange')).toBe(true);
    expect(hasFullColorSet(sealed!, 'p-3', 'red')).toBe(true);
  });

  it('discovers 2-step bridge trades (swap with B to unlock monopoly with C)', () => {
    const state = createInitialGameState(
      [
        { name: 'HardA', isBot: true, botDifficulty: 'hard', botPersonality: 'diplomat', tokenId: 'eagle' },
        { name: 'HardB', isBot: true, botDifficulty: 'hard', botPersonality: 'accountant', tokenId: 'copper' },
        { name: 'PlayerC', isBot: false, tokenId: 'drum' },
      ],
      DEFAULT_RULES,
    );

    // HardA (p-1) has 2 Oranges (16, 18) + 1 Yellow (26)
    // HardB (p-2) has 1 Red (24) + 1 Yellow (27)
    // PlayerC (p-3) has 3rd Orange (19) + 2 Reds (21, 23)
    state.properties[16] = { ownerId: 'p-1', houses: 0, mortgaged: false };
    state.properties[18] = { ownerId: 'p-1', houses: 0, mortgaged: false };
    state.properties[26] = { ownerId: 'p-1', houses: 0, mortgaged: false };

    state.properties[24] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[27] = { ownerId: 'p-2', houses: 0, mortgaged: false };

    state.properties[19] = { ownerId: 'p-3', houses: 0, mortgaged: false };
    state.properties[21] = { ownerId: 'p-3', houses: 0, mortgaged: false };
    state.properties[23] = { ownerId: 'p-3', houses: 0, mortgaged: false };

    const candidates = findHardBotDealCandidates(state, state.players[0]);
    const bridge = candidates.find((c) => c.kind === 'bridge_step');
    expect(bridge).toBeDefined();
    expect(bridge?.offer.toPlayerId).toBe('p-2');
    expect(bridge?.offer.requestPropertyIds).toContain(24); // Acquires Red from B to trade to C!
  });

  it('executes 1->2 setup consolidation swaps between Hard bots on fragmented boards', () => {
    const state = createInitialGameState(
      [
        { name: 'HardA', isBot: true, botDifficulty: 'hard', botPersonality: 'diplomat', tokenId: 'eagle' },
        { name: 'HardB', isBot: true, botDifficulty: 'hard', botPersonality: 'gambler', tokenId: 'copper' },
        { name: 'Human', isBot: false, tokenId: 'drum' },
      ],
      DEFAULT_RULES,
    );

    // Split board: HardA & HardB each hold 1 Orange and 1 Red, Human holds the 3rd of each
    state.properties[16] = { ownerId: 'p-1', houses: 0, mortgaged: false };
    state.properties[21] = { ownerId: 'p-1', houses: 0, mortgaged: false };

    state.properties[18] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[23] = { ownerId: 'p-2', houses: 0, mortgaged: false };

    state.properties[19] = { ownerId: 'p-3', houses: 0, mortgaged: false };
    state.properties[24] = { ownerId: 'p-3', houses: 0, mortgaged: false };

    const candidates = findHardBotDealCandidates(state, state.players[0]);
    const setupCand = candidates.find((c) => c.kind === 'setup_swap');
    expect(setupCand).toBeDefined();

    const agreed = negotiateBotToBotTrade(state, state.players[0], candidates);
    expect(agreed).not.toBeNull();
  });

  it('remembers rejected bot deals so HardBot does not spam the exact same offer again', () => {
    let state = createInitialGameState(
      [
        { name: 'Human', isBot: false, tokenId: 'eagle' },
        { name: 'HardBot', isBot: true, botDifficulty: 'hard', botPersonality: 'shark', tokenId: 'copper' },
      ],
      DEFAULT_RULES,
    );

    state.properties[16] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[18] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[19] = { ownerId: 'p-1', houses: 0, mortgaged: false };
    state.turnNumber = 5;

    const firstCandidates = findHardBotDealCandidates(state, state.players[1]);
    expect(firstCandidates.length).toBeGreaterThan(0);
    const firstOffer = firstCandidates[0].offer;

    // Human rejects the pending offer
    state = { ...state, pendingTrade: firstOffer };
    state = dismissPendingTrade(state);
    expect(state.pendingTrade).toBeNull();

    // Next turn: the exact same un-sweetened offer must be filtered out!
    state = { ...state, turnNumber: 6 };
    const nextCandidates = findHardBotDealCandidates(state, state.players[1]);
    const repeatedSame = nextCandidates.find(
      (c) =>
        c.offer.toPlayerId === firstOffer.toPlayerId &&
        c.offer.offerCash === firstOffer.offerCash &&
        c.offer.requestPropertyIds.join(',') === firstOffer.requestPropertyIds.join(','),
    );
    expect(repeatedSame).toBeUndefined();
  });
});

describe('Full Tournament Tactics (Debt Order, Unmortgage Priority, Jail, Auctions)', () => {
  it('mortgages dead singletons FIRST in debt instead of selling houses on a monopoly', () => {
    let state = createInitialGameState(
      [
        { name: 'Human', isBot: false, tokenId: 'eagle' },
        { name: 'HardBot', isBot: true, botDifficulty: 'hard', botPersonality: 'shark', tokenId: 'copper' },
      ],
      DEFAULT_RULES,
    );

    // HardBot has 3-house Orange monopoly (16, 18, 19) AND dead singletons (12 ZESCO, 6 Mongu)
    for (const id of [16, 18, 19]) {
      state.properties[id] = { ownerId: 'p-2', houses: 3, mortgaged: false };
    }
    state.properties[12] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[6] = { ownerId: 'p-2', houses: 0, mortgaged: false };

    state.players[1].cash = 200;
    state.phase = 'DEBT';
    state.pendingDebt = {
      debtorId: 'p-2',
      creditorId: 'p-1',
      amount: 1000,
      reason: 'Rent',
    };

    // Step until debt settles
    for (let i = 0; i < 6 && state.phase === 'DEBT'; i++) {
      const next = runBotStep(state);
      if (!next) break;
      state = next;
    }

    expect(state.phase).toBe('END_TURN');
    // All 3 houses on Orange must remain intact — dead assets absorbed the debt!
    expect(state.properties[16].houses).toBe(3);
    expect(state.properties[18].houses).toBe(3);
    expect(state.properties[19].houses).toBe(3);
    expect(state.properties[12].mortgaged).toBe(true);
  });

  it('immediately unmortgages a mortgaged deed inside a completed color set even with K1,500 cash', () => {
    let state = createInitialGameState(
      [
        { name: 'Human', isBot: false, tokenId: 'eagle' },
        { name: 'HardBot', isBot: true, botDifficulty: 'hard', botPersonality: 'accountant', tokenId: 'copper' },
      ],
      DEFAULT_RULES,
    );

    state.properties[16] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[18] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[19] = { ownerId: 'p-2', houses: 0, mortgaged: true }; // Unmortgage cost K1,100
    state.players[1].cash = 1500;
    state.currentPlayerIndex = 1;
    state.phase = 'END_TURN';

    const next = runBotStep(state);
    expect(next).not.toBeNull();
    expect(next!.properties[19].mortgaged).toBe(false);
  });

  it('camps in Jail when opponent builds Pink/Orange (spaces 11-19) even if many other tiles are unowned', () => {
    const state = createInitialGameState(
      [
        { name: 'Human', isBot: false, tokenId: 'eagle' },
        { name: 'HardBot', isBot: true, botDifficulty: 'hard', botPersonality: 'accountant', tokenId: 'copper' },
      ],
      DEFAULT_RULES,
    );

    // Human owns built-up Orange monopoly (3 houses each = K5,500–K6,000 right outside Jail!)
    // HardBot already has Brown monopoly (1, 3), while >15 other deeds are still unowned
    state.properties[16] = { ownerId: 'p-1', houses: 3, mortgaged: false };
    state.properties[18] = { ownerId: 'p-1', houses: 3, mortgaged: false };
    state.properties[19] = { ownerId: 'p-1', houses: 3, mortgaged: false };
    state.properties[1] = { ownerId: 'p-2', houses: 0, mortgaged: false };
    state.properties[3] = { ownerId: 'p-2', houses: 0, mortgaged: false };

    state.players[1].inJail = true;
    state.players[1].cash = 8000;

    expect(shouldBotLeaveJail(state, state.players[1])).toBe('stay');
  });

  it('prevents rivals from sniping cheap auctions below 88% face value', () => {
    const state = createInitialGameState(
      [
        { name: 'Human', isBot: false, tokenId: 'eagle' },
        { name: 'HardBot', isBot: true, botDifficulty: 'hard', botPersonality: 'shark', tokenId: 'copper' },
      ],
      DEFAULT_RULES,
    );

    // Chipata (16, price K1,800) in auction with Human leading at K1,200 (67%)
    state.phase = 'AUCTION';
    state.pendingSpaceId = 16;
    state.auction = {
      spaceId: 16,
      highestBid: 1200,
      highestBidderId: 'p-1',
      activeBidderIds: ['p-1', 'p-2'],
      currentBidderIndex: 1,
    };

    const next = runBotStep(state);
    expect(next).not.toBeNull();
    expect(next!.auction?.highestBidderId).toBe('p-2');
    expect(next!.auction?.highestBid).toBeGreaterThan(1200);
  });
});

/* ============================================================================
 * MONTE CARLO AI BENCHMARKS (100% Fair Dice & Unrigged Cards)
 * ============================================================================ */

function simulateFullBotGame(configs: PlayerSetupConfig[], maxSteps = 2200): {
  winnerId: string | null;
  turns: number;
  tradesExecuted: number;
  completed: boolean;
} {
  let state: GameState = createInitialGameState(configs, DEFAULT_RULES);
  let tradesExecuted = 0;
  let lastTradeSeq = 0;

  for (let step = 0; step < maxSteps && state.phase !== 'GAME_OVER'; step++) {
    const next = runBotStep(state);
    if (!next) break;
    if (next.lastEvent?.type === 'trade' && next.lastEvent.seq !== lastTradeSeq) {
      tradesExecuted += 1;
      lastTradeSeq = next.lastEvent.seq;
    }
    state = next;
  }

  let winnerId = state.winnerId;
  if (!winnerId) {
    // Score by net worth if game reached maxSteps cap
    const alive = state.players.filter((p) => !p.bankrupt);
    alive.sort((a, b) => getPlayerNetWorth(state, b.id) - getPlayerNetWorth(state, a.id));
    winnerId = alive[0]?.id ?? null;
  }

  return {
    winnerId,
    turns: state.turnNumber,
    tradesExecuted,
    completed: state.phase === 'GAME_OVER',
  };
}

describe('Monte Carlo AI Strength & Deal-Velocity Benchmarks', () => {
  it('Hard Tycoon AI dominates 3 Medium bots well above the 25% baseline', () => {
    const games = 64;
    let hardWins = 0;
    let totalTrades = 0;

    for (let i = 0; i < games; i++) {
      // Rotate seat order each game to eliminate turn-order bias
      const configs: PlayerSetupConfig[] = [
        { name: 'HardBot', isBot: true, botDifficulty: 'hard', tokenId: 'eagle' },
        { name: 'Med1', isBot: true, botDifficulty: 'medium', tokenId: 'copper' },
        { name: 'Med2', isBot: true, botDifficulty: 'medium', tokenId: 'drum' },
        { name: 'Med3', isBot: true, botDifficulty: 'medium', tokenId: 'jeep' },
      ];
      const shift = i % 4;
      const rotated = [...configs.slice(shift), ...configs.slice(0, shift)];
      const hardPlayerId = `p-${((4 - shift) % 4) + 1}`;

      const res = simulateFullBotGame(rotated, 2200);
      if (res.winnerId === hardPlayerId) hardWins += 1;
      totalTrades += res.tradesExecuted;
    }

    const winRate = hardWins / games;
    console.log(
      `[Benchmark: 1 Hard vs 3 Medium] Hard win rate: ${(winRate * 100).toFixed(1)}% (${hardWins}/${games}), avg trades/game: ${(totalTrades / games).toFixed(2)}`,
    );
    // 4-player fair baseline is 25%; Hard's true win rate (~54–60%) clears 42% reliably across fair dice variance
    expect(winRate).toBeGreaterThanOrEqual(0.42);
  }, 20000);

  it('4-Hard Tycoon Table actively makes deals with each other without stalling', () => {
    const games = 24;
    let totalTrades = 0;
    let completedGames = 0;

    for (let i = 0; i < games; i++) {
      const res = simulateFullBotGame(
        [
          { name: 'Chanda', isBot: true, botDifficulty: 'hard', tokenId: 'eagle' },
          { name: 'Mutale', isBot: true, botDifficulty: 'hard', tokenId: 'copper' },
          { name: 'Bwalya', isBot: true, botDifficulty: 'hard', tokenId: 'drum' },
          { name: 'Thandiwe', isBot: true, botDifficulty: 'hard', tokenId: 'jeep' },
        ],
        2400,
      );
      totalTrades += res.tradesExecuted;
      if (res.completed) completedGames += 1;
    }

    const avgTrades = totalTrades / games;
    console.log(
      `[Benchmark: 4-Hard Tycoon Table] Avg trades/game: ${avgTrades.toFixed(2)}, decisively completed: ${completedGames}/${games}`,
    );
    expect(avgTrades).toBeGreaterThanOrEqual(2.0);
    expect(completedGames).toBeGreaterThanOrEqual(Math.floor(games * 0.5));
  }, 20000);
});
