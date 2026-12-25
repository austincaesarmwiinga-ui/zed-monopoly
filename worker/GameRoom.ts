import { DurableObject } from 'cloudflare:workers';
import { ZAMBIA_TOKENS } from '../src/data/zambiaBoard';
import { evaluateBotTradeResponse, runBotStep, shouldBotLeaveJail } from '../src/engine/botAI';
import {
  buildHouse,
  buyCurrentProperty,
  cancelPendingTrade,
  createInitialGameState,
  declareBankruptcy,
  dismissPendingTrade,
  endTurn,
  executeTrade,
  getCardMovePlan,
  logTradeProposal,
  logTradeRejection,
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
import { ZAMBIA_BOARD } from '../src/data/zambiaBoard';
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

const BOT_NAMES = ['Austin', 'Mwamba', 'Zewe', 'Dorcas', 'Michelle', 'Mubanga'];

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
    const hasConnectedHuman = this.room.seats.some((s) => !s.isBot && s.connected);
    if (
      this.room.visibility === 'public' &&
      this.room.status === 'lobby' &&
      hasConnectedHuman
    ) {
      const hostSeat =
        this.room.seats.find((s) => s.sessionId === this.room!.hostSessionId) ??
        this.room.seats.find((s) => !s.isBot && s.connected) ??
        this.room.seats[0];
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
        lastActionBroadcast: null,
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

  private nextActionSeq(): number {
    return Math.max(
      this.room?.lastActionBroadcast?.seq ?? 0,
      this.room?.lastRollBroadcast?.seq ?? 0,
    ) + 1;
  }

  private recordRollBroadcast(
    prevGs: NonNullable<RoomSnapshot['gameState']>,
    nextGs: NonNullable<RoomSnapshot['gameState']>,
    playerId: string,
    dice: [number, number],
  ): number {
    if (!this.room) return 0;
    const prevPlayer = prevGs.players.find((p) => p.id === playerId);
    const nextPlayer = nextGs.players.find((p) => p.id === playerId);
    const fromPos = prevPlayer?.position ?? 0;
    const isDoubles = dice[0] === dice[1];
    const doublesStreak = !prevPlayer?.inJail && isDoubles ? (prevPlayer?.doublesCount ?? 0) + 1 : 0;
    const tripleDoublesJail = doublesStreak >= 3;
    const stayedInJail = Boolean(prevPlayer?.inJail && nextPlayer?.inJail);
    const sentToJail = Boolean(!prevPlayer?.inJail && nextPlayer?.inJail);
    const landedOnGoToJail = sentToJail && !tripleDoublesJail;
    const moved = !stayedInJail && !tripleDoublesJail && nextGs.phase !== 'DEBT';
    const steps = moved ? dice[0] + dice[1] : 0;
    const toPos = landedOnGoToJail ? 30 : (nextPlayer?.position ?? fromPos);
    const jailFromPos = tripleDoublesJail ? fromPos : landedOnGoToJail ? 30 : null;
    const passedGo = moved && fromPos + steps >= 40;
    const landedSpace = ZAMBIA_BOARD[toPos];
    const landedOnDeck =
      moved && (landedSpace?.type === 'chance' || landedSpace?.type === 'chest')
        ? landedSpace.type
        : null;

    const seq = this.nextActionSeq();
    this.room.lastRollBroadcast = { seq, playerId, dice };
    this.room.lastActionBroadcast = {
      seq,
      kind: 'roll',
      playerId,
      dice,
      fromPos,
      toPos,
      steps,
      passedGo,
      stayedInJail,
      sentToJail,
      doublesStreak,
      jailFromPos,
      landedOnDeck,
    };
    // Return estimated client animation time so online bots wait for clients to watch
    return 2500 + steps * 350 + (landedOnDeck ? 550 : 0) + (sentToJail ? 2100 : 0);
  }

  private recordCardBroadcast(
    prevGs: NonNullable<RoomSnapshot['gameState']>,
    playerId: string,
  ): number {
    if (!this.room || !prevGs.activeCard) return 0;
    const prevPlayer = prevGs.players.find((p) => p.id === playerId);
    const fromPos = prevPlayer?.position ?? 0;
    const plan = getCardMovePlan(fromPos, prevGs.activeCard);
    const seq = this.nextActionSeq();
    this.room.lastActionBroadcast = {
      seq,
      kind: 'card',
      playerId,
      cardId: prevGs.activeCard.id,
      fromPos,
      toPos: plan?.toPos ?? fromPos,
      direction: plan?.direction ?? 'none',
      steps: plan?.steps ?? 0,
      passedGo: plan?.passesGo ?? false,
    };
    if (!plan) return 800;
    if (plan.direction === 'jail') return 2400;
    if (plan.steps === 0) return 800;
    const moveMs = plan.steps <= 5 ? plan.steps * 350 : Math.min(1800, plan.steps * 85);
    return 900 + moveMs;
  }

  private async scheduleBotAlarmIfNeeded(extraDelayMs = 0): Promise<void> {
    if (!this.room || this.room.status !== 'playing' || !this.room.gameState) return;
    const gs = this.room.gameState;
    if (gs.phase === 'GAME_OVER') return;

    const pendingTradeToBot = Boolean(
      gs.pendingTrade && gs.players.find((p) => p.id === gs.pendingTrade!.toPlayerId)?.isBot,
    );
    if (gs.pendingTrade && !pendingTradeToBot) return;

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

    if (pendingTradeToBot || currentPlayer?.isBot || auctionBotTurn || debtBotTurn) {
      const baseDelay = pendingTradeToBot
        ? 3200
        : gs.phase === 'ACTION_CARD'
          ? 2800
          : gs.phase === 'ROLL' || gs.phase === 'BUY_OR_AUCTION'
            ? 2200
            : gs.phase === 'AUCTION'
              ? 1200
              : 1800;
      await this.ctx.storage.setAlarm(Date.now() + baseDelay + extraDelayMs);
    }
  }

  async alarm(): Promise<void> {
    if (!this.room || this.room.status !== 'playing' || !this.room.gameState) return;
    const gs = this.room.gameState;
    if (gs.phase === 'GAME_OVER') return;

    const pendingTradeToBot = Boolean(
      gs.pendingTrade && gs.players.find((p) => p.id === gs.pendingTrade!.toPlayerId)?.isBot,
    );
    if (gs.pendingTrade && !pendingTradeToBot) return;

    const currentPlayer = gs.players[gs.currentPlayerIndex];
    let nextState = gs;
    let extraDelayMs = 0;

    if (pendingTradeToBot) {
      const stepped = runBotStep(gs);
      if (!stepped) return;
      nextState = stepped;
      extraDelayMs = 1400; // Give players a beat to enjoy the Deal Sealed crest
    } else if (currentPlayer?.isBot && gs.phase === 'ROLL') {
      if (currentPlayer.inJail) {
        const jailMove = shouldBotLeaveJail(gs, currentPlayer);
        if (jailMove === 'card') {
          this.room.gameState = useJailCard(gs);
          this.persist();
          this.broadcastRoomState();
          await this.scheduleBotAlarmIfNeeded();
          return;
        }
        if (jailMove === 'bail') {
          this.room.gameState = payJailBail(gs);
          this.persist();
          this.broadcastRoomState();
          await this.scheduleBotAlarmIfNeeded();
          return;
        }
      }
      // Roll authoritatively on the server and broadcast full roll animation metadata!
      const d1 = Math.floor(Math.random() * 6) + 1;
      const d2 = Math.floor(Math.random() * 6) + 1;
      nextState = rollDiceAndMove(gs, [d1, d2]);
      extraDelayMs = this.recordRollBroadcast(gs, nextState, currentPlayer.id, [d1, d2]);
    } else if (currentPlayer?.isBot && gs.phase === 'ACTION_CARD' && gs.activeCard) {
      extraDelayMs = this.recordCardBroadcast(gs, currentPlayer.id);
      nextState = resolveActiveCard(gs);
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
    await this.scheduleBotAlarmIfNeeded(extraDelayMs);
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

      // If the lobby's host is offline/gone, promote a connected human so the room is never stuck!
      if (this.room.status === 'lobby') {
        const hostSeat = this.room.seats.find((s) => s.sessionId === this.room!.hostSessionId);
        if (!hostSeat || !hostSeat.connected) {
          this.room.hostSessionId = targetSession;
        }
      }

      this.persist();
      await this.syncRegistry();
      this.broadcastRoomState();
      return;
    }

    // 1b. EXPLICIT LEAVE (cleanly removes seat in lobby & promotes next connected human to host)
    if (msg.type === 'LEAVE' && mySeat) {
      if (this.room.status === 'lobby') {
        this.room.seats = this.room.seats.filter((s) => s.seatId !== mySeat.seatId);
        if (this.room.hostSessionId === sessionId) {
          const nextHost = this.room.seats.find((s) => !s.isBot && s.connected && s.sessionId);
          if (nextHost?.sessionId) {
            this.room.hostSessionId = nextHost.sessionId;
          }
        }
        this.persist();
        await this.syncRegistry();
        this.broadcastRoomState();
      }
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

    // 2b. UPDATE_SEAT (name editable in lobby AND live in-game; token editable in lobby with uniqueness check)
    if (msg.type === 'UPDATE_SEAT' && mySeat) {
      let changed = false;
      if (msg.name !== undefined && msg.name.trim()) {
        const cleanName = msg.name.trim().slice(0, 18);
        mySeat.name = cleanName;
        if (this.room.gameState && mySeat.playerId) {
          this.room.gameState = {
            ...this.room.gameState,
            players: this.room.gameState.players.map((p) =>
              p.id === mySeat.playerId ? { ...p, name: cleanName } : p,
            ),
          };
        }
        changed = true;
      }
      if (
        this.room.status === 'lobby' &&
        msg.tokenId &&
        ZAMBIA_TOKENS.some((t) => t.id === msg.tokenId)
      ) {
        const takenByOther = this.room.seats.some(
          (s) => s.seatId !== mySeat.seatId && s.tokenId === msg.tokenId,
        );
        if (takenByOther) {
          this.sendError(ws, 'That figurine is already chosen by another player');
          return;
        }
        mySeat.tokenId = msg.tokenId;
        changed = true;
      }
      if (changed) {
        this.persist();
        await this.syncRegistry();
        this.broadcastRoomState();
      }
      return;
    }

    // 3. LOBBY CONFIGURATION ACTIONS
    if (this.room.status === 'lobby') {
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
        await this.scheduleBotAlarmIfNeeded(3200);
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

    if (msg.type === 'CANCEL_TRADE') {
      if (!gs.pendingTrade || gs.pendingTrade.fromPlayerId !== myPlayerId) return;
      this.room.gameState = cancelPendingTrade(gs);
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
          const botCounter: TradeOffer = {
            ...c,
            fromPlayerId: target.id,
            toPlayerId: myPlayerId,
            offerCash: c.requestCash,
            offerPropertyIds: c.requestPropertyIds,
            offerJailCards: c.requestJailCards,
            requestCash: c.offerCash,
            requestPropertyIds: c.offerPropertyIds,
            requestJailCards: c.offerJailCards,
          };
          const logged = logTradeProposal(gs, botCounter, true);
          this.room.gameState = {
            ...logged,
            pendingTrade: botCounter,
          };
        } else {
          this.room.gameState = logTradeRejection(
            { ...gs, pendingTrade: null },
            counterOffer,
            decision.reason,
          );
          this.sendError(ws, `${target.name} rejected — ${decision.reason}`);
        }
      } else {
        const logged = logTradeProposal(gs, counterOffer, true);
        this.room.gameState = { ...logged, pendingTrade: counterOffer };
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
          const botCounter: TradeOffer = {
            ...c,
            fromPlayerId: target.id,
            toPlayerId: myPlayerId,
            offerCash: c.requestCash,
            offerPropertyIds: c.requestPropertyIds,
            offerJailCards: c.requestJailCards,
            requestCash: c.offerCash,
            requestPropertyIds: c.offerPropertyIds,
            requestJailCards: c.offerJailCards,
          };
          const logged = logTradeProposal(gs, botCounter, true);
          this.room.gameState = {
            ...logged,
            pendingTrade: botCounter,
          };
        } else {
          this.room.gameState = logTradeRejection(gs, offer, decision.reason);
          this.persist();
          this.broadcastRoomState();
          this.sendError(ws, `${target.name} rejected — ${decision.reason}`);
          return;
        }
      } else {
        const logged = logTradeProposal(gs, offer, false);
        this.room.gameState = { ...logged, pendingTrade: offer };
      }
      this.persist();
      this.broadcastRoomState();
      return;
    }

    let nextState = gs;
    let extraDelayMs = 0;
    switch (msg.type) {
      case 'ROLL': {
        if (gs.phase !== 'ROLL') return;
        const d1 = Math.floor(Math.random() * 6) + 1;
        const d2 = Math.floor(Math.random() * 6) + 1;
        nextState = rollDiceAndMove(gs, [d1, d2]);
        extraDelayMs = this.recordRollBroadcast(gs, nextState, myPlayerId, [d1, d2]);
        break;
      }
      case 'BUY':
        nextState = buyCurrentProperty(gs);
        break;
      case 'START_AUCTION':
        nextState = startAuction(gs);
        break;
      case 'RESOLVE_CARD':
        if (gs.phase !== 'ACTION_CARD' || !gs.activeCard) return;
        extraDelayMs = this.recordCardBroadcast(gs, myPlayerId);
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
    await this.scheduleBotAlarmIfNeeded(extraDelayMs);
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.handleDisconnect(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.handleDisconnect(ws);
  }

  private async handleDisconnect(ws: WebSocket): Promise<void> {
    if (!this.room) return;
    const sessionId = this.getSessionId(ws);
    const remainingForSession = this.ctx
      .getWebSockets()
      .filter((s) => s !== ws && this.getSessionId(s) === sessionId).length;
    if (remainingForSession > 0) return;

    const seat = this.room.seats.find((s) => s.sessionId === sessionId);
    if (seat) {
      seat.connected = false;
      // In lobby, if the host disconnects and another human is connected, hand host over
      if (this.room.status === 'lobby' && this.room.hostSessionId === sessionId) {
        const nextHost = this.room.seats.find((s) => !s.isBot && s.connected && s.sessionId);
        if (nextHost?.sessionId) {
          this.room.hostSessionId = nextHost.sessionId;
        }
      }
      this.persist();
      await this.syncRegistry();
      this.broadcastRoomState();
    }
  }
}
