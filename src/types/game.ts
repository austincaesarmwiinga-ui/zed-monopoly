export type ColorGroup =
  | 'brown'
  | 'lightblue'
  | 'pink'
  | 'orange'
  | 'red'
  | 'yellow'
  | 'green'
  | 'darkblue';

export type SpaceType =
  | 'go'
  | 'property'
  | 'airport'
  | 'utility'
  | 'tax'
  | 'chance'
  | 'chest'
  | 'jail'
  | 'parking'
  | 'gotojail';

export interface BoardSpace {
  id: number;
  name: string;
  shortName: string;
  type: SpaceType;
  province?: string;
  driver?: string;
  colorGroup?: ColorGroup;
  price?: number;
  houseCost?: number;
  /** Classic Monopoly rent array: [base, 1 house, 2 houses, 3 houses, 4 houses, hotel] */
  rents?: [number, number, number, number, number, number];
  mortgageValue?: number;
  taxAmount?: number;
  iata?: string;
}

export type CardDeckType = 'chance' | 'chest';

export type CardEffect =
  | { kind: 'collect'; amount: number }
  | { kind: 'pay'; amount: number }
  | { kind: 'move_to'; spaceId: number; collectGo: boolean }
  | { kind: 'move_back'; steps: number }
  | { kind: 'nearest_airport' }
  | { kind: 'nearest_utility' }
  | { kind: 'jail' }
  | { kind: 'get_out_of_jail' }
  | { kind: 'repairs'; perHouse: number; perHotel: number }
  | { kind: 'collect_from_each'; amount: number }
  | { kind: 'pay_each'; amount: number };

export interface CardMovePlan {
  fromPos: number;
  toPos: number;
  direction: 'forward' | 'backward' | 'jail';
  steps: number;
  passesGo: boolean;
}

export interface GameCard {
  id: string;
  deck: CardDeckType;
  title: string;
  description: string;
  effect: CardEffect;
}

export interface TokenDef {
  id: string;
  name: string;
  emoji: string;
  color: string;
  /** High-contrast ink color for initials rendered over `color` */
  textColor?: string;
}

export type BotDifficulty = 'easy' | 'medium' | 'hard';

export type BotPersonality =
  | 'shark'
  | 'diplomat'
  | 'gambler'
  | 'accountant'
  | 'showboat'
  | 'underdog';

export interface ChatMessage {
  id: string;
  senderName: string;
  senderColor: string;
  text: string;
  isReaction?: boolean;
  timestamp: number;
}

export interface Player {
  id: string;
  name: string;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  botPersonality?: BotPersonality;
  token: TokenDef;
  cash: number;
  position: number;
  inJail: boolean;
  jailTurns: number;
  getOutOfJailCards: number;
  bankrupt: boolean;
  doublesCount: number;
}

export interface PropertyState {
  ownerId: string | null;
  /** 0-4 = houses, 5 = hotel */
  houses: number;
  mortgaged: boolean;
}

export interface HouseRules {
  freeParkingJackpot: boolean;
  exactGoBonus: boolean;
  fastStart: boolean;
}

export interface AuctionState {
  spaceId: number;
  highestBid: number;
  highestBidderId: string | null;
  activeBidderIds: string[];
  currentBidderIndex: number;
}

export interface TradeOffer {
  id: string;
  fromPlayerId: string;
  toPlayerId: string;
  offerCash: number;
  offerPropertyIds: number[];
  offerJailCards: number;
  requestCash: number;
  requestPropertyIds: number[];
  requestJailCards: number;
}

export type TurnPhase =
  | 'ROLL'
  | 'BUY_OR_AUCTION'
  | 'AUCTION'
  | 'ACTION_CARD'
  | 'DEBT'
  | 'END_TURN'
  | 'GAME_OVER';

export interface LogEntry {
  id: string;
  turn: number;
  text: string;
  tone?: 'info' | 'money' | 'alert' | 'card' | 'trade';
}

export interface PendingDebt {
  debtorId: string;
  creditorId: string | null; // null = Bank (unless payEachRecipientIds is set)
  /** When set (e.g. "pay each player" Chance card), settling debt pays each recipient `payEachAmount` */
  payEachRecipientIds?: string[];
  payEachAmount?: number;
  /** When set (e.g. 3rd Jail turn bail shortfall), settling debt moves the player forward this many spaces */
  postDebtMoveSteps?: number;
  amount: number;
  reason: string;
}

export interface OpeningRollEntry {
  playerId: string;
  dice: [number, number];
  total: number;
  tieBreaker?: [number, number];
  isWinner: boolean;
}

export interface TabletopNotice {
  seq: number;
  kind: 'rent' | 'paid' | 'earned' | 'buy' | 'jail' | 'trade' | 'opening_roll';
  title: string;
  subtitle?: string;
  amount?: number;
  fromPlayerId?: string;
  toPlayerId?: string;
  tradeDetails?: {
    fromSummary: string;
    toSummary: string;
  };
  openingRolls?: OpeningRollEntry[];
}

export interface GameState {
  id: string;
  turnNumber: number;
  players: Player[];
  currentPlayerIndex: number;
  properties: Record<number, PropertyState>;
  phase: TurnPhase;
  lastDice: [number, number];
  hasRolledThisTurn: boolean;
  rolledDoubles: boolean;
  freeParkingPot: number;
  rules: HouseRules;
  chanceDeck: string[];
  chestDeck: string[];
  activeCard: GameCard | null;
  pendingSpaceId: number | null;
  auction: AuctionState | null;
  pendingTrade: TradeOffer | null;
  /** Tracks last turn number each bot initiated a human-facing trade to avoid spam */
  lastBotTradeTurnByPlayer?: Record<string, number>;
  /** Tracks last turn number each bot executed a bot-to-bot trade */
  lastBotToBotTradeTurnByPlayer?: Record<string, number>;
  /** Remembers rejected bot trade signatures so bots pivot or sweeten instead of repeating */
  rejectedBotDeals?: Record<string, { turn: number; cashSweetener: number }>;
  pendingDebt: PendingDebt | null;
  winnerId: string | null;
  logs: LogEntry[];
  /** Offline tabletop chat history (persisted with saved local matches, capped at 100) */
  chat?: ChatMessage[];
  /** Structured on-table event slip for rent, taxes, earnings, purchases & jail */
  lastNotice?: TabletopNotice;
  /** Used to trigger UI/sound events cleanly */
  lastEvent?: {
    type:
      | 'roll'
      | 'buy'
      | 'rent'
      | 'money_paid'
      | 'money_earned'
      | 'jail'
      | 'card'
      | 'build'
      | 'auction'
      | 'bankrupt'
      | 'win'
      | 'trade'
      | 'go';
    seq: number;
  };
}

export interface PlayerSetupConfig {
  name: string;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  botPersonality?: BotPersonality;
  tokenId: string;
}
