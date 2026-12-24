import { BotDifficulty, GameState, HouseRules, TradeOffer } from './game';

export type RoomVisibility = 'private' | 'public';
export type RoomStatus = 'lobby' | 'playing' | 'finished';

export interface OnlineSeat {
  seatId: string;
  /** Matches Player.id once the game starts (e.g. "p-1") */
  playerId: string | null;
  /** Persistent browser session ID for human seats (null for bots) */
  sessionId: string | null;
  name: string;
  tokenId: string;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  connected: boolean;
}

export interface ChatMessage {
  id: string;
  senderName: string;
  senderColor: string;
  text: string;
  isReaction?: boolean;
  timestamp: number;
}

export interface PublicRoomSummary {
  code: string;
  hostName: string;
  playerCount: number;
  maxPlayers: number;
  rules: HouseRules;
  createdAt: number;
}

export type OnlineActionBroadcast =
  | {
      seq: number;
      kind: 'roll';
      playerId: string;
      dice: [number, number];
      fromPos: number;
      toPos: number;
      steps: number;
      passedGo: boolean;
      stayedInJail: boolean;
      sentToJail: boolean;
      /** 1 = Double, 2 = Second Double, 3 = Third Double (Jail), 0 = not doubles */
      doublesStreak?: number;
      /** Space from which the police car escorts the player to Jail (Space 10) */
      jailFromPos?: number | null;
      landedOnDeck: 'chance' | 'chest' | null;
    }
  | {
      seq: number;
      kind: 'card';
      playerId: string;
      cardId: string;
      fromPos: number;
      toPos: number;
      direction: 'forward' | 'backward' | 'jail' | 'none';
      steps: number;
      passedGo: boolean;
    };

export interface RoomSnapshot {
  code: string;
  visibility: RoomVisibility;
  status: RoomStatus;
  hostSessionId: string;
  seats: OnlineSeat[];
  rules: HouseRules;
  gameState: GameState | null;
  chat: ChatMessage[];
  /** Present when a roll animation is broadcast to all clients (legacy) */
  lastRollBroadcast?: {
    seq: number;
    playerId: string;
    dice: [number, number];
  } | null;
  /** Detailed action broadcast for synchronized online dice, token hop/glide & card animations */
  lastActionBroadcast?: OnlineActionBroadcast | null;
}

export interface OnlineClientSnapshot extends RoomSnapshot {
  yourSessionId: string;
  yourSeatId: string | null;
  yourPlayerId: string | null;
  isHost: boolean;
}

export type ClientMessage =
  | { type: 'JOIN'; sessionId: string; name: string; tokenId?: string }
  | { type: 'LEAVE' }
  | { type: 'UPDATE_SEAT'; name?: string; tokenId?: string }
  | { type: 'ADD_BOT'; difficulty: BotDifficulty }
  | { type: 'REMOVE_SEAT'; seatId: string }
  | { type: 'UPDATE_RULES'; rules: Partial<HouseRules> }
  | { type: 'SET_VISIBILITY'; visibility: RoomVisibility }
  | { type: 'START_GAME' }
  | { type: 'REPLACE_WITH_BOT'; playerId: string; difficulty?: BotDifficulty }
  | { type: 'ROLL' }
  | { type: 'BUY' }
  | { type: 'START_AUCTION' }
  | { type: 'BID'; amount: number }
  | { type: 'PASS_AUCTION' }
  | { type: 'RESOLVE_CARD' }
  | { type: 'PAY_BAIL' }
  | { type: 'USE_JAIL_CARD' }
  | { type: 'BUILD_HOUSE'; spaceId: number }
  | { type: 'SELL_HOUSE'; spaceId: number }
  | { type: 'MORTGAGE'; spaceId: number }
  | { type: 'UNMORTGAGE'; spaceId: number }
  | { type: 'PAY_DEBT' }
  | { type: 'BANKRUPT' }
  | { type: 'END_TURN' }
  | { type: 'PROPOSE_TRADE'; offer: Omit<TradeOffer, 'id'> }
  | { type: 'ACCEPT_TRADE' }
  | { type: 'COUNTER_TRADE'; offer: Omit<TradeOffer, 'id'> }
  | { type: 'REJECT_TRADE' }
  | { type: 'CHAT'; text: string; isReaction?: boolean };

export type ServerMessage =
  | { type: 'ROOM_STATE'; room: OnlineClientSnapshot }
  | { type: 'ERROR'; message: string };
