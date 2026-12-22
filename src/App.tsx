import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Dices,
  Drum,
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
import { TradeModal } from './components/TradeModal';
import { JAIL_BAIL, ZAMBIA_TOKENS, formatKwacha } from './data/zambiaBoard';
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
import { GameState, HouseRules, PlayerSetupConfig, TabletopNotice } from './types/game';
import { soundManager } from './utils/sound';
import { clearSavedGameState, loadGameState, saveGameState } from './utils/storage';

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

export function App() {
  const [gameState, setGameState] = useState<GameState | null>(null);
  const [hasSavedGame, setHasSavedGame] = useState<boolean>(() => Boolean(loadGameState()));
  const [sfxEnabled, setSfxEnabled] = useState<boolean>(() => soundManager.sfxEnabled);
  const [drumsEnabled, setDrumsEnabled] = useState<boolean>(() => soundManager.drumsEnabled);
  const [speedMultiplier, setSpeedMultiplier] = useState<1 | 2>(1);

  // Physics dice, weighted token hops, zoom-tilt camera & tabletop event slip states
  const [isAnimatingRoll, setIsAnimatingRoll] = useState(false);
  const [diceOverlay, setDiceOverlay] = useState<ActiveDiceOverlay | null>(null);
  const [movingToken, setMovingToken] = useState<MovingTokenState | null>(null);
  const [cameraFocusPos, setCameraFocusPos] = useState<number | null>(null);
  const [landingSpaceId, setLandingSpaceId] = useState<number | null>(null);
  const [activeNotice, setActiveNotice] = useState<TabletopNotice | null>(null);
  const [passGoPopKey, setPassGoPopKey] = useState<number | null>(null);

  const [selectedSpaceId, setSelectedSpaceId] = useState<number | null>(null);
  const [showProperties, setShowProperties] = useState(false);
  const [showTrade, setShowTrade] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showLogDrawer, setShowLogDrawer] = useState(false);

  // Floating cash deltas per player
  const [cashDeltas, setCashDeltas] = useState<Record<string, { amount: number; key: number }>>({});
  const prevCashRef = useRef<Record<string, number>>({});
  const lastNoticeSeqRef = useRef<number>(0);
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

  // Sync adaptive Zambian ngoma groove mood with live game state
  useEffect(() => {
    if (!gameState) {
      soundManager.setMood('calm');
      return;
    }
    const active = gameState.players[gameState.currentPlayerIndex];
    if (gameState.phase === 'GAME_OVER') {
      soundManager.setMood('victory');
    } else if (gameState.phase === 'AUCTION') {
      soundManager.setMood('auction');
    } else if (gameState.phase === 'DEBT' || (gameState.phase === 'ROLL' && active?.inJail)) {
      soundManager.setMood('tension');
    } else {
      soundManager.setMood('calm');
    }
  }, [gameState?.phase, gameState?.currentPlayerIndex, gameState?.turnNumber]);

  // Play distinct organic acoustic foley on engine events (including smart rent earned vs paid)
  useEffect(() => {
    if (!gameState?.lastEvent) return;
    const ev = gameState.lastEvent.type;
    if (ev === 'roll') return;

    if (ev === 'rent') {
      const recipientId = gameState.lastNotice?.toPlayerId;
      const recipient = recipientId
        ? gameState.players.find((p) => p.id === recipientId)
        : null;
      if (recipient && !recipient.isBot) {
        soundManager.playMoneyEarned();
      } else {
        soundManager.playMoneyPaid();
      }
      return;
    }

    soundManager.play(ev);
  }, [gameState?.lastEvent?.seq]);

  // Show non-blocking Tabletop Event Slip over board center (~2.2s at 1x)
  useEffect(() => {
    const notice = gameState?.lastNotice;
    if (!notice || notice.seq === lastNoticeSeqRef.current) return;
    lastNoticeSeqRef.current = notice.seq;
    setActiveNotice(notice);

    const holdMs = Math.round(2200 / speedRef.current);
    const timer = window.setTimeout(() => {
      setActiveNotice((cur) => (cur?.seq === notice.seq ? null : cur));
    }, holdMs);

    return () => window.clearTimeout(timer);
  }, [gameState?.lastNotice?.seq]);

  // Track cash deltas for floating +K / -K chips on Player plaques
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
      }, 1750);
      return () => window.clearTimeout(t);
    }
  }, [gameState?.players]);

  /**
   * Unhurried Tabletop Roll Choreography:
   *  1. Real physics 3D ivory dice tumble (~1.20s at 1x)
   *  2. Unhurried settled pip-read linger (~1.10s at 1x, zero math badge)
   *  3. Smooth 1.22x zoom & 7° board tilt onto starting space, then weighted 340ms hops
   *  4. Quiet +K2,000 GO slip when crossing Space 0
   *  5. Firm landing beat (~0.56s) -> smooth zoom back to full board -> commit state
   */
  const executeAnimatedRoll = useCallback(async (snapshot: GameState) => {
    if (snapshot.phase !== 'ROLL') return;
    const player = snapshot.players[snapshot.currentPlayerIndex];
    if (!player || player.bankrupt) return;

    const sessionId = ++animSessionRef.current;
    const spd = speedRef.current;
    setIsAnimatingRoll(true);
    setActiveNotice(null);

    const d1 = Math.floor(Math.random() * 6) + 1;
    const d2 = Math.floor(Math.random() * 6) + 1;
    const total = d1 + d2;
    const isDoubles = d1 === d2;
    const rollKey = Date.now();

    // 1. Physics 3D dice toss & impact-synced wooden clatter (~1.2s)
    setDiceOverlay({ values: [d1, d2], phase: 'rolling', rollKey });
    soundManager.playDiceRoll(spd);
    await wait(Math.round(1200 / spd));
    if (animSessionRef.current !== sessionId) return;

    // 2. Comfortable 1.1s pause to read the pips directly off the 3D dice
    setDiceOverlay({ values: [d1, d2], phase: 'settled', rollKey });
    await wait(Math.round(1100 / spd));
    if (animSessionRef.current !== sessionId) return;

    setDiceOverlay(null);

    const staysInJail = player.inJail && !isDoubles && player.jailTurns < 2;
    const tripleDoublesJail = !player.inJail && isDoubles && player.doublesCount + 1 >= 3;
    const forcedJailCantAfford =
      player.inJail && !isDoubles && player.jailTurns >= 2 && player.cash < JAIL_BAIL;

    if (!staysInJail && !tripleDoublesJail && !forcedJailCantAfford) {
      // 3. Smooth zoom-in + 7° tilt & unhurried weighted 340ms hops
      const hopMs = Math.round(340 / spd);
      let currentPos = player.position;

      setCameraFocusPos(currentPos);
      await wait(Math.round(240 / spd));
      if (animSessionRef.current !== sessionId) return;

      for (let step = 1; step <= total; step++) {
        const nextPos = (currentPos + 1) % 40;
        const isFinal = step === total;
        setMovingToken({
          playerId: player.id,
          displayPos: nextPos,
          fromPos: currentPos,
          stepKey: Date.now() + step,
          hopDurationMs: hopMs,
        });
        setCameraFocusPos(nextPos);
        setLandingSpaceId(nextPos);
        soundManager.playHop(step, isFinal);

        if (nextPos === 0) {
          const popId = Date.now();
          setPassGoPopKey(popId);
          soundManager.play('go');
          window.setTimeout(() => {
            setPassGoPopKey((cur) => (cur === popId ? null : cur));
          }, 1500);
        }

        currentPos = nextPos;
        await wait(hopMs);
        if (animSessionRef.current !== sessionId) return;
      }

      // 4. Readable landing beat while zoomed in
      await wait(Math.round(560 / spd));
      if (animSessionRef.current !== sessionId) return;
    }

    // 5. Smoothly zoom back out to full tabletop overview & commit rolled state
    setCameraFocusPos(null);
    setMovingToken(null);
    setIsAnimatingRoll(false);
    setGameState((prev) => (prev ? rollDiceAndMove(prev, [d1, d2]) : prev));
  }, []);

  // Autonomous bot loop — pauses during roll animation AND while a Tabletop Event Slip is displaying
  useEffect(() => {
    if (!gameState || gameState.phase === 'GAME_OVER' || isAnimatingRoll || activeNotice) return;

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
        ? 1350
        : gameState.phase === 'BUY_OR_AUCTION'
          ? 1450
          : gameState.phase === 'ACTION_CARD'
            ? 1750
            : gameState.phase === 'AUCTION'
              ? 950
              : 1200;

    const timer = window.setTimeout(() => {
      if (currentPlayer.isBot && gameState.phase === 'ROLL') {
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
  }, [gameState, isAnimatingRoll, activeNotice, executeAnimatedRoll]);

  const cancelAnimations = () => {
    animSessionRef.current += 1;
    setIsAnimatingRoll(false);
    setDiceOverlay(null);
    setMovingToken(null);
    setCameraFocusPos(null);
    setLandingSpaceId(null);
    setActiveNotice(null);
    setPassGoPopKey(null);
  };

  const toggleSfx = () => {
    const next = !sfxEnabled;
    setSfxEnabled(next);
    soundManager.setSfxEnabled(next);
    if (next) soundManager.playUiTick();
  };

  const toggleDrums = () => {
    const next = !drumsEnabled;
    setDrumsEnabled(next);
    soundManager.setDrumsEnabled(next);
    soundManager.playUiTick();
  };

  const handleStartGame = (configs: PlayerSetupConfig[], rules: HouseRules) => {
    cancelAnimations();
    soundManager.unlock();
    prevCashRef.current = {};
    lastNoticeSeqRef.current = 0;
    setGameState(createInitialGameState(configs, rules));
  };

  const handleResumeGame = () => {
    cancelAnimations();
    soundManager.unlock();
    const saved = loadGameState();
    if (saved) {
      // Refresh saved token definitions so resumed games get the new non-board player colors
      const migrated: GameState = {
        ...saved,
        players: saved.players.map((p, idx) => {
          const fresh = ZAMBIA_TOKENS.find((t) => t.id === p.token.id) ?? ZAMBIA_TOKENS[idx % ZAMBIA_TOKENS.length];
          return { ...p, token: fresh };
        }),
      };
      prevCashRef.current = Object.fromEntries(migrated.players.map((p) => [p.id, p.cash]));
      lastNoticeSeqRef.current = migrated.lastNotice?.seq ?? 0;
      setGameState(migrated);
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
    soundManager.unlock();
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
  const latestLog = gameState.logs[0];

  const tickerDotColor =
    latestLog?.tone === 'money'
      ? '#4fb87d'
      : latestLog?.tone === 'alert'
        ? '#df6b62'
        : latestLog?.tone === 'card'
          ? '#d98a4e'
          : latestLog?.tone === 'trade'
            ? '#6ca2d9'
            : '#a89684';

  return (
    <div className="h-dvh w-screen overflow-hidden mukwa-table-bg relative flex flex-col landscape:flex-row items-center justify-between">
      {/* ================= PORTRAIT TOP BAR (Plaques + Quick Audio/Speed + Log) ================= */}
      <div className="flex landscape:hidden flex-col w-full px-2.5 pt-2 pb-1 gap-1.5 z-20 shrink-0">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => {
                soundManager.playUiTick();
                setShowSettings(true);
              }}
              className="w-8 h-8 rounded-lg bg-[#241912] border border-[#f5efe6]/12 text-[#e8d9c8] flex items-center justify-center cursor-pointer active:scale-95 transition-colors"
              aria-label="Menu"
            >
              <Settings className="w-4 h-4" strokeWidth={1.6} />
            </button>
            <button
              onClick={toggleDrums}
              className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer active:scale-95 transition-colors ${
                drumsEnabled
                  ? 'bg-[#2e2017] border-[#c87d44]/55 text-[#e6be8a]'
                  : 'bg-[#1c130e] border-[#f5efe6]/10 text-[#7c6d5f]'
              }`}
              title={drumsEnabled ? 'Mute background drums' : 'Enable background drums'}
              aria-label="Toggle background drums"
            >
              <Drum className="w-4 h-4" strokeWidth={1.6} />
            </button>
            <button
              onClick={() => setSpeedMultiplier((s) => (s === 1 ? 2 : 1))}
              className={`h-8 px-2 rounded-lg font-mono-num text-[11px] font-semibold border cursor-pointer transition-colors ${
                speedMultiplier === 2
                  ? 'bg-[#c47438] text-[#170f0a] border-[#d48244]'
                  : 'bg-[#241912] text-[#e8d9c8] border-[#f5efe6]/12'
              }`}
              title="Toggle 1x / 2x speed"
            >
              {speedMultiplier}x
            </button>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto thin-scroll py-0.5 flex-1">
            {gameState.players.map((p, idx) => (
              <PlayerHudCard
                key={p.id}
                player={p}
                state={gameState}
                isActive={idx === gameState.currentPlayerIndex}
                cashDelta={cashDeltas[p.id]?.amount}
                compact
              />
            ))}
          </div>

          <button
            onClick={() => {
              soundManager.playUiTick();
              setShowLogDrawer(true);
            }}
            className="w-8 h-8 rounded-lg bg-[#241912] border border-[#f5efe6]/12 text-[#e8d9c8] flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="Activity Log"
          >
            <ChevronLeft className="w-4 h-4" strokeWidth={1.6} />
          </button>
        </div>

        {/* Quiet 1-line Tabletop Event Ticker (Portrait) */}
        {latestLog && (
          <button
            type="button"
            onClick={() => setShowLogDrawer(true)}
            className="w-full flex items-center gap-2 px-3 py-1 rounded-lg bg-[#1b120d]/90 border border-[#f5efe6]/8 text-left cursor-pointer"
          >
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ backgroundColor: tickerDotColor }}
            />
            <span className="text-[11px] text-[#d6c6b6] truncate flex-1">{latestLog.text}</span>
            <span className="font-mono-num text-[10px] text-[#8c7b6b] shrink-0">
              T{latestLog.turn}
            </span>
          </button>
        )}
      </div>

      {/* ================= LANDSCAPE LEFT RAIL (Quiet Mukwa Controls + Primary CTA) ================= */}
      <div className="hidden landscape:flex flex-col justify-between items-stretch h-full py-3.5 pl-3.5 pr-1.5 z-20 shrink-0 w-[164px] sm:w-[184px]">
        <div className="space-y-2">
          {/* Quick Utility Row: Menu, Drums, SFX, Speed */}
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                soundManager.playUiTick();
                setShowSettings(true);
              }}
              className="w-9 h-9 rounded-lg bg-[#241912] hover:bg-[#302218] border border-[#f5efe6]/12 text-[#e8d9c8] flex items-center justify-center cursor-pointer transition-colors"
              title="Game Menu"
            >
              <Settings className="w-4 h-4" strokeWidth={1.6} />
            </button>

            <button
              onClick={toggleDrums}
              className={`w-9 h-9 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                drumsEnabled
                  ? 'bg-[#2e2017] border-[#c87d44]/55 text-[#e6be8a]'
                  : 'bg-[#1c130e] border-[#f5efe6]/10 text-[#7c6d5f] hover:text-[#b8a999]'
              }`}
              title={drumsEnabled ? 'Background drums on' : 'Background drums off'}
            >
              <Drum className="w-4 h-4" strokeWidth={1.6} />
            </button>

            <button
              onClick={toggleSfx}
              className={`w-9 h-9 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                sfxEnabled
                  ? 'bg-[#241912] border-[#f5efe6]/12 text-[#e8d9c8]'
                  : 'bg-[#1c130e] border-[#f5efe6]/10 text-[#7c6d5f]'
              }`}
              title={sfxEnabled ? 'Sound effects on' : 'Sound effects muted'}
            >
              {sfxEnabled ? (
                <Volume2 className="w-4 h-4" strokeWidth={1.6} />
              ) : (
                <VolumeX className="w-4 h-4" strokeWidth={1.6} />
              )}
            </button>

            <button
              onClick={() => setSpeedMultiplier((s) => (s === 1 ? 2 : 1))}
              className={`h-9 px-2.5 rounded-lg font-mono-num text-xs font-semibold flex items-center gap-1 border cursor-pointer transition-colors ${
                speedMultiplier === 2
                  ? 'bg-[#c47438] text-[#170f0a] border-[#d48244]'
                  : 'bg-[#241912] hover:bg-[#302218] text-[#e8d9c8] border-[#f5efe6]/12'
              }`}
              title="Toggle 1x / 2x speed"
            >
              <FastForward className="w-3.5 h-3.5" strokeWidth={1.6} />
              {speedMultiplier}x
            </button>
          </div>

          {/* Tabletop Actions */}
          <div className="pt-1 space-y-1.5">
            <button
              onClick={() => {
                soundManager.playUiTick();
                setShowTrade(true);
              }}
              disabled={!canOpenSideTools || gameState.phase === 'DEBT'}
              className="w-full flex items-center gap-2.5 bg-[#241912] hover:bg-[#302218] disabled:opacity-40 text-[#f5efe6] px-3 py-2 rounded-lg border border-[#f5efe6]/10 cursor-pointer transition-colors"
            >
              <Handshake className="w-4 h-4 text-[#d98a4e] shrink-0" strokeWidth={1.6} />
              <span className="text-xs font-medium">Trade</span>
            </button>

            <button
              onClick={() => {
                soundManager.playUiTick();
                setShowProperties(true);
              }}
              disabled={!canOpenSideTools}
              className="w-full flex items-center gap-2.5 bg-[#241912] hover:bg-[#302218] disabled:opacity-40 text-[#f5efe6] px-3 py-2 rounded-lg border border-[#f5efe6]/10 cursor-pointer transition-colors"
            >
              <Landmark className="w-4 h-4 text-[#d98a4e] shrink-0" strokeWidth={1.6} />
              <span className="text-xs font-medium">Portfolio</span>
            </button>
          </div>
        </div>

        {/* Bottom-Left Turn Status & Grounded Primary Action */}
        <div className="space-y-2">
          <div className="px-2.5 py-2 rounded-lg bg-[#1b120d]/85 border border-[#f5efe6]/8">
            <div className="flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/30"
                style={{ backgroundColor: currentPlayer.token.color }}
              />
              <span className="text-xs font-medium text-[#f5efe6] truncate">
                {isHumanTurn ? 'Your turn' : `${currentPlayer.name}`}
              </span>
            </div>
            <p className="text-[11px] text-[#9c8c7c] mt-0.5 font-mono-num">
              Turn {gameState.turnNumber}
            </p>
          </div>

          {isHumanTurn && !isAnimatingRoll && gameState.phase === 'ROLL' && currentPlayer.inJail && (
            <div className="flex flex-col gap-1.5">
              <button
                onClick={() => setGameState((prev) => (prev ? payJailBail(prev) : prev))}
                disabled={currentPlayer.cash < JAIL_BAIL}
                className="w-full py-2 px-3 rounded-lg bg-[#332318] hover:bg-[#422d1f] disabled:opacity-35 text-[#e8be8c] border border-[#c87d44]/40 font-medium text-xs cursor-pointer transition-colors"
              >
                Pay bail · <span className="font-mono-num">{formatKwacha(JAIL_BAIL)}</span>
              </button>
              {currentPlayer.getOutOfJailCards > 0 && (
                <button
                  onClick={() => setGameState((prev) => (prev ? useJailCard(prev) : prev))}
                  className="w-full py-2 px-3 rounded-lg bg-[#244e7a] hover:bg-[#2d5f94] text-[#faf4ea] font-medium text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <KeyRound className="w-3.5 h-3.5" strokeWidth={1.6} /> Use jail card
                </button>
              )}
            </div>
          )}

          {isHumanTurn && gameState.phase === 'ROLL' && (
            <button
              onClick={handleHumanRoll}
              disabled={isAnimatingRoll}
              className="w-full py-3 px-4 rounded-xl bg-[#c47438] hover:bg-[#d48244] active:scale-[0.98] disabled:opacity-55 text-[#170f0a] font-semibold text-sm flex items-center justify-center gap-2 shadow-[0_8px_22px_rgba(0,0,0,0.45)] cursor-pointer transition-[background-color,transform] duration-150"
            >
              <Dices className="w-4 h-4" strokeWidth={1.8} />
              {isAnimatingRoll ? 'Rolling...' : 'Roll dice'}
            </button>
          )}

          {isHumanTurn && !isAnimatingRoll && gameState.phase === 'END_TURN' && (
            <button
              onClick={() => {
                soundManager.playUiTick();
                setGameState((prev) => (prev ? endTurn(prev) : prev));
              }}
              className="w-full py-3 px-4 rounded-xl bg-[#236b44] hover:bg-[#2a7d50] active:scale-[0.98] text-[#faf4ea] font-semibold text-sm shadow-[0_8px_22px_rgba(0,0,0,0.45)] cursor-pointer transition-[background-color,transform] duration-150"
            >
              {gameState.rolledDoubles && !currentPlayer.inJail ? 'Roll again' : 'End turn'}
            </button>
          )}
        </div>
      </div>

      {/* ================= CENTER BOARD (WITH ROOM FOR OUTER-BLEED FLAGS & ZOOM-TILT) ================= */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col items-center justify-center px-5 py-3 sm:px-6 sm:py-3.5 gap-5 overflow-visible">
        {/* Quiet 1-line Tabletop Event Ticker (Landscape) */}
        {latestLog && (
          <button
            type="button"
            onClick={() => setShowLogDrawer(true)}
            className="hidden landscape:flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#1b120d]/90 hover:bg-[#241912] border border-[#f5efe6]/10 max-w-[min(80dvh,calc(100vw-420px))] cursor-pointer transition-colors z-30"
            title="Open full match log"
          >
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ backgroundColor: tickerDotColor }}
            />
            <span className="text-xs text-[#dfd1c1] truncate">{latestLog.text}</span>
            <span className="font-mono-num text-[10px] text-[#8c7b6b] shrink-0">
              T{latestLog.turn}
            </span>
          </button>
        )}

        <div className="w-[min(84vw,57dvh)] landscape:w-[min(77dvh,calc(100vw-425px))] aspect-square flex items-center justify-center overflow-visible">
          <Board
            state={gameState}
            diceOverlay={diceOverlay}
            movingToken={movingToken}
            cameraFocusPos={cameraFocusPos}
            landingSpaceId={landingSpaceId}
            activeNotice={activeNotice}
            passGoPopKey={passGoPopKey}
            speedMultiplier={speedMultiplier}
            onSelectSpace={(id) => {
              if (!isAnimatingRoll) {
                soundManager.playUiTick();
                setSelectedSpaceId(id);
              }
            }}
          />
        </div>
      </div>

      {/* ================= LANDSCAPE RIGHT RAIL (Player Plaques + Log Trigger) ================= */}
      <div className="hidden landscape:flex flex-col justify-center items-stretch gap-3 h-full py-3.5 pr-4 pl-1.5 z-20 shrink-0 w-[184px] sm:w-[204px] relative">
        {gameState.players.map((p, idx) => (
          <PlayerHudCard
            key={p.id}
            player={p}
            state={gameState}
            isActive={idx === gameState.currentPlayerIndex}
            cashDelta={cashDeltas[p.id]?.amount}
          />
        ))}

        <button
          onClick={() => {
            soundManager.playUiTick();
            setShowLogDrawer(true);
          }}
          title="Open match log"
          className="mt-1 flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#1b120d]/85 hover:bg-[#241912] border border-[#f5efe6]/10 text-[11px] text-[#b8a999] hover:text-[#f5efe6] cursor-pointer transition-colors"
        >
          <span>Match log</span>
          <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.6} />
        </button>
      </div>

      {/* ================= PORTRAIT BOTTOM CONTROLS ================= */}
      <div className="flex landscape:hidden w-full items-center justify-between gap-2 px-3 pb-3 pt-1 z-20 shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => {
              soundManager.playUiTick();
              setShowTrade(true);
            }}
            disabled={!canOpenSideTools || gameState.phase === 'DEBT'}
            className="w-11 h-11 rounded-xl bg-[#241912] disabled:opacity-40 text-[#d98a4e] border border-[#f5efe6]/12 flex items-center justify-center cursor-pointer active:scale-95 transition-colors"
            aria-label="Trade"
          >
            <Handshake className="w-5 h-5" strokeWidth={1.6} />
          </button>
          <button
            onClick={() => {
              soundManager.playUiTick();
              setShowProperties(true);
            }}
            disabled={!canOpenSideTools}
            className="w-11 h-11 rounded-xl bg-[#241912] disabled:opacity-40 text-[#d98a4e] border border-[#f5efe6]/12 flex items-center justify-center cursor-pointer active:scale-95 transition-colors"
            aria-label="Portfolio"
          >
            <Landmark className="w-5 h-5" strokeWidth={1.6} />
          </button>
        </div>

        <div className="flex-1 flex items-center justify-end gap-1.5">
          {isHumanTurn && !isAnimatingRoll && gameState.phase === 'ROLL' && currentPlayer.inJail && (
            <button
              onClick={() => setGameState((prev) => (prev ? payJailBail(prev) : prev))}
              disabled={currentPlayer.cash < JAIL_BAIL}
              className="px-3 py-2.5 rounded-xl bg-[#332318] text-[#e8be8c] border border-[#c87d44]/40 font-medium text-xs cursor-pointer"
            >
              Bail
            </button>
          )}

          {isHumanTurn && gameState.phase === 'ROLL' && (
            <button
              onClick={handleHumanRoll}
              disabled={isAnimatingRoll}
              className="flex-1 max-w-[210px] py-3 px-5 rounded-xl bg-[#c47438] hover:bg-[#d48244] disabled:opacity-55 text-[#170f0a] font-semibold text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer active:scale-[0.98]"
            >
              <Dices className="w-4 h-4" strokeWidth={1.8} />
              {isAnimatingRoll ? 'Rolling...' : 'Roll dice'}
            </button>
          )}

          {isHumanTurn && !isAnimatingRoll && gameState.phase === 'END_TURN' && (
            <button
              onClick={() => {
                soundManager.playUiTick();
                setGameState((prev) => (prev ? endTurn(prev) : prev));
              }}
              className="flex-1 max-w-[210px] py-3 px-5 rounded-xl bg-[#236b44] text-[#faf4ea] font-semibold text-sm shadow-lg cursor-pointer active:scale-[0.98]"
            >
              {gameState.rolledDoubles && !currentPlayer.inJail ? 'Roll again' : 'End turn'}
            </button>
          )}

          {!isHumanTurn && (
            <div className="px-4 py-2.5 rounded-xl bg-[#241912] border border-[#f5efe6]/10 text-[#d6c6b6] text-xs">
              {currentPlayer.name}&apos;s turn
            </div>
          )}
        </div>
      </div>

      {/* ================= COLLAPSIBLE MATCH LOG DRAWER ================= */}
      {showLogDrawer && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex justify-end"
          onClick={() => setShowLogDrawer(false)}
        >
          <div
            className="w-72 sm:w-80 h-full bg-[#201610] shadow-2xl border-l border-[#f5efe6]/12 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#18100b] border-b border-[#f5efe6]/10 px-4 py-3.5 flex items-center justify-between">
              <span className="font-display font-semibold text-sm text-[#f5efe6]">
                Match log · <span className="font-mono-num text-xs text-[#a69584]">Turn {gameState.turnNumber}</span>
              </span>
              <button
                onClick={() => setShowLogDrawer(false)}
                className="p-1 text-[#a69584] hover:text-[#f5efe6] hover:bg-[#f5efe6]/10 rounded-lg cursor-pointer"
              >
                <ChevronRight className="w-4.5 h-4.5" strokeWidth={1.6} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto thin-scroll p-3 space-y-1.5">
              {gameState.logs.map((entry) => (
                <div
                  key={entry.id}
                  className={`text-xs px-3 py-2 rounded-lg border ${
                    entry.tone === 'money'
                      ? 'bg-[#17281e] border-[#3d7052]/30 text-[#c9ebd6]'
                      : entry.tone === 'alert'
                        ? 'bg-[#301916] border-[#b8463e]/35 text-[#f2b5ae]'
                        : entry.tone === 'card'
                          ? 'bg-[#2c2015] border-[#c87d44]/30 text-[#f0d2b0]'
                          : entry.tone === 'trade'
                            ? 'bg-[#192433] border-[#4b78a8]/30 text-[#c4ddf5]'
                            : 'bg-[#19110c] border-[#f5efe6]/6 text-[#cfc0b0]'
                  }`}
                >
                  <span className="font-mono-num text-[10px] text-[#8c7b6b] mr-1.5">T{entry.turn}</span>
                  {entry.text}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================= SETTINGS / GAME MENU MODAL ================= */}
      {showSettings && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setShowSettings(false)}
        >
          <div
            className="bg-[#241912] border border-[#c87d44]/35 rounded-2xl shadow-2xl w-full max-w-xs overflow-hidden animate-sheet-rise"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#1b120d] border-b border-[#f5efe6]/10 px-4 py-3.5 flex items-center justify-between">
              <span className="font-display font-semibold text-sm text-[#f5efe6]">Table menu</span>
              <button
                onClick={() => setShowSettings(false)}
                className="p-1 text-[#a69584] hover:text-[#f5efe6] hover:bg-[#f5efe6]/10 rounded-lg cursor-pointer"
              >
                <X className="w-4.5 h-4.5" strokeWidth={1.6} />
              </button>
            </div>
            <div className="p-4 space-y-2">
              <button
                onClick={toggleDrums}
                className="w-full py-2.5 px-3.5 rounded-xl bg-[#1b130e] hover:bg-[#2b1e16] border border-[#f5efe6]/10 text-xs font-medium text-[#f5efe6] flex items-center justify-between cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Drum className="w-4 h-4 text-[#d98a4e]" strokeWidth={1.6} />
                  Ngoma background drums
                </span>
                <span className={`font-mono-num text-[11px] ${drumsEnabled ? 'text-[#6ed198]' : 'text-[#8c7b6b]'}`}>
                  {drumsEnabled ? 'On' : 'Off'}
                </span>
              </button>

              <button
                onClick={toggleSfx}
                className="w-full py-2.5 px-3.5 rounded-xl bg-[#1b130e] hover:bg-[#2b1e16] border border-[#f5efe6]/10 text-xs font-medium text-[#f5efe6] flex items-center justify-between cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2">
                  {sfxEnabled ? (
                    <Volume2 className="w-4 h-4 text-[#d98a4e]" strokeWidth={1.6} />
                  ) : (
                    <VolumeX className="w-4 h-4 text-[#8c7b6b]" strokeWidth={1.6} />
                  )}
                  Tabletop sound effects
                </span>
                <span className={`font-mono-num text-[11px] ${sfxEnabled ? 'text-[#6ed198]' : 'text-[#8c7b6b]'}`}>
                  {sfxEnabled ? 'On' : 'Off'}
                </span>
              </button>

              <button
                onClick={() => setSpeedMultiplier((s) => (s === 1 ? 2 : 1))}
                className="w-full py-2.5 px-3.5 rounded-xl bg-[#1b130e] hover:bg-[#2b1e16] border border-[#f5efe6]/10 text-xs font-medium text-[#f5efe6] flex items-center justify-between cursor-pointer transition-colors"
              >
                <span>Animation speed</span>
                <span className="font-mono-num font-semibold text-[#e6be8a]">{speedMultiplier}x</span>
              </button>

              <button
                onClick={() => {
                  cancelAnimations();
                  setShowSettings(false);
                  setGameState(null);
                }}
                className="w-full py-2.5 px-3.5 rounded-xl bg-[#1b130e] hover:bg-[#2b1e16] border border-[#f5efe6]/10 text-xs font-medium text-[#e8d9c8] flex items-center justify-between cursor-pointer transition-colors"
              >
                <span>Back to setup (auto-saved)</span>
                <RotateCcw className="w-4 h-4 text-[#a69584]" strokeWidth={1.6} />
              </button>

              <button
                onClick={() => {
                  if (window.confirm('Reset and start a brand new game?')) handleNewGame();
                }}
                className="w-full py-2.5 px-3.5 rounded-xl bg-[#361916] hover:bg-[#47211d] border border-[#b8463e]/35 text-[#f09e97] font-medium text-xs cursor-pointer transition-colors"
              >
                Reset saved match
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
