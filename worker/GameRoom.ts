import { DurableObject } from 'cloudflare:workers';
import { ZAMBIA_TOKENS } from '../src/data/zambiaBoard';
import { evaluateBotTradeResponse, runBotStep } from '../src/engine/botAI';
import {
  buildHouse,
  buyCurrentProperty,
  createInitialGameState,
  declareBankruptcy,
  dismissPendingTrade,
  endTurn,
  executeTrade,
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
} from '../src/engine/gameEngine';
import type { BotDifficulty, HouseRules, PlayerSetupConfig, TradeOffer } from '../src/types/game';
import type {
  ChatMessage,
  ClientMessage,
  OnlineClientSnapshot,
  OnlineSeat,
  PublicRoomSummary,
  RoomSnapshot,
  RoomVisibility,
  ServerMessage,
} from '../src/types/online';
import type { LobbyRegistry } from './LobbyRegistry';

export interface WorkerEnv {
  GAME_ROOMS: DurableObjectNamespace<GameRoom>;
  LOBBY_REGISTRY: DurableObjectNamespace<LobbyRegistry>;
  ASSETS: Fetcher;
}

interface WsAttachment {
  sessionId: string;
}

const BOT_NAMES = ['Mutale', 'Bwalya', 'Mwamba', 'Thandiwe', 'Kabwe', 'Chanda'];

const DEFAULT_RULES: HouseRules = {
  freeParkingJackpot: true,
  exactGoBonus: false,
  fastStart: false,
};

export class GameRoom extends DurableObject<WorkerEnv> {
  private room: RoomSnapshot | null = null;

  constructor(ctx: DurableObjectState, env: WorkerEnv) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS room_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          data TEXT NOT NULL
        )
      `);
      const row = this.ctx.storage.sql
        .exec<{ data: string }>(`SELECT data FROM room_state WHERE id = 1`)
        .toArray()[0];
      if (row) {
        try {
          this.room = JSON.parse(row.data) as RoomSnapshot;
        } catch {
          this.room = null;
        }
      }
    });
  }

  private persist(): void {
    if (!this.room) return;
    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO room_state (id, data) VALUES (1, ?)`,
      JSON.stringify(this.room),
    );
  }

  private async syncRegistry(): Promise<void> {
    if (!this.room) return;
    const registry = this.env.LOBBY_REGISTRY.getByName('global');
    if (this.room.visibility === 'public' && this.room.status === 'lobby' && this.room.seats.length > 0) {
      const hostSeat =
        this.room.seats.find((s) => s.sessionId === this.room!.hostSessionId) ?? this.room.seats[0];
      const summary: PublicRoomSummary = {
        code: this.room.code,
        hostName: hostSeat?.name ?? 'Host',
        playerCount: this.room.seats.length,
        maxPlayers: 6,
        rules: this.room.rules,
        createdAt: Date.now(),
      };
      await registry.upsertRoom(summary);
    } else {
      await registry.removeRoom(this.room.code);
    }
  }

  async initRoom(params: {
    code: string;
    hostSessionId: string;
    hostName: string;
    visibility: RoomVisibility;
    rules?: Partial<HouseRules>;
  }): Promise<RoomSnapshot> {
    if (!this.room) {
      this.room = {
        code: params.code,
        visibility: params.visibility,
        status: 'lobby',
        hostSessionId: params.hostSessionId,
        seats: [
          {
            seatId: `seat-${Date.now()}-1`,
            playerId: null,
            sessionId: params.hostSessionId,
            name: params.hostName.trim().slice(0, 18) || 'Host',
            tokenId: ZAMBIA_TOKENS[0].id,
            isBot: false,
            connected: false,
          },
        ],
        rules: { ...DEFAULT_RULES, ...(params.rules ?? {}) },
        gameState: null,
        chat: [],
        lastRollBroadcast: null,
      };
      this.persist();
      await this.syncRegistry();
    }
    return this.room;
  }

  async getRoomMeta(): Promise<{ exists: boolean; status?: string; playerCount?: number }> {
    if (!this.room) return { exists: false };
    return {
      exists: true,
      status: this.room.status,
      playerCount: this.room.seats.length,
    };
  }

  async fetch(request: Request): Promise<Response> {
    const upgrade = request.headers.get('Upgrade');
    if (upgrade !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const url = new URL(request.url);
    const sessionId = url.searchParams.get('sessionId') || crypto.randomUUID();

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ sessionId } satisfies WsAttachment);

    if (this.room) {
      const existing = this.room.seats.find((s) => s.sessionId === sessionId);
      if (existing) {
        existing.connected = true;
        this.persist();
        this.broadcastRoomState();
      } else {
        this.sendToSocket(server, sessionId);
      }
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  private getSessionId(ws: WebSocket): string {
    const att = ws.deserializeAttachment() as WsAttachment | null;
    return att?.sessionId ?? '';
  }

  private buildClientSnapshot(sessionId: string): OnlineClientSnapshot | null {
    if (!this.room) return null;
    const seat = this.room.seats.find((s) => s.sessionId === sessionId) ?? null;
    return {
      ...this.room,
      yourSessionId: sessionId,
      yourSeatId: seat?.seatId ?? null,
      yourPlayerId: seat?.playerId ?? null,
      isHost: this.room.hostSessionId === sessionId,
    };
  }

  private sendToSocket(ws: WebSocket, sessionId: string): void {
    const snapshot = this.buildClientSnapshot(sessionId);
    if (!snapshot) return;
    const payload: ServerMessage = { type: 'ROOM_STATE', room: snapshot };
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Socket closed
    }
  }

  private sendError(ws: WebSocket, message: string): void {
    const payload: ServerMessage = { type: 'ERROR', message };
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Socket closed
    }
  }

  private broadcastRoomState(): void {
    const sockets = this.ctx.getWebSockets();
    for (const ws of sockets) {
      const sid = this.getSessionId(ws);
      this.sendToSocket(ws, sid);
    }
  }

  private nextAvailableToken(): string {
    const used = new Set((this.room?.seats ?? []).map((s) => s.tokenId));
    return ZAMBIA_TOKENS.find((t) => !used.has(t.id))?.id ?? ZAMBIA_TOKENS[0].id;
  }

  private async scheduleBotAlarmIfNeeded(): Promise<void> {
    if (!this.room || this.room.status !== 'playing' || !this.room.gameState) return;
    const gs = this.room.gameState;
    if (gs.phase === 'GAME_OVER' || gs.pendingTrade) return;

    const currentPlayer = gs.players[gs.currentPlayerIndex];
    const auctionBotTurn =
      gs.phase === 'AUCTION' &&
      gs.auction &&
      gs.players.find(
        (p) => p.id === gs.auction!.activeBidderIds[gs.auction!.currentBidderIndex],
      )?.isBot;
    const debtBotTurn =
      gs.phase === 'DEBT' &&
      gs.pendingDebt &&
      gs.players.find((p) => p.id === gs.pendingDebt!.debtorId)?.isBot;

    if (currentPlayer?.isBot || auctionBotTurn || debtBotTurn) {
      const delayMs = gs.phase === 'ROLL' ? 1400 : gs.phase === 'AUCTION' ? 950 : 1200;
      await this.ctx.storage.setAlarm(Date.now() + delayMs);
    }
  }

  async alarm(): Promise<void> {
    if (!this.room || this.room.status !== 'playing' || !this.room.gameState) return;
    const gs = this.room.gameState;
    if (gs.phase === 'GAME_OVER' || gs.pendingTrade) return;

    const currentPlayer = gs.players[gs.currentPlayerIndex];
    let nextState = gs;

    if (currentPlayer?.isBot && gs.phase === 'ROLL') {
      // Roll authoritatively on the server and broadcast dice so all clients animate!
      const d1 = Math.floor(Math.random() * 6) + 1;
      const d2 = Math.floor(Math.random() * 6) + 1;
      nextState = rollDiceAndMove(gs, [d1, d2]);
      this.room.lastRollBroadcast = {
        seq: (this.room.lastRollBroadcast?.seq ?? 0) + 1,
        playerId: currentPlayer.id,
        dice: [d1, d2],
      };
    } else {
      const stepped = runBotStep(gs);
      if (!stepped) return;
      nextState = stepped;
    }

    this.room.gameState = nextState;
    if (nextState.phase === 'GAME_OVER') {
      this.room.status = 'finished';
    }
    this.persist();
    this.broadcastRoomState();
    await this.scheduleBotAlarmIfNeeded();
  }

  async webSocketMessage(ws: WebSocket, rawMessage: string | ArrayBuffer): Promise<void> {
    if (typeof rawMessage !== 'string') return;
    if (!this.room) {
      this.sendError(ws, 'Room not found');
      return;
    }

    let msg: ClientMessage;
    try {
      msg = JSON.parse(rawMessage) as ClientMessage;
    } catch {
      this.sendError(ws, 'Invalid message format');
      return;
    }

    const sessionId = this.getSessionId(ws);
    const isHost = this.room.hostSessionId === sessionId;
    const mySeat = this.room.seats.find((s) => s.sessionId === sessionId) ?? null;

    // 1. JOIN / RECONNECT
    if (msg.type === 'JOIN') {
      const targetSession = msg.sessionId || sessionId;
      ws.serializeAttachment({ sessionId: targetSession } satisfies WsAttachment);

      const existing = this.room.seats.find((s) => s.sessionId === targetSession);
      if (existing) {
        existing.connected = true;
        if (this.room.status === 'lobby' && msg.name?.trim()) {
          existing.name = msg.name.trim().slice(0, 18);
        }
      } else {
        if (this.room.status !== 'lobby') {
          this.sendError(ws, 'Match already in progress');
          return;
        }
        if (this.room.seats.length >= 6) {
          this.sendError(ws, 'Room is full (6/6 players)');
          return;
        }
        const seat: OnlineSeat = {
          seatId: `seat-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          playerId: null,
          sessionId: targetSession,
          name: msg.name.trim().slice(0, 18) || `Player ${this.room.seats.length + 1}`,
          tokenId: msg.tokenId ?? this.nextAvailableToken(),
          isBot: false,
          connected: true,
        };
        this.room.seats.push(seat);
      }
      this.persist();
      await this.syncRegistry();
      this.broadcastRoomState();
      return;
    }

    // 2. TABLE CHAT / QUICK REACTIONS (available in lobby & game)
    if (msg.type === 'CHAT') {
      const clean = msg.text.trim().slice(0, 160);
      if (!clean || !mySeat) return;
      const token = ZAMBIA_TOKENS.find((t) => t.id === mySeat.tokenId) ?? ZAMBIA_TOKENS[0];
      const entry: ChatMessage = {
        id: `chat-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        senderName: mySeat.name,
        senderColor: token.color,
        text: clean,
        isReaction: Boolean(msg.isReaction),
        timestamp: Date.now(),
      };
      this.room.chat = [...this.room.chat.slice(-79), entry];
      this.persist();
      this.broadcastRoomState();
      return;
    }

    // 3. LOBBY CONFIGURATION ACTIONS
    if (this.room.status === 'lobby') {
      if (msg.type === 'UPDATE_SEAT' && mySeat) {
        if (msg.name !== undefined && msg.name.trim()) {
          mySeat.name = msg.name.trim().slice(0, 18);
        }
        if (msg.tokenId && ZAMBIA_TOKENS.some((t) => t.id === msg.tokenId)) {
          mySeat.tokenId = msg.tokenId;
        }
        this.persist();
        await this.syncRegistry();
        this.broadcastRoomState();
        return;
      }

      if (msg.type === 'ADD_BOT' && isHost) {
        if (this.room.seats.length >= 6) return;
        const usedNames = new Set(this.room.seats.map((s) => s.name));
        const botName =
          BOT_NAMES.find((n) => !usedNames.has(n)) ?? `Bot ${this.room.seats.length + 1}`;
        this.room.seats.push({
          seatId: `bot-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          playerId: null,
          sessionId: null,
          name: botName,
          tokenId: this.nextAvailableToken(),
          isBot: true,
          botDifficulty: msg.difficulty,
          connected: true,
        });
        this.persist();
        await this.syncRegistry();
        this.broadcastRoomState();
        return;
      }

      if (msg.type === 'REMOVE_SEAT' && isHost) {
        const target = this.room.seats.find((s) => s.seatId === msg.seatId);
        if (!target || target.sessionId === this.room.hostSessionId) return;
        this.room.seats = this.room.seats.filter((s) => s.seatId !== msg.seatId);
        this.persist();
        await this.syncRegistry();
        this.broadcastRoomState();
        return;
      }

      if (msg.type === 'UPDATE_RULES' && isHost) {
        this.room.rules = { ...this.room.rules, ...msg.rules };
        this.persist();
        await this.syncRegistry();
        this.broadcastRoomState();
        return;
      }

      if (msg.type === 'SET_VISIBILITY' && isHost) {
        this.room.visibility = msg.visibility;
        this.persist();
        await this.syncRegistry();
        this.broadcastRoomState();
        return;
      }

      if (msg.type === 'START_GAME' && isHost) {
        if (this.room.seats.length < 2) {
          this.sendError(ws, 'Add at least 2 players to start');
          return;
        }
        const configs: PlayerSetupConfig[] = this.room.seats.map((s) => ({
          name: s.name,
          isBot: s.isBot,
          botDifficulty: s.botDifficulty,
          tokenId: s.tokenId,
        }));
        const initial = createInitialGameState(configs, this.room.rules);
        this.room.seats = this.room.seats.map((seat, idx) => ({
          ...seat,
          playerId: initial.players[idx]?.id ?? null,
        }));
        this.room.gameState = initial;
        this.room.status = 'playing';
        this.persist();
        await this.syncRegistry();
        this.broadcastRoomState();
        await this.scheduleBotAlarmIfNeeded();
        return;
      }
      return;
    }

    // 4. IN-GAME ACTIONS
    if (this.room.status !== 'playing' || !this.room.gameState) return;
    const gs = this.room.gameState;

    // Host manual bot takeover for an abandoned human seat
    if (msg.type === 'REPLACE_WITH_BOT' && isHost) {
      const seat = this.room.seats.find((s) => s.playerId === msg.playerId);
      if (!seat || seat.isBot) return;
      const diff: BotDifficulty = msg.difficulty ?? 'medium';
      seat.isBot = true;
      seat.botDifficulty = diff;
      seat.sessionId = null;
      seat.connected = true;
      this.room.gameState = {
        ...gs,
        players: gs.players.map((p) =>
          p.id === msg.playerId ? { ...p, isBot: true, botDifficulty: diff } : p,
        ),
      };
      this.persist();
      this.broadcastRoomState();
      await this.scheduleBotAlarmIfNeeded();
      return;
    }

    if (!mySeat?.playerId) {
      this.sendError(ws, 'You are spectating this room');
      return;
    }

    const myPlayerId = mySeat.playerId;
    const currentPlayer = gs.players[gs.currentPlayerIndex];
    const isMyTurn = currentPlayer?.id === myPlayerId;

    // Trade responses can come from the target player even when it's not their turn
    if (msg.type === 'ACCEPT_TRADE') {
      if (!gs.pendingTrade || gs.pendingTrade.toPlayerId !== myPlayerId) return;
      this.room.gameState = executeTrade(gs, gs.pendingTrade);
      this.persist();
      this.broadcastRoomState();
      await this.scheduleBotAlarmIfNeeded();
      return;
    }

    if (msg.type === 'REJECT_TRADE') {
      if (!gs.pendingTrade || gs.pendingTrade.toPlayerId !== myPlayerId) return;
      this.room.gameState = dismissPendingTrade(gs);
      this.persist();
      this.broadcastRoomState();
      await this.scheduleBotAlarmIfNeeded();
      return;
    }

    if (msg.type === 'COUNTER_TRADE') {
      if (!gs.pendingTrade || gs.pendingTrade.toPlayerId !== myPlayerId) return;
      const counterOffer: TradeOffer = {
        ...msg.offer,
        id: `counter-${Date.now()}`,
        fromPlayerId: myPlayerId,
        toPlayerId: gs.pendingTrade.fromPlayerId,
      };
      const target = gs.players.find((p) => p.id === counterOffer.toPlayerId);
      if (target?.isBot) {
        const decision = evaluateBotTradeResponse(gs, counterOffer);
        if (decision.action === 'accept') {
          this.room.gameState = executeTrade(gs, counterOffer);
        } else if (decision.action === 'counter') {
          const c = decision.counterOffer;
          this.room.gameState = {
            ...gs,
            pendingTrade: {
              ...c,
              fromPlayerId: target.id,
              toPlayerId: myPlayerId,
              offerCash: c.requestCash,
              offerPropertyIds: c.requestPropertyIds,
              offerJailCards: c.requestJailCards,
              requestCash: c.offerCash,
              requestPropertyIds: c.offerPropertyIds,
              requestJailCards: c.offerJailCards,
            },
          };
        } else {
          this.room.gameState = dismissPendingTrade(gs);
          this.sendError(ws, `${target.name} rejected the counter-offer`);
        }
      } else {
        this.room.gameState = { ...gs, pendingTrade: counterOffer };
      }
      this.persist();
      this.broadcastRoomState();
      await this.scheduleBotAlarmIfNeeded();
      return;
    }

    // Auctions allow the active bidder to act even when it's another player's turn
    if (msg.type === 'BID' && gs.phase === 'AUCTION' && gs.auction) {
      const bidderId = gs.auction.activeBidderIds[gs.auction.currentBidderIndex];
      if (bidderId !== myPlayerId) return;
      this.room.gameState = placeAuctionBid(gs, myPlayerId, msg.amount);
      this.persist();
      this.broadcastRoomState();
      await this.scheduleBotAlarmIfNeeded();
      return;
    }

    if (msg.type === 'PASS_AUCTION' && gs.phase === 'AUCTION' && gs.auction) {
      const bidderId = gs.auction.activeBidderIds[gs.auction.currentBidderIndex];
      if (bidderId !== myPlayerId) return;
      this.room.gameState = passAuction(gs, myPlayerId);
      this.persist();
      this.broadcastRoomState();
      await this.scheduleBotAlarmIfNeeded();
      return;
    }

    // Debt actions allow the debtor to liquidate & settle
    const isDebtor = gs.phase === 'DEBT' && gs.pendingDebt?.debtorId === myPlayerId;
    if (msg.type === 'PAY_DEBT' && isDebtor) {
      this.room.gameState = payPendingDebt(gs);
      this.persist();
      this.broadcastRoomState();
      await this.scheduleBotAlarmIfNeeded();
      return;
    }
    if (msg.type === 'BANKRUPT' && isDebtor) {
      this.room.gameState = declareBankruptcy(gs, myPlayerId);
      if (this.room.gameState.phase === 'GAME_OVER') this.room.status = 'finished';
      this.persist();
      this.broadcastRoomState();
      await this.scheduleBotAlarmIfNeeded();
      return;
    }

    // Property management allowed on own turn or while raising cash for debt
    if (isMyTurn || isDebtor) {
      if (msg.type === 'BUILD_HOUSE') {
        this.room.gameState = buildHouse(gs, myPlayerId, msg.spaceId);
        this.persist();
        this.broadcastRoomState();
        return;
      }
      if (msg.type === 'SELL_HOUSE') {
        this.room.gameState = sellHouse(gs, myPlayerId, msg.spaceId);
        this.persist();
        this.broadcastRoomState();
        return;
      }
      if (msg.type === 'MORTGAGE') {
        this.room.gameState = mortgageProperty(gs, myPlayerId, msg.spaceId);
        this.persist();
        this.broadcastRoomState();
        return;
      }
      if (msg.type === 'UNMORTGAGE') {
        this.room.gameState = unmortgageProperty(gs, myPlayerId, msg.spaceId);
        this.persist();
        this.broadcastRoomState();
        return;
      }
    }

    // Turn-owned actions
    if (!isMyTurn) return;

    if (msg.type === 'PROPOSE_TRADE' && !gs.pendingTrade) {
      const offer: TradeOffer = {
        ...msg.offer,
        id: `trade-${Date.now()}`,
        fromPlayerId: myPlayerId,
      };
      const target = gs.players.find((p) => p.id === offer.toPlayerId);
      if (!target || target.bankrupt) return;

      if (target.isBot) {
        const decision = evaluateBotTradeResponse(gs, offer);
        if (decision.action === 'accept') {
          this.room.gameState = executeTrade(gs, offer);
        } else if (decision.action === 'counter') {
          const c = decision.counterOffer;
          this.room.gameState = {
            ...gs,
            pendingTrade: {
              ...c,
              fromPlayerId: target.id,
              toPlayerId: myPlayerId,
              offerCash: c.requestCash,
              offerPropertyIds: c.requestPropertyIds,
              offerJailCards: c.requestJailCards,
              requestCash: c.offerCash,
              requestPropertyIds: c.offerPropertyIds,
              requestJailCards: c.offerJailCards,
            },
          };
        } else {
          this.sendError(ws, `${target.name} rejected — ${decision.reason.toLowerCase()}`);
          return;
        }
      } else {
        this.room.gameState = { ...gs, pendingTrade: offer };
      }
      this.persist();
      this.broadcastRoomState();
      return;
    }

    let nextState = gs;
    switch (msg.type) {
      case 'ROLL': {
        if (gs.phase !== 'ROLL') return;
        const d1 = Math.floor(Math.random() * 6) + 1;
        const d2 = Math.floor(Math.random() * 6) + 1;
        nextState = rollDiceAndMove(gs, [d1, d2]);
        this.room.lastRollBroadcast = {
          seq: (this.room.lastRollBroadcast?.seq ?? 0) + 1,
          playerId: myPlayerId,
          dice: [d1, d2],
        };
        break;
      }
      case 'BUY':
        nextState = buyCurrentProperty(gs);
        break;
      case 'START_AUCTION':
        nextState = startAuction(gs);
        break;
      case 'RESOLVE_CARD':
        nextState = resolveActiveCard(gs);
        break;
      case 'PAY_BAIL':
        nextState = payJailBail(gs);
        break;
      case 'USE_JAIL_CARD':
        nextState = useJailCard(gs);
        break;
      case 'END_TURN':
        nextState = endTurn(gs);
        break;
      default:
        return;
    }

    this.room.gameState = nextState;
    if (nextState.phase === 'GAME_OVER') {
      this.room.status = 'finished';
    }
    this.persist();
    this.broadcastRoomState();
    await this.scheduleBotAlarmIfNeeded();
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    this.handleDisconnect(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.handleDisconnect(ws);
  }

  private handleDisconnect(ws: WebSocket): void {
    if (!this.room) return;
    const sessionId = this.getSessionId(ws);
    const remainingForSession = this.ctx
      .getWebSockets()
      .filter((s) => s !== ws && this.getSessionId(s) === sessionId).length;
    if (remainingForSession > 0) return;

    const seat = this.room.seats.find((s) => s.sessionId === sessionId);
    if (seat) {
      seat.connected = false;
      this.persist();
      this.broadcastRoomState();
    }
  }
}
