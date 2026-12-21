import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FastForward,
  Handshake,
  KeyRound,
  Landmark,
  RotateCcw,
  Settings,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ActionModals } from './components/ActionModals';
import { ActiveDiceOverlay, Board, MovingTokenState } from './components/Board';
import { DeedModal } from './components/DeedModal';
import { PlayerHudCard } from './components/PlayerHudCard';
import { PropertiesModal } from './components/PropertiesModal';
import { SetupScreen } from './components/SetupScreen';
import { TokenPiece } from './components/TokenPiece';
import { TradeModal } from './components/TradeModal';
import { JAIL_BAIL, formatKwacha } from './data/zambiaBoard';
import { runBotStep } from './engine/botAI';
import {
  buildHouse,
  buyCurrentProperty,
  createInitialGameState,
  declareBankruptcy,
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
} from './engine/gameEngine';
import { GameState, HouseRules, PlayerSetupConfig } from './types/game';
import { soundManager } from './utils/sound';
import { clearSavedGameState, loadGameState, saveGameState } from './utils/storage';

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

export function App() {
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [hasSavedGame, setHasSavedGame] = useState<boolean>(() => Boolean(loadGameState()));
  const [muted, setMuted] = useState(false);
  const [speedMultiplier, setSpeedMultiplier] = useState<1 | 2>(1);

  // Cinematic 3D dice, step-by-step hopping & dynamic camera states
  const [isAnimatingRoll, setIsAnimatingRoll] = useState(false);
  const [diceOverlay, setDiceOverlay] = useState<ActiveDiceOverlay | null>(null);
  const [movingToken, setMovingToken] = useState<MovingTokenState | null>(null);
  const [cameraFocusPos, setCameraFocusPos] = useState<number | null>(null);
  const [passGoPopKey, setPassGoPopKey] = useState<number | null>(null);

  const [selectedSpaceId, setSelectedSpaceId] = useState<number | null>(null);
  const [showProperties, setShowProperties] = useState(false);
  const [showTrade, setShowTrade] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showLogDrawer, setShowLogDrawer] = useState(false);

  // Full-width "Your turn!" / "Mutale's turn" banner state
  const [turnBanner, setTurnBanner] = useState<{
    name: string;
    tokenId: string;
    color: string;
    isHuman: boolean;
    key: number;
  } | null>(null);

  // Floating cash deltas per player (-K1,500 / +K2,000)
  const [cashDeltas, setCashDeltas] = useState<Record<string, { amount: number; key: number }>>({});
  const prevCashRef = useRef<Record<string, number>>({});
  const prevTurnPlayerRef = useRef<string | null>(null);
  const animSessionRef = useRef(0);
  const speedRef = useRef<1 | 2>(1);

  useEffect(() => {
    speedRef.current = speedMultiplier;
  }, [speedMultiplier]);

  // Auto-save game state
  useEffect(() => {
    if (gameState) {
      saveGameState(gameState);
      setHasSavedGame(true);
    }
  }, [gameState]);

  // Sound effects on engine state events (roll & pass-GO hop sounds are played directly in choreography)
  useEffect(() => {
    if (!gameState?.lastEvent) return;
    if (gameState.lastEvent.type === 'roll') return;
    soundManager.play(gameState.lastEvent.type);
  }, [gameState?.lastEvent?.seq]);

  // Trigger dramatic Turn Banner whenever active player changes
  useEffect(() => {
    if (!gameState || gameState.phase === 'GAME_OVER') return;
    const p = gameState.players[gameState.currentPlayerIndex];
    const sig = `${gameState.turnNumber}-${p.id}`;
    if (prevTurnPlayerRef.current !== sig) {
      prevTurnPlayerRef.current = sig;
      setTurnBanner({
        name: p.name,
        tokenId: p.token.id,
        color: p.token.color,
        isHuman: !p.isBot,
        key: Date.now(),
      });
      const t = window.setTimeout(() => setTurnBanner(null), Math.round(1250 / speedRef.current));
      return () => window.clearTimeout(t);
    }
  }, [gameState?.currentPlayerIndex, gameState?.turnNumber, gameState?.phase]);

  // Track cash deltas for floating +K / -K animations on Player HUD ribbons
  useEffect(() => {
    if (!gameState) {
      prevCashRef.current = {};
      return;
    }
    const updates: Record<string, { amount: number; key: number }> = {};
    const now = Date.now();
    for (const p of gameState.players) {
      const prev = prevCashRef.current[p.id];
      if (prev !== undefined && prev !== p.cash) {
        updates[p.id] = { amount: p.cash - prev, key: now };
      }
      prevCashRef.current[p.id] = p.cash;
    }
    if (Object.keys(updates).length > 0) {
      setCashDeltas((cur) => ({ ...cur, ...updates }));
      const t = window.setTimeout(() => {
        setCashDeltas((cur) => {
          const next = { ...cur };
          for (const id of Object.keys(updates)) {
            if (next[id]?.key === now) delete next[id];
          }
          return next;
        });
      }, 1550);
      return () => window.clearTimeout(t);
    }
  }, [gameState?.players]);

  /**
   * Full cinematic roll choreography (used for BOTH humans and AI bots):
   *  1. 3D ivory dice toss & multi-axis tumble (~1.08s)
   *  2. Brief settle + roll total / DOUBLES badge (~0.58s)
   *  3. Step-by-step parabolic token hops with motion trail, tabletop clack SFX & dynamic camera zoom
   *  4. Celebratory +K2,000 PASS GO pop-up when crossing Space 0
   *  5. Landing beat (~0.45s) -> zoom out -> commit engine state (rent / deed / card)
   */
  const executeAnimatedRoll = useCallback(async (snapshot: GameState) => {
    if (snapshot.phase !== 'ROLL') return;
    const player = snapshot.players[snapshot.currentPlayerIndex];
    if (!player || player.bankrupt) return;

    const sessionId = ++animSessionRef.current;
    const spd = speedRef.current;
    setIsAnimatingRoll(true);

    const d1 = Math.floor(Math.random() * 6) + 1;
    const d2 = Math.floor(Math.random() * 6) + 1;
    const total = d1 + d2;
    const isDoubles = d1 === d2;
    const rollKey = Date.now();

    // 1. 3D Dice Toss & Tumble
    setDiceOverlay({ values: [d1, d2], phase: 'rolling', rollKey });
    soundManager.playDiceRoll(spd);
    await wait(Math.round(1080 / spd));
    if (animSessionRef.current !== sessionId) return;

    // 2. Settled Callout ("8!" / "DOUBLES!")
    setDiceOverlay({ values: [d1, d2], phase: 'settled', rollKey });
    await wait(Math.round(580 / spd));
    if (animSessionRef.current !== sessionId) return;

    setDiceOverlay(null);

    // Determine whether token actually hops forward
    const staysInJail = player.inJail && !isDoubles && player.jailTurns < 2;
    const tripleDoublesJail = !player.inJail && isDoubles && player.doublesCount + 1 >= 3;
    const forcedJailCantAfford =
      player.inJail && !isDoubles && player.jailTurns >= 2 && player.cash < JAIL_BAIL;

    if (!staysInJail && !tripleDoublesJail && !forcedJailCantAfford) {
      // 3. Step-by-step parabolic hops with dynamic camera tracking
      const hopMs = Math.round(285 / spd);
      let currentPos = player.position;

      // Smoothly zoom camera onto starting space first
      setCameraFocusPos(currentPos);
      await wait(Math.round(140 / spd));
      if (animSessionRef.current !== sessionId) return;

      for (let step = 1; step <= total; step++) {
        const nextPos = (currentPos + 1) % 40;
        setMovingToken({
          playerId: player.id,
          displayPos: nextPos,
          fromPos: currentPos,
          stepKey: Date.now() + step,
          hopDurationMs: hopMs,
        });
        setCameraFocusPos(nextPos);
        soundManager.playHop(step);

        if (nextPos === 0) {
          const popId = Date.now();
          setPassGoPopKey(popId);
          soundManager.play('go');
          window.setTimeout(() => {
            setPassGoPopKey((cur) => (cur === popId ? null : cur));
          }, 1350);
        }

        currentPos = nextPos;
        await wait(hopMs);
        if (animSessionRef.current !== sessionId) return;
      }

      // 4. Satisfying landing beat before opening deed/card modal
      await wait(Math.round(460 / spd));
      if (animSessionRef.current !== sessionId) return;
    }

    // 5. Zoom back to full board overview & commit exact rolled state
    setCameraFocusPos(null);
    setMovingToken(null);
    setIsAnimatingRoll(false);
    setGameState((prev) => (prev ? rollDiceAndMove(prev, [d1, d2]) : prev));
  }, []);

  // Autonomous bot loop (pauses cleanly while 3D dice/hop animations are playing!)
  useEffect(() => {
    if (!gameState || gameState.phase === 'GAME_OVER' || isAnimatingRoll) return;

    const currentPlayer = gameState.players[gameState.currentPlayerIndex];
    const auctionBotTurn =
      gameState.phase === 'AUCTION' &&
      gameState.auction &&
      gameState.players.find(
        (p) => p.id === gameState.auction!.activeBidderIds[gameState.auction!.currentBidderIndex],
      )?.isBot;

    const debtBotTurn =
      gameState.phase === 'DEBT' &&
      gameState.pendingDebt &&
      gameState.players.find((p) => p.id === gameState.pendingDebt!.debtorId)?.isBot;

    if (!currentPlayer.isBot && !auctionBotTurn && !debtBotTurn) return;

    const spd = speedRef.current;
    const baseDelay =
      gameState.phase === 'ROLL'
        ? 1100
        : gameState.phase === 'BUY_OR_AUCTION'
          ? 1250
          : gameState.phase === 'ACTION_CARD'
            ? 1400
            : gameState.phase === 'AUCTION'
              ? 750
              : 950;

    const timer = window.setTimeout(() => {
      if (currentPlayer.isBot && gameState.phase === 'ROLL') {
        // Let bot pay bail or use jail card before rolling if it chooses to
        if (currentPlayer.inJail) {
          if (currentPlayer.getOutOfJailCards > 0) {
            setGameState((prev) => (prev ? useJailCard(prev) : prev));
            return;
          }
          if (currentPlayer.cash >= JAIL_BAIL + 2500) {
            setGameState((prev) => (prev ? payJailBail(prev) : prev));
            return;
          }
        }
        // Trigger the full 3D dice + parabolic hop animation for the bot!
        void executeAnimatedRoll(gameState);
        return;
      }

      setGameState((prev) => {
        if (!prev) return prev;
        const next = runBotStep(prev);
        return next ?? prev;
      });
    }, Math.round(baseDelay / spd));

    return () => window.clearTimeout(timer);
  }, [gameState, isAnimatingRoll, executeAnimatedRoll]);

  const cancelAnimations = () => {
    animSessionRef.current += 1;
    setIsAnimatingRoll(false);
    setDiceOverlay(null);
    setMovingToken(null);
    setCameraFocusPos(null);
    setPassGoPopKey(null);
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundManager.muted = next;
  };

  const handleStartGame = (configs: PlayerSetupConfig[], rules: HouseRules) => {
    cancelAnimations();
    prevCashRef.current = {};
    prevTurnPlayerRef.current = null;
    setGameState(createInitialGameState(configs, rules));
  };

  const handleResumeGame = () => {
    cancelAnimations();
    const saved = loadGameState();
    if (saved) {
      prevCashRef.current = Object.fromEntries(saved.players.map((p) => [p.id, p.cash]));
      setGameState(saved);
    }
  };

  const handleNewGame = () => {
    cancelAnimations();
    clearSavedGameState();
    setHasSavedGame(false);
    setGameState(null);
    setSelectedSpaceId(null);
    setShowProperties(false);
    setShowTrade(false);
    setShowSettings(false);
    setShowLogDrawer(false);
  };

  const handleHumanRoll = () => {
    if (!gameState || gameState.phase !== 'ROLL' || isAnimatingRoll) return;
    void executeAnimatedRoll(gameState);
  };

  if (!gameState) {
    return (
      <div className="h-dvh w-screen overflow-y-auto thin-scroll">
        <SetupScreen
          hasSavedGame={hasSavedGame}
          onResumeGame={handleResumeGame}
          onStartGame={handleStartGame}
        />
      </div>
    );
  }

  const currentPlayer = gameState.players[gameState.currentPlayerIndex];
  const isHumanTurn = !currentPlayer.isBot && !currentPlayer.bankrupt;
  const canOpenSideTools = isHumanTurn && !isAnimatingRoll && gameState.phase !== 'AUCTION';

  return (
    <div className="h-dvh w-screen overflow-hidden mobile-table-bg relative flex flex-col landscape:flex-row items-center justify-between">
      {/* ================= PORTRAIT TOP BAR (Player Ribbons + Gear + Speed) ================= */}
      <div className="flex landscape:hidden w-full items-start justify-between px-2 pt-2 pb-1 gap-1.5 z-20 shrink-0">
        <div className="flex flex-col gap-1 shrink-0">
          <button
            onClick={() => setShowSettings(true)}
            className="w-9 h-9 rounded-full bg-neutral-900/90 text-white shadow-md flex items-center justify-center cursor-pointer active:scale-95"
            aria-label="Settings"
          >
            <Settings className="w-4.5 h-4.5" />
          </button>
          <button
            onClick={() => setSpeedMultiplier((s) => (s === 1 ? 2 : 1))}
            className={`w-9 h-6 rounded-full text-[10px] font-black shadow flex items-center justify-center cursor-pointer ${
              speedMultiplier === 2 ? 'bg-amber-400 text-neutral-950' : 'bg-white/90 text-neutral-900'
            }`}
            title="Toggle animation speed"
          >
            {speedMultiplier}x
          </button>
        </div>

        <div className="flex items-start justify-center gap-1.5 overflow-x-auto thin-scroll py-0.5 flex-1">
          {gameState.players.map((p, idx) => (
            <PlayerHudCard
              key={p.id}
              player={p}
              isActive={idx === gameState.currentPlayerIndex}
              cashDelta={cashDeltas[p.id]?.amount}
              compact
            />
          ))}
        </div>

        <button
          onClick={() => setShowLogDrawer(true)}
          className="w-8 h-9 rounded-l-lg bg-neutral-900/75 text-white shadow-md flex items-center justify-center shrink-0 -mr-2 cursor-pointer"
          aria-label="Activity Log"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
      </div>

      {/* ================= LANDSCAPE LEFT HUD RAIL (Floating Controls) ================= */}
      <div className="hidden landscape:flex flex-col justify-between items-start h-full py-3 pl-3 pr-1 z-20 shrink-0 w-[138px] sm:w-[165px]">
        <div className="flex flex-col items-start gap-2">
          {/* Top row: Settings Gear + 1x/2x Speed Toggle */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowSettings(true)}
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-neutral-900/90 hover:bg-neutral-800 text-white shadow-lg flex items-center justify-center cursor-pointer active:scale-95 transition"
              title="Settings & Menu"
            >
              <Settings className="w-5 h-5 sm:w-6 sm:h-6" />
            </button>

            <button
              onClick={() => setSpeedMultiplier((s) => (s === 1 ? 2 : 1))}
              className={`h-9 px-3 rounded-full shadow-lg font-black text-xs flex items-center gap-1 border cursor-pointer active:scale-95 transition ${
                speedMultiplier === 2
                  ? 'bg-amber-400 text-neutral-950 border-neutral-900'
                  : 'bg-white/95 text-neutral-900 border-black/10 hover:bg-white'
              }`}
              title="Toggle 1x Cinematic / 2x Fast animation speed"
            >
              <FastForward className="w-3.5 h-3.5" />
              {speedMultiplier}x
            </button>
          </div>

          {/* White Pill: Trade */}
          <button
            onClick={() => setShowTrade(true)}
            disabled={!canOpenSideTools || gameState.phase === 'DEBT'}
            className="flex items-center gap-2 bg-white/95 hover:bg-white disabled:opacity-45 text-neutral-900 pl-2 pr-3.5 py-1.5 rounded-full shadow-lg border border-black/10 cursor-pointer active:scale-95 transition"
          >
            <span className="w-7 h-7 rounded-full bg-red-50 text-[#c62828] flex items-center justify-center">
              <Handshake className="w-4 h-4" />
            </span>
            <span className="text-xs font-black tracking-tight">Trade</span>
          </button>

          {/* White Pill: Properties / Mortgage / Build */}
          <button
            onClick={() => setShowProperties(true)}
            disabled={!canOpenSideTools}
            className="flex items-center gap-2 bg-white/95 hover:bg-white disabled:opacity-45 text-neutral-900 pl-2 pr-3.5 py-1.5 rounded-full shadow-lg border border-black/10 cursor-pointer active:scale-95 transition"
          >
            <span className="w-7 h-7 rounded-full bg-red-50 text-[#c62828] flex items-center justify-center">
              <Landmark className="w-4 h-4" />
            </span>
            <span className="text-xs font-black tracking-tight">Properties</span>
          </button>
        </div>

        {/* Bottom-Left Primary Glossy Pill CTA (ROLL DICE / END TURN / JAIL OPTIONS) */}
        <div className="w-full space-y-1.5">
          {isHumanTurn && !isAnimatingRoll && gameState.phase === 'ROLL' && currentPlayer.inJail && (
            <div className="flex flex-col gap-1">
              <button
                onClick={() => setGameState((prev) => (prev ? payJailBail(prev) : prev))}
                disabled={currentPlayer.cash < JAIL_BAIL}
                className="w-full py-1.5 px-2.5 rounded-full bg-amber-400 hover:bg-amber-500 disabled:opacity-40 text-neutral-950 font-black text-[11px] shadow cursor-pointer"
              >
                Bail ({formatKwacha(JAIL_BAIL)})
              </button>
              {currentPlayer.getOutOfJailCards > 0 && (
                <button
                  onClick={() => setGameState((prev) => (prev ? useJailCard(prev) : prev))}
                  className="w-full py-1.5 px-2.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white font-black text-[11px] shadow flex items-center justify-center gap-1 cursor-pointer"
                >
                  <KeyRound className="w-3 h-3" /> Jail Card
                </button>
              )}
            </div>
          )}

          {isHumanTurn && gameState.phase === 'ROLL' && (
            <button
              onClick={handleHumanRoll}
              disabled={isAnimatingRoll}
              className="w-full py-3 px-4 rounded-full bg-gradient-to-b from-[#2e9c5f] to-[#175734] hover:brightness-110 disabled:opacity-60 text-white font-black text-xs sm:text-sm uppercase tracking-wider shadow-[0_4px_14px_rgba(0,0,0,0.35)] border border-white/30 cursor-pointer active:scale-95 transition"
            >
              {isAnimatingRoll ? 'MOVING...' : 'ROLL DICE'}
            </button>
          )}

          {isHumanTurn && !isAnimatingRoll && gameState.phase === 'END_TURN' && (
            <button
              onClick={() => setGameState((prev) => (prev ? endTurn(prev) : prev))}
              className="w-full py-3 px-4 rounded-full bg-gradient-to-b from-[#e53935] to-[#a31515] hover:brightness-110 text-white font-black text-xs sm:text-sm uppercase tracking-wider shadow-[0_4px_14px_rgba(0,0,0,0.35)] border border-white/30 cursor-pointer active:scale-95 transition"
            >
              {gameState.rolledDoubles && !currentPlayer.inJail ? 'ROLL AGAIN' : 'END TURN'}
            </button>
          )}
        </div>
      </div>

      {/* ================= CENTER FULL-HEIGHT SQUARE BOARD (WITH DYNAMIC CAMERA ZOOM) ================= */}
      <div className="flex-1 min-w-0 min-h-0 flex items-center justify-center p-3 sm:p-4 overflow-visible">
        <div className="w-[min(92vw,68dvh)] landscape:w-[min(92dvh,calc(100vw-320px))] aspect-square flex items-center justify-center">
          <Board
            state={gameState}
            diceOverlay={diceOverlay}
            movingToken={movingToken}
            cameraFocusPos={cameraFocusPos}
            passGoPopKey={passGoPopKey}
            speedMultiplier={speedMultiplier}
            onSelectSpace={(id) => {
              if (!isAnimatingRoll) setSelectedSpaceId(id);
            }}
          />
        </div>
      </div>

      {/* ================= LANDSCAPE RIGHT HUD RAIL (Player Ribbons + Log Tab) ================= */}
      <div className="hidden landscape:flex flex-col justify-center items-end gap-2 h-full py-3 pr-7 pl-1 z-20 shrink-0 w-[154px] sm:w-[176px] relative">
        {gameState.players.map((p, idx) => (
          <PlayerHudCard
            key={p.id}
            player={p}
            isActive={idx === gameState.currentPlayerIndex}
            cashDelta={cashDeltas[p.id]?.amount}
          />
        ))}

        {/* Right-edge collapsible Activity Log Tab */}
        <button
          onClick={() => setShowLogDrawer(true)}
          title="Open Activity Log"
          className="fixed right-0 top-1/2 -translate-y-1/2 bg-neutral-900/70 hover:bg-neutral-900/90 text-white py-3 px-1 rounded-l-xl shadow-lg cursor-pointer z-30"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
      </div>

      {/* ================= PORTRAIT BOTTOM THUMB CONTROLS ================= */}
      <div className="flex landscape:hidden w-full items-center justify-between gap-2 px-3 pb-3 pt-1 z-20 shrink-0">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowTrade(true)}
            disabled={!canOpenSideTools || gameState.phase === 'DEBT'}
            className="w-11 h-11 rounded-full bg-white/95 disabled:opacity-45 text-[#c62828] shadow-lg flex items-center justify-center cursor-pointer active:scale-95"
            aria-label="Trade"
          >
            <Handshake className="w-5 h-5" />
          </button>
          <button
            onClick={() => setShowProperties(true)}
            disabled={!canOpenSideTools}
            className="w-11 h-11 rounded-full bg-white/95 disabled:opacity-45 text-[#c62828] shadow-lg flex items-center justify-center cursor-pointer active:scale-95"
            aria-label="Properties"
          >
            <Landmark className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 flex items-center justify-end gap-1.5">
          {isHumanTurn && !isAnimatingRoll && gameState.phase === 'ROLL' && currentPlayer.inJail && (
            <button
              onClick={() => setGameState((prev) => (prev ? payJailBail(prev) : prev))}
              disabled={currentPlayer.cash < JAIL_BAIL}
              className="px-3 py-2.5 rounded-full bg-amber-400 text-neutral-950 font-black text-xs shadow-md cursor-pointer"
            >
              Bail
            </button>
          )}

          {isHumanTurn && gameState.phase === 'ROLL' && (
            <button
              onClick={handleHumanRoll}
              disabled={isAnimatingRoll}
              className="flex-1 max-w-[200px] py-3 px-5 rounded-full bg-gradient-to-b from-[#2e9c5f] to-[#175734] disabled:opacity-60 text-white font-black text-sm uppercase tracking-wider shadow-lg border border-white/30 cursor-pointer active:scale-95"
            >
              {isAnimatingRoll ? 'MOVING...' : 'ROLL DICE'}
            </button>
          )}

          {isHumanTurn && !isAnimatingRoll && gameState.phase === 'END_TURN' && (
            <button
              onClick={() => setGameState((prev) => (prev ? endTurn(prev) : prev))}
              className="flex-1 max-w-[200px] py-3 px-5 rounded-full bg-gradient-to-b from-[#e53935] to-[#a31515] text-white font-black text-sm uppercase tracking-wider shadow-lg border border-white/30 cursor-pointer active:scale-95"
            >
              {gameState.rolledDoubles && !currentPlayer.inJail ? 'ROLL AGAIN' : 'END TURN'}
            </button>
          )}

          {!isHumanTurn && (
            <div className="px-4 py-2 rounded-full bg-neutral-900/75 text-white text-xs font-bold">
              {currentPlayer.name}&apos;s turn...
            </div>
          )}
        </div>
      </div>

      {/* ================= FULL-WIDTH DRAMATIC TURN BANNER ================= */}
      {turnBanner && (
        <div
          key={turnBanner.key}
          className="fixed inset-x-0 top-1/2 -translate-y-1/2 z-50 pointer-events-none flex flex-col items-center animate-turn-banner"
        >
          <div
            className="w-16 h-16 rounded-full bg-white border-4 shadow-xl flex items-center justify-center p-1.5 -mb-6 z-10"
            style={{ borderColor: turnBanner.color }}
          >
            <TokenPiece tokenId={turnBanner.tokenId} size="lg" />
          </div>
          <div
            className="w-full py-4 pt-7 text-center text-white font-black text-xl sm:text-2xl tracking-wide shadow-2xl border-y-2 border-white/80"
            style={{ backgroundColor: turnBanner.color }}
          >
            {turnBanner.isHuman ? `Your turn, ${turnBanner.name}!` : `${turnBanner.name}'s turn`}
          </div>
        </div>
      )}

      {/* ================= COLLAPSIBLE ACTIVITY LOG DRAWER ================= */}
      {showLogDrawer && (
        <div className="fixed inset-0 z-50 bg-black/35 flex justify-end" onClick={() => setShowLogDrawer(false)}>
          <div
            className="w-72 sm:w-80 h-full bg-white/95 backdrop-blur-md shadow-2xl border-l-2 border-neutral-900 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#1b4332] text-white px-4 py-3 flex items-center justify-between">
              <span className="font-black text-xs uppercase tracking-wider">
                Turn {gameState.turnNumber} • Activity Log
              </span>
              <button onClick={() => setShowLogDrawer(false)} className="p-1 hover:bg-white/15 rounded cursor-pointer">
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto thin-scroll p-2.5 space-y-1.5">
              {gameState.logs.map((entry) => (
                <div
                  key={entry.id}
                  className={`text-xs px-2.5 py-1.5 rounded-lg ${
                    entry.tone === 'money'
                      ? 'bg-emerald-50 text-emerald-950'
                      : entry.tone === 'alert'
                        ? 'bg-red-50 text-red-900 font-semibold'
                        : entry.tone === 'card'
                          ? 'bg-amber-50 text-amber-950'
                          : entry.tone === 'trade'
                            ? 'bg-blue-50 text-blue-950 font-semibold'
                            : 'bg-neutral-50 text-neutral-700'
                  }`}
                >
                  <span className="font-bold text-neutral-400 mr-1.5">T{entry.turn}</span>
                  {entry.text}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================= SETTINGS / MENU MODAL ================= */}
      {showSettings && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setShowSettings(false)}>
          <div
            className="bg-white border-2 border-neutral-900 rounded-2xl shadow-2xl w-full max-w-xs overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#1b4332] text-white px-4 py-3 flex items-center justify-between">
              <span className="font-black text-sm uppercase tracking-wide">Game Menu</span>
              <button onClick={() => setShowSettings(false)} className="p-1 hover:bg-white/15 rounded cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 space-y-2.5">
              <button
                onClick={toggleMute}
                className="w-full py-2.5 px-4 rounded-xl bg-neutral-100 hover:bg-neutral-200 font-bold text-sm flex items-center justify-between cursor-pointer"
              >
                <span>Sound Effects</span>
                {muted ? <VolumeX className="w-4 h-4 text-red-600" /> : <Volume2 className="w-4 h-4 text-emerald-700" />}
              </button>
              <button
                onClick={() => setSpeedMultiplier((s) => (s === 1 ? 2 : 1))}
                className="w-full py-2.5 px-4 rounded-xl bg-neutral-100 hover:bg-neutral-200 font-bold text-sm flex items-center justify-between cursor-pointer"
              >
                <span>Animation Speed</span>
                <span className="font-black text-emerald-800">{speedMultiplier}x</span>
              </button>
              <button
                onClick={() => {
                  cancelAnimations();
                  setShowSettings(false);
                  setGameState(null);
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-neutral-100 hover:bg-neutral-200 font-bold text-sm flex items-center justify-between cursor-pointer"
              >
                <span>Back to Setup (Auto-saved)</span>
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  if (window.confirm('Reset and start a brand new game?')) handleNewGame();
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 font-bold text-sm cursor-pointer"
              >
                Reset Saved Game
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= GAMEPLAY OVERLAY MODALS ================= */}
      {!isAnimatingRoll && (
        <ActionModals
          state={gameState}
          onBuy={() => setGameState((prev) => (prev ? buyCurrentProperty(prev) : prev))}
          onStartAuction={() => setGameState((prev) => (prev ? startAuction(prev) : prev))}
          onBid={(pid, amt) => setGameState((prev) => (prev ? placeAuctionBid(prev, pid, amt) : prev))}
          onPassAuction={(pid) => setGameState((prev) => (prev ? passAuction(prev, pid) : prev))}
          onResolveCard={() => setGameState((prev) => (prev ? resolveActiveCard(prev) : prev))}
          onPayDebt={() => setGameState((prev) => (prev ? payPendingDebt(prev) : prev))}
          onDeclareBankruptcy={() =>
            setGameState((prev) =>
              prev && prev.pendingDebt ? declareBankruptcy(prev, prev.pendingDebt.debtorId) : prev,
            )
          }
          onOpenProperties={() => setShowProperties(true)}
          onNewGame={handleNewGame}
        />
      )}

      {selectedSpaceId !== null && (
        <DeedModal
          state={gameState}
          spaceId={selectedSpaceId}
          onClose={() => setSelectedSpaceId(null)}
          onBuildHouse={(id) =>
            setGameState((prev) => (prev ? buildHouse(prev, currentPlayer.id, id) : prev))
          }
          onSellHouse={(id) =>
            setGameState((prev) => (prev ? sellHouse(prev, currentPlayer.id, id) : prev))
          }
          onMortgage={(id) =>
            setGameState((prev) => (prev ? mortgageProperty(prev, currentPlayer.id, id) : prev))
          }
          onUnmortgage={(id) =>
            setGameState((prev) => (prev ? unmortgageProperty(prev, currentPlayer.id, id) : prev))
          }
        />
      )}

      {showProperties && (
        <PropertiesModal
          state={gameState}
          onClose={() => setShowProperties(false)}
          onBuildHouse={(id) =>
            setGameState((prev) => (prev ? buildHouse(prev, currentPlayer.id, id) : prev))
          }
          onSellHouse={(id) =>
            setGameState((prev) => (prev ? sellHouse(prev, currentPlayer.id, id) : prev))
          }
          onMortgage={(id) =>
            setGameState((prev) => (prev ? mortgageProperty(prev, currentPlayer.id, id) : prev))
          }
          onUnmortgage={(id) =>
            setGameState((prev) => (prev ? unmortgageProperty(prev, currentPlayer.id, id) : prev))
          }
        />
      )}

      {showTrade && (
        <TradeModal
          state={gameState}
          onClose={() => setShowTrade(false)}
          onExecuteTrade={(offer) => setGameState((prev) => (prev ? executeTrade(prev, offer) : prev))}
        />
      )}
    </div>
  );
}

export default App;
