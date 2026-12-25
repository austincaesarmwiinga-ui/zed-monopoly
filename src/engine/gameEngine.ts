import {
  AIRPORT_IDS,
  AIRPORT_RENTS,
  GO_SALARY,
  JAIL_BAIL,
  STARTING_CASH,
  UTILITY_IDS,
  UTILITY_MULTIPLIER_ONE,
  UTILITY_MULTIPLIER_TWO,
  ZAMBIA_BOARD,
  ZAMBIA_TOKENS,
  formatKwacha,
  getGroupSpaceIds,
  isOwnableSpace,
} from '../data/zambiaBoard';
import { ALL_CARDS_BY_ID, CHANCE_CARDS, CHEST_CARDS } from '../data/zambiaCards';
import {
  BoardSpace,
  BotPersonality,
  CardDeckType,
  CardMovePlan,
  ColorGroup,
  GameCard,
  GameState,
  HouseRules,
  LogEntry,
  OpeningRollEntry,
  Player,
  PlayerSetupConfig,
  PropertyState,
  TabletopNotice,
  TradeOffer,
} from '../types/game';

function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

let logCounter = 0;
function makeLog(turn: number, text: string, tone: LogEntry['tone'] = 'info'): LogEntry {
  logCounter += 1;
  return { id: `log-${Date.now()}-${logCounter}`, turn, text, tone };
}

function withEvent(
  state: GameState,
  type: NonNullable<GameState['lastEvent']>['type'],
): GameState {
  return {
    ...state,
    lastEvent: { type, seq: (state.lastEvent?.seq ?? 0) + 1 },
  };
}

function withNotice(
  state: GameState,
  notice: Omit<TabletopNotice, 'seq'>,
): GameState {
  return {
    ...state,
    lastNotice: { ...notice, seq: (state.lastNotice?.seq ?? 0) + 1 },
  };
}

function appendLog(
  state: GameState,
  text: string,
  tone: LogEntry['tone'] = 'info',
): GameState {
  const logs = [makeLog(state.turnNumber, text, tone), ...state.logs].slice(0, 80);
  return { ...state, logs };
}

function rollOpeningOrder(players: Player[]): {
  winnerIndex: number;
  rolls: OpeningRollEntry[];
  hadTieBreaker: boolean;
} {
  if (players.length <= 1) {
    return {
      winnerIndex: 0,
      rolls: players.map((p) => ({ playerId: p.id, dice: [6, 6], total: 12, isWinner: true })),
      hadTieBreaker: false,
    };
  }

  const initialDice: Array<[number, number]> = players.map(() => [
    Math.floor(Math.random() * 6) + 1,
    Math.floor(Math.random() * 6) + 1,
  ]);
  const tieBreakDice: Array<[number, number] | undefined> = players.map(() => undefined);
  let activeDice = initialDice.map((d) => [...d] as [number, number]);
  let contenders = players.map((_, idx) => idx);
  let hadTieBreaker = false;

  for (let round = 0; round < 20; round++) {
    let maxTotal = -1;
    for (const idx of contenders) {
      const t = activeDice[idx][0] + activeDice[idx][1];
      if (t > maxTotal) maxTotal = t;
    }
    const tied = contenders.filter((idx) => activeDice[idx][0] + activeDice[idx][1] === maxTotal);
    if (tied.length === 1) {
      const winnerIndex = tied[0];
      const rolls: OpeningRollEntry[] = players.map((p, idx) => ({
        playerId: p.id,
        dice: initialDice[idx],
        total: initialDice[idx][0] + initialDice[idx][1],
        tieBreaker: tieBreakDice[idx],
        isWinner: idx === winnerIndex,
      }));
      return { winnerIndex, rolls, hadTieBreaker };
    }
    hadTieBreaker = true;
    contenders = tied;
    for (const idx of contenders) {
      const reroll: [number, number] = [
        Math.floor(Math.random() * 6) + 1,
        Math.floor(Math.random() * 6) + 1,
      ];
      activeDice[idx] = reroll;
      tieBreakDice[idx] = reroll;
    }
  }

  // Fallback after 20 straight ties (astronomically rare)
  const winnerIndex = contenders[Math.floor(Math.random() * contenders.length)];
  const rolls: OpeningRollEntry[] = players.map((p, idx) => ({
    playerId: p.id,
    dice: initialDice[idx],
    total: initialDice[idx][0] + initialDice[idx][1],
    tieBreaker: tieBreakDice[idx],
    isWinner: idx === winnerIndex,
  }));
  return { winnerIndex, rolls, hadTieBreaker };
}

export function createInitialGameState(
  configs: PlayerSetupConfig[],
  rules: HouseRules,
  options?: { randomizeFirstPlayer?: boolean },
): GameState {
  const personalityPool = shuffle<BotPersonality>([
    'shark',
    'diplomat',
    'gambler',
    'accountant',
    'showboat',
    'underdog',
  ]);
  let botPersonalityIdx = 0;

  const players: Player[] = configs.map((cfg, idx) => {
    const token = ZAMBIA_TOKENS.find((t) => t.id === cfg.tokenId) ?? ZAMBIA_TOKENS[idx % ZAMBIA_TOKENS.length];
    const assignedPersonality = cfg.isBot
      ? (cfg.botPersonality ?? personalityPool[botPersonalityIdx++ % personalityPool.length])
      : undefined;
    return {
      id: `p-${idx + 1}`,
      name: cfg.name.trim() || `Player ${idx + 1}`,
      isBot: cfg.isBot,
      botDifficulty: cfg.isBot ? (cfg.botDifficulty ?? 'medium') : undefined,
      botPersonality: assignedPersonality,
      token,
      cash: STARTING_CASH,
      position: 0,
      inJail: false,
      jailTurns: 0,
      getOutOfJailCards: 0,
      bankrupt: false,
      doublesCount: 0,
    };
  });

  const properties: Record<number, PropertyState> = {};
  for (const space of ZAMBIA_BOARD) {
    if (isOwnableSpace(space)) {
      properties[space.id] = { ownerId: null, houses: 0, mortgaged: false };
    }
  }

  const initialLogs: LogEntry[] = [
    makeLog(1, `Welcome to Zambia Monopoly! Each player starts with ${formatKwacha(STARTING_CASH)}.`, 'info'),
  ];

  // Optional Fast Start: deal 2 random color properties to each player
  if (rules.fastStart) {
    const dealable = shuffle(
      ZAMBIA_BOARD.filter((s) => s.type === 'property' && s.id !== 39 && s.id !== 37).map((s) => s.id),
    );
    for (const p of players) {
      const dealt: string[] = [];
      for (let k = 0; k < 2 && dealable.length > 0; k++) {
        const sid = dealable.pop()!;
        properties[sid] = { ownerId: p.id, houses: 0, mortgaged: false };
        dealt.push(ZAMBIA_BOARD[sid].shortName);
      }
      initialLogs.unshift(makeLog(1, `Fast Start: ${p.name} begins owning ${dealt.join(' & ')}.`, 'info'));
    }
  }

  const shouldRollFirst = options?.randomizeFirstPlayer ?? true;
  let startingPlayerIndex = 0;
  let openingNotice: TabletopNotice | undefined;

  if (shouldRollFirst && players.length > 1) {
    const rollOff = rollOpeningOrder(players);
    startingPlayerIndex = rollOff.winnerIndex;
    const starter = players[startingPlayerIndex];
    const starterRoll = rollOff.rolls[startingPlayerIndex];
    const summary = rollOff.rolls
      .map((r, idx) => `${players[idx].name} ${r.total}`)
      .join(', ');
    initialLogs.unshift(
      makeLog(
        1,
        `Opening roll-off: ${starter.name} rolled ${starterRoll.dice[0]}+${starterRoll.dice[1]} (${starterRoll.total}) to go first! (${summary})`,
        'info',
      ),
    );
    openingNotice = {
      seq: 1,
      kind: 'opening_roll',
      title: `${starter.name} goes first`,
      subtitle: rollOff.hadTieBreaker ? 'Highest opening roll (tie-breaker)' : 'Highest opening dice roll',
      toPlayerId: starter.id,
      openingRolls: rollOff.rolls,
    };
  }

  return {
    id: `zm-${Date.now()}`,
    turnNumber: 1,
    players,
    currentPlayerIndex: startingPlayerIndex,
    properties,
    phase: 'ROLL',
    lastDice: [1, 1],
    hasRolledThisTurn: false,
    rolledDoubles: false,
    freeParkingPot: rules.freeParkingJackpot ? 500 : 0,
    rules,
    chanceDeck: shuffle(CHANCE_CARDS.map((c) => c.id)),
    chestDeck: shuffle(CHEST_CARDS.map((c) => c.id)),
    activeCard: null,
    pendingSpaceId: null,
    auction: null,
    pendingTrade: null,
    lastBotTradeTurnByPlayer: {},
    lastBotToBotTradeTurnByPlayer: {},
    rejectedBotDeals: {},
    pendingDebt: null,
    winnerId: null,
    logs: initialLogs,
    chat: [],
    lastNotice: openingNotice,
  };
}

export function getCurrentPlayer(state: GameState): Player {
  return state.players[state.currentPlayerIndex];
}

export function getPlayerById(state: GameState, playerId: string): Player | undefined {
  return state.players.find((p) => p.id === playerId);
}

export function hasFullColorSet(state: GameState, playerId: string, group: ColorGroup): boolean {
  const ids = getGroupSpaceIds(group);
  return ids.every((id) => state.properties[id]?.ownerId === playerId);
}

export function calculateRent(
  state: GameState,
  space: BoardSpace,
  diceTotal: number,
  utilityMultiplierOverride?: number,
): number {
  const prop = state.properties[space.id];
  if (!prop || !prop.ownerId || prop.mortgaged) return 0;

  if (space.type === 'property' && space.rents && space.colorGroup) {
    if (prop.houses > 0) {
      return space.rents[Math.min(prop.houses, 5)];
    }
    const base = space.rents[0];
    return hasFullColorSet(state, prop.ownerId, space.colorGroup) ? base * 2 : base;
  }

  if (space.type === 'airport') {
    const ownedCount = AIRPORT_IDS.filter((id) => state.properties[id]?.ownerId === prop.ownerId).length;
    return AIRPORT_RENTS[Math.max(0, Math.min(ownedCount - 1, 3))];
  }

  if (space.type === 'utility') {
    if (utilityMultiplierOverride) return diceTotal * utilityMultiplierOverride;
    const ownedCount = UTILITY_IDS.filter((id) => state.properties[id]?.ownerId === prop.ownerId).length;
    return diceTotal * (ownedCount >= 2 ? UTILITY_MULTIPLIER_TWO : UTILITY_MULTIPLIER_ONE);
  }

  return 0;
}

export function canBuildHouse(state: GameState, playerId: string, spaceId: number): boolean {
  const space = ZAMBIA_BOARD[spaceId];
  if (!space || space.type !== 'property' || !space.colorGroup || !space.houseCost) return false;
  const player = getPlayerById(state, playerId);
  if (!player || player.bankrupt || player.cash < space.houseCost) return false;
  const prop = state.properties[spaceId];
  if (!prop || prop.ownerId !== playerId || prop.mortgaged || prop.houses >= 5) return false;

  const groupIds = getGroupSpaceIds(space.colorGroup);
  if (!groupIds.every((id) => state.properties[id]?.ownerId === playerId && !state.properties[id]?.mortgaged)) {
    return false;
  }
  const minHouses = Math.min(...groupIds.map((id) => state.properties[id].houses));
  return prop.houses === minHouses;
}

export function canSellHouse(state: GameState, playerId: string, spaceId: number): boolean {
  const space = ZAMBIA_BOARD[spaceId];
  if (!space || space.type !== 'property' || !space.colorGroup) return false;
  const prop = state.properties[spaceId];
  if (!prop || prop.ownerId !== playerId || prop.houses <= 0) return false;

  const groupIds = getGroupSpaceIds(space.colorGroup);
  const maxHouses = Math.max(...groupIds.map((id) => state.properties[id].houses));
  return prop.houses === maxHouses;
}

/**
 * Returns the next legal property spaceId in a color set where a house/hotel can be built
 * under Monopoly's even-building rule (or null if none can be built right now).
 */
export function getNextBuildableSpaceInGroup(
  state: GameState,
  playerId: string,
  group: ColorGroup,
): number | null {
  const groupIds = getGroupSpaceIds(group);
  for (const id of groupIds) {
    if (canBuildHouse(state, playerId, id)) return id;
  }
  return null;
}

/**
 * Returns the next legal property spaceId in a color set where a house/hotel can be sold
 * under Monopoly's even-selling rule (highest-built property first, or null if none).
 */
export function getNextSellableSpaceInGroup(
  state: GameState,
  playerId: string,
  group: ColorGroup,
): number | null {
  const groupIds = [...getGroupSpaceIds(group)].reverse();
  for (const id of groupIds) {
    if (canSellHouse(state, playerId, id)) return id;
  }
  return null;
}

/** Total building units (1–4 = houses, 5 = hotel) across all properties in a color group. */
export function getColorGroupHouseTotal(state: GameState, group: ColorGroup): number {
  const groupIds = getGroupSpaceIds(group);
  return groupIds.reduce((sum, id) => sum + (state.properties[id]?.houses ?? 0), 0);
}

export function canMortgage(state: GameState, playerId: string, spaceId: number): boolean {
  const space = ZAMBIA_BOARD[spaceId];
  const prop = state.properties[spaceId];
  if (!space || !prop || prop.ownerId !== playerId || prop.mortgaged) return false;
  if (space.colorGroup) {
    const groupIds = getGroupSpaceIds(space.colorGroup);
    if (groupIds.some((id) => state.properties[id].houses > 0)) return false;
  }
  return true;
}

export function canUnmortgage(state: GameState, playerId: string, spaceId: number): boolean {
  const space = ZAMBIA_BOARD[spaceId];
  const prop = state.properties[spaceId];
  const player = getPlayerById(state, playerId);
  if (!space || !prop || !player || prop.ownerId !== playerId || !prop.mortgaged) return false;
  const cost = Math.round((space.mortgageValue ?? 0) * 1.1);
  return player.cash >= cost;
}

export function getUnmortgageCost(space: BoardSpace): number {
  return Math.round((space.mortgageValue ?? 0) * 1.1);
}

export function getPlayerNetWorth(state: GameState, playerId: string): number {
  const player = getPlayerById(state, playerId);
  if (!player || player.bankrupt) return 0;
  let total = player.cash;
  for (const space of ZAMBIA_BOARD) {
    const prop = state.properties[space.id];
    if (prop && prop.ownerId === playerId) {
      total += prop.mortgaged ? (space.mortgageValue ?? 0) : (space.price ?? 0);
      if (prop.houses > 0 && space.houseCost) {
        total += prop.houses * space.houseCost;
      }
    }
  }
  return total;
}

function updatePlayer(state: GameState, playerId: string, patch: Partial<Player>): GameState {
  return {
    ...state,
    players: state.players.map((p) => (p.id === playerId ? { ...p, ...patch } : p)),
  };
}

function chargePlayer(
  state: GameState,
  debtorId: string,
  amount: number,
  creditorId: string | null,
  reason: string,
  addToParkingPot = false,
): GameState {
  const debtor = getPlayerById(state, debtorId);
  if (!debtor || amount <= 0) return state;

  if (debtor.cash >= amount) {
    let next = updatePlayer(state, debtorId, { cash: debtor.cash - amount });
    if (creditorId) {
      const creditor = getPlayerById(next, creditorId);
      if (creditor && !creditor.bankrupt) {
        next = updatePlayer(next, creditorId, { cash: creditor.cash + amount });
      }
    } else if (addToParkingPot && next.rules.freeParkingJackpot) {
      next = { ...next, freeParkingPot: next.freeParkingPot + amount };
    }
    return next;
  }

  // Player cannot pay right now -> enter DEBT phase so they can mortgage/sell houses or go bankrupt
  return {
    ...state,
    phase: 'DEBT',
    pendingDebt: { debtorId, creditorId, amount, reason },
  };
}

function sendPlayerToJail(state: GameState, playerId: string, reason: string): GameState {
  let next = updatePlayer(state, playerId, {
    position: 10,
    inJail: true,
    jailTurns: 0,
    doublesCount: 0,
  });
  next = {
    ...next,
    rolledDoubles: false,
    phase: 'END_TURN',
    activeCard: null,
    pendingSpaceId: null,
  };
  next = appendLog(next, reason, 'alert');
  next = withNotice(next, {
    kind: 'jail',
    title: 'Sent to Jail',
    subtitle: reason,
    fromPlayerId: playerId,
  });
  return withEvent(next, 'jail');
}

function drawCard(state: GameState, deck: CardDeckType): GameState {
  const deckKey = deck === 'chance' ? 'chanceDeck' : 'chestDeck';
  const ids = [...state[deckKey]];
  const cardId = ids.shift()!;
  ids.push(cardId);
  const card = ALL_CARDS_BY_ID[cardId];
  const player = getCurrentPlayer(state);

  let next: GameState = {
    ...state,
    [deckKey]: ids,
    activeCard: card,
    phase: 'ACTION_CARD',
  };
  next = appendLog(
    next,
    `${player.name} drew ${deck === 'chance' ? 'Chance' : 'Community Chest'}: "${card.title}"`,
    'card',
  );
  return withEvent(next, 'card');
}

function resolveLanding(
  state: GameState,
  playerId: string,
  diceTotal: number,
  opts?: { doubleAirportRent?: boolean; utilityOverride?: number },
): GameState {
  const player = getPlayerById(state, playerId)!;
  const space = ZAMBIA_BOARD[player.position];

  if (space.type === 'go') {
    return { ...state, phase: 'END_TURN' };
  }

  if (space.type === 'jail') {
    return appendLog({ ...state, phase: 'END_TURN' }, `${player.name} is just visiting Jail.`, 'info');
  }

  if (space.type === 'parking') {
    if (state.rules.freeParkingJackpot && state.freeParkingPot > 0) {
      const pot = state.freeParkingPot;
      let next = updatePlayer(state, playerId, { cash: player.cash + pot });
      next = { ...next, freeParkingPot: 0, phase: 'END_TURN' };
      next = appendLog(
        next,
        `${player.name} landed on Free Parking and collected the ${formatKwacha(pot)} jackpot!`,
        'money',
      );
      next = withNotice(next, {
        kind: 'earned',
        title: 'Free Parking jackpot',
        subtitle: `${player.name} collected the pot`,
        amount: pot,
        toPlayerId: playerId,
      });
      return withEvent(next, 'money_earned');
    }
    return appendLog({ ...state, phase: 'END_TURN' }, `${player.name} relaxes at Free Parking.`, 'info');
  }

  if (space.type === 'gotojail') {
    return sendPlayerToJail(state, playerId, `${player.name} landed on Go to Jail!`);
  }

  if (space.type === 'tax') {
    const tax = space.taxAmount ?? 1000;
    let next = appendLog(state, `${player.name} owes ${formatKwacha(tax)} for ${space.name}.`, 'money');
    next = chargePlayer(next, playerId, tax, null, space.name, true);
    if (next.phase !== 'DEBT') {
      next = { ...next, phase: 'END_TURN' };
      next = withNotice(next, {
        kind: 'paid',
        title: space.name,
        subtitle: `${player.name} paid tax`,
        amount: tax,
        fromPlayerId: playerId,
      });
    }
    return withEvent(next, 'money_paid');
  }

  if (space.type === 'chance') {
    return drawCard(state, 'chance');
  }

  if (space.type === 'chest') {
    return drawCard(state, 'chest');
  }

  // Ownable space (property, airport, utility)
  const prop = state.properties[space.id];
  if (!prop.ownerId) {
    return {
      ...state,
      phase: 'BUY_OR_AUCTION',
      pendingSpaceId: space.id,
    };
  }

  if (prop.ownerId === playerId) {
    return appendLog(
      { ...state, phase: 'END_TURN' },
      `${player.name} landed on their own property (${space.shortName}).`,
      'info',
    );
  }

  if (prop.mortgaged) {
    return appendLog(
      { ...state, phase: 'END_TURN' },
      `${space.shortName} is mortgaged — no rent due.`,
      'info',
    );
  }

  const owner = getPlayerById(state, prop.ownerId)!;
  let rent = calculateRent(state, space, diceTotal, opts?.utilityOverride);
  if (opts?.doubleAirportRent && space.type === 'airport') {
    rent *= 2;
  }

  let next = appendLog(
    state,
    `${player.name} pays ${formatKwacha(rent)} rent to ${owner.name} for ${space.shortName}.`,
    'money',
  );
  next = chargePlayer(next, playerId, rent, owner.id, `Rent for ${space.shortName}`);
  if (next.phase !== 'DEBT') {
    next = { ...next, phase: 'END_TURN' };
    next = withNotice(next, {
      kind: 'rent',
      title: `Rent · ${space.shortName}`,
      subtitle: `${player.name} paid ${owner.name}`,
      amount: rent,
      fromPlayerId: playerId,
      toPlayerId: owner.id,
    });
  }
  return withEvent(next, 'rent');
}

export function rollDiceAndMove(state: GameState, forcedDice?: [number, number]): GameState {
  if (state.phase !== 'ROLL') return state;
  const player = getCurrentPlayer(state);
  if (player.bankrupt) return state;

  const d1 = forcedDice ? forcedDice[0] : Math.floor(Math.random() * 6) + 1;
  const d2 = forcedDice ? forcedDice[1] : Math.floor(Math.random() * 6) + 1;
  const total = d1 + d2;
  const isDoubles = d1 === d2;

  let next: GameState = {
    ...state,
    lastDice: [d1, d2],
    hasRolledThisTurn: true,
    rolledDoubles: isDoubles,
  };
  next = withEvent(next, 'roll');

  // Handle Jail logic
  if (player.inJail) {
    if (isDoubles) {
      next = updatePlayer(next, player.id, {
        inJail: false,
        jailTurns: 0,
        doublesCount: 0,
      });
      next = { ...next, rolledDoubles: false }; // No extra turn after escaping via doubles
      next = appendLog(next, `${player.name} rolled doubles (${d1}+${d2}) and escaped Jail!`, 'info');
    } else if (player.jailTurns >= 2) {
      // 3rd failed roll: must pay bail and move
      next = updatePlayer(next, player.id, { inJail: false, jailTurns: 0 });
      next = appendLog(
        next,
        `${player.name} rolled ${d1}+${d2} on 3rd Jail turn and pays ${formatKwacha(JAIL_BAIL)} bail.`,
        'money',
      );
      next = chargePlayer(next, player.id, JAIL_BAIL, null, 'Jail Bail', true);
      if (next.phase === 'DEBT' && next.pendingDebt) {
        return {
          ...next,
          pendingDebt: {
            ...next.pendingDebt,
            postDebtMoveSteps: total,
          },
        };
      }
    } else {
      next = updatePlayer(next, player.id, { jailTurns: player.jailTurns + 1 });
      next = { ...next, phase: 'END_TURN', rolledDoubles: false };
      return appendLog(
        next,
        `${player.name} rolled ${d1}+${d2} and stays in Jail (attempt ${player.jailTurns + 1}/3).`,
        'info',
      );
    }
  } else if (isDoubles) {
    const newDoubles = player.doublesCount + 1;
    if (newDoubles >= 3) {
      return sendPlayerToJail(
        next,
        player.id,
        `${player.name} rolled doubles 3 times in a row (${d1}+${d2}) and was sent to Jail!`,
      );
    }
    next = updatePlayer(next, player.id, { doublesCount: newDoubles });
  } else {
    next = updatePlayer(next, player.id, { doublesCount: 0 });
  }

  // Move player forward
  const activePlayer = getPlayerById(next, player.id)!;
  const oldPos = activePlayer.position;
  const newPos = (oldPos + total) % 40;
  const passedGo = oldPos + total >= 40;

  let cashBonus = 0;
  if (passedGo) {
    cashBonus = newPos === 0 && next.rules.exactGoBonus ? GO_SALARY * 2 : GO_SALARY;
  }

  next = updatePlayer(next, player.id, {
    position: newPos,
    cash: activePlayer.cash + cashBonus,
  });

  const dest = ZAMBIA_BOARD[newPos];
  next = appendLog(
    next,
    `${player.name} rolled ${d1}+${d2} (${total})${isDoubles ? ' [Doubles!]' : ''} → landed on ${dest.name}.`,
    'info',
  );
  if (cashBonus > 0) {
    next = appendLog(
      next,
      `${player.name} ${newPos === 0 ? 'landed on' : 'passed'} GO and collected ${formatKwacha(cashBonus)}!`,
      'money',
    );
    next = withNotice(next, {
      kind: 'earned',
      title: newPos === 0 ? 'Exact GO bonus' : 'GO salary',
      subtitle: `${player.name} collected salary`,
      amount: cashBonus,
      toPlayerId: player.id,
    });
    next = withEvent(next, 'go');
  }

  return resolveLanding(next, player.id, total);
}

export function payJailBail(state: GameState): GameState {
  if (state.phase !== 'ROLL') return state;
  const player = getCurrentPlayer(state);
  if (!player.inJail || player.cash < JAIL_BAIL) return state;

  let next = updatePlayer(state, player.id, {
    cash: player.cash - JAIL_BAIL,
    inJail: false,
    jailTurns: 0,
  });
  if (next.rules.freeParkingJackpot) {
    next = { ...next, freeParkingPot: next.freeParkingPot + JAIL_BAIL };
  }
  next = appendLog(next, `${player.name} paid ${formatKwacha(JAIL_BAIL)} bail to leave Jail.`, 'money');
  next = withNotice(next, {
    kind: 'paid',
    title: 'Jail bail paid',
    subtitle: `${player.name} released from Jail`,
    amount: JAIL_BAIL,
    fromPlayerId: player.id,
  });
  return withEvent(next, 'money_paid');
}

export function useJailCard(state: GameState): GameState {
  if (state.phase !== 'ROLL') return state;
  const player = getCurrentPlayer(state);
  if (!player.inJail || player.getOutOfJailCards <= 0) return state;

  let next = updatePlayer(state, player.id, {
    inJail: false,
    jailTurns: 0,
    getOutOfJailCards: player.getOutOfJailCards - 1,
  });
  next = appendLog(next, `${player.name} used a Get Out of Jail Free pass.`, 'card');
  next = withNotice(next, {
    kind: 'earned',
    title: 'Jail Free pass used',
    subtitle: `${player.name} released from Jail`,
    toPlayerId: player.id,
  });
  return withEvent(next, 'card');
}

export function buyCurrentProperty(state: GameState): GameState {
  if (state.phase !== 'BUY_OR_AUCTION' || state.pendingSpaceId === null) return state;
  const player = getCurrentPlayer(state);
  const space = ZAMBIA_BOARD[state.pendingSpaceId];
  const price = space.price ?? 0;
  if (player.cash < price) return state;

  let next = updatePlayer(state, player.id, { cash: player.cash - price });
  next = {
    ...next,
    properties: {
      ...next.properties,
      [space.id]: { ownerId: player.id, houses: 0, mortgaged: false },
    },
    phase: 'END_TURN',
    pendingSpaceId: null,
  };
  next = appendLog(next, `${player.name} bought ${space.name} for ${formatKwacha(price)}.`, 'money');
  next = withNotice(next, {
    kind: 'buy',
    title: `Bought ${space.shortName}`,
    subtitle: `${player.name} acquired title deed`,
    amount: price,
    fromPlayerId: player.id,
  });
  return withEvent(next, 'buy');
}

export function startAuction(state: GameState): GameState {
  if (state.phase !== 'BUY_OR_AUCTION' || state.pendingSpaceId === null) return state;
  const space = ZAMBIA_BOARD[state.pendingSpaceId];
  const activeBidderIds = state.players.filter((p) => !p.bankrupt).map((p) => p.id);

  let next: GameState = {
    ...state,
    phase: 'AUCTION',
    auction: {
      spaceId: space.id,
      highestBid: 0,
      highestBidderId: null,
      activeBidderIds,
      currentBidderIndex: 0,
    },
  };
  next = appendLog(next, `Auction started for ${space.name}!`, 'info');
  return withEvent(next, 'auction');
}

function finalizeAuction(state: GameState): GameState {
  const auction = state.auction;
  if (!auction) return state;
  const space = ZAMBIA_BOARD[auction.spaceId];

  if (auction.highestBidderId && auction.highestBid > 0) {
    const winner = getPlayerById(state, auction.highestBidderId)!;
    let next = updatePlayer(state, winner.id, { cash: winner.cash - auction.highestBid });
    next = {
      ...next,
      properties: {
        ...next.properties,
        [space.id]: { ownerId: winner.id, houses: 0, mortgaged: false },
      },
      auction: null,
      pendingSpaceId: null,
      phase: 'END_TURN',
    };
    next = appendLog(
      next,
      `${winner.name} won the auction for ${space.name} at ${formatKwacha(auction.highestBid)}!`,
      'money',
    );
    next = withNotice(next, {
      kind: 'buy',
      title: `Auction won · ${space.shortName}`,
      subtitle: `${winner.name} took the deed`,
      amount: auction.highestBid,
      fromPlayerId: winner.id,
    });
    return withEvent(next, 'buy');
  }

  let next: GameState = {
    ...state,
    auction: null,
    pendingSpaceId: null,
    phase: 'END_TURN',
  };
  return appendLog(next, `No bids placed — ${space.name} remains with the Bank.`, 'info');
}

export function placeAuctionBid(state: GameState, playerId: string, amount: number): GameState {
  const auction = state.auction;
  if (state.phase !== 'AUCTION' || !auction) return state;
  const currentBidderId = auction.activeBidderIds[auction.currentBidderIndex];
  if (currentBidderId !== playerId) return state;

  const player = getPlayerById(state, playerId);
  if (!player || amount <= auction.highestBid || amount > player.cash) return state;

  const nextIndex = (auction.currentBidderIndex + 1) % auction.activeBidderIds.length;
  let next: GameState = {
    ...state,
    auction: {
      ...auction,
      highestBid: amount,
      highestBidderId: playerId,
      currentBidderIndex: nextIndex,
    },
  };
  next = appendLog(next, `${player.name} bid ${formatKwacha(amount)}.`, 'info');
  // If only 1 bidder remains, finalize immediately
  if (auction.activeBidderIds.length === 1) {
    return finalizeAuction(next);
  }
  return next;
}

export function passAuction(state: GameState, playerId: string): GameState {
  const auction = state.auction;
  if (state.phase !== 'AUCTION' || !auction) return state;
  const currentBidderId = auction.activeBidderIds[auction.currentBidderIndex];
  if (currentBidderId !== playerId) return state;

  const player = getPlayerById(state, playerId)!;
  const remaining = auction.activeBidderIds.filter((id) => id !== playerId);

  let next = appendLog(state, `${player.name} passed on the auction.`, 'info');

  if (remaining.length === 0) {
    return finalizeAuction({ ...next, auction: { ...auction, activeBidderIds: [] } });
  }
  if (remaining.length === 1 && auction.highestBidderId === remaining[0]) {
    return finalizeAuction({ ...next, auction: { ...auction, activeBidderIds: remaining } });
  }

  const nextIndex = auction.currentBidderIndex % remaining.length;
  return {
    ...next,
    auction: {
      ...auction,
      activeBidderIds: remaining,
      currentBidderIndex: nextIndex,
    },
  };
}

/**
 * Computes the exact board movement plan for a Chance / Community Chest card
 * so both local and online UIs animate forward around corners (never backwards on advance)
 * and visibly pay GO when crossing Space 0.
 */
export function getCardMovePlan(playerPos: number, card: GameCard): CardMovePlan | null {
  switch (card.effect.kind) {
    case 'move_to': {
      const target = card.effect.spaceId;
      const steps = (target - playerPos + 40) % 40;
      const passesGo = card.effect.collectGo && steps > 0 && playerPos + steps >= 40;
      return { fromPos: playerPos, toPos: target, direction: 'forward', steps, passesGo };
    }
    case 'move_back': {
      const steps = card.effect.steps;
      const toPos = (playerPos - steps + 40) % 40;
      return { fromPos: playerPos, toPos, direction: 'backward', steps, passesGo: false };
    }
    case 'nearest_airport': {
      const target = AIRPORT_IDS.find((id) => id > playerPos) ?? AIRPORT_IDS[0];
      const steps = (target - playerPos + 40) % 40;
      const passesGo = steps > 0 && playerPos + steps >= 40;
      return { fromPos: playerPos, toPos: target, direction: 'forward', steps, passesGo };
    }
    case 'nearest_utility': {
      const target = UTILITY_IDS.find((id) => id > playerPos) ?? UTILITY_IDS[0];
      const steps = (target - playerPos + 40) % 40;
      const passesGo = steps > 0 && playerPos + steps >= 40;
      return { fromPos: playerPos, toPos: target, direction: 'forward', steps, passesGo };
    }
    case 'jail':
      return { fromPos: playerPos, toPos: 10, direction: 'jail', steps: 0, passesGo: false };
    default:
      return null;
  }
}

export function resolveActiveCard(state: GameState): GameState {
  if (state.phase !== 'ACTION_CARD' || !state.activeCard) return state;
  const card = state.activeCard;
  const player = getCurrentPlayer(state);
  let next: GameState = { ...state, activeCard: null };

  switch (card.effect.kind) {
    case 'collect': {
      next = updatePlayer(next, player.id, { cash: player.cash + card.effect.amount });
      next = appendLog(next, `${player.name} collected ${formatKwacha(card.effect.amount)}.`, 'money');
      next = withNotice(next, {
        kind: 'earned',
        title: card.title,
        subtitle: `${player.name} earned Kwacha`,
        amount: card.effect.amount,
        toPlayerId: player.id,
      });
      return withEvent({ ...next, phase: 'END_TURN' }, 'money_earned');
    }
    case 'pay': {
      next = chargePlayer(next, player.id, card.effect.amount, null, card.title, true);
      if (next.phase !== 'DEBT') {
        next = { ...next, phase: 'END_TURN' };
        next = withNotice(next, {
          kind: 'paid',
          title: card.title,
          subtitle: `${player.name} paid fee`,
          amount: card.effect.amount,
          fromPlayerId: player.id,
        });
      }
      return withEvent(next, 'money_paid');
    }
    case 'jail': {
      return sendPlayerToJail(next, player.id, `${player.name} was sent directly to Jail!`);
    }
    case 'get_out_of_jail': {
      next = updatePlayer(next, player.id, { getOutOfJailCards: player.getOutOfJailCards + 1 });
      next = appendLog(next, `${player.name} saved a Get Out of Jail Free pass to Deeds.`, 'card');
      next = withNotice(next, {
        kind: 'earned',
        title: 'Get Out of Jail Free',
        subtitle: `${player.name} saved pass to Deeds`,
        toPlayerId: player.id,
      });
      return withEvent({ ...next, phase: 'END_TURN' }, 'money_earned');
    }
    case 'move_to': {
      const target = card.effect.spaceId;
      const passedGo = card.effect.collectGo && target <= player.position && target !== player.position;
      const bonus = passedGo ? (target === 0 && next.rules.exactGoBonus ? GO_SALARY * 2 : GO_SALARY) : 0;
      next = updatePlayer(next, player.id, { position: target, cash: player.cash + bonus });
      if (bonus > 0) {
        next = appendLog(next, `${player.name} collected ${formatKwacha(bonus)} for passing GO!`, 'money');
      }
      return resolveLanding(next, player.id, next.lastDice[0] + next.lastDice[1]);
    }
    case 'move_back': {
      const newPos = (player.position - card.effect.steps + 40) % 40;
      next = updatePlayer(next, player.id, { position: newPos });
      next = appendLog(next, `${player.name} moved back to ${ZAMBIA_BOARD[newPos].name}.`, 'info');
      return resolveLanding(next, player.id, next.lastDice[0] + next.lastDice[1]);
    }
    case 'nearest_airport': {
      const target = AIRPORT_IDS.find((id) => id > player.position) ?? AIRPORT_IDS[0];
      const passedGo = target < player.position;
      const bonus = passedGo ? GO_SALARY : 0;
      next = updatePlayer(next, player.id, { position: target, cash: player.cash + bonus });
      if (bonus > 0) {
        next = appendLog(next, `${player.name} passed GO and collected ${formatKwacha(bonus)}!`, 'money');
      }
      return resolveLanding(next, player.id, next.lastDice[0] + next.lastDice[1], {
        doubleAirportRent: true,
      });
    }
    case 'nearest_utility': {
      const target = UTILITY_IDS.find((id) => id > player.position) ?? UTILITY_IDS[0];
      const passedGo = target < player.position;
      const bonus = passedGo ? GO_SALARY : 0;
      next = updatePlayer(next, player.id, { position: target, cash: player.cash + bonus });
      if (bonus > 0) {
        next = appendLog(next, `${player.name} passed GO and collected ${formatKwacha(bonus)}!`, 'money');
      }
      return resolveLanding(next, player.id, next.lastDice[0] + next.lastDice[1], {
        utilityOverride: UTILITY_MULTIPLIER_TWO,
      });
    }
    case 'repairs': {
      let houses = 0;
      let hotels = 0;
      for (const prop of Object.values(next.properties)) {
        if (prop.ownerId === player.id) {
          if (prop.houses === 5) hotels += 1;
          else houses += prop.houses;
        }
      }
      const cost = houses * card.effect.perHouse + hotels * card.effect.perHotel;
      if (cost === 0) {
        return appendLog({ ...next, phase: 'END_TURN' }, `${player.name} owns no buildings — K0 due.`, 'info');
      }
      next = appendLog(next, `${player.name} owes ${formatKwacha(cost)} for property upgrades.`, 'money');
      next = chargePlayer(next, player.id, cost, null, card.title, true);
      if (next.phase !== 'DEBT') {
        next = { ...next, phase: 'END_TURN' };
        next = withNotice(next, {
          kind: 'paid',
          title: card.title,
          subtitle: `${player.name} paid maintenance`,
          amount: cost,
          fromPlayerId: player.id,
        });
      }
      return withEvent(next, 'money_paid');
    }
    case 'collect_from_each': {
      const others = next.players.filter((p) => !p.bankrupt && p.id !== player.id);
      let collected = 0;
      for (const other of others) {
        const pay = Math.min(other.cash, card.effect.amount);
        next = updatePlayer(next, other.id, { cash: other.cash - pay });
        collected += pay;
      }
      const cur = getPlayerById(next, player.id)!;
      next = updatePlayer(next, player.id, { cash: cur.cash + collected });
      next = appendLog(next, `${player.name} collected ${formatKwacha(collected)} total from other players!`, 'money');
      next = withNotice(next, {
        kind: 'earned',
        title: card.title,
        subtitle: `${player.name} collected from players`,
        amount: collected,
        toPlayerId: player.id,
      });
      return withEvent({ ...next, phase: 'END_TURN' }, 'money_earned');
    }
    case 'pay_each': {
      const others = next.players.filter((p) => !p.bankrupt && p.id !== player.id);
      const totalCost = others.length * card.effect.amount;
      if (player.cash >= totalCost) {
        next = updatePlayer(next, player.id, { cash: player.cash - totalCost });
        for (const other of others) {
          next = updatePlayer(next, other.id, { cash: other.cash + card.effect.amount });
        }
        next = appendLog(next, `${player.name} paid ${formatKwacha(card.effect.amount)} to each player.`, 'money');
        next = withNotice(next, {
          kind: 'paid',
          title: card.title,
          subtitle: `${player.name} paid each player`,
          amount: totalCost,
          fromPlayerId: player.id,
        });
        return withEvent({ ...next, phase: 'END_TURN' }, 'money_paid');
      }
      return {
        ...next,
        phase: 'DEBT',
        pendingDebt: {
          debtorId: player.id,
          creditorId: null,
          payEachRecipientIds: others.map((o) => o.id),
          payEachAmount: card.effect.amount,
          amount: totalCost,
          reason: card.title,
        },
      };
    }
  }
}

export function buildHouse(state: GameState, playerId: string, spaceId: number): GameState {
  if (!canBuildHouse(state, playerId, spaceId)) return state;
  const space = ZAMBIA_BOARD[spaceId];
  const player = getPlayerById(state, playerId)!;
  const prop = state.properties[spaceId];
  const cost = space.houseCost!;

  let next = updatePlayer(state, playerId, { cash: player.cash - cost });
  const newHouses = prop.houses + 1;
  next = {
    ...next,
    properties: {
      ...next.properties,
      [spaceId]: { ...prop, houses: newHouses },
    },
  };
  const label = newHouses === 5 ? 'a Hotel' : `House #${newHouses}`;
  next = appendLog(next, `${player.name} built ${label} on ${space.shortName} (${formatKwacha(cost)}).`, 'money');
  return withEvent(next, 'build');
}

export function sellHouse(state: GameState, playerId: string, spaceId: number): GameState {
  if (!canSellHouse(state, playerId, spaceId)) return state;
  const space = ZAMBIA_BOARD[spaceId];
  const player = getPlayerById(state, playerId)!;
  const prop = state.properties[spaceId];
  const refund = Math.floor((space.houseCost ?? 0) / 2);

  let next = updatePlayer(state, playerId, { cash: player.cash + refund });
  next = {
    ...next,
    properties: {
      ...next.properties,
      [spaceId]: { ...prop, houses: prop.houses - 1 },
    },
  };
  next = appendLog(next, `${player.name} sold a building on ${space.shortName} for ${formatKwacha(refund)}.`, 'money');
  next = withNotice(next, {
    kind: 'earned',
    title: `Sold building · ${space.shortName}`,
    subtitle: `${player.name} received refund`,
    amount: refund,
    toPlayerId: playerId,
  });
  return withEvent(next, 'money_earned');
}

export function mortgageProperty(state: GameState, playerId: string, spaceId: number): GameState {
  if (!canMortgage(state, playerId, spaceId)) return state;
  const space = ZAMBIA_BOARD[spaceId];
  const player = getPlayerById(state, playerId)!;
  const val = space.mortgageValue ?? 0;

  let next = updatePlayer(state, playerId, { cash: player.cash + val });
  next = {
    ...next,
    properties: {
      ...next.properties,
      [spaceId]: { ...next.properties[spaceId], mortgaged: true },
    },
  };
  next = appendLog(next, `${player.name} mortgaged ${space.shortName} for ${formatKwacha(val)}.`, 'money');
  next = withNotice(next, {
    kind: 'earned',
    title: `Mortgaged ${space.shortName}`,
    subtitle: `${player.name} drew bank cash`,
    amount: val,
    toPlayerId: playerId,
  });
  return withEvent(next, 'money_earned');
}

export function unmortgageProperty(state: GameState, playerId: string, spaceId: number): GameState {
  if (!canUnmortgage(state, playerId, spaceId)) return state;
  const space = ZAMBIA_BOARD[spaceId];
  const player = getPlayerById(state, playerId)!;
  const cost = getUnmortgageCost(space);

  let next = updatePlayer(state, playerId, { cash: player.cash - cost });
  next = {
    ...next,
    properties: {
      ...next.properties,
      [spaceId]: { ...next.properties[spaceId], mortgaged: false },
    },
  };
  next = appendLog(next, `${player.name} unmortgaged ${space.shortName} for ${formatKwacha(cost)}.`, 'money');
  next = withNotice(next, {
    kind: 'paid',
    title: `Redeemed ${space.shortName}`,
    subtitle: `${player.name} lifted mortgage`,
    amount: cost,
    fromPlayerId: playerId,
  });
  return withEvent(next, 'money_paid');
}

export function formatTradeSideSummary(
  propertyIds: number[],
  cash: number,
  jailCards: number,
): string {
  const parts: string[] = [];
  if (propertyIds.length > 0) {
    const names = propertyIds
      .map((id) => ZAMBIA_BOARD[id]?.shortName)
      .filter((name): name is string => Boolean(name));
    if (names.length > 0) {
      parts.push(names.join(', '));
    }
  }
  if (cash > 0) {
    parts.push(formatKwacha(cash));
  }
  if (jailCards > 0) {
    parts.push(jailCards > 1 ? `Jail Pass ×${jailCards}` : 'Jail Pass');
  }
  return parts.length > 0 ? parts.join(' + ') : 'Nothing';
}

export function formatTradeSummary(
  state: GameState,
  offer: TradeOffer,
): {
  fromName: string;
  toName: string;
  fromSummary: string;
  toSummary: string;
} {
  const from = getPlayerById(state, offer.fromPlayerId);
  const to = getPlayerById(state, offer.toPlayerId);
  return {
    fromName: from?.name ?? 'Player',
    toName: to?.name ?? 'Player',
    fromSummary: formatTradeSideSummary(
      offer.offerPropertyIds,
      offer.offerCash,
      offer.offerJailCards,
    ),
    toSummary: formatTradeSideSummary(
      offer.requestPropertyIds,
      offer.requestCash,
      offer.requestJailCards,
    ),
  };
}

export function logTradeProposal(
  state: GameState,
  offer: TradeOffer,
  isCounter = false,
): GameState {
  const { fromName, toName, fromSummary, toSummary } = formatTradeSummary(state, offer);
  const verb = isCounter ? 'countered' : 'proposed a trade to';
  return appendLog(
    state,
    `${fromName} ${verb} ${toName}: offers ${fromSummary} for ${toSummary}.`,
    'trade',
  );
}

export function getTradeOfferSignature(offer: TradeOffer): string {
  const off = [...offer.offerPropertyIds].sort((a, b) => a - b).join(',');
  const req = [...offer.requestPropertyIds].sort((a, b) => a - b).join(',');
  return `${offer.fromPlayerId}->${offer.toPlayerId}|${off}|${req}`;
}

export function recordRejectedBotDeal(state: GameState, offer: TradeOffer): GameState {
  const sig = getTradeOfferSignature(offer);
  const existing = state.rejectedBotDeals ?? {};
  const pruned: Record<string, { turn: number; cashSweetener: number }> = {};
  for (const [k, v] of Object.entries(existing)) {
    if (state.turnNumber - v.turn <= 12) {
      pruned[k] = v;
    }
  }
  pruned[sig] = {
    turn: state.turnNumber,
    cashSweetener: Math.max(offer.offerCash - offer.requestCash, 0),
  };
  return {
    ...state,
    rejectedBotDeals: pruned,
  };
}

export function logTradeRejection(
  state: GameState,
  offer: TradeOffer,
  reason?: string,
): GameState {
  const { fromName, toName, fromSummary, toSummary } = formatTradeSummary(state, offer);
  const reasonSuffix = reason ? ` (${reason})` : '';
  const withMemory = recordRejectedBotDeal(state, offer);
  return appendLog(
    withMemory,
    `${toName} declined ${fromName}'s trade (${fromSummary} for ${toSummary})${reasonSuffix}.`,
    'trade',
  );
}

export function cancelPendingTrade(state: GameState): GameState {
  if (!state.pendingTrade) return state;
  const { fromName, toName, fromSummary, toSummary } = formatTradeSummary(
    state,
    state.pendingTrade,
  );
  const next: GameState = { ...state, pendingTrade: null };
  return appendLog(
    next,
    `${fromName} withdrew trade offer to ${toName} (${fromSummary} for ${toSummary}).`,
    'trade',
  );
}

export function executeTrade(state: GameState, offer: TradeOffer): GameState {
  const from = getPlayerById(state, offer.fromPlayerId);
  const to = getPlayerById(state, offer.toPlayerId);
  if (!from || !to || from.bankrupt || to.bankrupt) return state;
  if (offer.offerCash < 0 || offer.requestCash < 0) return state;
  if (from.cash < offer.offerCash || to.cash < offer.requestCash) return state;
  if (from.getOutOfJailCards < offer.offerJailCards || to.getOutOfJailCards < offer.requestJailCards) return state;

  // Ensure offered/requested properties have no houses in their color group
  const allProps = [...offer.offerPropertyIds, ...offer.requestPropertyIds];
  for (const pid of allProps) {
    const sp = ZAMBIA_BOARD[pid];
    if (sp.colorGroup) {
      const gIds = getGroupSpaceIds(sp.colorGroup);
      if (gIds.some((id) => state.properties[id].houses > 0)) return state;
    }
  }

  let next = updatePlayer(state, from.id, {
    cash: from.cash - offer.offerCash + offer.requestCash,
    getOutOfJailCards: from.getOutOfJailCards - offer.offerJailCards + offer.requestJailCards,
  });
  next = updatePlayer(next, to.id, {
    cash: to.cash - offer.requestCash + offer.offerCash,
    getOutOfJailCards: to.getOutOfJailCards - offer.requestJailCards + offer.offerJailCards,
  });

  const nextProps = { ...next.properties };
  for (const id of offer.offerPropertyIds) {
    nextProps[id] = { ...nextProps[id], ownerId: to.id };
  }
  for (const id of offer.requestPropertyIds) {
    nextProps[id] = { ...nextProps[id], ownerId: from.id };
  }

  const { fromSummary, toSummary } = formatTradeSummary(state, offer);

  next = { ...next, properties: nextProps, pendingTrade: null };
  next = appendLog(
    next,
    `Trade completed: ${from.name} gave ${fromSummary} ↔ ${to.name} gave ${toSummary}.`,
    'trade',
  );
  next = withNotice(next, {
    kind: 'trade',
    title: 'Trade completed',
    subtitle: `${from.name} & ${to.name}`,
    fromPlayerId: from.id,
    toPlayerId: to.id,
    tradeDetails: {
      fromSummary,
      toSummary,
    },
  });
  return withEvent(next, 'trade');
}

export function dismissPendingTrade(state: GameState): GameState {
  if (!state.pendingTrade) return state;
  const offer = state.pendingTrade;
  const next: GameState = { ...state, pendingTrade: null };
  return logTradeRejection(next, offer);
}

export function payPendingDebt(state: GameState): GameState {
  if (state.phase !== 'DEBT' || !state.pendingDebt) return state;
  const {
    debtorId,
    creditorId,
    payEachRecipientIds,
    payEachAmount,
    postDebtMoveSteps,
    amount,
    reason,
  } = state.pendingDebt;
  const debtor = getPlayerById(state, debtorId)!;
  if (debtor.cash < amount) return state;

  let next = updatePlayer(state, debtorId, { cash: debtor.cash - amount });
  if (payEachRecipientIds && payEachRecipientIds.length > 0 && payEachAmount) {
    for (const rid of payEachRecipientIds) {
      const rec = getPlayerById(next, rid);
      if (rec && !rec.bankrupt) {
        next = updatePlayer(next, rid, { cash: rec.cash + payEachAmount });
      }
    }
  } else if (creditorId) {
    const creditor = getPlayerById(next, creditorId)!;
    next = updatePlayer(next, creditorId, { cash: creditor.cash + amount });
  } else if (next.rules.freeParkingJackpot) {
    next = { ...next, freeParkingPot: next.freeParkingPot + amount };
  }

  next = { ...next, pendingDebt: null, phase: 'END_TURN' };
  next = appendLog(next, `${debtor.name} settled their ${formatKwacha(amount)} debt (${reason}).`, 'money');

  // If this debt came from 3rd-turn Jail bail, complete the player's rolled move now!
  if (postDebtMoveSteps && postDebtMoveSteps > 0) {
    const updatedDebtor = getPlayerById(next, debtorId)!;
    const oldPos = updatedDebtor.position;
    const newPos = (oldPos + postDebtMoveSteps) % 40;
    const passedGo = oldPos + postDebtMoveSteps >= 40;
    const cashBonus = passedGo
      ? newPos === 0 && next.rules.exactGoBonus
        ? GO_SALARY * 2
        : GO_SALARY
      : 0;
    next = updatePlayer(next, debtorId, {
      position: newPos,
      cash: updatedDebtor.cash + cashBonus,
    });
    const dest = ZAMBIA_BOARD[newPos];
    next = appendLog(
      next,
      `${debtor.name} moved ${postDebtMoveSteps} spaces out of Jail → landed on ${dest.name}.`,
      'info',
    );
    return resolveLanding(next, debtorId, postDebtMoveSteps);
  }

  next = withNotice(next, {
    kind: creditorId ? 'rent' : 'paid',
    title: `Debt settled · ${reason}`,
    subtitle:
      payEachRecipientIds && payEachRecipientIds.length > 0
        ? `${debtor.name} paid each player`
        : `${debtor.name} paid balance`,
    amount,
    fromPlayerId: debtorId,
    toPlayerId: creditorId ?? undefined,
  });
  return withEvent(next, 'money_paid');
}

export function declareBankruptcy(state: GameState, playerId: string): GameState {
  const player = getPlayerById(state, playerId);
  if (!player || player.bankrupt) return state;

  const creditorId = state.pendingDebt?.debtorId === playerId ? state.pendingDebt.creditorId : null;
  let next = updatePlayer(state, playerId, { bankrupt: true, cash: 0, getOutOfJailCards: 0 });

  const nextProps = { ...next.properties };
  for (const [idStr, prop] of Object.entries(nextProps)) {
    const id = Number(idStr);
    if (prop.ownerId === playerId) {
      if (creditorId) {
        nextProps[id] = { ...prop, ownerId: creditorId, houses: 0 };
      } else {
        nextProps[id] = { ownerId: null, houses: 0, mortgaged: false };
      }
    }
  }

  if (creditorId && player.cash > 0) {
    const creditor = getPlayerById(next, creditorId)!;
    next = updatePlayer(next, creditorId, {
      cash: creditor.cash + player.cash,
      getOutOfJailCards: creditor.getOutOfJailCards + player.getOutOfJailCards,
    });
  }

  next = {
    ...next,
    properties: nextProps,
    pendingDebt: null,
    pendingSpaceId: null,
    activeCard: null,
    rolledDoubles: false,
  };
  next = appendLog(next, `${player.name} declared BANKRUPTCY!`, 'alert');
  next = withEvent(next, 'bankrupt');

  const survivors = next.players.filter((p) => !p.bankrupt);
  if (survivors.length === 1) {
    next = {
      ...next,
      phase: 'GAME_OVER',
      winnerId: survivors[0].id,
    };
    next = appendLog(next, `${survivors[0].name} wins Zambia Monopoly.`, 'money');
    return withEvent(next, 'win');
  }

  return advanceToNextPlayer(next);
}

function advanceToNextPlayer(state: GameState): GameState {
  const total = state.players.length;
  let nextIdx = (state.currentPlayerIndex + 1) % total;
  let safety = 0;
  while (state.players[nextIdx].bankrupt && safety < total) {
    nextIdx = (nextIdx + 1) % total;
    safety += 1;
  }

  const nextPlayer = state.players[nextIdx];
  return {
    ...state,
    currentPlayerIndex: nextIdx,
    turnNumber: nextIdx <= state.currentPlayerIndex ? state.turnNumber + 1 : state.turnNumber,
    phase: 'ROLL',
    hasRolledThisTurn: false,
    rolledDoubles: false,
    pendingSpaceId: null,
    activeCard: null,
    players: state.players.map((p) =>
      p.id === nextPlayer.id ? { ...p, doublesCount: 0 } : p,
    ),
  };
}

export function endTurn(state: GameState): GameState {
  if (state.phase !== 'END_TURN') return state;
  const player = getCurrentPlayer(state);

  if (state.rolledDoubles && !player.inJail && !player.bankrupt) {
    let next: GameState = {
      ...state,
      phase: 'ROLL',
      hasRolledThisTurn: false,
      rolledDoubles: false,
    };
    return appendLog(next, `${player.name} rolled doubles and gets another roll!`, 'info');
  }

  return advanceToNextPlayer(state);
}
